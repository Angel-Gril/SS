import type { FastifyInstance, FastifyRequest } from 'fastify';
import { noonRead } from 'shared/noon';
import { noonBatchLookup } from 'shared/noon-batch-reads';
import { noonStockAdjustmentInput } from 'shared/noon-stock-adjustment';
import { previewNoonStockAdjustment } from '../services/noon-stock-adjustment.js';
import { catalogListQuery } from 'shared/catalog-workspace';
import { createNoonListing, createNoonListingBatch, rememberNoonCategory, requestNoonPlan, updateNoonListing } from 'shared/noon-listing';
import { CatalogError } from '../services/catalog-workspace.js';
import { readCatalogId, isCatalogOwner } from './catalog-workspace.js';
import { editNoonListing, getNoonListing, insertNoonListing, listNoonListings, previewStoredNoonListing } from '../services/noon-listing-store.js';
import { authenticate, type AuthContext } from '../lib/auth.js';
import { localNoonClient, noonStatus } from '../services/noon-config.js';
import { NoonError, runNoonRead } from '../services/noon-client.js';
import { previewNoonDrafts } from '../services/noon-drafts.js';
import { getNoonMapping, rememberNoonMapping } from '../services/noon-category-mapping.js';
import { createNoonDraftsBatch, listNoonListingBatches } from '../services/noon-listing-batch.js';

function owner(request: FastifyRequest) {
  return (request as FastifyRequest & { user: AuthContext & { tokenUse?: string } }).user;
}

export async function noonRoutes(app: FastifyInstance) {
  app.addHook('onRequest', async (_, reply) => { reply.header('Cache-Control', 'private, no-store'); });
  app.addHook('onRequest', authenticate);
  app.addHook('onRequest', async (request, reply) => {
    if (!isCatalogOwner(request)) {
      return reply.status(403).send({ code: 0, msg: '请使用 ERP 主账号网页登录后访问 Noon' });
    }
    const intendedOwner = request.headers['x-catalog-owner-id'];
    if (intendedOwner !== undefined && intendedOwner !== owner(request).userId) {
      return reply.status(409).send({ code: 0, msg: 'ERP 账号已切换，请重新选择商品' });
    }
    if (!(request.method === 'GET' && request.routeOptions.url === '/api/noon/listings') && Object.keys(request.query ?? {}).length) return reply.status(400).send({ code: 0, msg: 'Noon 不接受额外查询参数' });
  });
  app.setErrorHandler((error: Error & { statusCode?: number }, _request, reply) => {
    if (error instanceof NoonError || error instanceof CatalogError) return reply.status(error.status).send({ code: 0, msg: error.message });
    const status = error.statusCode ?? 500;
    return reply.status(status).send({ code: 0, msg: status === 429 ? '请求频繁，请稍后再试' : status >= 500 ? 'Noon 读取失败' : '请求格式或大小不正确' });
  });

  app.get('/status', async request => ({ code: 1, data: noonStatus(owner(request).userId) }));

  app.post('/drafts/preview', {
    bodyLimit: 128 * 1024, config: { rateLimit: { max: 20, timeWindow: '1 minute' } },
  }, async request => ({ code: 1, data: await previewNoonDrafts(owner(request).userId, request.body) }));

  const listingOptions = { bodyLimit: 160 * 1024, config: { rateLimit: { max: 30, timeWindow: '1 minute' } } };
  app.get('/listings', listingOptions, async request => {
    const query = catalogListQuery.safeParse(request.query);
    if (!query.success) throw new CatalogError(400, '请检查搜索或分页参数');
    return { code: 1, data: await listNoonListings(owner(request).userId, query.data) };
  });
  app.get('/listings/:id', listingOptions, async request => ({ code: 1, data: await getNoonListing(owner(request).userId, readCatalogId(request)) }));
  app.post('/listings', listingOptions, async (request, reply) => {
    const parsed = createNoonListing.safeParse(request.body);
    if (!parsed.success) throw new CatalogError(400, '请选择商品及销售站点');
    const { productId, sourceRevision, market } = parsed.data;
    return reply.status(201).send({ code: 1, data: await insertNoonListing(owner(request).userId, productId, sourceRevision, market) });
  });
  app.get('/listings/batch', listingOptions, async request => ({
    code: 1, data: await listNoonListingBatches(owner(request).userId),
  }));
  app.post('/listings/batch', {
    bodyLimit: 8192, config: { rateLimit: { max: 6, timeWindow: '1 minute' } },
  }, async (request, reply) => {
    const parsed = createNoonListingBatch.safeParse(request.body);
    if (!parsed.success) throw new CatalogError(400, '请检查目标站点和所选商品，每批最多 20 件');
    const batch = await createNoonDraftsBatch(owner(request).userId, parsed.data);
    return reply.status(batch.created ? 201 : 200).send({ code: 1, data: batch });
  });
  app.put('/listings/:id', listingOptions, async request => {
    const parsed = updateNoonListing.safeParse(request.body);
    if (!parsed.success) throw new CatalogError(400, '请检查刊登资料的格式和长度');
    return { code: 1, data: await editNoonListing(owner(request).userId, readCatalogId(request), parsed.data.revision, parsed.data.input) };
  });
  app.get('/listings/:id/category-mapping', listingOptions, async request => ({
    code: 1, data: await getNoonMapping(owner(request).userId, readCatalogId(request)),
  }));
  app.post('/listings/:id/category-mapping', {
    bodyLimit: 1024, config: { rateLimit: { max: 6, timeWindow: '1 minute' } },
  }, async request => {
    const parsed = rememberNoonCategory.safeParse(request.body);
    if (!parsed.success) throw new CatalogError(400, '请在保存草稿后确认类目映射');
    return { code: 1, data: await rememberNoonMapping(owner(request).userId, readCatalogId(request), parsed.data.revision) };
  });
  app.post('/listings/:id/plan', {
    bodyLimit: 1024, config: { rateLimit: { max: 10, timeWindow: '1 minute' } },
  }, async request => {
    const parsed = requestNoonPlan.safeParse(request.body);
    if (!parsed.success) throw new CatalogError(400, '请检查预检参数');
    return { code: 1, data: await previewStoredNoonListing(owner(request).userId, readCatalogId(request), parsed.data.revision, parsed.data.checkOfficial) };
  });

  app.post('/batch-read', {
    bodyLimit: 24 * 1024, config: { rateLimit: { max: 10, timeWindow: '1 minute' } },
  }, async request => {
    const parsed = noonBatchLookup.safeParse(request.body);
    if (!parsed.success) throw new CatalogError(400, '请提供 1 至 20 个不同的卖家 SKU 和明确的站点或仓库');
    const client = await localNoonClient(owner(request).userId, parsed.data.mode);
    return { code: 1, data: await client.readListingBatch(parsed.data) };
  });

  app.post('/stock-adjustment/preview', {
    bodyLimit: 2048, config: { rateLimit: { max: 8, timeWindow: '1 minute' } },
  }, async request => {
    const parsed = noonStockAdjustmentInput.safeParse(request.body);
    if (!parsed.success || noonStatus(owner(request).userId).mode !== 'live-readonly') {
      throw new CatalogError(400, '库存差异预检需要正式只读连接和明确的 SKU、仓库及数量');
    }
    const client = await localNoonClient(owner(request).userId, 'live-readonly');
    return { code: 1, data: await previewNoonStockAdjustment(client, parsed.data) };
  });

  app.post('/preview', {
    bodyLimit: 8192, config: { rateLimit: { max: 10, timeWindow: '1 minute' } },
  }, async (request, reply) => {
    const parsed = noonRead.safeParse(request.body);
    if (!parsed.success) return reply.status(400).send({ code: 0, msg: '请检查 Noon 查询条件' });
    const client = await localNoonClient(owner(request).userId, parsed.data.mode);
    return { code: 1, data: await runNoonRead(client, parsed.data) };
  });
}
