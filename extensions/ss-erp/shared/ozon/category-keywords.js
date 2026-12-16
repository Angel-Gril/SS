// Ozon 类目真实热搜长尾词解析与三级降级合并（共享纯函数）：
//   Tier 1: 卖家后台 what_to_sell/all_queries/v2（全站官方买家热搜词）
//   Tier 2: Ozon 前台搜索联想词 + 站内搜索 Top 5 爆品标题高频俄文词根
//   Tier 3: 合并去重清洗（2-28 字符纯俄文、去中文与营销违禁词），供标题和 23171 #Хештеги 直接采纳
const HAN_RE = /[\u3400-\u9fff]/u;
const CYRILLIC_RE = /[А-Яа-яЁё]/u;
const BANNED_RE = /(?:распродаж|скидк|акци|хит|оптом|дешев|бесплатн|1688|taobao|pdd|pinduoduo|ozon|wildberries|wb|новинк\s*202\d)/iu;
const STOPWORDS = new Set([
  'для', 'или', 'без', 'под', 'над', 'при', 'про', 'как', 'что', 'это', 'все', 'всё',
  'ваш', 'наш', 'свой', 'очень', 'цвет', 'размер', 'модель', 'товар', 'штук', 'шт', 'см', 'мм', 'мл',
]);
const SOURCE_RANK = Object.freeze({
  'openapi-product-queries': 4,
  'seller-all-queries': 3,
  'ozon-autocomplete': 2,
  'bestseller-titles': 1,
});

export function cleanRussianKeyword(raw) {
  const cleaned = String(raw ?? '')
    .normalize('NFKC')
    .replace(/^#+/u, '')
    .replace(/https?:\/\/\S+/giu, '')
    .replace(/["'«»()[\]{}<>!?.,;:/*+=\\|_]+/gu, ' ')
    .replace(/\s+/gu, ' ')
    .trim()
    .toLowerCase();
  if (!cleaned || cleaned.length < 2 || cleaned.length > 28) return '';
  if (HAN_RE.test(cleaned) || !CYRILLIC_RE.test(cleaned)) return '';
  if (BANNED_RE.test(cleaned)) return '';
  return cleaned;
}

export function parseAllQueriesResponse(json, maxCount = 30) {
  const rawItems = Array.isArray(json?.items)
    ? json.items
    : Array.isArray(json?.result?.items)
      ? json.result.items
      : Array.isArray(json?.data?.items)
        ? json.data.items
        : [];
  const out = [];
  const seen = new Set();
  for (const row of rawItems) {
    const kw = cleanRussianKeyword(row?.query ?? row?.search_query ?? row?.name ?? row?.text ?? row);
    if (!kw || seen.has(kw)) continue;
    seen.add(kw);
    const freq = Number(row?.count ?? row?.searches ?? row?.impressions ?? row?.popularity ?? 1);
    out.push({ keyword: kw, frequency: Number.isFinite(freq) && freq > 0 ? Math.round(freq) : 1, source: 'seller-all-queries' });
    if (out.length >= maxCount) break;
  }
  return out;
}

export function parseAutocompleteResponse(json, maxCount = 20) {
  const list = Array.isArray(json?.items)
    ? json.items
    : Array.isArray(json?.suggestions)
      ? json.suggestions
      : Array.isArray(json?.result)
        ? json.result
        : [];
  const out = [];
  const seen = new Set();
  for (const item of list) {
    const kw = cleanRussianKeyword(typeof item === 'string' ? item : (item?.text ?? item?.title ?? item?.query ?? item?.name));
    if (!kw || seen.has(kw)) continue;
    seen.add(kw);
    out.push({ keyword: kw, frequency: 100 - out.length, source: 'ozon-autocomplete' });
    if (out.length >= maxCount) break;
  }
  return out;
}

export function extractKeywordsFromTitlesRu(titles, maxCount = 20) {
  const scores = new Map();
  const add = (phrase, weight) => {
    const kw = cleanRussianKeyword(phrase);
    if (!kw) return;
    scores.set(kw, (scores.get(kw) || 0) + weight);
  };
  for (const title of Array.isArray(titles) ? titles : []) {
    const words = String(title || '')
      .toLowerCase()
      .replace(/[^а-яёa-z0-9\s-]+/giu, ' ')
      .split(/\s+/u)
      .map((w) => w.trim())
      .filter((w) => w.length >= 3 && CYRILLIC_RE.test(w) && !STOPWORDS.has(w));
    for (let i = 0; i < words.length; i += 1) {
      add(words[i], 1);
      if (i + 1 < words.length) add(`${words[i]} ${words[i + 1]}`, 2);
      if (i + 2 < words.length) add(`${words[i]} ${words[i + 1]} ${words[i + 2]}`, 2);
    }
  }
  return [...scores.entries()]
    .filter(([, score]) => score >= 2)
    .sort((a, b) => b[1] - a[1] || a[0].length - b[0].length)
    .map(([kw]) => kw)
    .slice(0, maxCount);
}

export function mergeKeywordCandidates(tiers, maxCount = 30) {
  const map = new Map();
  for (const tier of Array.isArray(tiers) ? tiers : []) {
    for (const item of Array.isArray(tier) ? tier : []) {
      const raw = typeof item === 'string' ? item : item?.keyword;
      const keyword = cleanRussianKeyword(raw);
      if (!keyword) continue;
      const source = typeof item === 'string' ? 'ozon-autocomplete' : String(item?.source || 'ozon-autocomplete');
      const frequency = typeof item === 'string' ? 1 : (Number(item?.frequency) > 0 ? Math.round(Number(item.frequency)) : 1);
      const prev = map.get(keyword);
      if (!prev) {
        map.set(keyword, { keyword, frequency, source });
      } else {
        const prevRank = SOURCE_RANK[prev.source] || 0;
        const nextRank = SOURCE_RANK[source] || 0;
        map.set(keyword, {
          keyword,
          frequency: Math.max(prev.frequency, frequency),
          source: nextRank > prevRank ? source : prev.source,
        });
      }
    }
  }
  return [...map.values()]
    .sort((a, b) => ((SOURCE_RANK[b.source] || 0) - (SOURCE_RANK[a.source] || 0)) || (b.frequency - a.frequency))
    .slice(0, maxCount);
}
