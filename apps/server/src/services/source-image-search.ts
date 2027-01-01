import crypto from 'node:crypto';
import { prisma } from '../lib/prisma.js';
import { getConfig } from '../config/system-config-schema.js';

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

function nestedItemArray(value: unknown): unknown[] | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  // 万邦 OneBound 返回 { items: { page, total_results, item: [...] } }
  const item = (value as Record<string, unknown>).item;
  return Array.isArray(item) ? item : null;
}

function extractOfferArray(rawItems: unknown): unknown[] {
  if (Array.isArray(rawItems)) return rawItems;
  if (!rawItems || typeof rawItems !== 'object') return [];
  const root = rawItems as Record<string, unknown>;
  const data = root.data && typeof root.data === 'object' ? root.data as Record<string, unknown> : null;
  const result = root.result && typeof root.result === 'object' ? root.result as Record<string, unknown> : null;
  const candidates = [
    root.items,
    nestedItemArray(root.items),
    root.offerList,
    root.offers,
    root.list,
    data?.items,
    nestedItemArray(data?.items),
    data?.offerList,
    data?.offers,
    data?.list,
    data?.data && typeof data.data === 'object' ? (data.data as Record<string, unknown>).items : undefined,
    result?.items,
    nestedItemArray(result?.items),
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
      pickFirstValue(item, ['offerId', 'offer_id', 'offerid', 'num_iid', 'id', 'itemId', 'item_id']) ?? '',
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
      pickFirstValue(item, ['priceCny', 'promotion_price', 'price', 'tradePrice', 'minPrice', 'priceInfo', 'priceText']),
    );
    const moqRaw = Number(pickFirstValue(item, ['minOrderQty', 'moq', 'minOrderQuantity', 'minOrder']));
    let img = String(
      pickFirstValue(item, ['imageUrl', 'imgUrl', 'picUrl', 'pic_url', 'image', 'mainImage']) ?? '',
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

export interface CloudImageSearchResult {
  ok: boolean;
  cloudConfigured: boolean;
  provider: 'cloud_api' | 'none';
  items: SourceImageOffer[];
  error?: string;
  /** 上游明确限流/熔断（HTTP 429/502 或供应商限流错误码），调用方应停止本次剩余调用 */
  rateLimited?: boolean;
  /** 实际使用的上游类型：自定义 HTTP 适配器或内置的万邦 OneBound 适配器 */
  vendor?: 'custom' | 'onebound';
}

function isOneBoundBaseUrl(apiUrl: string): boolean {
  try {
    const host = new URL(apiUrl).hostname.toLowerCase();
    return host === 'onebound.cn' || host.endsWith('.onebound.cn');
  } catch {
    return false;
  }
}

function sanitizeUpstreamReason(value: unknown): string {
  return String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, 120);
}

async function loadImageForCloudUpload(
  imageUrl: string,
  loader?: (url: string) => Promise<{ base64: string; contentType?: string }>,
): Promise<{ base64: string; contentType?: string } | null> {
  if (loader) {
    try {
      return await loader(imageUrl);
    } catch {
      return null;
    }
  }
  try {
    const { downloadPublicImage } = await import('./source-public-image-download.js');
    const downloaded = await downloadPublicImage(imageUrl, { maxBytes: 8 * 1024 * 1024, maxRedirects: 3, timeoutMs: 12_000 });
    if (!downloaded?.buffer?.length) return null;
    return { base64: downloaded.buffer.toString('base64'), contentType: downloaded.contentType };
  } catch {
    return null;
  }
}

/**
 * 内置万邦 OneBound 适配器：1688 拍立淘需要先 upload_img 上传图片拿图片 id，再 item_search_img 按图搜索。
 * 密钥只通过查询参数发给上游，绝不出现在返回给前端的错误信息里。
 */
async function queryOneBoundCloudImageSearch(params: {
  apiUrl: string;
  apiKey: string;
  apiSecret: string;
  platform: string;
  imageUrl: string;
  doFetch: typeof fetch;
  timeoutMs: number;
  imageLoader?: (url: string) => Promise<{ base64: string; contentType?: string }>;
}): Promise<CloudImageSearchResult> {
  const base = params.apiUrl.replace(/\/+$/, '');
  const timeoutSignal = () => (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
    ? AbortSignal.timeout(params.timeoutMs)
    : undefined);
  const fail = (error: string, rateLimited = false): CloudImageSearchResult => ({
    ok: false, cloudConfigured: true, provider: 'none', items: [], error, rateLimited, vendor: 'onebound',
  });
  // 内置万邦适配器只接 1688 拍立淘；淘宝 / 拼多多走本地扩展 L3，不能用 1688 的结果冒充其它平台
  if (String(params.platform || '1688').toLowerCase() !== '1688') {
    return fail('内置万邦云端图搜仅支持 1688 平台');
  }
  const withCreds = (path: string, extra: Record<string, string>) => {
    const qs = new URLSearchParams({ key: params.apiKey, secret: params.apiSecret, ...extra });
    return `${base}${path}?${qs.toString()}`;
  };
  try {
    const uploaded = await loadImageForCloudUpload(params.imageUrl, params.imageLoader);
    if (!uploaded?.base64) return fail('云端图搜无法读取待搜索的主图');
    const uploadResp = await params.doFetch(withCreds('/upload_img/', {
      imgcode: uploaded.base64,
      cache: 'no',
      result_type: 'json',
    }), { method: 'GET', signal: timeoutSignal() });
    if (!uploadResp.ok) {
      return fail(`上游商用图搜接口 HTTP ${uploadResp.status}`, uploadResp.status === 429 || uploadResp.status === 502);
    }
    const uploadJson = (await uploadResp.json().catch(() => null)) as Record<string, unknown> | null;
    const uploadCode = String(uploadJson?.error_code ?? '');
    if (uploadCode && uploadCode !== '0000') {
      const rate = uploadCode === '4008' || uploadCode === '4013';
      return fail(`云端图搜图片上传失败（错误码 ${uploadCode}）${uploadCode === '4005' ? '：鉴权失败' : ''}`, rate);
    }
    const imageId = String(uploadJson?.name ?? uploadJson?.imgid ?? uploadJson?.img_id ?? '').trim();
    if (!imageId) return fail('云端图搜图片上传未返回图片 ID');
    const searchResp = await params.doFetch(withCreds('/item_search_img/', {
      imgid: imageId,
      cache: 'no',
      result_type: 'json',
    }), { method: 'GET', signal: timeoutSignal() });
    if (!searchResp.ok) {
      return fail(`上游商用图搜接口 HTTP ${searchResp.status}`, searchResp.status === 429 || searchResp.status === 502);
    }
    const searchJson = (await searchResp.json().catch(() => null)) as Record<string, unknown> | null;
    const code = String(searchJson?.error_code ?? '');
    if (code === '2000') return fail('上游商用图搜接口未返回同款结果');
    if (code && code !== '0000') {
      const rate = code === '4008' || code === '4013';
      const authHint = code === '4005' || code === '4004' ? '：鉴权失败' : code === '4016' ? '：余额不足' : '';
      return fail(`云端图搜返回错误码 ${code}${authHint}`, rate);
    }
    const items = normalizeSourceImageOffers(searchJson, '1688');
    return {
      ok: items.length > 0,
      cloudConfigured: true,
      provider: items.length > 0 ? 'cloud_api' : 'none',
      items,
      ...(items.length ? {} : { error: '上游商用图搜接口未返回同款结果' }),
      vendor: 'onebound',
    };
  } catch (err) {
    return fail(sanitizeUpstreamReason((err as Error)?.message || err));
  }
}

export async function queryPluggableCloudImageSearch(params: {
  platform: string;
  imageUrl: string;
  apiUrl?: string;
  apiToken?: string;
  apiKey?: string;
  apiSecret?: string;
  imageLoader?: (url: string) => Promise<{ base64: string; contentType?: string }>;
  fetcher?: typeof fetch;
}): Promise<CloudImageSearchResult> {
  const apiUrl = String(params.apiUrl ?? process.env.SOURCE_IMAGE_SEARCH_API_URL ?? '').trim();
  if (!apiUrl || !/^https?:\/\//i.test(apiUrl)) {
    return { ok: false, cloudConfigured: false, provider: 'none', items: [] };
  }
  const apiKey = String(params.apiKey ?? process.env.SOURCE_IMAGE_SEARCH_API_KEY ?? '').trim();
  const apiSecret = String(params.apiSecret ?? process.env.SOURCE_IMAGE_SEARCH_API_SECRET ?? '').trim();
  const apiToken = String(params.apiToken ?? process.env.SOURCE_IMAGE_SEARCH_API_TOKEN ?? '').trim();
  const doFetch = params.fetcher || fetch;
  const configuredTimeout = Number(process.env.SOURCE_IMAGE_SEARCH_API_TIMEOUT_MS);
  const timeoutMs = Number.isFinite(configuredTimeout)
    ? Math.min(60_000, Math.max(1_000, Math.trunc(configuredTimeout)))
    : 15_000;
  if (isOneBoundBaseUrl(apiUrl)) {
    if (!apiKey || !apiSecret) {
      return { ok: false, cloudConfigured: false, provider: 'none', items: [], vendor: 'onebound' };
    }
    return queryOneBoundCloudImageSearch({
      apiUrl,
      apiKey,
      apiSecret,
      platform: params.platform || '1688',
      imageUrl: params.imageUrl,
      doFetch,
      timeoutMs,
      imageLoader: params.imageLoader,
    });
  }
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
      return {
        ok: false,
        cloudConfigured: true,
        provider: 'none',
        items: [],
        error: `上游商用图搜接口 HTTP ${resp.status}`,
        rateLimited: resp.status === 429 || resp.status === 502,
        vendor: 'custom',
      };
    }
    const json = (await resp.json().catch(() => null)) as Record<string, unknown> | null;
    const items = normalizeSourceImageOffers(json, params.platform);
    return {
      ok: items.length > 0,
      cloudConfigured: true,
      provider: items.length > 0 ? 'cloud_api' : 'none',
      items,
      ...(items.length ? {} : { error: '上游商用图搜接口未返回同款结果' }),
      vendor: 'custom',
    };
  } catch (err) {
    return {
      ok: false,
      cloudConfigured: true,
      provider: 'none',
      items: [],
      error: String((err as Error)?.message || err).slice(0, 180),
      vendor: 'custom',
    };
  }
}

/** 云端图搜是否已配置（自定义 HTTP 适配器只需 URL；万邦 OneBound 适配器需要 URL + Key + Secret）。 */
export function isCloudImageSearchConfigured(env: Record<string, string | undefined> = process.env): boolean {
  const apiUrl = String(env.SOURCE_IMAGE_SEARCH_API_URL ?? '').trim();
  if (!apiUrl || !/^https?:\/\//i.test(apiUrl)) return false;
  if (!isOneBoundBaseUrl(apiUrl)) return true;
  return Boolean(String(env.SOURCE_IMAGE_SEARCH_API_KEY ?? '').trim() && String(env.SOURCE_IMAGE_SEARCH_API_SECRET ?? '').trim());
}

/** 后台设置里的 L2 总开关（SystemConfig.feature_cloud_image_search，默认关闭；不缓存，管理后台关掉后立即生效）。 */
export async function isCloudImageSearchSwitchEnabled(): Promise<boolean> {
  try {
    return (await getConfig('feature_cloud_image_search')) === true;
  } catch {
    return false;
  }
}

/**
 * L2 云端图搜的最终可用状态：configured = 服务端环境变量已配置；enabled = 已配置且后台设置总开关已开启。
 * 任何调用商用云端图搜（批次 Worker、批量核价、扩展设备接口）前都以 enabled 为准。
 */
export async function resolveCloudImageSearchAvailability(
  env: Record<string, string | undefined> = process.env,
): Promise<{ configured: boolean; enabled: boolean }> {
  const configured = isCloudImageSearchConfigured(env);
  if (!configured) return { configured: false, enabled: false };
  return { configured: true, enabled: await isCloudImageSearchSwitchEnabled() };
}

export async function isCloudImageSearchEnabledForServer(
  env: Record<string, string | undefined> = process.env,
): Promise<boolean> {
  return (await resolveCloudImageSearchAvailability(env)).enabled;
}
