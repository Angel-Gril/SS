import type { FastifyInstance } from 'fastify';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { authenticate } from '../lib/auth.js';
import { prisma } from '../lib/prisma.js';
import { getRate } from '../services/exchange-rate.js';

const safeHttpUrlSchema = z.string().trim().url().refine(
  (v) => /^https?:\/\//i.test(v),
  '来源链接必须是 http:// 或 https:// 网址',
);

const createSchema = z.object({
  title: z.string().min(1).max(500),
  sourceUrl: safeHttpUrlSchema.optional().or(z.literal('')),
  sourcePlatform: z.enum(['1688', 'pinduoduo', 'taobao', 'other']).optional(),
  supplier: z.string().max(200).optional(),
  purchasePrice: z.coerce.number().finite().min(0).optional(),
  currency: z.string().max(10).default('CNY'),
  sku: z.string().max(120).optional(),
  images: z.array(z.string()).max(30).optional(),
  mappedProductId: z.string().max(120).optional(),
  notes: z.string().max(2000).optional(),
});

const updateSchema = z.object({
  title: z.string().trim().min(1).max(500).optional(),
  sourceUrl: safeHttpUrlSchema.optional().nullable().or(z.literal('')),
  sourcePlatform: z.enum(['1688', 'pinduoduo', 'taobao', 'other']).optional().nullable().or(z.literal('')),
  supplier: z.string().max(200).optional().nullable(),
  purchasePrice: z.coerce.number().finite().min(0).optional().nullable(),
  sku: z.string().max(120).optional().nullable(),
  mappedProductId: z.string().max(120).optional().nullable(),
  notes: z.string().max(2000).optional().nullable(),
  status: z.enum(['pending', 'listed', 'archived', 'draft', 'active']).optional(),
});

export async function supplyRoutes(app: FastifyInstance) {
  app.addHook('preHandler', authenticate);

  app.get('/', async (request) => {
    const { userId } = (request as any).user;
    const query = request.query as { search?: string; status?: string; offset?: string; limit?: string };

    const where: Record<string, unknown> = { userId };
    if (query.status) where.status = query.status;
    if (query.search) {
      where.OR = [
        { title: { contains: query.search, mode: 'insensitive' } },
        { supplier: { contains: query.search, mode: 'insensitive' } },
        { sku: { contains: query.search, mode: 'insensitive' } },
      ];
    }

    const offset = Math.max(0, Number(query.offset) || 0);
    const limit = Math.min(50, Math.max(1, Number(query.limit) || 20));

    const [total, rows, priceAgg, unpricedCount, foreignCurrencyCount] = await Promise.all([
      prisma.supplyGoods.count({ where: where as any }),
      prisma.supplyGoods.findMany({
        where: where as any,
        skip: offset,
        take: limit,
        orderBy: { createdAt: 'desc' },
      }),
      prisma.supplyGoods.aggregate({
        where: { ...(where as any), currency: 'CNY' },
        _sum: { purchasePrice: true },
      }),
      prisma.supplyGoods.count({
        where: { ...(where as any), purchasePrice: null },
      }),
      prisma.supplyGoods.count({
        where: { ...(where as any), purchasePrice: { not: null }, currency: { not: 'CNY' } },
      }),
    ]);

    return {
      code: 1,
      msg: 'ok',
      data: {
        total,
        summary: {
          totalCount: total,
          totalPurchaseCost: Math.round(Number(priceAgg._sum.purchasePrice ?? 0) * 100) / 100,
          unpricedCount,
          ...(foreignCurrencyCount > 0 ? { foreignCurrencyCount } : {}),
        },
        rows: rows.map((r) => ({ ...r, purchasePrice: r.purchasePrice?.toString() ?? null })),
      },
    };
  });

  app.post('/', async (request, reply) => {
    const { userId } = (request as any).user;
    const parsed = createSchema.safeParse(request.body);
    if (!parsed.success) return reply.status(400).send({ code: 0, msg: parsed.error.issues[0]?.message ?? '参数错误' });

    const normalizedCurrency = String(parsed.data.currency || 'CNY').trim().toUpperCase() || 'CNY';
    let purchasePriceCny: Prisma.Decimal | null = parsed.data.purchasePrice != null
      ? new Prisma.Decimal(parsed.data.purchasePrice).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP)
      : null;
    let originalPrice: Prisma.Decimal | null = null;
    let originalCurrency: string | null = null;
    let exchangeRateUsed: Prisma.Decimal | null = null;
    let priceNeedsReview = false;
    let metadata: Record<string, unknown> | undefined;

    if (purchasePriceCny !== null && normalizedCurrency !== 'CNY') {
      const fx = await getRate(normalizedCurrency, new Date());
      if (fx.source === 'unknown_currency' || !Number.isFinite(fx.rate) || fx.rate <= 0) {
        return reply.status(400).send({ code: 0, msg: `暂不支持币种 ${normalizedCurrency} 换算为人民币` });
      }
      originalPrice = purchasePriceCny;
      originalCurrency = normalizedCurrency;
      exchangeRateUsed = new Prisma.Decimal(fx.rate).toDecimalPlaces(6, Prisma.Decimal.ROUND_HALF_UP);
      purchasePriceCny = originalPrice.mul(fx.rate).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
      if (purchasePriceCny.greaterThan(new Prisma.Decimal('9999999999.99'))) {
        return reply.status(400).send({ code: 0, msg: '换算后的人民币采购价超出有效范围' });
      }
      priceNeedsReview = fx.source === 'fallback';
      metadata = {
        originalCurrency: normalizedCurrency,
        originalPurchasePrice: Number(originalPrice),
        fxRateToCny: fx.rate,
        fxSource: fx.source,
      };
    }

    const data = {
      user: { connect: { id: userId } },
      title: parsed.data.title,
      sourceUrl: parsed.data.sourceUrl || null,
      sourcePlatform: parsed.data.sourcePlatform || null,
      supplier: parsed.data.supplier || null,
      purchasePrice: purchasePriceCny,
      currency: 'CNY',
      originalPrice,
      originalCurrency,
      exchangeRateUsed,
      priceNeedsReview,
      sku: parsed.data.sku || null,
      images: parsed.data.images || undefined,
      mappedProductId: parsed.data.mappedProductId || null,
      notes: parsed.data.notes || null,
      ...(metadata ? { metadata: metadata as any } : {}),
    };

    const item = await prisma.supplyGoods.create({ data });
    return reply.send({ code: 1, msg: '货源已添加', data: item });
  });

  app.put('/:id', async (request, reply) => {
    const { userId } = (request as any).user;
    const { id } = request.params as { id: string };

    const existing = await prisma.supplyGoods.findFirst({ where: { id, userId } });
    if (!existing) return reply.status(404).send({ code: 0, msg: '货源不存在' });

    const parsed = updateSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ code: 0, msg: parsed.error.issues[0]?.message ?? '参数错误' });
    }
    const body = parsed.data;
    const data: Record<string, unknown> = {};
    if (body.title !== undefined) data.title = body.title;
    if (body.sourceUrl !== undefined) data.sourceUrl = body.sourceUrl || null;
    if (body.sourcePlatform !== undefined) data.sourcePlatform = body.sourcePlatform || null;
    if (body.supplier !== undefined) data.supplier = body.supplier || null;
    if (body.purchasePrice !== undefined) data.purchasePrice = body.purchasePrice ?? null;
    if (body.sku !== undefined) data.sku = body.sku || null;
    if (body.mappedProductId !== undefined) data.mappedProductId = body.mappedProductId || null;
    if (body.notes !== undefined) data.notes = body.notes || null;
    if (body.status !== undefined) data.status = body.status;

    const updated = await prisma.supplyGoods.update({ where: { id }, data });
    return reply.send({ code: 1, msg: '已更新', data: updated });
  });

  app.delete('/:id', async (request, reply) => {
    const { userId } = (request as any).user;
    const { id } = request.params as { id: string };

    const existing = await prisma.supplyGoods.findFirst({ where: { id, userId } });
    if (!existing) return reply.status(404).send({ code: 0, msg: '货源不存在' });

    await prisma.supplyGoods.delete({ where: { id } });
    return reply.send({ code: 1, msg: '已删除' });
  });
}
