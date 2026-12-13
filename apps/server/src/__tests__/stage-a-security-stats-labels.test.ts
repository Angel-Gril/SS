import Fastify from 'fastify';
import { PDFDocument } from 'pdf-lib';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mockPrisma = vi.hoisted(() => ({
  shop: { findMany: vi.fn(), findFirst: vi.fn() },
  order: {
    findMany: vi.fn(),
    findFirst: vi.fn(),
    findUnique: vi.fn(),
    count: vi.fn(),
    aggregate: vi.fn(),
    update: vi.fn(),
  },
  product: { count: vi.fn() },
  return: { findMany: vi.fn() },
  orderCostSnapshot: { findMany: vi.fn() },
  accountMonthlyStat: {
    findMany: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    deleteMany: vi.fn(),
    upsert: vi.fn(),
  },
  user: { findUnique: vi.fn() },
  cainiaoPackage: {
    findFirst: vi.fn(),
    findMany: vi.fn(),
    update: vi.fn(),
    upsert: vi.fn(),
  },
  warehouseLog: {
    findMany: vi.fn(),
    create: vi.fn(),
    createMany: vi.fn(),
  },
  supplyGoods: {
    count: vi.fn(),
    findMany: vi.fn(),
    aggregate: vi.fn(),
  },
  exchangeRate: {
    findFirst: vi.fn(),
  },
  syncJob: {
    count: vi.fn(),
  },
  $transaction: vi.fn(async (arg: any) => (typeof arg === 'function' ? arg(mockPrisma) : Promise.all(arg))),
}));

const mockFetchLabelAsync = vi.hoisted(() => vi.fn());
const mockReadEffectiveFinanceTransactions = vi.hoisted(() => vi.fn());

vi.mock('../lib/prisma.js', () => ({ prisma: mockPrisma }));
vi.mock('../lib/auth.js', () => ({
  authenticate: async (request: any) => {
    request.user = { userId: 'user-owner', actorUserId: 'user-owner', role: 'USER' };
  },
}));
vi.mock('../lib/crypto.js', () => ({ decrypt: (v: string) => v }));
vi.mock('../services/ozon-label.js', () => ({ fetchLabelAsync: mockFetchLabelAsync }));
vi.mock('../services/ozon-finance-accrual.js', () => ({
  readEffectiveFinanceTransactions: mockReadEffectiveFinanceTransactions,
}));

import { orderAnalyticsRoutes } from '../routes/order/analytics.js';
import { orderRoutes } from '../routes/order.js';
import { logisticsRoutes } from '../routes/logistics.js';
import { dashboardRoutes } from '../routes/dashboard.js';
import { supplyRoutes } from '../routes/supply.js';
import { aggregateMonthlyStats } from '../services/monthly-stats.js';

async function makeOnePagePdf(label: string): Promise<Buffer> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([200, 300]);
  page.drawText(label, { x: 20, y: 150, size: 12 });
  return Buffer.from(await doc.save());
}

describe('Stage A: security, revenue accuracy, monthly stats, cross-shop labels, supply summary', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockPrisma.$transaction.mockImplementation(async (arg: any) => (
      typeof arg === 'function' ? arg(mockPrisma) : Promise.all(arg)
    ));
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('A1-1: GET /api/orders/analytics/trend rejects foreign shopId instead of leaking another user orders', async () => {
    const app = Fastify();
    await app.register(orderAnalyticsRoutes, { prefix: '/api/orders' });
    mockPrisma.shop.findMany.mockResolvedValue([{ id: 'shop-mine' }]);
    mockPrisma.order.findMany.mockResolvedValue([
      { createdAt: new Date(), totalAmount: 9999, status: 'delivered' },
    ]);

    const res = await app.inject({
      method: 'GET',
      url: '/api/orders/analytics/trend?days=7&shopId=shop-foreign-victim',
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.code).toBe(1);
    expect(mockPrisma.order.findMany).not.toHaveBeenCalled();
    expect(body.data.trend.every((row: any) => row.orders === 0 && row.revenue === 0)).toBe(true);
    await app.close();
  });

  it('A1-2: POST /api/logistics/cainiao-packages/:id/bind refuses orders owned by another user', async () => {
    const app = Fastify();
    await app.register(logisticsRoutes, { prefix: '/api/logistics' });
    mockPrisma.cainiaoPackage.findFirst.mockResolvedValue({
      id: 'pkg-1', userId: 'user-owner', trackingNumber: 'SF1234567890', carrier: '顺丰',
    });
    mockPrisma.order.findFirst.mockResolvedValue(null);

    const res = await app.inject({
      method: 'POST',
      url: '/api/logistics/cainiao-packages/pkg-1/bind',
      payload: { orderId: 'order-foreign-victim' },
    });
    expect(res.statusCode).toBe(404);
    expect(mockPrisma.order.update).not.toHaveBeenCalled();
    expect(mockPrisma.cainiaoPackage.update).not.toHaveBeenCalled();
    await app.close();
  });

  it('A2: aggregateMonthlyStats deduplicates returns by postingNumber and updates existing null-shopId summary without duplicating rows', async () => {
    mockPrisma.user.findUnique.mockResolvedValue({ accountCode: null });
    mockPrisma.shop.findMany.mockResolvedValue([{ id: 'shop-1', name: 'Shop 1' }]);
    mockPrisma.orderCostSnapshot.findMany.mockResolvedValue([]);
    mockPrisma.order.findMany.mockResolvedValue([
      { id: 'o1', postingNumber: 'P-100', status: 'returned', totalAmount: 100 },
      { id: 'o2', postingNumber: 'P-200', status: 'delivered', totalAmount: 200 },
    ]);
    mockPrisma.return.findMany.mockResolvedValue([
      { postingNumber: 'P-100', amount: 100 }, // duplicate of o1
      { postingNumber: 'P-300', amount: 50 },  // distinct return
    ]);
    mockReadEffectiveFinanceTransactions.mockResolvedValue([]);
    mockPrisma.accountMonthlyStat.findMany
      .mockResolvedValueOnce([{ id: 'stat-shop-1' }])
      .mockResolvedValueOnce([{ id: 'stat-summary-latest' }, { id: 'stat-summary-dup' }]);
    mockPrisma.accountMonthlyStat.update.mockResolvedValue({});
    mockPrisma.accountMonthlyStat.deleteMany.mockResolvedValue({ count: 1 });

    await aggregateMonthlyStats('user-owner', '2026-12');

    // Never uses broken upsert with shopId: ''
    expect(mockPrisma.accountMonthlyStat.upsert).not.toHaveBeenCalled();
    // Deduplicates P-100 return so returnedCount is 2 (P-100 + P-300), not 3
    const shopUpdateCall = mockPrisma.accountMonthlyStat.update.mock.calls.find(
      (call) => call[0]?.where?.id === 'stat-shop-1',
    );
    expect(shopUpdateCall).toBeTruthy();
    expect(shopUpdateCall![0].data.metrics.returnedCount).toBe(2);
    expect(shopUpdateCall![0].data.metrics.returnedAmount).toBe(150);

    // Cleans duplicate null-shopId summary row
    expect(mockPrisma.accountMonthlyStat.deleteMany).toHaveBeenCalledWith({
      where: { id: { in: ['stat-summary-dup'] } },
    });
  });

  it('A3: dashboard and order stats exclude cancelled orders from revenue', async () => {
    const app = Fastify();
    await app.register(dashboardRoutes, { prefix: '/api/dashboard' });
    await app.register(orderAnalyticsRoutes, { prefix: '/api/orders' });

    mockPrisma.shop.findMany.mockResolvedValue([{ id: 'shop-1', name: 'S1', platform: 'OZON', balance: 0 }]);
    mockPrisma.product.count.mockResolvedValue(5);
    mockPrisma.order.count.mockResolvedValue(2);
    mockPrisma.order.aggregate.mockResolvedValue({ _sum: { totalAmount: 300 } });
    mockPrisma.order.findMany.mockResolvedValue([
      { createdAt: new Date(), totalAmount: 300, status: 'delivered' },
      { createdAt: new Date(), totalAmount: 900, status: 'cancelled' },
    ]);

    const dashStats = await app.inject({ method: 'GET', url: '/api/dashboard/stats' });
    expect(dashStats.statusCode).toBe(200);
    expect(mockPrisma.order.aggregate).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ status: { not: 'cancelled' } }),
    }));

    const dashTrend = await app.inject({ method: 'GET', url: '/api/dashboard/order-trend?days=7' });
    expect(dashTrend.statusCode).toBe(200);
    const totalTrendRevenue = dashTrend.json().data.reduce((sum: number, d: any) => sum + d.revenue, 0);
    expect(totalTrendRevenue).toBe(300);

    mockPrisma.order.aggregate.mockClear();
    const orderStats = await app.inject({ method: 'GET', url: '/api/orders/stats' });
    expect(orderStats.statusCode).toBe(200);
    expect(mockPrisma.order.aggregate).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ status: { not: 'cancelled' } }),
    }));
    await app.close();
  });

  it('A4: GET /api/orders/analytics/monthly-summary aggregates monthly orders and valid GMV safely scoped to owner', async () => {
    const app = Fastify();
    await app.register(orderAnalyticsRoutes, { prefix: '/api/orders' });

    const now = new Date();
    const ym = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
    mockPrisma.shop.findMany.mockResolvedValue([{ id: 'shop-1', name: 'S1', platform: 'OZON' }]);
    mockPrisma.order.findMany.mockResolvedValue([
      { createdAt: now, totalAmount: 500, status: 'delivered', shopId: 'shop-1' },
      { createdAt: now, totalAmount: 200, status: 'cancelled', shopId: 'shop-1' },
    ]);
    mockPrisma.accountMonthlyStat.findMany.mockResolvedValue([
      { yearMonth: ym, shopId: null, metrics: { profitCny: 120, marginPct: 24, saleAmountCny: 500 }, computedAt: now },
    ]);

    const res = await app.inject({ method: 'GET', url: '/api/orders/analytics/monthly-summary?months=6' });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.code).toBe(1);
    expect(body.data.months).toHaveLength(6);
    const current = body.data.months.find((m: any) => m.yearMonth === ym);
    expect(current).toMatchObject({
      yearMonth: ym,
      totalOrders: 2,
      validOrders: 1,
      cancelledOrders: 1,
      validRevenue: 500,
      profitCny: 120,
    });
    await app.close();
  });

  it('A5: POST /api/orders/labels merges PDF labels across multiple shops in one download', async () => {
    const app = Fastify();
    await app.register(orderRoutes, { prefix: '/api/orders' });

    const pdfA = await makeOnePagePdf('Shop A Label');
    const pdfB = await makeOnePagePdf('Shop B Label');
    mockFetchLabelAsync
      .mockResolvedValueOnce({ buffer: pdfA, contentType: 'application/pdf' })
      .mockResolvedValueOnce({ buffer: pdfB, contentType: 'application/pdf' });

    mockPrisma.order.findMany.mockResolvedValue([
      {
        id: 'ord-a1', postingNumber: 'POST-A1', trackingNumber: null, internationalTrackingNumber: null,
        shop: { id: 'shop-a', userId: 'user-owner', clientId: '1001', apiKeyEncrypted: 'key-a', platform: 'OZON', status: 'ACTIVE' },
      },
      {
        id: 'ord-b1', postingNumber: 'POST-B1', trackingNumber: null, internationalTrackingNumber: null,
        shop: { id: 'shop-b', userId: 'user-owner', clientId: '1002', apiKeyEncrypted: 'key-b', platform: 'OZON', status: 'ACTIVE' },
      },
    ]);
    mockPrisma.warehouseLog.createMany.mockResolvedValue({ count: 2 });

    const res = await app.inject({
      method: 'POST',
      url: '/api/orders/labels',
      payload: { orderIds: ['ord-a1', 'ord-b1'] },
    });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toContain('application/pdf');
    const merged = await PDFDocument.load(res.rawPayload);
    expect(merged.getPageCount()).toBe(2);
    expect(mockFetchLabelAsync).toHaveBeenCalledTimes(2);
    expect(mockPrisma.warehouseLog.createMany).toHaveBeenCalledTimes(1);
    await app.close();
  });

  it('A6: GET /api/supply returns full-dataset summary alongside paginated rows', async () => {
    const app = Fastify();
    await app.register(supplyRoutes, { prefix: '/api/supply' });

    mockPrisma.supplyGoods.count
      .mockResolvedValueOnce(45) // total
      .mockResolvedValueOnce(7); // unpricedCount
    mockPrisma.supplyGoods.findMany.mockResolvedValue([
      { id: 'sg-1', title: 'Item 1', purchasePrice: 12.5 },
    ]);
    mockPrisma.supplyGoods.aggregate.mockResolvedValue({ _sum: { purchasePrice: 888.5 } });

    const res = await app.inject({ method: 'GET', url: '/api/supply?status=active&limit=20&offset=0' });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.code).toBe(1);
    expect(body.data.total).toBe(45);
    expect(body.data.summary).toEqual({
      totalCount: 45,
      totalPurchaseCost: 888.5,
      unpricedCount: 7,
    });
    await app.close();
  });

  it('UI-6: monthly-summary converts RUB order revenue to CNY before subtracting CNY purchase cost', async () => {
    const app = Fastify();
    await app.register(orderAnalyticsRoutes, { prefix: '/api/orders' });

    const now = new Date();
    const ym = now.toISOString().slice(0, 7);
    mockPrisma.shop.findMany.mockResolvedValue([{ id: 'shop-1', name: 'Shop 1', platform: 'OZON' }]);
    mockPrisma.exchangeRate.findFirst.mockResolvedValue({ rate: 0.08 });
    mockPrisma.accountMonthlyStat.findMany.mockResolvedValue([]);
    mockPrisma.order.findMany.mockResolvedValue([
      // 1000 RUB * 0.08 = 80 CNY revenue, 50 CNY purchase -> 30 CNY estimated gross profit (NOT 950!)
      { createdAt: now, totalAmount: 1000, currency: 'RUB', purchaseAmount: 50, status: 'delivered', shopId: 'shop-1' },
    ]);

    const res = await app.inject({ method: 'GET', url: '/api/orders/analytics/monthly-summary?months=3' });
    expect(res.statusCode).toBe(200);
    const current = res.json().data.months.find((m: any) => m.yearMonth === ym);
    expect(current.validRevenueCny).toBe(80);
    expect(current.purchaseCostCny).toBe(50);
    expect(current.estimatedGrossProfitCny).toBe(30);
    await app.close();
  });
});
