import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { afterEach, describe, expect, it, vi } from 'vitest';

const {
  mockGetWarehouseList,
  mockListDeliveryMethods,
  mockTransaction,
  mockLoadBoundedImageSource,
} = vi.hoisted(() => ({
  mockGetWarehouseList: vi.fn(),
  mockListDeliveryMethods: vi.fn(),
  mockTransaction: vi.fn(),
  mockLoadBoundedImageSource: vi.fn(),
}));

vi.mock('../lib/prisma.js', () => ({
  prisma: {
    $transaction: mockTransaction,
  },
}));

vi.mock('../services/ozon-client.js', () => ({
  OzonClient: class MockOzonClient {
    getWarehouseList = mockGetWarehouseList;
    listDeliveryMethods = mockListDeliveryMethods;
  },
  getOzonWarehouseCoordinates: () => ({ latitude: 24.48, longitude: 118.08 }),
  normalizeOzonWarehouseAddressEvidence: () => ({ countryCode: 'CN', city: 'Xiamen', zipCode: '361000' }),
}));

vi.mock('../services/logistics-scope-invalidation.js', () => ({
  deliveryMethodLogisticsScopeChanged: () => false,
  invalidateWarehouseLogisticsScope: vi.fn(),
  warehouseLogisticsScopeChanged: () => false,
}));

vi.mock('../services/image-source-loader.js', () => ({
  IMAGE_PROCESSING_MAX_PIXELS: 40_000_000,
  loadBoundedImageSource: mockLoadBoundedImageSource,
}));

import { syncOzonShopWarehouses } from '../services/ozon-warehouse-sync.js';
import { applyWatermark } from '../services/watermark.js';

describe('Stage W2 server behaviors', () => {
  const createdFiles: string[] = [];

  afterEach(() => {
    vi.clearAllMocks();
    for (const file of createdFiles.splice(0)) {
      try {
        if (fs.existsSync(file)) fs.unlinkSync(file);
      } catch {
        /* ignore cleanup */
      }
    }
  });

  it('syncOzonShopWarehouses still upserts warehouses when listDeliveryMethods rejects', async () => {
    mockGetWarehouseList.mockResolvedValue([
      {
        warehouse_id: 1020005019670900,
        name: 'rets',
        status: 'created',
        is_rfbs: true,
        is_kgt: false,
        warehouse_type: 'rfbs',
        working_days: ['MONDAY'],
      },
    ]);
    mockListDeliveryMethods.mockRejectedValue(new Error('404 delivery methods unavailable'));

    const upsertMock = vi.fn().mockResolvedValue({
      id: 'wh_local_1',
      shopId: 'shop_doit',
      platformWarehouseId: '1020005019670900',
      name: 'rets',
    });
    mockTransaction.mockImplementation(async (fn: any) =>
      fn({
        warehouse: {
          findUnique: vi.fn().mockResolvedValue(null),
          upsert: upsertMock,
        },
        shopDeliveryMethod: {
          findMany: vi.fn().mockResolvedValue([]),
          findUnique: vi.fn().mockResolvedValue(null),
          upsert: vi.fn(),
          updateMany: vi.fn(),
        },
      }),
    );

    const res = await syncOzonShopWarehouses({
      shopId: 'shop_doit',
      userId: 'user_1',
      clientId: '4980990',
      apiKey: 'test-key',
    });

    expect(res.warehouses).toHaveLength(1);
    expect(res.deliveryMethodsCount).toBe(0);
    expect(upsertMock).toHaveBeenCalledTimes(1);
    expect(upsertMock.mock.calls[0]?.[0]?.create?.platformWarehouseId).toBe('1020005019670900');
  });

  it('applyWatermark atomically writes JPEG and leaves no .tmp files behind', async () => {
    const sampleBuf = await sharp({
      create: { width: 120, height: 120, channels: 3, background: { r: 220, g: 220, b: 220 } },
    })
      .jpeg()
      .toBuffer();

    mockLoadBoundedImageSource.mockResolvedValue({ buffer: sampleBuf });

    const relUrl = await applyWatermark('https://example.com/w2-sample.jpg', 'w2testitem', 0, {
      type: 'text',
      text: '@BINI',
      position: 'bottom-right',
      opacity: 60,
    });

    expect(relUrl).toMatch(/^\/watermarked\/w2testitem_0_[a-f0-9]{8}\.jpg$/);
    const wmDir = path.join(process.cwd(), 'public', 'watermarked');
    const outPath = path.join(wmDir, path.basename(relUrl));
    createdFiles.push(outPath);

    expect(fs.existsSync(outPath)).toBe(true);
    const meta = await sharp(outPath).metadata();
    expect(meta.format).toBe('jpeg');
    const leftovers = fs.readdirSync(wmDir).filter((f) => f.includes('w2testitem') && f.includes('.tmp.'));
    expect(leftovers).toEqual([]);
  });
});
