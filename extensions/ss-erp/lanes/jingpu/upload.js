// 第 8 阶段「上传」（方案第 2 节）：图片 → 逐卡导入 → 查导入结果 → 查商品是否建出来 → 设价格 → 设库存，都经
// ss-erp:direct-publish-step（后台的单步执行器 shared/ozon/publish-steps.js，每次只做一件事）。顺序和载荷照旧面板
// runPublish、runSplitPublish：图片只提交一次（几十张卡一起）；一张卡一次导入（多变体的卡要一次导入全部货号）；
// 价格按货号逐条设；库存最后对所有设好价格的货号一起设。
// 每个货号的进度用 ctx.save 记在这个商品的状态记录里，「继续」时只查询和重传没完成的货号：
//   new（待导入）→ sending（导入请求已发出）→ polling（有任务号，等导入结果）→ imported → created（Ozon 上建出商品）
//   → 价格、库存设好 → done；导入失败的记为 failed，下次重新导入（同货号导入是幂等的）。
// 一个货号做完（建出商品、价格设好、要设库存时库存也设好）才记进台账（ledger.js）。
// 和旧面板不同：不等待。旧面板提交图片后固定等 40 秒，查导入结果和商品时每轮等 4～6 秒，限流时等 20～60 秒，
// 库存「还在审核」时按 8 秒递增等；这里每次「继续」只查一轮，没好的留到下一次，由人隔一会儿再点。
// check（重试前）：导入请求发出后结果不确定（sending）的货号，先按货号查 Ozon 上有没有建出商品，建出来了就不再导入；
// 图片、价格、库存的请求结果不确定时直接重发（Ozon 对同货号是覆盖写）。
import { isSellerApiFallbackEligibleError, trySellerTabFallbackImport } from '../../shared/ozon/seller-tab-publish-fallback.js';
import { createLedger } from './ledger.js';
import { UNKNOWN_OUTCOME } from './messages.js';
import { isRunLost } from './workflow.js';

const RATE_LIMITED = /periodic_limit_exceeded|TOO_MANY_REQUESTS|HTTP 429/iu;
const STOCK_LATER = new Set(['PRODUCT_IS_NOT_CREATED', 'TOO_MANY_REQUESTS', 'NOT_PASS_MODERATION', 'PRODUCT_HAS_NOT_BEEN_TAGGED_YET', 'ITEM_NOT_FOUND']);
const IMPORTED = new Set(['imported', 'partial_success']);
const LISTED = 6;

const errorText = (error) => String(error?.message || error).slice(0, 200);
const unknown = (message) => Object.assign(new Error(message), { outcome: UNKNOWN_OUTCOME });

function initialProgress(plan) {
  const offers = {};
  for (const card of plan.cards) {
    for (const item of card.items) {
      offers[item.offerId] = { card: card.cardBase, state: 'new', taskId: null, productId: 0, priced: false, stocked: false, errors: [] };
    }
  }
  return { pictures: null, offers };
}

function summary(progress, limited) {
  const entries = Object.entries(progress.offers);
  const count = (...states) => entries.filter(([, entry]) => states.includes(entry.state)).length;
  const troubled = entries.filter(([, entry]) => entry.errors.length).map(([offerId, entry]) => `${offerId} ${entry.errors.join(',')}`);
  return [
    `上传还没完成：完成 ${count('done')}/${entries.length}`,
    count('sending', 'polling', 'imported') ? `等 Ozon 处理导入 ${count('sending', 'polling', 'imported')}` : '',
    count('created') ? `已建出、等价格或库存 ${count('created')}` : '',
    count('new') ? `还没导入 ${count('new')}` : '',
    troubled.length ? `有问题的：${troubled.slice(0, LISTED).join('；')}${troubled.length > LISTED ? ` 等 ${troubled.length} 条` : ''}` : '',
    limited ? `Ozon 限流（${limited.slice(0, 80)}），剩下的卡这次没有导入` : '',
    '隔一会儿点「继续」，只查询和重传没完成的货号',
  ].filter(Boolean).join('；');
}

/** send 见 messages.js，storage 见 run-store.js（台账也在 chrome.storage.local）。 */
const AUTO_WAIT_STATES = new Set(['polling', 'imported', 'created']);
const STOP_AUTO_ERROR = /\b(?:429|502)\b|TOO_MANY_REQUESTS|periodic_limit_exceeded/iu;

/** 第 8 阶段是否处于「仅等 Ozon 导入或审核通过」的可后台自动续传状态（遇限流/502 或其它硬错返回 false）。 */
export function canAutoContinueUpload(record) {
  const entry = record?.stages?.upload;
  if (!entry || entry.status !== 'failed' || record.lock) return false;
  if (STOP_AUTO_ERROR.test(String(entry.error?.message || ''))) return false;
  const offers = Object.values(entry.progress?.offers || {});
  if (!offers.length) return false;
  return offers.some((one) => AUTO_WAIT_STATES.has(one?.state))
    && offers.every((one) => one?.state === 'done' || one?.fatal === true || AUTO_WAIT_STATES.has(one?.state));
}

/** Ozon 审核排队时的精简一句话状态（不再把每条货号重复刷两屏）。 */
export function moderationWaitSummary(record, queued = false) {
  const offers = Object.values(record?.stages?.upload?.progress?.offers || {});
  if (!offers.length) {
    return queued
      ? '已移交后台上架队列，可直接切换或关闭当前标签页，后台每 30 秒自动复查并补设价格库存。'
      : '正在等待 Ozon 审核，后台将自动复查并补设库存。';
  }
  const done = offers.filter((one) => one?.state === 'done').length;
  const waiting = offers.length - done;
  return queued
    ? `已完成 ${done}/${offers.length} 个货号，其余 ${waiting} 个已移交后台队列（每 30 秒自动查审核、补设价格库存并同步 ERP，现可直接切换或关闭标签页）。`
    : `已完成 ${done}/${offers.length} 个货号，其余 ${waiting} 个正等待 Ozon 审核（每 30 秒自动复查并补设库存）。`;
}

export function createUploadStage({ send, storage, fastHandoff = false }) {
  if (typeof send !== 'function' || !storage) throw new TypeError('createUploadStage 需要 send 和 storage');
  const ledger = createLedger({ storage });
  const step = (action, payload) => send('ss-erp:direct-publish-step', { action, ...payload });

  async function importCard(card, offers, save) {
    const pending = card.items.filter((item) => offers[item.offerId].state === 'new'
      || (offers[item.offerId].state === 'failed' && !offers[item.offerId].fatal));
    if (!pending.length) return '';
    for (const item of pending) Object.assign(offers[item.offerId], { state: 'sending', taskId: null, errors: [] });
    await save();
    try {
      const imported = await step('import', { items: pending });
      if (!imported?.taskId) throw unknown('Ozon 没有返回导入任务号，导入结果待核对');
      for (const item of pending) Object.assign(offers[item.offerId], { state: 'polling', taskId: imported.taskId });
      await save();
      return '';
    } catch (error) {
      if (isRunLost(error)) throw error;
      if (error?.outcome === UNKNOWN_OUTCOME) throw error;
      const message = errorText(error);
      if (isSellerApiFallbackEligibleError(message) && await trySellerTabFallbackImport({ send, pending, offers, apiErrorMessage: message })) {
        await save();
        return '';
      }
      const limited = RATE_LIMITED.test(message);
      for (const item of pending) Object.assign(offers[item.offerId], limited ? { state: 'new' } : { state: 'failed', errors: [message] });
      await save();
      return limited ? message : '';
    }
  }

  // 查一轮导入结果和商品，建出来的设价格
  async function settleCard(card, offers, save) {
    const entryOf = (item) => offers[item.offerId];
    for (const taskId of new Set(card.items.filter((item) => entryOf(item).state === 'polling').map((item) => entryOf(item).taskId))) {
      const poll = await step('poll', { taskId });
      for (const row of poll?.items || []) {
        const entry = offers[row.offerId];
        if (entry?.state !== 'polling' || entry.taskId !== taskId) continue;
        if (IMPORTED.has(row.status)) entry.state = 'imported';
        else if (row.status === 'failed') Object.assign(entry, { state: 'failed', errors: row.errors?.length ? row.errors : ['导入失败'] });
      }
    }
    const imported = card.items.filter((item) => entryOf(item).state === 'imported').map((item) => item.offerId);
    if (imported.length) {
      const products = await step('products', { offers: imported });
      for (const row of products?.rows || []) {
        if (!imported.includes(row.offerId)) continue;
        if (Array.isArray(row.errors) && row.errors.length && !(Number(row.sku) > 0)) {
          Object.assign(offers[row.offerId], {
            state: 'failed', fatal: true, productId: row.productId || offers[row.offerId].productId || 0,
            errors: row.errors.map((e) => `Ozon 拒审：${e}`),
          });
        } else if (row.productId > 0) {
          Object.assign(offers[row.offerId], { state: 'created', productId: row.productId });
        }
      }
    }
    await save();
    const prices = card.items.filter((item) => entryOf(item).state === 'created' && !entryOf(item).priced);
    if (!prices.length) return;
    try {
      const priced = await step('price', { prices });
      for (const offerId of priced?.ok || []) Object.assign(offers[offerId], { priced: true, errors: [] });
      for (const one of priced?.failed || []) offers[one.offerId].errors = [`价格 ${(one.codes || []).join(',') || '没设上'}`];
    } catch (error) {
      if (isRunLost(error)) throw error;
      for (const item of prices) entryOf(item).errors = [`价格 ${errorText(error)}`];
    }
    await save();
  }

  async function setStock(plan, offers, save) {
    const { count, warehouseId } = plan.stock;
    const due = Object.keys(offers).filter((offerId) => offers[offerId].state === 'created' && offers[offerId].priced && !offers[offerId].stocked);
    if (!(count > 0) || !due.length) return;
    try {
      const stocked = await step('stock', { offers: due, stock: count, warehouseId });
      for (const offerId of stocked?.ok || []) Object.assign(offers[offerId], { stocked: true, errors: [] });
      const checkReject = [];
      for (const one of stocked?.failed || []) {
        const hadPrev = Array.isArray(offers[one.offerId].errors) && offers[one.offerId].errors.length > 0;
        const codes = one.codes || [];
        offers[one.offerId].errors = [codes.length && codes.every((code) => STOCK_LATER.has(code))
          ? '库存等 Ozon 建完或审核完再设' : `库存 ${codes.join(',') || '没设上'}`];
        if (hadPrev) checkReject.push(one.offerId);
      }
      if (checkReject.length) {
        const products = await step('products', { offers: checkReject });
        for (const row of products?.rows || []) {
          if (offers[row.offerId] && Array.isArray(row.errors) && row.errors.length && !(Number(row.sku) > 0)) {
            Object.assign(offers[row.offerId], { state: 'failed', fatal: true, errors: row.errors.map((e) => `Ozon 拒审：${e}`) });
          }
        }
      }
    } catch (error) {
      if (isRunLost(error)) throw error;
      for (const offerId of due) offers[offerId].errors = [`库存 ${errorText(error)}`];
    }
    await save();
  }

  // 做完的货号先记台账，再标成 done：台账记不上时下次「继续」还会再记
  async function finish(ctx, plan, offers, save) {
    const finished = Object.entries(offers).filter(([, entry]) => entry.state === 'created' && entry.priced
      && (entry.stocked || !(plan.stock.count > 0)));
    if (!finished.length) return;
    await ledger.record(ctx.platform, ctx.productId, finished.map(([offerId, entry]) => ({ offerId, cardBase: entry.card, productId: entry.productId })));
    for (const [, entry] of finished) entry.state = 'done';
    await save();
  }

  return Object.freeze({
    run: async (ctx) => {
      const plan = ctx.outputs.review;
      if (!plan?.cards?.length) throw new Error('还没有审核通过的上架条目');
      const isFirstSubmit = !ctx.progress;
      const progress = structuredClone(ctx.progress || initialProgress(plan));
      const { offers } = progress;
      const save = () => ctx.save(progress);
      if (!progress.pictures) {
        progress.pictures = 'sending';
        await save();
        const entries = plan.cards.flatMap((card) => card.items.map((item) => ({ offerId: item.offerId, imageUrls: item.images })));
        await step('pictures', { entries });
        progress.pictures = 'sent';
        await save();
      }
      let limited = '';
      if (fastHandoff && isFirstSubmit) {
        for (const card of plan.cards) {
          if (!limited) limited = await importCard(card, offers, save);
        }
        const entries = Object.entries(offers);
        if (!limited && entries.every(([, entry]) => entry.state === 'polling')) {
          throw new Error(`已提交到 Ozon，已移交后台队列：${summary(progress, '')}`);
        }
        for (const card of plan.cards) await settleCard(card, offers, save);
      } else {
        for (const card of plan.cards) {
          if (!limited) limited = await importCard(card, offers, save);
          await settleCard(card, offers, save);
        }
      }
      await setStock(plan, offers, save);
      await finish(ctx, plan, offers, save);
      const entries = Object.entries(offers);
      if (entries.every(([, entry]) => entry.state === 'done')) {
        return { offers: entries.map(([offerId, entry]) => ({ offerId, cardBase: entry.card, productId: entry.productId })) };
      }
      throw new Error(summary(progress, limited));
    },
    check: async (ctx) => {
      if (!ctx.progress) return undefined;
      const progress = structuredClone(ctx.progress);
      if (progress.pictures === 'sending') progress.pictures = null;
      const unsure = Object.keys(progress.offers).filter((offerId) => progress.offers[offerId].state === 'sending');
      if (unsure.length) {
        const products = await step('products', { offers: unsure });
        const created = new Map((products?.rows || []).filter((row) => row.productId > 0).map((row) => [row.offerId, row.productId]));
        for (const offerId of unsure) {
          Object.assign(progress.offers[offerId], created.has(offerId) ? { state: 'created', productId: created.get(offerId) } : { state: 'new' });
        }
      }
      return progress;
    },
  });
}
