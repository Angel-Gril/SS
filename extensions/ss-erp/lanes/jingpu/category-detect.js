// 第 3 阶段「类目」（方案第 2、3 节）：推荐最多 3 个 Ozon 类目，由人选定；推荐失败时人可以按名称搜索后手动选。
// 规则从旧面板 pages/donor/direct-lane-panel.js 的 loadOzonTypes、resolveCategoryFromText、readCachedCategory 搬来：
//   - 类目树向 Ozon 要两份：俄文（DEFAULT，必须有）和中文（ZH_HANS，拿不到就只用俄文）；
//   - 排序：俄文类型名和文本全等 → 文本里含俄文类型名（至少 3 个字）→ 文本里含中文类型名（至少 2 个字），
//     中文命中时「服装」类大类优先，名字长的、在文本里出现得靠后的优先，「蝴蝶 / 蕾丝 / 花边 / 绣花」这类修饰词垫底。
//     排第一的就是旧面板给的那一个，后面的按同一规则往下排；
//   - 旧工作台确认过的类目（ss-erp:direct-lane:category:<商品号>）排在最前，但必须还在类目树里。
// 旧面板的类目树缓存第二次读取时丢掉中文树，之后中文标题一律匹配不到；这里每页只读一次树，结果整份留在内存里。
export const LEGACY_CATEGORY_KEY_PREFIX = 'ss-erp:direct-lane:category:';
export const CANDIDATE_LIMIT = 3;
const SEARCH_LIMIT = 10;
const TREE_PATH = '/v1/description-category/tree';
const APPAREL = /服饰|服装|女装|男装|衣着|内衣/u;
const MODIFIER = /蝴蝶|蕾丝|花边|绣花/u;

const text = (value) => String(value ?? '').trim();
const positiveId = (value) => (Number.isSafeInteger(Number(value)) && Number(value) > 0 ? Number(value) : 0);
const sameType = (a, b) => a.categoryId === b.categoryId && a.typeId === b.typeId;

// 类目树的叶子（有 type_id 的节点）：categoryId 取最近一层带 description_category_id 的祖先，path 是各层祖先的名字
function leavesOf(tree) {
  const leaves = [];
  const walk = (node, categoryId, path) => {
    const typeId = positiveId(node?.type_id);
    const name = text(node?.type_name);
    if (typeId) {
      if (name && categoryId) leaves.push({ categoryId, typeId, name, path });
      return;
    }
    const own = positiveId(node?.description_category_id || node?.category_id) || categoryId;
    const label = text(node?.category_name);
    for (const child of Array.isArray(node?.children) ? node.children : []) walk(child, own, label ? [...path, label] : path);
  };
  for (const top of Array.isArray(tree?.result) ? tree.result : []) walk(top, 0, []);
  return leaves;
}

/** 两份类目树 → { ru: [{ categoryId, typeId, name, path }], zh: [同形状] }。 */
export function typesFromTrees(ruTree, zhTree) {
  return { ru: leavesOf(ruTree), zh: leavesOf(zhTree) };
}

/** send(type, payload) 见 messages.js。俄文树读不到或是空的就报错；中文树读不到只用俄文。 */
export async function loadOzonTypes(send) {
  const ruTree = await send('ss-erp:direct-ozon-post', { path: TREE_PATH, body: { language: 'DEFAULT' } });
  const zhTree = await send('ss-erp:direct-ozon-post', { path: TREE_PATH, body: { language: 'ZH_HANS' } }).catch(() => null);
  const types = typesFromTrees(ruTree, zhTree);
  if (!types.ru.length) throw new Error('Ozon 类目树是空的，稍后再试');
  return types;
}

// 候选的统一形状：俄文名给标题用，中文名和路径给人看
function candidateOf(types, { categoryId, typeId }, from) {
  const ru = types.ru.find((one) => one.categoryId === categoryId && one.typeId === typeId)
    || types.ru.find((one) => one.typeId === typeId);
  const zh = types.zh.find((one) => one.categoryId === categoryId && one.typeId === typeId);
  return { categoryId, typeId, ruName: ru?.name || '', zhName: zh?.name || '', path: zh?.path || ru?.path || [], from };
}

/** 文本 → 按旧面板规则排好序的 [{ categoryId, typeId }]（不截断）。 */
export function rankCategories(value, types) {
  const raw = text(value);
  if (!raw) return [];
  const needle = raw.toLowerCase();
  const exact = types.ru.filter((one) => one.name.toLowerCase() === needle);
  const contains = types.ru.filter((one) => one.name.length >= 3 && needle.includes(one.name.toLowerCase()));
  const matches = types.zh.filter((one) => one.name.length >= 2 && raw.includes(one.name));
  const apparel = (one) => APPAREL.test(one.path[0] || '');
  const score = (one) => one.name.length * 100 + raw.lastIndexOf(one.name) + (MODIFIER.test(one.name) ? -1000 : 0);
  const byScore = (a, b) => score(b) - score(a);
  const zh = [...matches.filter(apparel).sort(byScore), ...matches.filter((one) => !apparel(one)).sort(byScore)];
  const ranked = [];
  for (const one of [...exact, ...contains, ...zh]) {
    if (!ranked.some((seen) => sameType(seen, one))) ranked.push({ categoryId: one.categoryId, typeId: one.typeId });
  }
  return ranked;
}

/** 人输入的名称 → 中文或俄文类型名里含这个词的类目，名字短的在前。 */
export function searchCategories(query, types, limit = SEARCH_LIMIT) {
  const needle = text(query).toLowerCase();
  if (!needle) return [];
  const hits = [...types.zh, ...types.ru].filter((one) => one.name.toLowerCase().includes(needle))
    .sort((a, b) => a.name.length - b.name.length);
  const found = [];
  for (const one of hits) {
    if (found.length >= limit) break;
    if (!found.some((seen) => sameType(seen, one))) found.push(candidateOf(types, one, 'search'));
  }
  return found;
}

/** 旧工作台确认过的类目；没有或形状不对返回 null。storage.get(key) 见 run-store.js。 */
export async function readCachedCategory(storage, productId) {
  if (!productId) return null;
  let hit = null;
  try {
    hit = await storage.get(LEGACY_CATEGORY_KEY_PREFIX + productId);
  } catch {
    return null; // 读不到旧缓存就不推荐它，照常按文本推荐
  }
  const categoryId = positiveId(hit?.categoryId);
  const typeId = positiveId(hit?.typeId);
  return categoryId && typeId ? { categoryId, typeId } : null;
}

const exists = (types, pick) => types.ru.some((one) => sameType(one, pick)) || types.zh.some((one) => sameType(one, pick));

/**
 * 第 1 阶段的产出 → 最多 3 个候选：旧工作台确认过的、按商品标题排的、按 1688 类目排的，依次去重。
 * 返回 { title, sourceCategory, candidates }；一个都没有时 candidates 是空数组，由人搜索。
 */
export async function recommendCategories({ collected, types, storage, productId }) {
  const title = text(collected?.product?.global_data?.product_name);
  const sourceCategory = text(collected?.product?.meta_info?.source_category);
  const cached = await readCachedCategory(storage, productId);
  const picks = [
    ...(cached && exists(types, cached) ? [{ ...cached, from: 'legacy' }] : []),
    ...rankCategories(title, types).map((pick) => ({ ...pick, from: 'title' })),
    ...rankCategories(sourceCategory, types).map((pick) => ({ ...pick, from: 'source' })),
  ];
  const candidates = [];
  for (const pick of picks) {
    if (candidates.length >= CANDIDATE_LIMIT) break;
    if (!candidates.some((seen) => sameType(seen, pick))) candidates.push(candidateOf(types, pick, pick.from));
  }
  return { title, sourceCategory, candidates };
}

/**
 * send 见 messages.js，storage 见 run-store.js。类目树每页只读一次，读失败下次再读。
 * accept 收 { categoryId, typeId }：是推荐的候选之一，或者在类目树里；产出 { categoryId, typeId, ruName, zhName, path, from }。
 * search(query) 给界面的手动搜索用。
 */
export function createCategoryStage({ send, storage }) {
  if (typeof send !== 'function' || !storage) throw new TypeError('createCategoryStage 需要 send 和 storage');
  let loading = null;
  const types = () => {
    loading ||= loadOzonTypes(send).catch((error) => { loading = null; throw error; });
    return loading;
  };
  return Object.freeze({
    run: async (ctx) => recommendCategories({
      collected: ctx.outputs.collect, types: await types(), storage, productId: ctx.productId,
    }),
    accept: async (value, ctx) => {
      const pick = { categoryId: positiveId(value?.categoryId), typeId: positiveId(value?.typeId) };
      if (!pick.categoryId || !pick.typeId) throw new Error('请选一个类目');
      const offered = (ctx.prepared?.candidates || []).find((one) => sameType(one, pick));
      if (offered) return offered;
      const loaded = await types();
      if (!exists(loaded, pick)) throw new Error(`类目 ${pick.categoryId}/${pick.typeId} 不在 Ozon 类目树里`);
      return candidateOf(loaded, pick, 'search');
    },
    search: async (query) => searchCategories(query, await types()),
  });
}
