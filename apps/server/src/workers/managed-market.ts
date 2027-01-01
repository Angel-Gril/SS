import { Queue, Worker } from 'bullmq';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { connection } from '../lib/bullmq-connection.js';
import { registerTimer, registerWorker } from '../lib/worker-registry.js';
import { dueManagedReads, executeManagedRead, recoverManagedReads } from '../services/managed-market.js';
import { managedEnabled } from '../services/managed-market-vault.js';
import { sourcePlatform } from '../services/market-read-source.js';

const queueName = 'managed-read-' + sourcePlatform;
const jobData = z.object({ runId: z.string().uuid() }).strict();
type DispatchQueue = Pick<Queue, 'add'>;

async function boundedAdd(queue: DispatchQueue, id: string, attempts: number) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('managed queue timeout')), 8000);
    timer.unref();
  });
  try {
    await Promise.race([queue.add('read', { runId: id }, {
      jobId: 'managed-' + id + '-' + attempts, removeOnComplete: true, removeOnFail: true, attempts: 1,
    }), timeout]);
  } finally { if (timer) clearTimeout(timer); }
}

export async function dispatchManagedRuns(queue: DispatchQueue, stopped = () => false) {
  if (!managedEnabled()) return;
  await recoverManagedReads();
  await dueManagedReads();
  const rows = await prisma.managedMarketRun.findMany({
    where: { platform: sourcePlatform, status: 'pending', dueAt: { lte: new Date() } },
    orderBy: [{ dueAt: 'asc' }, { id: 'asc' }], take: 50, select: { id: true, attempts: true },
  });
  for (const row of rows) {
    // Retry scheduling belongs to the database. An ambiguous add is retried using this same BullMQ ID.
    if (stopped() || !managedEnabled()) return;
    await boundedAdd(queue, row.id, row.attempts);
  }
}

export function startManagedMarketWorker() {
  if (!managedEnabled()) return;
  const queue = new Queue(queueName, {
    connection: { ...connection, maxRetriesPerRequest: 1, enableOfflineQueue: false, connectTimeout: 5000 },
  });
  const worker = new Worker(queueName, async job => {
    const parsed = jobData.safeParse(job.data);
    if (job.name === 'read' && parsed.success) await executeManagedRead(parsed.data.runId);
  }, { connection, concurrency: 2, lockDuration: 90_000 });
  const unavailable = () => { console.warn('[managed-read] queue unavailable, pending records retained'); };
  queue.on('error', unavailable);
  worker.on('error', unavailable);
  registerWorker(worker);
  let stopped = false;
  let running: Promise<void> | undefined;
  let timer: ReturnType<typeof setTimeout>;
  function schedule(delay: number) {
    timer = setTimeout(() => {
      if (stopped) return;
      running = dispatchManagedRuns(queue, () => stopped).catch(unavailable).finally(() => { if (!stopped) schedule(10_000); });
    }, delay);
    timer.unref();
  }
  registerTimer(async () => { stopped = true; clearTimeout(timer); await running; await queue.disconnect(); });
  schedule(0);
  return worker;
}
