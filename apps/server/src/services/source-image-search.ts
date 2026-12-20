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

export function normalizeSourceImageOffers(rawItems: unknown, platform = '1688'): SourceImageOffer[] {
  const list = Array.isArray(rawItems) ? rawItems : [];
  const out: SourceImageOffer[] = [];
  const seen = new Set<string>();
  for (const row of list) {
    if (!row || typeof row !== 'object') continue;
    const item = row as Record<string, unknown>;
    const offerId = String(item.offerId ?? item.id ?? '').trim().slice(0, 64);
    const title = String(item.title ?? item.subject ?? '').trim().slice(0, 200);
    const rawDetail = String(item.detailUrl ?? item.url ?? '').trim();
    const detailUrl = /^https?:\/\//i.test(rawDetail)
      ? rawDetail.slice(0, 500)
      : (platform === '1688' && /^\d{6,20}$/.test(offerId) ? `https://detail.1688.com/offer/${offerId}.html` : '');
    if (!offerId && !detailUrl) continue;
    const dedupeKey = offerId || detailUrl;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);

    const priceNum = Number(item.priceCny ?? item.price);
    const moqNum = Number(item.minOrderQty ?? item.moq);
    let img = String(item.imageUrl ?? item.imgUrl ?? '').trim();
    if (img.startsWith('//')) img = `https:${img}`;
    img = img.replace(/^http:\/\//i, 'https://');

    out.push({
      platform: String(item.platform || platform).trim().toLowerCase().slice(0, 24) || '1688',
      offerId,
      title: title || `同款货源 ${offerId}`,
      priceCny: Number.isFinite(priceNum) && priceNum > 0 ? Math.round(priceNum * 100) / 100 : null,
      minOrderQty: Number.isFinite(moqNum) && moqNum > 0 ? Math.trunc(moqNum) : null,
      shopName: String(item.shopName ?? '').trim().slice(0, 120),
      salesText: String(item.salesText ?? '').trim().slice(0, 60),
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
  try {
    const headers: Record<string, string> = { 'Content-Type': 'application/json', Accept: 'application/json' };
    if (apiToken) headers.Authorization = `Bearer ${apiToken}`;
    const resp = await doFetch(apiUrl, {
      method: 'POST',
      headers,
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
    const rawItems = (json && (json.items || (json.data as Record<string, unknown> | undefined)?.items || json.data)) || [];
    const items = normalizeSourceImageOffers(rawItems, params.platform);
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
