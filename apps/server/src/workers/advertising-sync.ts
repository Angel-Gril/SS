import { Worker, Queue } from 'bullmq';
import { connection } from '../lib/bullmq-connection.js';
import { registerWorker } from '../lib/worker-registry.js';
import { prisma } from '../lib/prisma.js';
import { syncShopOzonAdvertisingSnapshot } from '../services/ozon-advertising-sync.js';

const QUEUE_NAME = 'advertising-sync';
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
  let shopsFailed = 0;
  for (const shop of shops) {
    const cfg = shop.config && typeof shop.config === 'object' ? (shop.config as Record<string, any>) : {};
    if (!cfg.performanceClientId || !cfg.performanceClientSecretEncrypted) continue;

    try {
      await syncShopOzonAdvertisingSnapshot(shop, rubToCnyRate, { maxPollAttempts: 10 });
      shopsSynced += 1;
    } catch {
      shopsFailed += 1;
    }
  }

  return { shopsSynced, shopsFailed };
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
