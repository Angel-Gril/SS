import { Queue, Worker } from 'bullmq';
import { redisDisabled } from '../lib/redis.js';
import { connection } from '../lib/bullmq-connection.js';
import { registerWorker } from '../lib/worker-registry.js';
import { prisma } from '../lib/prisma.js';
import { decrypt } from '../lib/crypto.js';
import { OzonClient } from '../services/ozon-client.js';
import { convertAmountToCny } from '../services/exchange-rate.js';
import { financeAccrualDates, syncFinanceAccrualDay } from '../services/ozon-finance-accrual.js';
import { autoRefreshUserMonthlyStats } from '../services/monthly-stats.js';

const QUEUE_NAME = 'finance-sync';

export const financeSyncQueue: Queue | null = redisDisabled ? null : new Queue(QUEUE_NAME, { connection });

export async function addFinanceSyncJob(shopId: string, days = 30) {
  const from = new Date(Date.now() - days * 24 * 3600 * 1000).toISOString();
  const to = new Date().toISOString();
  if (redisDisabled) {
    syncFinanceCore(shopId, from, to)
      .then((res) => refreshMonthlyStatsQuietly([res.userId]))
      .catch((e) => console.error(`[FinanceSync inline] shop ${shopId} failed:`, e.message));
    return { id: 'inline-' + Date.now() };
  }
  return financeSyncQueue!.add('sync', { shopId, from, to }, {
    attempts: 3,
    backoff: { type: 'exponential', delay: 5000 },
    removeOnComplete: 50,
    removeOnFail: 20,
  });
}

async function syncFinanceCore(shopId: string, from: string, to: string) {
  const shop = await prisma.shop.findUnique({ where: { id: shopId } });
  if (!shop || shop.status !== 'ACTIVE') throw new Error(`Shop ${shopId} not found or inactive`);

  const client = new OzonClient({
    clientId: shop.clientId!,
    apiKey: decrypt(shop.apiKeyEncrypted),
  });

  let totalStored = 0;
  const dates = financeAccrualDates(from, to);
  for (const date of dates) {
    const result = await syncFinanceAccrualDay({
      db: prisma, client, shopId, date, convert: convertAmountToCny,
    });
    totalStored += result.accrualsStored;
    await sleep(500);
  }

  console.log(`[FinanceSync] Shop ${shop.name}: stored ${totalStored} transactions`);
  return { totalStored, userId: shop.userId };
}

async function refreshMonthlyStatsQuietly(userIds: Iterable<string>) {
  for (const uid of new Set(userIds)) {
    try {
      const months = await autoRefreshUserMonthlyStats(uid);
      console.log(`[FinanceSync] Auto-refreshed monthly stats for user ${uid}: ${months.join(', ')}`);
    } catch (err: any) {
      console.error(`[FinanceSync] Monthly stats refresh failed for user ${uid}:`, err?.message || err);
    }
  }
}

export interface FinanceBatchSyncResult {
  shopsProcessed: number;
  shopsSucceeded: number;
  totalStored: number;
  failedShops: Array<{ shopId: string; name?: string | null; error: string }>;
}

/** 逐店隔离执行每日财务同步，单店密钥失效/封店绝不阻断其余健康店铺同步与月报重算。 */
export async function syncAllFinanceShopsWithIsolation(params: {
  shops: Array<{ id: string; userId: string; name?: string | null }>;
  syncOne: (shopId: string) => Promise<{ totalStored: number; userId: string }>;
  refreshUsers: (userIds: Iterable<string>) => Promise<void>;
  delay?: (ms: number) => Promise<void>;
}): Promise<FinanceBatchSyncResult> {
  const { shops, syncOne, refreshUsers, delay = sleep } = params;
  let totalStored = 0;
  let shopsSucceeded = 0;
  const touchedUsers = new Set<string>();
  const failedShops: Array<{ shopId: string; name?: string | null; error: string }> = [];

  for (const shop of shops) {
    try {
      const r = await syncOne(shop.id);
      totalStored += r.totalStored;
      shopsSucceeded += 1;
      touchedUsers.add(r.userId || shop.userId);
    } catch (err: any) {
      const message = String(err?.message || err || 'unknown').slice(0, 240);
      failedShops.push({ shopId: shop.id, name: shop.name, error: message });
      console.warn(`[FinanceSync] Shop ${shop.id}${shop.name ? ` (${shop.name})` : ''} skipped: ${message}`);
    }
    await delay(2000);
  }

  if (touchedUsers.size > 0) {
    await refreshUsers(touchedUsers);
  }

  return {
    shopsProcessed: shops.length,
    shopsSucceeded,
    totalStored,
    failedShops,
  };
}

export function startFinanceSyncWorker() {
  if (redisDisabled) return null;

  // 每天 01:00 UTC 自动同步所有活跃店铺最近 30 天，并自动重算受影响用户的当月/上月报表
  financeSyncQueue!.upsertJobScheduler(
    'daily-finance-sync-all',
    { pattern: '0 1 * * *' },
    { name: 'sync-all-shops' },
  ).catch((err) => console.error('[FinanceSync] Failed to register scheduler:', err.message));

  const worker = new Worker(
    QUEUE_NAME,
    async (job) => {
      if (job.name === 'sync-all-shops') {
        const shops = await prisma.shop.findMany({
          where: { status: 'ACTIVE', platform: 'OZON' },
          select: { id: true, userId: true, name: true },
        });
        const from = new Date(Date.now() - 30 * 24 * 3600 * 1000).toISOString();
        const to = new Date().toISOString();
        return syncAllFinanceShopsWithIsolation({
          shops,
          syncOne: (shopId) => syncFinanceCore(shopId, from, to),
          refreshUsers: refreshMonthlyStatsQuietly,
        });
      }
      const { shopId, from, to } = job.data;
      const result = await syncFinanceCore(shopId, from, to);
      await refreshMonthlyStatsQuietly([result.userId]);
      return result;
    },
    { connection, concurrency: 1 },
  );

  worker.on('failed', (job, err) => {
    console.error(`[FinanceSync] Job ${job?.id} failed:`, err.message);
  });

  registerWorker(worker);
  return worker;
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
