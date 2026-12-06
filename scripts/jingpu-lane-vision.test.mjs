// 精铺上架第 4 阶段「视觉分析」（extensions/ss-erp/lanes/jingpu/vision.js）和「设置 → 直连密钥」里阿里云这一处（models.js）。
// 夹具：scripts/fixtures/jingpu/ozon-attribute-cases.json（裙子类目的属性）、vision-report-cases.json（视觉报告，合成数据）。
// 后台 ss-erp:direct-ai-text 的回复、Ozon 属性和存储都是假实现，不调用真实服务。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { createHandlers } from '../extensions/ss-erp/lanes/jingpu/handlers.js';
import { ALIYUN_KEY, MODEL_DEFAULTS, aliyunConfig, aliyunSettings, isPlanKey } from '../extensions/ss-erp/lanes/jingpu/models.js';
import { createRunStore } from '../extensions/ss-erp/lanes/jingpu/run-store.js';
import { createSettingsView } from '../extensions/ss-erp/lanes/jingpu/settings-view.js';
import { createVisionStage, visionFields, visionSkus } from '../extensions/ss-erp/lanes/jingpu/vision.js';
import { createWorkflow } from '../extensions/ss-erp/lanes/jingpu/workflow.js';
import { memoryLocks, memoryStorage } from './jingpu-lane-fakes.mjs';
import { ATTRIBUTE_CASES, fakeAttributeBackend, schemaFields } from './jingpu-lane-ozon-fixtures.mjs';

const VISION = JSON.parse(fs.readFileSync('scripts/fixtures/jingpu/vision-report-cases.json', 'utf8'));
const SKIRT = ATTRIBUTE_CASES.skirt;
const KEY = 'sk-test-0123456789abcdef';
const FIELDS = schemaFields([...SKIRT.fields, ...VISION.skirtExtraFields]);
const IMAGES = ['https://cbu01.alicdn.com/img/a.jpg', 'http://cbu01.alicdn.com/img/b.jpg', 'https://cbu01.alicdn.com/img/c.jpg',
  'https://cbu01.alicdn.com/img/d.jpg', 'https://cbu01.alicdn.com/img/e.jpg'];

const sku = (key, colour, size) => ({ key, colour, size, priceCny: 10, priceSource: 'source', stock: null, image: null });
const outputsOf = (overrides = {}) => ({
  collect: { product: { global_data: { product_name: '半身裙女短款A字裙', media_gallery: { main_images: IMAGES } } } },
  sku: { skus: [sku('a', '黑色', 'S'), sku('b', '米色', 'M')] },
  category: { categoryId: SKIRT.categoryId, typeId: SKIRT.typeId, ruName: SKIRT.ruName, zhName: '半身裙', path: [], from: 'recommend' },
  ...overrides,
});

/** 裙子类目属性的假后台加上 AI 文本的假回复：reply 是回复的文本或一个 Error；calls 记下每次 AI 请求的载荷。 */
function backendWith(reply, { attributesFail = false } = {}) {
  const ozon = fakeAttributeBackend({ fields: FIELDS, dictionaries: { ...SKIRT.dictionaries, ...VISION.skirtExtraDictionaries } });
  const calls = [];
  const send = async (type, payload) => {
    if (type === 'ss-erp:direct-ozon-attributes' && attributesFail) throw new Error('429 Too Many Requests');
    if (type !== 'ss-erp:direct-ai-text') return ozon.send(type, payload);
    calls.push(payload);
    if (reply instanceof Error) throw reply;
    return { content: reply, model: payload.model };
  };
  return { send, calls };
}
async function keyed(settings = {}) {
  const storage = memoryStorage();
  await storage.set(ALIYUN_KEY, { apiKey: KEY, baseUrl: '', visionModel: '', textModel: '', visionEnabled: true, ...settings });
  return storage;
}
// 模型常把 JSON 包在说明文字和 ```json 围栏里
const replyOf = (report) => `好的，分析如下：\n\`\`\`json\n${JSON.stringify(report, null, 2)}\n\`\`\``;
const runVision = async (backend, storage, overrides) => createVisionStage({ send: backend.send, storage }).run({ outputs: outputsOf(overrides) });

test('the Aliyun settings need a key, keep the saved key when left blank and use the defaults for blank fields', () => {
  assert.throws(() => aliyunSettings({}), /先填阿里云 API Key/u);
  assert.throws(() => aliyunSettings({ apiKey: 'sk-has space-0123' }), /格式不对/u);
  assert.deepEqual(aliyunSettings({ apiKey: ` ${KEY} ` }), { apiKey: KEY, baseUrl: '', visionModel: '', textModel: '', visionEnabled: false });
  assert.equal(aliyunSettings({ apiKey: '' }, { apiKey: KEY }).apiKey, KEY, 'Key 留空时沿用已存的');
  assert.equal(aliyunSettings({ apiKey: 'sk-new-0123456789' }, { apiKey: KEY }).apiKey, 'sk-new-0123456789');
  // 地址只收 https，不带账号、查询串和锚点；末尾的斜杠去掉
  assert.equal(aliyunSettings({ apiKey: KEY, baseUrl: 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1/' }).baseUrl,
    'https://dashscope-intl.aliyuncs.com/compatible-mode/v1');
  for (const baseUrl of ['http://dashscope.aliyuncs.com/compatible-mode/v1', 'https://user:pass@example.com/v1',
    'https://example.com/v1?key=1', 'https://example.com/v1#top']) {
    assert.throws(() => aliyunSettings({ apiKey: KEY, baseUrl }), /要以 https:\/\/ 开头/u, baseUrl);
  }
  assert.throws(() => aliyunSettings({ apiKey: KEY, baseUrl: 'dashscope' }), /不是有效的网址/u);
  assert.throws(() => aliyunSettings({ apiKey: KEY, visionModel: 'qwen 3' }), /视觉模型只能有/u);
  assert.throws(() => aliyunSettings({ apiKey: KEY, textModel: '千问' }), /文案模型只能有/u);
  // 各阶段实际用的值：没有 Key 是 null，留空的用默认值
  assert.equal(aliyunConfig(undefined), null);
  assert.equal(aliyunConfig({ apiKey: ' ' }), null);
  assert.deepEqual(aliyunConfig({ apiKey: KEY, baseUrl: '', visionModel: '', textModel: '' }), {
    apiKey: KEY, baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1', visionModel: 'qwen3.6-flash', textModel: 'qwen3-max', visionEnabled: false,
  });
  assert.deepEqual(aliyunConfig({ apiKey: KEY, baseUrl: 'https://example.com/v1', visionModel: 'qwen-vl-max', textModel: 'qwen-plus', visionEnabled: true }), {
    apiKey: KEY, baseUrl: 'https://example.com/v1', visionModel: 'qwen-vl-max', textModel: 'qwen-plus', visionEnabled: true,
  });
  assert.deepEqual([isPlanKey('sk-sp-abc.def'), isPlanKey(KEY)], [true, false]);
  assert.deepEqual([MODEL_DEFAULTS.translate, MODEL_DEFAULTS.image], ['qwen-mt-image', 'gpt-image-2']);
});

test('the attributes for the vision prompt put the required ones first and stop at 12; the SKU table carries parsed colours and sizes', () => {
  assert.deepEqual(visionFields(FIELDS).map((field) => field.name),
    ['品牌', '俄罗斯尺码', '类型', '合并至一张卡片', '性别', '商品颜色', '材质', '简介', '季节']);
  const many = Array.from({ length: 15 }, (_, index) => ({ name: `属性${index}`, required: index >= 10 }));
  assert.deepEqual(visionFields(many).map((field) => field.name),
    ['属性10', '属性11', '属性12', '属性13', '属性14', '属性0', '属性1', '属性2', '属性3', '属性4', '属性5', '属性6']);
  // 款式名不是颜色词时没有颜色；「款式01」里的 01 被规格规则当成尺码（旧面板一样）
  assert.deepEqual(visionSkus([sku('a', '黑色', 'XL'), sku('b', '款式01', '均码')]), [
    { label: '黑色 / XL', color: '黑色', size: 'XL' }, { label: '款式01 / 均码', color: '', size: '01' },
  ]);
});

test('without an Aliyun key the vision stage is skipped with the reason and the run goes on to the copy stage', async () => {
  const backend = backendWith('不应调用');
  await assert.rejects(runVision(backend, memoryStorage()), /没填阿里云 Key，跳过视觉分析/u);
  assert.equal(backend.calls.length, 0);
  const store = createRunStore({ storage: memoryStorage(), exclusive: memoryLocks() });
  const product = { platform: '1688', productId: SKIRT.offerId };
  const done = outputsOf();
  await store.update(product.platform, product.productId, (record) => {
    Object.assign(record.stages.collect, { status: 'done', output: done.collect });
    Object.assign(record.stages.sku, { status: 'done', output: done.sku });
    Object.assign(record.stages.category, { status: 'done', output: done.category });
  });
  const handlers = createHandlers({ requestCapture: async () => { throw new Error('不应重新采集'); }, send: backend.send, storage: memoryStorage() });
  await createWorkflow({ store, handlers }).start(product);
  const record = await store.read(product.platform, product.productId);
  assert.equal(record.stages.vision.status, 'skipped');
  assert.match(record.stages.vision.error.message, /没填阿里云 Key/u);
  assert.equal(record.stages.copy.status, 'done');
  assert.equal(backend.calls.length, 0, '没有 Key 时文案也不调 AI');
});

test('with a key the vision model gets up to 3 https main images, the SKU table and the category attributes', async () => {
  const backend = backendWith(replyOf(VISION.cases.flat.report));
  const output = await runVision(backend, await keyed());
  assert.equal(backend.calls.length, 1);
  const [payload] = backend.calls;
  assert.deepEqual([payload.baseUrl, payload.apiKey, payload.model], [MODEL_DEFAULTS.aliyunBaseUrl, KEY, 'qwen3.6-flash']);
  const [prompt, ...images] = payload.messages[0].content;
  assert.deepEqual(images.map((part) => part.image_url.url), [IMAGES[0], IMAGES[2], IMAGES[3]], 'http 的图不发，最多 3 张');
  assert.match(prompt.text, /^【商品标题】半身裙女短款A字裙/u);
  assert.match(prompt.text, /\[SKU Row 1\] 黑色 \/ S \| color=黑色 \| size=S\n\[SKU Row 2\] 米色 \/ M \| color=米色 \| size=M/u);
  assert.match(prompt.text, /【需观察属性】\n类目：半身裙/u);
  assert.ok(prompt.text.indexOf('"label": "材质"') < prompt.text.indexOf('"label": "简介"'), '必填的属性排在前面');
  // 产出：解析出的报告和摘要（视觉总结 ｜ 前 3 条核心卖点）
  assert.deepEqual(output, { model: 'qwen3.6-flash', images: 3, report: VISION.cases.flat.report, summary: VISION.cases.flat.summary });
});

test('the saved address and vision model are used; an answer that is not JSON keeps its first line as the summary', async () => {
  const backend = backendWith('图片里是一条黑色短裙。\n第二行');
  const storage = await keyed({ baseUrl: 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1', visionModel: 'qwen-vl-max' });
  const output = await runVision(backend, storage);
  assert.deepEqual([backend.calls[0].baseUrl, backend.calls[0].model], ['https://dashscope-intl.aliyuncs.com/compatible-mode/v1', 'qwen-vl-max']);
  assert.deepEqual(output, { model: 'qwen-vl-max', images: 3, report: null, summary: '图片里是一条黑色短裙。' });
});

test('unreadable attributes still let the model look; no https image, a failed call or two timeouts fail the stage', async () => {
  const noFields = backendWith(replyOf(VISION.cases.flat.report), { attributesFail: true });
  await runVision(noFields, await keyed());
  assert.doesNotMatch(noFields.calls[0].messages[0].content[0].text, /【需观察属性】/u);
  const noImages = backendWith('不应调用');
  const httpOnly = { collect: { product: { global_data: { product_name: 'x', media_gallery: { main_images: ['http://a.example/1.jpg'] } } } } };
  await assert.rejects(runVision(noImages, await keyed(), httpOnly), /没有 https 主图/u);
  assert.equal(noImages.calls.length, 0);
  const refused = backendWith(new Error('AI 返回 401：invalid api key'));
  await assert.rejects(runVision(refused, await keyed()), /AI 返回 401/u);
  assert.equal(refused.calls.length, 1);
  // 超时照 vision-ai.js 再试一次（多一次费用），两次都超时才失败
  const slow = backendWith(new Error('AI 请求超时（240000ms）'));
  await assert.rejects(runVision(slow, await keyed()), /超时/u);
  assert.equal(slow.calls.length, 2);
});

test('settings-view requests optional host permissions synchronously in submit for Aliyun and image providers, and warns if denied', async () => {
  const makeForm = (fields) => {
    const status = { textContent: '', warned: false, classList: { toggle(_cls, flag) { status.warned = Boolean(flag); } } };
    const button = { disabled: false };
    const elements = Object.fromEntries(fields.map((name) => [name, { value: '', placeholder: '' }]));
    const listeners = {};
    return {
      elements,
      status,
      querySelector: (sel) => (sel === '[data-status]' ? status : button),
      addEventListener: (name, fn) => { listeners[name] = fn; },
      submit: () => listeners.submit({ preventDefault() {} }),
    };
  };
  const summary = { textContent: '' };
  const ui = {
    section: { querySelector: () => summary },
    ozon: makeForm(['clientId', 'apiKey']),
    aliyun: makeForm(['apiKey', 'baseUrl', 'visionModel', 'textModel']),
    image: makeForm(['baseUrl', 'apiKey', 'model']),
  };
  const events = [];
  const storage = {
    inner: memoryStorage(),
    async get(key) { events.push(`storage.get:${key}`); return this.inner.get(key); },
    async set(key, val) { events.push(`storage.set:${key}`); return this.inner.set(key, val); },
  };
  const send = async (type, payload) => {
    events.push(`send:${type}`);
    if (type === 'ss-erp:direct-image-provider-write') return { baseUrl: payload.baseUrl, model: payload.model };
    return {};
  };
  let grantNext = true;
  const permissions = {
    request(spec) {
      events.push(`perm:${spec.origins.join(',')}`);
      return Promise.resolve(grantNext);
    },
  };
  createSettingsView({ ui, send, storage, permissions });

  ui.aliyun.elements.apiKey.value = KEY;
  ui.aliyun.elements.baseUrl.value = 'https://token-plan.cn-beijing.maas.aliyuncs.com/compatible-mode/v1';
  await ui.aliyun.submit();
  assert.equal(events[0], 'perm:https://token-plan.cn-beijing.maas.aliyuncs.com/*,https://*.aliyuncs.com/*',
    '必须在首个 await 之前同步申请阿里云站点权限');

  events.length = 0;
  grantNext = false;
  ui.image.elements.baseUrl.value = 'https://shinyapi.com/v1';
  ui.image.elements.apiKey.value = KEY;
  await ui.image.submit();
  assert.equal(events[0], 'perm:https://shinyapi.com/*,https://*.alicdn.com/*,https://*/*',
    '必须在首个 await 之前同步申请生图与参考图站点权限');
  assert.equal(ui.image.status.warned, true);
  assert.match(ui.image.status.textContent, /未授予.*权限/u);
});
