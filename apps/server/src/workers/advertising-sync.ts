import { Worker, Queue } from 'bullmq';
import { connection } from '../lib/bullmq-connection.js';
import { registerWorker } from '../lib/worker-registry.js';
import { prisma } from '../lib/prisma.js';
import { decrypt } from '../lib/crypto.js';
import {
  computeAdPerformanceMetrics,
  parseOzonPerformanceSkuRows,
  parseOzonPerformanceStatsReport,
} from '../routes/advertising.js';

const QUEUE_NAME = 'advertising-sync';
const OZON_PERFORMANCE_API = 'https://api-performance.ozon.ru';
const queue = new Queue(QUEUE_NAME, { connection });

export async function runScheduledAdvertisingSync() {
  const shops = await prisma.shop.findMany({
    where: { platform: 'OZON', status: 'ACTIVE' },
    select: { id: true, name: true, config: true },
  });

  const rateRow = await prisma.exchangeRate.findFirst({
    where: { fromCurrency: 'RUB', toCurrency: 'CNY' },
    orderBy: { date: 'desc' },
    select: { rate: true },
  }).catch(() => null);
  const rubToCnyRate = Number(rateRow?.rate) > 0 ? Number(rateRow!.rate) : 0.078;

  let shopsSynced = 0;
  for (const shop of shops) {
    const cfg = shop.config && typeof shop.config === 'object' ? (shop.config as Record<string, any>) : {};
    if (!cfg.performanceClientId || !cfg.performanceClientSecretEncrypted) continue;

    try {
      const tokenResp = await fetch(`${OZON_PERFORMANCE_API}/api/client/token`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          client_id: String(cfg.performanceClientId),
          client_secret: decrypt(String(cfg.performanceClientSecretEncrypted)),
          grant_type: 'client_credentials',
        }),
      });
      const tokenJson: any = await tokenResp.json().catch(() => null);
      if (!tokenResp.ok || !tokenJson?.access_token) continue;
      const token = String(tokenJson.access_token);

      const listResp = await fetch(`${OZON_PERFORMANCE_API}/api/client/campaign`, {
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
      });
      const listJson: any = await listResp.json().catch(() => null);
      if (!listResp.ok) continue;
      const rawCampaigns = Array.isArray(listJson?.list) ? listJson.list : [];

      const now = new Date();
      const dateTo = now.toISOString().slice(0, 10);
      const dateFrom = new Date(now.getTime() - 30 * 24 * 3600 * 1000).toISOString().slice(0, 10);
      let statsMap = new Map();
      let skuMetrics: any[] = [];

      const ids = rawCampaigns.map((c: any) => String(c.id || '')).filter(Boolean).slice(0, 10);
      if (ids.length > 0) {
        const createResp = await fetch(`${OZON_PERFORMANCE_API}/api/client/statistics/json`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({ campaigns: ids, dateFrom, dateTo, groupBy: 'NO_GROUP_BY' }),
        });
        const createJson: any = await createResp.json().catch(() => null);
        const uuid = String(createJson?.UUID || createJson?.uuid || '').trim();
        if (createResp.ok && uuid) {
          for (let i = 0; i < 10; i++) {
            const stResp = await fetch(`${OZON_PERFORMANCE_API}/api/client/statistics/${encodeURIComponent(uuid)}`, {
              headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
            });
            const stJson: any = await stResp.json().catch(() => null);
            const state = String(stJson?.state || '').toUpperCase();
            if (state === 'OK') {
              const repResp = await fetch(`${OZON_PERFORMANCE_API}/api/client/statistics/report?UUID=${encodeURIComponent(uuid)}`, {
                headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
              });
              const repJson: any = await repResp.json().catch(() => null);
              statsMap = parseOzonPerformanceStatsReport(repJson);
              skuMetrics = parseOzonPerformanceSkuRows(repJson);
              break;
            }
            if (state === 'ERROR') break;
            await new Promise((r) => setTimeout(r, 1500));
          }
        }
      }

      const campaigns = rawCampaigns.map((c: any) => {
        const cid = String(c.id || '');
        const stat: any = statsMap.get(cid);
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

      const totalSpendRub = campaigns.reduce((sum: number, c: any) => sum + Number(c.spend || 0), 0);
      const totalSpendCny = Math.round(totalSpendRub * rubToCnyRate * 100) / 100;

      await prisma.shop.update({
        where: { id: shop.id },
        data: {
          config: {
            ...cfg,
            performanceSnapshot: {
              syncedAt: new Date().toISOString(),
              dateFrom,
              dateTo,
              statsFetched: statsMap.size > 0,
              totalSpendRub: Math.round(totalSpendRub * 100) / 100,
              totalSpendCny,
              campaigns,
              skuMetrics,
            },
          } as any,
        },
      });
      shopsSynced += 1;
    } catch {
      /* continue next shop */
    }
  }

  return { shopsSynced };
}

export function startAdvertisingSyncWorker() {
  queue.upsertJobScheduler(
    'every-6h-advertising-sync',
    { pattern: '30 */6 * * *' },
    { name: 'sync-ozon-advertising' },
  ).catch((err) => console.error('[AdvertisingSync] Failed to register scheduler:', err.message));

  const worker = new Worker(
    QUEUE_NAME,
    async () => runScheduledAdvertisingSync(),
    { connection, concurrency: 1 },
  );

  worker.on('failed', (job, err) => {
    console.error(`[AdvertisingSync] Job ${job?.id} failed:`, err.message);
  });

  worker.on('completed', (job) => {
    console.log(`[AdvertisingSync] Job ${job.id} completed:`, job.returnvalue);
  });

  registerWorker(worker);
  return worker;
}
