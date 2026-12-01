// 精铺上架第 3 阶段和字典测试共用的夹具与对照：
//   - Ozon 类目树：中文树由仓库里的官方快照 pages/donor/ozon-categories-data.js 现拼；俄文树只有提交记录里写下的类型名
//     （scripts/fixtures/jingpu/ozon-recorded.json）；
//   - 旧面板对照：从冻结的 pages/donor/direct-lane-panel.js 原样取出函数源码，在 vm 里跑，和新模块逐项比结果。
import fs from 'node:fs';
import vm from 'node:vm';
import { OZON_CATEGORIES } from '../extensions/ss-erp/pages/donor/ozon-categories-data.js';

const PANEL = 'extensions/ss-erp/pages/donor/direct-lane-panel.js';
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

// ---- 旧面板对照 ----

const panelSource = fs.readFileSync(PANEL, 'utf8');

function panelFunction(name) {
  const start = panelSource.search(new RegExp(`(?:async )?function ${name}\\(`, 'u'));
  if (start < 0) throw new Error(`旧面板里找不到 ${name}`);
  let depth = 0;
  for (let index = panelSource.indexOf('{', start); index < panelSource.length; index += 1) {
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

/** 旧面板 loadOzonTypes 第二次调用的返回值里没有中文树（对照里绕开的那个缺陷）。 */
export async function legacySecondTypeLoadHasNoChineseTree() {
  const context = vm.createContext({ send: async (_type, payload) => (payload.body.language === 'ZH_HANS' ? zhTree() : ruTree()) });
  vm.runInContext(`let russianTypeNameCache = null, ozonTypeListCache = null, ozonTypeZhCache = null;
    ${panelFunction('loadOzonTypes')} globalThis.load = loadOzonTypes;`, context);
  const first = await context.load();
  const second = await context.load();
  return first.zhList.length > 0 && second.zhList === undefined;
}
