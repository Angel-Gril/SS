// 精铺上架第 8 阶段「上传」（lanes/jingpu/upload.js）。上传的消息和载荷与冻结的旧面板 runPublish、runSplitPublish
// （源码原样在 vm 里跑）逐条比对；中断、部分失败、限流、库存等审核后续跑时只查询和重传没完成的货号。Ozon 是假实现。
import assert from 'node:assert/strict';
import test from 'node:test';
import { skuLabelOf } from '../extensions/ss-erp/lanes/jingpu/attribute-plan.js';
import { createHandlers } from '../extensions/ss-erp/lanes/jingpu/handlers.js';
import { createLedger } from '../extensions/ss-erp/lanes/jingpu/ledger.js';
import { UNKNOWN_OUTCOME } from '../extensions/ss-erp/lanes/jingpu/messages.js';
import { acceptReview, allowedImagesOf } from '../extensions/ss-erp/lanes/jingpu/review.js';
import { confirmationOf, draftsOf } from '../extensions/ss-erp/lanes/jingpu/review-view.js';
import { createRunStore } from '../extensions/ss-erp/lanes/jingpu/run-store.js';
import { createUploadStage } from '../extensions/ss-erp/lanes/jingpu/upload.js';
import { createWorkflow } from '../extensions/ss-erp/lanes/jingpu/workflow.js';
import { memoryLocks, memoryStorage } from './jingpu-lane-fakes.mjs';
import { WAREHOUSE_ID, fakeOzon, legacyPublish, publishSteps, reviewed } from './jingpu-lane-publish-fixtures.mjs';

/** 审核通过后交给上传的内容（默认全选、库存 10）。 */
async function approved(name) {
  const { offerId, outputs, prepared } = await reviewed(name);
  outputs.review = acceptReview(confirmationOf(draftsOf(prepared), { stock: 10, warehouseId: WAREHOUSE_ID }), prepared, allowedImagesOf(outputs));
  return { offerId, outputs };
}

/**
 * 状态记录里第 1～7 阶段已经完成，只剩上传和同步；用页面的阶段实现跑流程。第 9 阶段的 ss-erp:direct-erp-sync
 * 交给假 ERP（记在 synced 里，回复新建了一条货源商品记录），其余消息交给假 Ozon。
 */
async function laneRun(name, ozon) {
  const { offerId, outputs } = await approved(name);
  const storage = memoryStorage();
  const store = createRunStore({ storage, exclusive: memoryLocks() });
  await store.update('1688', offerId, (record) => {
    for (const id of ['collect', 'sku', 'category', 'copy', 'images', 'review']) Object.assign(record.stages[id], { status: 'done', output: outputs[id] });
    for (const id of ['vision', 'translate']) record.stages[id].status = 'skipped';
  });
  const synced = [];
  const send = async (type, payload) => {
    if (type !== 'ss-erp:direct-erp-sync') return ozon.send(type, payload);
    synced.push(structuredClone(payload));
    return { supplyGoodsId: 'sg-1', created: true, itemCount: payload.items.length };
  };
  const handlers = createHandlers({ requestCapture: async () => { throw new Error('不应重新采集'); }, send, storage });
  const workflow = createWorkflow({ store, handlers });
  const ledger = createLedger({ storage });
  return {
    offerId, outputs, synced,
    start: () => workflow.start({ platform: '1688', productId: offerId }),
    record: () => store.read('1688', offerId),
    ledgered: async () => Object.keys((await ledger.read('1688', offerId)).offers).sort(),
  };
}
const offersOf = (outputs) => outputs.review.cards.flatMap((card) => card.items.map((item) => item.offerId));
const imports = (ozon) => publishSteps(ozon.calls).filter((one) => one.action === 'import').map((one) => one.items.map((item) => item.offerId));

test('the skirt upload sends the same steps and payloads as the old panel runPublish, without its fixed waits', async () => {
  const { offerId, outputs } = await approved('skirt');
  const lane = fakeOzon();
  await createUploadStage({ send: lane.send, storage: memoryStorage() })
    .run({ platform: '1688', productId: offerId, outputs, progress: null, save: async () => {} });
  const legacy = fakeOzon();
  const items = outputs.review.cards[0].items.map((item) => ({ ...item, blockers: [], missingRequired: [] }));
  const { errors, waits } = await legacyPublish({
    send: legacy.send, sourceId: offerId, split: false, stock: 10,
    skus: outputs.sku.skus.map((one) => ({ key: one.key, label: skuLabelOf(one) })),
    plan: { offerBase: offerId, items, blockers: [], notes: [], ready: true, category: {} },
    workspace: { fields: outputs.copy.fields, values: outputs.copy.rows },
  });
  assert.deepEqual(errors, []);
  assert.deepEqual(publishSteps(lane.calls), publishSteps(legacy.calls));
  assert.deepEqual(publishSteps(lane.calls).map((one) => one.action), ['pictures', 'import', 'poll', 'products', 'price', 'stock']);
  assert.equal(publishSteps(lane.calls).find((one) => one.action === 'import').items.length, 16, '一张卡的 16 个货号一次导入');
  assert.deepEqual(publishSteps(lane.calls).at(-1), { action: 'stock', offers: offersOf(outputs), stock: 10, warehouseId: WAREHOUSE_ID });
  assert.deepEqual(waits, [40000, 5000, 6000], '旧面板提交图片后等 40 秒，查结果前等 5 秒、查商品前等 6 秒');
});

test('the split socks upload matches the old panel runSplitPublish: pictures once, one import per card, stock at the end', async () => {
  const { offerId, outputs } = await approved('socks');
  const lane = fakeOzon();
  await createUploadStage({ send: lane.send, storage: memoryStorage() })
    .run({ platform: '1688', productId: offerId, outputs, progress: null, save: async () => {} });
  const legacy = fakeOzon();
  const { errors, waits } = await legacyPublish({
    send: legacy.send, sourceId: offerId, split: true, stock: 10,
    skus: outputs.sku.skus.map((one) => ({ key: one.key, label: skuLabelOf(one) })),
    splitPlans: {
      merged: { offerBase: offerId, ready: true, blockers: [], notes: [] },
      cards: outputs.review.cards.map((card) => ({ segment: card.segment, cardBase: card.cardBase, items: card.items, update: false })),
    },
  });
  assert.deepEqual(errors, []);
  assert.deepEqual(publishSteps(lane.calls), publishSteps(legacy.calls));
  assert.deepEqual(publishSteps(lane.calls).map((one) => one.action), ['pictures',
    ...Array(3).fill(['import', 'poll', 'products', 'price']).flat(), 'stock']);
  assert.equal(publishSteps(lane.calls)[0].entries.length, 3, '三张卡的图片一次提交');
  assert.ok(waits.length > 0, '旧面板在拆卡上架里也按固定时长等待');
});

test('a full run with the page handlers uploads, records every offer in the ledger, syncs the result to ERP and finishes', async () => {
  const run = await laneRun('skirt', fakeOzon());
  assert.equal((await run.start()).state, 'done');
  const record = await run.record();
  assert.equal(record.stages.upload.status, 'done');
  assert.deepEqual(record.stages.upload.output.offers.map((one) => one.offerId), offersOf(run.outputs));
  assert.deepEqual(await run.ledgered(), [...offersOf(run.outputs)].sort());
  assert.equal(record.stages.sync.status, 'done', '第 9 阶段在 P4a 接上');
  assert.deepEqual(record.stages.sync.output, { supplyGoodsId: 'sg-1', created: true, itemCount: 16, notes: [] });
  assert.deepEqual(run.synced.map((payload) => payload.items.map((item) => item.offerId)), [offersOf(run.outputs)], '上传做完后同步一次');
});

test('offers whose import failed are the only ones imported again; the ledger only gets offers that went through', async () => {
  const failing = new Set(['984846846501-S', '984846846501-M-2']);
  const ozon = fakeOzon({
    poll: (payload, n, { tasks, created }) => {
      if (n > 1) return undefined;
      const offers = tasks.get(payload.taskId);
      for (const offerId of offers) if (!failing.has(offerId)) created.add(offerId);
      return { done: true, items: offers.map((offerId) => ({ offerId, status: failing.has(offerId) ? 'failed' : 'imported',
        errors: failing.has(offerId) ? ['error_attribute_values_out_of_range'] : [] })) };
    },
  });
  const run = await laneRun('skirt', ozon);
  const first = await run.start();
  assert.deepEqual([first.state, first.stageId], ['failed', 'upload']);
  assert.match(first.error.message, /完成 14\/16.*984846846501-S error_attribute_values_out_of_range/);
  assert.equal((await run.ledgered()).length, 14);
  assert.equal((await run.start()).state, 'done');
  assert.deepEqual(imports(ozon), [offersOf(run.outputs), [...failing]]);
  assert.equal(publishSteps(ozon.calls).filter((one) => one.action === 'pictures').length, 1, '图片不重复提交');
  const prices = publishSteps(ozon.calls).filter((one) => one.action === 'price').map((one) => one.prices.length);
  assert.deepEqual(prices, [14, 2], '价格只给新建出来的货号设');
  assert.equal((await run.ledgered()).length, 16);
});

test('after a lost import reply the retry asks Ozon first and does not import the offers again', async () => {
  const ozon = fakeOzon({
    import: (payload, n, { created }) => {
      if (n > 1) return undefined;
      for (const item of payload.items) created.add(item.offerId);
      throw Object.assign(new Error('请求结果不确定（message port closed），重试前要先查询状态'), { outcome: UNKNOWN_OUTCOME });
    },
  });
  const run = await laneRun('skirt', ozon);
  assert.equal((await run.start()).state, 'failed');
  assert.ok(Object.values((await run.record()).stages.upload.progress.offers).every((entry) => entry.state === 'sending'));
  assert.equal((await run.start()).state, 'done');
  assert.equal(imports(ozon).length, 1, 'Ozon 上已经建出来的货号不再导入');
  const steps = publishSteps(ozon.calls).map((one) => one.action);
  assert.deepEqual(steps, ['pictures', 'import', 'products', 'price', 'stock'], '重试前先按货号查商品');
});

test('Ozon still processing the import: the retry polls the same task instead of importing again', async () => {
  const ozon = fakeOzon({
    poll: (payload, n, { tasks }) => (n === 1
      ? { done: false, items: tasks.get(payload.taskId).map((offerId) => ({ offerId, status: 'pending', errors: [] })) } : undefined),
  });
  const run = await laneRun('skirt', ozon);
  const first = await run.start();
  assert.match(first.error.message, /等 Ozon 处理导入 16.*隔一会儿点「继续」/);
  assert.equal((await run.start()).state, 'done');
  assert.equal(imports(ozon).length, 1);
  assert.deepEqual(publishSteps(ozon.calls).filter((one) => one.action === 'poll').map((one) => one.taskId), [1001, 1001]);
});

test('a rate limit stops importing the remaining cards; the next run imports only those', async () => {
  const ozon = fakeOzon({ import: (_payload, n) => (n === 2 ? (() => { throw new Error('Ozon 429：periodic_limit_exceeded'); })() : undefined) });
  const run = await laneRun('socks', ozon);
  const first = await run.start();
  assert.match(first.error.message, /完成 1\/3.*还没导入 2.*Ozon 限流/);
  assert.equal((await run.start()).state, 'done');
  assert.deepEqual(imports(ozon), [[`${run.offerId}1`], [`${run.offerId}2`], [`${run.offerId}2`], [`${run.offerId}3`]]);
});

test('stock refused while Ozon still moderates: price is kept, stock is set on the next run, the ledger waits for it', async () => {
  const ozon = fakeOzon({
    stock: (payload, n) => (n === 1 ? { ok: [], failed: payload.offers.map((offerId) => ({ offerId, codes: ['NOT_PASS_MODERATION'] })) } : undefined),
  });
  const run = await laneRun('skirt', ozon);
  const first = await run.start();
  assert.match(first.error.message, /已建出、等价格或库存 16.*库存等 Ozon 建完或审核完再设/);
  assert.deepEqual(await run.ledgered(), [], '库存没设上的货号还不算上架成功');
  assert.equal((await run.start()).state, 'done');
  assert.deepEqual(publishSteps(ozon.calls).map((one) => one.action), ['pictures', 'import', 'poll', 'products', 'price', 'stock', 'stock']);
  assert.equal((await run.ledgered()).length, 16);
});
