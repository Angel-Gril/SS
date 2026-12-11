// 多店铺 / 店群一键铺货 + Canvas 防雷同水印前端编排与弹窗 UI（挂在 shared/ozon 下供 lanes/jingpu 复用）。
// 复用 fleet-publish.js（分店计划/防撞/独立运行记录）与 anti-dup-canvas.js（3:4 画布重绘/去 EXIF/角落水印），
// 并严格走 ERP 图床转存（hosted:true）与 SW 后台队列按 clientId 隔离执行。
import { hostImage as defaultHostImage } from '../../lanes/jingpu/image-host.js';
import { acceptReview } from '../../lanes/jingpu/review.js';
import { STAGE_STATUS } from '../../lanes/jingpu/stages.js';
import { processImageForAntiDup } from './anti-dup-canvas.js';
import { buildFleetRunRecord, buildFleetStorePlans } from './fleet-publish.js';

const CONCURRENCY = 3;
const ENQUEUE_MSG = 'ss-erp:jingpu-upload-enqueue';
const TICK_MSG = 'ss-erp:jingpu-upload-queue-tick';
const RUN_KEY_PREFIX = 'ss-erp:jingpu:run:v1:';

const text = (v) => String(v ?? '').trim();

function el(tag, props = {}, children = []) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'className') node.className = v;
    else if (k === 'textContent') node.textContent = v;
    else if (k in node) node[k] = v;
    else node.setAttribute(k, v);
  }
  for (const child of children) node.append(child);
  return node;
}

/** 第 4 步视觉分析可单步重跑的条件：视觉为 skipped/failed、第 8 步尚未开始上传、且当前无运行锁。 */
export function canRetryVision(record) {
  if (!record || record.lock) return false;
  const vision = record.stages?.vision?.status;
  const upload = record.stages?.upload?.status;
  const category = record.stages?.category?.status;
  return category === STAGE_STATUS.DONE
    && (vision === STAGE_STATUS.SKIPPED || vision === STAGE_STATUS.FAILED)
    && (!upload || upload === STAGE_STATUS.PENDING);
}

async function runPool(items, limit, worker) {
  let cursor = 0;
  let failed = null;
  const slots = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (!failed) {
      const idx = cursor;
      cursor += 1;
      if (idx >= items.length) return;
      try {
        await worker(items[idx], idx);
      } catch (error) {
        failed = error;
        return;
      }
    }
  });
  await Promise.all(slots);
  if (failed) throw failed;
}

/**
 * 对单个分店计划里的唯一图片执行 Canvas 防雷同重绘 + 水印，并逐张转存到 ERP 图床。
 * 任一张转存失败立即中止抛错（fail-closed），绝不把未托管原图或临时图放进 Ozon 载荷。
 */
export async function applyAntiDupToStorePlan({
  storePlan,
  hostImage,
  processImage = processImageForAntiDup,
  onProgress = () => {},
}) {
  if (!storePlan?.review?.cards?.length) throw new Error('缺少分店铺货计划');
  if (typeof hostImage !== 'function') throw new Error('缺少图片转存函数');
  const uniqueUrls = [];
  const seen = new Set();
  for (const card of storePlan.review.cards) {
    for (const item of card.items || []) {
      for (const url of item.images || []) {
        const clean = text(url);
        if (clean && !seen.has(clean)) { seen.add(clean); uniqueUrls.push(clean); }
      }
    }
  }
  if (!uniqueUrls.length) return storePlan;
  const mapped = new Map();
  let done = 0;
  await runPool(uniqueUrls, CONCURRENCY, async (url, index) => {
    const encoded = await processImage({ url, params: storePlan.antiDupParams });
    const jobId = `fleet-${storePlan.clientId}-${index + 1}`;
    const hosted = await hostImage({ b64: encoded.b64 }, jobId, storePlan.erpShopId);
    if (!hosted?.url) {
      throw new Error(`店铺 ${storePlan.label} 第 ${index + 1} 张防雷同图转存失败：${hosted?.reason || '未知原因'}`);
    }
    mapped.set(url, hosted.url);
    done += 1;
    onProgress({ storeLabel: storePlan.label, done, total: uniqueUrls.length });
  });
  const next = structuredClone(storePlan);
  for (const card of next.review.cards) {
    for (const item of card.items || []) {
      item.images = (item.images || []).map((url) => mapped.get(text(url)) || url);
    }
  }
  return next;
}

/**
 * 店群一键铺货端到端编排：校验审核表 → 生成分店计划 → 按需防雷同画布重构+转存 → 写分店独立运行记录 → 逐店入 SW 后台队列。
 */
export async function submitFleetPublish({
  platform,
  productId,
  baseRecord,
  prepared,
  confirmation,
  allowedImages,
  targets,
  antiDup = true,
  storage,
  send,
  processImage = processImageForAntiDup,
  hostImage = (source, jobId, shopId) => defaultHostImage(send, source, jobId, shopId),
  onProgress = () => {},
}) {
  const baseReview = acceptReview(confirmation, prepared, allowedImages);
  const rawPlans = buildFleetStorePlans({ baseReview, targets, antiDup });
  const plans = [];
  for (const plan of rawPlans) {
    const needsCanvas = Boolean(antiDup || plan.antiDupParams?.watermarkText);
    if (needsCanvas) {
      onProgress(`正在为「${plan.label}」生成防雷同指纹与水印图…`);
      plans.push(await applyAntiDupToStorePlan({
        storePlan: plan,
        hostImage,
        processImage,
        onProgress: ({ storeLabel, done, total }) => onProgress(`「${storeLabel}」防雷同图片转存 ${done}/${total}…`),
      }));
    } else {
      plans.push(plan);
    }
  }

  const cleanPlatform = text(platform).toLowerCase();
  const cleanProductId = text(productId);
  const enqueued = [];
  let snapshot = null;
  for (const plan of plans) {
    const fleetRecord = buildFleetRunRecord({ platform: cleanPlatform, productId: cleanProductId, storePlan: plan, baseRecord });
    await storage.set(`${RUN_KEY_PREFIX}${cleanPlatform}:${cleanProductId}:${plan.clientId}`, fleetRecord);
    const title = plan.review.cards[0]?.items[0]?.name || `${cleanPlatform} #${cleanProductId}`;
    snapshot = await send(ENQUEUE_MSG, {
      platform: cleanPlatform,
      productId: cleanProductId,
      title,
      clientId: plan.clientId,
      erpShopId: plan.erpShopId || '',
      storeLabel: plan.label,
      fleet: true,
    });
    enqueued.push({ clientId: plan.clientId, label: plan.label, offerCount: plan.review.cards.reduce((s, c) => s + c.items.length, 0) });
  }
  snapshot = await send(TICK_MSG, { reason: 'fleet-submit' }).catch(() => snapshot);
  return { enqueued, plans, snapshot };
}

/** 绑定精铺工作台的「多店铺 / 店群一键铺货 & Canvas 防雷同水印」弹窗 UI。 */
export function createFleetDialog({
  dialog,
  openBtn,
  closeBtn,
  body,
  submitBtn,
  statusEl,
  readStores,
  getReviewContext,
  storage,
  send,
  onEnqueued,
  report,
}) {
  let busy = false;
  let storeRows = [];
  let antiDupInput = null;

  const setStatus = (msg) => { if (statusEl) statusEl.textContent = msg; };

  function buildTargetRow(store, index, activeClientId, defaultStock, defaultWarehouseId) {
    const isActive = store.clientId === activeClientId;
    const checked = el('input', { type: 'checkbox', checked: true });
    const prefix = el('input', { type: 'text', maxLength: 16, value: isActive ? '' : `S${index + 1}-`, placeholder: '留空/如 S2-' });
    const pct = el('input', { type: 'number', min: '30', max: '500', step: '1', value: isActive ? '100' : String(100 + index * 5) });
    const delta = el('input', { type: 'number', step: '0.5', value: '0' });
    const suffix = el('input', { type: 'text', maxLength: 30, value: '', placeholder: '可选标题尾词' });
    const watermark = el('input', { type: 'text', maxLength: 40, value: '', placeholder: '可选角落水印' });
    const stock = el('input', {
      type: 'number', min: '0', max: '100000', step: '1',
      value: String(store.defaultStock !== undefined ? store.defaultStock : defaultStock),
    });
    const warehouse = el('input', {
      type: 'number', min: '0', step: '1',
      value: String(store.defaultWarehouseId || defaultWarehouseId || ''),
      placeholder: '仓库 ID',
    });
    const row = el('tr', {}, [
      el('td', {}, [checked]),
      el('td', {}, [
        el('strong', { textContent: store.label || `店铺 ${store.clientId}` }),
        el('div', { className: 'jingpu-hint', textContent: `${store.clientId}${isActive ? ' · 当前' : ''}` }),
      ]),
      el('td', {}, [prefix]),
      el('td', {}, [pct]),
      el('td', {}, [delta]),
      el('td', {}, [suffix]),
      el('td', {}, [watermark]),
      el('td', {}, [stock]),
      el('td', {}, [warehouse]),
    ]);
    return {
      store, row,
      readTarget: () => (checked.checked ? {
        clientId: store.clientId,
        erpShopId: store.erpShopId || '',
        label: store.label || `店铺 ${store.clientId}`,
        offerPrefix: prefix.value.trim(),
        priceMultiplierPct: Number(pct.value) || 100,
        priceDeltaCny: Number(delta.value) || 0,
        titleSuffix: suffix.value.trim(),
        watermarkText: watermark.value.trim(),
        stock: Number(stock.value),
        warehouseId: Number(warehouse.value) || null,
      } : null),
    };
  }

  async function open() {
    const ctx = await getReviewContext();
    if (!ctx?.prepared) { report('当前商品还没有审核草稿，无法店群铺货。'); return; }
    const storeState = await readStores();
    const stores = storeState?.stores || [];
    if (!stores.length) { report('请先在「设置 → 直连密钥」添加至少一个 Ozon 店铺。'); return; }

    antiDupInput = el('input', { type: 'checkbox', checked: true });
    const antiDupRow = el('label', { className: 'jingpu-check-row' }, [
      antiDupInput,
      ' 启用 Canvas 防雷同画布重构（3:4 微裁切 + 色调扰动 + 去 EXIF + 分店首图轮换 + 角落水印）',
    ]);
    const defaultStock = Number(ctx.confirmation?.stock ?? ctx.prepared.stock ?? 10);
    const defaultWh = Number(ctx.confirmation?.warehouseId || ctx.prepared.warehouseId || 0);
    storeRows = stores.map((s, i) => buildTargetRow(s, i, storeState.activeClientId, defaultStock, defaultWh));
    const table = el('div', { className: 'jingpu-table-wrap jingpu-fleet-table-wrap' }, [
      el('table', { className: 'jingpu-table jingpu-fleet-table' }, [
        el('thead', {}, [el('tr', {}, [
          '选', '店铺', '货号前缀', '售价%', '差价¥', '标题尾词', '角落水印', '库存', '仓库ID',
        ].map((h) => el('th', { scope: 'col', textContent: h })))]),
        el('tbody', {}, storeRows.map((one) => one.row)),
      ]),
    ]);
    const tip = el('p', {
      className: 'jingpu-hint',
      textContent: '提示：仅勾选 1 家店并填水印即可单店防雷同加水印上架；勾选多家店时将按店铺独立前缀、差价与指纹图并行移交 SW 后台队列，互不串店。',
    });
    body.replaceChildren(antiDupRow, table, tip);
    setStatus(`已加载 ${stores.length} 个已保存店铺，勾选目标店铺并核对参数后点击「一键铺货入队」。`);
    if (submitBtn) submitBtn.disabled = false;
    dialog.showModal();
  }

  async function submit() {
    if (busy) return;
    const targets = storeRows.map((one) => one.readTarget()).filter(Boolean);
    if (!targets.length) { setStatus('请至少勾选一个目标店铺。'); return; }
    const ctx = await getReviewContext();
    if (!ctx?.prepared) { setStatus('审核草稿已失效，请重新打开。'); return; }
    busy = true;
    if (submitBtn) submitBtn.disabled = true;
    try {
      const result = await submitFleetPublish({
        platform: ctx.platform,
        productId: ctx.productId,
        baseRecord: ctx.record,
        prepared: ctx.prepared,
        confirmation: ctx.confirmation,
        allowedImages: ctx.allowedImages,
        targets,
        antiDup: Boolean(antiDupInput?.checked),
        storage,
        send,
        onProgress: setStatus,
      });
      const names = result.enqueued.map((x) => `${x.label}(${x.offerCount}货号)`).join('、');
      report(`已提交店群铺货入后台队列（${result.enqueued.length} 家店）：${names}。`);
      if (typeof onEnqueued === 'function') onEnqueued(result.snapshot);
      dialog.close();
    } catch (error) {
      setStatus(String(error?.message || error || '店群铺货提交失败').slice(0, 260));
    } finally {
      busy = false;
      if (submitBtn) submitBtn.disabled = false;
    }
  }

  openBtn?.addEventListener('click', () => { open().catch((e) => report(String(e?.message || e))); });
  closeBtn?.addEventListener('click', () => { if (!busy) dialog.close(); });
  submitBtn?.addEventListener('click', () => { submit().catch((e) => setStatus(String(e?.message || e))); });
  return Object.freeze({ open, submit });
}
