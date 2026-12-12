import Fastify from 'fastify';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockPrisma = vi.hoisted(() => ({
  supplyGoods: {
    findMany: vi.fn(),
  },
}));

vi.mock('../lib/prisma.js', () => ({ prisma: mockPrisma }));
vi.mock('../lib/auth.js', () => ({
  authenticate: async (request: any) => {
    request.user = { userId: 'user-batch-1', actorUserId: 'user-batch-1', role: 'USER' };
  },
}));

import { collectRoutes } from '../routes/collect.js';

describe('Stage 4B: POST /api/collect/by-skus batch lookup', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('returns visible collected items matched by parent sku, sourceProductId, or child variant sku in one batch request', async () => {
    mockPrisma.supplyGoods.findMany.mockResolvedValue([
      {
        id: 'goods-1',
        userId: 'user-batch-1',
        sku: '1502334613',
        sourceProductId: '1502334613',
        title: 'Parent Item 1',
        purchasePrice: { toString: () => '48.25' },
        originalPrice: null,
        exchangeRateUsed: null,
        images: ['https://cdn.example/1.jpg'],
        variants: [
          { sku: '1502334613', color: 'black' },
          { sku: '1502334699', color: 'white' },
        ],
        metadata: { descriptionCategoryId: 17028922, typeId: 93244 },
        status: 'collected',
        updatedAt: new Date('2026-12-13T00:00:00Z'),
      },
      {
        id: 'goods-ephemeral',
        userId: 'user-batch-1',
        sku: '1502334613',
        sourceProductId: '1502334613',
        title: 'Ephemeral Hidden',
        metadata: { ephemeralListing: true },
        status: 'collected',
        updatedAt: new Date('2026-12-13T01:00:00Z'),
      },
    ]);

    const app = Fastify();
    await app.register(collectRoutes, { prefix: '/api/collect' });

    const res = await app.inject({
      method: 'POST',
      url: '/api/collect/by-skus',
      payload: { skus: ['1502334613', '1502334699'] },
    });

    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.code).toBe(1);
    expect(body.data.rows).toHaveLength(1);
    expect(body.data.rows[0].id).toBe('goods-1');
    expect(body.data.rows[0].purchasePrice).toBe('48.25');
    expect(body.data.rows[0].variants).toHaveLength(2);
    expect(body.data.matchedBySku['1502334613']).toBe('goods-1');
    expect(body.data.matchedBySku['1502334699']).toBe('goods-1');

    const badRes = await app.inject({
      method: 'POST',
      url: '/api/collect/by-skus',
      payload: { skus: [] },
    });
    expect(badRes.statusCode).toBe(400);
  });
});
