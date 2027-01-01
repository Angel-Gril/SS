import { beforeEach, describe, expect, it, vi } from 'vitest';
import Fastify from 'fastify';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

const state = vi.hoisted(() => ({
  currentUser: {
    userId: 'user-a',
    actorUserId: 'user-a',
    role: 'USER',
    isSuperAdmin: false,
    isSubAccount: false,
  },
  batches: new Map<string, any>(),
  items: new Map<string, any>(),
  mappings: new Map<string, any>(),
  supplyGoods: [] as any[],
  cachedImageQuotes: new Map<string, any[]>(),
  imageSearchCalls: 0,
  idSeq: 1,
}));

vi.mock('../lib/redis.js', () => ({
  redisDisabled: true,
  redis: null,
}));

vi.mock('../lib/auth.js', () => ({
  authenticate: async (req: any) => {
    req.user = { ...state.currentUser };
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
    state.imageSearchCalls += 1;
    const items = state.cachedImageQuotes.get(imageUrl);
    if (items?.length) {
      return { hit: true, provider: 'cache', items, cachedAt: '2026-12-25T00:00:00.000Z' };
    }
    return { hit: false, provider: 'none', items: [] };
  }),
  queryPluggableCloudImageSearch: vi.fn(async () => ({ ok: false, cloudConfigured: false, provider: 'none', items: [] })),
  isCloudImageSearchConfigured: vi.fn(() => false),
  resolveCloudImageSearchAvailability: vi.fn(async () => ({ configured: false, enabled: false })),
  isCloudImageSearchEnabledForServer: vi.fn(async () => false),
  writeCachedSourceImageSearch: vi.fn(async () => ({ saved: 1 })),
}));

function matchWhere(record: any, where: any): boolean {
  if (!where) return true;
  for (const [k, v] of Object.entries(where)) {
    if (k === 'OR' && Array.isArray(v)) {
      if (!v.some((cond) => matchWhere(record, cond))) return false;
      continue;
    }
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      if ('in' in v && Array.isArray((v as any).in)) {
        if (!(v as any).in.includes(record[k])) return false;
        continue;
      }
      if ('not' in v) {
        if (record[k] === (v as any).not) return false;
        continue;
      }
      if ('contains' in v) {
        const needle = String((v as any).contains || '').toLowerCase();
        if (!String(record[k] || '').toLowerCase().includes(needle)) return false;
        continue;
      }
    }
    if (record[k] !== v) return false;
  }
  return true;
}

vi.mock('../lib/prisma.js', () => {
  const db: any = {
    exchangeRate: {
      findFirst: vi.fn(async () => ({ rate: 0.08 })), // 1 CNY = 12.5 RUB
    },
    costingBatch: {
      create: vi.fn(async ({ data }: any) => {
        const id = `batch-${state.idSeq++}`;
        const row = {
          id,
          processedItems: 0,
          prunedItems: 0,
          matchedItems: 0,
          recommendItems: 0,
          reviewItems: 0,
          rejectItems: 0,
          failedItems: 0,
          approvedItems: 0,
          importedItems: 0,
          lastError: null,
          startedAt: null,
          finishedAt: null,
          createdAt: new Date(),
          updatedAt: new Date(),
          ...data,
        };
        state.batches.set(id, row);
        return row;
      }),
      findUnique: vi.fn(async ({ where }: any) => state.batches.get(where.id) ?? null),
      findFirst: vi.fn(async ({ where }: any) => {
        for (const b of state.batches.values()) {
          if (matchWhere(b, where)) return b;
        }
        return null;
      }),
      findMany: vi.fn(async ({ where, take }: any) => {
        const list = [...state.batches.values()].filter((b) => matchWhere(b, where));
        return take ? list.slice(0, take) : list;
      }),
      update: vi.fn(async ({ where, data }: any) => {
        const cur = state.batches.get(where.id);
        if (!cur) throw new Error('batch not found');
        const next = { ...cur, ...data, updatedAt: new Date() };
        state.batches.set(where.id, next);
        return next;
      }),
      updateMany: vi.fn(async ({ where, data }: any) => {
        let count = 0;
        for (const [id, b] of state.batches.entries()) {
          if (matchWhere(b, where)) {
            state.batches.set(id, { ...b, ...data, updatedAt: new Date() });
            count += 1;
          }
        }
        return { count };
      }),
      delete: vi.fn(async ({ where }: any) => {
        const cur = state.batches.get(where.id);
        state.batches.delete(where.id);
        for (const [id, it] of state.items.entries()) {
          if (it.batchId === where.id) state.items.delete(id);
        }
        return cur;
      }),
    },
    costingBatchItem: {
      createMany: vi.fn(async ({ data }: any) => {
        for (const entry of data) {
          const id = `item-${state.idSeq++}`;
          state.items.set(id, {
            id,
            maxBreakEvenPurchaseCostCny: null,
            maxAcceptablePurchaseCostCny: null,
            prunedReason: null,
            candidates: null,
            selectedCandidateIndex: null,
            selectedSourceUrl: '',
            selectedSourcePlatform: '',
            selectedSupplierTitle: '',
            selectedPurchaseCostCny: null,
            profitAfterVatCny: null,
            marginAfterVatPct: null,
            costingResult: null,
            errorMessage: null,
            createdAt: new Date(),
            updatedAt: new Date(),
            ...entry,
          });
        }
        return { count: data.length };
      }),
      findMany: vi.fn(async ({ where, skip = 0, take }: any) => {
        const list = [...state.items.values()]
          .filter((it) => matchWhere(it, where))
          .sort((a, b) => a.rowIndex - b.rowIndex);
        return take ? list.slice(skip, skip + take) : list.slice(skip);
      }),
      findFirst: vi.fn(async ({ where }: any) => {
        for (const it of state.items.values()) {
          if (matchWhere(it, where)) return it;
        }
        return null;
      }),
      count: vi.fn(async ({ where }: any) => [...state.items.values()].filter((it) => matchWhere(it, where)).length),
      update: vi.fn(async ({ where, data }: any) => {
        const cur = state.items.get(where.id);
        if (!cur) throw new Error('item not found');
        const next = { ...cur, ...data, updatedAt: new Date() };
        state.items.set(where.id, next);
        return next;
      }),
      updateMany: vi.fn(async ({ where, data }: any) => {
        let count = 0;
        for (const [id, it] of state.items.entries()) {
          if (matchWhere(it, where)) {
            state.items.set(id, { ...it, ...data, updatedAt: new Date() });
            count += 1;
          }
        }
        return { count };
      }),
    },
    verifiedSourceMapping: {
      findUnique: vi.fn(async ({ where }: any) => {
        const key = `${where.userId_ozonSku.userId}:${where.userId_ozonSku.ozonSku}`;
        return state.mappings.get(key) ?? null;
      }),
      upsert: vi.fn(async ({ where, create, update }: any) => {
        const key = `${where.userId_ozonSku.userId}:${where.userId_ozonSku.ozonSku}`;
        const existing = state.mappings.get(key);
        const next = existing
          ? { ...existing, ...update, updatedAt: new Date() }
          : { id: `map-${state.idSeq++}`, ...create, createdAt: new Date(), updatedAt: new Date() };
        state.mappings.set(key, next);
        return next;
      }),
      update: vi.fn(async ({ where, data }: any) => {
        for (const [key, m] of state.mappings.entries()) {
          if (m.id === where.id) {
            const next = {
              ...m,
              hitCount: data.hitCount?.increment ? m.hitCount + data.hitCount.increment : m.hitCount,
              lastUsedAt: data.lastUsedAt ?? m.lastUsedAt,
            };
            state.mappings.set(key, next);
            return next;
          }
        }
        return null;
      }),
      count: vi.fn(async ({ where }: any) => [...state.mappings.values()].filter((m) => matchWhere(m, where)).length),
      findMany: vi.fn(async ({ where, take }: any) => {
        const list = [...state.mappings.values()].filter((m) => matchWhere(m, where));
        return take ? list.slice(0, take) : list;
      }),
    },
    supplyGoods: {
      findFirst: vi.fn(async ({ where }: any) => state.supplyGoods.find((g) => matchWhere(g, where)) ?? null),
      create: vi.fn(async ({ data }: any) => {
        const created = { id: `sg-${state.idSeq++}`, ...data };
        state.supplyGoods.push(created);
        return created;
      }),
      update: vi.fn(async ({ where, data }: any) => {
        const idx = state.supplyGoods.findIndex((g) => g.id === where.id);
        if (idx >= 0) state.supplyGoods[idx] = { ...state.supplyGoods[idx], ...data };
        return state.supplyGoods[idx];
      }),
    },
    $transaction: vi.fn(async (fn: any) => fn({ ...db, $queryRaw: vi.fn(async () => []) })),
  };
  return { prisma: db };
});

import { computePreSearchPurchaseBudget } from 'shared/ozon-costing-engine';
import { parseCostingSpreadsheetRows, parseXlsxWorkbook } from 'shared/xlsx-codec';
import { sourceCandidateRoutes } from '../routes/source-candidates.js';

describe('M63: Pre-search pruning, extension main-image XLSX handoff, persistent costing batches & L0 fast review', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    state.currentUser = {
      userId: 'user-a',
      actorUserId: 'user-a',
      role: 'USER',
      isSuperAdmin: false,
      isSubAccount: false,
    };
    state.batches.clear();
    state.items.clear();
    state.mappings.clear();
    state.supplyGoods = [];
    state.cachedImageQuotes.clear();
    state.imageSearchCalls = 0;
    state.idSeq = 1;
  });

  it('prunes unprofitable SKUs before image search while protecting weight-missing light candidates from false pruning', () => {
    // 低价高重：售价 ¥30 (375 RUB)，重 450g -> Extra Small 运费 ¥19.50，VAT ¥5.41，佣金 ¥5.40 -> 0 元拿货都亏，直接剪枝
    const doomed = computePreSearchPurchaseBudget({
      ozonPriceRub: 375,
      cnyToRubRate: 12.5,
      weightGrams: 450,
      vatPct: 22,
      targetMarginPct: 20,
      minViablePurchaseCostCny: 3,
    });
    expect(doomed.shouldPrune).toBe(true);
    expect(doomed.maxBreakEvenPurchaseCostCny).toBeLessThan(0);

    // 正常利润空间：售价 ¥130 (1625 RUB)，重 200g -> 有充足采购空间，不剪枝
    const viable = computePreSearchPurchaseBudget({
      ozonPriceRub: 1625,
      cnyToRubRate: 12.5,
      weightGrams: 200,
      vatPct: 22,
      targetMarginPct: 20,
      minViablePurchaseCostCny: 3,
    });
    expect(viable.shouldPrune).toBe(false);
    expect(viable.maxAcceptablePurchaseCostCny).toBeGreaterThan(35);

    // 缺重防误杀：售价 ¥40 (500 RUB) 缺重（默认运费 ¥18 会让 maxAcceptable 为负），但按理论最低运费 ¥3.12 仍有 ¥9.8+ 采购空间，绝不误杀
    const missingWeightViable = computePreSearchPurchaseBudget({
      ozonPriceRub: 500,
      cnyToRubRate: 12.5,
      weightGrams: null,
      vatPct: 22,
      targetMarginPct: 20,
      minViablePurchaseCostCny: 3,
    });
    expect(missingWeightViable.shouldPrune).toBe(false);

    // 缺重但提供长宽高三维尺寸时，按体积重计算真实运费，不再落入 ¥18 缺重默认估算
    const volumetric = computePreSearchPurchaseBudget({
      ozonPriceRub: 1250,
      cnyToRubRate: 12.5,
      weightGrams: null,
      lengthMm: 300,
      widthMm: 200,
      heightMm: 100, // 30*20*10 / 12000 = 0.5kg = 500g
      vatPct: 22,
      targetMarginPct: 20,
    });
    expect(volumetric.shipping.estimated).toBe(false);
    expect(volumetric.shipping.chargeableWeightG).toBe(500);
  });

  it('round-trips extension list XLSX export with main image URL into costing workbench rows', async () => {
    const extList = require('../../../../extensions/ss-erp/shared/ozon/list-filter-and-export.js');
    const bytes: Uint8Array = extList.buildOzonListXlsxBytes([
      {
        sku: '3246701037',
        title: 'Термос стальной 500 мл',
        url: 'https://www.ozon.ru/product/3246701037/',
        image: 'https://cdn1.ozone.ru/s3/multimedia-1/thermos-main.jpg',
        priceRub: 1700,
        weightGrams: 450,
        salesSchema: 'FBO',
      },
    ], { rubPerCny: 12.5 });

    const sheets = await parseXlsxWorkbook(bytes);
    const parsed = parseCostingSpreadsheetRows(sheets[0]!.rows);
    expect(parsed.items).toHaveLength(1);
    expect(parsed.items[0]).toMatchObject({
      ozonSku: '3246701037',
      ozonImage: 'https://cdn1.ozone.ru/s3/multimedia-1/thermos-main.jpg',
      ozonPriceRub: 1700,
      weightGrams: 450,
    });
  });

  it('executes full persistent batch lifecycle: prune -> L1 candidates -> zero-search recalc -> fast review L0 save -> L0 reuse -> import & tenant isolation', async () => {
    const app = Fastify();
    await app.register(sourceCandidateRoutes, { prefix: '/api/source-candidates' });

    state.cachedImageQuotes.set('https://cdn.ozon.ru/good-sku.jpg', [
      { offerId: '8001', platform: '1688', title: '硅胶厨房垫 单个', priceCny: 18, detailUrl: 'https://detail.1688.com/offer/8001.html', shopName: '义乌A厂', imageUrl: 'https://cbu01.alicdn.com/1.jpg' },
      { offerId: '8002', platform: '1688', title: '硅胶厨房垫 升级款', priceCny: 21, detailUrl: 'https://detail.1688.com/offer/8002.html', shopName: '义乌B厂', imageUrl: 'https://cbu01.alicdn.com/2.jpg' },
      { offerId: '8003', platform: '1688', title: '硅胶厨房垫 常规款', priceCny: 19, detailUrl: 'https://detail.1688.com/offer/8003.html', shopName: '宁波C厂', imageUrl: 'https://cbu01.alicdn.com/3.jpg' },
    ]);

    // 1. 创建批次（inline 完成）：第 1 条被搜前剪枝（0 次图搜），第 2 条命中 L1 缓存并保留 3 个候选
    const createRes = await app.inject({
      method: 'POST',
      url: '/api/source-candidates/batches',
      payload: {
        name: '竞品店测试批次',
        runInline: true,
        config: { vatPct: 22, targetMarginPct: 20, enablePreSearchPrune: true, minViablePurchaseCostCny: 3 },
        items: [
          {
            ozonSku: '100000001',
            ozonTitle: 'Дешевый товар',
            ozonImage: 'https://cdn.ozon.ru/should-not-search.jpg',
            ozonPriceRub: 300, // 24 CNY, 450g -> 必被搜前剪枝
            weightGrams: 450,
          },
          {
            ozonSku: '200000002',
            ozonTitle: 'Коврик силиконовый 1 шт',
            ozonImage: 'https://cdn.ozon.ru/good-sku.jpg',
            ozonPriceRub: 1625, // 130 CNY, 200g -> 命中 L1
            weightGrams: 200,
          },
        ],
      },
    });
    expect(createRes.statusCode).toBe(201);
    const created = createRes.json().data.batch;
    expect(created.status).toBe('COMPLETED');
    expect(created.prunedItems).toBe(1);
    expect(created.recommendItems).toBe(1);
    // 被剪枝的第 1 条绝不能触发图搜，总图搜次数严格等于 1
    expect(state.imageSearchCalls).toBe(1);

    // 2. 查看批次明细，确认第 2 条保存了 3 个候选
    const detailRes = await app.inject({
      method: 'GET',
      url: `/api/source-candidates/batches/${created.id}`,
    });
    expect(detailRes.statusCode).toBe(200);
    const detailItems = detailRes.json().data.items;
    expect(detailItems[0].stage).toBe('PRUNED');
    expect(detailItems[1].stage).toBe('SEARCHED');
    expect(detailItems[1].candidates).toHaveLength(3);

    // 3. 调参免搜图重算（VAT 22% -> 0%）：必须 0 次新增图搜，且利润立刻上涨
    const profitBefore = detailItems[1].profitAfterVatCny;
    const recalcRes = await app.inject({
      method: 'POST',
      url: `/api/source-candidates/batches/${created.id}/recalculate`,
      payload: { config: { vatPct: 0 } },
    });
    expect(recalcRes.statusCode).toBe(200);
    expect(state.imageSearchCalls).toBe(1); // 0 次重复图搜
    const afterRecalc = await app.inject({ method: 'GET', url: `/api/source-candidates/batches/${created.id}` });
    expect(afterRecalc.json().data.items[1].profitAfterVatCny).toBeGreaterThan(profitBefore);

    // 4. 人工快审：选中第 2 个候选（index 1，¥21）并确认同款 -> 自动写入 L0 映射库
    const goodItemId = detailItems[1].id;
    const reviewRes = await app.inject({
      method: 'PATCH',
      url: `/api/source-candidates/batches/${created.id}/items/${goodItemId}/review`,
      payload: {
        decision: 'APPROVED',
        selectedCandidateIndex: 1,
        saveToL0Mapping: true,
      },
    });
    expect(reviewRes.statusCode).toBe(200);
    expect(reviewRes.json().data.l0MappingSaved).toBe(true);
    expect(reviewRes.json().data.item.selectedPurchaseCostCny).toBe(21);
    expect(reviewRes.json().data.item.selectedSourceUrl).toBe('https://detail.1688.com/offer/8002.html');

    // 5. 新建第二个批次包含同 SKU 200000002 -> 直接命中 L0 映射库，0 次 L1/L2 图搜！
    const batch2Res = await app.inject({
      method: 'POST',
      url: '/api/source-candidates/batches',
      payload: {
        name: '复核复用 L0 批次',
        runInline: true,
        items: [{ ozonSku: '200000002', ozonImage: 'https://cdn.ozon.ru/good-sku.jpg', ozonPriceRub: 1625, weightGrams: 200 }],
      },
    });
    expect(batch2Res.statusCode).toBe(201);
    expect(state.imageSearchCalls).toBe(1); // 仍为 1，L0 直接命中未触发图搜！
    const batch2Detail = await app.inject({ method: 'GET', url: `/api/source-candidates/batches/${batch2Res.json().data.batch.id}` });
    expect(batch2Detail.json().data.items[0].quoteSource).toBe('l0_mapping');
    expect(batch2Detail.json().data.items[0].selectedPurchaseCostCny).toBe(21);

    // 6. 一键批量导入已确认项至待上架库
    const importRes = await app.inject({
      method: 'POST',
      url: `/api/source-candidates/batches/${created.id}/import-approved`,
      payload: {},
    });
    expect(importRes.statusCode).toBe(200);
    expect(importRes.json().data.importedCount).toBe(1);
    expect(importRes.json().data.redirectUrl).toBe('/collect/source');
    expect(state.supplyGoods).toHaveLength(1);
    expect(state.supplyGoods[0].purchasePrice).toBe(21);

    // 7. 审核校验：无采购价条目直接 APPROVED 必须返回 400；给 PRUNED 行人工填价确认后转为 SEARCHED 且重算不丢失人工确认
    const prunedItemId = detailItems[0].id;
    const approveNoCostRes = await app.inject({
      method: 'PATCH',
      url: `/api/source-candidates/batches/${created.id}/items/${prunedItemId}/review`,
      payload: { decision: 'APPROVED' },
    });
    expect(approveNoCostRes.statusCode).toBe(400);

    const rescuePrunedRes = await app.inject({
      method: 'PATCH',
      url: `/api/source-candidates/batches/${created.id}/items/${prunedItemId}/review`,
      payload: {
        decision: 'APPROVED',
        purchaseCostCny: 2,
        sourceUrl: 'javascript:alert(1)', // 危险协议必须被清洗
      },
    });
    expect(rescuePrunedRes.statusCode).toBe(200);
    expect(rescuePrunedRes.json().data.item.stage).toBe('SEARCHED');
    expect(rescuePrunedRes.json().data.item.selectedSourceUrl).toBe('');

    const recalcAfterRescue = await app.inject({
      method: 'POST',
      url: `/api/source-candidates/batches/${created.id}/recalculate`,
      payload: { config: { vatPct: 5 } },
    });
    expect(recalcAfterRescue.statusCode).toBe(200);
    const rescuedCheck = await app.inject({ method: 'GET', url: `/api/source-candidates/batches/${created.id}` });
    expect(rescuedCheck.json().data.items[0].stage).toBe('SEARCHED');
    expect(rescuedCheck.json().data.items[0].reviewStatus).toBe('APPROVED');
    expect(rescuedCheck.json().data.items[0].selectedPurchaseCostCny).toBe(2);

    // 8. 租户隔离校验：换 user-b 无法查看/删除 user-a 的批次
    state.currentUser.userId = 'user-b';
    const crossTenantGet = await app.inject({ method: 'GET', url: `/api/source-candidates/batches/${created.id}` });
    expect(crossTenantGet.statusCode).toBe(404);
    const crossTenantDel = await app.inject({ method: 'DELETE', url: `/api/source-candidates/batches/${created.id}` });
    expect(crossTenantDel.statusCode).toBe(404);
  });
});
