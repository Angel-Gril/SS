import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { authenticate } from '../lib/auth.js';
import { prisma } from '../lib/prisma.js';

const createSchema = z.object({
  shopId: z.string().min(1),
  orderId: z.string().optional(),
  trackingNumber: z.string().min(1, '物流单号不能为空'),
  weight: z.coerce.number().int().min(0).optional(),
  fee: z.coerce.number().min(0),
  country: z.string().optional(),
  shippingMethod: z.string().optional(),
  remark: z.string().optional(),
});

const strictIntSchema = z.union([
  z.number().int().min(0).max(2147483647),
  z.string().trim().regex(/^\d+$/).transform((v) => Number(v)).refine((v) => Number.isSafeInteger(v) && v >= 0 && v <= 2147483647),
]);

const strictFeeSchema = z.union([
  z.number().finite().min(0).max(99999999.99),
  z.string().trim().regex(/^\d+(?:\.\d{1,2})?$/).transform((v) => Number(v)).refine((v) => Number.isFinite(v) && v >= 0 && v <= 99999999.99),
]).transform((v) => Math.round(v * 100) / 100);

const updateBillSchema = z.object({
  weight: strictIntSchema.optional(),
  fee: strictFeeSchema.optional(),
  country: z.string().trim().min(1).max(60).optional(),
  shippingMethod: z.string().trim().min(1).max(120).optional(),
  remark: z.string().max(500).nullable().optional(),
});

const querySchema = z.object({
  shopId: z.string().optional(),
  status: z.string().optional(),
  search: z.string().optional(),
  offset: z.coerce.number().int().min(0).default(0),
  limit: z.coerce.number().int().min(1).max(200).default(20),
});

export async function logisticsBillRoutes(app: FastifyInstance) {
  app.addHook('preHandler', authenticate);

  app.get('/', async (request) => {
    const { userId, role } = (request as any).user;
    const query = querySchema.parse(request.query);

    const userShops = await prisma.shop.findMany({ where: { userId }, select: { id: true } });
    const shopIds = role === 'ADMIN' ? undefined : userShops.map((s) => s.id);

    const where: Record<string, unknown> = {};
    if (shopIds) {
      if (query.shopId) {
        if (!shopIds.includes(query.shopId)) {
          return { code: 1, msg: 'ok', data: { total: 0, rows: [] } };
        }
        where.shopId = query.shopId;
      } else {
        where.shopId = { in: shopIds };
      }
    } else if (query.shopId) {
      where.shopId = query.shopId;
    }
    if (query.status) where.status = query.status;
    if (query.search) where.trackingNumber = { contains: query.search, mode: 'insensitive' };

    const [total, rows] = await Promise.all([
      prisma.logisticsBill.count({ where: where as any }),
      prisma.logisticsBill.findMany({
        where: where as any,
        skip: query.offset,
        take: query.limit,
        orderBy: { createdAt: 'desc' },
      }),
    ]);

    return {
      code: 1,
      msg: 'ok',
      data: { total, rows: rows.map((r) => ({ ...r, fee: r.fee.toString() })) },
    };
  });

  app.post('/', async (request, reply) => {
    const { role } = (request as any).user;
    if (role !== 'ADMIN') return reply.status(403).send({ code: 0, msg: '无权操作' });

    const parsed = createSchema.safeParse(request.body);
    if (!parsed.success) return reply.status(400).send({ code: 0, msg: parsed.error.issues[0]?.message ?? '参数错误' });

    const bill = await prisma.logisticsBill.create({ data: parsed.data as any });
    return reply.send({ code: 1, msg: '创建成功', data: { ...bill, fee: bill.fee.toString() } });
  });

  app.put('/:id', async (request, reply) => {
    const { role } = (request as any).user;
    if (role !== 'ADMIN') return reply.status(403).send({ code: 0, msg: '无权操作' });

    const { id } = request.params as { id: string };
    const parsed = updateBillSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ code: 0, msg: parsed.error.issues[0]?.message ?? '参数格式无效' });
    }

    const data: Record<string, unknown> = {};
    if (parsed.data.weight !== undefined) data.weight = parsed.data.weight;
    if (parsed.data.fee !== undefined) data.fee = parsed.data.fee;
    if (parsed.data.country !== undefined) data.country = parsed.data.country;
    if (parsed.data.shippingMethod !== undefined) data.shippingMethod = parsed.data.shippingMethod;
    if (parsed.data.remark !== undefined) data.remark = parsed.data.remark;

    const updated = await prisma.logisticsBill.updateMany({
      where: { id, status: 'pending' },
      data,
    });
    if (updated.count === 0) {
      const existing = await prisma.logisticsBill.findUnique({ where: { id }, select: { id: true, status: true } });
      if (!existing) return reply.status(404).send({ code: 0, msg: '账单不存在' });
      return reply.status(409).send({ code: 0, msg: `当前账单状态为 ${existing.status}，已结算账单不可修改` });
    }
    const bill = await prisma.logisticsBill.findUnique({ where: { id } });
    return reply.send({ code: 1, msg: '更新成功', data: bill ? { ...bill, fee: bill.fee.toString() } : null });
  });

  app.delete('/:id', async (request, reply) => {
    const { role } = (request as any).user;
    if (role !== 'ADMIN') return reply.status(403).send({ code: 0, msg: '无权操作' });

    const { id } = request.params as { id: string };
    const deleted = await prisma.logisticsBill.deleteMany({ where: { id, status: 'pending' } });
    if (deleted.count === 0) {
      const existing = await prisma.logisticsBill.findUnique({ where: { id }, select: { id: true, status: true } });
      if (!existing) return reply.status(404).send({ code: 0, msg: '账单不存在' });
      return reply.status(409).send({ code: 0, msg: `当前账单状态为 ${existing.status}，已结算账单不可删除` });
    }
    return reply.send({ code: 1, msg: '删除成功' });
  });

  // 按店铺汇总
  app.get('/summary', async (request) => {
    const { userId, role } = (request as any).user;
    const userShops = await prisma.shop.findMany({
      where: role === 'ADMIN' ? {} : { userId },
      select: { id: true, name: true, platform: true },
    });

    const results = await Promise.all(
      userShops.map(async (shop) => {
        const agg = await prisma.logisticsBill.aggregate({
          where: { shopId: shop.id },
          _sum: { fee: true },
          _count: true,
        });
        const pending = await prisma.logisticsBill.aggregate({
          where: { shopId: shop.id, status: 'pending' },
          _sum: { fee: true },
          _count: true,
        });
        return {
          shopId: shop.id,
          shopName: shop.name,
          platform: shop.platform,
          totalCount: agg._count,
          totalFee: agg._sum.fee?.toString() ?? '0',
          pendingCount: pending._count,
          pendingFee: pending._sum.fee?.toString() ?? '0',
        };
      }),
    );

    return { code: 1, msg: 'ok', data: results };
  });

  // 批量结算
  app.post('/settle', async (request, reply) => {
    const { role } = (request as any).user;
    if (role !== 'ADMIN') return reply.status(403).send({ code: 0, msg: '无权操作' });

    const { ids } = request.body as { ids: string[] };
    const uniqueIds = [...new Set((Array.isArray(ids) ? ids : []).map((v) => String(v || '').trim()).filter(Boolean))];
    if (!uniqueIds.length) return reply.status(400).send({ code: 0, msg: '请选择账单' });

    const settled = await prisma.logisticsBill.updateMany({
      where: { id: { in: uniqueIds }, status: 'pending' },
      data: { status: 'settled', settledAt: new Date() },
    });
    const skippedCount = uniqueIds.length - settled.count;

    return reply.send({
      code: 1,
      msg: skippedCount > 0 ? `已结算 ${settled.count} 条，跳过 ${skippedCount} 条非待结算账单` : `已结算 ${settled.count} 条`,
      data: { settledCount: settled.count, skippedCount, requestedCount: uniqueIds.length },
    });
  });
}
