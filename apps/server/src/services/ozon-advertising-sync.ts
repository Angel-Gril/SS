import { decrypt } from '../lib/crypto.js';
import { updateShopConfigLocked } from '../lib/shop-config-lock.js';

export const OZON_PERFORMANCE_API = 'https://api-performance.ozon.ru';
export const OZON_PERFORMANCE_STATS_BATCH_SIZE = 10;

export interface AdMetricsInput {
  impressions: number;
  clicks: number;
  spend: number;
  orders: number;
  revenue: number;
}

export interface AdMetricsOutput extends AdMetricsInput {
  ctrPct: number;
  cpc: number;
  roi: number;
  acosPct: number;
}

export interface AdSkuRow extends AdMetricsOutput {
  sku: string;
  title: string;
  campaignId: string;
}

export interface FetchOzonPerformanceStatisticsOptions {
  fetchImpl?: typeof fetch;
  pollDelayMs?: number;
  maxPollAttempts?: number;
  batchSize?: number;
}

export function computeAdPerformanceMetrics(input: AdMetricsInput): AdMetricsOutput {
  const impressions = Math.max(0, Number(input.impressions) || 0);
  const clicks = Math.max(0, Number(input.clicks) || 0);
  const spend = Math.max(0, Number(input.spend) || 0);
  const orders = Math.max(0, Number(input.orders) || 0);
  const revenue = Math.max(0, Number(input.revenue) || 0);
  const r2 = (v: number) => Math.round(v * 100) / 100;

  return {
    impressions,
    clicks,
    spend: r2(spend),
    orders,
    revenue: r2(revenue),
    ctrPct: impressions > 0 ? r2((clicks / impressions) * 100) : 0,
    cpc: clicks > 0 ? r2(spend / clicks) : 0,
    roi: spend > 0 ? r2(revenue / spend) : 0,
    acosPct: revenue > 0 ? r2((spend / revenue) * 100) : 0,
  };
}

function parseLocaleNum(value: unknown): number {
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  if (typeof value !== 'string') return 0;
  const cleaned = value.replace(/\s+/g, '').replace(',', '.');
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : 0;
}

export function parseOzonPerformanceStatsReport(reportPayload: unknown): Map<string, AdMetricsInput> {
  const result = new Map<string, AdMetricsInput>();
  if (!reportPayload || typeof reportPayload !== 'object') return result;

  for (const [campaignId, entry] of Object.entries(reportPayload as Record<string, any>)) {
    if (!entry || typeof entry !== 'object') continue;
    const totals = entry?.report?.totals || entry?.totals || null;
    if (totals && typeof totals === 'object') {
      result.set(String(campaignId), {
        impressions: parseLocaleNum(totals.views ?? totals.impressions),
        clicks: parseLocaleNum(totals.clicks),
        spend: parseLocaleNum(totals.moneySpent ?? totals.spend),
        orders: parseLocaleNum(totals.orders),
        revenue: parseLocaleNum(totals.ordersMoney ?? totals.revenue),
      });
      continue;
    }
    const rows = Array.isArray(entry?.report?.rows)
      ? entry.report.rows
      : (Array.isArray(entry?.rows) ? entry.rows : []);
    if (rows.length) {
      const agg: AdMetricsInput = { impressions: 0, clicks: 0, spend: 0, orders: 0, revenue: 0 };
      for (const row of rows) {
        agg.impressions += parseLocaleNum(row?.views ?? row?.impressions);
        agg.clicks += parseLocaleNum(row?.clicks);
        agg.spend += parseLocaleNum(row?.moneySpent ?? row?.spend);
        agg.orders += parseLocaleNum(row?.orders);
        agg.revenue += parseLocaleNum(row?.ordersMoney ?? row?.revenue);
      }
      result.set(String(campaignId), agg);
    }
  }
  return result;
}

export function parseOzonPerformanceSkuRows(reportPayload: unknown): AdSkuRow[] {
  const bySku = new Map<string, { sku: string; title: string; campaignId: string; agg: AdMetricsInput }>();
  if (!reportPayload || typeof reportPayload !== 'object') return [];

  for (const [campaignId, entry] of Object.entries(reportPayload as Record<string, any>)) {
    const rows = Array.isArray(entry?.report?.rows)
      ? entry.report.rows
      : (Array.isArray(entry?.rows) ? entry.rows : []);
    for (const row of rows) {
      const sku = String(row?.sku || row?.offerId || row?.productId || '').trim();
      if (!sku) continue;
      const key = `${campaignId}:${sku}`;
      const prev = bySku.get(key) || {
        sku,
        title: String(row?.title || row?.name || `SKU ${sku}`),
        campaignId: String(campaignId),
        agg: { impressions: 0, clicks: 0, spend: 0, orders: 0, revenue: 0 },
      };
      prev.agg.impressions += parseLocaleNum(row?.views ?? row?.impressions);
      prev.agg.clicks += parseLocaleNum(row?.clicks);
      prev.agg.spend += parseLocaleNum(row?.moneySpent ?? row?.spend);
      prev.agg.orders += parseLocaleNum(row?.orders);
      prev.agg.revenue += parseLocaleNum(row?.ordersMoney ?? row?.revenue);
      bySku.set(key, prev);
    }
  }

  return Array.from(bySku.values())
    .map((item) => ({
      sku: item.sku,
      title: item.title,
      campaignId: item.campaignId,
      ...computeAdPerformanceMetrics(item.agg),
    }))
    .sort((a, b) => b.spend - a.spend)
    .slice(0, 200);
}

export async function fetchOzonPerformanceToken(
  clientId: string,
  clientSecret: string,
  fetchImpl: typeof fetch = fetch,
): Promise<string> {
  const resp = await fetchImpl(`${OZON_PERFORMANCE_API}/api/client/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({
      client_id: clientId,
      client_secret: clientSecret,
      grant_type: 'client_credentials',
    }),
  });
  const json: any = await resp.json().catch(() => null);
  if (!resp.ok || !json?.access_token) {
    throw new Error(json?.error_description || json?.message || `Ozon Performance OAuth HTTP ${resp.status}`);
  }
  return String(json.access_token);
}

interface StatisticsResult {
  campaigns: Map<string, AdMetricsInput>;
  skuRows: AdSkuRow[];
  failedBatchCount: number;
  failedCampaignIds: string[];
}

function failedStatisticsBatch(batchIds: string[]): StatisticsResult {
  return { campaigns: new Map(), skuRows: [], failedBatchCount: 1, failedCampaignIds: batchIds };
}

function isStatisticsReport(payload: unknown): boolean {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return false;
  // 空报表可以表示零消耗，但不能把 HTTP 200 中的错误对象当成空报表。
  return Object.values(payload).every((entry) => {
    const report = entry?.report ?? entry;
    if (!report || entry.error || report.error) return false;
    return Array.isArray(report.rows)
      || (report.totals && typeof report.totals === 'object' && !Array.isArray(report.totals));
  });
}

async function fetchSingleStatisticsBatch(
  token: string,
  batchIds: string[],
  dateFrom: string,
  dateTo: string,
  fetchImpl: typeof fetch,
  pollDelayMs: number,
  maxPollAttempts: number,
): Promise<StatisticsResult> {
  const createResp = await fetchImpl(`${OZON_PERFORMANCE_API}/api/client/statistics/json`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({
      campaigns: batchIds,
      dateFrom,
      dateTo,
      groupBy: 'NO_GROUP_BY',
    }),
  });
  const createJson: any = await createResp.json().catch(() => null);
  const uuid = String(createJson?.UUID || createJson?.uuid || '').trim();
  if (!createResp.ok || !uuid) return failedStatisticsBatch(batchIds);

  for (let attempt = 0; attempt < maxPollAttempts; attempt += 1) {
    const statusResp = await fetchImpl(`${OZON_PERFORMANCE_API}/api/client/statistics/${encodeURIComponent(uuid)}`, {
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
    });
    const statusJson: any = await statusResp.json().catch(() => null);
    const state = String(statusJson?.state || '').trim().toUpperCase();
    if (!statusResp.ok || !state || state === 'ERROR') return failedStatisticsBatch(batchIds);
    if (state === 'OK') {
      const reportResp = await fetchImpl(
        `${OZON_PERFORMANCE_API}/api/client/statistics/report?UUID=${encodeURIComponent(uuid)}`,
        { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' } },
      );
      if (!reportResp.ok) return failedStatisticsBatch(batchIds);
      const reportJson = await reportResp.json();
      if (!isStatisticsReport(reportJson)) return failedStatisticsBatch(batchIds);
      return {
        campaigns: parseOzonPerformanceStatsReport(reportJson),
        skuRows: parseOzonPerformanceSkuRows(reportJson),
        failedBatchCount: 0,
        failedCampaignIds: [],
      };
    }
    if (pollDelayMs > 0 && attempt + 1 < maxPollAttempts) {
      await new Promise((r) => setTimeout(r, pollDelayMs));
    }
  }
  return failedStatisticsBatch(batchIds);
}

/**
 * 按 Ozon Performance 单次上限（默认 10 个计划）分批拉取全部广告计划统计并合并。
 */
export async function fetchOzonPerformanceStatistics(
  token: string,
  campaignIds: string[],
  dateFrom: string,
  dateTo: string,
  options: FetchOzonPerformanceStatisticsOptions = {},
): Promise<StatisticsResult> {
  const uniqueIds = [...new Set(campaignIds.map((id) => String(id || '').trim()).filter(Boolean))];

  const fetchImpl = options.fetchImpl ?? fetch;
  const pollDelayMs = options.pollDelayMs ?? 1500;
  const maxPollAttempts = options.maxPollAttempts ?? 12;
  const batchSize = Math.max(1, Math.min(OZON_PERFORMANCE_STATS_BATCH_SIZE, options.batchSize ?? OZON_PERFORMANCE_STATS_BATCH_SIZE));

  const mergedCampaigns = new Map<string, AdMetricsInput>();
  const failedCampaignIds: string[] = [];
  let failedBatchCount = 0;
  const mergedSkuMap = new Map<string, { sku: string; title: string; campaignId: string; agg: AdMetricsInput }>();

  for (let offset = 0; offset < uniqueIds.length; offset += batchSize) {
    const batchIds = uniqueIds.slice(offset, offset + batchSize);
    const batchResult = await fetchSingleStatisticsBatch(
      token,
      batchIds,
      dateFrom,
      dateTo,
      fetchImpl,
      pollDelayMs,
      maxPollAttempts,
    ).catch(() => failedStatisticsBatch(batchIds));
    failedBatchCount += batchResult.failedBatchCount;
    failedCampaignIds.push(...batchResult.failedCampaignIds);

    for (const [cid, metrics] of batchResult.campaigns.entries()) {
      mergedCampaigns.set(cid, metrics);
    }
    for (const row of batchResult.skuRows) {
      const key = `${row.campaignId}:${row.sku}`;
      const prev = mergedSkuMap.get(key) || {
        sku: row.sku,
        title: row.title,
        campaignId: row.campaignId,
        agg: { impressions: 0, clicks: 0, spend: 0, orders: 0, revenue: 0 },
      };
      prev.agg.impressions += row.impressions;
      prev.agg.clicks += row.clicks;
      prev.agg.spend += row.spend;
      prev.agg.orders += row.orders;
      prev.agg.revenue += row.revenue;
      mergedSkuMap.set(key, prev);
    }
  }

  const skuRows = Array.from(mergedSkuMap.values())
    .map((item) => ({
      sku: item.sku,
      title: item.title,
      campaignId: item.campaignId,
      ...computeAdPerformanceMetrics(item.agg),
    }))
    .sort((a, b) => b.spend - a.spend)
    .slice(0, 200);

  return { campaigns: mergedCampaigns, skuRows, failedBatchCount, failedCampaignIds };
}

export async function syncShopOzonAdvertisingSnapshot(
  shop: { id: string; config: unknown },
  rubToCnyRate: number,
  options: FetchOzonPerformanceStatisticsOptions = {},
): Promise<{ campaigns: any[]; skuMetrics: AdSkuRow[]; totalSpendRub: number; totalSpendCny: number }> {
  const cfg = shop.config && typeof shop.config === 'object' ? (shop.config as Record<string, any>) : {};
  if (!cfg.performanceClientId || !cfg.performanceClientSecretEncrypted) {
    throw new Error('请先配置该店铺的 Ozon Performance 广告 API 凭证');
  }

  const fetchImpl = options.fetchImpl ?? fetch;
  const token = await fetchOzonPerformanceToken(
    String(cfg.performanceClientId),
    decrypt(String(cfg.performanceClientSecretEncrypted)),
    fetchImpl,
  );
  const listResp = await fetchImpl(`${OZON_PERFORMANCE_API}/api/client/campaign`, {
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
  });
  const listJson: any = await listResp.json().catch(() => null);
  if (!listResp.ok) {
    throw new Error(listJson?.message || `获取广告计划失败 HTTP ${listResp.status}`);
  }
  const rawCampaigns = listJson?.list;
  if (!Array.isArray(rawCampaigns) || listJson.error || rawCampaigns.some((campaign) =>
    !['string', 'number'].includes(typeof campaign?.id) || !String(campaign.id).trim(),
  )) {
    throw new Error('广告计划列表格式错误，未更新快照');
  }
  const campaignIds = rawCampaigns.map((campaign) => String(campaign.id).trim());
  const now = new Date();
  const dateTo = now.toISOString().slice(0, 10);
  const dateFrom = new Date(now.getTime() - 30 * 24 * 3600 * 1000).toISOString().slice(0, 10);

  const statsResult = await fetchOzonPerformanceStatistics(
    token,
    campaignIds,
    dateFrom,
    dateTo,
    options,
  );
  const attemptedAt = now.toISOString();
  if (rawCampaigns.length > 0 && statsResult.failedBatchCount > 0) {
    const message = `广告统计同步不完整，${statsResult.failedBatchCount} 个批次失败，涉及 ${statsResult.failedCampaignIds.length} 个计划，未更新快照`;
    await updateShopConfigLocked(shop.id, () => ({
      performanceLastError: message,
      performanceLastAttemptAt: attemptedAt,
    }));
    throw new Error(message);
  }

  const statsMap = statsResult.campaigns;
  const skuMetrics = statsResult.skuRows;

  const campaigns = rawCampaigns.map((c: any) => {
    const cid = String(c.id).trim();
    const stat = statsMap.get(cid);
    return {
      id: cid,
      title: String(c.title || `计划 ${cid}`),
      state: String(c.state || ''),
      advObjectType: String(c.advObjectType || ''),
      dailyBudget: Number(c.dailyBudget || 0) / 1_000_000,
      ...computeAdPerformanceMetrics({
        impressions: stat?.impressions ?? Number(c.views || c.impressions || 0),
        clicks: stat?.clicks ?? Number(c.clicks || 0),
        spend: stat?.spend ?? Number(c.moneySpent || c.spend || 0),
        orders: stat?.orders ?? Number(c.orders || 0),
        revenue: stat?.revenue ?? Number(c.ordersMoney || c.revenue || 0),
      }),
    };
  });

  const totalSpendRub = Math.round(campaigns.reduce((sum: number, c: any) => sum + Number(c.spend || 0), 0) * 100) / 100;
  const totalSpendCny = Math.round(totalSpendRub * rubToCnyRate * 100) / 100;

  await updateShopConfigLocked(shop.id, () => ({
    performanceLastError: null,
    performanceLastAttemptAt: attemptedAt,
    performanceSnapshot: {
      syncedAt: new Date().toISOString(),
      dateFrom,
      dateTo,
      statsFetched: statsMap.size > 0,
      totalSpendRub,
      totalSpendCny,
      campaigns,
      skuMetrics,
    },
  }));

  return { campaigns, skuMetrics, totalSpendRub, totalSpendCny };
}
