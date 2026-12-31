import Fastify from 'fastify';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockPrisma = vi.hoisted(() => ({
  platformCatalogItem: {
    findMany: vi.fn(),
    findUnique: vi.fn(),
    count: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
  },
  catalogDistributionListing: {
    findUnique: vi.fn().mockResolvedValue(null),
    findMany: vi.fn(),
    upsert: vi.fn(),
    create: vi.fn(),
  },
  shop: {
    findMany: vi.fn(),
    findFirst: vi.fn(),
  },
  supplyGoods: {
    findFirst: vi.fn(),
  },
  order: {
    updateMany: vi.fn(),
  },
}));

const mockImportProducts = vi.hoisted(() => vi.fn());
let currentRole: 'USER' | 'ADMIN' = 'USER';

vi.mock('../lib/prisma.js', () => ({ prisma: mockPrisma }));
vi.mock('../lib/auth.js', () => ({
  authenticate: async (request: any) => {
    request.user = { userId: 'user-seller', actorUserId: 'user-seller', role: currentRole };
  },
  requireRole: (...roles: string[]) => async (request: any, reply: any) => {
    if (!roles.includes(request.user?.role)) {
      return reply.status(403).send({ code: 0, msg: '无权限访问' });
    }
  },
}));
vi.mock('../lib/crypto.js', () => ({ decrypt: (v: string) => v }));
vi.mock('../services/ozon-client.js', () => ({
  OzonClient: class MockOzonClient {
    importProducts = mockImportProducts;
  },
}));

import {
  buildCatalogOzonImportItem,
  computeCatalogListingPricing,
  matchCatalogDistributionForPosting,
} from '../services/platform-catalog.js';
import { platformCatalogRoutes } from '../routes/platform-catalog.js';

describe('Stage B: platform catalog plaza, one-click Ozon publish, and order auto-attribution', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    currentRole = 'USER';
  });

  it('B1: computes sellPrice, oldPrice (guarding Ozon <=25 minimum discount gap), and margin', () => {
    const lowPrice = computeCatalogListingPricing({
      supplyPriceCny: 10,
      suggestedPriceCny: 22,
      markupPct: 100,
    });
    expect(lowPrice.sellPriceCny).toBe(20);
    expect(lowPrice.oldPriceCny - lowPrice.sellPriceCny).toBeGreaterThanOrEqual(3);
    expect(lowPrice.estimatedProfitCny).toBe(10);

    const custom = computeCatalogListingPricing({
      supplyPriceCny: 30,
      suggestedPriceCny: 89,
      customSellPriceCny: 95,
    });
    expect(custom.sellPriceCny).toBe(95);
    expect(custom.oldPriceCny).toBeGreaterThan(95);
    expect(custom.marginPct).toBeCloseTo(68.42, 1);
  });

  it('B2: builds standard Ozon v3 import payload with safe fallback attributes and dimensions', () => {
    const payload = buildCatalogOzonImportItem({
      item: {
        skuCode: 'CAT-001',
        titleRu: 'Органайзер для косметики прозрачный',
        descriptionRu: 'Удобный настольный органайзер.',
        images: ['https://cdn.example.com/1.jpg', 'https://cdn.example.com/2.jpg'],
        ozonCategoryId: 17028922,
        ozonTypeId: 93080,
        ozonAttributes: [{ id: 85, values: [{ value: 'Нет бренда' }] }],
        weightG: 420,
        widthMm: 180,
        heightMm: 110,
        depthMm: 240,
      },
      offerId: 'CAT-001-S1',
      sellPriceCny: 69,
      oldPriceCny: 98,
    });
    expect(payload).toMatchObject({
      description_category_id: 17028922,
      type_id: 93080,
      offer_id: 'CAT-001-S1',
      price: '69',
      old_price: '98',
      currency_code: 'CNY',
      weight: 420,
      weight_unit: 'g',
      dimension_unit: 'mm',
      images: ['https://cdn.example.com/1.jpg', 'https://cdn.example.com/2.jpg'],
    });
  });

  it('B3: blocks non-admin from admin catalog creation and allows seller one-click publish to owned Ozon shops only', async () => {
    const app = Fastify();
    await app.register(platformCatalogRoutes, { prefix: '/api/catalog' });

    const forbidden = await app.inject({
      method: 'POST',
      url: '/api/catalog/admin/items',
      payload: { skuCode: 'CAT-X', titleZh: '测试', titleRu: 'Тест', supplyPriceCny: 20, suggestedPriceCny: 60, ozonCategoryId: 1, ozonTypeId: 2, images: ['https://cdn.example.com/a.jpg'] },
    });
    expect(forbidden.statusCode).toBe(403);

    mockPrisma.platformCatalogItem.findUnique.mockResolvedValue({
      id: 'cat-1',
      skuCode: 'CAT-001',
      titleZh: '收纳盒',
      titleRu: 'Органайзер настольный',
      descriptionRu: 'Описание',
      images: ['https://cdn.example.com/1.jpg'],
      supplyPriceCny: 25,
      suggestedPriceCny: 79,
      ozonCategoryId: 17028922,
      ozonTypeId: 93080,
      ozonAttributes: [],
      weightG: 380,
      widthMm: 180,
      heightMm: 90,
      depthMm: 220,
      status: 'active',
    });
    mockPrisma.shop.findMany.mockResolvedValue([
      { id: 'shop-mine', userId: 'user-seller', name: 'My Shop', platform: 'OZON', status: 'ACTIVE', clientId: '12345', apiKeyEncrypted: 'enc-key' },
    ]);
    mockImportProducts.mockResolvedValue({ result: { task_id: 987654 } });
    mockPrisma.catalogDistributionListing.upsert.mockResolvedValue({ id: 'dist-1', offerId: 'CAT-001-MY' });
    mockPrisma.platformCatalogItem.update.mockResolvedValue({});

    const res = await app.inject({
      method: 'POST',
      url: '/api/catalog/cat-1/publish-ozon',
      payload: { shopIds: ['shop-mine', 'shop-foreign'], markupPct: 180 },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.code).toBe(1);
    expect(body.data.succeeded).toBe(1);
    expect(mockPrisma.catalogDistributionListing.findUnique).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      where: { shopId_offerId: { shopId: 'shop-mine', offerId: 'CAT-001-2345' } },
    }));
    expect(mockImportProducts).toHaveBeenCalledTimes(1);
    expect(mockPrisma.catalogDistributionListing.upsert).toHaveBeenCalledTimes(1);
    await app.close();
  });

  it('B4: matchCatalogDistributionForPosting detects catalog dropship orders and computes supply cost', async () => {
    mockPrisma.catalogDistributionListing.findMany.mockResolvedValue([
      {
        offerId: 'CAT-001-S1',
        lockedSupplyPriceCny: 25.5,
        catalogItem: { skuCode: 'CAT-001', titleZh: '桌面收纳盒' },
      },
    ]);

    const match = await matchCatalogDistributionForPosting(mockPrisma as any, 'shop-mine', [
      { offer_id: 'CAT-001-S1', quantity: 2 },
    ]);
    expect(match).toEqual({
      purchasePlatform: 'platform_catalog',
      purchaseOrderId: 'CAT-001',
      purchaseAmount: 51,
    });
  });
});
