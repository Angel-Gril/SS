import type { FastifyInstance, FastifyRequest } from 'fastify';
import { authenticate } from '../lib/auth.js';
import { catalogActor, isCatalogOwner } from './catalog-workspace.js';
import {
  applyManagedLink, changeManagedSettings, listManagedConnections, managedConnectionId, managedIntent, managedLink, managedSettings,
  readManagedDetail, readManagedReceipt, requestManagedRead,
} from '../services/managed-market.js';
import { ManagedMarketFailure } from '../services/managed-market-vault.js';

function connectionId(request: FastifyRequest) {
  const parsed = managedConnectionId.safeParse((request.params as { id: unknown }).id);
  if (!parsed.success) throw new ManagedMarketFailure(400, '连接编号无效');
  return parsed.data;
}

export async function managedMarketRoutes(app: FastifyInstance) {
  app.addHook('onRequest', async (_, reply) => { reply.header('Cache-Control', 'private, no-store'); });
  app.addHook('onRequest', authenticate);
  app.addHook('onRequest', async (request, reply) => {
    if (!isCatalogOwner(request)) return reply.status(403).send({ code: 0, msg: '请使用 ERP 网页主账号管理店铺连接' });
    const expected = request.headers['x-catalog-owner-id'];
    if (!expected || Object.keys(request.query ?? {}).length) return reply.status(400).send({ code: 0, msg: '请确认当前账号，不接受额外查询参数' });
    if (expected !== catalogActor(request).userId) return reply.status(409).send({ code: 0, msg: '账号已切换，请刷新页面' });
  });
  app.setErrorHandler((error: Error & { statusCode?: number }, _request, reply) => {
    if (error instanceof ManagedMarketFailure) return reply.status(error.status).send({ code: 0, msg: error.message });
    const status = error.statusCode && [400, 413, 415, 429].includes(error.statusCode) ? error.statusCode : 503;
    return reply.status(status).send({ code: 0, msg: status === 503 ? '店铺连接服务暂不可用' : '请检查请求参数和操作频率' });
  });
  const read = { config: { rateLimit: { max: 60, timeWindow: '1 minute' } } };
  const write = { bodyLimit: 1024, config: { rateLimit: { max: 15, timeWindow: '1 minute' } } };
  app.get('/connections', read, async request =>
    ({ code: 1, data: await listManagedConnections(catalogActor(request).userId) }));
  app.get('/connections/:id', read, async request =>
    ({ code: 1, data: await readManagedDetail(catalogActor(request).userId, connectionId(request)) }));
  app.get('/connections/:id/receipts/:requestId', read, async request => {
    const parsed = managedConnectionId.safeParse((request.params as { requestId: unknown }).requestId);
    if (!parsed.success) throw new ManagedMarketFailure(400, '读取回执编号无效');
    return { code: 1, data: await readManagedReceipt(catalogActor(request).userId, connectionId(request), parsed.data) };
  });
  app.post('/connections/:id/read', write, async request => {
    const input = managedIntent.safeParse(request.body);
    if (!input.success) throw new ManagedMarketFailure(400, '请确认当前连接版本与请求编号');
    return { code: 1, data: await requestManagedRead(catalogActor(request).userId, connectionId(request),
      input.data.revision, input.data.requestId) };
  });
  app.post('/connections/:id/links', { ...write, bodyLimit: 4096 }, async request => {
    const input = managedLink.safeParse(request.body);
    if (!input.success) throw new ManagedMarketFailure(400, '请确认快照以及商品库规格');
    return { code: 1, data: await applyManagedLink(catalogActor(request).userId, connectionId(request), input.data) };
  });
  app.post('/connections/:id/settings', write, async request => {
    const input = managedSettings.safeParse(request.body);
    if (!input.success) throw new ManagedMarketFailure(400, '连接设置或间隔不符合要求');
    return { code: 1, data: await changeManagedSettings(catalogActor(request).userId, connectionId(request), input.data) };
  });
}
