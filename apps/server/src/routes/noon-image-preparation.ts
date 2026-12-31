
import type { FastifyInstance, FastifyRequest } from 'fastify';
import {
  isNoonImageLoopbackHost, isNoonImageLoopbackOrigin, NOON_IMAGE_BODY_LIMIT,
} from 'shared/noon-image-preparation';
import { authenticate } from '../lib/auth.js';
import { isCatalogOwner } from './catalog-workspace.js';
import { NoonImagePreparationError, prepareNoonImage } from '../services/noon-image-preparation.js';

type RouteOptions = {
  authenticateRequest?: typeof authenticate;
  runtimeMode?: () => string | undefined;
};

const PROXY_HEADERS = ['forwarded', 'x-forwarded-for', 'x-forwarded-host', 'x-real-ip'];

function fromLocalBrowser(request: FastifyRequest) {
  if (PROXY_HEADERS.some(header => request.headers[header] !== undefined)) return false;
  if (!['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(request.raw.socket?.remoteAddress ?? '')) return false;
  const host = request.headers.host ?? '';
  // Use the raw Host and peer, so a forged forwarding header cannot grant loopback access.
  const hostname = /^(localhost|127\.0\.0\.1|\[::1\])(?::([1-9]\d{0,4}))?$/i.exec(host);
  if (!hostname || !isNoonImageLoopbackHost(hostname[1]!.toLowerCase()) || (hostname[2] && Number(hostname[2]) > 65535)) return false;
  const origin = request.headers.origin;
  return origin === undefined || isNoonImageLoopbackOrigin(origin);
}

export async function noonImagePreparationRoutes(app: FastifyInstance, options: RouteOptions = {}) {
  app.addHook('onRequest', async (_, reply) => { reply.header('Cache-Control', 'private, no-store'); });
  app.addHook('onRequest', async (request, reply) => {
    const runtime = options.runtimeMode?.() ?? process.env.RUNTIME_MODE;
    if (runtime !== 'local' || !fromLocalBrowser(request)) {
      return reply.status(403).send({ code: 0, msg: '本机图片处理只在本地 ERP 环境可用。' });
    }
  });
  app.addHook('onRequest', options.authenticateRequest ?? authenticate);
  app.addHook('onRequest', async (request, reply) => {
    if (!isCatalogOwner(request)) return reply.status(403).send({ code: 0, msg: '请使用 ERP 主账号登录后处理图片。' });
    if (Object.keys(request.query ?? {}).length) return reply.status(400).send({ code: 0, msg: '本机图片处理不接受图片链接或额外查询参数。' });
  });

  app.setErrorHandler((error: Error & { statusCode?: number }, _request, reply) => {
    if (error instanceof NoonImagePreparationError) return reply.status(error.status).send({ code: 0, msg: error.message });
    const status = error.statusCode ?? 500;
    const msg = status === 413 ? '单张原图不能超过 5 MiB。'
      : status === 429 ? '图片处理请求过于频繁，请稍后再试。'
        : status < 500 ? '图片请求格式不正确。' : '本机图片处理暂不可用。';
    return reply.status(status).send({ code: 0, msg });
  });

  app.post('/prepare', {
    bodyLimit: NOON_IMAGE_BODY_LIMIT,
    config: { rateLimit: { max: 24, timeWindow: '1 minute' } },
  }, async request => ({ code: 1, data: await prepareNoonImage(request.body) }));
}
