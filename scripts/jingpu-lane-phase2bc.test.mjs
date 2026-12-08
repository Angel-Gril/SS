// Phase 2B + 2C 测试（RED → GREEN）：
//   2B-1: shared/ozon/anti-dup-canvas.js 确定性分店防雷同指纹与 ERP 兼容水印渲染；
//   2B-2: shared/ozon/fleet-publish.js 多店铺/店群一键铺货计划（分店货号前缀、差价+低价规则保底、首图轮换防撞、独立运行记录）；
//   2B-3: upload-queue-worker.js 同商品多店铺并行入队严格隔离执行与分店同步 ERP；
//   2C-1: shared/ozon/excel-export.js 审核表与台账导出 UTF-8 BOM CSV（含公式注入防护）；
//   2C-2: stores.js + review.js 按店铺记住默认初始库存与仓库。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import { createReviewStage, acceptReview, allowedImagesOf } from '../extensions/ss-erp/lanes/jingpu/review.js';
import { confirmationOf, draftsOf } from '../extensions/ss-erp/lanes/jingpu/review-view.js';
import {
  activeStoreOf, readStoreState, rememberStoreDefaults, upsertStore, writeStoreState,
} from '../extensions/ss-erp/lanes/jingpu/stores.js';
import { applyAntiDupToCanvas, buildAntiDupParams } from '../extensions/ss-erp/shared/ozon/anti-dup-canvas.js';
import { buildLedgerCsv, buildReviewCsv, escapeCsvCell } from '../extensions/ss-erp/shared/ozon/excel-export.js';
import { buildFleetRunRecord, buildFleetStorePlans } from '../extensions/ss-erp/shared/ozon/fleet-publish.js';
import { memoryLocks, memoryStorage } from './jingpu-lane-fakes.mjs';
import { WAREHOUSE_ID, fakeOzon, reviewed } from './jingpu-lane-publish-fixtures.mjs';

function createFakeChrome(initial = {}) {
  const data = new Map(Object.entries(structuredClone(initial)));
  const alarms = new Map();
  const locks = memoryLocks();
  return {
    data,
    alarms,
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
        create: async (name, info) => { alarms.set(name, structuredClone(info)); },
        clear: async (name) => alarms.delete(name),
        get: async (name) => (alarms.has(name) ? { name, ...structuredClone(alarms.get(name)) } : undefined),
      },
    },
    navigator: { locks: { request: (name, task) => locks(name, task) } },
  };
}

function loadQueueWorker(env, { runStep, syncToErp }) {
  const code = fs.readFileSync('extensions/ss-erp/lanes/jingpu/upload-queue-worker.js', 'utf8');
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
  return context.SS_ERP_JINGPU_UPLOAD_QUEUE.createUploadQueueWorker({
    chrome: env.chrome,
    navigator: env.navigator,
    runPublishStep: runStep,
    syncDirectListing: syncToErp,
    now: () => Date.parse('2026-12-08T16:00:00.000Z'),
  });
}

test('2B-1: anti-dup-canvas produces distinct per-store visual fingerprint params and renders watermark onto 3:4 canvas', () => {
  const p0 = buildAntiDupParams({ storeIndex: 0, seed: '1054095623161', watermarkText: 'BINI' });
  const p1 = buildAntiDupParams({ storeIndex: 1, seed: '1054095623161', watermarkText: 'DOTH' });
  const p2 = buildAntiDupParams({ storeIndex: 2, seed: '1054095623161', watermarkText: '' });
  assert.notDeepEqual(p0, p1);
  assert.notDeepEqual(p1, p2);
  assert.ok(p1.cropInsetPx >= 4 && p1.cropInsetPx <= 16);
  assert.equal(p1.watermarkText, 'DOTH');

  const ops = [];
  const fakeCtx = {
    filter: 'none',
    fillStyle: '',
    font: '',
    textAlign: '',
    textBaseline: '',
    globalAlpha: 1,
    fillRect: (...a) => ops.push(['fillRect', ...a]),
    drawImage: (...a) => ops.push(['drawImage', ...a]),
    fillText: (...a) => ops.push(['fillText', ...a]),
  };
  const rendered = applyAntiDupToCanvas({
    bitmap: { width: 1008, height: 1344 },
    params: p1,
    createCanvas: (w, h) => ({
      width: w,
      height: h,
      getContext: () => fakeCtx,
      toDataURL: (mime) => `data:${mime};base64,FAKE_PNG`,
    }),
  });
  assert.equal(rendered.width, 1008);
  assert.equal(rendered.height, 1344);
  assert.match(rendered.dataUrl, /^data:image\/png;base64,/);
  assert.ok(ops.some((op) => op[0] === 'drawImage'));
  assert.ok(ops.some((op) => op[0] === 'fillText' && op[1] === 'DOTH'), '配置了水印文字时应渲染水印');
});

test('2B-2: fleet-publish builds per-store isolated plans with distinct offer prefixes, prices, low-price guard, and rotated cover images', async () => {
  const { outputs, prepared } = await reviewed('skirt');
  const review = acceptReview(confirmationOf(draftsOf(prepared), { stock: 10, warehouseId: WAREHOUSE_ID }), prepared, allowedImagesOf(outputs));
  // 设一条极低价货号，验证分店打折后依然守住 Ozon 低价最小折扣差 > 2.00
  review.cards[0].items[0].price = '10.00';
  review.cards[0].items[0].oldPrice = '12.50';

  const plans = buildFleetStorePlans({
    baseReview: review,
    targets: [
      { clientId: '1888001', erpShopId: 'shop-001', label: '主店', offerPrefix: '', priceMultiplierPct: 100, priceDeltaCny: 0, stock: 10, warehouseId: WAREHOUSE_ID },
      { clientId: '1888002', erpShopId: 'shop-002', label: '分店B', offerPrefix: 'B2-', priceMultiplierPct: 110, priceDeltaCny: 2, stock: 15, warehouseId: WAREHOUSE_ID, titleSuffix: 'премиум', watermarkText: 'B2' },
      { clientId: '1888003', erpShopId: 'shop-003', label: '分店C', offerPrefix: 'C3-', priceMultiplierPct: 50, priceDeltaCny: 0, stock: 8, warehouseId: WAREHOUSE_ID },
    ],
  });

  assert.equal(plans.length, 3);
  const a0 = plans[0].review.cards[0].items[0];
  const b0 = plans[1].review.cards[0].items[0];
  const c0 = plans[2].review.cards[0].items[0];

  assert.equal(b0.offerId, `B2-${a0.offerId}`);
  assert.equal(c0.offerId, `C3-${a0.offerId}`);
  assert.equal(b0.price, '13.00', '10 * 110% + 2 = 13.00');
  assert.ok(Number(c0.oldPrice) - Number(c0.price) > 2, '分店低价（5.00）也必须守住 Ozon >2.00 最小折扣差');
  assert.notEqual(b0.images[0], a0.images[0], '分店首图应自动轮换避免与主店完全同首图撞复制禁令');
  assert.match(b0.name, /премиум/);
  assert.ok(b0.name.length <= 200);

  const rec = buildFleetRunRecord({
    platform: '1688',
    productId: review.offerBase,
    storePlan: plans[1],
    baseRecord: {
      stages: {
        collect: { status: 'done', output: outputs.collect },
        category: { status: 'done', output: outputs.category },
      },
    },
    now: 1700000000000,
  });
  assert.equal(rec.stages.review.output.cards[0].items[0].offerId, b0.offerId);
  assert.equal(rec.stages.upload.progress.offers[b0.offerId].state, 'new');
});

test('2B-3: SW upload-queue-worker executes multi-store fleet jobs for the same product concurrently with strict store isolation', async () => {
  const { offerId, outputs, prepared } = await reviewed('skirt');
  const review = acceptReview(confirmationOf(draftsOf(prepared), { stock: 10, warehouseId: WAREHOUSE_ID }), prepared, allowedImagesOf(outputs));
  review.cards[0].items = [review.cards[0].items[0]];
  const plans = buildFleetStorePlans({
    baseReview: review,
    targets: [
      { clientId: '1888001', erpShopId: 'shop-001', label: '主店A', offerPrefix: 'A1-', priceMultiplierPct: 100, priceDeltaCny: 0, stock: 10, warehouseId: WAREHOUSE_ID },
      { clientId: '1888002', erpShopId: 'shop-002', label: '分店B', offerPrefix: 'B2-', priceMultiplierPct: 108, priceDeltaCny: 0, stock: 12, warehouseId: WAREHOUSE_ID },
    ],
  });

  const env = createFakeChrome({
    'ss-erp:jingpu:ozon-stores:v1': {
      activeClientId: '1888001',
      stores: [
        { clientId: '1888001', apiKey: 'key-store-a-0123456789abcdefghij', label: '主店A', erpShopId: 'shop-001' },
        { clientId: '1888002', apiKey: 'key-store-b-0123456789abcdefghij', label: '分店B', erpShopId: 'shop-002' },
      ],
    },
  });
  for (const plan of plans) {
    const rec = buildFleetRunRecord({
      platform: '1688',
      productId: offerId,
      storePlan: plan,
      baseRecord: { stages: { collect: { status: 'done', output: outputs.collect }, category: { status: 'done', output: outputs.category } } },
    });
    await env.storageAdapter.set(`ss-erp:jingpu:run:v1:1688:${offerId}:${plan.clientId}`, rec);
  }

  const seenByStore = new Map();
  const syncCalls = [];
  const worker = loadQueueWorker(env, {
    runStep: async (p, opts) => {
      const cid = opts.credentials.clientId;
      if (!seenByStore.has(cid)) seenByStore.set(cid, []);
      seenByStore.get(cid).push(p.action);
      if (p.action === 'pictures') return { ok: true };
      if (p.action === 'import') return { taskId: cid === '1888001' ? 501 : 502 };
      if (p.action === 'poll') {
        const expectedOffer = cid === '1888001' ? plans[0].review.cards[0].items[0].offerId : plans[1].review.cards[0].items[0].offerId;
        return { items: [{ offerId: expectedOffer, status: 'imported', errors: [] }] };
      }
      if (p.action === 'products') return { rows: p.offers.map((id, i) => ({ offerId: id, productId: 9000 + i, sku: 8000 + i, errors: [] })) };
      if (p.action === 'price') return { ok: p.prices.map((x) => x.offerId), failed: [] };
      if (p.action === 'stock') return { ok: p.offers, failed: [] };
      throw new Error(`unexpected ${p.action}`);
    },
    syncToErp: async (payload) => {
      syncCalls.push({ shopId: payload.shopId, offerIds: Array.from(payload.items, (x) => x.offerId) });
      return { supplyGoodsId: `sg-${payload.shopId}`, created: true, itemCount: payload.items.length };
    },
  });

  await worker.enqueue({ platform: '1688', productId: offerId, clientId: '1888001', erpShopId: 'shop-001', storeLabel: '主店A', fleet: true });
  await worker.enqueue({ platform: '1688', productId: offerId, clientId: '1888002', erpShopId: 'shop-002', storeLabel: '分店B', fleet: true });

  const snap = await worker.tick();
  assert.equal(snap.jobs.length, 2, '同商品两个店铺应作为两条独立队列任务并存');
  assert.deepEqual(snap.jobs.map((j) => j.status), ['done', 'done']);
  assert.equal(snap.alarmActive, false);
  assert.equal(syncCalls.length, 2);
  assert.deepEqual(syncCalls.map((c) => c.shopId).sort(), ['shop-001', 'shop-002']);
  assert.ok(seenByStore.get('1888001')?.includes('import'));
  assert.ok(seenByStore.get('1888002')?.includes('import'));
});

test('2C-1: excel-export builds UTF-8 BOM CSV for review and ledger with formula-injection neutralization', async () => {
  assert.equal(escapeCsvCell('=CMD|"/c calc"!A0'), `"'=CMD|""/c calc""!A0"`);
  assert.equal(escapeCsvCell('+SUM(A1:A2)'), `'+SUM(A1:A2)`);
  assert.equal(escapeCsvCell('普通,标题'), '"普通,标题"');

  const { prepared } = await reviewed('skirt');
  const reviewCsv = buildReviewCsv(prepared);
  assert.ok(reviewCsv.startsWith('﻿'), '必须带 UTF-8 BOM 防止 Windows Excel 中文乱码');
  assert.match(reviewCsv, /货号,款式规格,进价\(CNY\),售价\(CNY\)/);
  assert.ok(reviewCsv.split('\r\n').length >= 17);

  const ledgerCsv = buildLedgerCsv([
    { platform: '1688', productId: '1054095623161', offers: { '1054095623161-1': { cardBase: '1054095623161', productId: 7284001788, at: '2026-12-08T10:00:00.000Z' } } },
  ]);
  assert.ok(ledgerCsv.startsWith('﻿'));
  assert.match(ledgerCsv, /1054095623161-1/);
  assert.match(ledgerCsv, /7284001788/);
});

test('2C-2: stores.js remembers per-store defaultStock and defaultWarehouseId and review stage restores them', async () => {
  const storage = memoryStorage();
  const { state: s1 } = upsertStore(null, { clientId: '4494016', apiKey: 'key-a-0123456789abcdefghijkl', label: '店铺A' });
  const { state: s2 } = upsertStore(s1, { clientId: '4494017', apiKey: 'key-b-0123456789abcdefghijkl', label: '店铺B' });
  await writeStoreState(storage, { ...s2, activeClientId: '4494016' });

  await rememberStoreDefaults(storage, '4494016', { stock: 25, warehouseId: 222222 });
  const after = await readStoreState(storage);
  assert.equal(activeStoreOf(after).defaultStock, 25);
  assert.equal(activeStoreOf(after).defaultWarehouseId, 222222);
  assert.equal(after.stores.find((x) => x.clientId === '4494017').defaultStock, undefined);

  const { offerId, outputs } = await reviewed('skirt');
  const ozon = fakeOzon();
  const send = async (type, payload) => {
    if (type === 'ss-erp:direct-ozon-post' && payload?.path === '/v2/warehouse/list') {
      return {
        result: [
          { warehouse_id: WAREHOUSE_ID, name: '默认仓', status: 'created' },
          { warehouse_id: 222222, name: '莫斯科FBO', status: 'created' },
        ],
      };
    }
    return ozon.send(type, payload);
  };
  const stage = createReviewStage({ send, storage });
  const prepared = await stage.run({ platform: '1688', productId: offerId, outputs });
  assert.equal(prepared.stock, 25);
  assert.equal(prepared.warehouseId, 222222);
});
