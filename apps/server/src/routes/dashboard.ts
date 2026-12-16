import type { FastifyInstance } from 'fastify';
import { authenticate } from '../lib/auth.js';
import { prisma } from '../lib/prisma.js';

const FX_RATE_CACHE_TTL_MS = 5 * 60 * 1000;
const DASHBOARD_STATS_CACHE_TTL_MS = 15 * 1000;
const DASHBOARD_STATS_CACHE_MAX_ENTRIES = 500;

let cachedRubRate: { value: number; expiresAt: number } | null = null;
const statsCache = new Map<string, { payload: unknown; expiresAt: number }>();

function fxToCny(currency: string | null | undefined, rubRate: number): number {
  const code = String(currency || 'RUB').trim().toUpperCase();
  if (code === 'CNY' || code === 'RMB') return 1;
  if (code === 'USD') return 7.2;
  if (code === 'KZT') return 0.015;
  return rubRate;
}

async function resolveRubToCnyRate(): Promise<number> {
  const isTestEnv = process.env.NODE_ENV === 'test' || Boolean(process.env.VITEST);
  if (!isTestEnv && cachedRubRate && cachedRubRate.expiresAt > Date.now()) {
    return cachedRubRate.value;
  }
  try {
    const row = await Promise.resolve(
      prisma.exchangeRate?.findFirst?.({
        where: { fromCurrency: 'RUB', toCurrency: 'CNY' },
        orderBy: { date: 'desc' },
        select: { rate: true },
      }),
    ).catch(() => null);
    const rate = Number((row as any)?.rate);
    const resolved = Number.isFinite(rate) && rate > 0 ? rate : 0.078;
    if (!isTestEnv) {
      cachedRubRate = { value: resolved, expiresAt: Date.now() + FX_RATE_CACHE_TTL_MS };
    }
    return resolved;
  } catch {
    return 0.078;
  }
}

export async function dashboardRoutes(app: FastifyInstance) {
  app.addHook('preHandler', authenticate);

  app.get('/stats', async (request) => {
    const { userId } = (request as any).user;
    const query = (request.query || {}) as { refresh?: string };
    const bypassCache = query.refresh === '1' || query.refresh === 'true';
    const isTestEnv = process.env.NODE_ENV === 'test' || Boolean(process.env.VITEST);

    if (!isTestEnv && !bypassCache) {
      const hit = statsCache.get(userId);
      if (hit && hit.expiresAt > Date.now()) {
        return hit.payload;
      }
    }

    const userShops = await prisma.shop.findMany({
      where: { userId, status: { not: 'DISABLED' } },
      select: { id: true, config: true },
    });
    const shopIds = userShops.map((s) => s.id);
    const last24hMs = Date.now() - 24 * 60 * 60 * 1000;
    let promotionGuardDeactivated24h = 0;
    let promotionGuardErrorCount = 0;
    for (const s of userShops) {
      const guard = (s as any).config?.promotionAutoGuard;
      if (!guard?.enabled) continue;
      if (guard.lastError) promotionGuardErrorCount += 1;
      const runMs = guard.lastRunAt ? Date.parse(String(guard.lastRunAt)) : 0;
      if (Number.isFinite(runMs) && runMs >= last24hMs) {
        promotionGuardDeactivated24h += Math.max(0, Number(guard.lastDeactivatedCount || 0));
      }
    }

    const shopCount = shopIds.length;
    const now = new Date();
    const today = new Date(now);
    today.setHours(0, 0, 0, 0);
    const last24h = new Date(now.getTime() - 24 * 60 * 60 * 1000);
    const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    const prevMonthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
    const hasSyncJobCount = Boolean(prisma.syncJob?.count);

    // 合并此前 4 轮串行查询为 1 轮并行批查，显著降低工作台首屏 RT
    const [
      productCount,
      orderCount,
      pendingOrders,
      overdueOrders,
      todayRevenue,
      rubRate,
      failedListingJobs,
      runningListingJobs,
      twoMonthOrders,
      prevMonthOverdueOrders,
    ] = await Promise.all([
      shopIds.length > 0 ? prisma.product.count({ where: { shopId: { in: shopIds } } }) : 0,
      shopIds.length > 0 ? prisma.order.count({ where: { shopId: { in: shopIds } } }) : 0,
      shopIds.length > 0
        ? prisma.order.count({
            where: { shopId: { in: shopIds }, status: { in: ['awaiting_packaging', 'awaiting_deliver'] } },
          })
        : 0,
      shopIds.length > 0
        ? prisma.order.count({
            where: {
              shopId: { in: shopIds },
              status: { in: ['awaiting_packaging', 'awaiting_deliver'] },
              shipmentDate: { lt: now },
            },
          })
        : 0,
      shopIds.length > 0
        ? prisma.order.aggregate({
            where: { shopId: { in: shopIds }, createdAt: { gte: today }, status: { not: 'cancelled' } },
            _sum: { totalAmount: true },
          })
        : { _sum: { totalAmount: null } },
      resolveRubToCnyRate(),
      shopIds.length > 0 && hasSyncJobCount
        ? prisma.syncJob.count({
            where: {
              shopId: { in: shopIds },
              type: 'PRODUCT_PUSH',
              status: 'FAILED',
              createdAt: { gte: last24h },
            },
          })
        : 0,
      shopIds.length > 0 && hasSyncJobCount
        ? prisma.syncJob.count({
            where: {
              shopId: { in: shopIds },
              type: 'PRODUCT_PUSH',
              status: { in: ['PENDING', 'RUNNING'] },
            },
          })
        : 0,
      shopIds.length > 0
        ? prisma.order.findMany({
            where: { shopId: { in: shopIds }, createdAt: { gte: prevMonthStart } },
            select: {
              createdAt: true,
              status: true,
              totalAmount: true,
              currency: true,
              purchaseAmount: true,
            },
          })
        : [],
      shopIds.length > 0
        ? prisma.order.count({
            where: {
              shopId: { in: shopIds },
              createdAt: { gte: prevMonthStart, lt: monthStart },
              status: { in: ['awaiting_packaging', 'awaiting_deliver'] },
              shipmentDate: { lt: monthStart },
            },
          })
        : 0,
    ]);

    let monthOrderCount = 0;
    let prevMonthOrderCount = 0;
    let monthRevenueCny = 0;
    let prevMonthRevenueCny = 0;
    let monthPurchaseCostCny = 0;

    for (const order of twoMonthOrders) {
      const isCurrentMonth = order.createdAt >= monthStart;
      const cancelled = order.status === 'cancelled';
      const revCny = cancelled ? 0 : Number(order.totalAmount || 0) * fxToCny(order.currency, rubRate);
      if (isCurrentMonth) {
        monthOrderCount++;
        monthRevenueCny += revCny;
        if (!cancelled) monthPurchaseCostCny += Number(order.purchaseAmount || 0);
      } else {
        prevMonthOrderCount++;
        prevMonthRevenueCny += revCny;
      }
    }

    const round2 = (v: number) => Math.round(v * 100) / 100;
    const monthEstimatedProfitCny = round2(monthRevenueCny - monthPurchaseCostCny);
    const avgOrderValueCny = monthOrderCount > 0 ? round2(monthRevenueCny / monthOrderCount) : 0;

    const payload = {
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
        promotionGuardDeactivated24h,
        promotionGuardErrorCount,
        todayRevenue: todayRevenue._sum.totalAmount?.toString() ?? '0',
        monthOrderCount,
        prevMonthOrderCount,
        monthOverdueOrders: overdueOrders,
        prevMonthOverdueOrders,
        monthRevenueCny: round2(monthRevenueCny),
        prevMonthRevenueCny: round2(prevMonthRevenueCny),
        monthPurchaseCostCny: round2(monthPurchaseCostCny),
        monthEstimatedProfitCny,
        avgOrderValueCny,
      },
    };

    if (!isTestEnv) {
      if (statsCache.size >= DASHBOARD_STATS_CACHE_MAX_ENTRIES) {
        const oldestKey = statsCache.keys().next().value;
        if (oldestKey) statsCache.delete(oldestKey);
      }
      statsCache.set(userId, { payload, expiresAt: Date.now() + DASHBOARD_STATS_CACHE_TTL_MS });
    }

    return payload;
  });

  app.get('/order-trend', async (request) => {
    const { userId } = (request as any).user;
    const query = request.query as { days?: string };
    const days = Math.min(90, Math.max(7, Number(query.days) || 30));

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

    const [orders, rubRate] = await Promise.all([
      prisma.order.findMany({
        where: { shopId: { in: shopIds }, createdAt: { gte: since } },
        select: { createdAt: true, totalAmount: true, currency: true, status: true },
      }),
      resolveRubToCnyRate(),
    ]);

    const dayMap: Record<string, { count: number; revenue: number; revenueCny: number }> = {};
    for (let i = 0; i < days; i++) {
      const d = new Date(since);
      d.setUTCDate(d.getUTCDate() + i);
      const key = d.toISOString().slice(0, 10);
      dayMap[key] = { count: 0, revenue: 0, revenueCny: 0 };
    }

    for (const order of orders) {
      const key = order.createdAt.toISOString().slice(0, 10);
      if (dayMap[key]) {
        dayMap[key].count++;
        if (order.status !== 'cancelled') {
          const amt = Number(order.totalAmount ?? 0);
          dayMap[key].revenue += amt;
          dayMap[key].revenueCny += amt * fxToCny(order.currency, rubRate);
        }
      }
    }

    const trend = Object.entries(dayMap).map(([date, val]) => ({
      date,
      orders: val.count,
      revenue: Math.round(val.revenue * 100) / 100,
      revenueCny: Math.round(val.revenueCny * 100) / 100,
    }));

    return { code: 1, msg: 'ok', data: trend };
  });

  app.get('/profit-ranking', async (request) => {
    const { userId } = (request as any).user;
    const userShops = await prisma.shop.findMany({
      where: { userId, status: { not: 'DISABLED' } },
      select: { id: true },
    });
    const shopIds = userShops.map((s) => s.id);
    if (!shopIds.length) {
      return { code: 1, msg: 'ok', data: { earners: [], losers: [], dailyProfit: [] } };
    }

    const since = new Date();
    since.setUTCHours(0, 0, 0, 0);
    since.setUTCDate(since.getUTCDate() - 29);

    const [orders, supplyGoods, rubRate] = await Promise.all([
      prisma.order.findMany({
        where: { shopId: { in: shopIds }, createdAt: { gte: since }, status: { not: 'cancelled' } },
        select: { createdAt: true, totalAmount: true, currency: true, purchaseAmount: true, items: true },
      }),
      prisma.supplyGoods.findMany({
        where: { userId, purchasePrice: { not: null } },
        select: { sku: true, purchasePrice: true },
      }),
      resolveRubToCnyRate(),
    ]);

    const costMap = new Map<string, number>();
    for (const sg of supplyGoods) {
      if (sg.sku && sg.purchasePrice != null) {
        costMap.set(sg.sku, Number(sg.purchasePrice));
      }
    }

    const skuBuckets = new Map<string, { sku: string; title: string; units: number; revenueCny: number; costCny: number }>();
    const dayProfitMap = new Map<string, { revenueCny: number; profitCny: number }>();

    for (let i = 0; i < 30; i++) {
      const d = new Date(since);
      d.setUTCDate(d.getUTCDate() + i);
      dayProfitMap.set(d.toISOString().slice(0, 10), { revenueCny: 0, profitCny: 0 });
    }

    for (const order of orders) {
      const fx = fxToCny(order.currency, rubRate);
      const orderRevCny = Number(order.totalAmount || 0) * fx;
      const items = Array.isArray(order.items) ? (order.items as any[]) : [];
      const orderCostCny = Number(order.purchaseAmount || 0);

      let inferredCost = orderCostCny;
      if (inferredCost <= 0 && items.length) {
        for (const it of items) {
          const sku = String(it?.offer_id || it?.sku || '').trim();
          const qty = Math.max(1, Number(it?.quantity || 1));
          inferredCost += (costMap.get(sku) || 0) * qty;
        }
      }

      const dayKey = order.createdAt.toISOString().slice(0, 10);
      const dayEntry = dayProfitMap.get(dayKey);
      if (dayEntry) {
        dayEntry.revenueCny += orderRevCny;
        dayEntry.profitCny += orderRevCny - inferredCost;
      }

      const totalQty = items.reduce((acc, it) => acc + Math.max(1, Number(it?.quantity || 1)), 0) || 1;
      for (const it of items) {
        const sku = String(it?.offer_id || it?.sku || '').trim();
        if (!sku) continue;
        const qty = Math.max(1, Number(it?.quantity || 1));
        const share = qty / totalQty;
        const lineRevCny = Number(it?.price || 0) > 0
          ? Number(it.price) * qty * fx
          : orderRevCny * share;
        const lineCostCny = orderCostCny > 0
          ? orderCostCny * share
          : (costMap.get(sku) || 0) * qty;

        const prev = skuBuckets.get(sku) || {
          sku,
          title: String(it?.name || sku).slice(0, 60),
          units: 0,
          revenueCny: 0,
          costCny: 0,
        };
        prev.units += qty;
        prev.revenueCny += lineRevCny;
        prev.costCny += lineCostCny;
        skuBuckets.set(sku, prev);
      }
    }

    const round2 = (v: number) => Math.round(v * 100) / 100;
    const ranked = Array.from(skuBuckets.values()).map((row) => {
      const profitCny = round2(row.revenueCny - row.costCny);
      const marginPct = row.revenueCny > 0 ? round2((profitCny / row.revenueCny) * 100) : 0;
      return {
        sku: row.sku,
        title: row.title,
        units: row.units,
        revenueCny: round2(row.revenueCny),
        costCny: round2(row.costCny),
        profitCny,
        marginPct,
      };
    });

    const earners = [...ranked].sort((a, b) => b.profitCny - a.profitCny).slice(0, 5);
    const losers = [...ranked]
      .filter((r) => r.profitCny < 0 || r.marginPct < 10)
      .sort((a, b) => a.profitCny - b.profitCny)
      .slice(0, 5);

    const dailyProfit = Array.from(dayProfitMap.entries()).map(([date, val]) => ({
      date,
      revenueCny: round2(val.revenueCny),
      profitCny: round2(val.profitCny),
    }));

    return {
      code: 1,
      msg: 'ok',
      data: { earners, losers, dailyProfit },
    };
  });
}
