import type { FastifyInstance, FastifyRequest } from 'fastify';
import { authenticate, extractToken, requireRole, type AuthContext } from '../lib/auth.js';
import { previewTakealot, takealotInput, TakealotError } from '../services/takealot.js';

export async function takealotRoutes(app: FastifyInstance) {
  app.addHook('onRequest', async (_, reply) => { reply.header('Cache-Control', 'no-store'); });
  app.post('/preview', {
    bodyLimit: 8_192,
    config: { rateLimit: { max: 12, timeWindow: '1 minute' } },
    errorHandler(error, _request, reply) {
      const status = error.statusCode ?? 500;
      return reply.status(status).send({ code: 0, msg: status === 429 ? '请求频繁，请稍后重试' : 'Takealot 请求失败，请检查输入' });
    },
    onRequest: [authenticate, requireRole('USER', 'ADMIN')],
  }, async (request, reply) => {
    const user = (request as FastifyRequest & { user: AuthContext & { tokenUse?: string } }).user;
    const session = extractToken(request);
    if (!session || user.tokenUse !== 'account_session' || !user.effectiveUserId || !user.actorUserId) {
      return reply.status(403).send({ code: 0, msg: '请使用网页登录会话访问 Takealot' });
    }
    const input = takealotInput.safeParse(request.body);
    request.body = undefined;
    if (!input.success || Object.keys(request.query ?? {}).length) return reply.status(400).send({ code: 0, msg: 'Takealot 请求参数无效' });
    try {
      const data = await previewTakealot(input.data, {
        owner: user.effectiveUserId, actor: user.actorUserId, session,
      });
      return reply.send({ code: 1, data });
    } catch (error) {
      const failure = error instanceof TakealotError ? error : new TakealotError(
        error instanceof Error && error.name === 'TimeoutError' ? 'TAKEALOT_TIMEOUT' : 'TAKEALOT_UNAVAILABLE',
      );
      return reply.status(failure.status).send({ code: 0, errorCode: failure.code, msg: failure.message });
    }
  });
}
