import Fastify from 'fastify';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockPrisma = vi.hoisted(() => ({
  shop: {
    findUnique: vi.fn(),
    findMany: vi.fn(),
  },
  supplyGoods: {
    findFirst: vi.fn(),
    update: vi.fn(),
  },
  platformCatalogItem: {
    findUnique: vi.fn(),
    update: vi.fn(),
  },
  catalogDistributionListing: {
    findUnique: vi.fn().mockResolvedValue(null),
    upsert: vi.fn(),
  },
}));

const mockOzon = vi.hoisted(() => ({
  request: vi.fn(),
  importProducts: vi.fn(),
}));

vi.mock('../lib/prisma.js', () => ({ prisma: mockPrisma }));
vi.mock('../lib/redis.js', () => ({ redisDisabled: true }));
vi.mock('../lib/bullmq-connection.js', () => ({ connection: {} }));
vi.mock('../lib/auth.js', () => ({
  authenticate: async (request: any) => {
    request.user = { userId: 'user-1', actorUserId: 'user-1', role: 'ADMIN' };
  },
  requireRole: () => async () => {},
}));
vi.mock('../lib/crypto.js', () => ({ decrypt: (v: string) => v }));
vi.mock('../services/ozon-client.js', () => ({
  OzonApiError: class extends Error { status = 400; details = null; publicMessage = 'err'; },
  OzonClient: class MockOzonClient {
    request = mockOzon.request;
    importProducts = mockOzon.importProducts;
  },
}));

import { warehouseTemplateRoutes } from '../routes/warehouse-template.js';
import { supplyRoutes } from '../routes/supply.js';
import { platformCatalogRoutes } from '../routes/platform-catalog.js';

describe('P1 validation & UX hardening', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('P1-2a: /api/warehouse-templates/ozon/probe rejects unsafe endpoints & methods with 400 and allows valid /vN/... paths', async () => {
    const app = Fastify();
    await app.register(warehouseTemplateRoutes, { prefix: '/api/warehouse-templates' });

    const unsafeCases = [
      { shopId: 's1', endpoint: 'https://169.254.169.254/latest/meta-data' },
      { shopId: 's1', endpoint: '/v1/../../admin/secret' },
      { shopId: 's1', endpoint: '//evil.com/v1/test' },
      { shopId: 's1', endpoint: '/v1/product@evil.com' },
      { shopId: 's1', endpoint: '/v3/product/list', method: 'DELETE' },
    ];
    for (const payload of unsafeCases) {
      const res = await app.inject({ method: 'POST', url: '/api/warehouse-templates/ozon/probe', payload });
      expect(res.statusCode).toBe(400);
    }
    expect(mockOzon.request).not.toHaveBeenCalled();

    mockPrisma.shop.findUnique.mockResolvedValueOnce({ id: 's1', clientId: '100', apiKeyEncrypted: 'k' });
    mockOzon.request.mockResolvedValueOnce({ result: { items: [] } });
    const okRes = await app.inject({
      method: 'POST',
      url: '/api/warehouse-templates/ozon/probe',
      payload: { shopId: 's1', endpoint: '/v3/product/list', method: 'POST', payload: { limit: 1 } },
    });
    expect(okRes.statusCode).toBe(200);
    expect(mockOzon.request).toHaveBeenCalledTimes(1);
  });

  it('P1-2b: PUT /api/supply/:id validates payload with Zod and rejects invalid price/url/status with 400', async () => {
    const app = Fastify();
    await app.register(supplyRoutes, { prefix: '/api/supply' });

    mockPrisma.supplyGoods.findFirst.mockResolvedValue({ id: 'g1', userId: 'user-1' });

    const badPrice = await app.inject({
      method: 'PUT',
      url: '/api/supply/g1',
      payload: { purchasePrice: -50 },
    });
    expect(badPrice.statusCode).toBe(400);

    const badUrl = await app.inject({
      method: 'PUT',
      url: '/api/supply/g1',
      payload: { sourceUrl: 'javascript:alert(1)' },
    });
    expect(badUrl.statusCode).toBe(400);
    expect(mockPrisma.supplyGoods.update).not.toHaveBeenCalled();

    mockPrisma.supplyGoods.update.mockResolvedValueOnce({ id: 'g1', title: '合规商品', purchasePrice: 12.5 });
    const goodRes = await app.inject({
      method: 'PUT',
      url: '/api/supply/g1',
      payload: { title: '合规商品', purchasePrice: 12.5, sourceUrl: 'https://detail.1688.com/offer/123.html' },
    });
    expect(goodRes.statusCode).toBe(200);
  });

  it('P1-2c: POST /api/catalog/:id/publish-ozon reports skipped DISABLED shops explicitly in results instead of silently dropping them', async () => {
    const app = Fastify();
    await app.register(platformCatalogRoutes, { prefix: '/api/catalog' });

    mockPrisma.platformCatalogItem.findUnique.mockResolvedValue({
      id: 'cat-1',
      skuCode: 'CAT-01',
      titleZh: '收纳架',
      titleRu: 'Стеллаж',
      descriptionRu: null,
      images: ['https://cdn.example.com/1.jpg'],
      supplyPriceCny: 20,
      suggestedPriceCny: 60,
      ozonCategoryId: 17028922,
      ozonTypeId: 93080,
      ozonAttributes: [],
      weightG: 500,
      widthMm: 200,
      heightMm: 100,
      depthMm: 250,
      status: 'active',
    });
    mockPrisma.shop.findMany.mockResolvedValue([
      { id: 'shop-active', name: 'bini', platform: 'OZON', status: 'ACTIVE', clientId: '4494016', apiKeyEncrypted: 'k1' },
      { id: 'shop-disabled', name: 'DOIT', platform: 'OZON', status: 'DISABLED', clientId: '4980990', apiKeyEncrypted: 'k2' },
    ]);
    mockOzon.importProducts.mockResolvedValue({ result: { task_id: 9001 } });
    mockPrisma.catalogDistributionListing.upsert.mockResolvedValue({ id: 'dist-1' });
    mockPrisma.platformCatalogItem.update.mockResolvedValue({ id: 'cat-1' });

    const res = await app.inject({
      method: 'POST',
      url: '/api/catalog/cat-1/publish-ozon',
      payload: { shopIds: ['shop-active', 'shop-disabled'] },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.data.succeeded).toBe(1);
    expect(mockPrisma.catalogDistributionListing.findUnique).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      where: { shopId_offerId: { shopId: 'shop-active', offerId: 'CAT-01-4016' } },
    }));
    expect(body.data.total).toBe(2);
    expect(body.data.skipped).toBe(1);
    const disabledResult = body.data.results.find((r: any) => r.shopId === 'shop-disabled');
    expect(disabledResult).toBeDefined();
    expect(disabledResult.success).toBe(false);
    expect(disabledResult.msg).toMatch(/停用|非活跃|跳过/);
  });
});
