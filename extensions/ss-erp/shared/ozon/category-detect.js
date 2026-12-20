// Ozon 类目树解析、7 天本地压缩缓存、3 层语义类目推荐（ERP 众包映射 → AI 官方树精排 → 本地打分兜底）与关键词搜索。
import { OZON_CATEGORIES, normalizeQuery } from '../../pages/donor/ozon-categories-data.js';
import { expandCategorySearchTerms, recommendCategories as scoreCategories } from '../../pages/donor/ozon-category-search.js';
import { rerankCategoriesWithAi } from './category-ai-ranker.js';

export const LEGACY_CATEGORY_KEY_PREFIX = 'ss-erp:direct-lane:category:';
export const CATEGORY_TREE_CACHE_KEY = 'ss-erp:jingpu:ozon-tree:v1';
const ALIYUN_STORAGE_KEY = 'ss-erp:jingpu:aliyun:v1';
const LOCAL_MAPPING_KEY_PREFIX = 'ss-erp:jingpu:catmap:v1:';
export const CATEGORY_TREE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const CANDIDATE_LIMIT = 3;
const SEARCH_LIMIT = 10;
const SCORED_LIMIT = 20;
const TREE_PATH = '/v1/description-category/tree';
const MODIFIER = /蝴蝶|蕾丝|花边|绣花/u;
const NETWORK_FALLBACK_RE = /Ozon 连接失败|Ozon 请求超时|Failed to fetch|ECONNRESET|ETIMEDOUT|NetworkError/iu;

let cachedSnapshotTypes = null;
function snapshotFallbackTypes() {
  if (cachedSnapshotTypes) return cachedSnapshotTypes;
  const zh = [];
  for (const row of Array.isArray(OZON_CATEGORIES) ? OZON_CATEGORIES : []) {
    const categoryId = positiveId(row?.[0]);
    const typeId = positiveId(row?.[1]);
    const name = text(row?.[2]);
    if (!categoryId || !typeId || !name) continue;
    const path = [text(row?.[3]), text(row?.[4])].filter(Boolean);
    zh.push({ categoryId, typeId, name, path });
  }
  cachedSnapshotTypes = { ru: [], zh, snapshotFallback: true };
  return cachedSnapshotTypes;
}

function isCategoryNetworkError(error) {
  const msg = String(error?.message || error || '');
  if (/429|502|401|403|尚未配置|类目树是空的/u.test(msg)) return false;
  return NETWORK_FALLBACK_RE.test(msg);
}

const text = (value) => String(value ?? '').trim();
const positiveId = (value) => (Number.isSafeInteger(Number(value)) && Number(value) > 0 ? Number(value) : 0);
const sameType = (a, b) => a.categoryId === b.categoryId && a.typeId === b.typeId;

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

export function typesFromTrees(ruTree, zhTree) {
  return { ru: leavesOf(ruTree), zh: leavesOf(zhTree) };
}

export async function loadOzonTypes(send) {
  const ruTree = await send('ss-erp:direct-ozon-post', { path: TREE_PATH, body: { language: 'DEFAULT' } });
  const zhTree = await send('ss-erp:direct-ozon-post', { path: TREE_PATH, body: { language: 'ZH_HANS' } }).catch(() => null);
  const types = typesFromTrees(ruTree, zhTree);
  if (!types.ru.length) throw new Error('Ozon 类目树是空的，稍后再试');
  return types;
}

function candidateOf(types, { categoryId, typeId, zhName = '', path = [] }, from) {
  const ru = types.ru.find((one) => one.categoryId === categoryId && one.typeId === typeId)
    || types.ru.find((one) => one.typeId === typeId);
  const zh = types.zh.find((one) => one.categoryId === categoryId && one.typeId === typeId);
  return { categoryId, typeId, ruName: ru?.name || '', zhName: zh?.name || zhName, path: zh?.path || ru?.path || path, from };
}

const exists = (types, pick) => types.ru.some((one) => sameType(one, pick)) || types.zh.some((one) => sameType(one, pick));

export function rankCategories({ title = '', sourceCategory = '' }, types) {
  const scored = scoreCategories({ title: text(title), sourceCategory: text(sourceCategory) }, SCORED_LIMIT)
    .filter((one) => exists(types, one))
    .map(({ categoryId, typeId, label, pathTitles }) => ({ categoryId, typeId, zhName: label, path: pathTitles }));
  return [...scored.filter((one) => !MODIFIER.test(one.zhName)), ...scored.filter((one) => MODIFIER.test(one.zhName))];
}

export function searchCategories(query, types, limit = SEARCH_LIMIT) {
  const needle = text(query).toLowerCase();
  if (!needle) return [];
  const allLeaves = [...types.zh, ...types.ru];
  const found = [];
  const pushHits = (list) => {
    for (const one of list.sort((a, b) => a.name.length - b.name.length)) {
      if (found.length >= limit) break;
      if (!found.some((seen) => sameType(seen, one))) found.push(candidateOf(types, one, 'search'));
    }
  };
  // 1. 精确子串命中（优先，保持与历史搜索完全一致的排序）
  pushHits(allLeaves.filter((one) => one.name.toLowerCase().includes(needle)));
  // 2. 多词空格分词命中（如搜 "бутылка воды" 命中 "Бутылка для воды спортивная"）
  const words = needle.split(/\s+/u).filter((w) => w.length >= 2);
  if (found.length < limit && words.length > 1) {
    pushHits(allLeaves.filter((one) => {
      const low = one.name.toLowerCase();
      return words.every((w) => low.includes(w));
    }));
  }
  // 3. 1688↔Ozon 同义词扩展回退（如搜「斜挎包」命中「包/袋」、搜「眼霜」命中「护肤霜」、搜「运动水杯」命中「运动水壶」）
  if (found.length < limit) {
    const terms = expandCategorySearchTerms(query).filter((t) => t.length >= 2);
    if (terms.length > 1) {
      pushHits(allLeaves.filter((one) => {
        const normName = normalizeQuery(one.name);
        return terms.some((t) => normName.includes(t));
      }));
    }
  }
  return found;
}

export async function readCachedCategory(storage, productId) {
  if (!productId) return null;
  let hit = null;
  try {
    hit = await storage.get(LEGACY_CATEGORY_KEY_PREFIX + productId);
  } catch {
    return null;
  }
  const categoryId = positiveId(hit?.categoryId);
  const typeId = positiveId(hit?.typeId);
  return categoryId && typeId ? { categoryId, typeId } : null;
}

function localMappingKey(platform, sourceCategory) {
  const cat = text(sourceCategory).toLowerCase().replace(/\s+/gu, ' ').slice(0, 120);
  if (cat.length < 2) return '';
  const plat = text(platform || '1688').toLowerCase().slice(0, 20) || '1688';
  return `${LOCAL_MAPPING_KEY_PREFIX}${plat}:${cat}`;
}

async function readStoredAliyun(storage) {
  if (!storage || typeof storage.get !== 'function') return null;
  try {
    const raw = await storage.get(ALIYUN_STORAGE_KEY);
    const apiKey = text(raw?.apiKey);
    if (!apiKey) return null;
    return {
      apiKey,
      baseUrl: text(raw?.baseUrl) || 'https://dashscope.aliyuncs.com/compatible-mode/v1',
      visionModel: text(raw?.visionModel) || 'qwen3.6-flash',
      textModel: text(raw?.textModel) || 'qwen3-max',
    };
  } catch {
    return null;
  }
}

async function lookupCategoryMapping({ send, storage, platform, sourceCategory }) {
  const key = localMappingKey(platform, sourceCategory);
  if (!key) return [];
  const out = [];
  try {
    const local = await storage.get(key);
    const cid = positiveId(local?.categoryId);
    const tid = positiveId(local?.typeId);
    if (cid && tid) out.push({ categoryId: cid, typeId: tid, from: 'mapping' });
  } catch { /* ignore */ }
  if (typeof send === 'function') {
    try {
      const remote = await send('ss-erp:direct-category-mapping', {
        action: 'get',
        platform: text(platform || '1688'),
        sourceCategory: text(sourceCategory),
      });
      const matches = Array.isArray(remote?.matches) ? remote.matches : [];
      for (const m of matches) {
        const cid = positiveId(m?.categoryId);
        const tid = positiveId(m?.typeId);
        if (cid && tid && !out.some((seen) => sameType(seen, { categoryId: cid, typeId: tid }))) {
          out.push({ categoryId: cid, typeId: tid, from: 'mapping' });
        }
      }
    } catch { /* 非阻断：未登录或离线时静默忽略 */ }
  }
  return out;
}

async function saveCategoryMapping({ send, storage, platform, sourceCategory, picked }) {
  const key = localMappingKey(platform, sourceCategory);
  if (!key || !picked?.categoryId || !picked?.typeId) return;
  try {
    await storage.set(key, {
      categoryId: picked.categoryId,
      typeId: picked.typeId,
      zhName: text(picked.zhName),
      ruName: text(picked.ruName),
      savedAt: Date.now(),
    });
  } catch { /* ignore */ }
  if (typeof send === 'function') {
    try {
      await send('ss-erp:direct-category-mapping', {
        action: 'record',
        platform: text(platform || '1688'),
        sourceCategory: text(sourceCategory),
        categoryId: picked.categoryId,
        typeId: picked.typeId,
        zhName: text(picked.zhName),
        ruName: text(picked.ruName),
      });
    } catch { /* 非阻断 */ }
  }
}

export async function recommendCategories({ collected, types, storage, productId, platform = '1688', send = null }) {
  const title = text(collected?.product?.global_data?.product_name);
  const sourceCategory = text(collected?.product?.meta_info?.source_category);
  const cached = await readCachedCategory(storage, productId);
  const heuristic = rankCategories({ title, sourceCategory }, types);
  // Layer 1（ERP/本地众包历史映射）与 Layer 3（1~2 秒 AI 语义官方树精排）并行执行，均非阻断、失败无损降级
  const aliyunConfig = send ? await readStoredAliyun(storage) : null;
  const [mappedBySource, aiPicks] = await Promise.all([
    sourceCategory ? lookupCategoryMapping({ send, storage, platform, sourceCategory }) : Promise.resolve([]),
    aliyunConfig
      ? rerankCategoriesWithAi({ title, sourceCategory, types, heuristicCandidates: heuristic, aliyunConfig, send })
      : Promise.resolve([]),
  ]);
  // 1688 页面未采集到面包屑 sourceCategory 时，用 AI 提炼出的标准核心品类名 coreZh 作为众包映射键
  const aiCoreZh = text(aiPicks?.coreZh);
  const mappingKey = sourceCategory || aiCoreZh;
  const mappedPicks = mappedBySource.length
    ? mappedBySource
    : (!sourceCategory && aiCoreZh ? await lookupCategoryMapping({ send, storage, platform, sourceCategory: aiCoreZh }) : []);
  const picks = [
    ...(cached && exists(types, cached) ? [{ ...cached, from: 'legacy' }] : []),
    ...mappedPicks.filter((pick) => exists(types, pick)),
    ...aiPicks.filter((pick) => exists(types, pick)),
    ...heuristic.map((pick) => ({ ...pick, from: 'recommend' })),
  ];
  const candidates = [];
  for (const pick of picks) {
    if (candidates.length >= CANDIDATE_LIMIT) break;
    if (!candidates.some((seen) => sameType(seen, pick))) candidates.push(candidateOf(types, pick, pick.from));
  }
  return { title, sourceCategory, ...(mappingKey ? { mappingKey } : {}), candidates };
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
        if (!forceRefresh && isCategoryNetworkError(error)) {
          loading = null;
          return snapshotFallbackTypes();
        }
        throw error;
      }
    })().catch((error) => { loading = null; throw error; });
    return loading;
  };
  return Object.freeze({
    run: async (ctx) => {
      const loaded = await types();
      const rec = await recommendCategories({
        collected: ctx.outputs.collect, types: loaded, storage, productId: ctx.productId, platform: ctx.platform, send,
      });
      return loaded?.snapshotFallback ? { ...rec, snapshotFallback: true } : rec;
    },
    accept: async (value, ctx) => {
      const pick = { categoryId: positiveId(value?.categoryId), typeId: positiveId(value?.typeId) };
      if (!pick.categoryId || !pick.typeId) throw new Error('请选一个类目');
      const offered = (ctx.prepared?.candidates || []).find((one) => sameType(one, pick));
      const confirmed = offered || await (async () => {
        const loaded = await types();
        if (!exists(loaded, pick)) throw new Error(`类目 ${pick.categoryId}/${pick.typeId} 不在 Ozon 类目树里`);
        return candidateOf(loaded, pick, 'search');
      })();
      const mappingKey = text(ctx.prepared?.mappingKey) || text(ctx.prepared?.sourceCategory) || text(ctx.outputs?.collect?.product?.meta_info?.source_category);
      if (mappingKey) {
        await saveCategoryMapping({ send, storage, platform: ctx.platform, sourceCategory: mappingKey, picked: confirmed });
      }
      return confirmed;
    },
    search: async (query) => searchCategories(query, await types()),
    refresh: async () => types(true),
  });
}
