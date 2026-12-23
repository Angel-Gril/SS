import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { authenticate, requireRole } from '../lib/auth.js';
import { decrypt } from '../lib/crypto.js';
import { prisma } from '../lib/prisma.js';
import { OzonClient } from '../services/ozon-client.js';
import {
  buildCatalogOzonImportItem,
  computeCatalogListingPricing,
  refreshSubmittedCatalogListings,
  summarizeCatalogFulfillmentBySeller,
} from '../services/platform-catalog.js';

const createCatalogItemSchema = z.object({
  skuCode: z.string().trim().min(2).max(60),
  titleZh: z.string().trim().min(1).max(300),
  titleRu: z.string().trim().min(1).max(500),
  descriptionRu: z.string().max(5000).optional().nullable(),
  categoryLabel: z.string().trim().min(1).max(80).default('精选货盘'),
  images: z.array(z.string().url()).min(1, '至少提供一张公网主图').max(15),
  supplyPriceCny: z.coerce.number().positive('供货价必须大于 0'),
  suggestedPriceCny: z.coerce.number().positive('建议售价必须大于 0'),
  stockAvailable: z.coerce.number().int().min(0).default(999),
  dispatchWarehouse: z.string().trim().max(120).optional().nullable(),
  ozonCategoryId: z.coerce.number().int().positive('请填写有效的 Ozon 类目 ID'),
  ozonTypeId: z.coerce.number().int().positive('请填写有效的 Ozon 类型 ID'),
  ozonAttributes: z.array(z.any()).optional().default([]),
  weightG: z.coerce.number().int().min(10).max(100000).default(300),
  widthMm: z.coerce.number().int().min(10).max(3000).default(180),
  heightMm: z.coerce.number().int().min(10).max(3000).default(60),
  depthMm: z.coerce.number().int().min(10).max(3000).default(240),
  tags: z.array(z.string().trim().min(1).max(30)).max(10).optional().default([]),
  status: z.enum(['active', 'draft', 'archived']).default('active'),
  sortOrder: z.coerce.number().int().default(0),
});

const updateCatalogItemSchema = createCatalogItemSchema.partial();

const publishCatalogSchema = z.object({
  shopIds: z.array(z.string().trim().min(1)).min(1, '请至少选择一家 Ozon 店铺').max(20),
  markupPct: z.coerce.number().min(0).max(1000).optional(),
  customSellPriceCny: z.coerce.number().positive().optional(),
  offerPrefix: z.string().trim().max(30).optional(),
});

const fromSupplySchema = z.object({
  skuCode: z.string().trim().min(2).max(60),
  titleRu: z.string().trim().min(1).max(500).optional(),
  categoryLabel: z.string().trim().min(1).max(80).default('精选货盘'),
  supplyPriceCny: z.coerce.number().positive(),
  suggestedPriceCny: z.coerce.number().positive(),
  ozonCategoryId: z.coerce.number().int().positive(),
  ozonTypeId: z.coerce.number().int().positive(),
  dispatchWarehouse: z.string().trim().max(120).optional(),
});

const adminShipFulfillmentSchema = z.object({
  domesticCarrier: z.string().trim().min(1, '请填写快递公司').max(60),
  domesticTrackingNumber: z.string().trim().min(4, '请填写有效的快递单号').max(80),
});

function serializeCatalogItem(item: any) {
  const pricing = computeCatalogListingPricing({
    supplyPriceCny: Number(item.supplyPriceCny),
    suggestedPriceCny: Number(item.suggestedPriceCny),
  });
  return {
    ...item,
    supplyPriceCny: Number(item.supplyPriceCny),
    suggestedPriceCny: Number(item.suggestedPriceCny),
    estimatedProfitCny: pricing.estimatedProfitCny,
    marginPct: pricing.marginPct,
    images: Array.isArray(item.images) ? item.images : [],
    tags: Array.isArray(item.tags) ? item.tags : [],
    ozonAttributes: Array.isArray(item.ozonAttributes) ? item.ozonAttributes : [],
  };
}

export async function platformCatalogRoutes(app: FastifyInstance) {
  app.addHook('preHandler', authenticate);

  // 卖家端：浏览在架官方精选货盘
  app.get('/', async (request) => {
    const { userId } = (request as any).user;
    const query = request.query as { search?: string; category?: string; offset?: string; limit?: string };
    const offset = Math.max(0, Number(query.offset) || 0);
    const limit = Math.min(60, Math.max(1, Number(query.limit) || 24));

    const where: Record<string, unknown> = { status: 'active' };
    if (query.category) where.categoryLabel = query.category;
    if (query.search?.trim()) {
      const q = query.search.trim();
      where.OR = [
        { titleZh: { contains: q, mode: 'insensitive' } },
        { titleRu: { contains: q, mode: 'insensitive' } },
        { skuCode: { contains: q, mode: 'insensitive' } },
        { categoryLabel: { contains: q, mode: 'insensitive' } },
      ];
    }

    const [total, rows, allCategories, myDistributions] = await Promise.all([
      prisma.platformCatalogItem.count({ where: where as any }),
      prisma.platformCatalogItem.findMany({
        where: where as any,
        orderBy: [{ sortOrder: 'desc' }, { publishedCount: 'desc' }, { createdAt: 'desc' }],
        skip: offset,
        take: limit,
      }),
      prisma.platformCatalogItem.findMany({
        where: { status: 'active' },
        select: { categoryLabel: true },
        distinct: ['categoryLabel'],
      }),
      prisma.catalogDistributionListing.findMany({
        where: { userId },
        select: { catalogItemId: true, shopId: true, offerId: true, status: true },
      }),
    ]);

    const myByCatalog = new Map<string, Array<{ shopId: string; offerId: string; status: string }>>();
    for (const d of myDistributions) {
      const list = myByCatalog.get(d.catalogItemId) || [];
      list.push({ shopId: d.shopId, offerId: d.offerId, status: d.status });
      myByCatalog.set(d.catalogItemId, list);
    }

    return {
      code: 1,
      msg: 'ok',
      data: {
        total,
        categories: allCategories.map((c) => c.categoryLabel).filter(Boolean),
        rows: rows.map((item) => ({
          ...serializeCatalogItem(item),
          myListings: myByCatalog.get(item.id) || [],
        })),
      },
    };
  });

  // 卖家端：查看自己的分销铺货记录
  app.get('/my-listings', async (request) => {
    const { userId } = (request as any).user;
    const rows = await prisma.catalogDistributionListing.findMany({
      where: { userId },
      include: { catalogItem: true },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    const shopIds = Array.from(new Set(rows.map((r) => r.shopId)));
    const shops = shopIds.length
      ? await prisma.shop.findMany({ where: { id: { in: shopIds }, userId }, select: { id: true, name: true } })
      : [];
    const shopMap = new Map(shops.map((s) => [s.id, s.name]));

    return {
      code: 1,
      msg: 'ok',
      data: rows.map((row) => ({
        id: row.id,
        catalogItemId: row.catalogItemId,
        skuCode: row.catalogItem?.skuCode || '',
        titleZh: row.catalogItem?.titleZh || '',
        titleRu: row.catalogItem?.titleRu || '',
        image: Array.isArray(row.catalogItem?.images) ? (row.catalogItem.images as string[])[0] || null : null,
        shopId: row.shopId,
        shopName: shopMap.get(row.shopId) || row.shopId,
        offerId: row.offerId,
        ozonTaskId: row.ozonTaskId,
        lockedSupplyPriceCny: Number(row.lockedSupplyPriceCny),
        sellPriceCny: Number(row.sellPriceCny),
        markupPct: Number(row.markupPct),
        status: row.status,
        errorMessage: row.errorMessage,
        createdAt: row.createdAt,
      })),
    };
  });

  // 卖家端：一键刷新已提交货盘的 Ozon 审核结果并自动写入初始库存开售
  app.post('/my-listings/refresh', async (request, reply) => {
    const { userId } = (request as any).user;
    const summary = await refreshSubmittedCatalogListings({
      db: prisma,
      decryptKey: decrypt,
      createClient: (opts) => new OzonClient(opts),
      userId,
      limit: 30,
    });
    return reply.send({
      code: 1,
      msg: summary.checked === 0
        ? '暂无待刷新的铺货记录'
        : `已回查 ${summary.checked} 条：成功开售 ${summary.activated}，待配仓 ${summary.importedNoWarehouse}，失败 ${summary.failed}，审核中 ${summary.pending}`,
      data: summary,
    });
  });

  // 卖家端：一键上架官方货盘到自己名下 1~N 家 Ozon 店铺
  app.post('/:id/publish-ozon', async (request, reply) => {
    const { userId } = (request as any).user;
    const { id } = request.params as { id: string };

    const parsed = publishCatalogSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ code: 0, msg: parsed.error.issues[0]?.message || '参数错误' });
    }

    const item = await prisma.platformCatalogItem.findUnique({ where: { id } });
    if (!item || item.status !== 'active') {
      return reply.status(404).send({ code: 0, msg: '该货盘商品不存在或已下架' });
    }

    const requestedShopIds = Array.from(new Set(parsed.data.shopIds));
    const userShops = await prisma.shop.findMany({
      where: {
        id: { in: requestedShopIds },
        userId,
      },
      select: { id: true, name: true, platform: true, status: true, clientId: true, apiKeyEncrypted: true },
    });
    const shopById = new Map(userShops.map((s) => [s.id, s]));
    const ownedShops = requestedShopIds
      .map((sid) => shopById.get(sid))
      .filter((s): s is NonNullable<typeof s> => Boolean(s && s.platform === 'OZON' && s.status === 'ACTIVE'));

    if (!ownedShops.length) {
      return reply.status(400).send({ code: 0, msg: '未找到可用的活跃 Ozon 店铺' });
    }

    const pricing = computeCatalogListingPricing({
      supplyPriceCny: Number(item.supplyPriceCny),
      suggestedPriceCny: Number(item.suggestedPriceCny),
      markupPct: parsed.data.markupPct,
      customSellPriceCny: parsed.data.customSellPriceCny,
    });

    const results: Array<{ shopId: string; shopName: string; offerId: string; success: boolean; skipped?: boolean; taskId?: string; msg: string }> = [];
    let skipped = 0;
    for (const sid of requestedShopIds) {
      const s = shopById.get(sid);
      if (!s) {
        skipped += 1;
        results.push({ shopId: sid, shopName: sid, offerId: '', success: false, skipped: true, msg: '店铺不存在或无权访问，已跳过' });
      } else if (s.platform !== 'OZON') {
        skipped += 1;
        results.push({ shopId: s.id, shopName: s.name, offerId: '', success: false, skipped: true, msg: '非 Ozon 平台店铺，已跳过' });
      } else if (s.status !== 'ACTIVE') {
        skipped += 1;
        results.push({ shopId: s.id, shopName: s.name, offerId: '', success: false, skipped: true, msg: `店铺当前为 ${s.status}（停用/非活跃），已跳过` });
      }
    }
    let succeeded = 0;
    const baseRotateSeed = ownedShops[0]
      ? Array.from(String(ownedShops[0].clientId || ownedShops[0].id)).reduce((acc, ch) => (acc * 31 + ch.charCodeAt(0)) >>> 0, 0)
      : 0;

    for (let shopIdx = 0; shopIdx < ownedShops.length; shopIdx += 1) {
      const shop = ownedShops[shopIdx]!;
      const shopTag = String(shop.clientId || shop.id).slice(-4);
      const prefix = parsed.data.offerPrefix ? `${parsed.data.offerPrefix}-` : '';
      const offerId = `${prefix}${item.skuCode}-${shopTag}`.slice(0, 96);

      if (!shop.clientId || !shop.apiKeyEncrypted) {
        results.push({ shopId: shop.id, shopName: shop.name, offerId, success: false, msg: '店铺未配置 Ozon API 凭据' });
        continue;
      }

      // 校验货号是否已被同店其他货盘商品占用，避免不同商品因前缀拼接碰撞串价
      const existingListing = await prisma.catalogDistributionListing.findUnique({
        where: { shopId_offerId: { shopId: shop.id, offerId } },
        select: { id: true, catalogItemId: true, status: true },
      });
      if (existingListing && existingListing.catalogItemId !== item.id) {
        results.push({
          shopId: shop.id,
          shopName: shop.name,
          offerId,
          success: false,
          msg: `货号 ${offerId} 已被同店其他货盘商品占用，请修改货号前缀后重试`,
        });
        continue;
      }

      try {
        const importItem = buildCatalogOzonImportItem({
          item,
          offerId,
          sellPriceCny: pricing.sellPriceCny,
          oldPriceCny: pricing.oldPriceCny,
          currency: 'CNY',
          imageRotateOffset: baseRotateSeed + shopIdx,
        });
        const client = new OzonClient({
          clientId: shop.clientId,
          apiKey: decrypt(shop.apiKeyEncrypted),
        });
        const resp = await client.importProducts([importItem]);
        const taskId = resp?.result?.task_id ? String(resp.result.task_id) : null;

        await prisma.catalogDistributionListing.upsert({
          where: { shopId_offerId: { shopId: shop.id, offerId } },
          create: {
            catalogItemId: item.id,
            userId,
            shopId: shop.id,
            offerId,
            ozonTaskId: taskId,
            lockedSupplyPriceCny: pricing.supplyPriceCny,
            sellPriceCny: pricing.sellPriceCny,
            markupPct: pricing.markupPct,
            status: 'submitted',
            errorMessage: null,
          },
          update: {
            ozonTaskId: taskId,
            lockedSupplyPriceCny: pricing.supplyPriceCny,
            sellPriceCny: pricing.sellPriceCny,
            markupPct: pricing.markupPct,
            status: 'submitted',
            errorMessage: null,
          },
        });
        succeeded += 1;
        results.push({ shopId: shop.id, shopName: shop.name, offerId, success: true, taskId: taskId || undefined, msg: '已提交 Ozon 审核上架' });
      } catch (err: any) {
        const msg = String(err?.message || '上架失败').slice(0, 240);
        // 仅当不存在已成功/已提交/待补库存记录时才写入 failed，防止并发重试失败覆盖前一次成功的平台任务
        const updatedFailed = await prisma.catalogDistributionListing.updateMany({
          where: {
            shopId: shop.id,
            offerId,
            catalogItemId: item.id,
            status: { notIn: ['submitted', 'active', 'succeeded', 'imported_no_warehouse'] },
          },
          data: { status: 'failed', errorMessage: msg },
        }).catch(() => ({ count: 0 }));
        if (updatedFailed.count === 0 && !existingListing) {
          await prisma.catalogDistributionListing.create({
            data: {
              catalogItemId: item.id,
              userId,
              shopId: shop.id,
              offerId,
              lockedSupplyPriceCny: pricing.supplyPriceCny,
              sellPriceCny: pricing.sellPriceCny,
              markupPct: pricing.markupPct,
              status: 'failed',
              errorMessage: msg,
            },
          }).catch(() => {});
        }
        results.push({ shopId: shop.id, shopName: shop.name, offerId, success: false, msg });
      }
    }

    if (succeeded > 0) {
      await prisma.platformCatalogItem.update({
        where: { id: item.id },
        data: { publishedCount: { increment: succeeded } },
      }).catch(() => {});
    }

    const skipSuffix = skipped > 0 ? `（跳过 ${skipped} 家非活跃/不可用店铺）` : '';
    return reply.send({
      code: succeeded > 0 ? 1 : 0,
      msg: succeeded > 0
        ? `成功提交 ${succeeded}/${requestedShopIds.length} 家店铺上架${skipSuffix}`
        : (results[0]?.msg || '上架失败'),
      data: { succeeded, skipped, total: requestedShopIds.length, pricing, results },
    });
  });

  // ====== 管理员端：货盘维护 ======
  app.get('/admin/items', { preHandler: [requireRole('ADMIN')] }, async (request) => {
    const query = request.query as { status?: string; search?: string };
    const where: Record<string, unknown> = {};
    if (query.status && query.status !== 'all') where.status = query.status;
    if (query.search?.trim()) {
      const q = query.search.trim();
      where.OR = [
        { skuCode: { contains: q, mode: 'insensitive' } },
        { titleZh: { contains: q, mode: 'insensitive' } },
        { titleRu: { contains: q, mode: 'insensitive' } },
      ];
    }
    const rows = await prisma.platformCatalogItem.findMany({
      where: where as any,
      orderBy: [{ sortOrder: 'desc' }, { createdAt: 'desc' }],
      take: 200,
    });
    return { code: 1, msg: 'ok', data: rows.map(serializeCatalogItem) };
  });

  app.post('/admin/items', { preHandler: [requireRole('ADMIN')] }, async (request, reply) => {
    const { userId } = (request as any).user;
    const parsed = createCatalogItemSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ code: 0, msg: parsed.error.issues[0]?.message || '参数错误' });
    }
    try {
      const created = await prisma.platformCatalogItem.create({
        data: { ...parsed.data, createdBy: userId },
      });
      return reply.send({ code: 1, msg: '官方货盘已创建', data: serializeCatalogItem(created) });
    } catch (err: any) {
      if (err?.code === 'P2002') {
        return reply.status(409).send({ code: 0, msg: `货盘编号 ${parsed.data.skuCode} 已存在` });
      }
      return reply.status(500).send({ code: 0, msg: err?.message || '创建失败' });
    }
  });

  app.post('/admin/items/from-supply/:supplyGoodsId', { preHandler: [requireRole('ADMIN')] }, async (request, reply) => {
    const { userId } = (request as any).user;
    const { supplyGoodsId } = request.params as { supplyGoodsId: string };
    const parsed = fromSupplySchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ code: 0, msg: parsed.error.issues[0]?.message || '参数错误' });
    }
    const supply = await prisma.supplyGoods.findFirst({ where: { id: supplyGoodsId } });
    if (!supply) return reply.status(404).send({ code: 0, msg: '源商品记录不存在' });
    const images = (Array.isArray(supply.images) ? supply.images : [])
      .map((u) => String(u || '').trim())
      .filter((u) => /^https?:\/\//i.test(u))
      .slice(0, 15);
    if (!images.length) return reply.status(400).send({ code: 0, msg: '源商品缺少公网图片，无法转为官方货盘' });

    const created = await prisma.platformCatalogItem.create({
      data: {
        skuCode: parsed.data.skuCode,
        titleZh: supply.title,
        titleRu: parsed.data.titleRu || supply.title,
        categoryLabel: parsed.data.categoryLabel,
        images,
        supplyPriceCny: parsed.data.supplyPriceCny,
        suggestedPriceCny: parsed.data.suggestedPriceCny,
        ozonCategoryId: parsed.data.ozonCategoryId,
        ozonTypeId: parsed.data.ozonTypeId,
        dispatchWarehouse: parsed.data.dispatchWarehouse || null,
        sourceSupplyId: supply.id,
        createdBy: userId,
      },
    });
    return reply.send({ code: 1, msg: '已转为平台官方货盘', data: serializeCatalogItem(created) });
  });

  app.put('/admin/items/:id', { preHandler: [requireRole('ADMIN')] }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const parsed = updateCatalogItemSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ code: 0, msg: parsed.error.issues[0]?.message || '参数错误' });
    }
    const existing = await prisma.platformCatalogItem.findUnique({ where: { id } });
    if (!existing) return reply.status(404).send({ code: 0, msg: '货盘商品不存在' });

    const updated = await prisma.platformCatalogItem.update({
      where: { id },
      data: parsed.data,
    });
    return reply.send({ code: 1, msg: '货盘已更新', data: serializeCatalogItem(updated) });
  });

  app.delete('/admin/items/:id', { preHandler: [requireRole('ADMIN')] }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const existing = await prisma.platformCatalogItem.findUnique({ where: { id } });
    if (!existing) return reply.status(404).send({ code: 0, msg: '货盘商品不存在' });

    await prisma.platformCatalogItem.delete({ where: { id } });
    return reply.send({ code: 1, msg: '货盘已删除' });
  });

  // ====== 管理员端：平台货盘代发订单履约与月度结算 ======
  app.get('/admin/fulfillment-orders', { preHandler: [requireRole('ADMIN')] }, async (request) => {
    const query = request.query as { month?: string; domesticStatus?: string; search?: string };
    const where: Record<string, unknown> = { purchasePlatform: 'platform_catalog' };
    if (query.domesticStatus && query.domesticStatus !== 'all') {
      where.domesticStatus = query.domesticStatus;
    }
    if (query.month && /^\d{4}-\d{2}$/.test(query.month)) {
      const [y, m] = query.month.split('-').map(Number);
      const start = new Date(Date.UTC(y!, m! - 1, 1, 0, 0, 0));
      const end = new Date(Date.UTC(y!, m!, 1, 0, 0, 0));
      where.createdAt = { gte: start, lt: end };
    }
    if (query.search?.trim()) {
      const q = query.search.trim();
      where.OR = [
        { postingNumber: { contains: q, mode: 'insensitive' } },
        { purchaseOrderId: { contains: q, mode: 'insensitive' } },
        { domesticTrackingNumber: { contains: q, mode: 'insensitive' } },
      ];
    }

    // 全量拉取当月轻量字段计算真实月度结算汇总（避免 take:300 截断导致少算结算金额），明细列表单独取前 300 条
    const [allForSettlement, rows] = await Promise.all([
      prisma.order.findMany({
        where: where as any,
        select: {
          status: true,
          domesticStatus: true,
          purchaseAmount: true,
          shop: {
            select: {
              userId: true,
              user: { select: { id: true, nickname: true, email: true } },
            },
          },
        },
      }),
      prisma.order.findMany({
        where: where as any,
        include: {
          shop: {
            select: {
              id: true,
              name: true,
              userId: true,
              user: { select: { id: true, nickname: true, email: true } },
            },
          },
        },
        orderBy: { createdAt: 'desc' },
        take: 300,
      }),
    ]);

    const settlementBySeller = summarizeCatalogFulfillmentBySeller(allForSettlement as any);
    const totalSupplyCostCny = Math.round(
      settlementBySeller.reduce((acc, s) => acc + s.totalSupplyCostCny, 0) * 100,
    ) / 100;

    return {
      code: 1,
      msg: 'ok',
      data: {
        summary: {
          totalOrders: allForSettlement.length,
          validOrders: settlementBySeller.reduce((acc, s) => acc + s.validOrderCount, 0),
          pendingShipOrders: settlementBySeller.reduce((acc, s) => acc + s.pendingShipCount, 0),
          shippedOrders: settlementBySeller.reduce((acc, s) => acc + s.shippedCount, 0),
          totalSupplyCostCny,
        },
        settlementBySeller,
        orders: rows.map((o) => ({
          id: o.id,
          postingNumber: o.postingNumber,
          status: o.status,
          domesticStatus: o.domesticStatus,
          domesticCarrier: o.domesticCarrier,
          domesticTrackingNumber: o.domesticTrackingNumber,
          catalogSkuCodes: o.purchaseOrderId,
          supplyCostCny: Number(o.purchaseAmount ?? 0),
          totalAmount: Number(o.totalAmount ?? 0),
          currency: o.currency,
          items: Array.isArray(o.items) ? o.items : [],
          shopName: o.shop?.name || '',
          sellerId: o.shop?.user?.id || o.shop?.userId || '',
          sellerName: o.shop?.user?.nickname || o.shop?.user?.email || '',
          createdAt: o.createdAt,
        })),
      },
    };
  });

  app.post('/admin/fulfillment-orders/:orderId/ship', { preHandler: [requireRole('ADMIN')] }, async (request, reply) => {
    const { orderId } = request.params as { orderId: string };
    const parsed = adminShipFulfillmentSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ code: 0, msg: parsed.error.issues[0]?.message || '参数错误' });
    }

    const order = await prisma.order.findUnique({
      where: { id: orderId },
      select: { id: true, purchasePlatform: true, domesticStatus: true },
    });
    if (!order) return reply.status(404).send({ code: 0, msg: '订单不存在' });
    if (order.purchasePlatform !== 'platform_catalog') {
      return reply.status(400).send({ code: 0, msg: '仅支持对平台官方货盘代发订单录入代发物流' });
    }

    const nextDomesticStatus = order.domesticStatus === 'received' ? 'received' : 'shipped';
    await prisma.order.update({
      where: { id: order.id },
      data: {
        domesticCarrier: parsed.data.domesticCarrier,
        domesticTrackingNumber: parsed.data.domesticTrackingNumber,
        domesticStatus: nextDomesticStatus,
      },
    });

    await prisma.orderTrackingEvent.upsert({
      where: { orderId_substatus: { orderId: order.id, substatus: 'platform_catalog_shipped' } },
      create: {
        orderId: order.id,
        substatus: 'platform_catalog_shipped',
        statusText: `官方货盘仓已发货（${parsed.data.domesticCarrier} ${parsed.data.domesticTrackingNumber}）`,
        source: 'platform_catalog',
        occurredAt: new Date(),
      },
      update: {
        statusText: `官方货盘仓已发货（${parsed.data.domesticCarrier} ${parsed.data.domesticTrackingNumber}）`,
        occurredAt: new Date(),
      },
    });

    return reply.send({
      code: 1,
      msg: '已回填官方代发国内快递单号',
      data: {
        orderId: order.id,
        domesticCarrier: parsed.data.domesticCarrier,
        domesticTrackingNumber: parsed.data.domesticTrackingNumber,
        domesticStatus: nextDomesticStatus,
      },
    });
  });
}
