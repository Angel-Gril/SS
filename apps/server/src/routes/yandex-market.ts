import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { createHash, randomUUID } from 'node:crypto';
import { z } from 'zod';
import { authenticate } from '../lib/auth.js';
import { catalogId } from 'shared/catalog-workspace';
import { yandexLibraryPreviewRequest } from 'shared/yandex-catalog-preview';
import { catalogActor, isCatalogOwner } from './catalog-workspace.js';
import { CatalogError } from '../services/catalog-workspace.js';
import { previewYandexLibraryProduct } from '../services/yandex-catalog-preview.js';
import { decrypt } from '../lib/crypto.js';
import { prisma } from '../lib/prisma.js';
import { YandexMarketApiError, YandexMarketClient, type YandexMarketCampaign } from '../services/yandex-market-client.js';
import { prepareYandexDrafts, readYandexBusiness, readYandexShopContext, readYandexWarehouses, yandexDraftTarget, yandexUpdateAccepted } from '../services/yandex-market-catalog.js';
import { yandexPage, yandexLeafCategories } from '../services/yandex-market-contract.js';
import { yandexOrderCommand } from '../services/yandex-order-contract.js';
import { readYandexDiagnostics, yandexDiagnosticFailure } from '../services/yandex-market-diagnostics.js';

const shopIdSchema = z.string().min(1).max(100);
const draftPreviewSchema = z.object({ sourceShopId: z.string().min(1).max(100), productIds: z.array(z.string().min(1).max(100)).min(1).max(50).refine(ids => new Set(ids).size === ids.length), targets: z.array(yandexDraftTarget).max(50).default([]) }).strict();
const publishSchema = draftPreviewSchema.extend({ confirm: z.literal(true), idempotencyKey: z.string().trim().min(16).max(200), expectedDraftHash: z.string().regex(/^[a-f0-9]{64}$/u) }).strict();

async function lookupYandexShop(request: FastifyRequest, reply: FastifyReply) {
  const auth = (request as any).user as { tokenUse?: string } | undefined;
  if (!auth || auth.tokenUse !== 'account_session') {
    await reply.status(403).send({ code: 0, msg: '仅允许网页登录会话访问 Yandex Market 店铺' });
    return null;
  }
  const userId = String((request as any).user?.userId || '').trim();
  const shopId = shopIdSchema.parse((request.params as { shopId?: unknown }).shopId);
  const shop = await prisma.shop.findFirst({ where: { id: shopId, userId, platform: 'YANDEX', status: { not: 'DISABLED' } } });
  if (!shop) {
    await reply.status(404).send({ code: 0, msg: 'Yandex Market 店铺不存在' });
    return null;
  }
  return shop;
}

async function ownedYandexShop(request: FastifyRequest, reply: FastifyReply) {
  const shop = await lookupYandexShop(request, reply);
  if (!shop) return null;
  if (!shop.apiKeyEncrypted) {
    await reply.status(400).send({ code: 0, msg: 'Yandex Market Api-Key 未配置' });
    return null;
  }
  return { shop, client: new YandexMarketClient({ apiKey: decrypt(shop.apiKeyEncrypted) }) };
}

function canManageYandexProducts(request: FastifyRequest, reply: FastifyReply) {
  reply.header('Cache-Control', 'no-store');
  const auth = (request as FastifyRequest & { user?: { role: string; userId: string } }).user;
  if (auth?.userId?.trim() && ['USER', 'ADMIN'].includes(auth.role)) return true;
  void reply.status(403).send({ code: 0, msg: '请使用具有店铺管理权限的账号' });
  return false;
}

export async function yandexMarketRoutes(app: FastifyInstance): Promise<void> {
  app.addHook('preHandler', authenticate);
  const productReadFailure = (reply: FastifyReply, error: unknown) => {
    if (error instanceof YandexMarketApiError && [401, 403].includes(error.status)) {
      return reply.status(409).send({
        code: 0, meta: { notDispatched: true }, msg: 'Yandex 店铺授权不可用，请核对 Api-Key 或店铺权限',
      });
    }
    return failure(reply, error);
  };
  const failure = (reply: FastifyReply, error: unknown) => {
    const status = error instanceof z.ZodError ? 400 : error instanceof YandexMarketApiError
      ? (error.status >= 400 && error.status < 500 ? error.status : 502) : 409;
    return reply.status(status).send({ code: 0, meta: { notDispatched: true }, msg: error instanceof z.ZodError ? 'Yandex 请求参数或返回格式无效' : error instanceof Error ? error.message : 'Yandex 读取失败' });
  };

  const orderInput = (request: FastifyRequest) => ({ ownerUserId: String((request as any).user.userId),
    orderId: shopIdSchema.parse((request.params as { orderId: string }).orderId) });
  app.get('/:shopId/orders/:orderId/workbench', { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } }, async (request, reply) => {
    const context = await ownedYandexShop(request, reply); if (!context) return;
    try {
      const { readYandexOrderContext } = await import('../services/yandex-order-operations.js');
      const input = { ...context, ...orderInput(request) }; const result = await readYandexOrderContext(input);
      const { readYandexPendingOrderCommand } = await import('../services/yandex-order-operations.js');
      return reply.send({ code: 1, data: { order: result.order, actions: result.actions, pendingCommand: await readYandexPendingOrderCommand(input) } });
    } catch (e) { return failure(reply, e); }
  });
  app.post('/:shopId/orders/:orderId/commands', { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (request, reply) => {
    const context = await ownedYandexShop(request, reply); if (!context) return;
    const parsed = yandexOrderCommand.safeParse(request.body);
    if (!parsed.success) return reply.status(400).send({ code: 0, meta: { notDispatched: true }, msg: parsed.error.issues[0]?.message || '订单操作参数无效' });
    try {
      const { executeYandexOrderOperation } = await import('../services/yandex-order-operations.js');
      const result = await executeYandexOrderOperation({ ...context, ...orderInput(request), actorUserId: String((request as any).user.actorUserId || (request as any).user.userId), body: parsed.data });
      return reply.send({ code: ['SUCCEEDED', 'SUBMITTING'].includes(result.state) ? 1 : 0, data: result,
        msg: result.state === 'SUCCEEDED' ? 'Yandex 操作完成，请同步最新订单' : result.state === 'REJECTED' ? 'Yandex 拒绝本次操作' : '平台结果处理中或未确认，请核对原请求' });
    } catch (e) {
      // Conservatively retain the browser's command if an existing reservation cannot be resolved.
      return reply.status(409).send({ code: 0, ...((e as { notDispatched?: boolean })?.notDispatched === true ? { meta: { notDispatched: true } } : {}), msg: e instanceof Error ? e.message : '订单操作暂不可用' });
    }
  });
  app.get('/:shopId/orders/:orderId/label', { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (request, reply) => {
    const context = await ownedYandexShop(request, reply); if (!context) return;
    try {
      const { readYandexOrderContext } = await import('../services/yandex-order-operations.js');
      const result = await readYandexOrderContext({ ...context, ...orderInput(request) });
      if (!result.actions.label) return reply.status(409).send({ code: 0, msg: '此模式或当前订单装箱状态不支持面单，请先完整装箱并刷新' });
      const format = z.enum(['A4', 'A7', 'A9', 'A9_HORIZONTALLY']).parse((request.query as { format?: string }).format ?? 'A7');
      const bytes = await context.client.getOrderLabel(context.shop.clientId!, result.nativeOrderId, format);
      if ((request.query as { encoding?: string }).encoding === 'base64') return reply.header('Cache-Control', 'no-store').send({ code: 1, data: { base64: Buffer.from(bytes).toString('base64'), contentType: 'application/pdf', filename: `yandex-${result.nativeOrderId}-${format}.pdf` } });
      return reply.type('application/pdf').header('Cache-Control', 'no-store').header('X-Content-Type-Options', 'nosniff')
        .header('Content-Disposition', `inline; filename="yandex-${result.nativeOrderId}-${format}.pdf"`).send(Buffer.from(bytes));
    } catch (e) { return failure(reply, e); }
  });
  app.get('/:shopId/logistics', { config: { rateLimit: { max: 5, timeWindow: '1 minute' } } }, async (request, reply) => {
    const context = await ownedYandexShop(request, reply); if (!context) return;
    try {
      const { businessId, campaign } = await readYandexShopContext(context.shop, context.client);
      const { settings, warehouses } = await readYandexWarehouses(context.client, businessId, campaign.id);
      let services: { id: number; name: string }[] = []; let servicesUnavailable = false;
      try { services = await context.client.getDeliveryServices(); } catch { servicesUnavailable = true; }
      return reply.send({ code: 1, data: { warehouses, settings, services, servicesUnavailable, placementType: campaign.placementType, apiAvailability: campaign.apiAvailability } });
    } catch (e) { return failure(reply, e); }
  });

  const shipmentInput = (request: FastifyRequest) => ({ ownerUserId: String((request as any).user.userId),
    shipmentId: shopIdSchema.parse((request.params as { shipmentId: string }).shipmentId) });
  app.get('/:shopId/shipments', { config: { rateLimit: { max: 5, timeWindow: '1 minute' } } }, async (request, reply) => {
    const context = await ownedYandexShop(request, reply); if (!context) return;
    try {
      const { readYandexShipments } = await import('../services/yandex-shipment-operations.js');
      const result = await readYandexShipments({ ...context, ownerUserId: String((request as any).user.userId), range: request.query });
      return reply.send({ code: 1, data: { shipments: result.shipments, nextPageToken: null } });
    } catch (error) { return failure(reply, error); }
  });
  app.get('/:shopId/shipments/:shipmentId', { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (request, reply) => {
    const context = await ownedYandexShop(request, reply); if (!context) return;
    try {
      const input = { ...context, ...shipmentInput(request) };
      const { readYandexShipmentContext, readYandexPendingShipmentCommand } = await import('../services/yandex-shipment-operations.js');
      const detail = (await readYandexShipmentContext(input)).shipment;
      return reply.send({ code: 1, data: { ...detail, pendingCommand: await readYandexPendingShipmentCommand(input) } });
    } catch (error) { return failure(reply, error); }
  });
  app.post('/:shopId/shipments/:shipmentId/confirm', { config: { rateLimit: { max: 5, timeWindow: '1 minute' } } }, async (request, reply) => {
    const context = await ownedYandexShop(request, reply); if (!context) return;
    try {
      const { executeYandexShipmentConfirmation } = await import('../services/yandex-shipment-operations.js');
      const result = await executeYandexShipmentConfirmation({ ...context, ...shipmentInput(request), actorUserId: String((request as any).user.actorUserId || (request as any).user.userId), body: request.body });
      return reply.send({ code: ['SUCCEEDED', 'SUBMITTING'].includes(result.state) ? 1 : 0, data: result,
        msg: result.state === 'SUCCEEDED' ? 'Yandex已确认交接，请同步最新订单' : result.state === 'REJECTED' ? 'Yandex拒绝本次交接' : '交接结果处理中或未知，请核对原请求' });
    } catch (error) {
      return reply.status(error instanceof z.ZodError ? 400 : 409).send({ code: 0,
        ...((error instanceof z.ZodError || (error as { notDispatched?: boolean })?.notDispatched === true) ? { meta: { notDispatched: true } } : {}),
        msg: error instanceof z.ZodError ? '交接请求参数无效' : error instanceof Error ? error.message : '交接暂不可用' });
    }
  });
  app.get('/:shopId/shipments/:shipmentId/document', { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (request, reply) => {
    const context = await ownedYandexShop(request, reply); if (!context) return;
    try {
      const { readYandexShipmentDocument } = await import('../services/yandex-shipment-operations.js');
      const { yandexShipmentDocumentType } = await import('../services/yandex-shipment-contract.js');
      const type = yandexShipmentDocumentType.parse((request.query as { type?: string }).type ?? 'ACT');
      const input = shipmentInput(request);
      const bytes = await readYandexShipmentDocument({ ...context, ...input, documentType: type });
      const excel = ['DISCREPANCY_ACT', 'TRANSPORTATION_WAYBILL'].includes(type);
      const contentType = excel ? 'application/vnd.ms-excel' : 'application/pdf';
      const filename = `yandex-shipment-${input.shipmentId}-${type}.${excel ? 'xlsx' : 'pdf'}`;
      if ((request.query as { encoding?: string }).encoding === 'base64') return reply.header('Cache-Control', 'no-store').send({ code: 1, data: { base64: Buffer.from(bytes).toString('base64'), contentType, filename } });
      return reply.type(contentType).header('Cache-Control', 'no-store').header('X-Content-Type-Options', 'nosniff').header('Content-Disposition', `${excel ? 'attachment' : 'inline'}; filename="${filename}"`).send(Buffer.from(bytes));
    } catch (error) { return failure(reply, error); }
  });
  app.post('/:shopId/product-price-preview', { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (request, reply) => {
    if (!canManageYandexProducts(request, reply)) return;
    const context = await ownedYandexShop(request, reply); if (!context) return;
    try {
      const { prepareYandexProductPricePreview } = await import('../services/yandex-product-operations.js');
      return reply.send({ code: 1, data: await prepareYandexProductPricePreview({ shop: context.shop, client: context.client, ownerUserId: String((request as any).user.userId), body: request.body }) });
    } catch (error) { return productReadFailure(reply, error); }
  });

  app.post('/:shopId/sync-products', { config: { rateLimit: { max: 3, timeWindow: '1 minute' } } }, async (request, reply) => {
    const context = await ownedYandexShop(request, reply); if (!context) return;
    try {
      await readYandexBusiness(context.shop, context.client);
      const { addProductSyncJob } = await import('../workers/product-sync.js');
      const job = await addProductSyncJob(context.shop.id);
      return reply.send({ code: 1, msg: 'Yandex 商品、价格和库存读取任务已创建', data: job });
    } catch (error) { return failure(reply, error); }
  });
  app.get('/:shopId/sync-jobs/:jobId', async (request, reply) => {
    const context = await ownedYandexShop(request, reply); if (!context) return;
    const jobId = shopIdSchema.parse((request.params as { jobId: string }).jobId);
    const job = await prisma.syncJob.findFirst({ where: { id: jobId, shopId: context.shop.id, type: 'PRODUCT_PULL' }, select: { id: true, status: true, result: true, errorMessage: true } });
    return job ? reply.send({ code: 1, data: job }) : reply.status(404).send({ code: 0, msg: '同步任务不存在' });
  });
  app.get('/:shopId/product-context', async (request, reply) => {
    const context = await ownedYandexShop(request, reply); if (!context) return;
    try {
      const businessId = await readYandexBusiness(context.shop, context.client);
      const { settings, warehouses } = await readYandexWarehouses(context.client, businessId, context.shop.clientId!);
      return reply.send({ code: 1, data: { businessId, ...settings, warehouses } });
    } catch (error) { return productReadFailure(reply, error); }
  });
  app.post('/:shopId/sync-orders', { config: { rateLimit: { max: 3, timeWindow: '1 minute' } } }, async (request, reply) => {
    const context = await ownedYandexShop(request, reply); if (!context) return;
    const body = z.object({ since: z.string().datetime({ offset: true }).optional() }).strict().safeParse(request.body ?? {});
    if (!body.success) return reply.status(400).send({ code: 0, meta: { notDispatched: true }, msg: '订单同步时间参数无效' });
    try {
      const { addOrderSyncJob } = await import('../workers/order-sync.js');
      const job = await addOrderSyncJob(context.shop.id, body.data.since, { trigger: 'manual' });
      return reply.send({ code: 1, msg: 'Yandex 订单同步任务已创建', data: job });
    } catch (error) { return failure(reply, error); }
  });
  app.get('/:shopId/sync-order-jobs/:jobId', async (request, reply) => {
    const context = await ownedYandexShop(request, reply); if (!context) return;
    const jobId = shopIdSchema.parse((request.params as { jobId: string }).jobId);
    const job = await prisma.syncJob.findFirst({ where: { id: jobId, shopId: context.shop.id, type: 'ORDER_PULL' }, select: { id: true, status: true, result: true, errorMessage: true } });
    return job ? reply.send({ code: 1, data: job }) : reply.status(404).send({ code: 0, msg: '订单同步任务不存在' });
  });
  app.get('/:shopId/product-operations/pending', { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } }, async (request, reply) => {
    if (!canManageYandexProducts(request, reply)) return;
    const parsed = z.object({ after: z.string().uuid().optional() }).strict().safeParse(request.query);
    if (!parsed.success) return reply.status(400).send({ code: 0, msg: '无效的待核对操作分页参数' });
    const shop = await lookupYandexShop(request, reply); if (!shop) return;
    const { readPendingYandexProductPage } = await import('../services/yandex-product-operations.js');
    const page = await readPendingYandexProductPage({ shop, ownerUserId: shop.userId, after: parsed.data.after });
    if (!page) return reply.status(400).send({ code: 0, msg: '分页位置不可用，请从第一页重新读取' });
    return reply.send({ code: 1, data: page.rows, meta: { nextCursor: page.nextCursor } });
  });
  app.post('/:shopId/product-operations/:operationId/reconcile', { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (request, reply) => {
    if (!canManageYandexProducts(request, reply)) return;
    const context = await ownedYandexShop(request, reply); if (!context) return;
    const id = z.string().uuid().safeParse((request.params as { operationId: string }).operationId);
    if (!id.success || Object.keys(request.query ?? {}).length || !z.object({}).strict().safeParse(request.body ?? {}).success) return reply.status(400).send({ code: 0, msg: '无效的 Yandex 操作核对请求' });
    const { reconcileSavedYandexProductOperation } = await import('../services/yandex-product-operations.js');
    const data = await reconcileSavedYandexProductOperation({ ...context, ownerUserId: String((request as any).user.userId) }, id.data);
    if (!data) return reply.status(404).send({ code: 0, msg: '未找到该店铺的 Yandex 商品操作' });
    const msg = data.message ?? (data.state === 'SUCCEEDED' ? '已核对 Yandex 平台结果。请同步商品与库存。'
      : data.state === 'PARTIAL' ? '部分完成。已接收项已读回，请核对拒绝项，勿整批重发。'
      : data.state === 'REJECTED' ? '平台已拒绝操作，请查看拒绝原因。'
      : 'Yandex 结果仍待核对。核对未发送新写操作。');
    return reply.header('Cache-Control', 'no-store').send({ code: 1, msg, data });
  });
  app.post('/:shopId/product-operations', { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (request, reply) => {
    if (!canManageYandexProducts(request, reply)) return;
    const context = await ownedYandexShop(request, reply); if (!context) return;
    try {
      const { executeYandexProductOperation } = await import('../services/yandex-product-operations.js');
      const result = await executeYandexProductOperation({ shop: context.shop, client: context.client,
        ownerUserId: String((request as any).user.userId), actorUserId: String((request as any).user.actorUserId || (request as any).user.userId), body: request.body });
      const msg = result.message ?? (result.state === 'PARTIAL'
        ? 'Yandex 部分完成，接收 ' + (result.outcome?.accepted ?? '待查') + ' 件，拒绝 ' + (result.outcome?.rejected.length ?? '待查') + ' 件。请核对拒绝项，勿整批重发。'
        : result.state === 'SUCCEEDED' ? (result.reconciled ? '已核对 Yandex 平台最新数据' : 'Yandex 已完成操作')
        : result.state === 'SUBMITTING' ? (result.outcome?.accepted ? 'Yandex 已接收商品变更，等待生效。请稍后核对原请求' : 'Yandex 操作仍在确认，请稍后核对原请求')
        : result.state === 'REJECTED' ? 'Yandex 拒绝了操作，请核对配置和拒绝项'
        : result.state === 'NOT_FOUND' ? '未找到原请求记录，核对操作未发送变更。请稍后重新核对'
        : '结果尚未确认，请核对原请求');
      // Older clients clear their local pending command only for the original terminal states.
      // Keep the rejection details and partial message while using the legacy terminal envelope.
      const data = result.state === 'PARTIAL' && request.headers['x-yandex-operation-response'] !== '2'
        ? { ...result, state: 'SUCCEEDED', partial: true }
        : result;
      return reply.send({ code: ['SUCCEEDED', 'SUBMITTING', 'PARTIAL'].includes(result.state) ? 1 : 0, msg, data });
    } catch (error) {
      const inputError = error instanceof z.ZodError;
      const notDispatched = inputError || (error instanceof Error && 'notDispatched' in error && error.notDispatched === true);
      return reply.status(inputError ? 400 : 409).send({
        code: 0, ...(notDispatched ? { meta: { notDispatched: true } } : {}),
        msg: inputError ? 'Yandex 商品操作参数无效' : notDispatched && error instanceof Error ? error.message : '无法确认商品操作，请稍后核对原请求',
      });
    }
  });

  app.get('/:shopId/settings', async (request, reply) => {
    const context = await ownedYandexShop(request, reply); if (!context) return;
    try { await readYandexBusiness(context.shop, context.client); return reply.send({ code: 1, data: await context.client.getCampaignSettings(context.shop.clientId!) }); }
    catch (error) { return failure(reply, error); }
  });
  for (const kind of ['offers', 'offer-cards'] as const) app.post(`/:shopId/${kind}/read`, { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } }, async (request, reply) => {
    const context = await ownedYandexShop(request, reply); if (!context) return;
    const page = yandexPage.safeParse(request.body ?? {});
    if (!page.success) return reply.status(400).send({ code: 0, msg: '商品 ID、页码参数无效，不能传入 business ID' });
    try {
      const businessId = await readYandexBusiness(context.shop, context.client);
      const data = kind === 'offers' ? await context.client.getOfferMappings(businessId, page.data) : await context.client.getOfferCards(businessId, page.data);
      return reply.send({ code: 1, data });
    } catch (error) { return failure(reply, error); }
  });
  app.get('/:shopId/categories', { config: { rateLimit: { max: 5, timeWindow: '1 minute' } } }, async (request, reply) => {
    const context = await ownedYandexShop(request, reply); if (!context) return;
    try { await readYandexBusiness(context.shop, context.client); return reply.send({ code: 1, data: { categories: yandexLeafCategories(await context.client.getCategoryTree()) } }); }
    catch (error) { return failure(reply, error); }
  });
  app.get('/:shopId/categories/:categoryId/parameters', async (request, reply) => {
    const context = await ownedYandexShop(request, reply); if (!context) return;
    try {
      const businessId = await readYandexBusiness(context.shop, context.client);
      const categoryId = z.coerce.number().int().positive().safe().parse((request.params as { categoryId: string }).categoryId);
      return reply.send({ code: 1, data: await context.client.getCategoryParameters(categoryId, businessId) });
    } catch (error) { return failure(reply, error); }
  });
  app.get('/:shopId/diagnostics', { config: { rateLimit: { max: 5, timeWindow: '1 minute' } } }, async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    const auth = (request as FastifyRequest & { user?: { role: string; userId: string } }).user;
    if (!auth?.userId?.trim() || !['USER', 'ADMIN'].includes(auth.role)) {
      return reply.status(403).send({ code: 0, msg: '请使用具有店铺管理权限的账号' });
    }
    if (!z.object({}).strict().safeParse(request.query).success) return reply.status(400).send({ code: 0, msg: '店铺诊断不接受额外参数' });
    try {
      const context = await ownedYandexShop(request, reply); if (!context) return;
      const data = await readYandexDiagnostics(context.shop, context.client);
      const { id, userId, clientId, apiKeyEncrypted, status, updatedAt } = context.shop;
      const current = await prisma.shop.findFirst({
        where: { id, userId, platform: 'YANDEX', clientId, apiKeyEncrypted, status, updatedAt }, select: { id: true },
      });
      if (!current) return reply.status(409).send({ code: 0, msg: '诊断期间店铺配置已变化，请刷新页面后重试。' });
      return reply.send({ code: 1, data });
    } catch (error) {
      const { status, msg } = yandexDiagnosticFailure(error);
      return reply.status(status).send({ code: 0, msg });
    }
  });

  app.get('/:shopId/campaigns', async (request, reply) => {
    const context = await ownedYandexShop(request, reply); if (!context) return;
    try {
      const result = await context.client.getCampaigns();
      return reply.send({ code: 1, msg: 'ok', data: result });
    } catch (error) {
      const status = error instanceof YandexMarketApiError ? (error.status >= 400 && error.status < 500 ? error.status : 502) : 502;
      return reply.status(status).send({ code: 0, msg: error instanceof Error ? error.message : '暂时无法读取 Yandex Market 店铺' });
    }
  });

  app.get('/:shopId/campaign', async (request, reply) => {
    const context = await ownedYandexShop(request, reply); if (!context) return;
    const campaignId = String(context.shop.clientId || '').trim();
    if (!/^\d+$/u.test(campaignId)) return reply.status(400).send({ code: 0, msg: '店铺未配置有效的 Yandex campaign ID' });
    try {
      const campaign = await context.client.getCampaign(campaignId);
      return reply.send({ code: 1, msg: 'ok', data: campaign });
    } catch (error) {
      const status = error instanceof YandexMarketApiError ? (error.status >= 400 && error.status < 500 ? error.status : 502) : 502;
      return reply.status(status).send({ code: 0, msg: error instanceof Error ? error.message : '暂时无法读取 Yandex Market 店铺' });
    }
  });

  app.post('/:shopId/test', async (request, reply) => {
    const context = await ownedYandexShop(request, reply); if (!context) return;
    const campaignId = String(context.shop.clientId || '').trim();
    if (!/^\d+$/u.test(campaignId)) return reply.status(400).send({ code: 0, msg: '请把 Yandex campaign ID 填入店铺 Client ID 字段' });
    let campaign: YandexMarketCampaign;
    try {
      campaign = await context.client.test(campaignId);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Yandex Market 连接失败';
      await prisma.shop.update({ where: { id: context.shop.id }, data: { status: 'ERROR', errorMessage: message.slice(0, 500) } });
      const status = error instanceof YandexMarketApiError ? (error.status >= 400 && error.status < 500 ? error.status : 502) : 502;
      return reply.status(status).send({ code: 0, msg: `Yandex Market 连接失败: ${message}` });
    }
    const { id: shopId, userId, clientId } = context.shop;
    const saveCampaign = async (tx: Pick<typeof prisma, 'shop' | '$queryRaw'>) => {
      if (typeof (tx as any).$queryRaw === 'function') {
        await tx.$queryRaw`SELECT id FROM "shops" WHERE id = ${shopId} FOR UPDATE`;
      }
      const shop = await tx.shop.findFirst({
        where: { id: shopId, userId, clientId, platform: 'YANDEX', status: { not: 'DISABLED' } },
        select: { config: true },
      });
      if (!shop) return false;
      const currentConfig = shop.config && typeof shop.config === 'object' && !Array.isArray(shop.config) ? shop.config : {};
      await tx.shop.update({ where: { id: shopId }, data: { status: 'ACTIVE', errorMessage: null, config: {
        ...currentConfig,
        yandexMarket: {
          campaignId: campaign.id,
          businessId: campaign.business?.id || null,
          placementType: campaign.placementType || null,
          apiAvailability: campaign.apiAvailability || null,
          checkedAt: new Date().toISOString(),
        },
      } } });
      return true;
    };
    // 旧路由测试的 Prisma mock 只提供 shop 代理。
    const saved = process.env.NODE_ENV === 'test' && typeof prisma.$transaction !== 'function'
      ? await saveCampaign(prisma)
      : await prisma.$transaction(saveCampaign);
    if (!saved) return reply.status(404).send({ code: 0, msg: 'Yandex Market 店铺不存在' });
    return reply.send({ code: 1, msg: 'Yandex Market 连接成功', data: campaign });
  });

  app.post('/:shopId/library/preview', {
    bodyLimit: 128 * 1024, config: { rateLimit: { max: 10, timeWindow: '1 minute' } },
  }, async (request, reply) => {
    reply.header('Cache-Control', 'private, no-store');
    if (!isCatalogOwner(request)) return reply.status(403).send({ code: 0, msg: '请用 ERP 网页主账号预检商品库资料' });
    const expected = request.headers['x-catalog-owner-id'];
    if (expected !== undefined && expected !== catalogActor(request).userId) {
      return reply.status(409).send({ code: 0, msg: 'ERP 账号已切换，请重新选择商品' });
    }
    const id = catalogId.safeParse((request.params as { shopId?: string }).shopId);
    const input = yandexLibraryPreviewRequest.safeParse(request.body);
    if (!id.success || !input.success || Object.keys(request.query ?? {}).length) {
      return reply.status(400).send({ code: 0, msg: '请检查来源版本和目标字段，图片请用不带签名参数的公开 HTTPS 地址' });
    }
    try {
      const data = await previewYandexLibraryProduct(catalogActor(request).userId, id.data, input.data);
      return reply.send({ code: 1, data });
    } catch (error) {
      if (error instanceof CatalogError) return reply.status(error.status).send({ code: 0, msg: error.message });
      if (error instanceof YandexMarketApiError) {
        const { status, msg } = yandexDiagnosticFailure(error);
        return reply.status(status).send({ code: 0, msg });
      }
      return reply.status(502).send({ code: 0, msg: '本次目录预检未完成，请重新检查商品库和店铺设置' });
    }
  });

  app.post('/:shopId/drafts/preview', async (request, reply) => {
    const context = await ownedYandexShop(request, reply); if (!context) return;
    const parsed = draftPreviewSchema.safeParse(request.body);
    if (!parsed.success) return reply.status(400).send({ code: 0, msg: '请提供最多50个 ERP 商品 ID' });
    const userId = String((request as any).user.userId);
    const source = await prisma.shop.findFirst({ where: { id: parsed.data.sourceShopId, userId, platform: 'OZON', status: 'ACTIVE' }, select: { id: true } });
    if (!source) return reply.status(404).send({ code: 0, msg: '来源 Ozon 店铺不存在或不属于当前账号' });
    const products = await prisma.product.findMany({ where: { id: { in: parsed.data.productIds }, shopId: source.id }, select: {
      id: true, platformProductId: true, sku: true, offerId: true, title: true, description: true, categoryId: true,
      price: true, currency: true, stock: true, images: true, attributes: true, variants: true,
    } });
    if (products.length !== parsed.data.productIds.length) return reply.status(404).send({ code: 0, msg: '部分商品不存在或不属于来源店铺' });
    let prepared;
    try { prepared = await prepareYandexDrafts(products.map(product => ({ ...product, price: product.price?.toString() ?? null })), parsed.data.targets, context.client, await readYandexBusiness(context.shop, context.client)); }
    catch (error) { return failure(reply, error); }
    const { drafts, draftHash } = prepared;
    return reply.send({ code: 1, msg: '已生成 Yandex 商品草稿预览；尚未写入 Yandex', data: {
      targetShopId: context.shop.id, sourceShopId: source.id, requested: parsed.data.productIds.length, found: products.length,
      readyCount: drafts.filter(draft => draft.ready).length, blockedCount: drafts.filter(draft => !draft.ready).length, drafts, draftHash,
    } });
  });

  app.post('/:shopId/offers/publish', async (request, reply) => {
    const context = await ownedYandexShop(request, reply); if (!context) return;
    const parsed = publishSchema.safeParse(request.body);
    if (!parsed.success) return reply.status(400).send({ code: 0, meta: { notDispatched: true }, msg: '发布必须包含 confirm=true、幂等键和预览摘要' });
    const ownerUserId = String((request as any).user.userId);
    const requestHash = createHash('sha256').update(JSON.stringify({ targetShopId: context.shop.id, ...parsed.data })).digest('hex');
    const existing = await prisma.yandexOfferPublishOperation.findUnique({ where: { ownerUserId_idempotencyKey: { ownerUserId, idempotencyKey: parsed.data.idempotencyKey } } });
    if (existing) {
      if (existing.requestHash !== requestHash) return reply.status(409).send({ code: 0, msg: '幂等键已用于不同的 Yandex 发布请求' });
      return reply.send({ code: 1, msg: 'replayed', data: { id: existing.id, state: existing.state, response: existing.response, replayed: true } });
    }
    // A disabled switch blocks new writes, but must not erase an earlier unknown dispatch.
    if (process.env.YANDEX_MARKET_PUBLISH_ENABLED !== 'true') return reply.status(403).send({ code: 0, meta: { notDispatched: true }, msg: 'Yandex 商品发布尚未启用，请先完成生产发布授权和配置' });
    const source = await prisma.shop.findFirst({ where: { id: parsed.data.sourceShopId, userId: ownerUserId, platform: 'OZON', status: 'ACTIVE' }, select: { id: true } });
    if (!source) return reply.status(404).send({ code: 0, meta: { notDispatched: true }, msg: '来源 Ozon 店铺不存在或不属于当前账号' });
    const config = context.shop.config && typeof context.shop.config === 'object' && !Array.isArray(context.shop.config) ? context.shop.config as Record<string, unknown> : {};
    const yandexConfig = config.yandexMarket && typeof config.yandexMarket === 'object' && !Array.isArray(config.yandexMarket) ? config.yandexMarket as Record<string, unknown> : {};
    const businessId = String(yandexConfig.businessId || '').trim();
    if (!/^\d+$/u.test(businessId)) return reply.status(409).send({ code: 0, meta: { notDispatched: true }, msg: '请先成功测试 Yandex 店铺以取得 business ID' });
    const products = await prisma.product.findMany({ where: { id: { in: parsed.data.productIds }, shopId: source.id }, select: {
      id: true, platformProductId: true, sku: true, offerId: true, title: true, description: true, categoryId: true,
      price: true, currency: true, stock: true, images: true, attributes: true, variants: true,
    } });
    if (products.length !== parsed.data.productIds.length) return reply.status(404).send({ code: 0, meta: { notDispatched: true }, msg: '部分商品不存在或不属于来源店铺' });
    let prepared;
    try {
      if (await readYandexBusiness(context.shop, context.client) !== businessId) throw new Error('Yandex 目标店铺已变化');
      prepared = await prepareYandexDrafts(products.map(product => ({ ...product, price: product.price?.toString() ?? null })), parsed.data.targets, context.client, businessId);
    } catch (error) { return failure(reply, error); }
    const { drafts } = prepared;
    if (prepared.draftHash !== parsed.data.expectedDraftHash) return reply.status(409).send({ code: 0, meta: { notDispatched: true }, msg: '商品或目标字段已变化，请重新预览后提交' });
    const blocked = drafts.filter(draft => !draft.ready);
    if (blocked.length) return reply.status(422).send({ code: 0, meta: { notDispatched: true }, msg: '商品草稿仍缺少 Yandex 必填字段，请先完成预览修正', data: { blocked: blocked.map(draft => ({ sourceProductId: draft.sourceProductId, missingFields: draft.missingFields })) } });
    const offerMappings = drafts.map(draft => ({ offer: {
      offerId: draft.offer.offerId, name: draft.offer.name, description: draft.offer.description,
      marketCategoryId: draft.offer.marketCategoryId!, pictures: draft.offer.pictures,
      vendor: draft.offer.vendor!, barcodes: draft.offer.barcodes,
      ...(draft.offer.parameterValues.length ? { parameterValues: draft.offer.parameterValues } : {}),
    } }));
    const requestPayload = { businessId, sourceShopId: source.id, targetShopId: context.shop.id, offerMappings };
    let operation;
    try {
      operation = await prisma.yandexOfferPublishOperation.create({ data: {
        id: randomUUID(), ownerUserId, actorUserId: String((request as any).user.actorUserId || ownerUserId), shopId: context.shop.id,
        sourceShopId: source.id, businessId, idempotencyKey: parsed.data.idempotencyKey, requestHash, requestPayload, state: 'SUBMITTING',
      } });
    } catch (error) {
      if ((error as { code?: string }).code !== 'P2002') throw error;
      const replay = await prisma.yandexOfferPublishOperation.findUnique({ where: { ownerUserId_idempotencyKey: { ownerUserId, idempotencyKey: parsed.data.idempotencyKey } } });
      if (replay?.requestHash === requestHash) return reply.send({ code: 1, msg: 'replayed', data: { id: replay.id, state: replay.state, response: replay.response, replayed: true } });
      return reply.status(409).send({ code: 0, msg: 'Yandex 发布幂等键冲突' });
    }
    try {
      const raw = await context.client.updateOfferMappings(businessId, offerMappings);
      const state = yandexUpdateAccepted(raw) ? 'SUCCEEDED' : 'REJECTED';
      const updated = await prisma.yandexOfferPublishOperation.update({ where: { id: operation.id }, data: { state, response: raw as any, errorMessage: state === 'SUCCEEDED' ? null : 'Yandex 返回商品错误，请查看响应明细' } });
      return reply.send({ code: state === 'SUCCEEDED' ? 1 : 0, msg: state === 'SUCCEEDED' ? 'Yandex 商品目录更新已提交' : 'Yandex 拒绝商品目录更新', data: { id: updated.id, state, response: updated.response, replayed: false } });
    } catch (error) {
      const definite = error instanceof YandexMarketApiError && error.status >= 400 && error.status < 500;
      const message = definite ? error.message : 'Yandex 处理结果未知，请先读取操作记录，不要重复提交';
      const updated = await prisma.yandexOfferPublishOperation.update({ where: { id: operation.id }, data: { state: definite ? 'REJECTED' : 'UNKNOWN', errorMessage: message } });
      return reply.status(definite ? 502 : 202).send({ code: 0, msg: message, data: { id: updated.id, state: updated.state, replayed: false } });
    }
  });

  app.get('/:shopId/offers/publish-operations', async (request, reply) => {
    const context = await ownedYandexShop(request, reply); if (!context) return;
    const limit = Math.min(100, Math.max(1, Number((request.query as { limit?: string }).limit || 50) || 50));
    // Publication originates in another shop. Direct management shares the journal
    // table and must not leak its receipts or idempotency keys via the old list.
    const rows = await prisma.yandexOfferPublishOperation.findMany({ where: { shopId: context.shop.id, ownerUserId: String((request as any).user.userId), NOT: { sourceShopId: context.shop.id } }, orderBy: { createdAt: 'desc' }, take: limit, select: { id: true, sourceShopId: true, businessId: true, idempotencyKey: true, state: true, response: true, errorMessage: true, createdAt: true, updatedAt: true } });
    return reply.send({ code: 1, msg: 'ok', data: rows });
  });
}
