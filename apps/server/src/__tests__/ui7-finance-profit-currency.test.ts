import Fastify from 'fastify';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockPrisma = vi.hoisted(() => ({
  shop: { findMany: vi.fn() },
  order: { findMany: vi.fn() },
  supplyGoods: { findMany: vi.fn() },
  user: { findUnique: vi.fn() },
  transaction: { findMany: vi.fn(), count: vi.fn() },
  logisticsBill: { findMany: vi.fn(), count: vi.fn() },
}));

vi.mock('../lib/prisma.js', () => ({ prisma: mockPrisma }));
vi.mock('../lib/auth.js', () => ({
  authenticate: async (request: any) => {
    request.user = { userId: 'user-1', role: 'USER' };
  },
}));

import { financeRoutes } from '../routes/finance.js';

describe('UI-7: GET /api/finance/profit currency, purchaseAmount, and endDate accuracy', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('does not multiply CNY orders by RUB exchangeRate, prefers order.purchaseAmount, and includes full endDate day', async () => {
    const app = Fastify();
    await app.register(financeRoutes, { prefix: '/api/finance' });

    mockPrisma.shop.findMany.mockResolvedValue([{ id: 'shop-1', name: 'bini', platform: 'OZON', config: {} }]);
    mockPrisma.supplyGoods.findMany.mockResolvedValue([{ sku: 'SKU-RUB', purchasePrice: 30 }]);
    mockPrisma.order.findMany.mockResolvedValue([
      {
        id: 'ord-cny',
        postingNumber: 'P-CNY',
        totalAmount: 100,
        currency: 'CNY',
        purchaseAmount: 40,
        items: [{ offer_id: 'SKU-CNY', quantity: 1 }],
        createdAt: new Date('2026-12-13T12:00:00.000Z'),
        shop: { name: 'bini', platform: 'OZON' },
      },
      {
        id: 'ord-rub',
        postingNumber: 'P-RUB',
        totalAmount: 1000,
        currency: 'RUB',
        purchaseAmount: null,
        items: [{ offer_id: 'SKU-RUB', quantity: 1 }],
        createdAt: new Date('2026-12-13T15:00:00.000Z'),
        shop: { name: 'bini', platform: 'OZON' },
      },
    ]);

    const res = await app.inject({
      method: 'GET',
      url: '/api/finance/profit?startDate=2026-12-01&endDate=2026-12-13&commissionRate=0.15&exchangeRate=0.08&shippingCost=10',
    });

    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.code).toBe(1);

    // Check endDate includes full day (23:59:59.999Z)
    const whereArg = mockPrisma.order.findMany.mock.calls[0]?.[0]?.where;
    expect(whereArg.createdAt.lte.toISOString()).toBe('2026-12-13T23:59:59.999Z');

    // CNY order: revenue=100, commission=15, purchase=40, shipping=10 => profit=35
    const cnyRow = body.data.rows.find((r: any) => r.id === 'ord-cny');
    expect(cnyRow.revenue).toBe('100.00');
    expect(cnyRow.purchaseCost).toBe('40.00');
    expect(cnyRow.commission).toBe('15.00');
    expect(cnyRow.profit).toBe('35.00');

    // RUB order: 1000 * 0.08 = 80 CNY, commission=12, purchase(from supplyGoods)=30, shipping=10 => profit=28
    const rubRow = body.data.rows.find((r: any) => r.id === 'ord-rub');
    expect(rubRow.revenue).toBe('80.00');
    expect(rubRow.purchaseCost).toBe('30.00');
    expect(rubRow.commission).toBe('12.00');
    expect(rubRow.profit).toBe('28.00');

    await app.close();
  });
});
