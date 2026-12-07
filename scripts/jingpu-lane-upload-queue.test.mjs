// 精铺上架 Service Worker 后台异步上架队列测试（RED → GREEN）：
//   1. publish-steps.js 支持第 2 参数 { credentials } 透传，并忽略不可信 payload.credentials；
//   2. runtime-message-policy / authorization 严格限定 4 条队列消息的发送方；
//   3. upload.js fastHandoff: true 首轮仅提交 pictures + import 后立刻交接后台队列（~1-2s 释放前台），手动续跑照常查结果补价补库；
//   4. upload-queue-worker.js（SW 经典脚本）独立通过 chrome.alarms 完成 poll → products → price → stock → 台账 → 第 9 阶段 ERP 同步；
//   5. 严格多店铺隔离：提交后前台切换或删除店铺，后台任务绝不串店；
//   6. 遇 429 / 502 立刻暂停并停止本轮其余任务；与前台共享锁互斥且绝不自动超时强解锁；ERP 同步失败标跳过不影响上架完成；
//   7. upload-queue.js ESM 工具与 service-worker.js 接线校验。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import { createLedger } from '../extensions/ss-erp/lanes/jingpu/ledger.js';
import { acceptReview, allowedImagesOf } from '../extensions/ss-erp/lanes/jingpu/review.js';
import { confirmationOf, draftsOf } from '../extensions/ss-erp/lanes/jingpu/review-view.js';
import { createRunStore } from '../extensions/ss-erp/lanes/jingpu/run-store.js';
import { canAutoContinueUpload, createUploadStage } from '../extensions/ss-erp/lanes/jingpu/upload.js';
import { memoryLocks, memoryStorage } from './jingpu-lane-fakes.mjs';
import { WAREHOUSE_ID, fakeOzon, publishSteps, reviewed } from './jingpu-lane-publish-fixtures.mjs';

const EXT = 'extensions/ss-erp';
const ID = 'abcdefghijklmnopabcdefghijklmnop';
const ORIGIN = `chrome-extension://${ID}`;
const LANE_URL = `${ORIGIN}/lanes/jingpu/workbench.html`;
const POPUP_URL = `${ORIGIN}/pages/popup.html`;
const SETTINGS_URL = `${ORIGIN}/pages/settings.html`;

async function approvedSkirt() {
  const { offerId, outputs, prepared } = await reviewed('skirt');
  outputs.review = acceptReview(
    confirmationOf(draftsOf(prepared), { stock: 10, warehouseId: WAREHOUSE_ID }),
    prepared,
    allowedImagesOf(outputs),
  );
  return { offerId, outputs };
}

function createFakeChrome(initial = {}) {
  const data = new Map(Object.entries(structuredClone(initial)));
  const alarms = new Map();
  const alarmEvents = [];
  const locks = memoryLocks();
  return {
    data,
    alarms,
    alarmEvents,
    storageAdapter: {
      get: async (key) => (data.has(key) ? structuredClone(data.get(key)) : undefined),
      set: async (key, value) => { data.set(key, structuredClone(value)); },
    },
    chrome: {
      storage: {
        local: {
          get: async (keys) => {
            const list = Array.isArray(keys) ? keys : typeof keys === 'string' ? [keys] : Object.keys(keys || {});
            const out = {};
            for (const key of list) if (data.has(key)) out[key] = structuredClone(data.get(key));
            return out;
          },
          set: async (patch) => {
            for (const [key, value] of Object.entries(patch || {})) data.set(key, structuredClone(value));
          },
        },
      },
      alarms: {
        create: async (name, info) => {
          alarms.set(name, structuredClone(info));
          alarmEvents.push({ op: 'create', name, info: structuredClone(info) });
        },
        clear: async (name) => {
          const had = alarms.delete(name);
          alarmEvents.push({ op: 'clear', name, had });
          return had;
        },
        get: async (name) => (alarms.has(name) ? { name, ...structuredClone(alarms.get(name)) } : undefined),
      },
    },
    navigator: {
      locks: {
        request: (name, task) => locks(name, task),
      },
    },
  };
}

function loadQueueWorker(env, { runStep, syncToErp, now = () => Date.parse('2026-12-07T08:00:00.000Z') }) {
  const code = fs.readFileSync(`${EXT}/lanes/jingpu/upload-queue-worker.js`, 'utf8');
  const context = vm.createContext({
    chrome: env.chrome,
    navigator: env.navigator,
    crypto: globalThis.crypto,
    URL,
    Date,
    structuredClone,
    console,
    setTimeout: undefined,
    setInterval: undefined,
  });
  context.self = context;
  context.globalThis = context;
  vm.runInContext(code, context, { filename: 'upload-queue-worker.js' });
  const factory = context.SS_ERP_JINGPU_UPLOAD_QUEUE;
  assert.ok(factory && typeof factory.createUploadQueueWorker === 'function', 'upload-queue-worker.js 应导出 createUploadQueueWorker');
  return factory.createUploadQueueWorker({
    chrome: env.chrome,
    navigator: env.navigator,
    runPublishStep: runStep,
    syncDirectListing: syncToErp,
    now,
  });
}

async function seedWaitingProduct(env, offerId, outputs, { ozon = null, taskId = 1001, extraOffersState = 'polling' } = {}) {
  const store = createRunStore({ storage: env.storageAdapter, exclusive: (n, fn) => env.navigator.locks.request(n, fn) });
  let seededTaskId = taskId;
  if (ozon) {
    const imp = await ozon.send('ss-erp:direct-publish-step', { action: 'import', items: outputs.review.cards.flatMap((c) => c.items) });
    seededTaskId = imp.taskId;
  }
  const offers = {};
  for (const card of outputs.review.cards) {
    for (const item of card.items) {
      offers[item.offerId] = {
        card: card.cardBase,
        state: extraOffersState,
        taskId: seededTaskId,
        productId: 0,
        priced: false,
        stocked: false,
        errors: [],
      };
    }
  }
  await store.update('1688', offerId, (record) => {
    for (const id of ['collect', 'sku', 'category', 'copy', 'images', 'review']) {
      Object.assign(record.stages[id], { status: 'done', output: outputs[id] });
    }
    for (const id of ['vision', 'translate']) record.stages[id].status = 'skipped';
    Object.assign(record.stages.upload, {
      status: 'failed',
      attempts: 1,
      progress: { pictures: 'sent', offers },
      error: { message: '上传还没完成：完成 0/16；等 Ozon 处理导入 16' },
    });
  });
  return store;
}

test('Q1: publish-steps forwards options.credentials to ozonPost and ignores untrusted payload.credentials', async () => {
  const calls = [];
  const context = vm.createContext({
    SSERP_DIRECT_OZON: {
      ozonPost: async (path, body, options) => {
        calls.push({ path, body, options });
        if (path === '/v1/product/import/info') return { result: { items: [{ offer_id: 'A-1', status: 'imported', errors: [] }] } };
        if (path === '/v3/product/info/list') return { items: [{ offer_id: 'A-1', id: 777 }] };
        if (path === '/v1/product/import/prices') return { result: [{ offer_id: 'A-1', updated: true }] };
        if (path === '/v2/products/stocks') return { result: [{ offer_id: 'A-1', updated: true }] };
        return { result: { task_id: 99 } };
      },
    },
  });
  context.globalThis = context;
  vm.runInContext(fs.readFileSync(`${EXT}/shared/ozon/publish-steps.js`, 'utf8'), context);
  const steps = context.SSERP_DIRECT_PUBLISH_STEPS;

  const storeCreds = { clientId: '4494016', apiKey: 'secret-store-A-0123456789' };
  await steps.run({ action: 'poll', taskId: 1001 }, { credentials: storeCreds });
  await steps.run({ action: 'products', offers: ['A-1'] }, { credentials: storeCreds });
  await steps.run({ action: 'price', prices: [{ offerId: 'A-1', price: '96.00', oldPrice: '144.00', currency: 'CNY', vat: '0' }] }, { credentials: storeCreds });
  await steps.run({ action: 'stock', offers: ['A-1'], stock: 10, warehouseId: WAREHOUSE_ID }, { credentials: storeCreds });
  assert.equal(calls.length, 4);
  for (const call of calls) {
    assert.deepEqual(structuredClone(call.options), { credentials: storeCreds }, `${call.path} 必须透传第 2 参数 credentials`);
  }

  // 不可信消息 payload 里偷偷夹带的 credentials 必须忽略
  calls.length = 0;
  await steps.run({ action: 'poll', taskId: 1001, credentials: { clientId: '9999999', apiKey: 'hijack-key-0123456789' } });
  assert.equal(calls[0].options?.credentials, undefined, 'payload.credentials 不得生效');
});

test('Q2: runtime-message-policy strictly scopes the 4 background upload queue messages', () => {
  const context = vm.createContext({ URL, Set, Map });
  for (const file of ['runtime-message-policy.js', 'runtime-message-authorization.js']) {
    vm.runInContext(fs.readFileSync(`${EXT}/shared/message-security/${file}`, 'utf8'), context, { filename: file });
  }
  const policy = context.SS_ERP_RUNTIME_MESSAGE_POLICY;
  const allow = (type, sender) => policy.isAllowedRuntimeMessageSender(type, sender, ID);

  const laneFrame = {
    id: ID, url: LANE_URL, origin: ORIGIN, frameId: 4, documentId: 'lane-doc',
    tab: { id: 12, url: 'https://detail.1688.com/offer/837589511920.html' },
  };
  const popupTop = { id: ID, url: POPUP_URL, origin: ORIGIN, frameId: 0 };
  const popupNoFrameId = { id: ID, url: POPUP_URL, origin: ORIGIN };
  const popupIframe = { id: ID, url: POPUP_URL, origin: ORIGIN, frameId: 2 };
  const settingsTop = { id: ID, url: SETTINGS_URL, origin: ORIGIN, frameId: 0, documentId: 'set-doc' };
  const contentScript1688 = {
    id: ID, url: 'https://detail.1688.com/offer/837589511920.html', origin: 'https://detail.1688.com',
    frameId: 0, tab: { id: 12, url: 'https://detail.1688.com/offer/837589511920.html' },
  };

  for (const type of [
    'ss-erp:jingpu-upload-enqueue',
    'ss-erp:jingpu-upload-queue-read',
    'ss-erp:jingpu-upload-queue-tick',
    'ss-erp:jingpu-upload-queue-action',
  ]) {
    assert.equal(policy.isKnownRuntimeMessageType(type), true, `known: ${type}`);
    assert.equal(allow(type, laneFrame), true, `laneFrame allowed: ${type}`);
    assert.equal(allow(type, contentScript1688), false, `1688 content script denied: ${type}`);
    assert.equal(allow(type, popupIframe), false, `popup iframe denied: ${type}`);
  }
  // enqueue 只允许工作台 iframe；read/tick/action 允许 popup 顶层
  assert.equal(allow('ss-erp:jingpu-upload-enqueue', popupTop), false);
  assert.equal(allow('ss-erp:jingpu-upload-enqueue', settingsTop), false);
  for (const type of ['ss-erp:jingpu-upload-queue-read', 'ss-erp:jingpu-upload-queue-tick', 'ss-erp:jingpu-upload-queue-action']) {
    assert.equal(allow(type, popupTop), true, `popupTop allowed: ${type}`);
    assert.equal(allow(type, popupNoFrameId), true, `popup without frameId allowed: ${type}`);
  }
  assert.equal(allow('ss-erp:jingpu-upload-queue-read', settingsTop), true, 'settings top-level may read queue status');
  assert.equal(allow('ss-erp:jingpu-upload-queue-action', settingsTop), false, 'settings top-level cannot mutate queue');
});

test('Q3: upload.js fastHandoff submits pictures + import only on first pass and yields pollable state immediately', async () => {
  const { offerId, outputs } = await approvedSkirt();
  const storage = memoryStorage();
  const ozon = fakeOzon();
  let savedProgress = null;
  const stage = createUploadStage({ send: ozon.send, storage, fastHandoff: true });

  await assert.rejects(
    stage.run({
      platform: '1688',
      productId: offerId,
      outputs,
      progress: null,
      save: async (next) => { savedProgress = structuredClone(next); },
    }),
    /已提交到 Ozon.*等 Ozon 处理导入 16/,
  );
  assert.deepEqual(
    publishSteps(ozon.calls).map((one) => one.action),
    ['pictures', 'import'],
    'fastHandoff 首轮只提交 pictures 和 import，立刻把轮询移交后台',
  );
  assert.equal(
    canAutoContinueUpload({ lock: null, stages: { upload: { status: 'failed', progress: savedProgress, error: { message: '等待审核' } } } }),
    true,
    '提交后立刻满足后台队列续传条件',
  );

  // 后续若人工或续跑带着 savedProgress 再运行，仍可完整跑完 poll → products → price → stock
  const done = await stage.run({
    platform: '1688',
    productId: offerId,
    outputs,
    progress: savedProgress,
    save: async (next) => { savedProgress = structuredClone(next); },
  });
  assert.equal(done.offers.length, 16);
  assert.deepEqual(
    publishSteps(ozon.calls).slice(2).map((one) => one.action),
    ['poll', 'products', 'price', 'stock'],
  );
});

test('Q4: SW background worker completes poll -> products -> price -> stock -> ledger -> ERP sync after tab closes and clears alarm', async () => {
  const { offerId, outputs } = await approvedSkirt();
  const env = createFakeChrome({
    'ss-erp:jingpu:ozon-stores:v1': {
      activeClientId: '4494016',
      stores: [{ clientId: '4494016', apiKey: 'key-store-A-0123456789abcdef', label: '测试店A', erpShopId: 'erp-shop-A', savedAt: 1 }],
    },
  });
  let stockCalls = 0;
  const ozon = fakeOzon({
    stock: (payload) => {
      stockCalls += 1;
      if (stockCalls === 1) {
        return { ok: [], failed: payload.offers.map((id) => ({ offerId: id, codes: ['NOT_PASS_MODERATION'] })) };
      }
      return undefined;
    },
  });
  const store = await seedWaitingProduct(env, offerId, outputs, { ozon });
  const syncedPayloads = [];
  const usedCredentials = [];
  const worker = loadQueueWorker(env, {
    runStep: async (payload, options) => {
      usedCredentials.push(options?.credentials?.clientId);
      return ozon.send('ss-erp:direct-publish-step', payload);
    },
    syncToErp: async (payload) => {
      syncedPayloads.push(structuredClone(payload));
      return { supplyGoodsId: 'sg-bg-1', created: true, itemCount: payload.items.length };
    },
  });

  // 1. 入队：写入持久队列并启动 chrome.alarms
  const enqueued = await worker.enqueue({
    platform: '1688',
    productId: offerId,
    title: '短裙测试款',
    clientId: '4494016',
    erpShopId: 'erp-shop-A',
    storeLabel: '测试店A',
  });
  assert.equal(enqueued.jobs.length, 1);
  assert.equal(enqueued.jobs[0].status, 'queued');
  assert.ok(env.alarms.has('ss-erp-jingpu-upload-queue'), '入队后应创建后台定时闹钟');

  // 2. 第 1 轮 alarm：库存仍被 NOT_PASS_MODERATION 挡住，状态变为 polling、锁释放、台账仍空、闹钟保持
  await worker.tick({ reason: 'alarm' });
  const afterTick1 = await worker.read();
  assert.equal(afterTick1.jobs[0].status, 'polling');
  assert.equal(afterTick1.jobs[0].offersDone, 0);
  assert.equal(afterTick1.jobs[0].offersTotal, 16);
  assert.equal((await store.read('1688', offerId)).lock, null, '单轮结束后必须释放锁');
  assert.deepEqual((await createLedger({ storage: env.storageAdapter }).read('1688', offerId)).offers, {});
  assert.ok(env.alarms.has('ss-erp-jingpu-upload-queue'), '未完成时闹钟保持');

  // 3. 第 2 轮 alarm：库存通过 → 记台账 → 第 8 阶段完成 → 第 9 阶段同步 ERP → 队列完成并自动清除闹钟
  await worker.tick({ reason: 'alarm' });
  const afterTick2 = await worker.read();
  assert.equal(afterTick2.jobs[0].status, 'done');
  assert.equal(afterTick2.jobs[0].offersDone, 16);
  assert.equal(afterTick2.jobs[0].syncStatus, 'done');
  assert.equal(afterTick2.jobs[0].supplyGoodsId, 'sg-bg-1');
  const finalRecord = await store.read('1688', offerId);
  assert.equal(finalRecord.lock, null);
  assert.equal(finalRecord.stages.upload.status, 'done');
  assert.equal(finalRecord.stages.upload.output.offers.length, 16);
  assert.equal(finalRecord.stages.sync.status, 'done');
  assert.equal(finalRecord.stages.sync.output.supplyGoodsId, 'sg-bg-1');
  const ledgered = await createLedger({ storage: env.storageAdapter }).read('1688', offerId);
  assert.equal(Object.keys(ledgered.offers).length, 16);
  assert.equal(syncedPayloads.length, 1);
  assert.equal(syncedPayloads[0].shopId, 'erp-shop-A');
  assert.equal(syncedPayloads[0].items.length, 16);
  assert.ok(usedCredentials.every((cid) => cid === '4494016'));
  assert.equal(env.alarms.has('ss-erp-jingpu-upload-queue'), false, '队列无活跃任务时必须自动清闹钟');
});

test('Q5: multi-store isolation — switching or deleting foreground store never routes queued job to another store', async () => {
  const { offerId, outputs } = await approvedSkirt();
  const env = createFakeChrome({
    'ss-erp:jingpu:ozon-stores:v1': {
      activeClientId: '4494016',
      stores: [
        { clientId: '4494016', apiKey: 'key-store-AAAA-0123456789', label: '店铺A', erpShopId: 'erp-A', savedAt: 1 },
        { clientId: '8888888', apiKey: 'key-store-BBBB-9876543210', label: '店铺B', erpShopId: 'erp-B', savedAt: 2 },
      ],
    },
    'ss-erp:ozon:direct-credentials:v1': { clientId: '8888888', apiKey: 'key-store-BBBB-9876543210', label: '店铺B' },
  });
  const ozon = fakeOzon();
  await seedWaitingProduct(env, offerId, outputs, { ozon });
  const seenCreds = [];
  const seenShopIds = [];
  const worker = loadQueueWorker(env, {
    runStep: async (payload, options) => {
      seenCreds.push(structuredClone(options?.credentials));
      return ozon.send('ss-erp:direct-publish-step', payload);
    },
    syncToErp: async (payload) => {
      seenShopIds.push(payload.shopId);
      return { supplyGoodsId: 'sg-iso', created: true, itemCount: payload.items.length };
    },
  });

  await worker.enqueue({ platform: '1688', productId: offerId, title: '店A商品', clientId: '4494016', erpShopId: 'erp-A', storeLabel: '店铺A' });
  // 模拟卖家立刻在前台切换到店铺 B
  env.data.set('ss-erp:jingpu:ozon-stores:v1', {
    activeClientId: '8888888',
    stores: [
      { clientId: '4494016', apiKey: 'key-store-AAAA-0123456789', label: '店铺A', erpShopId: 'erp-A', savedAt: 1 },
      { clientId: '8888888', apiKey: 'key-store-BBBB-9876543210', label: '店铺B', erpShopId: 'erp-B', savedAt: 2 },
    ],
  });

  await worker.tick({ reason: 'alarm' });
  assert.ok(seenCreds.length >= 4);
  assert.ok(seenCreds.every((c) => c.clientId === '4494016' && c.apiKey === 'key-store-AAAA-0123456789'), '必须全程使用入队绑定的店铺 A 凭证');
  assert.deepEqual(seenShopIds, ['erp-A']);

  // 若店铺 A 已被删掉、当前只剩店铺 B：绝不能落到店铺 B，任务必须暂停并报错
  const env2 = createFakeChrome({
    'ss-erp:jingpu:ozon-stores:v1': {
      activeClientId: '8888888',
      stores: [{ clientId: '8888888', apiKey: 'key-store-BBBB-9876543210', label: '店铺B', erpShopId: 'erp-B', savedAt: 2 }],
    },
    'ss-erp:ozon:direct-credentials:v1': { clientId: '8888888', apiKey: 'key-store-BBBB-9876543210', label: '店铺B' },
  });
  await seedWaitingProduct(env2, offerId, outputs, { taskId: 1001 });
  let stepCalled = 0;
  const worker2 = loadQueueWorker(env2, {
    runStep: async () => { stepCalled += 1; return {}; },
    syncToErp: async () => ({ supplyGoodsId: 'x', created: true, itemCount: 0 }),
  });
  await worker2.enqueue({ platform: '1688', productId: offerId, title: '被删店铺商品', clientId: '4494016', erpShopId: 'erp-A', storeLabel: '店铺A' });
  await worker2.tick({ reason: 'alarm' });
  const state2 = await worker2.read();
  assert.equal(stepCalled, 0, '找不到绑定店铺凭据时绝不调用其他店铺');
  assert.equal(state2.jobs[0].status, 'paused');
  assert.match(state2.jobs[0].lastMessage, /4494016/);
});

test('Q6: 429/502 immediately pauses current job and stops remaining jobs in the same tick; ERP sync failure marks skipped without failing upload', async () => {
  const { offerId, outputs } = await approvedSkirt();
  const secondId = '984846846502';
  const env = createFakeChrome({
    'ss-erp:jingpu:ozon-stores:v1': {
      activeClientId: '4494016',
      stores: [{ clientId: '4494016', apiKey: 'key-store-A-0123456789abcdef', label: '测试店A', erpShopId: 'erp-A', savedAt: 1 }],
    },
  });
  await seedWaitingProduct(env, offerId, outputs, { taskId: 1001 });
  await seedWaitingProduct(env, secondId, outputs, { taskId: 1002 });

  const calledTasks = [];
  const worker = loadQueueWorker(env, {
    runStep: async (payload) => {
      calledTasks.push(payload.taskId);
      throw new Error('Ozon 限流（429 /v1/product/import/info）：TOO_MANY_REQUESTS');
    },
    syncToErp: async () => ({ supplyGoodsId: 'x', created: true, itemCount: 16 }),
  });
  await worker.enqueue({ platform: '1688', productId: offerId, title: '商品1', clientId: '4494016', erpShopId: 'erp-A', storeLabel: '测试店A' });
  await worker.enqueue({ platform: '1688', productId: secondId, title: '商品2', clientId: '4494016', erpShopId: 'erp-A', storeLabel: '测试店A' });

  await worker.tick({ reason: 'alarm' });
  const state = await worker.read();
  assert.deepEqual(calledTasks, [1001], '遇到 429 必须立刻停下，本轮不再打第 2 个任务');
  assert.equal(state.jobs.find((j) => j.productId === offerId).status, 'paused');
  assert.equal(state.jobs.find((j) => j.productId === secondId).status, 'queued');

  // ERP 同步失败时标为 skipped，但 Ozon 上架与队列任务均记为完成
  const envSyncFail = createFakeChrome({
    'ss-erp:jingpu:ozon-stores:v1': {
      activeClientId: '4494016',
      stores: [{ clientId: '4494016', apiKey: 'key-store-A-0123456789abcdef', label: '测试店A', erpShopId: 'erp-A', savedAt: 1 }],
    },
  });
  const ozonOk = fakeOzon();
  const storeSync = await seedWaitingProduct(envSyncFail, offerId, outputs, { ozon: ozonOk });
  const workerSync = loadQueueWorker(envSyncFail, {
    runStep: async (payload) => ozonOk.send('ss-erp:direct-publish-step', payload),
    syncToErp: async () => { throw new Error('设备未配对'); },
  });
  await workerSync.enqueue({ platform: '1688', productId: offerId, title: '同步失败测试', clientId: '4494016', erpShopId: 'erp-A', storeLabel: '测试店A' });
  await workerSync.tick({ reason: 'alarm' });
  const syncState = await workerSync.read();
  assert.equal(syncState.jobs[0].status, 'done');
  assert.equal(syncState.jobs[0].syncStatus, 'skipped');
  assert.equal((await storeSync.read('1688', offerId)).stages.upload.status, 'done');
  assert.equal((await storeSync.read('1688', offerId)).stages.sync.status, 'skipped');
});

test('Q7: foreground lock is respected (no watchdog auto-unlock), and explicit queue actions manage lifecycle', async () => {
  const { offerId, outputs } = await approvedSkirt();
  const env = createFakeChrome({
    'ss-erp:jingpu:ozon-stores:v1': {
      activeClientId: '4494016',
      stores: [{ clientId: '4494016', apiKey: 'key-store-A-0123456789abcdef', label: '测试店A', erpShopId: 'erp-A', savedAt: 1 }],
    },
  });
  let called = 0;
  const ozon = fakeOzon();
  const store = await seedWaitingProduct(env, offerId, outputs, { ozon });
  // 模拟前台正持有运行锁
  await store.update('1688', offerId, (rec) => {
    rec.lock = { runId: 'fg-active', startedAt: Date.now() - 3600_000, pauseRequested: false };
  });
  const worker = loadQueueWorker(env, {
    runStep: async (payload) => { called += 1; return ozon.send('ss-erp:direct-publish-step', payload); },
    syncToErp: async () => ({ supplyGoodsId: 'sg-u', created: true, itemCount: 16 }),
  });
  await worker.enqueue({ platform: '1688', productId: offerId, title: '锁定商品', clientId: '4494016', erpShopId: 'erp-A', storeLabel: '测试店A' });

  await worker.tick({ reason: 'alarm' });
  assert.equal(called, 0, '前台持锁时后台必须跳过，绝不超时自动解锁');
  assert.equal((await store.read('1688', offerId)).lock.runId, 'fg-active');

  // 人工显式执行 unlockAndRetry → 解锁并置回 queued，随后 tick 完成
  await worker.action({ action: 'unlockAndRetry', id: `1688:${offerId}` });
  assert.equal((await store.read('1688', offerId)).lock, null);
  await worker.tick({ reason: 'manual' });
  assert.equal((await worker.read()).jobs[0].status, 'done');

  // pause / resume / clearDone
  await worker.action({ action: 'clearDone' });
  assert.equal((await worker.read()).jobs.length, 0);
});

test('Q8: upload-queue.js ESM helpers and service-worker.js integration wiring exist', async () => {
  const queueMod = await import('../extensions/ss-erp/lanes/jingpu/upload-queue.js');
  assert.equal(queueMod.UPLOAD_QUEUE_KEY, 'ss-erp:jingpu:upload-queue:v1');
  assert.equal(queueMod.activeQueueCount({
    jobs: [
      { status: 'queued' },
      { status: 'polling' },
      { status: 'done' },
      { status: 'paused' },
    ],
  }), 2);

  const sw = fs.readFileSync(`${EXT}/background/service-worker.js`, 'utf8');
  assert.match(sw, /importScripts\(['"]\.\.\/lanes\/jingpu\/upload-queue-worker\.js['"]\)/);
  assert.match(sw, /ss-erp:jingpu-upload-enqueue/);
  assert.match(sw, /ss-erp:jingpu-upload-queue-read/);
  assert.match(sw, /ss-erp:jingpu-upload-queue-tick/);
  assert.match(sw, /ss-erp:jingpu-upload-queue-action/);
  assert.match(sw, /ss-erp-jingpu-upload-queue/);
});
