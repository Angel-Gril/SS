import crypto from 'node:crypto';
import { prisma } from '../lib/prisma.js';

export const SOURCE_IMAGE_SEARCH_TTL_MS = 24 * 60 * 60 * 1000;
export const SOURCE_IMAGE_SEARCH_SOURCE = 'source-image-search:shared-cache';

export interface SourceImageOffer {
  platform: string;
  offerId: string;
  title: string;
  priceCny: number | null;
  minOrderQty: number | null;
  shopName: string;
  salesText: string;
  imageUrl: string;
  detailUrl: string;
}

export function buildImageSearchCacheKey(platform: string, imageUrl: string): string {
  const cleanPlatform = String(platform || '1688').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 24) || '1688';
  const cleanUrl = String(imageUrl || '').trim();
  if (!/^https?:\/\/\S+$/i.test(cleanUrl)) return '';
  const digest = crypto.createHash('sha256').update(`${cleanPlatform}:${cleanUrl}`).digest('hex').slice(0, 32);
  return `imgsearch:${cleanPlatform}:${digest}`;
}

function pickFirstValue(record: Record<string, unknown>, keys: string[]): unknown {
  for (const key of keys) {
    const value = record[key];
    if (value !== undefined && value !== null && value !== '') return value;
  }
  return undefined;
}

function extractPriceNumber(value: unknown): number | null {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    const nested = value as Record<string, unknown>;
    return extractPriceNumber(
      nested.price ?? nested.tradePrice ?? nested.minPrice ?? nested.value ?? nested.amount,
    );
  }
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : null;
}

function extractOfferArray(rawItems: unknown): unknown[] {
  if (Array.isArray(rawItems)) return rawItems;
  if (!rawItems || typeof rawItems !== 'object') return [];
  const root = rawItems as Record<string, unknown>;
  const data = root.data && typeof root.data === 'object' ? root.data as Record<string, unknown> : null;
  const result = root.result && typeof root.result === 'object' ? root.result as Record<string, unknown> : null;
  const candidates = [
    root.items,
    root.offerList,
    root.offers,
    root.list,
    data?.items,
    data?.offerList,
    data?.offers,
    data?.list,
    data?.data && typeof data.data === 'object' ? (data.data as Record<string, unknown>).items : undefined,
    result?.items,
    result?.offerList,
    result?.offers,
  ];
  for (const candidate of candidates) {
    if (Array.isArray(candidate)) return candidate;
  }
  return [];
}

export function normalizeSourceImageOffers(rawItems: unknown, platform = '1688'): SourceImageOffer[] {
  const list = extractOfferArray(rawItems);
  const out: SourceImageOffer[] = [];
  const seen = new Set<string>();
  for (const row of list) {
    if (!row || typeof row !== 'object') continue;
    const item = row as Record<string, unknown>;
    const offerId = String(
      pickFirstValue(item, ['offerId', 'offer_id', 'offerid', 'id', 'itemId', 'item_id']) ?? '',
    ).trim().slice(0, 64);
    const title = String(
      pickFirstValue(item, ['title', 'subject', 'offerTitle', 'titleText', 'name']) ?? '',
    ).trim().slice(0, 200);
    const rawDetail = String(
      pickFirstValue(item, ['detailUrl', 'detail_url', 'offerUrl', 'url', 'link']) ?? '',
    ).trim();
    const detailUrl = /^https?:\/\//i.test(rawDetail)
      ? rawDetail.slice(0, 500)
      : (platform === '1688' && /^\d{6,20}$/.test(offerId) ? `https://detail.1688.com/offer/${offerId}.html` : '');
    if (!offerId && !detailUrl) continue;
    const dedupeKey = offerId || detailUrl;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);

    const priceCny = extractPriceNumber(
      pickFirstValue(item, ['priceCny', 'price', 'tradePrice', 'minPrice', 'priceInfo', 'priceText']),
    );
    const moqRaw = Number(pickFirstValue(item, ['minOrderQty', 'moq', 'minOrderQuantity', 'minOrder']));
    let img = String(
      pickFirstValue(item, ['imageUrl', 'imgUrl', 'picUrl', 'image', 'mainImage']) ?? '',
    ).trim();
    if (img.startsWith('//')) img = `https:${img}`;
    img = img.replace(/^http:\/\//i, 'https://');

    out.push({
      platform: String(item.platform || platform).trim().toLowerCase().slice(0, 24) || '1688',
      offerId,
      title: title || `同款货源 ${offerId}`,
      priceCny,
      minOrderQty: Number.isFinite(moqRaw) && moqRaw > 0 ? Math.trunc(moqRaw) : null,
      shopName: String(
        pickFirstValue(item, ['shopName', 'companyName', 'shop', 'sellerName']) ?? '',
      ).trim().slice(0, 120),
      salesText: String(
        pickFirstValue(item, ['salesText', 'sales', 'saleInfo', 'salesVolume']) ?? '',
      ).trim().slice(0, 60),
      imageUrl: /^https:\/\//i.test(img) ? img.slice(0, 500) : '',
      detailUrl,
    });
    if (out.length >= 25) break;
  }
  return out;
}

export async function readCachedSourceImageSearch(
  platform: string,
  imageUrl: string,
): Promise<{ hit: boolean; provider: 'cache' | 'none'; items: SourceImageOffer[]; cachedAt?: string }> {
  const skuKey = buildImageSearchCacheKey(platform, imageUrl);
  if (!skuKey) return { hit: false, provider: 'none', items: [] };
  const row = await prisma.ozonAnalyticsCache.findFirst({
    where: { sku: skuKey, expiresAt: { gt: new Date() } },
    orderBy: { capturedAt: 'desc' },
  });
  if (!row || !row.metrics || typeof row.metrics !== 'object') {
    return { hit: false, provider: 'none', items: [] };
  }
  const items = normalizeSourceImageOffers((row.metrics as Record<string, unknown>).items, platform);
  if (!items.length) return { hit: false, provider: 'none', items: [] };
  return {
    hit: true,
    provider: 'cache',
    items,
    cachedAt: row.capturedAt.toISOString(),
  };
}

export async function writeCachedSourceImageSearch(params: {
  userId: string;
  platform: string;
  imageUrl: string;
  provider: string;
  items: unknown;
}): Promise<{ saved: number }> {
  const skuKey = buildImageSearchCacheKey(params.platform, params.imageUrl);
  const items = normalizeSourceImageOffers(params.items, params.platform);
  if (!skuKey || !items.length) return { saved: 0 };
  const now = new Date();
  const expiresAt = new Date(now.getTime() + SOURCE_IMAGE_SEARCH_TTL_MS);
  await prisma.ozonAnalyticsCache.deleteMany({ where: { sku: skuKey } });
  await prisma.ozonAnalyticsCache.create({
    data: {
      userId: params.userId,
      sku: skuKey,
      source: SOURCE_IMAGE_SEARCH_SOURCE,
      metrics: {
        platform: params.platform,
        provider: String(params.provider || 'local_mtop').slice(0, 32),
        items,
      } as any,
      capturedAt: now,
      expiresAt,
    },
  });
  return { saved: items.length };
}

export async function queryPluggableCloudImageSearch(params: {
  platform: string;
  imageUrl: string;
  apiUrl?: string;
  apiToken?: string;
  fetcher?: typeof fetch;
}): Promise<{
  ok: boolean;
  cloudConfigured: boolean;
  provider: 'cloud_api' | 'none';
  items: SourceImageOffer[];
  error?: string;
}> {
  const apiUrl = String(params.apiUrl ?? process.env.SOURCE_IMAGE_SEARCH_API_URL ?? '').trim();
  if (!apiUrl || !/^https?:\/\//i.test(apiUrl)) {
    return { ok: false, cloudConfigured: false, provider: 'none', items: [] };
  }
  const apiToken = String(params.apiToken ?? process.env.SOURCE_IMAGE_SEARCH_API_TOKEN ?? '').trim();
  const doFetch = params.fetcher || fetch;
  const configuredTimeout = Number(process.env.SOURCE_IMAGE_SEARCH_API_TIMEOUT_MS);
  const timeoutMs = Number.isFinite(configuredTimeout)
    ? Math.min(60_000, Math.max(1_000, Math.trunc(configuredTimeout)))
    : 15_000;
  const timeoutSignal = typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
    ? AbortSignal.timeout(timeoutMs)
    : undefined;
  try {
    const headers: Record<string, string> = { 'Content-Type': 'application/json', Accept: 'application/json' };
    if (apiToken) headers.Authorization = `Bearer ${apiToken}`;
    const resp = await doFetch(apiUrl, {
      method: 'POST',
      headers,
      signal: timeoutSignal,
      body: JSON.stringify({
        platform: params.platform || '1688',
        imageUrl: params.imageUrl,
        ...(apiToken ? { token: apiToken } : {}),
      }),
    });
    if (!resp.ok) {
      return { ok: false, cloudConfigured: true, provider: 'none', items: [], error: `上游商用图搜接口 HTTP ${resp.status}` };
    }
    const json = (await resp.json().catch(() => null)) as Record<string, unknown> | null;
    const items = normalizeSourceImageOffers(json, params.platform);
    return {
      ok: items.length > 0,
      cloudConfigured: true,
      provider: items.length > 0 ? 'cloud_api' : 'none',
      items,
      ...(items.length ? {} : { error: '上游商用图搜接口未返回同款结果' }),
    };
  } catch (err) {
    return {
      ok: false,
      cloudConfigured: true,
      provider: 'none',
      items: [],
      error: String((err as Error)?.message || err).slice(0, 180),
    };
  }
}
