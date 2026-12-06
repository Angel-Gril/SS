// 第 3 阶段「类目」（方案第 2、3 节）：推荐最多 3 个 Ozon 类目，由人选定；推荐失败时人可以按名称搜索后手动选。
//   - 类目树向 Ozon 要两份：俄文（DEFAULT，必须有）和中文（ZH_HANS，拿不到就只用俄文），规则从旧面板
//     pages/donor/direct-lane-panel.js 的 loadOzonTypes、readCachedCategory 搬来；
//   - 推荐用旧工作台的同义词打分 pages/donor/ozon-category-search.js（在内置的官方快照上，标题和 1688 类目一起算），
//     只留读回的类目树里有的；旧面板的规则里只保留一条：类型名含「蝴蝶 / 蕾丝 / 花边 / 绣花」这类修饰词的垫底；
//   - 旧工作台确认过的类目（ss-erp:direct-lane:category:<商品号>）排在最前，但必须还在类目树里。
// 旧面板的类目树缓存第二次读取时丢掉中文树，之后中文标题一律匹配不到；这里每页只读一次树，结果整份留在内存里。
import { recommendCategories as scoreCategories } from '../../pages/donor/ozon-category-search.js';

export const LEGACY_CATEGORY_KEY_PREFIX = 'ss-erp:direct-lane:category:';
export const CATEGORY_TREE_CACHE_KEY = 'ss-erp:jingpu:ozon-tree:v1';
export const CATEGORY_TREE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const CANDIDATE_LIMIT = 3;
const SEARCH_LIMIT = 10;
// 打分结果多取一些：快照里有、读回的类目树里没有的会被去掉
const SCORED_LIMIT = 20;
const TREE_PATH = '/v1/description-category/tree';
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

// 候选的统一形状：俄文名给标题用，中文名和路径给人看；没有中文树时用打分结果里快照的中文名和路径
function candidateOf(types, { categoryId, typeId, zhName = '', path = [] }, from) {
  const ru = types.ru.find((one) => one.categoryId === categoryId && one.typeId === typeId)
    || types.ru.find((one) => one.typeId === typeId);
  const zh = types.zh.find((one) => one.categoryId === categoryId && one.typeId === typeId);
  return { categoryId, typeId, ruName: ru?.name || '', zhName: zh?.name || zhName, path: zh?.path || ru?.path || path, from };
}

const exists = (types, pick) => types.ru.some((one) => sameType(one, pick)) || types.zh.some((one) => sameType(one, pick));

/**
 * { title, sourceCategory } → 同义词打分排好序、读回的类目树里有的 [{ categoryId, typeId, zhName, path }]，
 * 修饰词类型垫底（打分会让「蝴蝶结蕾丝连衣裙」里的「蝴蝶」和类型名全等、排在连衣裙前面）。
 */
export function rankCategories({ title = '', sourceCategory = '' }, types) {
  const scored = scoreCategories({ title: text(title), sourceCategory: text(sourceCategory) }, SCORED_LIMIT)
    .filter((one) => exists(types, one))
    .map(({ categoryId, typeId, label, pathTitles }) => ({ categoryId, typeId, zhName: label, path: pathTitles }));
  return [...scored.filter((one) => !MODIFIER.test(one.zhName)), ...scored.filter((one) => MODIFIER.test(one.zhName))];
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

/**
 * 第 1 阶段的产出 → 最多 3 个候选：旧工作台确认过的、按商品标题和 1688 类目打分的，依次去重。
 * 返回 { title, sourceCategory, candidates }；一个都没有时 candidates 是空数组，由人搜索。
 */
export async function recommendCategories({ collected, types, storage, productId }) {
  const title = text(collected?.product?.global_data?.product_name);
  const sourceCategory = text(collected?.product?.meta_info?.source_category);
  const cached = await readCachedCategory(storage, productId);
  const picks = [
    ...(cached && exists(types, cached) ? [{ ...cached, from: 'legacy' }] : []),
    ...rankCategories({ title, sourceCategory }, types).map((pick) => ({ ...pick, from: 'recommend' })),
  ];
  const candidates = [];
  for (const pick of picks) {
    if (candidates.length >= CANDIDATE_LIMIT) break;
    if (!candidates.some((seen) => sameType(seen, pick))) candidates.push(candidateOf(types, pick, pick.from));
  }
  return { title, sourceCategory, candidates };
}

function packList(list, pathIndex, paths) {
  return (list || []).map((one) => {
    const key = Array.isArray(one.path) ? one.path.join('\u0001') : '';
    let idx = pathIndex.get(key);
    if (idx === undefined) {
      idx = paths.length;
      pathIndex.set(key, idx);
      paths.push(Array.isArray(one.path) ? one.path : []);
    }
    return [one.categoryId, one.typeId, one.name, idx];
  });
}

function packTypes(types, savedAt) {
  const pathIndex = new Map();
  const paths = [];
  return {
    v: 1,
    savedAt,
    paths,
    ru: packList(types.ru, pathIndex, paths),
    zh: packList(types.zh, pathIndex, paths),
  };
}

function unpackTypes(raw) {
  if (!raw || raw.v !== 1 || !Array.isArray(raw.paths) || !Array.isArray(raw.ru) || !raw.ru.length) return null;
  const decode = (rows) => (Array.isArray(rows) ? rows : [])
    .map((row) => ({
      categoryId: positiveId(row?.[0]),
      typeId: positiveId(row?.[1]),
      name: text(row?.[2]),
      path: Array.isArray(raw.paths[row?.[3]]) ? raw.paths[row[3]] : [],
    }))
    .filter((one) => one.categoryId && one.typeId && one.name);
  const ru = decode(raw.ru);
  return ru.length ? { ru, zh: decode(raw.zh), savedAt: Number(raw.savedAt) || 0 } : null;
}

/**
 * send 见 messages.js，storage 见 run-store.js。类目树压缩后本地缓存 7 天（跨商品页 0 次打 Ozon），
 * 读 Ozon 失败时降级用过期缓存；也暴露 refresh() 供人工手动刷新。
 * accept 收 { categoryId, typeId }：是推荐的候选之一，或者在类目树里；产出 { categoryId, typeId, ruName, zhName, path, from }。
 * search(query) 给界面的手动搜索用。
 */
export function createCategoryStage({ send, storage, now = () => Date.now() }) {
  if (typeof send !== 'function' || !storage) throw new TypeError('createCategoryStage 需要 send 和 storage');
  let loading = null;
  const fetchAndSave = async () => {
    const fresh = await loadOzonTypes(send);
    try {
      await storage.set(CATEGORY_TREE_CACHE_KEY, packTypes(fresh, now()));
    } catch { /* 存储配额满时照常返回内存结果 */ }
    return fresh;
  };
  const types = (forceRefresh = false) => {
    if (forceRefresh) loading = null;
    loading ||= (async () => {
      let cached = null;
      if (!forceRefresh) {
        try {
          cached = unpackTypes(await storage.get(CATEGORY_TREE_CACHE_KEY));
        } catch { cached = null; }
        if (cached && now() - cached.savedAt < CATEGORY_TREE_TTL_MS) {
          return { ru: cached.ru, zh: cached.zh };
        }
      }
      try {
        return await fetchAndSave();
      } catch (error) {
        if (cached) return { ru: cached.ru, zh: cached.zh };
        throw error;
      }
    })().catch((error) => { loading = null; throw error; });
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
    refresh: async () => types(true),
  });
}
