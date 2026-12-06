// 精铺上架第 3 阶段和字典测试共用的夹具与对照：
//   - Ozon 类目树：中文树由仓库里的官方快照 pages/donor/ozon-categories-data.js 现拼；俄文树只有提交记录里写下的类型名
//     （scripts/fixtures/jingpu/ozon-recorded.json）；
//   - 旧面板对照：从冻结的 pages/donor/direct-lane-panel.js 原样取出函数源码，在 vm 里跑，和新模块逐项比结果。
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import vm from 'node:vm';
import { OZON_CATEGORIES } from '../extensions/ss-erp/pages/donor/ozon-categories-data.js';

const PANEL = 'extensions/ss-erp/pages/donor/direct-lane-panel.js';
const FROZEN_PANEL_COMMIT = 'b6e315762f71f7962c6a8f84c12561924e994e65';
export const RECORDED = JSON.parse(fs.readFileSync('scripts/fixtures/jingpu/ozon-recorded.json', 'utf8'));

// 快照的一行是 [categoryId, typeId, 中文类型名, 一级类目名, 二级类目名]；树是 一级 → 二级（带 description_category_id）→ 类型
function treeOf(rows) {
  const tops = new Map();
  for (const [categoryId, typeId, typeName, topName, midName] of rows) {
    if (!tops.has(topName)) tops.set(topName, { category_name: topName, children: new Map() });
    const mids = tops.get(topName).children;
    if (!mids.has(categoryId)) mids.set(categoryId, { description_category_id: categoryId, category_name: midName, children: [] });
    mids.get(categoryId).children.push({ type_id: typeId, type_name: typeName, children: [] });
  }
  return { result: [...tops.values()].map((top) => ({ ...top, children: [...top.children.values()] })) };
}

export const zhTree = () => treeOf(OZON_CATEGORIES);
export function ruTree() {
  const names = RECORDED.ruTypeNames;
  return treeOf(OZON_CATEGORIES.filter(([, typeId]) => names[typeId]).map((row) => [row[0], row[1], names[row[1]].name, row[3], row[4]]));
}

/** direct-ozon-post 读类目树的假后台；calls 记下每次读的语言。 */
export function fakeTreeBackend({ ru = ruTree(), zh = zhTree(), fail = {} } = {}) {
  const calls = [];
  const send = async (type, payload) => {
    if (type !== 'ss-erp:direct-ozon-post' || payload?.path !== '/v1/description-category/tree') throw new Error(`没想到的消息 ${type}`);
    const language = payload.body.language;
    calls.push(language);
    if (fail[language]) throw new Error(fail[language]);
    return language === 'ZH_HANS' ? zh : ru;
  };
  return { send, calls };
}

// ---- 旧面板对照（P6b 删掉旧面板源码后从冻结提交读历史基线，保持对照回归有效） ----

const panelSource = fs.existsSync(PANEL)
  ? fs.readFileSync(PANEL, 'utf8')
  : execFileSync('git', ['show', `${FROZEN_PANEL_COMMIT}:${PANEL}`], { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });

/** 冻结的旧面板里一个函数的源码（到函数体的右括号为止）。 */
export function panelFunction(name) {
  const start = panelSource.search(new RegExp(`(?:async )?function ${name}\\(`, 'u'));
  if (start < 0) throw new Error(`旧面板里找不到 ${name}`);
  let depth = 0;
  // 函数体从参数表后面的「) {」开始：参数默认值里也可能有花括号（buildPlan(opts = {})）
  const body = /\)\s*\{/u.exec(panelSource.slice(start));
  for (let index = start + body.index + body[0].length - 1; index < panelSource.length; index += 1) {
    if (panelSource[index] === '{') depth += 1;
    if (panelSource[index] === '}' && (depth -= 1) === 0) return panelSource.slice(start, index + 1);
  }
  throw new Error(`旧面板里 ${name} 的括号不配对`);
}

/**
 * 旧面板的 resolveCategoryFromText(text)。旧面板的类目树缓存第二次读取时丢掉中文树（之后中文标题都匹配不到），
 * 这里每次调用前清空缓存，比的是它第一次调用、规则完整生效时的结果。
 */
export function legacyResolveCategory({ ru = ruTree(), zh = zhTree() } = {}) {
  const context = vm.createContext({ send: async (_type, payload) => (payload.body.language === 'ZH_HANS' ? zh : ru) });
  vm.runInContext(`let russianTypeNameCache = null, ozonTypeListCache = null, ozonTypeZhCache = null;
    ${panelFunction('loadOzonTypes')}
    ${panelFunction('resolveCategoryFromText')}
    globalThis.resolve = (text) => { russianTypeNameCache = null; ozonTypeListCache = null; return resolveCategoryFromText(text); };`, context);
  return async (text) => structuredClone(await context.resolve(text));
}

/** 旧面板的 matchDictionaryValue(list, text)。 */
export function legacyMatchDictionaryValue() {
  const context = vm.createContext({});
  vm.runInContext(`${panelFunction('matchDictionaryValue')} globalThis.match = matchDictionaryValue;`, context);
  return (list, text) => structuredClone(context.match(list, text));
}

// ---- 第 5 阶段：类目属性和字典（scripts/fixtures/jingpu/ozon-attribute-cases.json） ----

export const ATTRIBUTE_CASES = JSON.parse(fs.readFileSync('scripts/fixtures/jingpu/ozon-attribute-cases.json', 'utf8')).cases;

/** 夹具里的属性 → direct-ozon-attributes 读回的形状（shared/ozon/direct-ozon-client.js 的 readCategoryAttributes）。 */
export function schemaFields(list) {
  return list.map(({ attributeId, name, required, dictionary }) => ({
    attributeId, name, required, dictionaryId: dictionary ? attributeId : 0,
    valuePolicy: dictionary ? 'STRICT_DICTIONARY' : 'FREE_TEXT', editorMode: dictionary ? 'DROPDOWN' : 'TEXT',
    valueType: 'String', cardinality: 'SINGLE', maxValues: 1, ownership: 'SKU', description: '',
  }));
}

/**
 * 类目属性和字典的假后台，形状照直连客户端：单个属性按 limit、lastValueId 翻页，回 { values, hasNext }；
 * attributeIds 批量时回 { values: { 属性: 第一页 } }。字典只有俄文（DEFAULT），别的语言回空。
 * fail[属性] 为真时读这个属性的字典报错。calls 记下每条消息。
 */
export function fakeAttributeBackend({ fields, dictionaries, fail = {} }) {
  const calls = [];
  const page = (attributeId, { language = 'ZH_HANS', limit, lastValueId }) => {
    if (fail[attributeId]) throw new Error(fail[attributeId]);
    const list = language === 'DEFAULT' ? dictionaries[attributeId] || [] : [];
    const start = lastValueId ? list.findIndex((one) => one.id === lastValueId) + 1 : 0;
    const rows = list.slice(start, start + Math.min(Math.max(Number(limit) || 50, 1), 1000));
    return { values: structuredClone(rows), hasNext: start + rows.length < list.length };
  };
  const send = async (type, payload) => {
    calls.push({ type, payload });
    if (type === 'ss-erp:direct-ozon-attributes') return { fields: structuredClone(fields) };
    if (type === 'ss-erp:direct-ozon-attribute-values') {
      if (!Array.isArray(payload.attributeIds)) return page(payload.attributeId, payload);
      return { values: Object.fromEntries(payload.attributeIds.map((id) => [id, page(id, payload).values])) };
    }
    if (type === 'ss-erp:direct-ozon-post' && payload?.path === '/v3/product/info/list') return { items: [] };
    throw new Error(`没想到的消息 ${type}`);
  };
  return { send, calls };
}

/**
 * 旧面板 buildPlan 对一个新商品（Ozon 上还没有这些货号）算出的属性、标题和描述。从冻结的旧面板原样取出 buildPlan、
 * attributesFromRules 和它们用到的函数，在 vm 里跑；面板的输入框、AI 配置、生图结果都是空的，
 * 类目由输入框给定，类目俄文名由 russianTypeName 给（旧面板从俄文类目树取）。
 * vision = { report, summary } 是旧面板「视觉描述」留下的 lastVisionReport、lastVisionText，不给时为空。
 * skus 是旧工作台交给旧面板的形状 [{ key, label }]。modules 是旧面板 import 的 shared/ozon 函数。
 */
export async function legacyBuildPlan({ send, modules, category, ruName, sourceTitle, offerId, skus, vision = null }) {
  const waits = [];
  const context = vm.createContext({
    ...modules, send, console, waits,
    setTimeout: (resolve, ms) => { waits.push(ms); resolve(); },
    chrome: { storage: { local: { get: async () => ({}), set: async () => {} } } },
    host: {
      category, ruName, visionReport: structuredClone(vision?.report ?? null), visionText: String(vision?.summary ?? ''),
      context: { binding: null, category: null, offerBase: offerId, sourceProductId: offerId, sourceTitle, skus, images: [] },
    },
  });
  vm.runInContext(`
    let sourceOfferBase = '', titleTouched = false, lastVisionReport = host.visionReport, lastVisionText = host.visionText;
    let lastWorkspaceForPlan = null, workspaceCache = null;
    const field = (value = '') => ({ value }), boxed = (value) => ({ input: field(value) });
    const offerBaseInput = field(), skuLimitInput = field('0'), variantGroupInput = field('0'), titleInput = field(), descInput = field();
    const catIdInput = field(String(host.category.categoryId)), typeIdInput = field(String(host.category.typeId));
    const costInput = boxed('0'), weightInput = boxed('300'), widthInput = boxed('200'), heightInput = boxed('50'), depthInput = boxed('300');
    const state = { textContent: '' };
    const colourHeroMap = new Map(), styleHeroMap = new Map(), colourValueCache = new Map(), dictMemo = new Map();
    const sourceIdOf = (context) => String((context && (context.sourceProductId || sourceOfferBase || context.offerBase)) || '');
    const styleOf = (sku) => String((sku && sku.label) || '').split('/')[0].trim();
    const getContext = () => host.context;
    const fetchOzonProducts = async () => null;
    const readCachedCategory = async () => null;
    const resolveCategoryFromText = async () => null;
    const russianTypeName = async () => host.ruName;
    const readTitleAiConfig = async () => null;
    const priceFor = () => null;
    const imagesForPlan = () => [];
    const planDirectItems = () => ({ items: [], category: {} });
    ${['attributesFromRules', 'mergeWorkspaceValues', 'matchDictionaryValue', 'dictionaryFor', 'lookupColourValue',
    'replaceUnresolved', 'hasColorResolved', 'trimToSentence', 'stripLinks', 'buildPlan'].map(panelFunction).join('\n')}
    globalThis.run = async () => {
      const { workspace } = await buildPlan();
      return { values: workspace.values, title: titleInput.value };
    };`, context);
  const { values, title } = await context.run();
  return { values: structuredClone(values), title, waits: [...context.waits] };
}

/** 旧面板 loadOzonTypes 第二次调用的返回值里没有中文树（对照里绕开的那个缺陷）。 */
export async function legacySecondTypeLoadHasNoChineseTree() {
  const context = vm.createContext({ send: async (_type, payload) => (payload.body.language === 'ZH_HANS' ? zhTree() : ruTree()) });
  vm.runInContext(`let russianTypeNameCache = null, ozonTypeListCache = null, ozonTypeZhCache = null;
    ${panelFunction('loadOzonTypes')} globalThis.load = loadOzonTypes;`, context);
  const first = await context.load();
  const second = await context.load();
  return first.zhList.length > 0 && second.zhList === undefined;
}
