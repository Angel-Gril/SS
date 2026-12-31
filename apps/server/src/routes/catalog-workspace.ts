
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { catalogId, catalogItemInput, catalogListQuery, catalogSnapshotImport, catalogSourceQuery, updateCatalogItem } from 'shared/catalog-workspace';
import { authenticate, type AuthContext } from '../lib/auth.js';
import {
  CatalogError, createCatalogProduct, importCatalogProduct, listCatalogProducts,
  listCatalogSourceShops, listCatalogSources, readCatalogProduct, updateCatalogProduct, projectCatalogItem,
} from '../services/catalog-workspace.js';

export function catalogActor(request: FastifyRequest) {
  return (request as FastifyRequest & { user: AuthContext & { tokenUse?: string } }).user;
}
export function isCatalogOwner(request: FastifyRequest) {
  const user = catalogActor(request);
  return user?.tokenUse === 'account_session' && Boolean(user.userId?.trim())
    && ['USER', 'ADMIN'].includes(user.role) && user.isSubAccount === false
    && user.actorUserId === user.userId && user.effectiveUserId === user.userId;
}
export function readCatalogId(request: FastifyRequest) {
  const parsed = catalogId.safeParse((request.params as { id?: string })?.id);
  if (!parsed.success) throw new CatalogError(400, '无效的资料编号');
  return parsed.data;
}

export async function catalogWorkspaceRoutes(app: FastifyInstance) {
  app.addHook('onRequest', async (_, reply) => { reply.header('Cache-Control', 'private, no-store'); });
  app.addHook('onRequest', authenticate);
  app.addHook('onRequest', async (request, reply) => {
    if (!isCatalogOwner(request)) return reply.status(403).send({ code: 0, msg: '请用 ERP 主账号登录后管理商品库' });
    const intended = request.headers['x-catalog-owner-id'];
    if (intended !== undefined && intended !== catalogActor(request).userId) {
      return reply.status(409).send({ code: 0, msg: '当前账号已切换，请重新打开商品库' });
    }
  });
  app.setErrorHandler((error: Error & { statusCode?: number }, _request, reply) => {
    if (error instanceof CatalogError) return reply.status(error.status).send({ code: 0, msg: error.message });
    const status = error.statusCode || 500;
    return reply.status(status).send({ code: 0, msg: status === 429 ? '请求频繁，请稍后重试' : status >= 500 ? '商品库暂时不可用' : '请求格式或大小不正确' });
  });
  const options = { bodyLimit: 256 * 1024, config: { rateLimit: { max: 60, timeWindow: '1 minute' } } };

  app.get('/', options, async request => {
    const query = catalogListQuery.safeParse(request.query);
    if (!query.success) throw new CatalogError(400, '请检查搜索或分页参数');
    return { code: 1, data: await listCatalogProducts(catalogActor(request).userId, query.data) };
  });
  for (const method of ['get', 'post'] as const) {
    app[method]('/market-read', options, async (request, reply) => {
      const ownerId = catalogActor(request).userId;
      if (Object.keys(request.query ?? {}).length || request.body !== undefined ||
          (method === 'post' && request.headers['x-catalog-owner-id'] !== ownerId)) {
        return reply.status(400).send({ code: 0, msg: '请核对主账号，刷新请求无需提交参数' });
      }
      try {
        const { marketRead } = await import('../services/market-read-sync.js');
        const data = await marketRead(ownerId, method === 'post');
        if (data) return { code: 1, data };
      } catch { /* Never log the local profile or transport error. */ }
      return reply.status(503).send({ code: 0, msg: '本机只读连接未启用或暂时不可用' });
    });
  }
  app.get('/source-shops', options, async request => {
    if (Object.keys(request.query ?? {}).length) throw new CatalogError(400, '不接受额外查询参数');
    return { code: 1, data: await listCatalogSourceShops(catalogActor(request).userId) };
  });
  app.get('/sources', options, async request => {
    const query = catalogSourceQuery.safeParse(request.query);
    if (!query.success) throw new CatalogError(400, '请选择有效的资料来源');
    return { code: 1, data: await listCatalogSources(catalogActor(request).userId, query.data) };
  });
  app.get('/:id', options, async request => {
    if (Object.keys(request.query ?? {}).length) throw new CatalogError(400, '不接受额外查询参数');
    return { code: 1, data: projectCatalogItem(await readCatalogProduct(catalogActor(request).userId, readCatalogId(request))) };
  });
  app.post('/', options, async (request, reply) => {
    const input = catalogItemInput.safeParse(request.body);
    if (!input.success || Object.keys(request.query ?? {}).length) throw new CatalogError(400, '请检查标题、商品资料或包装数据');
    const requestId = z.string().uuid().optional().safeParse(request.headers['x-catalog-request-id']);
    if (!requestId.success) throw new CatalogError(400, '商品建档编号无效');
    const result = await createCatalogProduct(catalogActor(request).userId, input.data, requestId.data);
    return reply.status(result.created ? 201 : 200).send({ code: 1, data: result.product });
  });
  app.post('/imports', options, async (request, reply) => {
    const input = catalogSnapshotImport.safeParse(request.body);
    if (!input.success || Object.keys(request.query ?? {}).length) throw new CatalogError(400, '请选择有效的资料来源');
    const result = await importCatalogProduct(catalogActor(request).userId, input.data);
    return reply.status(result.created ? 201 : 200).send({ code: 1, data: result.product, msg: result.created ? '已导入商品库' : '已导入过，保留现有商品资料' });
  });
  app.put('/:id', options, async request => {
    const parsed = updateCatalogItem.safeParse(request.body);
    if (!parsed.success || Object.keys(request.query ?? {}).length) throw new CatalogError(400, '请检查商品资料和版本');
    const { revision, ...input } = parsed.data;
    return { code: 1, data: await updateCatalogProduct(catalogActor(request).userId, readCatalogId(request), revision, input) };
  });
}
