import { prisma } from '../lib/prisma.js';

export const OZON_SALES_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const EXTERNAL_SALES_TIMEOUT_MS = 8000;

export const SHARED_OZON_SALES_METRIC_KEYS = new Set([
  'sku', 'variantId', 'modelId', 'title', 'name', 'brand',
  'category', 'category1', 'category3', 'category1Id', 'category2Id', 'category3Id', 'categoryPath',
  'price', 'oldPrice', 'avgPrice', 'minSellerPrice', 'currency', 'images',
  'soldCount', 'soldSum', 'salesDynamics', 'views', 'stock',
  'adExpenseShare', 'convToCartPdp', 'convToCartSearch', 'convViewToOrder',
  'promoDays', 'promoDiscountPercent', 'promoConversionRate', 'paidPromotionDays',
  'daysWithTrafarets', 'promoRevenueShare', 'productCardViews', 'productCardAddToCartRate',
  'searchCatalogViews', 'searchCatalogAddToCartRate', 'showConversionRate',
  'productClickRate', 'returnCancelRate', 'nullableRedemptionRate',
  'salesSchema', 'createDate', 'nullableCreateDate',
  'weightGrams', 'productWeightGrams', 'lengthMm', 'widthMm', 'heightMm',
  'sellerCount', 'hasFollowSales', 'minFollowPriceRub', 'maxFollowPriceRub',
  'sellerListText', 'avgDeliveryDays', 'commission', 'commissionRate',
  'rfbsCommission', 'fbpCommission', 'ptj', 'isCopyAllowed', 'keywords',
]);

export type OzonSalesSource = 'seller-analytics' | 'seller-search' | 'public-api' | 'external-sales';

export interface OzonSalesInsightRecord {
  sku: string;
  metrics: Record<string, unknown>;
  source: string;
  shared?: boolean;
  capturedAt: string;
}

export function normalizeOzonSalesSkus(values: unknown[]): string[] {
  return Array.from(
    new Set(
      (Array.isArray(values) ? values : [])
        .map((v) => String(v || '').trim().replace(/[^\dA-Za-z_-]/g, ''))
        .filter((s) => s.length >= 2 && s.length <= 64),
    ),
  ).slice(0, 100);
}

export function sanitizeOzonSalesMetrics(metrics: unknown): Record<string, unknown> {
  if (!metrics || typeof metrics !== 'object' || Array.isArray(metrics)) return {};
  const src = metrics as Record<string, unknown>;
  const cleaned: Record<string, unknown> = {};
  for (const key of Object.keys(src)) {
    if (!SHARED_OZON_SALES_METRIC_KEYS.has(key)) continue;
    const value = src[key];
    if (value !== undefined) cleaned[key] = value;
  }
  return cleaned;
}

function toFiniteNumber(val: unknown): number | undefined {
  if (val === null || val === undefined || val === '') return undefined;
  const n = Number(val);
  return Number.isFinite(n) ? n : undefined;
}

function firstNumber(...vals: unknown[]): number | undefined {
  for (const v of vals) {
    const n = toFiniteNumber(v);
    if (n !== undefined) return n;
  }
  return undefined;
}

function firstText(...vals: unknown[]): string | undefined {
  for (const v of vals) {
    if (typeof v === 'string' && v.trim()) return v.trim().slice(0, 240);
  }
  return undefined;
}

function normalizeSingleExternalRow(rawSku: unknown, rawData: unknown): { sku: string; metrics: Record<string, unknown> } | null {
  if (!rawData || typeof rawData !== 'object' || Array.isArray(rawData)) return null;
  const d = rawData as Record<string, unknown>;
  const sku = String(rawSku || d.sku || d.goodsId || d.goods_id || d.productId || '').trim();
  if (!sku) return null;

  const base = sanitizeOzonSalesMetrics(d);
  const mapped: Record<string, unknown> = {
    ...base,
    sku,
    soldCount: firstNumber(d.soldCount, d.monthlySales, d.sales, d.sold_count, d.orderedUnits),
    soldSum: firstNumber(d.soldSum, d.gmvSum, d.salesAmount, d.sales_amount, d.gmv, d.revenue),
    salesDynamics: firstNumber(d.salesDynamics, d.sales_dynamics),
    avgPrice: firstNumber(d.avgPrice, d.avg_price, d.price),
    minSellerPrice: firstNumber(d.minSellerPrice, d.minFollowPriceRub, d.followMinPrice),
    adExpenseShare: firstNumber(d.adExpenseShare, d.drr, d.ad_share),
    convViewToOrder: firstNumber(d.convViewToOrder, d.conv_view_to_order),
    convToCartSearch: firstNumber(d.convToCartSearch, d.conv_to_cart_search),
    convToCartPdp: firstNumber(d.convToCartPdp, d.conv_to_cart_pdp),
    productCardViews: firstNumber(d.productCardViews, d.views, d.pdpViews),
    searchCatalogViews: firstNumber(d.searchCatalogViews, d.sessionCountSearch),
    sellerCount: firstNumber(d.sellerCount, d.followSellerCount, d.seller_count),
    weightGrams: firstNumber(d.weightGrams, d.grossWeightGrams, d.weightG, d.weight),
    lengthMm: firstNumber(d.lengthMm, d.length),
    widthMm: firstNumber(d.widthMm, d.width),
    heightMm: firstNumber(d.heightMm, d.height),
    commission: firstNumber(d.commission, d.commissionRate, d.fboCommission),
    commissionRate: firstNumber(d.commissionRate, d.commission),
    rfbsCommission: firstNumber(d.rfbsCommission, d.rfbs_commission),
    fbpCommission: firstNumber(d.fbpCommission, d.fbp_commission),
    brand: firstText(d.brand, d.brandName),
    category: firstText(d.category, d.categoryName, d.category3),
    category1: firstText(d.category1),
    category3: firstText(d.category3),
    salesSchema: firstText(d.salesSchema, d.schema),
    createDate: firstText(d.createDate, d.nullableCreateDate, d.pCreateDate),
  };

  if (Array.isArray(d.keywords)) {
    mapped.keywords = d.keywords.map((k) => String(k || '').trim()).filter(Boolean).slice(0, 30);
  }

  const sanitized = sanitizeOzonSalesMetrics(mapped);
  const meaningfulKeys = Object.keys(sanitized).filter((k) => k !== 'sku');
  if (!meaningfulKeys.length) return null;
  return { sku, metrics: sanitized };
}

/**
 * 兼容解析两类外部授权 Ozon 销量数据源返回格式：
 *  1) 通用格式：{ items: [{ sku, soldCount, soldSum, ... }] } 或 { data: { [sku]: { ... } } }
 *  2) shopbang-compat 格式：{ code: 0, data: [{ goodsId, data: { sales, salesAmount, drr, ... } }] }
 */
export function normalizeExternalOzonSalesResponse(rawJson: unknown): Record<string, Record<string, unknown>> {
  const out: Record<string, Record<string, unknown>> = {};
  if (!rawJson || typeof rawJson !== 'object') return out;
  const root = rawJson as Record<string, unknown>;

  const arrCandidates = [root.items, root.data, (root.data as Record<string, unknown> | undefined)?.items];
  for (const cand of arrCandidates) {
    if (!Array.isArray(cand)) continue;
    for (const entry of cand) {
      if (!entry || typeof entry !== 'object') continue;
      const row = entry as Record<string, unknown>;
      const nested = row.data && typeof row.data === 'object' && !Array.isArray(row.data) ? row.data : row;
      const skuHint = row.sku || row.goodsId || row.goods_id || row.productId;
      const normalized = normalizeSingleExternalRow(skuHint, nested);
      if (normalized) out[normalized.sku] = normalized.metrics;
    }
    if (Object.keys(out).length) return out;
  }

  const mapCand = root.data && typeof root.data === 'object' && !Array.isArray(root.data)
    ? (root.data as Record<string, unknown>)
    : null;
  if (mapCand) {
    for (const [key, val] of Object.entries(mapCand)) {
      const normalized = normalizeSingleExternalRow(key, val);
      if (normalized) out[normalized.sku] = normalized.metrics;
    }
  }
  return out;
}

export async function readBatchOzonSalesCache(
  skus: string[],
  currentUserId?: string,
): Promise<Record<string, OzonSalesInsightRecord>> {
  const cleanSkus = normalizeOzonSalesSkus(skus);
  if (!cleanSkus.length) return {};
  const caches = await prisma.ozonAnalyticsCache.findMany({
    where: {
      sku: { in: cleanSkus },
      expiresAt: { gt: new Date() },
    },
    orderBy: { capturedAt: 'desc' },
  });
  const result: Record<string, OzonSalesInsightRecord> = {};
  for (const row of caches) {
    if (result[row.sku]) continue;
    const metrics = sanitizeOzonSalesMetrics(row.metrics);
    if (!Object.keys(metrics).length) continue;
    result[row.sku] = {
      sku: row.sku,
      metrics,
      source: row.source,
      shared: currentUserId ? row.userId !== currentUserId : true,
      capturedAt: row.capturedAt.toISOString(),
    };
  }
  return result;
}

export async function writeBatchOzonSalesCache(params: {
  userId: string;
  items: Array<{ sku: string; metrics: unknown; source?: OzonSalesSource }>;
}): Promise<{ saved: number }> {
  const deduped = new Map<string, { sku: string; metrics: Record<string, unknown>; source: OzonSalesSource }>();
  for (const entry of Array.isArray(params.items) ? params.items : []) {
    const sku = String(entry?.sku || '').trim();
    if (!sku || sku.length > 64) continue;
    const metrics = sanitizeOzonSalesMetrics(entry?.metrics);
    if (!Object.keys(metrics).length) continue;
    const src = entry?.source && ['seller-analytics', 'seller-search', 'public-api', 'external-sales'].includes(entry.source)
      ? entry.source
      : 'seller-analytics';
    deduped.set(sku, { sku, metrics, source: src });
    if (deduped.size >= 100) break;
  }
  if (!deduped.size) return { saved: 0 };
  const expiresAt = new Date(Date.now() + OZON_SALES_CACHE_TTL_MS);
  const rows = Array.from(deduped.values()).map((item) => ({
    userId: params.userId,
    sku: item.sku,
    metrics: item.metrics as any,
    source: item.source,
    expiresAt,
  }));
  const created = await prisma.ozonAnalyticsCache.createMany({ data: rows });
  return { saved: Number(created?.count ?? rows.length) };
}

export async function queryExternalOzonSalesBatch(params: {
  skus: string[];
  apiUrl?: string;
  apiToken?: string;
  apiMode?: string;
  fetcher?: typeof fetch;
}): Promise<{
  ok: boolean;
  externalConfigured: boolean;
  items: Record<string, Record<string, unknown>>;
  error?: string;
}> {
  const apiUrl = String(params.apiUrl ?? process.env.OZON_EXTERNAL_SALES_API_URL ?? '').trim();
  if (!apiUrl || !/^https?:\/\//i.test(apiUrl)) {
    return { ok: false, externalConfigured: false, items: {} };
  }
  const skus = normalizeOzonSalesSkus(params.skus);
  if (!skus.length) return { ok: true, externalConfigured: true, items: {} };

  const apiToken = String(params.apiToken ?? process.env.OZON_EXTERNAL_SALES_API_TOKEN ?? '').trim();
  const rawMode = String(params.apiMode ?? process.env.OZON_EXTERNAL_SALES_API_MODE ?? 'auto').trim().toLowerCase();
  const isShopbangCompat = rawMode === 'shopbang-compat'
    || (rawMode === 'auto' && /getOzonSaleDataByIds/i.test(apiUrl));

  const bodyPayload = isShopbangCompat
    ? {
        goodsIds: skus,
        ...(apiToken ? { token: apiToken } : {}),
        apiType: 'getGoodsInfoByIds',
        is_new: true,
        v: 5,
        type: 1,
        saleFilterForm: {},
      }
    : {
        skus,
        ...(apiToken ? { token: apiToken } : {}),
      };

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };
  if (apiToken) headers.Authorization = `Bearer ${apiToken}`;

  const doFetch = params.fetcher || fetch;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), EXTERNAL_SALES_TIMEOUT_MS);
  try {
    const resp = await doFetch(apiUrl, {
      method: 'POST',
      headers,
      body: JSON.stringify(bodyPayload),
      signal: controller.signal,
    });
    if (!resp.ok) {
      return { ok: false, externalConfigured: true, items: {}, error: `外部 Ozon 销量数据源 HTTP ${resp.status}` };
    }
    const json = await resp.json().catch(() => null);
    const items = normalizeExternalOzonSalesResponse(json);
    return { ok: Object.keys(items).length > 0, externalConfigured: true, items };
  } catch (err) {
    return {
      ok: false,
      externalConfigured: true,
      items: {},
      error: String((err as Error)?.message || err).slice(0, 180),
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function resolveOzonSalesInsightsBatch(params: {
  userId: string;
  skus: string[];
  allowExternal?: boolean;
  apiUrl?: string;
  apiToken?: string;
  apiMode?: string;
  fetcher?: typeof fetch;
}): Promise<{
  items: Record<string, OzonSalesInsightRecord>;
  hits: { cache: number; external: number; missing: number };
  externalConfigured: boolean;
}> {
  const cleanSkus = normalizeOzonSalesSkus(params.skus);
  const items = await readBatchOzonSalesCache(cleanSkus, params.userId);
  const cacheHits = Object.keys(items).length;
  const missedSkus = cleanSkus.filter((sku) => !items[sku]);

  let externalHits = 0;
  let externalConfigured = Boolean(String(params.apiUrl ?? process.env.OZON_EXTERNAL_SALES_API_URL ?? '').trim());

  if (params.allowExternal !== false && missedSkus.length > 0) {
    const ext = await queryExternalOzonSalesBatch({
      skus: missedSkus,
      apiUrl: params.apiUrl,
      apiToken: params.apiToken,
      apiMode: params.apiMode,
      fetcher: params.fetcher,
    });
    externalConfigured = ext.externalConfigured;
    const toCache: Array<{ sku: string; metrics: Record<string, unknown>; source: OzonSalesSource }> = [];
    const nowIso = new Date().toISOString();
    for (const [sku, metrics] of Object.entries(ext.items)) {
      if (!items[sku]) {
        items[sku] = {
          sku,
          metrics,
          source: 'external-sales',
          shared: true,
          capturedAt: nowIso,
        };
        toCache.push({ sku, metrics, source: 'external-sales' });
        externalHits += 1;
      }
    }
    if (toCache.length > 0) {
      await writeBatchOzonSalesCache({ userId: params.userId, items: toCache }).catch(() => {});
    }
  }

  return {
    items,
    hits: {
      cache: cacheHits,
      external: externalHits,
      missing: Math.max(0, cleanSkus.length - cacheHits - externalHits),
    },
    externalConfigured,
  };
}
