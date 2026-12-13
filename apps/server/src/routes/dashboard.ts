import type { FastifyInstance } from 'fastify';
import { authenticate } from '../lib/auth.js';
import { prisma } from '../lib/prisma.js';

export async function dashboardRoutes(app: FastifyInstance) {
  app.addHook('preHandler', authenticate);

  app.get('/stats', async (request) => {
    const { userId } = (request as any).user;
    const userShops = await prisma.shop.findMany({
      where: { userId, status: { not: 'DISABLED' } },
      select: { id: true },
    });
    const shopIds = userShops.map((s) => s.id);

    const shopCount = shopIds.length;
    const productCount = shopIds.length > 0
      ? await prisma.product.count({ where: { shopId: { in: shopIds } } })
      : 0;

    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const orderCount = shopIds.length > 0
      ? await prisma.order.count({ where: { shopId: { in: shopIds } } })
      : 0;

    const pendingOrders = shopIds.length > 0
      ? await prisma.order.count({
          where: { shopId: { in: shopIds }, status: { in: ['awaiting_packaging', 'awaiting_deliver'] } },
        })
      : 0;

    const now = new Date();
    const last24h = new Date(now.getTime() - 24 * 60 * 60 * 1000);

    const overdueOrders = shopIds.length > 0
      ? await prisma.order.count({
          where: {
            shopId: { in: shopIds },
            status: { in: ['awaiting_packaging', 'awaiting_deliver'] },
            shipmentDate: { lt: now },
          },
        })
      : 0;

    const [failedListingJobs, runningListingJobs] = shopIds.length > 0 && prisma.syncJob?.count
      ? await Promise.all([
          prisma.syncJob.count({
            where: {
              shopId: { in: shopIds },
              type: 'PRODUCT_PUSH',
              status: 'FAILED',
              createdAt: { gte: last24h },
            },
          }),
          prisma.syncJob.count({
            where: {
              shopId: { in: shopIds },
              type: 'PRODUCT_PUSH',
              status: { in: ['PENDING', 'RUNNING'] },
            },
          }),
        ])
      : [0, 0];

    const todayRevenue = shopIds.length > 0
      ? await prisma.order.aggregate({
          where: { shopId: { in: shopIds }, createdAt: { gte: today }, status: { not: 'cancelled' } },
          _sum: { totalAmount: true },
        })
      : { _sum: { totalAmount: null } };

    return {
      code: 1,
      msg: 'ok',
      data: {
        shopCount,
        productCount,
        orderCount,
        pendingOrders,
        overdueOrders,
        failedListingJobs,
        runningListingJobs,
        todayRevenue: todayRevenue._sum.totalAmount?.toString() ?? '0',
      },
    };
  });

  app.get('/order-trend', async (request) => {
    const { userId } = (request as any).user;
    const query = request.query as { days?: string };
    const days = Math.min(90, Math.max(7, Number(query.days) || 14));

    const userShops = await prisma.shop.findMany({
      where: { userId, status: { not: 'DISABLED' } },
      select: { id: true },
    });
    const shopIds = userShops.map((s) => s.id);

    if (shopIds.length === 0) {
      return { code: 1, msg: 'ok', data: [] };
    }

    const since = new Date();
    since.setUTCHours(0, 0, 0, 0);
    since.setUTCDate(since.getUTCDate() - (days - 1));

    const orders = await prisma.order.findMany({
      where: { shopId: { in: shopIds }, createdAt: { gte: since } },
      select: { createdAt: true, totalAmount: true, status: true },
    });

    const dayMap: Record<string, { count: number; revenue: number }> = {};
    for (let i = 0; i < days; i++) {
      const d = new Date(since);
      d.setUTCDate(d.getUTCDate() + i);
      const key = d.toISOString().slice(0, 10);
      dayMap[key] = { count: 0, revenue: 0 };
    }

    for (const order of orders) {
      const key = order.createdAt.toISOString().slice(0, 10);
      if (dayMap[key]) {
        dayMap[key].count++;
        if (order.status !== 'cancelled') {
          dayMap[key].revenue += Number(order.totalAmount ?? 0);
        }
      }
    }

    const trend = Object.entries(dayMap).map(([date, val]) => ({
      date,
      orders: val.count,
      revenue: Math.round(val.revenue * 100) / 100,
    }));

    return { code: 1, msg: 'ok', data: trend };
  });
}
