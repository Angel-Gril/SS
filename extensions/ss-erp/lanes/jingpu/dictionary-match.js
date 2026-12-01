// Ozon 属性字典（方案第 3 节）：取字典、把文本对到字典值。第 5 阶段「文案和属性」用（P2c 接入）。
// 规则从旧面板 pages/donor/direct-lane-panel.js 的 dictionaryFor、writeCachedDict、matchDictionaryValue、lookupColourValue 搬来
// （matchDictionaryValue 的放宽顺序改过，见函数注释）：
//   - 字典按「类目 | 类型 | 属性」分开存：同一个属性在不同类目下字典不同（10096 用睡衣的值发到半身裙会被 Ozon 拒）；
//   - Ozon 会忽略查询词，所以翻页取全量再在本地匹配（每页 1000 条，最多 5 页）；
//   - 取到过的完整字典存进 chrome.storage.local，7 天内直接用；实时读失败（多半是限流）时用存过的那份顶上。
// 不搬的：旧面板限流时按 3、6、12、18 秒固定等待重试，这里不等，读失败就报错，由这一阶段失败后续跑。
// 也不像旧面板那样只存前 400 条：截断的字典会让排在后面的颜色永远对不上。
export const DICTIONARY_KEY_PREFIX = 'ss-erp:jingpu:dict:v1:';
const PAGE_SIZE = 1000;
const MAX_PAGES = 5;
const MAX_CACHED_VALUES = 2000;
const FRESH_MS = 7 * 24 * 60 * 60 * 1000;

const norm = (value) => String(value || '').toLowerCase().replace(/[\s\-_,.()]/g, '');
const numberIn = (value) => Number(String(value || '').replace(/[^0-9.]/g, ''));

// 数值型（尺码等）：字典里没有这个数就取最近的，一样近取排在前面的
function nearestNumber(rows, value) {
  const wanted = numberIn(value);
  if (!(Number.isFinite(wanted) && wanted > 0)) return null;
  let best = null;
  let bestGap = Infinity;
  for (const one of rows) {
    const number = numberIn(one.value);
    if (!Number.isFinite(number) || number <= 0) continue;
    const gap = Math.abs(number - wanted);
    if (gap < bestGap) {
      bestGap = gap;
      best = one;
    }
  }
  return best;
}

/**
 * 文本 → 字典值，逐级放宽：归一化全等 → 互相包含 → 数值最近 → 前两字相同 → 首字相同。
 * 归一化是转小写、去掉空白和 -_,.()。返回字典里的那一行 { id, value }，对不上返回 null。
 * 旧面板的顺序是「全等 → 包含 → 首字 → 数值最近 → 前两字」，排错了两处：130 对 [116, 122, 128, 134] 因为首位都是 1
 * 落到 116；前两字相同的行首字一定相同，前两字那一级永远轮不到。
 */
export function matchDictionaryValue(list, value) {
  const rows = Array.isArray(list) ? list : [];
  const needle = norm(value);
  if (!needle) return null;
  const prefix = (size) => rows.find((one) => norm(one.value).slice(0, size) === needle.slice(0, size));
  return rows.find((one) => norm(one.value) === needle)
    || rows.find((one) => norm(one.value).includes(needle) || needle.includes(norm(one.value)))
    || nearestNumber(rows, value)
    || prefix(2)
    || prefix(1)
    || null;
}

/** 按名字精确查一个字典值（旧面板 lookupColourValue 的匹配）：去掉首尾空白、不分大小写全等。 */
export function exactDictionaryValue(list, value) {
  const wanted = String(value || '').trim().toLowerCase();
  if (!wanted) return null;
  return (Array.isArray(list) ? list : []).find((one) => String(one.value || '').trim().toLowerCase() === wanted) || null;
}

export function dictionaryKey({ categoryId, typeId }, attributeId) {
  return `${DICTIONARY_KEY_PREFIX}${Number(categoryId)}:${Number(typeId)}:${Number(attributeId)}`;
}

const validCached = (hit) => hit && Array.isArray(hit.values) && hit.values.length && Number.isFinite(hit.at);

/**
 * send 见 messages.js，storage 见 run-store.js，now 只给测试替换。
 * dictionaryFor(category, attributeId) → { values: [{ id, value }], complete }；complete 为 false 表示翻了 5 页还没完。
 * 同一页面里同一份字典只取一次。
 */
export function createDictionaries({ send, storage, now = Date.now }) {
  if (typeof send !== 'function' || !storage) throw new TypeError('createDictionaries 需要 send 和 storage');
  const memo = new Map();

  async function readStored(key) {
    try {
      const hit = await storage.get(key);
      return validCached(hit) ? hit : null;
    } catch {
      return null; // 读不到缓存就当没有
    }
  }

  async function fetchAll(category, attributeId) {
    const values = [];
    let lastValueId = 0;
    for (let page = 0; page < MAX_PAGES; page += 1) {
      const reply = await send('ss-erp:direct-ozon-attribute-values', {
        categoryId: category.categoryId, typeId: category.typeId, attributeId, limit: PAGE_SIZE, lastValueId, language: 'DEFAULT',
      });
      const rows = Array.isArray(reply?.values) ? reply.values : [];
      values.push(...rows);
      if (!reply?.hasNext || !rows.length) return { values, complete: true };
      lastValueId = Number(rows[rows.length - 1].id) || 0;
    }
    return { values, complete: false };
  }

  async function load(category, attributeId) {
    const key = dictionaryKey(category, attributeId);
    const stored = await readStored(key);
    if (stored && now() - stored.at < FRESH_MS) return { values: stored.values, complete: true };
    let fetched;
    try {
      fetched = await fetchAll(category, attributeId);
    } catch (error) {
      if (stored) return { values: stored.values, complete: true };
      throw new Error(`读不到属性 ${attributeId} 的字典（${String(error?.message || error).slice(0, 200)}）`);
    }
    if (fetched.complete && fetched.values.length && fetched.values.length <= MAX_CACHED_VALUES) {
      try {
        await storage.set(key, { at: now(), values: fetched.values });
      } catch {
        // 存不下不影响这一次使用
      }
    }
    return fetched;
  }

  function dictionaryFor(category, attributeId) {
    const id = Number(attributeId);
    if (!(Number(category?.categoryId) > 0 && Number(category?.typeId) > 0 && Number.isSafeInteger(id) && id > 0)) {
      return Promise.reject(new Error('取字典需要类目、类型和属性 ID'));
    }
    const key = dictionaryKey(category, id);
    if (!memo.has(key)) memo.set(key, load(category, id).catch((error) => { memo.delete(key); throw error; }));
    return memo.get(key);
  }

  return Object.freeze({ dictionaryFor });
}
