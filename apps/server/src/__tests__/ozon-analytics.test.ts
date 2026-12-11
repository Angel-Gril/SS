import Fastify from 'fastify';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockPrisma = vi.hoisted(() => ({
  ozonAnalyticsCache: {
    create: vi.fn(),
    createMany: vi.fn(),
    findFirst: vi.fn(),
    findMany: vi.fn(),
    deleteMany: vi.fn(),
  },
}));

vi.mock('../lib/prisma.js', () => ({ prisma: mockPrisma }));
vi.mock('../lib/auth.js', () => ({
  authenticate: async (request: any) => {
    request.user = { userId: 'user-reader', actorUserId: 'user-reader', role: 'USER' };
  },
}));

import {
  ANALYTICS_CACHE_TTL_MS,
  dedupeCacheItems,
  normalizeSkus,
  ozonAnalyticsRoutes,
  sanitizeSharedOzonMetrics,
} from '../routes/ozon-analytics.js';

describe('ozon analytics helpers & 24h shared sanitized cache (Stage C1)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('normalizes and deduplicates sku lists', () => {
    expect(normalizeSkus([' 123 ', '123', '', null, '456', '456'])).toEqual(['123', '456']);
  });

  it('limits batch cache items to the latest sku entry', () => {
    expect(dedupeCacheItems([
      { sku: '123', metrics: { a: 1 }, source: 'public-api' },
      { sku: '123', metrics: { a: 2 }, source: 'seller-analytics' },
      { sku: '456', metrics: { b: 1 }, source: 'seller-search' },
    ])).toEqual([
      { sku: '123', metrics: { a: 2 }, source: 'seller-analytics' },
      { sku: '456', metrics: { b: 1 }, source: 'seller-search' },
    ]);
  });

  it('uses 24h TTL and strips private fields from shared market metrics', () => {
    expect(ANALYTICS_CACHE_TTL_MS).toBe(24 * 60 * 60 * 1000);
    const cleaned = sanitizeSharedOzonMetrics({
      sku: '123456',
      soldCount: 88,
      soldSum: 45000,
      weightGrams: 350,
      cookie: 'secret-cookie',
      companyId: 'private-company-id',
      token: 'bearer-secret',
      sellerOffers: [{ sellerName: 'S1', price: 999 }],
    });
    expect(cleaned).toMatchObject({ sku: '123456', soldCount: 88, soldSum: 45000, weightGrams: 350 });
    expect(cleaned).not.toHaveProperty('cookie');
    expect(cleaned).not.toHaveProperty('companyId');
    expect(cleaned).not.toHaveProperty('token');
  });

  it('POST /cache/batch uses createMany with sanitized metrics and 24h expiry', async () => {
    const app = Fastify();
    await app.register(ozonAnalyticsRoutes, { prefix: '/api/ozon-analytics' });
    mockPrisma.ozonAnalyticsCache.createMany.mockResolvedValue({ count: 2 });

    const res = await app.inject({
      method: 'POST',
      url: '/api/ozon-analytics/cache/batch',
      payload: {
        items: [
          { sku: '101', source: 'seller-analytics', metrics: { soldCount: 12, token: 'leak' } },
          { sku: '102', source: 'seller-search', metrics: { brand: 'Acme', cookie: 'leak' } },
        ],
      },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ code: 1, data: { saved: 2 } });
    expect(mockPrisma.ozonAnalyticsCache.createMany).toHaveBeenCalledTimes(1);
    const rows = mockPrisma.ozonAnalyticsCache.createMany.mock.calls[0]![0].data;
    expect(rows).toHaveLength(2);
    expect(rows[0].metrics).toEqual({ soldCount: 12 });
    expect(rows[1].metrics).toEqual({ brand: 'Acme' });
    expect(rows[0].expiresAt.getTime() - Date.now()).toBeGreaterThan(23 * 3600 * 1000);
    await app.close();
  });

  it('POST /cache/batch-get shares unexpired sanitized market snapshots across users', async () => {
    const app = Fastify();
    await app.register(ozonAnalyticsRoutes, { prefix: '/api/ozon-analytics' });
    const now = new Date();
    mockPrisma.ozonAnalyticsCache.findMany.mockResolvedValue([
      {
        userId: 'user-premium-contributor',
        sku: '101',
        source: 'seller-analytics',
        metrics: { soldCount: 42, soldSum: 12000, cookie: 'must-strip' },
        capturedAt: now,
      },
    ]);

    const res = await app.inject({
      method: 'POST',
      url: '/api/ozon-analytics/cache/batch-get',
      payload: { skus: ['101', '999'] },
    });
    expect(res.statusCode).toBe(200);
    const queryWhere = mockPrisma.ozonAnalyticsCache.findMany.mock.calls[0]![0].where;
    expect(queryWhere.userId).toBeUndefined();
    const data = res.json().data;
    expect(data['101']).toMatchObject({
      sku: '101',
      source: 'seller-analytics',
      shared: true,
      metrics: { soldCount: 42, soldSum: 12000 },
    });
    expect(data['101'].metrics).not.toHaveProperty('cookie');
    await app.close();
  });
});
