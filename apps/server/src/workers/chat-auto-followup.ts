import { Worker, Queue } from 'bullmq';
import { connection } from '../lib/bullmq-connection.js';
import { registerWorker } from '../lib/worker-registry.js';
import { prisma } from '../lib/prisma.js';
import {
  chatFollowupLogKey,
  DEFAULT_CHAT_AUTO_FOLLOWUPS,
  evaluateChatAutoFollowupCandidates,
  type ChatAutoFollowupRules,
} from '../routes/chat.js';

const QUEUE_NAME = 'chat-auto-followup';
const queue = new Queue(QUEUE_NAME, { connection });

export async function runScheduledChatAutoFollowups() {
  const shops = await prisma.shop.findMany({
    where: { platform: 'OZON', status: 'ACTIVE' },
    select: { id: true, name: true, config: true },
  });

  const since = new Date(Date.now() - 14 * 24 * 3600 * 1000);
  const todayPrefix = new Date().toISOString().slice(0, 10);
  let shopsProcessed = 0;
  let queuedTotal = 0;

  for (const shop of shops) {
    const saved = (shop.config as any)?.chatAutoFollowups;
    if (!saved?.enabled) continue;
    shopsProcessed += 1;

    const rules: ChatAutoFollowupRules = {
      ...DEFAULT_CHAT_AUTO_FOLLOWUPS,
      ...saved,
      templates: { ...DEFAULT_CHAT_AUTO_FOLLOWUPS.templates, ...(saved.templates || {}) },
    };

    try {
      const [orders, logRow] = await Promise.all([
        prisma.order.findMany({
          where: { shopId: shop.id, updatedAt: { gte: since }, status: { not: 'cancelled' } },
          select: { id: true, postingNumber: true, status: true, subStatus: true, updatedAt: true },
          orderBy: { updatedAt: 'desc' },
          take: 150,
        }),
        prisma.systemConfig.findUnique({ where: { key: chatFollowupLogKey(shop.id) } }).catch(() => null),
      ]);
      let logs: any[] = [];
      try { logs = logRow?.value ? JSON.parse(logRow.value) : []; } catch { logs = []; }
      if (!Array.isArray(logs)) logs = [];

      const alreadySentKeys = new Set<string>(logs.map((l) => String(l?.idempotencyKey || '')));
      const sentTodayCount = logs.filter((l) => String(l?.sentAt || '').startsWith(todayPrefix)).length;
      const candidates = evaluateChatAutoFollowupCandidates({ orders, rules, alreadySentKeys, sentTodayCount });
      if (!candidates.length) continue;

      const nowIso = new Date().toISOString();
      const merged = [
        ...candidates.map((c) => ({ ...c, status: 'scheduled', sentAt: nowIso })),
        ...logs,
      ].slice(0, 500);
      await prisma.systemConfig.upsert({
        where: { key: chatFollowupLogKey(shop.id) },
        create: { key: chatFollowupLogKey(shop.id), value: JSON.stringify(merged) },
        update: { value: JSON.stringify(merged) },
      });
      queuedTotal += candidates.length;
    } catch {
      /* continue next shop */
    }
  }

  return { shopsProcessed, queuedTotal };
}

export function startChatAutoFollowupWorker() {
  queue.upsertJobScheduler(
    'every-2h-chat-auto-followup',
    { pattern: '45 */2 * * *' },
    { name: 'scan-chat-auto-followups' },
  ).catch((err) => console.error('[ChatAutoFollowup] Failed to register scheduler:', err.message));

  const worker = new Worker(
    QUEUE_NAME,
    async () => runScheduledChatAutoFollowups(),
    { connection, concurrency: 1 },
  );

  worker.on('failed', (job, err) => {
    console.error(`[ChatAutoFollowup] Job ${job?.id} failed:`, err.message);
  });

  worker.on('completed', (job) => {
    console.log(`[ChatAutoFollowup] Job ${job.id} completed:`, job.returnvalue);
  });

  registerWorker(worker);
  return worker;
}
