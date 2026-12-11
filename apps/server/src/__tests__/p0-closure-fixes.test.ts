import fs from 'node:fs';
import path from 'node:path';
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
    findMany: vi.fn(),
    upsert: vi.fn(),
    update: vi.fn(),
  },
  shop: {
    findMany: vi.fn(),
    findUnique: vi.fn(),
  },
  warehouse: {
    findFirst: vi.fn(),
  },
  order: {
    findMany: vi.fn(),
    findUnique: vi.fn(),
    update: vi.fn(),
  },
  orderTrackingEvent: {
    upsert: vi.fn(),
  },
  session: { count: vi.fn(async () => 0), deleteMany: vi.fn() },
  notification: { count: vi.fn(async () => 0), deleteMany: vi.fn() },
  syncJob: { count: vi.fn(async () => 0), deleteMany: vi.fn() },
  ozonPublisherParityObservation: {
    count: vi.fn(async () => 0),
    findMany: vi.fn(async () => []),
    deleteMany: vi.fn(async () => ({ count: 0 })),
  },
  ozonAnalyticsCache: {
    count: vi.fn(async () => 0),
    deleteMany: vi.fn(async () => ({ count: 0 })),
  },
  ozonAttributeDictionaryCache: {
    count: vi.fn(async () => 0),
    deleteMany: vi.fn(async () => ({ count: 0 })),
  },
}));

const mockOzon = vi.hoisted(() => ({
  importProducts: vi.fn(),
  getImportInfo: vi.fn(),
  getWarehouseList: vi.fn(),
  updateStock: vi.fn(),
}));

let currentRole: 'USER' | 'ADMIN' = 'USER';
let dryRun = false;

vi.mock('../lib/prisma.js', () => ({ prisma: mockPrisma }));
vi.mock('../lib/worker-registry.js', () => ({ registerTimer: vi.fn() }));
vi.mock('../config/system-config-schema.js', () => ({
  getConfig: vi.fn(async (key: string) => (key === 'retention_cleanup_dry_run' ? dryRun : 30)),
}));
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
    importProducts = mockOzon.importProducts;
    getImportInfo = mockOzon.getImportInfo;
    getWarehouseList = mockOzon.getWarehouseList;
    updateStock = mockOzon.updateStock;
  },
}));

import { platformCatalogRoutes } from '../routes/platform-catalog.js';
import { cleanupOnce } from '../workers/data-retention-cleanup.js';

const serverRoot = path.resolve(import.meta.dirname, '..', '..');

describe('P0 closure fixes: catalog auto-stock, admin fulfillment, BullMQ Redis, cache index & retention', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    currentRole = 'USER';
    dryRun = false;
  });

  it('P0-1: POST /api/catalog/my-listings/refresh polls Ozon import/info, sets initial stock, and marks listing active', async () => {
    mockPrisma.catalogDistributionListing.findMany.mockResolvedValue([
      {
        id: 'dist-1',
        userId: 'user-seller',
        shopId: 'shop-1',
        catalogItemId: 'cat-1',
        offerId: 'PLAT-CAT-001-4016',
        ozonTaskId: '6253186574',
        status: 'submitted',
        catalogItem: { stockAvailable: 120 },
      },
    ]);
    mockPrisma.shop.findMany.mockResolvedValue([
      { id: 'shop-1', name: 'bini', clientId: '4494016', apiKeyEncrypted: 'plain-key', status: 'ACTIVE' },
    ]);
    mockPrisma.warehouse.findFirst.mockResolvedValue({
      platformWarehouseId: '1020000123456',
      status: 'active',
    });
    mockOzon.getImportInfo.mockResolvedValue({
      result: {
        items: [{ offer_id: 'PLAT-CAT-001-4016', product_id: 7332002829, status: 'imported', errors: [] }],
        total: 1,
      },
    });
    mockOzon.updateStock.mockResolvedValue({
      result: [{ updated: true, errors: [] }],
    });
    mockPrisma.catalogDistributionListing.update.mockResolvedValue({ id: 'dist-1', status: 'active' });

    const app = Fastify();
    await app.register(platformCatalogRoutes, { prefix: '/api/catalog' });

    const res = await app.inject({ method: 'POST', url: '/api/catalog/my-listings/refresh' });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.code).toBe(1);
    expect(body.data.activated).toBe(1);
    expect(mockOzon.updateStock).toHaveBeenCalledWith([
      expect.objectContaining({
        offer_id: 'PLAT-CAT-001-4016',
        product_id: 7332002829,
        warehouse_id: 1020000123456,
        stock: 20,
      }),
    ]);
    expect(mockPrisma.catalogDistributionListing.update).toHaveBeenCalledWith({
      where: { id: 'dist-1' },
      data: expect.objectContaining({
        ozonProductId: '7332002829',
        status: 'active',
        errorMessage: null,
      }),
    });
  });

  it('P0-2: admin fulfillment orders endpoint aggregates platform_catalog orders and ship endpoint writes tracking + event', async () => {
    const app = Fastify();
    await app.register(platformCatalogRoutes, { prefix: '/api/catalog' });

    const forbidden = await app.inject({ method: 'GET', url: '/api/catalog/admin/fulfillment-orders' });
    expect(forbidden.statusCode).toBe(403);

    currentRole = 'ADMIN';
    mockPrisma.order.findMany.mockResolvedValue([
      {
        id: 'ord-1',
        postingNumber: '12345-0001-1',
        status: 'awaiting_packaging',
        domesticStatus: 'pending',
        domesticCarrier: null,
        domesticTrackingNumber: null,
        purchasePlatform: 'platform_catalog',
        purchaseOrderId: 'PLAT-CAT-001-4016',
        purchaseAmount: '50.00',
        totalAmount: '150.00',
        currency: 'CNY',
        items: [{ name: 'Стеллаж', offer_id: 'PLAT-CAT-001-4016', quantity: 2 }],
        createdAt: new Date('2026-12-12T08:00:00Z'),
        shop: { id: 'shop-1', name: 'bini', userId: 'seller-1', user: { id: 'seller-1', nickname: '张三', email: 'z@example.com' } },
      },
    ]);

    const listRes = await app.inject({ method: 'GET', url: '/api/catalog/admin/fulfillment-orders?month=2026-12' });
    expect(listRes.statusCode).toBe(200);
    const listBody = listRes.json();
    expect(listBody.code).toBe(1);
    expect(listBody.data.orders).toHaveLength(1);
    expect(listBody.data.settlementBySeller[0]).toMatchObject({
      sellerId: 'seller-1',
      orderCount: 1,
      validOrderCount: 1,
      totalSupplyCostCny: 50,
    });

    // 非 platform_catalog 订单拒绝代发
    mockPrisma.order.findUnique.mockResolvedValueOnce({
      id: 'ord-other',
      purchasePlatform: '1688',
      domesticStatus: 'pending',
    });
    const rejectRes = await app.inject({
      method: 'POST',
      url: '/api/catalog/admin/fulfillment-orders/ord-other/ship',
      payload: { domesticCarrier: '中通快递', domesticTrackingNumber: 'ZT99887766' },
    });
    expect(rejectRes.statusCode).toBe(400);

    // 平台代发单发货成功写入国内单号 + 轨迹事件
    mockPrisma.order.findUnique.mockResolvedValueOnce({
      id: 'ord-1',
      purchasePlatform: 'platform_catalog',
      domesticStatus: 'pending',
    });
    mockPrisma.order.update.mockResolvedValueOnce({ id: 'ord-1', domesticStatus: 'shipped' });
    mockPrisma.orderTrackingEvent.upsert.mockResolvedValueOnce({ id: 'evt-1' });

    const shipRes = await app.inject({
      method: 'POST',
      url: '/api/catalog/admin/fulfillment-orders/ord-1/ship',
      payload: { domesticCarrier: '中通快递', domesticTrackingNumber: 'ZT99887766' },
    });
    expect(shipRes.statusCode).toBe(200);
    expect(mockPrisma.order.update).toHaveBeenCalledWith({
      where: { id: 'ord-1' },
      data: expect.objectContaining({
        domesticCarrier: '中通快递',
        domesticTrackingNumber: 'ZT99887766',
        domesticStatus: 'shipped',
      }),
    });
    expect(mockPrisma.orderTrackingEvent.upsert).toHaveBeenCalledTimes(1);
  });

  it('P0-3: warehouse-template route uses shared bullmq-connection instead of hardcoded 127.0.0.1:6379', () => {
    const src = fs.readFileSync(path.join(serverRoot, 'src', 'routes', 'warehouse-template.ts'), 'utf8');
    expect(src).not.toMatch(/host:\s*['"]127\.0\.0\.1['"]/);
    expect(src).toMatch(/from\s+['"]\.\.\/lib\/bullmq-connection\.js['"]/);
  });

  it('P0-4: OzonAnalyticsCache has [sku, expiresAt] index + LF migration and data-retention cleans expired cache rows', async () => {
    const schema = fs.readFileSync(path.join(serverRoot, 'prisma', 'schema.prisma'), 'utf8');
    const modelBlock = schema.slice(schema.indexOf('model OzonAnalyticsCache'), schema.indexOf('model OzonAttributeDictionaryCache'));
    expect(modelBlock).toMatch(/@@index\(\[sku,\s*expiresAt\]\)/);

    const migrationPath = path.join(
      serverRoot,
      'prisma',
      'migrations',
      '20261212140000_add_ozon_analytics_cache_sku_expires_idx',
      'migration.sql',
    );
    expect(fs.existsSync(migrationPath)).toBe(true);
    const sql = fs.readFileSync(migrationPath, 'utf8');
    expect(sql.includes('\r\n')).toBe(false);
    expect(sql).toMatch(/CREATE INDEX IF NOT EXISTS/i);

    mockPrisma.ozonAnalyticsCache.count.mockResolvedValueOnce(12);
    mockPrisma.ozonAttributeDictionaryCache.count.mockResolvedValueOnce(3);
    const result = await cleanupOnce();
    expect(result).toEqual({ parityObservationBacklog: false });
    expect(mockPrisma.ozonAnalyticsCache.deleteMany).toHaveBeenCalledWith({
      where: { expiresAt: { lt: expect.any(Date) } },
    });
    expect(mockPrisma.ozonAttributeDictionaryCache.deleteMany).toHaveBeenCalledWith({
      where: { expiresAt: { lt: expect.any(Date) } },
    });

    vi.clearAllMocks();
    dryRun = true;
    mockPrisma.ozonAnalyticsCache.count.mockResolvedValueOnce(5);
    await cleanupOnce();
    expect(mockPrisma.ozonAnalyticsCache.deleteMany).not.toHaveBeenCalled();
  });
});
