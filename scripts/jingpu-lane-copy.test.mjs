// 精铺上架第 5 阶段「文案和属性」（extensions/ss-erp/lanes/jingpu/copy.js、attribute-plan.js）。
// 夹具：scripts/fixtures/jingpu/ozon-attribute-cases.json（类目属性和俄文字典）、1688-real-cases.json（标题、颜色、尺码）。
// 属性、标题、描述逐行和冻结的旧面板 buildPlan 比对（旧面板的函数源码原样在 vm 里跑），再和提交记录里的真实上架结果比对。
// 后台和存储是假实现。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { pickDictionaryValue, planPrefill, planVariantPrefill } from '../extensions/ss-erp/shared/ozon/attribute-prefill.js';
import { colorsFromText } from '../extensions/ss-erp/shared/ozon/color-lexicon.js';
import { buildRuTitle } from '../extensions/ss-erp/shared/ozon/title-rules.js';
import { variantBlockers } from '../extensions/ss-erp/shared/ozon/variant-key.js';
import { offerIdFor } from '../extensions/ss-erp/shared/publish/direct-lane.js';
import { skuLabelOf } from '../extensions/ss-erp/lanes/jingpu/attribute-plan.js';
import { DESCRIPTION_ID, createCopyStage, stripLinks, trimToSentence } from '../extensions/ss-erp/lanes/jingpu/copy.js';
import { createHandlers } from '../extensions/ss-erp/lanes/jingpu/handlers.js';
import { createRunStore } from '../extensions/ss-erp/lanes/jingpu/run-store.js';
import { createWorkflow } from '../extensions/ss-erp/lanes/jingpu/workflow.js';
import { memoryLocks, memoryStorage } from './jingpu-lane-fakes.mjs';
import { ATTRIBUTE_CASES, fakeAttributeBackend, legacyBuildPlan, schemaFields } from './jingpu-lane-ozon-fixtures.mjs';

const REAL = JSON.parse(fs.readFileSync('scripts/fixtures/jingpu/1688-real-cases.json', 'utf8')).cases;
const LEGACY_MODULES = { planPrefill, planVariantPrefill, pickDictionaryValue, colorsFromText, buildRuTitle, variantBlockers, offerIdFor };

const sku = (key, colour, size) => ({ key, colour, size, priceCny: 10, priceSource: 'source', stock: null, image: null });
const skirtSkus = () => REAL.skirt.colours.flatMap((colour) => REAL.skirt.sizes.map((size) => sku(`${REAL.skirt.offerId}-${colour}-${size}`, colour, size)));
const socksSkus = () => Array.from({ length: ATTRIBUTE_CASES.socks.styles }, (_, index) => {
  const style = REAL.socks.styleName.replace('{n}', String(index + 1).padStart(2, '0'));
  return sku(`${REAL.socks.offerId}-${index + 1}`, style, REAL.socks.size);
});

/** 一个夹具类目：假后台、第 3 阶段的产出、第 1 阶段里第 5 阶段用到的标题。 */
function caseOf(name, { fields: pickFields = (list) => list, fail } = {}) {
  const fixture = ATTRIBUTE_CASES[name];
  const fields = schemaFields(pickFields(fixture.fields));
  const backend = fakeAttributeBackend({ fields, dictionaries: fixture.dictionaries, fail });
  const category = { categoryId: fixture.categoryId, typeId: fixture.typeId, ruName: fixture.ruName, zhName: '', path: [], from: 'recommend' };
  return { fixture, fields, backend, category, title: REAL[name].title, offerId: fixture.offerId };
}

const collected = (title) => ({ product: { global_data: { product_name: title } } });
const ctxOf = (item, skus) => ({ productId: item.offerId, outputs: { collect: collected(item.title), sku: { skus }, category: item.category } });
const runLane = (item, skus) => createCopyStage({ send: item.backend.send, storage: memoryStorage() }).run(ctxOf(item, skus));
const runLegacy = (item, skus) => legacyBuildPlan({
  send: item.backend.send, modules: LEGACY_MODULES, category: item.category, ruName: item.category.ruName,
  sourceTitle: item.title, offerId: item.offerId, skus: skus.map((one) => ({ key: one.key, label: skuLabelOf(one) })),
});
// 两边的属性行统一成同一形状再比：旧面板的未解析标记叫 __unresolved，规则以外补上的行没有这个标记
const rowsOf = (values) => values.map((row) => ({
  attributeId: Number(row.attributeId), skuKey: row.skuKey == null ? null : String(row.skuKey), value: String(row.value ?? ''),
  dictionaryValueIds: (row.dictionaryValueIds || []).map(Number), unresolved: Boolean(row.__unresolved ?? row.unresolved),
}));
const resolved = (rows, attributeId) => rows.filter((row) => row.attributeId === attributeId && !row.unresolved);

test('attributes, title and description are the same as the old panel, row by row', async () => {
  const cases = [
    ['skirt, 4 colours x 4 sizes', 'skirt', skirtSkus()],
    ['skirt, one SKU', 'skirt', skirtSkus().slice(0, 1)],
    ['socks, styles in the colour dimension, one size', 'socks', socksSkus()],
  ];
  for (const [label, name, skus] of cases) {
    const legacy = await runLegacy(caseOf(name), skus);
    const lane = await runLane(caseOf(name), skus);
    assert.deepEqual(rowsOf(lane.rows), rowsOf(legacy.values), label);
    assert.equal(lane.title, legacy.title, label);
    assert.equal(lane.description, legacy.values.find((row) => Number(row.attributeId) === DESCRIPTION_ID).value, label);
    assert.deepEqual(legacy.waits, [], `${label}：夹具里字典都读得到，旧面板不应等待`);
  }
});

test('the skirt resolves to its recorded colours and title, every SKU with its own colour and size', async () => {
  const { recorded } = ATTRIBUTE_CASES.skirt;
  const skus = skirtSkus();
  const lane = await runLane(caseOf('skirt'), skus);
  assert.equal(lane.title, recorded.title);
  const colours = resolved(lane.rows, 10096);
  assert.equal(colours.length, 16);
  for (const one of skus) {
    assert.deepEqual(colours.find((row) => row.skuKey === one.key).dictionaryValueIds, [recorded.colours[one.colour]], one.key);
  }
  // 4 个尺码按字母码换算成俄码 44～50，每个 SKU 一行
  assert.deepEqual([...new Set(resolved(lane.rows, 4295).map((row) => row.value))], ['44', '46', '48', '50']);
  assert.equal(resolved(lane.rows, 4295).length, 16);
  assert.deepEqual([...new Set(resolved(lane.rows, 9163).map((row) => row.value))], ['Женский']);
  assert.deepEqual(lane.variant.supported, true);
  assert.deepEqual([lane.blockers, lane.unresolved, lane.duplicateSkus], [[], [], []]);
  assert.equal(lane.skuKeys.length, 16);
  assert.equal(lane.description, 'Юбка женская короткая А-силуэт. Юбка');
});

test('the socks resolve to the recorded one-size value and title', async () => {
  const { recorded } = ATTRIBUTE_CASES.socks;
  const lane = await runLane(caseOf('socks'), socksSkus());
  assert.equal(lane.title, recorded.title);
  const sizes = resolved(lane.rows, 4295);
  assert.equal(sizes.length, ATTRIBUTE_CASES.socks.styles);
  assert.ok(sizes.every((row) => row.dictionaryValueIds[0] === recorded.size.id && row.value === recorded.size.value));
  // 旧面板的规格名规则把「款式01」里的 01 当成尺码去查字典，查不到留下未解析的行（照搬，由上传前的预检报出来）
  assert.deepEqual(lane.unresolved, [{ attributeId: 4295, name: '俄罗斯尺码' }]);
  // 9533「制造商尺码」不填
  assert.equal(lane.rows.filter((row) => row.attributeId === 9533).length, 0);
});

test('SKUs with the same colour and size are planned once and reported', async () => {
  const skus = [sku('a', '黑色', 'S'), sku('b', '黑色', 's'), sku('c', '黑色', 'M')];
  const lane = await runLane(caseOf('skirt'), skus);
  assert.deepEqual([lane.skuKeys, lane.duplicateSkus], [['a', 'c'], ['b']]);
  assert.ok(lane.rows.every((row) => row.skuKey !== 'b'));
});

test('the size fallback uses the SKU size; a SKU without a size gets no size row', async () => {
  const item = caseOf('socks');
  const lane = await runLane(item, [sku('a', '黑色', '均码'), sku('b', '白色', '')]);
  assert.deepEqual(resolved(lane.rows, 4295).map((row) => [row.skuKey, row.value]), [['a', 'универсальный']]);
});

test('a category that cannot group several SKUs is reported to the later stages instead of stopping here', async () => {
  const withoutSize = (list) => list.filter((one) => one.attributeId !== 4295);
  const skus = skirtSkus().slice(0, 2);
  await assert.rejects(runLegacy(caseOf('skirt', { fields: withoutSize }), skus), /类目不支持多变体成组/);
  const lane = await runLane(caseOf('skirt', { fields: withoutSize }), skus);
  assert.equal(lane.variant.supported, false);
  assert.deepEqual(lane.blockers.map((one) => one.code), ['VARIANT_UNSUPPORTED']);
  // 不剔除属性：怎么拆卡由后面的阶段决定
  assert.equal(resolved(lane.rows, 10096).length, 2);
});

test('an unreadable schema or dictionary fails the stage at once; the old panel waited and retried', async () => {
  const empty = caseOf('skirt', { fields: () => [] });
  await assert.rejects(runLane(empty, skirtSkus()), /读不到类目 200000933\/93283 的属性/);
  await assert.rejects(runLegacy(empty, skirtSkus()), /读取类目属性失败/);
  const limited = caseOf('skirt', { fail: { 10096: '429 Too Many Requests' } });
  await assert.rejects(runLane(limited, skirtSkus()), /读不到属性 10096 的字典（429 Too Many Requests）/);
  const legacy = await runLegacy(caseOf('skirt', { fail: { 4295: '429 Too Many Requests' } }), skirtSkus().map((one) => ({ ...one, size: '均码' })));
  assert.deepEqual(legacy.waits, [3000, 12000, 18000, 24000], '旧面板读不到尺码字典时按固定时长等待');
  const stage = createCopyStage({ send: caseOf('skirt').backend.send, storage: memoryStorage() });
  await assert.rejects(stage.run({ productId: '1', outputs: { collect: collected('x'), sku: { skus: skirtSkus() }, category: null } }), /还没有选定类目/);
  await assert.rejects(stage.run({ productId: '1', outputs: { collect: collected('x'), sku: { skus: [] }, category: caseOf('skirt').category } }), /还没有确认要上架的 SKU/);
});

test('the description ends on a sentence boundary and carries no links', () => {
  assert.equal(stripLinks('Юбка https://detail.1688.com/offer/1.html из хлопка www.example.ru, см. taobao.com/x'), 'Юбка из хлопка см.');
  const long = `${'Слово '.repeat(20)}конец. ${'ещё '.repeat(600)}`;
  assert.ok(trimToSentence(long).endsWith('конец.'));
  assert.equal(trimToSentence('  Коротко  без точки '), 'Коротко без точки');
});

test('with the page handlers a run passes the copy stage and goes on to the images stage', async () => {
  const item = caseOf('skirt');
  const product = { platform: '1688', productId: item.offerId };
  const store = createRunStore({ storage: memoryStorage(), exclusive: memoryLocks() });
  const handlers = createHandlers({
    requestCapture: async () => { throw new Error('不应重新采集'); }, send: item.backend.send, storage: memoryStorage(),
  });
  await store.update(product.platform, product.productId, (record) => {
    Object.assign(record.stages.collect, { status: 'done', output: collected(item.title) });
    Object.assign(record.stages.sku, { status: 'done', output: { skus: skirtSkus() } });
    Object.assign(record.stages.category, { status: 'done', output: item.category });
  });
  const result = await createWorkflow({ store, handlers }).start(product);
  assert.deepEqual([result.state, result.stageId], ['failed', 'images']);
  const record = await store.read(product.platform, product.productId);
  assert.equal(record.stages.vision.status, 'skipped');
  assert.equal(record.stages.copy.status, 'done');
  assert.equal(record.stages.copy.output.title, ATTRIBUTE_CASES.skirt.recorded.title);
  // 这里的假后台不出图：第 6a 阶段已经接上，向生图服务要图（scripts/jingpu-lane-images.test.mjs 测它）
  assert.match(record.stages.images.error.message, /没想到的消息 ss-erp:direct-image-generate/);
  assert.equal(record.stages.copy.output.split.enabled, false);
});
