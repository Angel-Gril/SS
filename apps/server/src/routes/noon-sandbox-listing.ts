import { createHash } from 'node:crypto';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { noonSandboxConfirmRequest, noonSandboxPreviewRequest } from 'shared/noon-sandbox-listing';
import { authenticate } from '../lib/auth.js';
import { CatalogError } from '../services/catalog-workspace.js';
import { NoonError } from '../services/noon-client.js';
import { defaultNoonSandboxListingService, type NoonSandboxListingService } from '../services/noon-sandbox-listing.js';
import { catalogActor, isCatalogOwner, readCatalogId } from './catalog-workspace.js';

function accountSession(request: FastifyRequest) {
  return (request.cookies as Record<string, string | undefined> | undefined)?.sserp_token;
}

type Options = { service?: NoonSandboxListingService; authenticateRequest?: typeof authenticate };
export async function noonSandboxListingRoutes(app: FastifyInstance, options: Options = {}) {
  const service = options.service ?? defaultNoonSandboxListingService();
  const access = (request: FastifyRequest) => ({
    ownerId: catalogActor(request).userId,
    sessionHash: createHash('sha256').update(accountSession(request)!).digest('hex'),
  });
  app.addHook('onRequest', async (_, reply) => { reply.header('Cache-Control', 'private, no-store'); });
  app.addHook('onRequest', options.authenticateRequest ?? authenticate);
  app.addHook('onRequest', async (request, reply) => {
    if (!isCatalogOwner(request) || !accountSession(request)) {
      return reply.status(403).send({ code: 0, msg: '请使用 ERP 主账号网页登录后进行 Noon 静态沙箱校验' });
    }
    if (Object.keys(request.query ?? {}).length) return reply.status(400).send({ code: 0, msg: '不接受额外查询参数' });
  });
  app.setErrorHandler((error: Error & { statusCode?: number }, _request, reply) => {
    if (error instanceof CatalogError || error instanceof NoonError) return reply.status(error.status).send({ code: 0, msg: error.message });
    const status = error.statusCode ?? 500;
    return reply.status(status).send({
      code: 0, msg: status === 429 ? '沙箱请求过于频繁，请稍后再试' : status < 500 ? '沙箱请求格式不正确' : '沙箱回执暂不可用，请查询原草稿版本',
    });
  });
  const read = { bodyLimit: 1024, config: { rateLimit: { max: 20, timeWindow: '1 minute' } } };
  const write = { bodyLimit: 1024, config: { rateLimit: { max: 4, timeWindow: '1 minute' } } };

  app.post('/:id/sandbox/preview', read, async request => {
    const input = noonSandboxPreviewRequest.safeParse(request.body);
    if (!input.success) throw new CatalogError(400, '请选择已保存的草稿版本');
    return { code: 1, data: await service.prepare(access(request), readCatalogId(request), input.data.revision) };
  });
  app.post('/:id/sandbox/confirm', write, async request => {
    const input = noonSandboxConfirmRequest.safeParse(request.body);
    if (!input.success) throw new CatalogError(400, '请先核对沙箱内容和临时用量，并明确确认');
    return { code: 1, data: await service.submit(access(request), readCatalogId(request), input.data) };
  });
  app.post('/:id/sandbox/result', read, async request => {
    const input = noonSandboxPreviewRequest.safeParse(request.body);
    if (!input.success) throw new CatalogError(400, '请选择已保存的草稿版本');
    return { code: 1, data: await service.result(access(request), readCatalogId(request), input.data.revision) };
  });
}
