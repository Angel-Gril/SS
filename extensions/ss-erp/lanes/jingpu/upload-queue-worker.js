// 精铺上架 Service Worker 后台异步上架队列执行器（经典脚本，由 background/service-worker.js 经 importScripts 加载）。
// 职责：
//   - 持久化队列状态到 chrome.storage.local['ss-erp:jingpu:upload-queue:v1']；
//   - 通过 MV3 chrome.alarms（每 30 秒）自动驱动未完成任务走完第 8 阶段（poll → products → price → stock → 台账）
//     与第 9 阶段（ERP 同步），卖家提交后 ~2 秒即可切换或关闭 1688 标签页；
//   - 严格多店铺隔离：每条任务绑定提交时的 clientId（及可选 erpShopId），绝不因前台切换或删店而串店；
//   - 与前台同源共享 navigator.locks 互斥锁，前台持锁时跳过绝不超时强解锁；遇 429/502 立刻暂停并停止本轮其余任务。
(function (root) {
  'use strict';

  const UPLOAD_QUEUE_KEY = 'ss-erp:jingpu:upload-queue:v1';
  const UPLOAD_QUEUE_ALARM = 'ss-erp-jingpu-upload-queue';
  const OZON_STORES_KEY = 'ss-erp:jingpu:ozon-stores:v1';
  const DIRECT_CREDENTIALS_KEY = 'ss-erp:ozon:direct-credentials:v1';
  const RUN_KEY_PREFIX = 'ss-erp:jingpu:run:v1:';
  const LEDGER_KEY_PREFIX = 'ss-erp:jingpu:ledger:v1:';
  const PLATFORM_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/u;
  const PRODUCT_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/u;
  const CLIENT_ID_PATTERN = /^\d{4,12}$/u;
  const SHOP_ID_PATTERN = /^[A-Za-z0-9_-]{4,64}$/u;
  const STOP_AUTO_ERROR = /\b(?:429|502)\b|TOO_MANY_REQUESTS|periodic_limit_exceeded/iu;
  const STOCK_LATER = new Set(['PRODUCT_IS_NOT_CREATED', 'TOO_MANY_REQUESTS', 'NOT_PASS_MODERATION']);
  const IMPORTED = new Set(['imported', 'partial_success']);
  const AUTO_WAIT_STATES = new Set(['polling', 'imported', 'created']);
  const ACTIVE_JOB_STATUSES = new Set(['queued', 'polling', 'syncing']);
  const MAX_JOBS = 60;
  const MAX_SYNC_ITEMS = 100;
  const MAX_SYNC_IMAGES = 15;
  const RUN_LOST = 'JINGPU_RUN_LOST';

  const text = (v) => String(v ?? '').trim();
  const errorText = (e) => String((e && e.message) || e || '未知错误').slice(0, 240);
  const positiveId = (v) => (Number.isSafeInteger(Number(v)) && Number(v) > 0 ? Number(v) : null);

  function sourceKey(prefix, platform, productId) {
    if (!PLATFORM_PATTERN.test(platform) || !PRODUCT_ID_PATTERN.test(productId)) throw new Error('来源商品标识无效');
    return `${prefix}${platform}:${productId}`;
  }
  const runKey = (platform, productId, fleetClientId = '') => sourceKey(RUN_KEY_PREFIX, platform, productId)
    + (fleetClientId && CLIENT_ID_PATTERN.test(fleetClientId) ? `:${fleetClientId}` : '');
  const jobRunKey = (job) => runKey(job.platform, job.productId, job.fleet ? job.clientId : '');
  const ledgerKey = (platform, productId) => sourceKey(LEDGER_KEY_PREFIX, platform, productId);

  function pageUrlOf(value) {
    try {
      const url = new URL(text(value));
      if (url.protocol !== 'https:' || url.username || url.password) return '';
      url.search = '';
      url.hash = '';
      return url.href.length <= 2000 ? url.href : '';
    } catch { return ''; }
  }

  function httpsUrls(list) {
    return (Array.isArray(list) ? list : []).map(text)
      .filter((url) => /^https:\/\/\S+$/u.test(url) && url.length <= 2000).slice(0, MAX_SYNC_IMAGES);
  }

  function summarizeOffers(offers) {
    const entries = Object.entries(offers || {});
    const count = (...states) => entries.filter(([, one]) => one && states.includes(one.state)).length;
    const done = count('done');
    const total = entries.length;
    const troubled = entries.filter(([, one]) => Array.isArray(one?.errors) && one.errors.length)
      .map(([id, one]) => `${id} ${one.errors.join(',')}`);
    const message = [
      `上传还没完成：完成 ${done}/${total}`,
      count('sending', 'polling', 'imported') ? `等 Ozon 处理导入 ${count('sending', 'polling', 'imported')}` : '',
      count('created') ? `已建出、等价格或库存 ${count('created')}` : '',
      count('new') ? `还没导入 ${count('new')}` : '',
      troubled.length ? `有问题的：${troubled.slice(0, 6).join('；')}${troubled.length > 6 ? ` 等 ${troubled.length} 条` : ''}` : '',
    ].filter(Boolean).join('；');
    return { done, total, message };
  }

  function offersWaitable(offers) {
    const list = Object.values(offers || {});
    return list.length > 0 && list.some((one) => AUTO_WAIT_STATES.has(one?.state))
      && list.every((one) => one?.state === 'done' || one?.fatal === true || AUTO_WAIT_STATES.has(one?.state));
  }

  function markFatalRow(entry, row) {
    if (!entry || !Array.isArray(row?.errors) || !row.errors.length || Number(row?.sku) > 0) return false;
    Object.assign(entry, { state: 'failed', fatal: true, productId: row.productId || entry.productId || 0, errors: row.errors.map((e) => `Ozon 拒审：${e}`) });
    return true;
  }

  function buildSyncPayload({ platform, productId, record, shopId }) {
    const offers = Array.isArray(record?.stages?.upload?.output?.offers) ? record.stages.upload.output.offers : [];
    if (!offers.length) throw new Error('第 8 阶段没有做完的货号，没有可同步的');
    const reviewed = new Map((record?.stages?.review?.output?.cards || []).flatMap((c) => c.items || []).map((i) => [i.offerId, i]));
    const items = offers.slice(0, MAX_SYNC_ITEMS).map((offer) => {
      const item = reviewed.get(offer.offerId) || {};
      const id = positiveId(offer.productId);
      const price = text(item.price);
      const oldPrice = text(item.oldPrice);
      const currency = text(item.currency).toUpperCase();
      return {
        offerId: text(offer.offerId).slice(0, 200),
        ...(id ? { productId: String(id) } : {}),
        ...(price ? { price: price.slice(0, 40) } : {}),
        ...(oldPrice ? { oldPrice: oldPrice.slice(0, 40) } : {}),
        ...(currency.length >= 3 ? { currency: currency.slice(0, 8) } : {}),
        images: httpsUrls(item.images),
      };
    });
    const title = text(offers.map((o) => reviewed.get(o.offerId)?.name).find((n) => text(n))).slice(0, 500);
    if (!title) throw new Error('上架的货号没有标题，没有同步');
    const sourceUrl = pageUrlOf(record?.stages?.collect?.output?.sourceUrl);
    const categoryId = positiveId(record?.stages?.category?.output?.categoryId);
    const typeId = positiveId(record?.stages?.category?.output?.typeId);
    const cleanShopId = SHOP_ID_PATTERN.test(text(shopId)) ? text(shopId) : '';
    const payload = {
      sourcePlatform: text(platform).toLowerCase(),
      sourceProductId: text(productId),
      ...(cleanShopId ? { shopId: cleanShopId } : {}),
      ...(sourceUrl ? { sourceUrl } : {}),
      title,
      ...(categoryId ? { categoryId } : {}),
      ...(typeId ? { typeId } : {}),
      items,
    };
    const notes = offers.length > MAX_SYNC_ITEMS ? [`ERP 一次最多收 ${MAX_SYNC_ITEMS} 个货号，后面 ${offers.length - MAX_SYNC_ITEMS} 个没有同步`] : [];
    return { payload, notes };
  }

  function createUploadQueueWorker({
    chrome: chromeApi = root.chrome,
    navigator: navApi = root.navigator,
    runPublishStep,
    syncDirectListing,
    now = Date.now,
    newRunId = () => root.crypto.randomUUID(),
  }) {
    if (typeof runPublishStep !== 'function') throw new TypeError('createUploadQueueWorker 需要 runPublishStep');
    if (typeof syncDirectListing !== 'function') throw new TypeError('createUploadQueueWorker 需要 syncDirectListing');
    let tickInFlight = null;

    const getLocal = async (key) => (await chromeApi.storage.local.get(key))?.[key];
    const setLocal = (key, value) => chromeApi.storage.local.set({ [key]: value });
    const withLock = (name, task) => (navApi?.locks?.request ? navApi.locks.request(name, task) : Promise.resolve().then(task));

    async function readQueueRaw() {
      const raw = await getLocal(UPLOAD_QUEUE_KEY);
      return { schemaVersion: 1, jobs: Array.isArray(raw?.jobs) ? raw.jobs.filter((j) => j && typeof j.id === 'string') : [] };
    }

    function updateQueue(mutate) {
      return withLock(UPLOAD_QUEUE_KEY, async () => {
        const state = await readQueueRaw();
        if (mutate(state) !== false) {
          if (state.jobs.length > MAX_JOBS) {
            const active = state.jobs.filter((j) => ACTIVE_JOB_STATUSES.has(j.status));
            const rest = state.jobs.filter((j) => !ACTIVE_JOB_STATUSES.has(j.status)).slice(-(MAX_JOBS - active.length));
            state.jobs = [...rest, ...active].slice(-MAX_JOBS);
          }
          await setLocal(UPLOAD_QUEUE_KEY, state);
        }
        return state;
      });
    }

    async function reconcileAlarm(state) {
      const queue = state || (await readQueueRaw());
      const hasActive = queue.jobs.some((j) => ACTIVE_JOB_STATUSES.has(j.status));
      if (!chromeApi?.alarms) return hasActive;
      if (hasActive) {
        const existing = chromeApi.alarms.get ? await chromeApi.alarms.get(UPLOAD_QUEUE_ALARM) : null;
        if (!existing) await chromeApi.alarms.create(UPLOAD_QUEUE_ALARM, { delayInMinutes: 0.5, periodInMinutes: 0.5 });
      } else {
        await chromeApi.alarms.clear(UPLOAD_QUEUE_ALARM);
      }
      return hasActive;
    }

    const snapshotOf = (state, alarmActive) => {
      const jobs = (state.jobs || []).map((j) => ({ ...j }));
      return { schemaVersion: 1, jobs, activeCount: jobs.filter((j) => ACTIVE_JOB_STATUSES.has(j.status)).length, alarmActive: Boolean(alarmActive) };
    };

    async function resolveStoreCredentials(clientId) {
      const targetId = text(clientId);
      if (!CLIENT_ID_PATTERN.test(targetId)) throw new Error('队列任务缺少有效的 Ozon Client-Id，任务已暂停');
      const stores = Array.isArray((await getLocal(OZON_STORES_KEY))?.stores) ? (await getLocal(OZON_STORES_KEY)).stores : [];
      const matched = stores.find((s) => s && text(s.clientId) === targetId && text(s.apiKey).length >= 20);
      if (matched) {
        return {
          clientId: targetId,
          apiKey: text(matched.apiKey),
          label: text(matched.label) || `店铺 ${targetId}`,
          erpShopId: SHOP_ID_PATTERN.test(text(matched.erpShopId)) ? text(matched.erpShopId) : '',
        };
      }
      const direct = await getLocal(DIRECT_CREDENTIALS_KEY);
      if (direct && text(direct.clientId) === targetId && text(direct.apiKey).length >= 20) {
        return { clientId: targetId, apiKey: text(direct.apiKey), label: text(direct.label) || `店铺 ${targetId}`, erpShopId: '' };
      }
      throw new Error(`找不到店铺 ${targetId} 的直连凭据（可能已删除），任务已暂停`);
    }

    async function recordLedger(platform, productId, entries) {
      if (!entries.length) return;
      const key = ledgerKey(platform, productId);
      await withLock(key, async () => {
        const existing = await getLocal(key);
        if (existing != null && (typeof existing !== 'object' || Array.isArray(existing)
          || existing.platform !== platform || existing.productId !== productId
          || !existing.offers || typeof existing.offers !== 'object' || Array.isArray(existing.offers))) {
          throw new Error(`上架台账已损坏，没有改动它：${key}`);
        }
        const record = existing ? { ...existing, offers: { ...existing.offers } } : { platform, productId, offers: {} };
        const at = new Date(now()).toISOString();
        for (const item of entries) record.offers[item.offerId] = { cardBase: item.cardBase, productId: item.productId, at };
        await setLocal(key, record);
      });
    }

    async function mutateRunIfHolder(job, runId, mutate) {
      const key = jobRunKey(job);
      let held = false;
      const record = await withLock(key, async () => {
        const current = await getLocal(key);
        if (!current || !current.lock || current.lock.runId !== runId) return current || null;
        held = true;
        if (mutate(current) === false) return current;
        current.updatedAt = now();
        await setLocal(key, current);
        return current;
      });
      return held ? record : null;
    }

    const patchJob = (id, patch) => updateQueue((state) => {
      const job = state.jobs.find((one) => one.id === id);
      if (!job) return false;
      Object.assign(job, patch, { updatedAt: now() });
    });

    async function runUploadPass(job, record, runId, step) {
      const plan = record.stages.review.output;
      if (!plan?.cards?.length) throw new Error('缺少审核通过的上架条目');
      const progress = structuredClone(record.stages.upload.progress || { pictures: null, offers: {} });
      const offers = progress.offers || {};
      const save = async () => {
        const saved = await mutateRunIfHolder(job, runId, (c) => { c.stages.upload.progress = structuredClone(progress); });
        if (!saved) throw Object.assign(new Error('本次运行已被放弃，后台停止写入'), { code: RUN_LOST });
      };

      if (progress.pictures === 'sending') progress.pictures = null;
      const unsure = Object.keys(offers).filter((id) => offers[id]?.state === 'sending');
      if (unsure.length) {
        const products = await step({ action: 'products', offers: unsure });
        const created = new Map((products?.rows || []).filter((r) => r.productId > 0).map((r) => [r.offerId, r.productId]));
        for (const id of unsure) Object.assign(offers[id], created.has(id) ? { state: 'created', productId: created.get(id) } : { state: 'new' });
        await save();
      }
      if (!progress.pictures) {
        progress.pictures = 'sending';
        await save();
        await step({ action: 'pictures', entries: plan.cards.flatMap((c) => c.items.map((i) => ({ offerId: i.offerId, imageUrls: i.images }))) });
        progress.pictures = 'sent';
        await save();
      }

      for (const card of plan.cards) {
        const pendingImport = card.items.filter((i) => offers[i.offerId]?.state === 'new'
          || (offers[i.offerId]?.state === 'failed' && !offers[i.offerId]?.fatal));
        if (pendingImport.length) {
          for (const i of pendingImport) Object.assign(offers[i.offerId], { state: 'sending', taskId: null, errors: [] });
          await save();
          try {
            const imported = await step({ action: 'import', items: pendingImport });
            if (!imported?.taskId) throw new Error('Ozon 没有返回导入任务号，导入结果待核对');
            for (const i of pendingImport) Object.assign(offers[i.offerId], { state: 'polling', taskId: imported.taskId });
            await save();
          } catch (error) {
            if (error?.code === RUN_LOST) throw error;
            const msg = errorText(error);
            if (STOP_AUTO_ERROR.test(msg)) {
              for (const i of pendingImport) Object.assign(offers[i.offerId], { state: 'new' });
              await save();
              throw error;
            }
            for (const i of pendingImport) Object.assign(offers[i.offerId], { state: 'failed', errors: [msg] });
            await save();
          }
        }

        const taskIds = [...new Set(card.items.filter((i) => offers[i.offerId]?.state === 'polling' && offers[i.offerId]?.taskId)
          .map((i) => offers[i.offerId].taskId))];
        for (const taskId of taskIds) {
          const poll = await step({ action: 'poll', taskId });
          for (const row of poll?.items || []) {
            const entry = offers[row.offerId];
            if (!entry || entry.state !== 'polling' || entry.taskId !== taskId) continue;
            if (IMPORTED.has(row.status)) entry.state = 'imported';
            else if (row.status === 'failed') Object.assign(entry, { state: 'failed', errors: row.errors?.length ? row.errors : ['导入失败'] });
          }
        }
        const importedIds = card.items.filter((i) => offers[i.offerId]?.state === 'imported').map((i) => i.offerId);
        if (importedIds.length) {
          const products = await step({ action: 'products', offers: importedIds });
          for (const row of products?.rows || []) {
            if (!importedIds.includes(row.offerId)) continue;
            if (!markFatalRow(offers[row.offerId], row) && row.productId > 0) Object.assign(offers[row.offerId], { state: 'created', productId: row.productId });
          }
        }
        await save();

        const duePrices = card.items.filter((i) => offers[i.offerId]?.state === 'created' && !offers[i.offerId]?.priced);
        if (duePrices.length) {
          try {
            const priced = await step({ action: 'price', prices: duePrices });
            for (const id of priced?.ok || []) Object.assign(offers[id], { priced: true, errors: [] });
            for (const one of priced?.failed || []) offers[one.offerId].errors = [`价格 ${(one.codes || []).join(',') || '没设上'}`];
          } catch (error) {
            if (error?.code === RUN_LOST || STOP_AUTO_ERROR.test(errorText(error))) throw error;
            for (const i of duePrices) offers[i.offerId].errors = [`价格 ${errorText(error)}`];
          }
          await save();
        }
      }

      const stockCount = Number(plan.stock?.count) || 0;
      const dueStock = Object.keys(offers).filter((id) => offers[id]?.state === 'created' && offers[id]?.priced && !offers[id]?.stocked);
      if (stockCount > 0 && dueStock.length) {
        try {
          const stocked = await step({ action: 'stock', offers: dueStock, stock: stockCount, warehouseId: plan.stock?.warehouseId });
          for (const id of stocked?.ok || []) Object.assign(offers[id], { stocked: true, errors: [] });
          for (const one of stocked?.failed || []) {
            const codes = one.codes || [];
            offers[one.offerId].errors = [codes.length && codes.every((c) => STOCK_LATER.has(c))
              ? '库存等 Ozon 建完或审核完再设' : `库存 ${codes.join(',') || '没设上'}`];
          }
        } catch (error) {
          if (error?.code === RUN_LOST || STOP_AUTO_ERROR.test(errorText(error))) throw error;
          for (const id of dueStock) offers[id].errors = [`库存 ${errorText(error)}`];
        }
        await save();
      }

      const stuckCreated = Object.keys(offers).filter((id) => offers[id]?.state === 'created' && offers[id]?.errors?.length);
      if (stuckCreated.length) {
        try {
          const products = await step({ action: 'products', offers: stuckCreated });
          for (const row of products?.rows || []) markFatalRow(offers[row.offerId], row);
        } catch (error) {
          if (error?.code === RUN_LOST || STOP_AUTO_ERROR.test(errorText(error))) throw error;
        }
        await save();
      }

      const finished = Object.entries(offers).filter(([, e]) => e?.state === 'created' && e?.priced && (e?.stocked || !(stockCount > 0)));
      if (finished.length) {
        await recordLedger(job.platform, job.productId, finished.map(([offerId, e]) => ({ offerId, cardBase: e.card, productId: e.productId })));
        for (const [, e] of finished) e.state = 'done';
        await save();
      }
      return offers;
    }

    async function processJob(job) {
      let credentials;
      try { credentials = await resolveStoreCredentials(job.clientId); } catch (error) {
        await patchJob(job.id, { status: 'paused', lastMessage: errorText(error) });
        return { stopTick: false };
      }

      const key = jobRunKey(job);
      const runId = `sw-${newRunId()}`;
      let acquired = null;
      let statusFlag = '';

      await withLock(key, async () => {
        const current = await getLocal(key);
        if (!current?.stages?.review || !current?.stages?.upload) { statusFlag = 'missing'; return; }
        if (current.stages.upload.status === 'done' && ['done', 'skipped'].includes(current.stages.sync.status)) {
          statusFlag = 'alreadyDone';
          acquired = current;
          return;
        }
        if (current.lock) { statusFlag = 'locked'; return; }
        current.lock = { runId, startedAt: now(), pauseRequested: false, owner: 'sw-queue' };
        if (current.stages.upload.status !== 'done') {
          current.stages.upload.status = 'running';
          current.stages.upload.attempts = (Number(current.stages.upload.attempts) || 0) + 1;
          current.stages.upload.error = null;
        }
        current.updatedAt = now();
        await setLocal(key, current);
        acquired = structuredClone(current);
      });

      if (statusFlag === 'missing') {
        await patchJob(job.id, { status: 'failed', lastMessage: '找不到该商品的本地上架记录' });
        return { stopTick: false };
      }
      if (statusFlag === 'alreadyDone') {
        const offers = acquired.stages.upload.output?.offers || [];
        await patchJob(job.id, {
          status: 'done', offersDone: offers.length, offersTotal: offers.length || job.offersTotal,
          syncStatus: acquired.stages.sync.status, supplyGoodsId: text(acquired.stages.sync.output?.supplyGoodsId),
          lastMessage: `已上架 ${offers.length} 个货号`, completedAt: job.completedAt || now(),
        });
        return { stopTick: false };
      }
      if (statusFlag === 'locked') return { stopTick: false };

      let stopTick = false;
      try {
        let record = acquired;
        let partialFail = null;
        if (record.stages.upload.status !== 'done') {
          const offers = await runUploadPass(job, record, runId, (p) => runPublishStep(p, { credentials }));
          const stats = summarizeOffers(offers);
          if (stats.done < stats.total) {
            const waitable = offersWaitable(offers) && !STOP_AUTO_ERROR.test(stats.message);
            const doneOffers = Object.entries(offers).filter(([, e]) => e?.state === 'done')
              .map(([offerId, e]) => ({ offerId, cardBase: e.card, productId: e.productId }));
            record = await mutateRunIfHolder(job, runId, (c) => {
              c.stages.upload.status = 'failed';
              c.stages.upload.error = { message: stats.message };
              if (!waitable && doneOffers.length) c.stages.upload.output = { offers: doneOffers };
            });
            if (waitable || !doneOffers.length) {
              await patchJob(job.id, {
                status: waitable ? 'polling' : 'failed',
                offersDone: stats.done, offersTotal: stats.total, attempts: (Number(job.attempts) || 0) + 1,
                lastMessage: waitable ? `已完成 ${stats.done}/${stats.total} 个货号，其余等待 Ozon 审核（每 30 秒自动复查）` : stats.message,
              });
              return { stopTick: false };
            }
            if (!record) throw Object.assign(new Error('本次运行已被放弃'), { code: RUN_LOST });
            partialFail = stats;
          } else {
            const outputOffers = Object.entries(offers).map(([offerId, e]) => ({ offerId, cardBase: e.card, productId: e.productId }));
            record = await mutateRunIfHolder(job, runId, (c) => {
              c.stages.upload.status = 'done';
              c.stages.upload.output = { offers: outputOffers };
              c.stages.upload.error = null;
            });
            if (!record) throw Object.assign(new Error('本次运行已被放弃'), { code: RUN_LOST });
          }
        }

        const totalOffers = record.stages.upload.output?.offers?.length || job.offersTotal;
        const reportedTotal = partialFail ? partialFail.total : totalOffers;
        await patchJob(job.id, { status: 'syncing', offersDone: totalOffers, offersTotal: reportedTotal, lastMessage: 'Ozon 上架已完成，正在同步到 ERP…' });
        let syncStatus = 'done';
        let supplyGoodsId = '';
        let syncNote = '';
        try {
          const { payload, notes } = buildSyncPayload({ platform: job.platform, productId: job.productId, record, shopId: job.erpShopId || credentials.erpShopId });
          const result = await syncDirectListing(payload);
          supplyGoodsId = text(result?.supplyGoodsId);
          await mutateRunIfHolder(job, runId, (c) => {
            c.stages.sync.status = 'done';
            c.stages.sync.attempts = (Number(c.stages.sync.attempts) || 0) + 1;
            c.stages.sync.output = { supplyGoodsId, created: result?.created === true, itemCount: Number(result?.itemCount) || 0, notes };
            c.stages.sync.error = null;
          });
        } catch (error) {
          if (error?.code === RUN_LOST) throw error;
          syncStatus = 'skipped';
          syncNote = errorText(error);
          await mutateRunIfHolder(job, runId, (c) => {
            c.stages.sync.status = 'skipped';
            c.stages.sync.attempts = (Number(c.stages.sync.attempts) || 0) + 1;
            c.stages.sync.error = { message: `上架已经完成，结果没记到 ERP：${syncNote}` };
          });
        }
        const okPrefix = syncStatus === 'done'
          ? `已上架 ${totalOffers}${partialFail ? `/${reportedTotal}` : ''} 个货号并同步 ERP${supplyGoodsId ? `（${supplyGoodsId}）` : ''}`
          : `已上架 ${totalOffers}${partialFail ? `/${reportedTotal}` : ''} 个货号（ERP 同步已跳过：${syncNote}）`;
        await patchJob(job.id, {
          status: partialFail ? 'failed' : 'done', offersDone: totalOffers, offersTotal: reportedTotal, syncStatus, supplyGoodsId,
          completedAt: partialFail ? 0 : now(), attempts: (Number(job.attempts) || 0) + 1,
          lastMessage: partialFail ? `${okPrefix}；${partialFail.message}` : okPrefix,
        });
      } catch (error) {
        if (error?.code === RUN_LOST) {
          await patchJob(job.id, { status: 'paused', lastMessage: '前台已放弃本次运行，后台已停止' });
        } else {
          const msg = errorText(error);
          const rateLimited = STOP_AUTO_ERROR.test(msg);
          if (rateLimited) stopTick = true;
          await mutateRunIfHolder(job, runId, (c) => {
            if (c.stages.upload.status === 'running') { c.stages.upload.status = 'failed'; c.stages.upload.error = { message: msg }; }
          });
          await patchJob(job.id, {
            status: rateLimited ? 'paused' : 'failed', attempts: (Number(job.attempts) || 0) + 1,
            lastMessage: rateLimited ? `触发 Ozon 限流/上游异常，已自动暂停：${msg}` : msg,
          });
        }
      } finally {
        await mutateRunIfHolder(job, runId, (c) => { c.lock = null; });
      }
      return { stopTick };
    }

    async function enqueue(input) {
      const platform = text(input?.platform).toLowerCase();
      const productId = text(input?.productId);
      const clientId = text(input?.clientId);
      if (!PLATFORM_PATTERN.test(platform) || !PRODUCT_ID_PATTERN.test(productId)) throw new Error('来源商品标识无效，无法加入后台队列');
      if (!CLIENT_ID_PATTERN.test(clientId)) throw new Error('缺少有效的 Ozon 店铺 Client-Id，无法加入后台队列');
      const fleet = input?.fleet === true;
      const record = await getLocal(runKey(platform, productId, fleet ? clientId : ''));
      const stats = summarizeOffers(record?.stages?.upload?.progress?.offers || {});
      const title = text(input?.title || record?.stages?.review?.output?.cards?.[0]?.items?.[0]?.name
        || record?.stages?.collect?.output?.product?.global_data?.product_name || `${platform} #${productId}`).slice(0, 120);
      const erpShopId = SHOP_ID_PATTERN.test(text(input?.erpShopId)) ? text(input.erpShopId) : '';
      const storeLabel = text(input?.storeLabel).slice(0, 60) || `店铺 ${clientId}`;
      const id = fleet ? `${platform}:${productId}:${clientId}` : `${platform}:${productId}`;
      const ts = now();
      const state = await updateQueue((queue) => {
        const idx = queue.jobs.findIndex((one) => one.id === id);
        const entry = {
          id, platform, productId, title, clientId, erpShopId, storeLabel, fleet, status: 'queued',
          offersDone: stats.done, offersTotal: stats.total, attempts: 0, syncStatus: '', supplyGoodsId: '',
          enqueuedAt: idx >= 0 ? queue.jobs[idx].enqueuedAt : ts, updatedAt: ts, completedAt: 0,
          lastMessage: `已提交 ${stats.total} 个货号到 Ozon，等待后台每 30 秒自动查审核并补设价格库存`,
        };
        if (idx >= 0) queue.jobs[idx] = entry;
        else queue.jobs.push(entry);
      });
      return snapshotOf(state, await reconcileAlarm(state));
    }

    async function read() {
      const state = await readQueueRaw();
      const alarmActive = chromeApi?.alarms?.get
        ? Boolean(await chromeApi.alarms.get(UPLOAD_QUEUE_ALARM))
        : state.jobs.some((j) => ACTIVE_JOB_STATUSES.has(j.status));
      return snapshotOf(state, alarmActive);
    }

    async function tick() {
      if (tickInFlight) return tickInFlight;
      tickInFlight = (async () => {
        const active = (await readQueueRaw()).jobs.filter((j) => ACTIVE_JOB_STATUSES.has(j.status));
        for (const job of active) {
          const outcome = await processJob(job);
          if (outcome?.stopTick) break;
        }
        const latest = await readQueueRaw();
        return snapshotOf(latest, await reconcileAlarm(latest));
      })();
      try { return await tickInFlight; } finally { tickInFlight = null; }
    }

    async function action(input) {
      const kind = text(input?.action);
      const id = text(input?.id);
      if (kind === 'clearDone') {
        const state = await updateQueue((q) => { q.jobs = q.jobs.filter((j) => j.status !== 'done'); });
        return snapshotOf(state, await reconcileAlarm(state));
      }
      if (!id) throw new Error('缺少队列任务 ID');
      if (kind === 'remove') {
        const state = await updateQueue((q) => { q.jobs = q.jobs.filter((j) => j.id !== id); });
        return snapshotOf(state, await reconcileAlarm(state));
      }
      if (kind === 'pause') {
        const state = await patchJob(id, { status: 'paused', lastMessage: '已手动暂停后台复查' });
        return snapshotOf(state, await reconcileAlarm(state));
      }
      if (kind === 'resume') {
        const state = await patchJob(id, { status: 'queued', lastMessage: '已恢复后台队列，等待自动复查' });
        return snapshotOf(state, await reconcileAlarm(state));
      }
      if (kind === 'unlockAndRetry') {
        const target = (await readQueueRaw()).jobs.find((j) => j.id === id);
        if (!target) throw new Error(`找不到队列任务：${id}`);
        const key = jobRunKey(target);
        await withLock(key, async () => {
          const rec = await getLocal(key);
          if (!rec) return;
          for (const entry of Object.values(rec.stages || {})) {
            if (entry?.status === 'running') { entry.status = 'failed'; entry.error = { message: '已手动解锁并交回后台队列重试' }; }
          }
          rec.lock = null;
          rec.updatedAt = now();
          await setLocal(key, rec);
        });
        const state = await patchJob(id, { status: 'queued', lastMessage: '已手动解锁，等待后台下一轮复查' });
        return snapshotOf(state, await reconcileAlarm(state));
      }
      throw new Error(`不支持的队列操作：${kind}`);
    }

    return Object.freeze({ ALARM_NAME: UPLOAD_QUEUE_ALARM, STORAGE_KEY: UPLOAD_QUEUE_KEY, enqueue, read, tick, action, reconcileAlarm });
  }

  root.SS_ERP_JINGPU_UPLOAD_QUEUE = Object.freeze({ UPLOAD_QUEUE_KEY, UPLOAD_QUEUE_ALARM, createUploadQueueWorker });
}(typeof globalThis !== 'undefined' ? globalThis : self));
