import { Worker, Queue } from 'bullmq';
import { connection } from '../lib/bullmq-connection.js';
import { registerWorker } from '../lib/worker-registry.js';
import { prisma } from '../lib/prisma.js';
import {
  chatFollowupLogKey,
  DEFAULT_CHAT_AUTO_FOLLOWUPS,
  evaluateChatAutoFollowupCandidates,
  type ChatAutoFollowupRules,
  type FollowupCandidate,
  type FollowupOrderInput,
} from '../routes/chat.js';

const QUEUE_NAME = 'chat-auto-followup';
const queue = new Queue(QUEUE_NAME, { connection });
const SCAN_LIMIT = 1000;
const PAGE_SIZE = 150;
// 滚动 14 天最多跨 15 个 UTC 自然日，每日最多生成 200 条，保留窗口内的幂等键。
const LOG_LIMIT = 15 * 200;

export async function runScheduledChatAutoFollowups() {
  const shops = await prisma.shop.findMany({
    where: { platform: 'OZON', status: 'ACTIVE' },
    select: { id: true, name: true, config: true },
  });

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
      const key = chatFollowupLogKey(shop.id);
      const logRow = await prisma.systemConfig.findUnique({ where: { key } });
      const logs: unknown = logRow === null ? [] : JSON.parse(logRow.value);
      if (!Array.isArray(logs)) continue;

      const now = new Date();
      const since = new Date(now.getTime() - 14 * 24 * 3600 * 1000);
      const nowIso = now.toISOString();
      const todayPrefix = nowIso.slice(0, 10);
      const generatedToday = logs.filter((entry) =>
        String(entry?.createdAt || entry?.sentAt || '').startsWith(todayPrefix),
      ).length;
      const alreadySentKeys = new Set<string>(logs.map((entry) => String(entry?.idempotencyKey || '')));
      const candidates: FollowupCandidate[] = [];
      let cursor: FollowupOrderInput | undefined;
      let scanned = 0;
      while (scanned < SCAN_LIMIT && generatedToday + candidates.length < rules.maxDailyMessages) {
        const take = Math.min(PAGE_SIZE, SCAN_LIMIT - scanned);
        const orders: FollowupOrderInput[] = await prisma.order.findMany({
          where: {
            shopId: shop.id,
            updatedAt: { gte: since, lte: now },
            status: { not: 'cancelled' },
            ...(cursor && {
              OR: [
                { updatedAt: { lt: cursor.updatedAt } },
                { updatedAt: cursor.updatedAt, id: { lt: cursor.id } },
              ],
            }),
          },
          select: { id: true, postingNumber: true, status: true, subStatus: true, updatedAt: true },
          orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
          take,
        });
        const page = evaluateChatAutoFollowupCandidates({
          orders, rules, alreadySentKeys, sentTodayCount: generatedToday + candidates.length,
        });
        candidates.push(...page);
        for (const candidate of page) alreadySentKeys.add(candidate.idempotencyKey);
        if (orders.length < take) break;
        cursor = orders.at(-1);
        scanned += orders.length;
      }
      if (!candidates.length) continue;

      const value = JSON.stringify([
        ...candidates.map((c) => ({ ...c, status: 'pending_dispatch', createdAt: nowIso, sentAt: null })),
        ...logs,
      ].slice(0, LOG_LIMIT));
      await prisma.systemConfig.upsert({
        where: { key },
        create: { key, value },
        update: { value },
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
