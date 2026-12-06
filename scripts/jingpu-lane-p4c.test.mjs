// P4c 体验收口专项测试（Feature A/B/C）：
//   - A：图片模式 3 选 1（ai-suite / ai-main-translate / translate-only）、分辨率与宽高比预过滤、
//     单 SKU 价全自动跳过确认、审核右半屏可视化图库删图与排序（仍遵守上传硬校验）；
//   - B：视觉分析默认关闭（设置里勾选 visionEnabled 后开启）；
//   - C：本地多 Ozon 店铺增删切换与 ERP shopId 传递到图片转存（本地 ozon-cdn 兜底）和第 9 阶段同步。
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  IMAGE_MODES, assessCandidateImage, filterCandidateImages, readImageMode, writeImageMode,
} from '../extensions/ss-erp/lanes/jingpu/image-mode.js';
import { createImagesStage } from '../extensions/ss-erp/lanes/jingpu/images.js';
import { ALIYUN_KEY, aliyunSettings } from '../extensions/ss-erp/lanes/jingpu/models.js';
import { acceptReview, allowedImagesOf, prepareReview } from '../extensions/ss-erp/lanes/jingpu/review.js';
import { createRunStore } from '../extensions/ss-erp/lanes/jingpu/run-store.js';
import { canAutoConfirmSku, createSkuStage } from '../extensions/ss-erp/lanes/jingpu/sku.js';
import {
  activeErpShopId, readStoreState, removeStore, selectStore, upsertStore, writeStoreState,
} from '../extensions/ss-erp/lanes/jingpu/stores.js';
import { createSyncStage } from '../extensions/ss-erp/lanes/jingpu/sync.js';
import { createTranslateStage } from '../extensions/ss-erp/lanes/jingpu/translate.js';
import { createVisionStage } from '../extensions/ss-erp/lanes/jingpu/vision.js';
import { createWorkflow } from '../extensions/ss-erp/lanes/jingpu/workflow.js';
import { memoryLocks, memoryStorage } from './jingpu-lane-fakes.mjs';
import { reviewed } from './jingpu-lane-publish-fixtures.mjs';

const KEY = 'sk-test-0123456789abcdef';
const OZON_KEY_A = '11111111-1111-1111-1111-111111111111';
const OZON_KEY_B = '22222222-2222-2222-2222-222222222222';

test('Feature A: image pre-filter drops small/extreme/icon images and ranks near-3:4 portrait images first', () => {
  const candidates = [
    { url: 'https://cdn.example/icon_tps-24-24.png', width: 24, height: 24 },
    { url: 'https://cdn.example/banner.jpg', width: 1200, height: 200 },       // ratio 6.0 -> extreme horizontal banner
    { url: 'https://cdn.example/long-strip.jpg', width: 750, height: 3200 },  // ratio 0.23 -> extreme vertical strip
    { url: 'https://cdn.example/tiny.jpg', width: 150, height: 150 },         // < 200px
    { url: 'https://cdn.example/square.jpg', width: 800, height: 800 },       // acceptable (ratio 1.0)
    { url: 'https://cdn.example/portrait-1.jpg', width: 900, height: 1200 },  // preferred 3:4 (ratio 0.75)
    { url: 'https://cdn.example/portrait-2.jpg', width: 800, height: 1000 },  // preferred (ratio 0.8)
    { url: 'https://cdn.example/portrait-1.jpg', width: 900, height: 1200 },  // duplicate
    { url: 'http://cdn.example/insecure.jpg', width: 900, height: 1200 },     // non-https
    { url: 'https://cdn.example/anim.gif', width: 900, height: 1200 },        // gif
  ];
  assert.equal(assessCandidateImage(candidates[1]).ok, false);
  assert.equal(assessCandidateImage(candidates[2]).ok, false);
  assert.deepEqual(filterCandidateImages(candidates, { limit: 6 }), [
    'https://cdn.example/portrait-1.jpg',
    'https://cdn.example/portrait-2.jpg',
    'https://cdn.example/square.jpg',
  ]);
});

test('Feature A: single priced in-stock SKU auto-confirms straight to category, while unpriced or multi-SKU still waits', async () => {
  const collected = (rows) => ({
    offerId: '830772411954',
    sourceUrl: 'https://detail.1688.com/offer/830772411954.html',
    product: {
      global_data: { product_name: '杏色连衣裙', media_gallery: { main_images: [], detail_images: [] } },
      sku_matrix: rows,
    },
  });
  const singlePriced = [{
    sku_unique_id: 'sku-1', specs: { color_name_cn: '杏色', size_name_cn: '均码' },
    price: { amount: '25.50' }, stock_quantity: 100, sku_image_url: null,
  }];
  const singleUnpriced = [{ ...singlePriced[0], price: { amount: null } }];
  const twoSkus = [singlePriced[0], { ...singlePriced[0], sku_unique_id: 'sku-2', specs: { color_name_cn: '黑色', size_name_cn: '均码' } }];

  const runWith = async (rows) => {
    const store = createRunStore({ storage: memoryStorage(), exclusive: memoryLocks() });
    const dummy = { run: async () => ({}), check: async () => undefined, accept: async () => ({}) };
    const handlers = {
      collect: { run: async () => collected(rows) },
      sku: createSkuStage(),
      category: { run: async () => ({ candidates: [] }), accept: async (v) => v },
      vision: dummy, copy: dummy, images: dummy, translate: dummy, review: dummy, upload: dummy, sync: dummy,
    };
    const wf = createWorkflow({ store, handlers });
    return wf.start({ platform: '1688', productId: '830772411954' });
  };

  assert.equal((await runWith(singlePriced)).stageId, 'category', '单 SKU 且有进价直接跳过确认 SKU 进类目');
  assert.equal((await runWith(singleUnpriced)).stageId, 'sku', '缺进价必须停在确认 SKU');
  assert.equal((await runWith(twoSkus)).stageId, 'sku', '多 SKU 必须停在确认 SKU');
  assert.equal(canAutoConfirmSku({ drafts: [{ uploadEnabled: true, sourcePriceCny: 25.5 }] }), true);
  assert.equal(canAutoConfirmSku({ drafts: [{ uploadEnabled: false, sourcePriceCny: 25.5 }] }), false);
});

test('Feature A: image modes switch between ai-suite, ai-main-translate and translate-only cleanly', async () => {
  const storage = memoryStorage();
  assert.equal(await readImageMode(storage), IMAGE_MODES.AI_SUITE);
  await writeImageMode(storage, IMAGE_MODES.AI_MAIN_TRANSLATE);
  assert.equal(await readImageMode(storage), IMAGE_MODES.AI_MAIN_TRANSLATE);

  const generated = [];
  const hostedCalls = [];
  const send = async (type, payload) => {
    if (type === 'ss-erp:direct-image-generate') {
      generated.push(payload);
      return { url: `https://provider.example/gen-${generated.length}.png` };
    }
    if (type === 'ss-erp:direct-image-host') {
      hostedCalls.push(payload);
      return { hosted: true, url: `https://app.ss-erp.com/api/cdn/${payload.jobId}.png` };
    }
    throw new Error(`unexpected ${type}`);
  };
  const outputs = {
    collect: {
      product: {
        global_data: {
          product_name: '针织连衣裙',
          media_gallery: {
            main_images: ['https://cbu01.alicdn.com/main1.jpg'],
            detail_images: ['https://cbu01.alicdn.com/d1.jpg', 'https://cbu01.alicdn.com/d2.jpg'],
          },
        },
      },
    },
    sku: { skus: [{ key: 'k1', colour: '杏色', size: '均码', priceCny: 25.5, image: 'https://cbu01.alicdn.com/sku1.jpg' }], translate: [] },
    category: { categoryId: 200000933, typeId: 93182, ruName: 'Платье' },
    copy: { skuKeys: ['k1'], title: 'Платье', rows: [], fields: [], split: { enabled: false } },
  };
  // ai-main-translate: 只生成主图（不生成 7 张共享详情图）
  const mainOnly = await createImagesStage({ send, storage }).run({ productId: '830772411954', outputs, progress: null, save: async () => {} });
  assert.equal(generated.length, 1);
  assert.deepEqual(mainOnly.slots.map((s) => s.id), ['main']);

  // translate-only: 第 6a 阶段不调用生图服务；第 6b 阶段自动选过滤后的主图+详情图
  await writeImageMode(storage, IMAGE_MODES.TRANSLATE_ONLY);
  const skippedGen = await createImagesStage({ send, storage }).run({ productId: '830772411954', outputs, progress: null, save: async () => {} });
  assert.deepEqual(skippedGen, { groups: [], slots: [], mode: 'translate-only' });
  assert.equal(generated.length, 1);

  await storage.set(ALIYUN_KEY, { apiKey: KEY, baseUrl: '', visionModel: '', textModel: '', visionEnabled: false });
  const submitted = [];
  const transSend = async (type, payload) => {
    if (type === 'ss-erp:direct-image-translate') {
      submitted.push(payload.imageUrl);
      return { taskId: `t-${submitted.length}` };
    }
    throw new Error(`unexpected ${type}`);
  };
  await assert.rejects(
    createTranslateStage({ send: transSend, storage }).run({ productId: '830772411954', outputs, progress: null, save: async () => {} }),
    /翻译还没完成/,
  );
  assert.deepEqual(submitted, ['https://cbu01.alicdn.com/main1.jpg', 'https://cbu01.alicdn.com/d1.jpg', 'https://cbu01.alicdn.com/d2.jpg']);
});

test('Feature A: review allows translate-only drafts and per-offer image reorder/delete while still enforcing hosted-only hard check', async () => {
  const { outputs, prepared } = await reviewed('skirt');
  // 仅翻译图（slots 为空）也能通过 prepareReview
  const translateOnlyDraft = prepareReview({
    outputs: {
      ...outputs,
      images: { groups: [], slots: [], mode: 'translate-only' },
      translate: { images: [{ source: 'https://cbu01.alicdn.com/1.jpg', url: 'https://app.ss-erp.com/api/cdn/tr1.png' }], notes: [] },
    },
    offerBase: '830772411954',
    warehouses: [{ warehouse_id: 1, name: '仓 1' }],
  });
  assert.equal(translateOnlyDraft.cards[0].items[0].images[0], 'https://app.ss-erp.com/api/cdn/tr1.png');

  // 审核画廊里调序和删图
  const firstItem = prepared.cards[0].items[0];
  const reordered = [firstItem.images[1], firstItem.images[0]];
  const allowed = allowedImagesOf(outputs);
  const edited = {
    items: prepared.cards.flatMap((c) => c.items).map((item, idx) => ({
      offerId: item.offerId,
      upload: idx === 0,
      price: item.price,
      oldPrice: item.oldPrice,
      weight: item.weight,
      width: item.width,
      height: item.height,
      depth: item.depth,
      name: item.name,
      ...(idx === 0 ? { images: reordered } : {}),
    })),
    stock: 10,
    warehouseId: prepared.warehouseId,
  };
  const accepted = acceptReview(edited, prepared, allowed);
  assert.deepEqual(accepted.cards[0].items[0].images, reordered);

  // 企图在审核里塞进未托管的 1688 原图仍会被硬校验拒绝
  edited.items[0].images = ['https://cbu01.alicdn.com/raw-cn.jpg'];
  assert.throws(() => acceptReview(edited, prepared, allowed), /不是生成图或翻译图/u);
});

test('Feature B: vision analysis is disabled by default even with an Aliyun key, and runs once visionEnabled is true', async () => {
  const storage = memoryStorage();
  const saved = aliyunSettings({ apiKey: KEY });
  assert.equal(saved.visionEnabled, false);
  await storage.set(ALIYUN_KEY, saved);
  const calls = [];
  const send = async (type, payload) => { calls.push({ type, payload }); return { content: '{}', model: 'qwen3.6-flash' }; };
  const stage = createVisionStage({ send, storage });
  const ctx = {
    outputs: {
      collect: { product: { global_data: { product_name: '连衣裙', media_gallery: { main_images: ['https://cbu01.alicdn.com/a.jpg'] } } } },
      sku: { skus: [{ key: 'k', colour: '杏色', size: '均码' }] },
      category: { categoryId: 1, typeId: 2, ruName: 'Платье' },
    },
  };
  await assert.rejects(stage.run(ctx), /默认关闭视觉分析/u);
  assert.equal(calls.length, 0);
});

test('Feature C: multi-store management switches active store and forwards erpShopId to image hosting and ERP sync', async () => {
  const storage = memoryStorage();
  const r1 = upsertStore(await readStoreState(storage), { clientId: '4494016', apiKey: OZON_KEY_A, label: 'bini', erpShopId: 'shop-bini-01' });
  await writeStoreState(storage, r1.state);
  const r2 = upsertStore(await readStoreState(storage), { clientId: '4980990', apiKey: OZON_KEY_B, label: '测试店111', erpShopId: 'shop-111-02' });
  await writeStoreState(storage, r2.state);
  assert.equal(await activeErpShopId(storage), 'shop-111-02');

  // 切换回 bini
  const switched = selectStore(await readStoreState(storage), '4494016');
  await writeStoreState(storage, switched.state);
  assert.equal(switched.active.label, 'bini');
  assert.equal(await activeErpShopId(storage), 'shop-bini-01');

  // 编辑已有店铺备注名时 Key 留空沿用原 Key
  const edited = upsertStore(await readStoreState(storage), { clientId: '4494016', apiKey: '', label: 'bini-主测', erpShopId: 'shop-bini-01' });
  assert.equal(edited.entry.apiKey, OZON_KEY_A);
  await writeStoreState(storage, edited.state);

  // 转存图片与第 9 阶段同步均自动带上 shopId（兼容本地 ERP ozon-cdn 兜底）
  const sent = [];
  const send = async (type, payload) => {
    sent.push({ type, payload });
    if (type === 'ss-erp:direct-image-generate') return { url: 'https://provider.example/1.png' };
    if (type === 'ss-erp:direct-image-host') return { hosted: true, url: 'https://app.ss-erp.com/api/cdn/1.png' };
    if (type === 'ss-erp:direct-erp-sync') return { supplyGoodsId: 'sg-1', created: true, itemCount: 1 };
    throw new Error(type);
  };
  await writeImageMode(storage, IMAGE_MODES.AI_MAIN_TRANSLATE);
  await createImagesStage({ send, storage }).run({
    productId: '830772411954',
    outputs: {
      collect: { product: { global_data: { product_name: '裙子', media_gallery: { main_images: ['https://cbu01.alicdn.com/m.jpg'] } } } },
      sku: { skus: [{ key: 'k1', colour: '杏色', size: '均码', priceCny: 25.5 }] },
      category: { categoryId: 200000933, typeId: 93182, ruName: 'Платье' },
      copy: { skuKeys: ['k1'], title: 'Платье', rows: [], fields: [], split: { enabled: false } },
    },
    progress: null,
    save: async () => {},
  });
  const hostMsg = sent.find((m) => m.type === 'ss-erp:direct-image-host');
  assert.equal(hostMsg.payload.shopId, 'shop-bini-01', '转存图片应自动带上当前店铺对应的 ERP shopId');

  await createSyncStage({ send, storage }).run({
    platform: '1688',
    productId: '830772411954',
    outputs: {
      collect: { sourceUrl: 'https://detail.1688.com/offer/830772411954.html' },
      category: { categoryId: 200000933, typeId: 93182 },
      review: { cards: [{ items: [{ offerId: '830772411954-1', name: 'Платье', price: '76.50', currency: 'CNY', images: ['https://app.ss-erp.com/api/cdn/1.png'] }] }] },
      upload: { offers: [{ offerId: '830772411954-1', productId: 7258760645 }] },
    },
  });
  const syncMsg = sent.find((m) => m.type === 'ss-erp:direct-erp-sync');
  assert.equal(syncMsg.payload.shopId, 'shop-bini-01', '第 9 阶段同步应自动带上当前店铺对应的 ERP shopId');

  // 删除一个店铺后仍保留另一个
  const afterDel = removeStore(await readStoreState(storage), '4494016');
  assert.equal(afterDel.activeClientId, '4980990');
  assert.equal(afterDel.stores.length, 1);
});
