// 精铺上架第 5 阶段「文案和属性」（extensions/ss-erp/lanes/jingpu/copy.js、attribute-plan.js、copy-ai.js）。
// 夹具：scripts/fixtures/jingpu/ozon-attribute-cases.json（类目属性和俄文字典）、1688-real-cases.json（标题、颜色、尺码）、
// vision-report-cases.json（第 4 阶段的视觉报告，合成数据）。
// 属性、标题、描述逐行和冻结的旧面板 buildPlan 比对（旧面板的函数源码原样在 vm 里跑），再和提交记录里的真实上架结果比对。
// AI 标题和描述（AI 写、规则把关）的后台回复、Ozon 后台和存储都是假实现。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { pickDictionaryValue, planPrefill, planVariantPrefill } from '../extensions/ss-erp/shared/ozon/attribute-prefill.js';
import { colorsFromText } from '../extensions/ss-erp/shared/ozon/color-lexicon.js';
import { buildRuTitle } from '../extensions/ss-erp/shared/ozon/title-rules.js';
import { variantBlockers } from '../extensions/ss-erp/shared/ozon/variant-key.js';
import { offerIdFor } from '../extensions/ss-erp/shared/publish/direct-lane.js';
import { flattenObserved, skuLabelOf } from '../extensions/ss-erp/lanes/jingpu/attribute-plan.js';
import { categoryNoun, titleProblem } from '../extensions/ss-erp/lanes/jingpu/copy-ai.js';
import { DESCRIPTION_ID, createCopyStage, stripLinks, trimToSentence } from '../extensions/ss-erp/lanes/jingpu/copy.js';
import { createHandlers } from '../extensions/ss-erp/lanes/jingpu/handlers.js';
import { ALIYUN_KEY, MODEL_DEFAULTS } from '../extensions/ss-erp/lanes/jingpu/models.js';
import { createRunStore } from '../extensions/ss-erp/lanes/jingpu/run-store.js';
import { createWorkflow } from '../extensions/ss-erp/lanes/jingpu/workflow.js';
import { memoryLocks, memoryStorage } from './jingpu-lane-fakes.mjs';
import { ATTRIBUTE_CASES, fakeAttributeBackend, legacyBuildPlan, schemaFields } from './jingpu-lane-ozon-fixtures.mjs';

const REAL = JSON.parse(fs.readFileSync('scripts/fixtures/jingpu/1688-real-cases.json', 'utf8')).cases;
const VISION = JSON.parse(fs.readFileSync('scripts/fixtures/jingpu/vision-report-cases.json', 'utf8'));
const VISION_EXTRA = { fields: VISION.skirtExtraFields, dictionaries: VISION.skirtExtraDictionaries };
const LEGACY_MODULES = { planPrefill, planVariantPrefill, pickDictionaryValue, colorsFromText, buildRuTitle, variantBlockers, offerIdFor };

const sku = (key, colour, size) => ({ key, colour, size, priceCny: 10, priceSource: 'source', stock: null, image: null });
const skirtSkus = () => REAL.skirt.colours.flatMap((colour) => REAL.skirt.sizes.map((size) => sku(`${REAL.skirt.offerId}-${colour}-${size}`, colour, size)));
const socksSkus = () => Array.from({ length: ATTRIBUTE_CASES.socks.styles }, (_, index) => {
  const style = REAL.socks.styleName.replace('{n}', String(index + 1).padStart(2, '0'));
  return sku(`${REAL.socks.offerId}-${index + 1}`, style, REAL.socks.size);
});

/** 一个夹具类目：假后台、第 3 阶段的产出、第 1 阶段里第 5 阶段用到的标题。extra 是补进类目的属性和字典。 */
function caseOf(name, { fields: pickFields = (list) => list, fail, extra = { fields: [], dictionaries: {} } } = {}) {
  const fixture = ATTRIBUTE_CASES[name];
  const fields = schemaFields([...pickFields(fixture.fields), ...extra.fields]);
  const backend = fakeAttributeBackend({ fields, dictionaries: { ...fixture.dictionaries, ...extra.dictionaries }, fail });
  const category = { categoryId: fixture.categoryId, typeId: fixture.typeId, ruName: fixture.ruName, zhName: '', path: [], from: 'recommend' };
  return { fixture, fields, backend, category, title: REAL[name].title, offerId: fixture.offerId };
}

const collected = (title) => ({ product: { global_data: { product_name: title } } });
const ctxOf = (item, skus, vision = null) => ({
  productId: item.offerId, outputs: { collect: collected(item.title), sku: { skus }, category: item.category, vision },
});
const runLane = (item, skus, vision = null) => createCopyStage({ send: item.backend.send, storage: memoryStorage() }).run(ctxOf(item, skus, vision));
const runLegacy = (item, skus, vision = null) => legacyBuildPlan({
  send: item.backend.send, modules: LEGACY_MODULES, category: item.category, ruName: item.category.ruName,
  sourceTitle: item.title, offerId: item.offerId, skus: skus.map((one) => ({ key: one.key, label: skuLabelOf(one) })), vision,
});

// ---- AI 文案：阿里云 Key 存在页面的存储里；后台 ss-erp:direct-ai-text 的回复是假的 ----
const ALIYUN = { apiKey: 'sk-test-0123456789abcdef', baseUrl: '', visionModel: '', textModel: '' };
async function keyedStorage() {
  const storage = memoryStorage();
  await storage.set(ALIYUN_KEY, ALIYUN);
  return storage;
}
/** title、description：AI 回的文本，或者一个 Error（这次调用失败）。calls 记下每次 AI 请求的载荷。 */
function withAi(item, { title, description }) {
  const calls = [];
  const send = async (type, payload) => {
    if (type !== 'ss-erp:direct-ai-text') return item.backend.send(type, payload);
    const kind = payload.messages[0].role === 'system' ? 'title' : 'description';
    calls.push({ kind, payload });
    const reply = kind === 'title' ? title : description;
    if (reply instanceof Error) throw reply;
    return { content: reply, model: payload.model };
  };
  return { send, calls };
}
async function runWithAi(item, skus, replies, vision = null) {
  const ai = withAi(item, replies);
  const lane = await createCopyStage({ send: ai.send, storage: await keyedStorage() }).run(ctxOf(item, skus, vision));
  return { lane, calls: ai.calls };
}
const userText = (call) => call.payload.messages[call.payload.messages.length - 1].content;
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
  // 没填阿里云 Key：视觉分析跳过（scripts/jingpu-lane-vision.test.mjs 测它），文案用规则版
  assert.equal(record.stages.vision.status, 'skipped');
  assert.match(record.stages.vision.error.message, /没填阿里云 Key/u);
  assert.equal(record.stages.copy.status, 'done');
  assert.deepEqual(record.stages.copy.output.textNotes, ['没填阿里云 Key：标题和描述用规则生成']);
  assert.equal(record.stages.copy.output.title, ATTRIBUTE_CASES.skirt.recorded.title);
  // 这里的假后台不出图：第 6a 阶段已经接上，向生图服务要图（scripts/jingpu-lane-images.test.mjs 测它）
  assert.match(record.stages.images.error.message, /没想到的消息 ss-erp:direct-image-generate/);
  assert.equal(record.stages.copy.output.split.enabled, false);
});

// ---- 第 4 阶段的视觉报告（vision-report-cases.json，合成数据）----

test('with a vision report the attributes, title and description are the same as the old panel, row by row', async () => {
  const { flat, nested, summaryOnly } = VISION.cases;
  const cases = [
    ['skirt, 4 colours x 4 sizes, flat observations', 'skirt', skirtSkus(), flat],
    ['skirt, one SKU, nested observations', 'skirt', skirtSkus().slice(0, 1), nested],
    ['socks, styles in the colour dimension, summary only', 'socks', socksSkus(), summaryOnly],
  ];
  for (const [label, name, skus, vision] of cases) {
    const extra = name === 'skirt' ? VISION_EXTRA : undefined;
    const legacy = await runLegacy(caseOf(name, { extra }), skus, vision);
    const lane = await runLane(caseOf(name, { extra }), skus, vision);
    assert.deepEqual(rowsOf(lane.rows), rowsOf(legacy.values), label);
    assert.equal(lane.title, legacy.title, label);
    assert.equal(lane.description, legacy.values.find((row) => Number(row.attributeId) === DESCRIPTION_ID).value, label);
  }
});

test('observed attributes fill only what is still empty, and the vision summary gives the colour when style names have none', async () => {
  const skus = skirtSkus();
  const lane = await runLane(caseOf('skirt', { extra: VISION_EXTRA }), skus, VISION.cases.flat);
  // 材质（必填）按属性观察对上字典，每个 SKU 一行；没有视觉报告时规则填不上
  const material = resolved(lane.rows, 6383);
  assert.equal(material.length, 16);
  assert.ok(material.every((row) => row.dictionaryValueIds[0] === 9400002 && row.value === 'Хлопок'));
  const without = await runLane(caseOf('skirt', { extra: VISION_EXTRA }), skus);
  assert.equal(resolved(without.rows, 6383).length, 0);
  // 季节补上后只有一个取值、又不是必填，成组判断时剔除（旧面板一样）
  assert.equal(lane.rows.filter((row) => row.attributeId === 4495).length, 0);
  // 性别规则已经填了女款，视觉说的 Мужской 不覆盖
  assert.deepEqual([...new Set(resolved(lane.rows, 9163).map((row) => row.value))], ['Женский']);
  // 嵌套的属性观察拍平后按「、」拆开：中文的「棉」对不上俄文字典，用下一个 Полиэстер
  assert.deepEqual(flattenObserved(VISION.cases.nested.report['属性观察']), { 类目: 'Юбка', 材质: '棉、Полиэстер', 季节: 'Лето' });
  const nested = await runLane(caseOf('skirt', { extra: VISION_EXTRA }), skus.slice(0, 1), VISION.cases.nested);
  assert.deepEqual(resolved(nested.rows, 6383).map((row) => row.dictionaryValueIds[0]), [9400001]);
  // 袜子的款式名里没有颜色词：视觉总结里的「黑色」代替默认的米色
  const colourIds = (result) => [...new Set(resolved(result.rows, 10096).map((row) => row.dictionaryValueIds[0]))];
  assert.deepEqual(colourIds(await runLane(caseOf('socks'), socksSkus(), VISION.cases.summaryOnly)), [61574]);
  assert.deepEqual(colourIds(await runLane(caseOf('socks'), socksSkus())), [61573]);
});

// ---- AI 写标题和描述，规则把关（copy-ai.js）----

test('with an Aliyun key the AI writes the title and the description, checked by the rules', async () => {
  const aiTitle = 'Юбка женская мини А-силуэт из хлопка';
  const aiDescription = 'Короткая юбка А-силуэта с высокой талией из хлопка. Подходит для лета и офиса.';
  const { lane, calls } = await runWithAi(caseOf('skirt', { extra: VISION_EXTRA }), skirtSkus(),
    { title: aiTitle, description: aiDescription }, VISION.cases.flat);
  assert.deepEqual([lane.title, lane.titleSource, lane.description, lane.descriptionSource], [aiTitle, 'ai', aiDescription, 'ai']);
  assert.equal(lane.rows.find((row) => row.attributeId === DESCRIPTION_ID).value, aiDescription);
  assert.deepEqual(lane.textNotes, ['标题是 AI（qwen3-max）写的，请核对它和属性有没有矛盾', '描述是 AI（qwen3-max）写的']);
  assert.deepEqual(calls.map((call) => call.kind), ['title', 'description']);
  for (const { payload } of calls) {
    assert.deepEqual([payload.baseUrl, payload.apiKey, payload.model], [MODEL_DEFAULTS.aliyunBaseUrl, ALIYUN.apiKey, MODEL_DEFAULTS.text]);
  }
  // 给标题的属性：视觉报告的属性对，规划出的属性盖掉同名的（视觉说 Мужской，规则填的 Женский 优先）
  const titlePrompt = userText(calls[0]);
  assert.match(titlePrompt, /Тип товара \(категория Ozon\): Юбка\nИсходное название \(китайский, 1688\): 半身裙女短款A字裙/u);
  for (const pair of ['性别=Женский', '材质=Хлопок', '季节=Лето', '类型=Юбка']) assert.ok(titlePrompt.includes(pair), pair);
  assert.doesNotMatch(titlePrompt, /Мужской/u);
  // 描述参考 AI 标题、视觉总结和核心卖点
  const descriptionPrompt = userText(calls[1]);
  assert.ok(descriptionPrompt.includes(`Название для Ozon: ${aiTitle}`));
  assert.ok(descriptionPrompt.includes('短款A字半身裙，高腰，纯色，适合夏季日常穿着'));
  assert.ok(descriptionPrompt.includes('Ключевые особенности: A字版型; 高腰显瘦; 百搭纯色; 透气面料'));
});

test('the rule title is used when the AI title has no category noun, has Chinese or fails; a failed description falls back too', async () => {
  const ruleTitle = ATTRIBUTE_CASES.skirt.recorded.title;
  const cases = [
    ['no noun', 'Женская мини с высокой талией', /^标题用规则生成：AI 标题里没有类目名词「юбка」/u],
    ['chinese', 'Юбка 半身裙 женская', /^标题用规则生成：AI 标题里有中文/u],
    ['failed', new Error('AI 返回 401：invalid api key'), /^标题用规则生成：AI 没写成（AI 返回 401：invalid api key）$/u],
  ];
  for (const [label, title, note] of cases) {
    const { lane, calls } = await runWithAi(caseOf('skirt'), skirtSkus(), { title, description: new Error('AI 请求超时（180000ms）') });
    assert.deepEqual([lane.title, lane.titleSource], [ruleTitle, 'rule'], label);
    assert.match(lane.textNotes[0], note, label);
    assert.deepEqual([lane.description, lane.descriptionSource], [`${ruleTitle}. Юбка`, 'rule'], label);
    assert.match(lane.textNotes[1], /^描述用规则生成：AI 没写成（AI 请求超时/u, label);
    const descCall = calls.find((c) => c.kind === 'description');
    assert.ok(descCall && userText(descCall).includes(`Название для Ozon: ${ruleTitle}`), `${label}：描述按规则标题写`);
  }
  assert.deepEqual(['Юбка', 'Брюки спортивные', 'Ёлка', '半身裙', ''].map(categoryNoun), ['юбка', 'брюки', 'елка', '', '']);
  assert.equal(titleProblem('Мини-юбка женская', 'Юбка'), '');
  assert.equal(titleProblem('Елка искусственная', 'Ёлка'), '');
  assert.match(titleProblem('Юбка женская', '半身裙'), /类目没有俄文名/u);
  assert.match(titleProblem('  ', 'Юбка'), /没有写出标题/u);
});

test('a product split by style keeps the rule title on every card and shares one AI description', async () => {
  const aiDescription = 'Хлопковые носки средней длины. Мягкая резинка не давит.';
  const { lane, calls } = await runWithAi(caseOf('socks'), socksSkus(), { title: 'Носки женские хлопковые', description: aiDescription });
  const plain = await runLane(caseOf('socks'), socksSkus());
  assert.equal(lane.split.enabled, true);
  assert.deepEqual(calls.map((call) => call.kind), ['description'], '拆卡时不让 AI 写标题，描述只写一段');
  assert.equal(lane.titleSource, 'rule');
  assert.deepEqual(lane.split.cards.map((card) => card.title), plain.split.cards.map((card) => card.title));
  assert.equal(lane.split.cards.length, ATTRIBUTE_CASES.socks.styles);
  for (const card of lane.split.cards) {
    assert.equal(card.description, aiDescription);
    assert.equal(card.rows.find((row) => row.attributeId === DESCRIPTION_ID).value, aiDescription);
  }
  assert.deepEqual(lane.textNotes, ['按款式拆卡：每张卡用规则标题', '描述是 AI（qwen3-max）写的，各张卡共用']);
});

test('without an Aliyun key nothing goes to the AI and the notes say the rules wrote the text', async () => {
  const item = caseOf('skirt');
  const ai = withAi(item, { title: 'не нужен', description: 'не нужен' });
  const lane = await createCopyStage({ send: ai.send, storage: memoryStorage() }).run(ctxOf(item, skirtSkus(), VISION.cases.flat));
  assert.equal(ai.calls.length, 0);
  assert.deepEqual([lane.titleSource, lane.descriptionSource, lane.textNotes], ['rule', 'rule', ['没填阿里云 Key：标题和描述用规则生成']]);
});

test('fallback colour/size/gender matching skips free-text attributes (such as 10097 颜色名称) that have no dictionary', async () => {
  const base = caseOf('skirt');
  const fields = schemaFields([
    { attributeId: 10097, name: '颜色名称', required: false, dictionary: false },
    ...ATTRIBUTE_CASES.skirt.fields,
  ]);
  const backend = fakeAttributeBackend({
    fields,
    dictionaries: ATTRIBUTE_CASES.skirt.dictionaries,
    fail: { 10097: 'Ozon 返回 404（/v1/description-category/attribute/values）：dictionary not found' },
  });
  const skus = [{ key: '5737671478629', colour: '杏色一字领长袖连衣裙', size: '均码', priceCny: 25.5, priceSource: 'source', stock: 1199, image: null }];
  const lane = await createCopyStage({ send: backend.send, storage: memoryStorage() }).run({
    productId: '830772411954',
    outputs: {
      collect: { product: { global_data: { product_name: '秋冬季新款针织连衣裙女' } } },
      sku: { skus },
      category: { categoryId: base.category.categoryId, typeId: base.category.typeId, ruName: 'Платье' },
    },
  });
  const queried = backend.calls.filter((call) => call.type === 'ss-erp:direct-ozon-attribute-values').map((call) => call.payload.attributeId);
  assert.ok(!queried.includes(10097), '没有字典的自由文本属性 10097 不应查字典');
  assert.ok(resolved(lane.rows, 10096).length > 0, '应落到有字典的商品颜色 10096');
});
