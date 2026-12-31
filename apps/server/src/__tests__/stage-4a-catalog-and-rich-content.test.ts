import Fastify from 'fastify';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockPrisma = vi.hoisted(() => ({
  platformCatalogItem: {
    findUnique: vi.fn(),
    update: vi.fn(),
  },
  catalogDistributionListing: {
    findUnique: vi.fn().mockResolvedValue(null),
    findMany: vi.fn(),
    upsert: vi.fn(),
    update: vi.fn(),
  },
  shop: {
    findMany: vi.fn(),
  },
  warehouse: {
    findFirst: vi.fn(),
  },
}));

const mockOzon = vi.hoisted(() => ({
  importProducts: vi.fn(),
  getImportInfo: vi.fn(),
  getProductInfoList: vi.fn(),
  getWarehouseList: vi.fn(),
  updateStock: vi.fn(),
}));

vi.mock('../lib/prisma.js', () => ({ prisma: mockPrisma }));
vi.mock('../lib/auth.js', () => ({
  authenticate: async (request: any) => {
    request.user = { userId: 'seller-1', actorUserId: 'seller-1', role: 'USER' };
  },
  requireRole: () => async () => {},
}));
vi.mock('../lib/crypto.js', () => ({ decrypt: (v: string) => v }));
vi.mock('../services/ozon-client.js', () => ({
  OzonClient: class MockOzonClient {
    importProducts = mockOzon.importProducts;
    getImportInfo = mockOzon.getImportInfo;
    getProductInfoList = mockOzon.getProductInfoList;
    getWarehouseList = mockOzon.getWarehouseList;
    updateStock = mockOzon.updateStock;
  },
}));

import {
  buildCatalogOzonImportItem,
  isTransientOzonStockWriteError,
  refreshSubmittedCatalogListings,
} from '../services/platform-catalog.js';
import {
  shouldCopySourceRichMedia,
  stripSourceBrandFromRichContentJson,
} from '../services/ozon-attributes.js';
import { platformCatalogRoutes } from '../routes/platform-catalog.js';

describe('Stage 4A: P0-1 catalog stock cooldown retry, multi-shop hero rotation, and Ozon rich content brand stripping', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('4A-1a: treats Stock is updated too frequently / PRODUCT_IS_NOT_CREATED as transient pending instead of imported_no_warehouse', async () => {
    expect(isTransientOzonStockWriteError([{ message: 'Stock is updated too frequently' }])).toBe(true);
    expect(isTransientOzonStockWriteError([{ code: 'PRODUCT_IS_NOT_CREATED', message: 'Product is not created' }])).toBe(true);
    expect(isTransientOzonStockWriteError([{ code: 'WAREHOUSE_NOT_FOUND', message: 'Warehouse not found' }])).toBe(false);

    mockPrisma.catalogDistributionListing.findMany.mockResolvedValue([
      {
        id: 'dist-cool-1',
        userId: 'seller-1',
        shopId: 'shop-1',
        catalogItemId: 'cat-1',
        offerId: 'CAT-COOL-4016',
        ozonTaskId: '6258438914',
        status: 'submitted',
        catalogItem: { stockAvailable: 20 },
      },
    ]);
    mockPrisma.shop.findMany.mockResolvedValue([
      { id: 'shop-1', clientId: '4494016', apiKeyEncrypted: 'key', status: 'ACTIVE' },
    ]);
    mockPrisma.warehouse.findFirst.mockResolvedValue({ platformWarehouseId: '1020005015663520' });
    mockOzon.getImportInfo.mockResolvedValue({
      result: { items: [{ offer_id: 'CAT-COOL-4016', product_id: 7342918575, status: 'imported', errors: [] }] },
    });
    mockOzon.updateStock.mockResolvedValue({
      result: [{ updated: false, errors: [{ message: 'Stock is updated too frequently' }] }],
    });
    mockPrisma.catalogDistributionListing.update.mockResolvedValue({ id: 'dist-cool-1', status: 'submitted' });

    const summary = await refreshSubmittedCatalogListings({
      db: mockPrisma as any,
      decryptKey: (v) => v,
      createClient: () => ({
        getImportInfo: mockOzon.getImportInfo,
        updateStock: mockOzon.updateStock,
      }),
      userId: 'seller-1',
    });

    expect(summary.pending).toBe(1);
    expect(summary.importedNoWarehouse).toBe(0);
    expect(summary.activated).toBe(0);
    expect(mockPrisma.catalogDistributionListing.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'dist-cool-1' },
      data: expect.objectContaining({
        ozonProductId: '7342918575',
        status: 'submitted',
      }),
    }));
  });

  it('4A-1b: fails fast when getProductInfoList reports ERROR_LEVEL_ERROR (e.g. SPU_ALREADY_EXISTS_IN_ANOTHER_ACCOUNT) and waits when sku is not minted yet', async () => {
    mockPrisma.catalogDistributionListing.findMany.mockResolvedValue([
      {
        id: 'dist-dup',
        userId: 'seller-1',
        shopId: 'shop-1',
        catalogItemId: 'cat-1',
        offerId: 'CAT-DUP-4016',
        ozonTaskId: '6258438914',
        status: 'submitted',
        catalogItem: { stockAvailable: 20 },
      },
      {
        id: 'dist-wait',
        userId: 'seller-1',
        shopId: 'shop-1',
        catalogItemId: 'cat-1',
        offerId: 'CAT-WAIT-4016',
        ozonTaskId: '6258438915',
        status: 'submitted',
        catalogItem: { stockAvailable: 20 },
      },
    ]);
    mockPrisma.shop.findMany.mockResolvedValue([
      { id: 'shop-1', clientId: '4494016', apiKeyEncrypted: 'key', status: 'ACTIVE' },
    ]);
    mockOzon.getImportInfo
      .mockResolvedValueOnce({ result: { items: [{ offer_id: 'CAT-DUP-4016', product_id: 7342918575, status: 'imported', errors: [] }] } })
      .mockResolvedValueOnce({ result: { items: [{ offer_id: 'CAT-WAIT-4016', product_id: 7342918576, status: 'imported', errors: [] }] } });
    mockOzon.getProductInfoList
      .mockResolvedValueOnce([{
        id: 7342918575,
        sources: [],
        errors: [{ code: 'SPU_ALREADY_EXISTS_IN_ANOTHER_ACCOUNT', level: 'ERROR_LEVEL_ERROR', texts: { description: 'Дублируется карточка' } }],
      }])
      .mockResolvedValueOnce([{
        id: 7342918576,
        sources: [],
        statuses: { moderate_status: 'in-moderating' },
        errors: [],
      }]);
    mockPrisma.catalogDistributionListing.update.mockResolvedValue({});

    const summary = await refreshSubmittedCatalogListings({
      db: mockPrisma as any,
      decryptKey: (v) => v,
      createClient: () => ({
        getImportInfo: mockOzon.getImportInfo,
        getProductInfoList: mockOzon.getProductInfoList,
        updateStock: mockOzon.updateStock,
      }),
      userId: 'seller-1',
    });

    expect(summary.failed).toBe(1);
    expect(summary.pending).toBe(1);
    expect(mockOzon.updateStock).not.toHaveBeenCalled();
    expect(mockPrisma.catalogDistributionListing.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'dist-dup' },
      data: expect.objectContaining({ status: 'failed' }),
    }));
  });

  it('4A-2: rotates catalog hero image deterministically across multiple shops to prevent cross-shop SPU duplicate collisions', async () => {
    const baseItem = {
      id: 'cat-rot',
      skuCode: 'CAT-ROT-01',
      titleZh: '多层收纳推车',
      titleRu: 'Этажерка кухонная на колесиках',
      descriptionRu: 'Удобная этажерка',
      images: [
        'https://app.ss-erp.com/api/cdn/a.png',
        'https://app.ss-erp.com/api/cdn/b.png',
        'https://app.ss-erp.com/api/cdn/c.png',
      ],
      supplyPriceCny: 25,
      suggestedPriceCny: 78,
      ozonCategoryId: 80731485,
      ozonTypeId: 115946601,
      ozonAttributes: [],
      weightG: 2500,
      widthMm: 380,
      heightMm: 480,
      depthMm: 380,
      status: 'active',
    };

    const r0 = buildCatalogOzonImportItem({ item: baseItem, offerId: 'A', sellPriceCny: 78, oldPriceCny: 106, imageRotateOffset: 0 });
    const r1 = buildCatalogOzonImportItem({ item: baseItem, offerId: 'B', sellPriceCny: 78, oldPriceCny: 106, imageRotateOffset: 1 });
    expect(r0.images[0]).toBe('https://app.ss-erp.com/api/cdn/a.png');
    expect(r1.images[0]).toBe('https://app.ss-erp.com/api/cdn/b.png');
    expect(r1.images).toHaveLength(3);

    mockPrisma.platformCatalogItem.findUnique.mockResolvedValue(baseItem);
    mockPrisma.shop.findMany.mockResolvedValue([
      { id: 'shop-a', name: 'bini', platform: 'OZON', status: 'ACTIVE', clientId: '4494016', apiKeyEncrypted: 'k1' },
      { id: 'shop-b', name: '111', platform: 'OZON', status: 'ACTIVE', clientId: '4980990', apiKeyEncrypted: 'k2' },
    ]);
    mockOzon.importProducts.mockResolvedValue({ result: { task_id: 9001 } });
    mockPrisma.catalogDistributionListing.upsert.mockResolvedValue({});
    mockPrisma.platformCatalogItem.update.mockResolvedValue({});

    const app = Fastify();
    await app.register(platformCatalogRoutes, { prefix: '/api/catalog' });
    const res = await app.inject({
      method: 'POST',
      url: '/api/catalog/cat-rot/publish-ozon',
      payload: { shopIds: ['shop-a', 'shop-b'] },
    });
    expect(res.statusCode).toBe(200);
    expect(mockPrisma.catalogDistributionListing.findUnique).toHaveBeenCalledTimes(2);
    expect(mockOzon.importProducts).toHaveBeenCalledTimes(2);
    const firstShopImages = mockOzon.importProducts.mock.calls[0]?.[0]?.[0]?.images;
    const secondShopImages = mockOzon.importProducts.mock.calls[1]?.[0]?.[0]?.images;
    expect(firstShopImages?.[0]).toBeTruthy();
    expect(secondShopImages?.[0]).toBeTruthy();
    expect(firstShopImages?.[0]).not.toBe(secondShopImages?.[0]);
  });

  it('4A-3: enables copying Ozon rich content by default and strips source brand names while preserving image URLs', () => {
    expect(shouldCopySourceRichMedia({ sourcePlatform: 'ozon', copySourceRichMedia: undefined })).toBe(true);
    expect(shouldCopySourceRichMedia({ sourcePlatform: 'ozon', copySourceRichMedia: false })).toBe(false);
    expect(shouldCopySourceRichMedia({ sourcePlatform: '1688', copySourceRichMedia: undefined })).toBe(true);

    const richJson = JSON.stringify({
      version: 0.3,
      content: [
        {
          widgetName: 'raShowcase',
          blocks: [
            {
              img: { src: 'https://cdn1.ozone.ru/s3/multimedia-1/honey-kitchen-123.jpg', alt: 'Термос Honey Kitchen' },
              title: { content: ['Термокружка Honey Kitchen из стали'] },
              text: { content: ['Надежный термос FILIN GOODS для офиса и авто'] },
            },
          ],
        },
      ],
    });
    const cleaned = stripSourceBrandFromRichContentJson(richJson, ['Honey Kitchen', 'FILIN GOODS']);
    const parsed = JSON.parse(cleaned);
    expect(parsed.content[0].blocks[0].img.src).toBe('https://cdn1.ozone.ru/s3/multimedia-1/honey-kitchen-123.jpg');
    expect(parsed.content[0].blocks[0].title.content[0]).not.toContain('Honey Kitchen');
    expect(parsed.content[0].blocks[0].title.content[0]).toContain('Термокружка');
    expect(parsed.content[0].blocks[0].text.content[0]).not.toContain('FILIN GOODS');
    expect(parsed.content[0].blocks[0].text.content[0]).toContain('офиса');
  });
});
