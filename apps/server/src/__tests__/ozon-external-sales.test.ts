import { beforeEach, describe, expect, it, vi } from 'vitest';

const findManyMock = vi.fn();
const createManyMock = vi.fn();

vi.mock('../lib/prisma.js', () => ({
  prisma: {
    ozonAnalyticsCache: {
      findMany: (...args: unknown[]) => findManyMock(...args),
      createMany: (...args: unknown[]) => createManyMock(...args),
    },
  },
}));

import {
  normalizeExternalOzonSalesResponse,
  queryExternalOzonSalesBatch,
  resolveOzonSalesInsightsBatch,
  writeBatchOzonSalesCache,
} from '../services/ozon-external-sales.js';

describe('M36 Ozon external sales aggregator (L1 24h shared cache + L2 pluggable external commercial API)', () => {
  beforeEach(() => {
    findManyMock.mockReset();
    createManyMock.mockReset();
  });

  it('normalizes both generic and shopbang-compat external payloads into sanitized SS ERP Ozon metrics', () => {
    const shopbangRaw = {
      code: 0,
      data: [
        {
          goodsId: '1888001',
          data: {
            sales: 420,
            salesAmount: 588000,
            salesDynamics: 18.5,
            avgPrice: 1400,
            drr: 7.2,
            convViewToOrder: 4.1,
            productCardViews: 10240,
            sellerCount: 3,
            weight: 350,
            brand: 'HydroPro',
            category3: 'Термосы',
            rfbsCommission: 19,
            fbpCommission: 21,
          },
        },
      ],
    };
    const mappedSpb = normalizeExternalOzonSalesResponse(shopbangRaw);
    expect(mappedSpb['1888001']).toBeDefined();
    expect(mappedSpb['1888001']?.soldCount).toBe(420);
    expect(mappedSpb['1888001']?.soldSum).toBe(588000);
    expect(mappedSpb['1888001']?.adExpenseShare).toBe(7.2);
    expect(mappedSpb['1888001']?.weightGrams).toBe(350);
    expect(mappedSpb['1888001']?.rfbsCommission).toBe(19);

    const genericRaw = {
      items: [
        {
          sku: '2999002',
          soldCount: 155,
          soldSum: 139500,
          sellerCount: 2,
          commission: 20,
          unsafeInjectedKey: 'must_be_stripped',
        },
      ],
    };
    const mappedGen = normalizeExternalOzonSalesResponse(genericRaw);
    expect(mappedGen['2999002']?.soldCount).toBe(155);
    expect((mappedGen['2999002'] as any).unsafeInjectedKey).toBeUndefined();
  });

  it('serves L1 cache hits first, fetches misses from pluggable L2 external API, and writes back to L1 24h cache', async () => {
    findManyMock.mockResolvedValueOnce([
      {
        sku: '1001',
        source: 'seller-analytics',
        capturedAt: new Date('2026-12-20T10:00:00.000Z'),
        metrics: { sku: '1001', soldCount: 300, soldSum: 270000 },
      },
    ]);
    createManyMock.mockResolvedValueOnce({ count: 1 });

    const fakeFetch = vi.fn().mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({
        code: 0,
        data: [
          {
            goodsId: '1002',
            data: { sales: 95, salesAmount: 85500, sellerCount: 4, rfbsCommission: 18 },
          },
        ],
      }),
    });

    const result = await resolveOzonSalesInsightsBatch({
      userId: 'u-pilot',
      skus: ['1001', '1002'],
      apiUrl: 'https://api.authorized-partner.example/api/goods/hotSales/getOzonSaleDataByIds',
      apiToken: 'partner-token-xyz',
      apiMode: 'shopbang-compat',
      fetcher: fakeFetch as unknown as typeof fetch,
    });

    expect(result.items['1001']?.source).toBe('seller-analytics');
    expect(result.items['1001']?.metrics.soldCount).toBe(300);
    expect(result.items['1002']?.source).toBe('external-sales');
    expect(result.items['1002']?.metrics.soldCount).toBe(95);
    expect(result.hits).toEqual({ cache: 1, external: 1, missing: 0 });
    expect(fakeFetch).toHaveBeenCalledTimes(1);
    const bodySent = JSON.parse(String((fakeFetch.mock.calls[0]?.[1] as RequestInit)?.body || '{}'));
    expect(bodySent.goodsIds).toEqual(['1002']);
    expect(createManyMock).toHaveBeenCalledTimes(1);
  });

  it('degrades cleanly when OZON_EXTERNAL_SALES_API_URL is unset and writes valid sanitized items via writeBatchOzonSalesCache', async () => {
    const ext = await queryExternalOzonSalesBatch({ skus: ['555'], apiUrl: '' });
    expect(ext.externalConfigured).toBe(false);
    expect(ext.items).toEqual({});

    createManyMock.mockResolvedValueOnce({ count: 1 });
    const saved = await writeBatchOzonSalesCache({
      userId: 'u-1',
      items: [{ sku: '555', source: 'seller-analytics', metrics: { soldCount: 88, soldSum: 44000, badField: 1 } }],
    });
    expect(saved.saved).toBe(1);
    const inserted = createManyMock.mock.calls[0]?.[0]?.data?.[0];
    expect(inserted?.metrics?.soldCount).toBe(88);
    expect(inserted?.metrics?.badField).toBeUndefined();
  });
});
