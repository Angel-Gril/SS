import type { FastifyInstance } from 'fastify';
import { takealotListingPreviewRequest } from 'shared/takealot-listing';
import { authenticate } from '../lib/auth.js';
import { CatalogError } from '../services/catalog-workspace.js';
import { prepareTakealotListing } from '../services/takealot-listing-preview.js';
import { catalogActor, isCatalogOwner } from './catalog-workspace.js';

export async function takealotListingPreviewRoutes(app: FastifyInstance) {
  app.post('/listing-preview', {
    bodyLimit: 48 * 1024,
    config: { rateLimit: { max: 30, timeWindow: '1 minute' } },
    onRequest: [authenticate, async (request, reply) => {
      if (!isCatalogOwner(request)) return reply.status(403).send({ code: 0, msg: '请使用 ERP 主账号核对刊登资料' });
      const intended = request.headers['x-catalog-owner-id'];
      if (!intended) return reply.status(400).send({ code: 0, msg: '缺少 ERP 账号确认，请刷新页面' });
      if (intended !== catalogActor(request).userId) {
        return reply.status(409).send({ code: 0, msg: '当前账号已切换，请重新选择商品' });
      }
    }],
    errorHandler(error, _request, reply) {
      if (error instanceof CatalogError) return reply.status(error.status).send({ code: 0, msg: error.message });
      const status = error.statusCode || 500;
      const msg = status === 429 ? '请求过于频繁，请稍后重试'
        : status >= 500 ? '暂时无法检查 Takealot 刊登资料，请稍后重试' : '请求格式或大小无效';
      return reply.status(status).send({ code: 0, msg });
    },
  }, async (request, reply) => {
    const input = takealotListingPreviewRequest.safeParse(request.body);
    request.body = undefined;
    if (!input.success || Object.keys(request.query ?? {}).length) {
      return reply.status(400).send({ code: 0, msg: '请核对所选商品、规格和输入资料。' });
    }
    return { code: 1, data: await prepareTakealotListing(catalogActor(request).userId, input.data) };
  });
}
