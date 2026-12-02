// 精铺上架第 6a～8 阶段测试共用的夹具与对照：
//   - outputsOf(name)：裙子（984846846501，4 色 × 4 码）、袜子（1087518215857，款式在颜色这一维）走真实的第 5 阶段实现
//     得到的各阶段产出；采集数据、SKU、类目属性和字典取自 1688-real-cases.json、ozon-attribute-cases.json。
//     SKU 图和商品主图是占位地址（夹具里没有真实图片地址），生成图由假生图服务给；
//   - fakeImageService：ss-erp:direct-image-generate 和 ss-erp:direct-image-host（转存到 ERP 图床）的假实现，
//     按调用顺序给生成图的 https 地址和转存后的地址；
//   - fakeOzon：ss-erp:direct-publish-step 和 direct-ozon-post（仓库、库存）的假后台，形状照 shared/ozon/publish-steps.js；
//   - 旧面板对照：从冻结的 pages/donor/direct-lane-panel.js 原样取出 buildSplitPlans、runPublish、runSplitPublish
//     和它们用到的函数，在 vm 里跑，面板的输入框、表格、生图结果换成桩。
import fs from 'node:fs';
import vm from 'node:vm';
import { setStocks } from '../extensions/ss-erp/shared/ozon/publish-flow.js';
import { createCopyStage } from '../extensions/ss-erp/lanes/jingpu/copy.js';
import { createImagesStage } from '../extensions/ss-erp/lanes/jingpu/images.js';
import { createReviewStage } from '../extensions/ss-erp/lanes/jingpu/review.js';
import { memoryStorage } from './jingpu-lane-fakes.mjs';
import { ATTRIBUTE_CASES, fakeAttributeBackend, panelFunction, schemaFields } from './jingpu-lane-ozon-fixtures.mjs';

const REAL = JSON.parse(fs.readFileSync('scripts/fixtures/jingpu/1688-real-cases.json', 'utf8')).cases;
export const WAREHOUSE_ID = 77;

const skuImage = (offerId, label) => `https://cbu01.alicdn.com/fixture/${offerId}/${encodeURIComponent(label)}.jpg`;
const sku = (offerId, key, colour, size, priceCny) => ({
  key, colour, size, priceCny, priceSource: 'source', stock: null, image: skuImage(offerId, colour),
});

/** 第 2 阶段确认的 SKU。袜子的款式数默认取类目夹具里的 3 个，styles 可改。 */
export function skusOf(name, { styles } = {}) {
  if (name === 'skirt') {
    const { offerId, colours, sizes, priceCny } = REAL.skirt;
    return colours.flatMap((colour) => sizes.map((size) => sku(offerId, `${offerId}-${colour}-${size}`, colour, size, Number(priceCny))));
  }
  const { offerId, styleName, size, priceGroups } = REAL.socks;
  const prices = priceGroups.flatMap((group) => Array(group.count).fill(Number(group.priceCny)));
  return Array.from({ length: styles ?? ATTRIBUTE_CASES.socks.styles }, (_, index) => {
    const style = styleName.replace('{n}', String(index + 1).padStart(2, '0'));
    return sku(offerId, `${offerId}-${index + 1}`, style, size, prices[index]);
  });
}

/** 第 1、2、3、5 阶段的产出（第 5 阶段用真实实现跑）。 */
export async function outputsOf(name, { styles, fields: pickFields = (list) => list } = {}) {
  const fixture = ATTRIBUTE_CASES[name];
  const { offerId, title } = { offerId: fixture.offerId, title: REAL[name].title };
  const backend = fakeAttributeBackend({ fields: schemaFields(pickFields(fixture.fields)), dictionaries: fixture.dictionaries });
  const category = { categoryId: fixture.categoryId, typeId: fixture.typeId, ruName: fixture.ruName, zhName: '', path: [], from: 'recommend' };
  const collect = { product: { global_data: { product_name: title, media_gallery: {
    main_images: [1, 2, 3, 4].map((n) => `https://cbu01.alicdn.com/fixture/${offerId}/main-${n}.jpg`),
  } } } };
  const skus = skusOf(name, { styles });
  const outputs = { collect, sku: { skus }, category, vision: null };
  outputs.copy = await createCopyStage({ send: backend.send, storage: memoryStorage() }).run({ productId: offerId, outputs });
  return { offerId, outputs };
}

/**
 * 走到审核：第 6a 阶段用假生图服务跑，再用假 Ozon 准备审核草稿。translate 是第 6b 阶段图片翻译的产出
 * （形状见 lanes/jingpu/translate.js），默认为空，等于没勾详情图。
 */
export async function reviewed(name, { ozon = fakeOzon(), storage = memoryStorage(), styles, translate = null } = {}) {
  const { offerId, outputs } = await outputsOf(name, { styles });
  outputs.images = await createImagesStage({ send: fakeImageService().send }).run({ outputs, progress: null, save: async () => {} });
  outputs.translate = translate;
  const prepared = await createReviewStage({ send: ozon.send, storage }).run({ platform: '1688', productId: offerId, outputs });
  return { offerId, outputs, prepared, ozon, storage };
}

/** 转存后的地址：第 n 次转存。 */
export const hostedUrl = (n) => `https://erp.example.test/hosted/${n}.png`;

/**
 * ss-erp:direct-image-generate 和 ss-erp:direct-image-host 的假实现。calls 是生图请求，hosts 是转存请求。
 * fail(payload, n) 返回生图要抛的错误（或 undefined）；generated(payload, n) 可以返回替代的生图回复；
 * host(payload, n) 可以返回替代的转存回复或抛错，默认转存成功、给 hostedUrl(n)。
 */
export function fakeImageService({ fail = () => undefined, generated = () => undefined, host = () => undefined } = {}) {
  const calls = [];
  const hosts = [];
  const send = async (type, payload) => {
    if (type === 'ss-erp:direct-image-host') {
      hosts.push(structuredClone(payload));
      const replaced = await host(payload, hosts.length);
      return replaced === undefined ? { url: hostedUrl(hosts.length), hosted: true } : replaced;
    }
    if (type !== 'ss-erp:direct-image-generate') throw new Error(`没想到的消息 ${type}`);
    calls.push(structuredClone(payload));
    const error = fail(payload, calls.length);
    if (error) throw error;
    const replaced = generated(payload, calls.length);
    return replaced === undefined ? { url: `https://img.example.test/generated/${calls.length}.png`, b64: '', model: 'gpt-image-2' } : replaced;
  };
  return { send, calls, hosts };
}

/**
 * 上传用的假 Ozon。hooks[action](payload, n) 可以返回替代的结果或抛错（n 是这个动作第几次被调用），返回 undefined 用默认行为：
 * 导入即成功、查结果即 imported、查商品即建出、价格和库存都设上。calls 记下每条消息。
 */
export function fakeOzon(hooks = {}) {
  const calls = [];
  const counts = new Map();
  const tasks = new Map();
  const created = new Set();
  let nextTask = 1000;
  const defaults = {
    pictures: (payload) => ({ action: 'pictures', taskId: 1, count: payload.entries.length }),
    import: (payload) => {
      const taskId = (nextTask += 1);
      tasks.set(taskId, payload.items.map((item) => item.offerId));
      return { action: 'import', taskId, count: payload.items.length };
    },
    poll: (payload) => {
      const offers = tasks.get(payload.taskId) || [];
      for (const offerId of offers) created.add(offerId);
      return { action: 'poll', taskId: payload.taskId, done: true, items: offers.map((offerId) => ({ offerId, status: 'imported', errors: [] })) };
    },
    products: (payload) => {
      const ready = payload.offers.filter((offerId) => created.has(offerId));
      return { action: 'products', ready, pending: payload.offers.filter((offerId) => !created.has(offerId)),
        rows: ready.map((offerId, index) => ({ offerId, productId: 900000 + index + 1, status: '', modelCount: 1, images: 9 })) };
    },
    price: (payload) => ({ action: 'price', ok: payload.prices.map((row) => row.offerId), failed: [], unknown: [] }),
    stock: (payload) => ({ action: 'stock', ok: payload.offers, failed: [] }),
  };
  const send = async (type, payload) => {
    calls.push({ type, payload: structuredClone(payload) });
    if (type === 'ss-erp:direct-ozon-post' && payload.path === '/v2/warehouse/list') {
      return { result: [{ warehouse_id: 5, name: 'rets 退货仓', status: 'created' }, { warehouse_id: WAREHOUSE_ID, name: 'Основной', status: 'created' }] };
    }
    if (type === 'ss-erp:direct-ozon-post' && payload.path === '/v2/products/stocks') {
      return { result: payload.body.stocks.map((row) => ({ offer_id: row.offer_id, updated: true, errors: [] })) };
    }
    if (type !== 'ss-erp:direct-publish-step' || !defaults[payload.action]) throw new Error(`没想到的消息 ${type} ${payload?.action || payload?.path}`);
    const n = (counts.get(payload.action) || 0) + 1;
    counts.set(payload.action, n);
    const replaced = await hooks[payload.action]?.(payload, n, { created, tasks });
    return replaced === undefined ? defaults[payload.action](payload) : replaced;
  };
  return { send, calls, created };
}

/** 上传相关的消息，统一成 { action, ... }：旧面板设库存走 direct-ozon-post /v2/products/stocks，通道走单步执行器的 stock。 */
export function publishSteps(calls) {
  return calls.flatMap(({ type, payload }) => {
    if (type === 'ss-erp:direct-publish-step') return [payload];
    if (type === 'ss-erp:direct-ozon-post' && payload.path === '/v2/products/stocks') {
      const rows = payload.body.stocks;
      return [{ action: 'stock', offers: rows.map((row) => row.offer_id), stock: rows[0].stock, warehouseId: rows[0].warehouse_id }];
    }
    return [];
  });
}

// ---- 旧面板对照 ----

const LEGACY_COMMON = `
  const styleOf = (sku) => String((sku && sku.label) || '').split('/')[0].trim();
  const sourceIdOf = (context) => String((context && (context.sourceProductId || context.offerBase)) || '');
  const getContext = () => host.context;
  const state = { textContent: '' }, output = { textContent: '' };
  ${panelFunction('styleSegments')}`;

/**
 * 旧面板 buildSplitPlans：货号前缀 base，skus = [{ key, label }]。buildPlan 换成桩（每个 SKU 一条，货号带 -序号 后缀），
 * 只看拆成几张卡、卡号、每张卡的 SKU 和单货号卡的货号。
 */
export async function legacySplitPlans({ base, sourceId, skus }) {
  const context = vm.createContext({ host: { context: { offerBase: sourceId, sourceProductId: sourceId, skus } } });
  vm.runInContext(`${LEGACY_COMMON}
    const offerBaseInput = { value: ${JSON.stringify(base)} }, skuLimitInput = { value: '0' }, stylePickInput = { value: '' };
    const updateExistingInput = { checked: false }, descInput = { value: 'описание' }, styleTitleMap = new Map();
    const refreshStyleCaches = async () => {};
    const applyPriceInputs = (plan) => plan;
    const buildPlan = async ({ skus, offerBase }) => ({ plan: { category: {}, blockers: [],
      items: skus.map((sku, index) => ({ offerId: offerBase + '-' + (index + 1), skuKey: sku.key, blockers: [] })) } });
    ${panelFunction('buildSplitPlans')}
    globalThis.run = async () => {
      const { cards } = await buildSplitPlans();
      return cards.map((card) => ({ segment: card.segment, cardBase: card.cardBase,
        skuKeys: card.items.map((item) => item.skuKey), offerIds: card.items.map((item) => item.offerId) }));
    };`, context);
  return structuredClone(await context.run());
}

/**
 * 旧面板「上架」：plan 是 runPublish 里 buildPlan 给出的计划（非拆卡）或 runSplitPublish 里 buildSplitPlans 给出的
 * { merged, cards }（拆卡），skus 决定走哪条路（款式数 > 1 且 split 为真时拆卡）。库存数 stock，仓库按旧面板读仓库列表后选第一个。
 * 返回 { errors, waits }：errors 是面板报出的错误，waits 是面板里固定时长等待的毫秒数。
 */
export async function legacyPublish({ send, sourceId, skus, split, plan, splitPlans, stock, workspace }) {
  const waits = [];
  const errors = [];
  const storage = new Map();
  const context = vm.createContext({
    send, setStocks, waits, errors, structuredClone,
    setTimeout: (resolve, ms) => { waits.push(ms); resolve(); },
    chrome: { storage: { local: {
      get: async (keys) => Object.fromEntries([].concat(keys).filter((key) => storage.has(key)).map((key) => [key, structuredClone(storage.get(key))])),
      set: async (values) => { for (const [key, value] of Object.entries(values)) storage.set(key, structuredClone(value)); },
    } } },
    host: { context: { offerBase: sourceId, sourceProductId: sourceId, skus }, plan, splitPlans, workspace },
  });
  vm.runInContext(`${LEGACY_COMMON}
    const PUBLISHED_KEY = 'ss-erp:published-sources:v1';
    let busy = false;
    const claimBusy = () => { if (busy) return false; busy = true; return true; };
    const precheck = { disabled: false }, publishBtn = { disabled: false }, splitByStyle = { checked: ${Boolean(split)} };
    const renderTable = () => {}, fillPricesManualGuard = () => {}, logLine = () => {}, onPublished = () => {};
    const report = (error) => { errors.push(String((error && error.message) || error)); };
    const priceInputs = new Map();
    let lastPlan = null;
    const lastImageResults = [{ goalType: 'sku_hero', url: 'https://img.example.test/generated/1.png' }];
    const lastWorkspaceForPlan = host.workspace;
    const stockInput = { input: { value: ${JSON.stringify(String(stock))} } };
    const warehouse = { value: '', options: [] };
    const loadWarehouses = async () => {
      const result = await send('ss-erp:direct-ozon-post', { path: '/v2/warehouse/list', body: {} });
      warehouse.options = (result.result || []).filter((one) => !/rets/.test(one.name)).map((one) => ({ value: String(one.warehouse_id) }));
      if (!Number(warehouse.value) && warehouse.options.length) warehouse.value = warehouse.options[0].value;
    };
    const buildPlan = async () => ({ plan: structuredClone(host.plan) });
    const buildSplitPlans = async () => structuredClone(host.splitPlans);
    ${['readPublishedSources', 'rememberPublished', 'applyPriceInputs', 'updateStock', 'confirmedOffers', 'assertSource',
    'runSplitPublish', 'runPublish'].map(panelFunction).join('\n')}
    globalThis.run = () => runPublish();`, context);
  await context.run();
  return { errors: [...errors], waits: [...waits] };
}
