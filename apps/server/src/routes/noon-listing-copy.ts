
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { noonCopyGenerateRequest, noonCopyRequest, noonCopyResultRequest } from 'shared/noon-listing-copy';
import { authenticate } from '../lib/auth.js';
import { CatalogError } from '../services/catalog-workspace.js';
import { defaultNoonListingCopyService, type NoonListingCopyService } from '../services/noon-listing-copy.js';
import { catalogActor, isCatalogOwner, readCatalogId } from './catalog-workspace.js';

type Options = { service?: NoonListingCopyService; authenticateRequest?: typeof authenticate };
export async function noonListingCopyRoutes(app: FastifyInstance, options: Options = {}) {
  const service = options.service ?? defaultNoonListingCopyService();
  app.addHook('onRequest', async (_, reply) => { reply.header('Cache-Control', 'private, no-store'); });
  app.addHook('onRequest', options.authenticateRequest ?? authenticate);
  app.addHook('onRequest', async (request, reply) => {
    if (!isCatalogOwner(request)) return reply.status(403).send({ code: 0, msg: '请使用 ERP 主账号登录后准备 Noon 文案' });
    if (Object.keys(request.query ?? {}).length) return reply.status(400).send({ code: 0, msg: '不接受额外查询参数' });
  });
  app.setErrorHandler((error: Error & { statusCode?: number }, _request, reply) => {
    if (error instanceof CatalogError) return reply.status(error.status).send({ code: 0, msg: error.message });
    const status = error.statusCode ?? 500;
    return reply.status(status).send({
      code: 0, msg: status === 429 ? '文案请求过于频繁，请稍后再试' : status < 500 ? '文案请求格式不正确' : 'Noon 文案暂不可用',
    });
  });

  const read = { bodyLimit: 1024, config: { rateLimit: { max: 30, timeWindow: '1 minute' } } };
  const write = { bodyLimit: 1024, config: { rateLimit: { max: 6, timeWindow: '1 minute' } } };
  const owner = (request: FastifyRequest) => catalogActor(request).userId;

  app.post('/:id/copy/preview', read, async request => {
    const input = noonCopyRequest.safeParse(request.body);
    if (!input.success) throw new CatalogError(400, '请选择文案语言和已保存的草稿版本');
    return { code: 1, data: await service.preview(owner(request), readCatalogId(request), input.data) };
  });
  app.post('/:id/copy/generate', write, async request => {
    const input = noonCopyGenerateRequest.safeParse(request.body);
    if (!input.success) throw new CatalogError(400, '请先核对文案输入并确认本次请求');
    return { code: 1, data: await service.generate(owner(request), readCatalogId(request), input.data) };
  });
  app.post('/:id/copy/result', read, async request => {
    const input = noonCopyResultRequest.safeParse(request.body);
    if (!input.success) throw new CatalogError(400, '请先准备已保存草稿的文案输入');
    return { code: 1, data: await service.result(owner(request), readCatalogId(request), input.data) };
  });
}
