import { beforeEach, describe, expect, it, vi } from 'vitest';
import Fastify from 'fastify';

const mocks = vi.hoisted(() => ({
  currentUser: {
    userId: 'user-1',
    actorUserId: 'user-1',
    role: 'USER',
    isSuperAdmin: false,
    isSubAccount: false,
  } as any,
  latestRubToCnyRate: 0.08, // 1 CNY = 12.5 RUB
  cachedImageQuotes: new Map<string, any[]>(),
  createdSupplyGoods: [] as any[],
  updatedSupplyGoods: [] as any[],
  txExecutions: [] as any[],
}));

vi.mock('../lib/auth.js', () => ({
  authenticate: async (req: any) => {
    req.user = { ...mocks.currentUser };
  },
}));

vi.mock('../services/source-image-transfer.js', () => ({
  transferSourceProductImages: vi.fn(async ({ images }: any) => ({
    images: Array.isArray(images) ? images : [],
    diagnostic: null,
  })),
}));

vi.mock('../services/source-image-search.js', () => ({
  readCachedSourceImageSearch: vi.fn(async (_platform: string, imageUrl: string) => {
    const items = mocks.cachedImageQuotes.get(imageUrl);
    if (items?.length) return { hit: true, provider: 'cache', items, cachedAt: '2026-12-25T00:00:00.000Z' };
    return { hit: false, provider: 'none', items: [] };
  }),
  queryPluggableCloudImageSearch: vi.fn(async () => ({ ok: false, cloudConfigured: false, items: [] })),
  isCloudImageSearchConfigured: vi.fn(() => false),
  resolveCloudImageSearchAvailability: vi.fn(async () => ({ configured: false, enabled: false })),
  isCloudImageSearchEnabledForServer: vi.fn(async () => false),
  writeCachedSourceImageSearch: vi.fn(async () => ({ saved: true })),
}));

vi.mock('../lib/prisma.js', () => ({
  prisma: {
    exchangeRate: {
      findFirst: vi.fn(async () => ({ rate: mocks.latestRubToCnyRate })),
    },
    supplyGoods: {
      findFirst: vi.fn(async () => null),
      create: vi.fn(async ({ data }: any) => {
        const created = { id: `sg-${mocks.createdSupplyGoods.length + 1}`, ...data };
        mocks.createdSupplyGoods.push(created);
        return created;
      }),
      update: vi.fn(async ({ where, data }: any) => {
        const updated = { id: where.id, ...data };
        mocks.updatedSupplyGoods.push(updated);
        return updated;
      }),
    },
    $transaction: vi.fn(async (fn: any) => {
      const tx = {
        $executeRaw: vi.fn(async (...args: any[]) => {
          mocks.txExecutions.push(args);
          return 1;
        }),
        $queryRaw: vi.fn(async () => [{ id: 'cand-1' }]),
      };
      return fn(tx);
    }),
  },
}));

import {
  analyzeQuantityAndSpecRisk,
  calculateQuotePoolPrice,
  computeInclusiveVatCny,
  computeUnifiedOzonCosting,
} from 'shared/ozon-costing-engine';
import {
  buildXlsxWorkbookBytes,
  parseCostingSpreadsheetRows,
  parseCsvOrTsvText,
  parseXlsxWorkbook,
} from 'shared/xlsx-codec';
import { sourceCandidateRoutes } from '../routes/source-candidates.js';

describe('M62: Unified Ozon costing engine, zero-dep XLSX codec & batch costing workbench', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.latestRubToCnyRate = 0.08;
    mocks.cachedImageQuotes.clear();
    mocks.createdSupplyGoods = [];
    mocks.updatedSupplyGoods = [];
    mocks.txExecutions = [];
  });

  it('computes inclusive 22% Russia cross-border VAT and quote pool outlier filtering accurately', () => {
    // Inclusive VAT: 122 * 0.22 / 1.22 = 22.00
    expect(computeInclusiveVatCny(122, 22)).toBe(22);
    expect(computeInclusiveVatCny(100, 0)).toBe(0);

    // Quote pool: removes min (1.5 accessory noise) & max (120 outlier), filters ±40% around middle avg
    const pool = calculateQuotePoolPrice([1.5, 18, 19, 20, 21, 22, 120]);
    expect(pool.tier).toBe('tier1_filtered_average');
    expect(pool.finalPriceCny).toBe(20);
    expect(pool.confidence).toBe('high');

    // Quantity/spec conflict detection (RU multi-pack vs CN single piece)
    const risk = analyzeQuantityAndSpecRisk(
      'Салфетки для уборки набор 10 шт 300г',
      '加厚厨房抹布 1个装 100g',
    );
    expect(risk.needsReview).toBe(true);
    expect(risk.ozonQuantity).toBe(10);
    expect(risk.supplierQuantity).toBe(1);
    expect(risk.reason).toContain('10 件装');
  });

  it('round-trips standard OOXML .xlsx workbook bytes and intelligently maps template headers', async () => {
    const bytes = buildXlsxWorkbookBytes([{
      name: '上架模版',
      headers: ['详情页地址【必填】', 'SKU', 'ozon售价', '爬虫重量【必填二选一】', '识别采购价格', '货源链接'],
      rows: [
        ['https://www.ozon.ru/product/3246701037', '3246701037', '1700₽', '900 g', 25, 'https://detail.1688.com/offer/123456.html'],
        ['https://www.ozon.ru/product/1610345344', '', '1990', '0.159 kg', '=cmd|evil', ''],
      ],
    }]);

    const sheets = await parseXlsxWorkbook(bytes);
    expect(sheets).toHaveLength(1);
    expect(sheets[0]!.name).toBe('上架模版');
    // Formula injection must be neutralized on write
    expect(sheets[0]!.rows[2]![4]).toBe("'=cmd|evil");

    const parsed = parseCostingSpreadsheetRows(sheets[0]!.rows);
    expect(parsed.items).toHaveLength(2);
    expect(parsed.items[0]).toMatchObject({
      ozonSku: '3246701037',
      ozonPriceRub: 1700,
      weightGrams: 900,
      purchaseCostCny: 25,
      sourcePlatform: '1688',
    });
    expect(parsed.items[1]).toMatchObject({
      ozonSku: '1610345344',
      ozonPriceRub: 1990,
      weightGrams: 159,
    });

    const csvRows = parseCsvOrTsvText('SKU,售价,重量(g),采购成本\n99887766,1500,300,15');
    expect(parseCostingSpreadsheetRows(csvRows).items[0]).toMatchObject({
      ozonSku: '99887766',
      ozonPriceRub: 1500,
      weightGrams: 300,
      purchaseCostCny: 15,
    });
  });

  it('POST /api/source-candidates/batch-costing evaluates rows with 22% VAT, L1 cache quotes, and quantity risk', async () => {
    const app = Fastify();
    await app.register(sourceCandidateRoutes, { prefix: '/api/source-candidates' });

    mocks.cachedImageQuotes.set('https://cdn.ozon.ru/item-1.jpg', [
      { offerId: '1001', title: '硅胶防滑垫 单个', priceCny: 18, detailUrl: 'https://detail.1688.com/offer/1001.html', shopName: '义乌厂' },
      { offerId: '1002', title: '硅胶防滑垫 单个', priceCny: 20, detailUrl: 'https://detail.1688.com/offer/1002.html', shopName: '深圳厂' },
      { offerId: '1003', title: '硅胶防滑垫 单个', priceCny: 22, detailUrl: 'https://detail.1688.com/offer/1003.html', shopName: '广州厂' },
      { offerId: '1004', title: '硅胶防滑垫 单个', priceCny: 19, detailUrl: 'https://detail.1688.com/offer/1004.html', shopName: '宁波厂' },
    ]);

    const res = await app.inject({
      method: 'POST',
      url: '/api/source-candidates/batch-costing',
      payload: {
        config: { vatPct: 22, targetMarginPct: 20, commissionPct: 18, lookupCachedImageQuotes: true },
        items: [
          {
            ozonSku: '111222333',
            ozonTitle: 'Коврик силиконовый 1 шт',
            ozonImage: 'https://cdn.ozon.ru/item-1.jpg',
            ozonPriceRub: 1625, // 130 CNY
            weightGrams: 200,
          },
          {
            ozonSku: '444555666',
            ozonTitle: 'Дорогой набор 5 шт',
            ozonPriceRub: 625, // 50 CNY -> loss after 22% VAT + cost 35 + shipping
            weightGrams: 400,
            purchaseCostCny: 35,
            supplierTitle: '餐具 1件装',
          },
        ],
      },
    });

    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.code).toBe(1);
    expect(body.data.summary.totalCount).toBe(2);
    expect(body.data.rows[0].costing.purchaseCostCny).toBe(19.5);
    expect(body.data.rows[0].costing.verdict).toBe('RECOMMEND');
    expect(body.data.rows[0].quoteSource).toBe('l1_cache');
    expect(body.data.rows[1].costing.verdict).toBe('REJECT');
    expect(body.data.rows[1].costing.quantityRisk.needsReview).toBe(true);
  });

  it('POST /api/source-candidates/batch-import-to-collect writes approved items into SupplyGoods with costing snapshot', async () => {
    const app = Fastify();
    await app.register(sourceCandidateRoutes, { prefix: '/api/source-candidates' });

    const res = await app.inject({
      method: 'POST',
      url: '/api/source-candidates/batch-import-to-collect',
      payload: {
        items: [
          {
            ozonSku: '3246701037',
            ozonUrl: 'https://www.ozon.ru/product/3246701037/',
            ozonTitle: 'Термос 500 мл',
            ozonImage: 'https://cdn.ozon.ru/thermos.jpg',
            ozonPriceRub: 1700,
            weightGrams: 450,
            purchaseCostCny: 22,
            sourceUrl: 'https://detail.1688.com/offer/778899.html',
            sourcePlatform: '1688',
            supplierTitle: '不锈钢保温杯 500ml',
            salesSchema: 'FBO',
          },
        ],
      },
    });

    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.code).toBe(1);
    expect(body.data.importedCount).toBe(1);
    expect(mocks.createdSupplyGoods).toHaveLength(1);
    expect(mocks.createdSupplyGoods[0].purchasePrice).toBe(22);
    expect(mocks.createdSupplyGoods[0].metadata).toMatchObject({
      sourceSellerOrigin: 'russia_local',
      ozonReferenceSku: '3246701037',
      weightG: 450,
    });
    expect(mocks.createdSupplyGoods[0].metadata.costingSnapshot).toBeTruthy();
  });

  it('POST /api/source-candidates/sync recomputes profit authoritatively on server instead of trusting tampered client profit', async () => {
    const app = Fastify();
    await app.register(sourceCandidateRoutes, { prefix: '/api/source-candidates' });

    const res = await app.inject({
      method: 'POST',
      url: '/api/source-candidates/sync',
      payload: {
        ozon: { productId: '99887766', title: 'Test Item', price: { value: 100, currency: 'CNY' }, weightGrams: 300 },
        sourceProduct: { platform: '1688', productId: '554433', title: '测试货源', unitPriceCny: 80, shippingCny: 5 },
        // Tampered fake high profit from client
        quote: { profitCny: 9999, marginPct: 99.9, vatPct: 22 },
      },
    });

    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.data.costing).toBeTruthy();
    expect(body.data.costing.profitAfterVatCny).toBeLessThan(0);
    expect(body.data.costing.verdict).toBe('REJECT');
    const direct = computeUnifiedOzonCosting({
      ozonPriceCny: 100,
      purchaseCostCny: 85,
      weightGrams: 300,
      vatPct: 22,
    });
    expect(body.data.costing.profitAfterVatCny).toBe(direct.profitAfterVatCny);
  });

  it('cross-review regressions: half-up VAT rounding, unrounded margin gate, cross-tier suggested price, comma/percent parsing, and REJECT import block', async () => {
    // 1. Half-up VAT rounding: 10.11 * 0.2 / 1.2 = 1.685 -> 1.69
    expect(computeInclusiveVatCny(10.11, 20)).toBe(1.69);

    // 2. Unrounded margin gate: 19.96% must NOT pass 20% target margin as RECOMMEND
    const edgeMargin = computeUnifiedOzonCosting({
      ozonPriceCny: 100,
      purchaseCostCny: 31.25,
      weightGrams: 100,
      commissionPct: 18,
      domesticFeeCny: 3,
      otherRatePct: 3,
      vatPct: 22,
      targetMarginPct: 20,
    });
    expect(edgeMargin.verdict).toBe('REVIEW');
    expect(edgeMargin.riskFlags).toContain('below_target_margin');

    // 3. Cross-tier suggested price convergence: 130 CNY + 50 CNY cost + 100g crosses 136 CNY band -> suggested price must satisfy 20% margin when re-evaluated
    const crossTier = computeUnifiedOzonCosting({
      ozonPriceCny: 130,
      purchaseCostCny: 50,
      weightGrams: 100,
      commissionPct: 18,
      domesticFeeCny: 3,
      otherRatePct: 3,
      vatPct: 22,
      targetMarginPct: 20,
    });
    expect(crossTier.suggestedSellPriceCny).toBeGreaterThan(136);
    const recheck = computeUnifiedOzonCosting({
      ozonPriceCny: crossTier.suggestedSellPriceCny!,
      purchaseCostCny: 50,
      weightGrams: 100,
      commissionPct: 18,
      domesticFeeCny: 3,
      otherRatePct: 3,
      vatPct: 22,
      targetMarginPct: 20,
    });
    expect(recheck.marginAfterVatPct).toBeGreaterThanOrEqual(20);

    // 4. Thousand separator 1,200.50, percent text 0.5%, and extension CSV headers 当前价(RUB) / 俄文标题
    const csvRows = parseCsvOrTsvText('SKU,俄文标题,当前价(RUB),佣金率,重量(g),采购成本\n88776655,"Термос 500мл","1,200.50",0.5%,350,20');
    const parsed = parseCostingSpreadsheetRows(csvRows);
    expect(parsed.items[0]).toMatchObject({
      ozonSku: '88776655',
      ozonTitle: 'Термос 500мл',
      ozonPriceRub: 1200.5,
      commissionPct: 0.5,
      weightGrams: 350,
      purchaseCostCny: 20,
    });

    // 5. batch-import-to-collect blocks REJECT rows by default and routes domestic 1688 imports to /collect/source
    const app = Fastify();
    await app.register(sourceCandidateRoutes, { prefix: '/api/source-candidates' });

    const rejectedRes = await app.inject({
      method: 'POST',
      url: '/api/source-candidates/batch-import-to-collect',
      payload: {
        items: [{ ozonSku: '100001', ozonPriceCny: 20, purchaseCostCny: 50, weightGrams: 200 }],
      },
    });
    expect(rejectedRes.statusCode).toBe(400);

    const domesticRes = await app.inject({
      method: 'POST',
      url: '/api/source-candidates/batch-import-to-collect',
      payload: {
        items: [{
          ozonSku: '200002',
          ozonPriceRub: 2000,
          weightGrams: 200,
          purchaseCostCny: 15,
          sourceUrl: 'https://detail.1688.com/offer/889900.html',
          sourcePlatform: '1688',
        }],
      },
    });
    expect(domesticRes.statusCode).toBe(200);
    expect(domesticRes.json().data.redirectUrl).toBe('/collect/source');
  });
});
