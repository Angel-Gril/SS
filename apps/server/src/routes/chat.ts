import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { authenticate } from '../lib/auth.js';
import { prisma } from '../lib/prisma.js';
import { decrypt } from '../lib/crypto.js';
import { OzonClient } from '../services/ozon-client.js';
import { projectOzonChatMessage } from '../services/ozon-chat.js';
import { getConfig } from '../config/system-config-schema.js';
import { generateAiText } from '../services/ai-text.js';

export type ChatAutoFollowupRuleType = 'passportReminder' | 'pickupReminder' | 'reviewInvite';

export interface ChatAutoFollowupRules {
  enabled: boolean;
  passportReminder: boolean;
  pickupReminder: boolean;
  reviewInvite: boolean;
  maxDailyMessages: number;
  templates?: Partial<Record<ChatAutoFollowupRuleType, string>>;
}

export const DEFAULT_CHAT_AUTO_FOLLOWUPS: ChatAutoFollowupRules = {
  enabled: false,
  passportReminder: true,
  pickupReminder: true,
  reviewInvite: true,
  maxDailyMessages: 30,
  templates: {
    passportReminder: 'Здравствуйте! Для быстрого таможенного оформления заказа {{postingNumber}}, пожалуйста, заполните паспортные данные в приложении Ozon. Спасибо!',
    pickupReminder: 'Здравствуйте! Ваш заказ {{postingNumber}} уже прибыл в пункт выдачи Ozon. Пожалуйста, не забудьте забрать посылку в удобное время!',
    reviewInvite: 'Здравствуйте! Спасибо за получение заказа {{postingNumber}}! Если товар вам понравился, будем очень благодарны за отзыв и оценку 5 звёзд!',
  },
};

export interface FollowupOrderInput {
  id: string;
  postingNumber: string | null;
  status: string;
  subStatus?: string | null;
  updatedAt: Date;
}

export interface FollowupCandidate {
  orderId: string;
  postingNumber: string;
  ruleType: ChatAutoFollowupRuleType;
  idempotencyKey: string;
  message: string;
}

export function evaluateChatAutoFollowupCandidates(input: {
  orders: FollowupOrderInput[];
  rules: ChatAutoFollowupRules;
  alreadySentKeys: Set<string>;
  sentTodayCount: number;
}): FollowupCandidate[] {
  if (!input.rules.enabled) return [];
  const cap = Math.max(0, Math.min(200, Number(input.rules.maxDailyMessages) || 30));
  const remaining = Math.max(0, cap - Math.max(0, input.sentTodayCount));
  if (remaining === 0) return [];

  const tpls = { ...DEFAULT_CHAT_AUTO_FOLLOWUPS.templates, ...(input.rules.templates || {}) };
  const out: FollowupCandidate[] = [];

  for (const order of input.orders) {
    if (out.length >= remaining) break;
    const posting = String(order.postingNumber || order.id);
    const sub = String(order.subStatus || '').toLowerCase();
    let matched: ChatAutoFollowupRuleType | null = null;

    if (input.rules.passportReminder && /passport|customs_data|паспорт/i.test(sub)) {
      matched = 'passportReminder';
    } else if (input.rules.pickupReminder && (/pickup|arrived|ready_for_pickup|пункт/i.test(sub) || sub === 'arrived_at_pickup_point')) {
      matched = 'pickupReminder';
    } else if (input.rules.reviewInvite && order.status === 'delivered') {
      matched = 'reviewInvite';
    }

    if (!matched) continue;
    const idempotencyKey = `${order.id}:${matched}`;
    if (input.alreadySentKeys.has(idempotencyKey)) continue;

    const template = String(tpls[matched] || '');
    out.push({
      orderId: order.id,
      postingNumber: posting,
      ruleType: matched,
      idempotencyKey,
      message: template.replace(/\{\{postingNumber\}\}/g, posting),
    });
  }

  return out;
}

const autoFollowupSchema = z.object({
  shopId: z.string().min(1),
  enabled: z.boolean(),
  passportReminder: z.boolean().default(true),
  pickupReminder: z.boolean().default(true),
  reviewInvite: z.boolean().default(true),
  maxDailyMessages: z.coerce.number().int().min(1).max(200).default(30),
  templates: z.object({
    passportReminder: z.string().max(500).optional(),
    pickupReminder: z.string().max(500).optional(),
    reviewInvite: z.string().max(500).optional(),
  }).optional(),
});

export function chatFollowupLogKey(shopId: string): string {
  return `chat_auto_followup_log_v1:${shopId}`;
}

export async function chatRoutes(app: FastifyInstance) {
  app.addHook('preHandler', authenticate);

  app.get('/list', async (request, reply) => {
    const { userId } = (request as any).user;
    const { shopId, cursor, limit } = request.query as { shopId: string; cursor?: string; limit?: string };
    if (!shopId) return reply.status(400).send({ code: 0, msg: '缺少 shopId' });

    const shop = await prisma.shop.findFirst({ where: { id: shopId, userId } });
    if (!shop || !shop.clientId || !shop.apiKeyEncrypted) {
      return reply.status(400).send({ code: 0, msg: '店铺配置不完整' });
    }

    const client = new OzonClient({ clientId: shop.clientId, apiKey: decrypt(shop.apiKeyEncrypted) });
    const result: any = await client.getChatList({ limit: Number(limit) || 30, cursor });
    const chats = (Array.isArray(result.chats) ? result.chats : []).map((row: any) => ({
      ...(row.chat || row),
      chat_id: row.chat_id || row.chat?.chat_id,
      chat_type: row.chat_type || row.chat?.chat_type,
      first_unread_message_id: row.first_unread_message_id ?? row.chat?.first_unread_message_id,
      last_message_id: row.last_message_id ?? row.chat?.last_message_id,
      unread_count: row.unread_count ?? row.chat?.unread_count ?? 0,
    }));
    return reply.send({ code: 1, msg: 'ok', data: { ...result, chats } });
  });

  app.get('/history/:chatId', async (request, reply) => {
    const { userId } = (request as any).user;
    const { chatId } = request.params as { chatId: string };
    const { shopId, from_message_id, limit } = request.query as { shopId: string; from_message_id?: string; limit?: string };
    if (!shopId) return reply.status(400).send({ code: 0, msg: '缺少 shopId' });

    const shop = await prisma.shop.findFirst({ where: { id: shopId, userId } });
    if (!shop || !shop.clientId || !shop.apiKeyEncrypted) {
      return reply.status(400).send({ code: 0, msg: '店铺配置不完整' });
    }

    const client = new OzonClient({ clientId: shop.clientId, apiKey: decrypt(shop.apiKeyEncrypted) });
    const result: any = await client.getChatHistory(chatId, {
      from_message_id: from_message_id ? Number(from_message_id) : undefined,
      limit: Number(limit) || 50,
    });
    const messages = (Array.isArray(result.messages) ? result.messages : []).map(projectOzonChatMessage);
    return reply.send({ code: 1, msg: 'ok', data: { ...result, messages } });
  });

  app.post('/send', async (request, reply) => {
    const { userId } = (request as any).user;
    const body = request.body as { shopId: string; chatId: string; text: string };
    if (!body?.shopId || !body?.chatId || !body?.text?.trim()) {
      return reply.status(400).send({ code: 0, msg: '缺少 shopId/chatId/text' });
    }

    const shop = await prisma.shop.findFirst({ where: { id: body.shopId, userId } });
    if (!shop || !shop.clientId || !shop.apiKeyEncrypted) {
      return reply.status(400).send({ code: 0, msg: '店铺配置不完整' });
    }

    const client = new OzonClient({ clientId: shop.clientId, apiKey: decrypt(shop.apiKeyEncrypted) });
    const result = await client.sendChatMessage(body.chatId, body.text.trim());
    return reply.send({ code: 1, msg: '已发送', data: result });
  });

  app.post('/read', async (request, reply) => {
    const { userId } = (request as any).user;
    const body = request.body as { shopId: string; chatId: string; from_message_id: number };
    if (!body?.shopId || !body?.chatId) {
      return reply.status(400).send({ code: 0, msg: '缺少参数' });
    }

    const shop = await prisma.shop.findFirst({ where: { id: body.shopId, userId } });
    if (!shop || !shop.clientId || !shop.apiKeyEncrypted) {
      return reply.status(400).send({ code: 0, msg: '店铺配置不完整' });
    }

    const client = new OzonClient({ clientId: shop.clientId, apiKey: decrypt(shop.apiKeyEncrypted) });
    const result = await client.markChatRead(body.chatId, body.from_message_id);
    return reply.send({ code: 1, msg: 'ok', data: result });
  });

  app.post('/translate', async (request, reply) => {
    const body = request.body as { text?: string; targetLang?: 'zh' | 'ru' };
    const text = String(body?.text || '').trim();
    const targetLang = body?.targetLang === 'zh' ? 'zh' : 'ru';
    if (!text) return reply.status(400).send({ code: 0, msg: '请输入需要翻译的内容' });
    if (text.length > 2000) return reply.status(400).send({ code: 0, msg: '单次翻译文本不超过 2000 字' });

    const [provider, baseUrl, apiKey, model, timeoutMs] = await Promise.all([
      getConfig('ai_provider'),
      getConfig('ai_base_url'),
      getConfig('ai_api_key'),
      getConfig('ai_model'),
      getConfig('ai_timeout_ms'),
    ]);

    const sysPrompt = targetLang === 'ru'
      ? 'You are a polite, native Russian e-commerce customer service translator for Ozon sellers. Translate the user Chinese message into natural, concise, courteous Russian. Return ONLY the translated Russian text with no quotes or explanations.'
      : 'You are a professional Russian-to-Chinese translator for Ozon cross-border e-commerce sellers. Translate the buyer Russian message accurately into clear Simplified Chinese. Return ONLY the translated Chinese text.';

    const res = await generateAiText({
      config: {
        provider: provider === 'custom' ? 'custom' : 'disabled',
        baseUrl: String(baseUrl || ''),
        apiKey: String(apiKey || ''),
        model: String(model || ''),
        timeoutMs: Math.min(20000, Number(timeoutMs) || 15000),
      },
      messages: [
        { role: 'system', content: sysPrompt },
        { role: 'user', content: text },
      ],
      temperature: 0.2,
      maxTokens: 600,
    });

    if (!res.ok) {
      return reply.status(503).send({ code: 0, msg: `翻译服务暂不可用: ${res.error}` });
    }
    return reply.send({ code: 1, msg: 'ok', data: { translatedText: res.text.trim(), targetLang } });
  });

  app.get('/auto-followups', async (request, reply) => {
    const { userId } = (request as any).user;
    const { shopId } = request.query as { shopId?: string };
    if (!shopId) return reply.status(400).send({ code: 0, msg: '缺少 shopId' });
    const shop = await prisma.shop.findFirst({ where: { id: shopId, userId, status: { not: 'DISABLED' } }, select: { id: true, config: true } });
    if (!shop) return reply.status(404).send({ code: 0, msg: '店铺不存在' });
    const saved = (shop.config as any)?.chatAutoFollowups || {};
    const rules: ChatAutoFollowupRules = {
      ...DEFAULT_CHAT_AUTO_FOLLOWUPS,
      ...saved,
      templates: { ...DEFAULT_CHAT_AUTO_FOLLOWUPS.templates, ...(saved.templates || {}) },
    };
    const logRow = await prisma.systemConfig.findUnique({ where: { key: chatFollowupLogKey(shop.id) } }).catch(() => null);
    let logs: any[] = [];
    try { logs = logRow?.value ? JSON.parse(logRow.value) : []; } catch { logs = []; }
    if (!Array.isArray(logs)) logs = [];
    return reply.send({ code: 1, msg: 'ok', data: { rules, logs: logs.slice(0, 50) } });
  });

  app.put('/auto-followups', async (request, reply) => {
    const { userId } = (request as any).user;
    const parsed = autoFollowupSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ code: 0, msg: parsed.error.issues[0]?.message ?? '参数错误' });
    }
    const { shopId, ...rules } = parsed.data;
    const saved = await prisma.$transaction(async (tx) => {
      if (typeof (tx as any).$queryRaw === 'function') {
        await tx.$queryRaw`SELECT id FROM "shops" WHERE id = ${shopId} FOR UPDATE`;
      }
      const shop = await tx.shop.findFirst({
        where: { id: shopId, userId, status: { not: 'DISABLED' } },
        select: { config: true },
      });
      if (!shop) return false;
      const prev = shop.config && typeof shop.config === 'object' && !Array.isArray(shop.config) ? shop.config : {};
      await tx.shop.update({
        where: { id: shopId },
        data: {
          config: {
            ...prev,
            chatAutoFollowups: { ...DEFAULT_CHAT_AUTO_FOLLOWUPS, ...rules, updatedAt: new Date().toISOString() },
          },
        },
      });
      return true;
    });
    if (!saved) return reply.status(404).send({ code: 0, msg: '店铺不存在' });
    return reply.send({ code: 1, msg: rules.enabled ? '已开启自动催单助手（单单限发 1 次）' : '已关闭自动催单助手' });
  });

  app.post('/auto-followups/run', async (request, reply) => {
    const { userId } = (request as any).user;
    const body = request.body as { shopId?: string; dryRun?: boolean };
    if (!body?.shopId) return reply.status(400).send({ code: 0, msg: '缺少 shopId' });
    const dryRun = body.dryRun !== false;
    const shop = await prisma.shop.findFirst({ where: { id: body.shopId, userId, status: { not: 'DISABLED' } } });
    if (!shop) return reply.status(404).send({ code: 0, msg: '店铺不存在' });

    const saved = (shop.config as any)?.chatAutoFollowups || {};
    const rules: ChatAutoFollowupRules = {
      ...DEFAULT_CHAT_AUTO_FOLLOWUPS,
      ...saved,
      enabled: dryRun ? true : Boolean(saved.enabled),
      templates: { ...DEFAULT_CHAT_AUTO_FOLLOWUPS.templates, ...(saved.templates || {}) },
    };

    const since = new Date(Date.now() - 14 * 24 * 3600 * 1000);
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
    const todayPrefix = new Date().toISOString().slice(0, 10);
    const sentTodayCount = logs.filter((l) => String(l?.sentAt || '').startsWith(todayPrefix)).length;

    const candidates = evaluateChatAutoFollowupCandidates({
      orders,
      rules,
      alreadySentKeys,
      sentTodayCount,
    });

    if (!dryRun && candidates.length > 0) {
      const nowIso = new Date().toISOString();
      const newEntries = candidates.map((c) => ({
        ...c,
        status: 'queued',
        sentAt: nowIso,
      }));
      const mergedLogs = [...newEntries, ...logs].slice(0, 500);
      await prisma.systemConfig.upsert({
        where: { key: chatFollowupLogKey(shop.id) },
        create: { key: chatFollowupLogKey(shop.id), value: JSON.stringify(mergedLogs) },
        update: { value: JSON.stringify(mergedLogs) },
      });
    }

    return reply.send({
      code: 1,
      msg: dryRun
        ? `演练检测完成：命中 ${candidates.length} 笔待提醒订单（今日已发 ${sentTodayCount}/${rules.maxDailyMessages}）`
        : `已记录并派发 ${candidates.length} 条幂等提醒`,
      data: { dryRun, sentTodayCount, candidateCount: candidates.length, candidates },
    });
  });
}
