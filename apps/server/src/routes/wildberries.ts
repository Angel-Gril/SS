import type { FastifyInstance } from 'fastify';
import { authenticate, type AuthContext } from '../lib/auth.js';
import { previewWildberries, WildberriesError } from '../services/wildberries-client.js';

export async function wildberriesRoutes(app: FastifyInstance): Promise<void> {
  app.addHook('onRequest', async (_request, reply) => {
    reply.header('Cache-Control', 'private, no-store');
  });
  // Never expose parser messages, which may include part of the credential.
  app.setErrorHandler((error: Error & { statusCode?: number }, _request, reply) => {
    const status = error.statusCode ?? 500;
    const msg = status === 429 ? '请求过于频繁，请稍后再试。' : status >= 500 ? 'WB 预览暂不可用。' : 'WB 请求格式或大小无效。';
    return reply.status(status).send({ code: 0, msg });
  });
  app.post('/preview', {
    preHandler: authenticate,
    bodyLimit: 16 * 1024,
    config: { rateLimit: { max: 12, timeWindow: '1 minute' } },
  }, async (request, reply) => {
    const user = (request as typeof request & { user?: AuthContext & { tokenUse?: string } }).user;
    if (user?.tokenUse !== 'account_session' || !user.effectiveUserId?.trim() || !['USER', 'ADMIN'].includes(user.role)) {
      return reply.status(403).send({ code: 0, msg: '请使用可管理店铺的网页登录会话。' });
    }
    const body = request.body;
    request.body = undefined;
    const type = request.headers['content-type']?.split(';', 1)[0]?.trim().toLowerCase();
    if (type !== 'application/json') {
      return reply.status(415).send({ code: 0, msg: 'WB 预览仅接受 JSON 请求。' });
    }
    if (Object.keys(request.query ?? {}).length) {
      return reply.status(400).send({ code: 0, msg: 'WB 预览不接受额外查询参数。' });
    }
    try {
      const data = await previewWildberries(body, { tenant: user.effectiveUserId, actor: user.actorUserId || user.userId });
      return reply.send({ code: 1, msg: 'ok', data });
    } catch (error) {
      if (!(error instanceof WildberriesError)) return reply.status(502).send({ code: 0, msg: 'WB 预览暂不可用。' });
      if (error.retryAfter) reply.header('Retry-After', error.retryAfter);
      return reply.status(error.status).send({ code: 0, msg: error.message });
    }
  });
}
