// 5 商品真实跨类目压测暴露的两个边界缺陷测试（RED → GREEN）：
//   Bug 1: Ozon 低价商品最小折扣差校验（discount_for_low_price_is_too_small）：
//          售价 <= 25 时，划线原价与售价差额 <= 2.00 会被 Ozon 永久拒审；
//          pricing.js 自动上调原价到 price + 2.50，review.js 硬校验拦截不合格低价折扣差。
//   Bug 2: Ozon 永久性拒审错误（ERROR_LEVEL_ERROR, sku=0）快速失败 + 部分成功货号照常完成第 9 阶段 ERP 同步：
//          publish-steps.js 透出 sku 与 ERROR_LEVEL_ERROR；upload.js / upload-queue-worker.js 遇永久拒审立即标 fatal 停轮询，
//          绝不无限重试，也不阻塞同商品下已成功的其他货号记台账与同步 ERP。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import { computePrice, isLowPriceDiscountTooSmall } from '../extensions/ss-erp/lanes/jingpu/pricing.js';
import { acceptReview, allowedImagesOf, canAutoAcceptReview, defaultPackagingFor, prepareReview } from '../extensions/ss-erp/lanes/jingpu/review.js';
import { REVIEW_FIELDS, confirmationOf, draftsOf } from '../extensions/ss-erp/lanes/jingpu/review-view.js';
import { canAutoContinueUpload, createUploadStage } from '../extensions/ss-erp/lanes/jingpu/upload.js';
import { recommendCategories } from '../extensions/ss-erp/pages/donor/ozon-category-search.js';
import { memoryLocks, memoryStorage } from './jingpu-lane-fakes.mjs';
import { WAREHOUSE_ID, reviewed } from './jingpu-lane-publish-fixtures.mjs';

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
    now: () => Date.parse('2026-12-08T10:00:00.000Z'),
  });
}

test('Bug 1: pricing.js auto-adjusts low-price oldPrice gap > 2.00 and review.js blocks invalid low-price discount gaps', async () => {
  // 真实压测货号 10540956231614：进价 0.16 元 × 300% = 0.48 元，原逻辑原价 0.72（差额 0.24 <= 2）触发 Ozon 拒审
  assert.deepEqual(computePrice(0.16, { sellPercent: 300, oldPricePercent: 150 }), { price: 0.48, oldPrice: 2.98 });
  assert.deepEqual(computePrice(1, { sellPercent: 300, oldPricePercent: 150 }), { price: 3, oldPrice: 5.5 });
  // 差额本就 > 2 或不设折扣（100%）或高价（> 25）保持不变
  assert.deepEqual(computePrice(2, { sellPercent: 300, oldPricePercent: 150 }), { price: 6, oldPrice: 9 });
  assert.deepEqual(computePrice(1, { sellPercent: 300, oldPricePercent: 100 }), { price: 3, oldPrice: 3 });
  assert.deepEqual(computePrice(10, { sellPercent: 300, oldPricePercent: 150 }), { price: 30, oldPrice: 45 });

  assert.equal(isLowPriceDiscountTooSmall(0.48, 0.72), true);
  assert.equal(isLowPriceDiscountTooSmall(25, 27), true);
  assert.equal(isLowPriceDiscountTooSmall(25, 27.01), false);
  assert.equal(isLowPriceDiscountTooSmall(0.48, 0.48), false);
  assert.equal(isLowPriceDiscountTooSmall(26, 27), false);

  const { outputs, prepared } = await reviewed('skirt');
  const setPrices = (price, oldPrice) => draftsOf(prepared).map((d, idx) => (idx === 0
    ? { ...d, fields: { ...d.fields, [REVIEW_FIELDS.price]: price, [REVIEW_FIELDS.oldPrice]: oldPrice } }
    : d));
  assert.throws(
    () => acceptReview(confirmationOf(setPrices('0.48', '0.72'), { stock: 10, warehouseId: WAREHOUSE_ID }), prepared, allowedImagesOf(outputs)),
    /售价 ≤ 25.*2 元/,
  );

  // 合法低价（差额 > 2）和留空原价均放行
  assert.doesNotThrow(() => acceptReview(confirmationOf(setPrices('0.48', '2.98'), { stock: 10, warehouseId: WAREHOUSE_ID }), prepared, allowedImagesOf(outputs)));
  assert.doesNotThrow(() => acceptReview(confirmationOf(setPrices('0.48', ''), { stock: 10, warehouseId: WAREHOUSE_ID }), prepared, allowedImagesOf(outputs)));

  // canAutoAcceptReview 同样拦截不合格低价折扣差
  const badPrepared = structuredClone(prepared);
  badPrepared.cards[0].items[0].price = '0.48';
  badPrepared.cards[0].items[0].oldPrice = '0.72';
  assert.equal(canAutoAcceptReview(badPrepared), false);
});

test('Bug 2a: publish-steps products surfaces sku and ERROR_LEVEL_ERROR while ignoring warnings', async () => {
  const ctx = vm.createContext({
    SSERP_DIRECT_OZON: {
      ozonPost: async (path) => {
        assert.equal(path, '/v3/product/info/list');
        return {
          items: [
            {
              offer_id: '10540956231614',
              id: 7284720283,
              sku: 0,
              statuses: { status_name: 'Не прошёл модерацию' },
              errors: [
                { code: 'minor_hint', level: 'ERROR_LEVEL_WARNING', texts: { message: 'just a warning' } },
                {
                  code: 'discount_for_low_price_is_too_small',
                  level: 'ERROR_LEVEL_ERROR',
                  texts: { message: 'Минимальная скидка для товаров до 25 CNY — 2 CNY' },
                },
              ],
            },
          ],
        };
      },
    },
  });
  ctx.globalThis = ctx;
  ctx.self = ctx;
  vm.runInContext(fs.readFileSync('extensions/ss-erp/shared/ozon/publish-steps.js', 'utf8'), ctx, { filename: 'publish-steps.js' });
  const res = await ctx.SSERP_DIRECT_PUBLISH_STEPS.run({ action: 'products', offers: ['10540956231614'] });
  assert.equal(res.rows[0].sku, 0);
  assert.deepEqual(res.rows[0].errors, ['discount_for_low_price_is_too_small（Минимальная скидка для товаров до 25 CNY — 2 CNY）']);
});

test('Bug 2b: foreground upload.js fails fast on permanent Ozon ERROR_LEVEL_ERROR and never re-imports fatal offers', async () => {
  const { outputs, prepared } = await reviewed('skirt');
  const review = acceptReview(confirmationOf(draftsOf(prepared), { stock: 10, warehouseId: WAREHOUSE_ID }), prepared, allowedImagesOf(outputs));
  const [okItem, badItem] = review.cards[0].items;
  review.cards[0].items = [okItem, badItem];

  let importCalls = 0;
  let saved = null;
  const stage = createUploadStage({
    storage: memoryStorage(),
    send: async (_type, p) => {
      if (p.action === 'pictures') return { ok: true };
      if (p.action === 'import') { importCalls += 1; return { taskId: 901 }; }
      if (p.action === 'poll') {
        return {
          items: [
            { offerId: okItem.offerId, status: 'imported', errors: [] },
            { offerId: badItem.offerId, status: 'imported', errors: [] },
          ],
        };
      }
      if (p.action === 'products') {
        return {
          rows: p.offers.map((offerId) => (offerId === badItem.offerId
            ? { offerId, productId: 7284720283, sku: 0, errors: ['discount_for_low_price_is_too_small（折扣差过小）'] }
            : { offerId, productId: 7284720280, sku: 3001001, errors: [] })),
        };
      }
      if (p.action === 'price') return { ok: p.prices.map((x) => x.offerId), failed: [] };
      if (p.action === 'stock') return { ok: p.offers, failed: [] };
      throw new Error(`unexpected ${p.action}`);
    },
  });

  await assert.rejects(
    stage.run({ platform: '1688', productId: '1054095623161', outputs: { review }, progress: null, save: async (p) => { saved = structuredClone(p); } }),
    /discount_for_low_price_is_too_small/,
  );
  assert.equal(saved.offers[okItem.offerId].state, 'done');
  assert.equal(saved.offers[badItem.offerId].state, 'failed');
  assert.equal(saved.offers[badItem.offerId].fatal, true);
  assert.equal(
    canAutoContinueUpload({ lock: null, stages: { upload: { status: 'failed', error: { message: 'x' }, progress: saved } } }),
    false,
    '无等待中货号且仅剩永久拒审货号时不应自动续传',
  );

  // 再次手动重试时绝不重复 import 已被 Ozon 永久拒审的货号
  await assert.rejects(
    stage.run({ platform: '1688', productId: '1054095623161', outputs: { review }, progress: saved, save: async (p) => { saved = structuredClone(p); } }),
    /discount_for_low_price_is_too_small/,
  );
  assert.equal(importCalls, 1);
});

test('Bug 2c: SW upload-queue-worker stops polling on post-price fatal Ozon rejection and still runs Stage 9 ERP sync for succeeded sibling offers', async () => {
  const { offerId, outputs, prepared } = await reviewed('skirt');
  outputs.review = acceptReview(confirmationOf(draftsOf(prepared), { stock: 10, warehouseId: WAREHOUSE_ID }), prepared, allowedImagesOf(outputs));
  const [okItem, badItem] = outputs.review.cards[0].items;
  outputs.review.cards[0].items = [okItem, badItem];

  const env = createFakeChrome({
    'ss-erp:jingpu:ozon-stores:v1': {
      activeClientId: '1888001',
      stores: [{ clientId: '1888001', apiKey: 'test-ozon-api-key-0123456789abcdef', label: '测试店', erpShopId: 'shop-001' }],
    },
  });
  await env.storageAdapter.set(`ss-erp:jingpu:run:v1:1688:${offerId}`, {
    platform: '1688',
    productId: offerId,
    updatedAt: Date.now(),
    lock: null,
    stages: {
      collect: { status: 'done', output: outputs.collect },
      category: { status: 'done', output: outputs.category },
      review: { status: 'done', output: outputs.review },
      upload: {
        status: 'failed',
        attempts: 1,
        error: { message: 'waiting' },
        progress: {
          pictures: 'sent',
          offers: {
            [okItem.offerId]: { card: outputs.review.cards[0].cardBase, state: 'created', taskId: 101, productId: 8801, priced: true, stocked: false, errors: [] },
            [badItem.offerId]: { card: outputs.review.cards[0].cardBase, state: 'created', taskId: 101, productId: 8802, priced: true, stocked: false, errors: [] },
          },
        },
      },
      sync: { status: 'idle', attempts: 0, output: null, error: null },
    },
  });

  let okStockReady = false;
  const syncCalls = [];
  let importCalls = 0;
  const worker = loadQueueWorker(env, {
    runStep: async (p) => {
      if (p.action === 'import') { importCalls += 1; return { taskId: 999 }; }
      if (p.action === 'stock') {
        const ok = [];
        const failed = [];
        for (const id of p.offers) {
          if (id === okItem.offerId && okStockReady) ok.push(id);
          else failed.push({ offerId: id, codes: ['NOT_PASS_MODERATION'] });
        }
        return { ok, failed };
      }
      if (p.action === 'products') {
        return {
          rows: p.offers.map((id) => (id === badItem.offerId
            ? { offerId: id, productId: 8802, sku: 0, errors: ['discount_for_low_price_is_too_small（折扣过小）'] }
            : { offerId: id, productId: 8801, sku: 0, errors: [] })),
        };
      }
      throw new Error(`unexpected ${p.action}`);
    },
    syncToErp: async (payload) => {
      syncCalls.push(payload);
      return { supplyGoodsId: 'sg-partial-1', created: true, itemCount: payload.items.length };
    },
  });

  await worker.enqueue({ platform: '1688', productId: offerId, clientId: '1888001', erpShopId: 'shop-001', storeLabel: '测试店' });

  // 第 1 轮：badItem 已查出永久拒审标 fatal，但 okItem 仍在正常审核排队，因此队列继续等待 okItem（且不重导入 badItem）
  const snap1 = await worker.tick();
  assert.equal(snap1.jobs[0].status, 'polling');
  assert.equal(importCalls, 0);

  // 第 2 轮：okItem 审核通过并设好库存，此时无任何待审货号，队列立即停止轮询（清空 alarm），
  // 并为已成功的 okItem 跑完第 9 阶段 ERP 同步！
  okStockReady = true;
  const snap2 = await worker.tick();
  const job = snap2.jobs[0];
  assert.equal(job.status, 'failed', '含永久拒审货号且无待审货号时应停止轮询，不再无限 polling');
  assert.equal(snap2.alarmActive, false, '应清除定时 alarm');
  assert.equal(importCalls, 0, '绝不能重新 import 已永久拒审的货号');
  assert.equal(job.offersDone, 1);
  assert.equal(job.offersTotal, 2);
  assert.equal(job.syncStatus, 'done');
  assert.equal(job.supplyGoodsId, 'sg-partial-1');
  assert.match(job.lastMessage, /discount_for_low_price_is_too_small/);
  assert.equal(syncCalls.length, 1);
  assert.deepEqual(Array.from(syncCalls[0].items, (x) => x.offerId), [okItem.offerId]);
});

test('Bug 2d: SW upload-queue-worker fails fast in 1 tick when price fails or stock throws 4xx on permanent Ozon rejection', async () => {
  const { offerId, outputs, prepared } = await reviewed('skirt');
  outputs.review = acceptReview(confirmationOf(draftsOf(prepared), { stock: 10, warehouseId: WAREHOUSE_ID }), prepared, allowedImagesOf(outputs));
  const [priceFailItem, stockThrowItem] = outputs.review.cards[0].items;
  outputs.review.cards[0].items = [priceFailItem, stockThrowItem];

  const env = createFakeChrome({
    'ss-erp:jingpu:ozon-stores:v1': {
      activeClientId: '1888001',
      stores: [{ clientId: '1888001', apiKey: 'test-ozon-api-key-0123456789abcdef', label: '测试店', erpShopId: 'shop-001' }],
    },
  });
  await env.storageAdapter.set(`ss-erp:jingpu:run:v1:1688:${offerId}`, {
    platform: '1688',
    productId: offerId,
    updatedAt: Date.now(),
    lock: null,
    stages: {
      collect: { status: 'done', output: outputs.collect },
      category: { status: 'done', output: outputs.category },
      review: { status: 'done', output: outputs.review },
      upload: {
        status: 'failed',
        attempts: 1,
        error: { message: 'waiting' },
        progress: {
          pictures: 'sent',
          offers: {
            // priceFailItem 还未设价，price 返回失败（price_out_of_range），stock 根本不会跑
            [priceFailItem.offerId]: { card: outputs.review.cards[0].cardBase, state: 'created', taskId: 101, productId: 9901, priced: false, stocked: false, errors: [] },
            // stockThrowItem 已设价，但 stock 接口直接抛 HTTP 400（ML_INCORRECT_VOLUME_WEIGHT）
            [stockThrowItem.offerId]: { card: outputs.review.cards[0].cardBase, state: 'created', taskId: 101, productId: 9902, priced: true, stocked: false, errors: [] },
          },
        },
      },
      sync: { status: 'idle', attempts: 0, output: null, error: null },
    },
  });

  const worker = loadQueueWorker(env, {
    runStep: async (p) => {
      if (p.action === 'price') return { ok: [], failed: [{ offerId: priceFailItem.offerId, codes: ['price_out_of_range'] }] };
      if (p.action === 'stock') throw new Error('Ozon HTTP 400: product has moderation errors');
      if (p.action === 'products') {
        return {
          rows: p.offers.map((id) => (id === priceFailItem.offerId
            ? { offerId: id, productId: 9901, sku: 0, errors: ['price_out_of_range（价格不在允许范围内）'] }
            : { offerId: id, productId: 9902, sku: 0, errors: ['ML_INCORRECT_VOLUME_WEIGHT（尺寸或重量与同类商品差异过大）'] })),
        };
      }
      throw new Error(`unexpected ${p.action}`);
    },
    syncToErp: async () => ({ supplyGoodsId: 'should-not-run' }),
  });

  await worker.enqueue({ platform: '1688', productId: offerId, clientId: '1888001', erpShopId: 'shop-001', storeLabel: '测试店' });
  const snap = await worker.tick();
  const job = snap.jobs[0];
  assert.equal(job.status, 'failed', 'price 失败与 stock 抛 4xx 均应在 1 轮内反查 products 并立即止损');
  assert.equal(snap.alarmActive, false);
  assert.match(job.lastMessage, /price_out_of_range/);
  assert.match(job.lastMessage, /ML_INCORRECT_VOLUME_WEIGHT/);
});

test('Bug 3: toy pullback car ranks 玩具小汽车 #1 ahead of ride-on 儿童汽车', () => {
  const recs = recommendCategories({
    title: '金属回力小汽车玩具男孩学生儿童益智迷你赛车模型幼儿园小礼品',
    sourceCategory: '',
  }, 5);
  assert.ok(recs.length >= 2);
  assert.equal(recs[0].label, '玩具小汽车', `首推应为 玩具小汽车，实际为 ${recs.slice(0, 3).map((r) => `${r.label}(${r.score})`).join(', ')}`);
});

test('Bug 4: bulky furniture categories use realistic default packaging weight and dimensions while apparel keeps 250g', async () => {
  const stoolPkg = defaultPackagingFor({ zhName: '板凳', ruName: 'Скамья' });
  assert.ok(stoolPkg.weightG >= 2000, `家具板凳默认毛重应 >= 2000g，实际 ${stoolPkg.weightG}`);
  assert.ok(stoolPkg.heightMm >= 350, `家具板凳默认高度应 >= 350mm，实际 ${stoolPkg.heightMm}`);

  const shirtPkg = defaultPackagingFor({ zhName: 'T恤', ruName: 'Футболка' });
  assert.deepEqual(shirtPkg, { weightG: 250, widthMm: 200, heightMm: 40, depthMm: 300 });

  const { offerId, outputs } = await reviewed('skirt');
  const furnitureOutputs = structuredClone(outputs);
  furnitureOutputs.category = { ...outputs.category, zhName: '板凳', ruName: 'Скамья' };
  const prepared = prepareReview({ outputs: furnitureOutputs, offerBase: offerId, warehouses: [{ warehouse_id: WAREHOUSE_ID, name: 'W' }] });
  assert.equal(prepared.cards[0].items[0].weight, stoolPkg.weightG);
  assert.equal(prepared.cards[0].items[0].height, stoolPkg.heightMm);
});

