import type { FastifyInstance } from 'fastify';
import { authenticate } from '../lib/auth.js';
import { requireFeatureEntitlement } from '../lib/entitlement.js';
import { prisma } from '../lib/prisma.js';
import { platformShopScopeSchema } from '../services/platform-shop-scope.js';

export function escapeCsv(value: string | null | undefined): string {
  if (value == null) return '';
  let str = String(value);
  // 防御 CSV 公式注入（保留合法负数如 -99.00）
  if (/^[=+@\t\r]/.test(str) || /^-[^0-9.]/.test(str)) {
    str = `'${str}`;
  }
  if (str.includes(',') || str.includes('"') || str.includes('\n') || str.includes('\r')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function parseOptionalExportDate(raw: string | undefined): { valid: true; date: Date | null } | { valid: false } {
  if (!raw || !raw.trim()) return { valid: true, date: null };
  const date = new Date(raw.trim());
  if (Number.isNaN(date.getTime())) return { valid: false };
  return { valid: true, date };
}

export async function exportRoutes(app: FastifyInstance) {
  app.addHook('preHandler', authenticate);
  app.addHook('preHandler', requireFeatureEntitlement('batch_export'));

  app.get('/orders', async (request, reply) => {
    const { userId, role } = (request as any).user;
    const query = request.query as { shopId?: string; startDate?: string; endDate?: string };
    const scope = platformShopScopeSchema.safeParse(request.query);
    if (!scope.success) return reply.status(400).send({ code: 0, msg: '平台或店铺参数无效' });
    const where: Record<string, unknown> = {};

    if (role !== 'ADMIN') {
      const userShops = await prisma.shop.findMany({ where: { userId, status: { not: 'DISABLED' } }, select: { id: true } });
      const shopIds = userShops.map((s) => s.id);
      if (query.shopId) {
        if (!shopIds.includes(query.shopId)) {
          return reply.status(403).send({ code: 0, msg: '无权导出该店铺数据' });
        }
        where.shopId = query.shopId;
      } else {
        where.shopId = { in: shopIds };
      }
    } else if (query.shopId) {
      where.shopId = query.shopId;
    }
    where.shop = { status: { not: 'DISABLED' }, ...(scope.data.platform ? { platform: scope.data.platform } : {}) };

    const parsedStart = parseOptionalExportDate(query.startDate);
    const parsedEnd = parseOptionalExportDate(query.endDate);
    if (!parsedStart.valid || !parsedEnd.valid) {
      return reply.status(400).send({ code: 0, msg: '日期筛选格式无效，请使用 YYYY-MM-DD' });
    }
    if (parsedStart.date) where.createdAt = { ...(where.createdAt as any || {}), gte: parsedStart.date };
    if (parsedEnd.date) {
      const end = new Date(parsedEnd.date.getTime());
      end.setDate(end.getDate() + 1);
      where.createdAt = { ...(where.createdAt as any || {}), lt: end };
    }

    const orders = await prisma.order.findMany({
      where: where as any,
      include: { shop: { select: { name: true, platform: true } } },
      orderBy: { createdAt: 'desc' },
      take: 10000,
    });

    const header = ['订单号', '发货单号', '店铺', '平台', '状态', '金额', '币种', '物流单号', '物流方式', '创建时间'];
    const rows = orders.map((o) => [
      escapeCsv(o.platformOrderId),
      escapeCsv(o.postingNumber),
      escapeCsv(o.shop.name),
      escapeCsv(o.shop.platform),
      escapeCsv(o.status),
      escapeCsv(o.totalAmount?.toString()),
      escapeCsv(o.currency),
      escapeCsv(o.trackingNumber),
      escapeCsv(o.shippingMethod),
      escapeCsv(o.createdAt.toISOString().slice(0, 19).replace('T', ' ')),
    ].join(','));

    const csv = '﻿' + [header.join(','), ...rows].join('\r\n');
    reply.header('Content-Type', 'text/csv; charset=utf-8');
    reply.header('Content-Disposition', `attachment; filename="orders_${new Date().toISOString().slice(0, 10)}.csv"`);
    return reply.send(csv);
  });

  app.get('/transactions', async (request, reply) => {
    const { userId, role } = (request as any).user;
    const query = request.query as { startDate?: string; endDate?: string };

    const where: Record<string, unknown> = {};
    if (role !== 'ADMIN') {
      const account = await prisma.userAccount.findUnique({ where: { userId } });
      if (!account) {
        reply.header('Content-Type', 'text/csv; charset=utf-8');
        reply.header('Content-Disposition', 'attachment; filename="transactions.csv"');
        return reply.send('﻿类型,金额,余额,关联订单,说明,时间\r\n');
      }
      where.accountId = account.id;
    }

    const parsedStart = parseOptionalExportDate(query.startDate);
    const parsedEnd = parseOptionalExportDate(query.endDate);
    if (!parsedStart.valid || !parsedEnd.valid) {
      return reply.status(400).send({ code: 0, msg: '日期筛选格式无效，请使用 YYYY-MM-DD' });
    }
    if (parsedStart.date) where.createdAt = { ...(where.createdAt as any || {}), gte: parsedStart.date };
    if (parsedEnd.date) {
      const end = new Date(parsedEnd.date.getTime());
      end.setDate(end.getDate() + 1);
      where.createdAt = { ...(where.createdAt as any || {}), lt: end };
    }

    const transactions = await prisma.transaction.findMany({
      where: where as any,
      orderBy: { createdAt: 'desc' },
      take: 10000,
    });

    const typeLabels: Record<string, string> = {
      recharge: '充值', deduct_service: '服务费', deduct_shipping: '快递费',
      refund: '退款', adjustment: '调整',
    };

    const header = ['类型', '金额', '余额', '关联订单', '说明', '时间'];
    const rows = transactions.map((t) => [
      escapeCsv(typeLabels[t.type] || t.type),
      escapeCsv(t.amount.toString()),
      escapeCsv(t.balanceAfter.toString()),
      escapeCsv(t.orderId),
      escapeCsv(t.description),
      escapeCsv(t.createdAt.toISOString().slice(0, 19).replace('T', ' ')),
    ].join(','));

    const csv = '﻿' + [header.join(','), ...rows].join('\r\n');
    reply.header('Content-Type', 'text/csv; charset=utf-8');
    reply.header('Content-Disposition', `attachment; filename="transactions_${new Date().toISOString().slice(0, 10)}.csv"`);
    return reply.send(csv);
  });
}
