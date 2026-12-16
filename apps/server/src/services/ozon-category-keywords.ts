import { prisma } from '../lib/prisma.js';

export const CATEGORY_KEYWORDS_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const CATEGORY_KEYWORDS_SOURCE_PREFIX = 'category-keywords';

export type CategoryKeywordSource =
  | 'openapi-product-queries'
  | 'seller-all-queries'
  | 'ozon-autocomplete'
  | 'bestseller-titles';

export interface CategoryKeywordItem {
  keyword: string;
  frequency: number;
  source: CategoryKeywordSource;
}

const SOURCE_PRIORITY: Record<CategoryKeywordSource, number> = {
  'openapi-product-queries': 4,
  'seller-all-queries': 3,
  'ozon-autocomplete': 2,
  'bestseller-titles': 1,
};

const HAN_RE = /[\u3400-\u9fff]/u;
const CYRILLIC_RE = /[А-Яа-яЁё]/u;
const BANNED_KEYWORD_RE = /(?:распродаж|скидк|акци|хит|оптом|дешев|бесплатн|1688|taobao|pdd|pinduoduo|ozon|wildberries|wb|новинк\s*202\d)/iu;
const RU_STOPWORDS = new Set([
  'для', 'или', 'без', 'под', 'над', 'при', 'про', 'как', 'что', 'это', 'все', 'всё',
  'ваш', 'наш', 'свой', 'очень', 'цвет', 'размер', 'модель', 'товар', 'штук', 'шт', 'см', 'мм', 'мл',
]);

export function categoryKeywordsCacheKey(descriptionCategoryId: number, typeId: number): string {
  const cid = Math.trunc(Number(descriptionCategoryId));
  const tid = Math.trunc(Number(typeId));
  if (!Number.isSafeInteger(cid) || cid <= 0 || !Number.isSafeInteger(tid) || tid <= 0) {
    throw new Error('无效的 Ozon 类目或类型 ID');
  }
  return `catkw:${cid}:${tid}`;
}

function normalizeSource(raw: unknown): CategoryKeywordSource {
  const s = String(raw || '').trim();
  if (s === 'openapi-product-queries' || s === 'seller-all-queries' || s === 'ozon-autocomplete' || s === 'bestseller-titles') {
    return s;
  }
  return 'ozon-autocomplete';
}

export function cleanRussianKeyword(raw: unknown): string {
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
  if (BANNED_KEYWORD_RE.test(cleaned)) return '';
  return cleaned;
}

export function normalizeCategoryKeywords(
  items: Array<string | { keyword?: unknown; query?: unknown; frequency?: unknown; count?: unknown; impressions?: unknown; source?: unknown }>,
  maxCount = 40,
): CategoryKeywordItem[] {
  const byKw = new Map<string, CategoryKeywordItem>();
  for (const item of Array.isArray(items) ? items : []) {
    const rawKw = typeof item === 'string' ? item : (item?.keyword ?? item?.query);
    const keyword = cleanRussianKeyword(rawKw);
    if (!keyword) continue;
    const freqRaw = typeof item === 'string' ? 1 : Number(item?.frequency ?? item?.count ?? item?.impressions ?? 1);
    const frequency = Number.isFinite(freqRaw) && freqRaw > 0 ? Math.round(freqRaw) : 1;
    const source = typeof item === 'string' ? 'ozon-autocomplete' : normalizeSource(item?.source);
    const existing = byKw.get(keyword);
    if (!existing) {
      byKw.set(keyword, { keyword, frequency, source });
    } else {
      const betterSource = SOURCE_PRIORITY[source] > SOURCE_PRIORITY[existing.source] ? source : existing.source;
      byKw.set(keyword, {
        keyword,
        frequency: Math.max(existing.frequency, frequency),
        source: betterSource,
      });
    }
  }
  return [...byKw.values()]
    .sort((a, b) => {
      const priDiff = SOURCE_PRIORITY[b.source] - SOURCE_PRIORITY[a.source];
      if (priDiff !== 0) return priDiff;
      return b.frequency - a.frequency || a.keyword.localeCompare(b.keyword);
    })
    .slice(0, maxCount);
}

export function mergeCategoryKeywordPools(
  existing: CategoryKeywordItem[],
  incoming: Array<string | Partial<CategoryKeywordItem>>,
  maxCount = 40,
): CategoryKeywordItem[] {
  return normalizeCategoryKeywords([...(existing || []), ...(incoming || [])], maxCount);
}

export function extractKeywordsFromTitlesRu(titles: string[], maxCount = 25): string[] {
  const counts = new Map<string, number>();
  const bump = (phrase: string, weight = 1) => {
    const cleaned = cleanRussianKeyword(phrase);
    if (!cleaned) return;
    counts.set(cleaned, (counts.get(cleaned) || 0) + weight);
  };

  for (const title of Array.isArray(titles) ? titles : []) {
    const words = String(title || '')
      .toLowerCase()
      .replace(/[^а-яёa-z0-9\s-]+/giu, ' ')
      .split(/\s+/u)
      .map((w) => w.trim())
      .filter((w) => w.length >= 3 && CYRILLIC_RE.test(w) && !RU_STOPWORDS.has(w));
    for (let i = 0; i < words.length; i += 1) {
      const w0 = words[i]!;
      bump(w0, 1);
      if (i + 1 < words.length) bump(`${w0} ${words[i + 1]!}`, 2);
      if (i + 2 < words.length) bump(`${w0} ${words[i + 1]!} ${words[i + 2]!}`, 2);
    }
  }

  return [...counts.entries()]
    .filter(([, score]) => score >= 2)
    .sort((a, b) => b[1] - a[1] || a[0].length - b[0].length)
    .map(([kw]) => kw)
    .slice(0, maxCount);
}

export interface ProductSeoCoverageAudit {
  coveragePct: number;
  matchedKeywords: string[];
  missingKeywords: string[];
  lowCoverage: boolean;
}

export function evaluateProductSeoCoverage(
  productTitle: string,
  productTags: string[],
  categoryKeywords: Array<string | CategoryKeywordItem>,
): ProductSeoCoverageAudit {
  const pool = [...new Set(
    (Array.isArray(categoryKeywords) ? categoryKeywords : [])
      .map((item) => cleanRussianKeyword(typeof item === 'string' ? item : item?.keyword))
      .filter(Boolean),
  )].slice(0, 30);

  if (!pool.length) {
    return { coveragePct: 100, matchedKeywords: [], missingKeywords: [], lowCoverage: false };
  }

  const haystack = `${String(productTitle || '').toLowerCase()} ${(Array.isArray(productTags) ? productTags : []).join(' ').toLowerCase()}`
    .replace(/ё/g, 'е')
    .replace(/[_#-]+/g, ' ');

  const matchedKeywords: string[] = [];
  const missingKeywords: string[] = [];
  for (const kw of pool) {
    const folded = kw.replace(/ё/g, 'е');
    if (haystack.includes(folded)) {
      matchedKeywords.push(kw);
    } else {
      missingKeywords.push(kw);
    }
  }
  const coveragePct = Math.round((matchedKeywords.length / pool.length) * 100);
  return {
    coveragePct,
    matchedKeywords,
    missingKeywords,
    lowCoverage: coveragePct < 45,
  };
}

export async function readCachedCategoryKeywords(
  descriptionCategoryId: number,
  typeId: number,
): Promise<{
  keywords: CategoryKeywordItem[];
  source: string;
  capturedAt: string | null;
  expiresAt: string | null;
  hit: boolean;
}> {
  const key = categoryKeywordsCacheKey(descriptionCategoryId, typeId);
  const row = await prisma.ozonAnalyticsCache.findFirst({
    where: { sku: key, expiresAt: { gt: new Date() } },
    orderBy: { capturedAt: 'desc' },
  });
  if (!row || !row.metrics || typeof row.metrics !== 'object') {
    return { keywords: [], source: '', capturedAt: null, expiresAt: null, hit: false };
  }
  const rawList = Array.isArray((row.metrics as any).keywords) ? (row.metrics as any).keywords : [];
  const keywords = normalizeCategoryKeywords(rawList, 40);
  return {
    keywords,
    source: row.source,
    capturedAt: row.capturedAt.toISOString(),
    expiresAt: row.expiresAt.toISOString(),
    hit: keywords.length > 0,
  };
}

export async function upsertCachedCategoryKeywords(input: {
  userId: string;
  descriptionCategoryId: number;
  typeId: number;
  keywords: Array<string | Partial<CategoryKeywordItem>>;
  source?: CategoryKeywordSource;
}): Promise<{ savedCount: number; keywords: CategoryKeywordItem[]; expiresAt: string }> {
  const key = categoryKeywordsCacheKey(input.descriptionCategoryId, input.typeId);
  const existing = await readCachedCategoryKeywords(input.descriptionCategoryId, input.typeId);
  const taggedIncoming = (Array.isArray(input.keywords) ? input.keywords : []).map((item) =>
    typeof item === 'string'
      ? { keyword: item, source: input.source || 'ozon-autocomplete', frequency: 1 }
      : { ...item, source: item.source || input.source || 'ozon-autocomplete' },
  );
  const merged = mergeCategoryKeywordPools(existing.keywords, taggedIncoming, 40);
  const expiresAt = new Date(Date.now() + CATEGORY_KEYWORDS_TTL_MS);
  if (merged.length > 0) {
    await prisma.ozonAnalyticsCache.create({
      data: {
        userId: input.userId,
        sku: key,
        metrics: {
          descriptionCategoryId: Math.trunc(Number(input.descriptionCategoryId)),
          typeId: Math.trunc(Number(input.typeId)),
          keywords: merged,
        } as any,
        source: `${CATEGORY_KEYWORDS_SOURCE_PREFIX}:${input.source || merged[0]?.source || 'ozon-autocomplete'}`,
        expiresAt,
      },
    });
  }
  return {
    savedCount: merged.length,
    keywords: merged,
    expiresAt: expiresAt.toISOString(),
  };
}
