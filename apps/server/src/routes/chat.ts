import type { FastifyInstance } from 'fastify';
import { authenticate } from '../lib/auth.js';
import { prisma } from '../lib/prisma.js';
import { decrypt } from '../lib/crypto.js';
import { OzonClient } from '../services/ozon-client.js';
import { projectOzonChatMessage } from '../services/ozon-chat.js';
import { getConfig } from '../config/system-config-schema.js';
import { generateAiText } from '../services/ai-text.js';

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
}
