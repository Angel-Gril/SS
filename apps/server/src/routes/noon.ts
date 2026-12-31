import type { FastifyInstance, FastifyRequest } from 'fastify';
import { noonRead } from 'shared/noon';
import { authenticate, type AuthContext } from '../lib/auth.js';
import { localNoonClient, noonStatus } from '../services/noon-config.js';
import { NoonError, runNoonRead } from '../services/noon-client.js';
import { previewNoonDrafts } from '../services/noon-drafts.js';

function owner(request: FastifyRequest) {
  return (request as FastifyRequest & { user: AuthContext & { tokenUse?: string } }).user;
}

export async function noonRoutes(app: FastifyInstance) {
  app.addHook('onRequest', async (_, reply) => { reply.header('Cache-Control', 'private, no-store'); });
  app.addHook('onRequest', authenticate);
  app.addHook('onRequest', async (request, reply) => {
    const user = owner(request);
    if (user?.tokenUse !== 'account_session' || !user.userId?.trim() || !['USER', 'ADMIN'].includes(user.role)
      || user.isSubAccount !== false || user.actorUserId !== user.userId || user.effectiveUserId !== user.userId) {
      return reply.status(403).send({ code: 0, msg: '请使用 ERP 主账号网页登录后访问 Noon' });
    }
    if (Object.keys(request.query ?? {}).length) return reply.status(400).send({ code: 0, msg: 'Noon 不接受额外查询参数' });
  });
  app.setErrorHandler((error: Error & { statusCode?: number }, _request, reply) => {
    if (error instanceof NoonError) return reply.status(error.status).send({ code: 0, msg: error.message });
    const status = error.statusCode ?? 500;
    return reply.status(status).send({ code: 0, msg: status === 429 ? '请求频繁，请稍后再试' : status >= 500 ? 'Noon 读取失败' : '请求格式或大小不正确' });
  });

  app.get('/status', async request => ({ code: 1, data: noonStatus(owner(request).userId) }));

  app.post('/drafts/preview', {
    bodyLimit: 128 * 1024, config: { rateLimit: { max: 20, timeWindow: '1 minute' } },
  }, async request => ({ code: 1, data: await previewNoonDrafts(owner(request).userId, request.body) }));

  app.post('/preview', {
    bodyLimit: 8192, config: { rateLimit: { max: 10, timeWindow: '1 minute' } },
  }, async (request, reply) => {
    const parsed = noonRead.safeParse(request.body);
    if (!parsed.success) return reply.status(400).send({ code: 0, msg: '请检查 Noon 查询条件' });
    const client = await localNoonClient(owner(request).userId, parsed.data.mode);
    return { code: 1, data: await runNoonRead(client, parsed.data) };
  });
}
