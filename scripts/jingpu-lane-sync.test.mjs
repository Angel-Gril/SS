// 精铺上架第 9 阶段「同步」（lanes/jingpu/sync.js，P4a）：上架做完后经后台 ss-erp:direct-erp-sync 把结果记到 ERP。
// 载荷的字段对照 ERP 的 apps/server/src/services/direct-listing-sync.ts：directListingSyncSchema 是 strict，多一个字段整条被拒。
// 前面各阶段用 scripts/jingpu-lane-publish-fixtures.mjs 的夹具跑出来；ERP 和 Ozon 都是假实现。
import assert from 'node:assert/strict';
import test from 'node:test';
import { createHandlers } from '../extensions/ss-erp/lanes/jingpu/handlers.js';
import { acceptReview, allowedImagesOf } from '../extensions/ss-erp/lanes/jingpu/review.js';
import { confirmationOf, draftsOf } from '../extensions/ss-erp/lanes/jingpu/review-view.js';
import { createRunStore } from '../extensions/ss-erp/lanes/jingpu/run-store.js';
import { createSyncStage, planSync } from '../extensions/ss-erp/lanes/jingpu/sync.js';
import { createUploadStage } from '../extensions/ss-erp/lanes/jingpu/upload.js';
import { createWorkflow } from '../extensions/ss-erp/lanes/jingpu/workflow.js';
import { memoryLocks, memoryStorage } from './jingpu-lane-fakes.mjs';
import { WAREHOUSE_ID, fakeOzon, reviewed } from './jingpu-lane-publish-fixtures.mjs';

// ERP directListingSyncSchema 和其中 directListingItemSchema 收的字段
const PAYLOAD_KEYS = ['shopId', 'sourcePlatform', 'sourceProductId', 'sourceUrl', 'title', 'categoryId', 'typeId', 'items'];
const ITEM_KEYS = ['offerId', 'skuKey', 'productId', 'price', 'oldPrice', 'currency', 'status', 'images'];
const PAGE = (offerId) => `https://detail.1688.com/offer/${offerId}.html`;

/** 第 1～8 阶段都做完的产出：审核默认全选、库存 10，上传用假 Ozon；采集时的商品页地址带着推广参数。 */
async function uploaded(name) {
  const { offerId, outputs, prepared } = await reviewed(name);
  outputs.collect.sourceUrl = `${PAGE(offerId)}?spm=a26352.13672862.offerlist&sk=consign#detail`;
  outputs.review = acceptReview(confirmationOf(draftsOf(prepared), { stock: 10, warehouseId: WAREHOUSE_ID }), prepared, allowedImagesOf(outputs));
  outputs.upload = await createUploadStage({ send: fakeOzon().send, storage: memoryStorage() })
    .run({ platform: '1688', productId: offerId, outputs, progress: null, save: async () => {} });
  return { offerId, outputs };
}

/** 后台 ss-erp:direct-erp-sync 的假实现：reply(payload, n) 给 ERP 的回复或抛错，默认新建一条货源商品记录。 */
function fakeErp(reply = (payload) => ({ supplyGoodsId: 'sg-1', created: true, itemCount: payload.items.length })) {
  const calls = [];
  const send = async (type, payload) => {
    calls.push({ type, payload: structuredClone(payload) });
    if (type !== 'ss-erp:direct-erp-sync') throw new Error(`没想到的消息 ${type}`);
    return reply(payload, calls.length);
  };
  return { send, calls };
}

test('every uploaded offer goes to ERP with its Ozon product id, prices and hosted images, in the fields ERP takes', async () => {
  for (const name of ['skirt', 'socks']) {
    const { offerId, outputs } = await uploaded(name);
    const { payload, notes } = planSync({ platform: '1688', productId: offerId, outputs });
    const offers = outputs.upload.offers;
    const items = outputs.review.cards.flatMap((card) => card.items);
    assert.deepEqual(notes, []);
    assert.deepEqual(Object.keys(payload).filter((key) => !PAYLOAD_KEYS.includes(key)), [], name);
    assert.deepEqual({ ...payload, items: undefined }, {
      sourcePlatform: '1688', sourceProductId: offerId, sourceUrl: PAGE(offerId), title: items[0].name,
      categoryId: outputs.category.categoryId, typeId: outputs.category.typeId, items: undefined,
    }, `${name}：商品页地址去掉推广参数，标题用第一个货号的`);
    assert.deepEqual(payload.items.map((item) => item.offerId), offers.map((offer) => offer.offerId));
    for (const [index, item] of payload.items.entries()) {
      const listed = items.find((one) => one.offerId === item.offerId);
      assert.deepEqual(Object.keys(item).filter((key) => !ITEM_KEYS.includes(key)), [], `${name} ${item.offerId}`);
      assert.deepEqual([item.productId, item.price, item.oldPrice, item.currency], [String(offers[index].productId), listed.price, listed.oldPrice, 'CNY']);
      assert.deepEqual(item.images, listed.images);
      assert.ok(item.images.length && item.images.every((url) => url.startsWith('https://erp.example.test/hosted/')), '只有转存过的图');
    }
  }
});

test('the sync stage sends the payload once and keeps what ERP answered', async () => {
  const { offerId, outputs } = await uploaded('skirt');
  const erp = fakeErp();
  const stage = createSyncStage({ send: erp.send });
  assert.deepEqual(await stage.run({ platform: '1688', productId: offerId, outputs }), { supplyGoodsId: 'sg-1', created: true, itemCount: 16, notes: [] });
  assert.equal(erp.calls.length, 1);
  assert.deepEqual(erp.calls[0].payload, planSync({ platform: '1688', productId: offerId, outputs }).payload);
  assert.equal(await stage.check({}), undefined, 'ERP 按来源商品覆盖写，重试前不用查');
});

test('when ERP cannot take it the run still finishes: the listing stays done and the sync is skipped with the reason', async () => {
  const { offerId, outputs } = await uploaded('skirt');
  const storage = memoryStorage();
  const store = createRunStore({ storage, exclusive: memoryLocks() });
  await store.update('1688', offerId, (record) => {
    for (const id of ['collect', 'sku', 'category', 'copy', 'images', 'review', 'upload']) Object.assign(record.stages[id], { status: 'done', output: outputs[id] });
    for (const id of ['vision', 'translate']) record.stages[id].status = 'skipped';
  });
  const erp = fakeErp(() => { throw new Error('设备未配对'); });
  const handlers = createHandlers({ requestCapture: async () => { throw new Error('不应重新采集'); }, send: erp.send, storage });
  assert.equal((await createWorkflow({ store, handlers }).start({ platform: '1688', productId: offerId })).state, 'done');
  const record = await store.read('1688', offerId);
  assert.equal(record.stages.upload.status, 'done');
  assert.deepEqual([record.stages.sync.status, record.stages.sync.error], ['skipped', { message: '上架已经完成，结果没记到 ERP：设备未配对' }]);
});

test('more than 100 offers: the first 100 go to ERP and the rest are named in the notes; nothing uploaded, nothing synced', () => {
  const offers = Array.from({ length: 101 }, (_, index) => ({ offerId: `A${index + 1}`, cardBase: `A${index + 1}`, productId: 900000 + index }));
  const outputs = {
    collect: { sourceUrl: 'http://detail.1688.com/offer/1087518215857.html' },
    category: { categoryId: 17028922, typeId: 0 },
    review: { cards: offers.map((offer) => ({ cardBase: offer.offerId, items: [{
      offerId: offer.offerId, name: 'Носки женские хлопковые', price: '57.00', oldPrice: null, currency: 'CNY',
      images: ['https://erp.example.test/hosted/1.png', 'http://img.example.test/x.png'],
    }] })) },
    upload: { offers },
  };
  const { payload, notes } = planSync({ platform: '1688', productId: '1087518215857', outputs });
  assert.equal(payload.items.length, 100);
  assert.deepEqual(notes, ['ERP 一次最多收 100 个货号，后面 1 个没有同步']);
  assert.equal('sourceUrl' in payload, false, '不是 https 的商品页地址不带');
  assert.equal('typeId' in payload, false, '没有的类型号不带');
  assert.deepEqual(payload.items[0], { offerId: 'A1', productId: '900000', price: '57.00', currency: 'CNY', images: ['https://erp.example.test/hosted/1.png'] });
  assert.throws(() => planSync({ platform: '1688', productId: '1', outputs: { upload: { offers: [] } } }), /没有可同步的/);
});
