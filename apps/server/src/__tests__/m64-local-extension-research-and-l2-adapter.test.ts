import { beforeEach, describe, expect, it, vi } from 'vitest';
import Fastify from 'fastify';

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
  cachedWrites: [] as any[],
  systemConfig: new Map<string, string>(),
  idSeq: 1,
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

vi.mock('../services/source-image-search.js', async (importOriginal) => {
  const actual = await importOriginal<any>();
  return {
    ...actual,
    readCachedSourceImageSearch: vi.fn(async () => ({ hit: false, provider: 'none', items: [] })),
    writeCachedSourceImageSearch: vi.fn(async (params: any) => {
      state.cachedWrites.push(params);
      return { saved: Array.isArray(params.items) ? params.items.length : 0 };
    }),
  };
});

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
        for (const b of state.batches.values()) if (matchWhere(b, where)) return b;
        return null;
      }),
      findMany: vi.fn(async ({ where, take }: any) => {
        const list = [...state.batches.values()].filter((b) => matchWhere(b, where));
        return take ? list.slice(0, take) : list;
      }),
      update: vi.fn(async ({ where, data }: any) => {
        const cur = state.batches.get(where.id);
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
        for (const it of state.items.values()) if (matchWhere(it, where)) return it;
        return null;
      }),
      count: vi.fn(async ({ where }: any) => [...state.items.values()].filter((it) => matchWhere(it, where)).length),
      update: vi.fn(async ({ where, data }: any) => {
        const cur = state.items.get(where.id);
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
      findUnique: vi.fn(async () => null),
      update: vi.fn(async () => null),
    },
    // M65：后台 L2 云端图搜总开关（feature_cloud_image_search），由各用例按需设置
    systemConfig: {
      findUnique: vi.fn(async ({ where }: any) => {
        const value = state.systemConfig.get(where.key);
        return value === undefined ? null : { key: where.key, value };
      }),
      findMany: vi.fn(async () => [...state.systemConfig.entries()].map(([key, value]) => ({ key, value }))),
    },
  };
  return { prisma: db };
});

import {
  normalizeSourceImageOffers,
  queryPluggableCloudImageSearch,
} from '../services/source-image-search.js';
import { sourceCandidateRoutes } from '../routes/source-candidates.js';

describe('M64: L3 local extension research loop & L2 commercial image search adapter hardening', () => {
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
    state.cachedWrites = [];
    state.systemConfig.clear();
    state.idSeq = 1;
  });

  it('normalizes diverse commercial image-search API payload shapes into standard offers', () => {
    const offers = normalizeSourceImageOffers({
      offerList: [
        {
          offer_id: '7788990011',
          offerTitle: '加厚厨房抹布 5条装',
          price: { price: '19.90' },
          minOrderQuantity: 2,
          picUrl: '//cbu01.alicdn.com/img/1.jpg',
          companyName: '义乌源头厂',
          sales: '已售 300+',
        },
        {
          id: '7788990022',
          subject: '厨房抹布 单条',
          tradePrice: '6.5',
          moq: 10,
          imgUrl: 'http://cbu01.alicdn.com/img/2.jpg',
          shopName: '宁波厂',
          detail_url: 'https://detail.1688.com/offer/7788990022.html',
        },
      ],
    }, '1688');

    expect(offers).toHaveLength(2);
    expect(offers[0]).toMatchObject({
      offerId: '7788990011',
      title: '加厚厨房抹布 5条装',
      priceCny: 19.9,
      minOrderQty: 2,
      shopName: '义乌源头厂',
      imageUrl: 'https://cbu01.alicdn.com/img/1.jpg',
      detailUrl: 'https://detail.1688.com/offer/7788990011.html',
    });
    expect(offers[1]).toMatchObject({
      offerId: '7788990022',
      title: '厨房抹布 单条',
      priceCny: 6.5,
      minOrderQty: 10,
      shopName: '宁波厂',
      imageUrl: 'https://cbu01.alicdn.com/img/2.jpg',
      detailUrl: 'https://detail.1688.com/offer/7788990022.html',
    });
  });

  it('parses nested commercial API responses (data.offerList / result.items) and surfaces HTTP 429/502 without retrying', async () => {
    const nestedFetch = vi.fn().mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({
        code: 0,
        data: {
          offerList: [
            { offerId: '900112233', title: '保温杯 500ml', priceCny: 21.5, detailUrl: 'https://detail.1688.com/offer/900112233.html' },
          ],
        },
      }),
    });
    const nested = await queryPluggableCloudImageSearch({
      platform: '1688',
      imageUrl: 'https://cdn1.ozone.ru/s3/cup.jpg',
      apiUrl: 'https://img-search.example.test/v1/search',
      apiToken: 'test-token',
      fetcher: nestedFetch as any,
    });
    expect(nested.ok).toBe(true);
    expect(nested.provider).toBe('cloud_api');
    expect(nested.items[0]).toMatchObject({ offerId: '900112233', priceCny: 21.5 });

    const rateLimitedFetch = vi.fn().mockResolvedValueOnce({ ok: false, status: 429 });
    const limited = await queryPluggableCloudImageSearch({
      platform: '1688',
      imageUrl: 'https://cdn1.ozone.ru/s3/cup.jpg',
      apiUrl: 'https://img-search.example.test/v1/search',
      apiToken: 'test-token',
      fetcher: rateLimitedFetch as any,
    });
    expect(limited.ok).toBe(false);
    expect(limited.cloudConfigured).toBe(true);
    expect(limited.error).toContain('429');
    expect(rateLimitedFetch).toHaveBeenCalledTimes(1);
  });

  it('POST /batches/:batchId/items/:itemId/apply-candidates persists L3 local extension candidates, writes L1 cache, and recomputes authoritative costing', async () => {
    const app = Fastify();
    await app.register(sourceCandidateRoutes, { prefix: '/api/source-candidates' });

    // 1. 创建批次：商品缺主图/缺报价，初始为 REJECT
    const createRes = await app.inject({
      method: 'POST',
      url: '/api/source-candidates/batches',
      payload: {
        name: 'L3 补查测试批次',
        runInline: true,
        config: { vatPct: 22, targetMarginPct: 20, enablePreSearchPrune: false },
        items: [
          {
            ozonSku: '555666777',
            ozonTitle: 'Коврик силиконовый 1 шт',
            ozonImage: 'https://cdn.ozon.ru/local-research.jpg',
            ozonPriceRub: 1625, // 130 CNY
            weightGrams: 200,
          },
        ],
      },
    });
    expect(createRes.statusCode).toBe(201);
    const batchId = createRes.json().data.batch.id;
    const detailRes = await app.inject({ method: 'GET', url: `/api/source-candidates/batches/${batchId}` });
    const item = detailRes.json().data.items[0];
    expect(item.verdict).toBe('REJECT');

    // 2. 模拟扩展本地 L3 1688 MTOP 补查回传 4 个同款报价
    const applyRes = await app.inject({
      method: 'POST',
      url: `/api/source-candidates/batches/${batchId}/items/${item.id}/apply-candidates`,
      payload: {
        quoteSource: 'l3_local',
        candidates: [
          { offerId: '111', platform: '1688', title: '硅胶垫 单个', priceCny: 18, detailUrl: 'https://detail.1688.com/offer/111.html', shopName: '义乌A' },
          { offerId: '112', platform: '1688', title: '硅胶垫 升级', priceCny: 20, detailUrl: 'https://detail.1688.com/offer/112.html', shopName: '义乌B' },
          { offerId: '113', platform: '1688', title: '硅胶垫 常规', priceCny: 19, detailUrl: 'https://detail.1688.com/offer/113.html', shopName: '义乌C' },
          { offerId: '114', platform: '1688', title: '硅胶垫 款4', priceCny: 21, detailUrl: 'https://detail.1688.com/offer/114.html', shopName: '义乌D' },
        ],
      },
    });
    expect(applyRes.statusCode).toBe(200);
    const applied = applyRes.json().data;
    expect(applied.item.stage).toBe('SEARCHED');
    expect(applied.item.quoteSource).toBe('l3_local');
    expect(applied.item.candidates).toHaveLength(4);
    expect(applied.item.selectedCandidateIndex).toBe(0);
    expect(applied.item.verdict).toBe('RECOMMEND');
    expect(applied.item.selectedPurchaseCostCny).toBe(19.5);
    expect(applied.item.costingResult.purchaseCostCny).toBe(19.5);
    expect(applied.batch.matchedItems).toBe(1);
    // 同步回写 L1 24h 团队缓存，供其他 SKU / 下次直接命中
    expect(state.cachedWrites).toHaveLength(1);
    expect(state.cachedWrites[0]).toMatchObject({
      userId: 'user-a',
      platform: '1688',
      imageUrl: 'https://cdn.ozon.ru/local-research.jpg',
      provider: 'local_mtop',
    });

    // 3. 空候选或非法报价必须返回 400
    const badRes = await app.inject({
      method: 'POST',
      url: `/api/source-candidates/batches/${batchId}/items/${item.id}/apply-candidates`,
      payload: { candidates: [] },
    });
    expect(badRes.statusCode).toBe(400);

    // 4. 租户隔离：其他用户不能向该批次写入候选
    state.currentUser.userId = 'user-b';
    const crossTenantRes = await app.inject({
      method: 'POST',
      url: `/api/source-candidates/batches/${batchId}/items/${item.id}/apply-candidates`,
      payload: {
        candidates: [{ offerId: '999', priceCny: 10, detailUrl: 'https://detail.1688.com/offer/999.html' }],
      },
    });
    expect(crossTenantRes.statusCode).toBe(404);
  });

  it.each([429, 500, 401])('keeps every unsearched row retryable when L2 answers HTTP %i', async (status) => {
    const fetchMock = vi.fn(async () => ({ ok: false, status }));
    vi.stubEnv('SOURCE_IMAGE_SEARCH_API_URL', 'https://img-search.example.test/v1/search');
    vi.stubGlobal('fetch', fetchMock);
    // M65：后台 L2 总开关默认关闭，这里模拟管理员已在后台设置里开启
    state.systemConfig.set('feature_cloud_image_search', 'true');
    try {
      const app = Fastify();
      await app.register(sourceCandidateRoutes, { prefix: '/api/source-candidates' });
      const res = await app.inject({
        method: 'POST',
        url: '/api/source-candidates/batches',
        payload: {
          runInline: true,
          config: { enablePreSearchPrune: false, allowCloudImageSearch: true },
          items: Array.from({ length: 8 }, (_, i) => ({
            ozonSku: String(700000000 + i),
            ozonImage: `https://cdn.ozon.ru/l2-${i}.jpg`,
            ozonPriceRub: 1625,
            weightGrams: 200,
          })),
        },
      });
      expect(res.statusCode).toBe(201);
      expect([...state.items.values()].map((it) => it.stage)).toEqual(Array(8).fill('FAILED'));
      // 429 熔断后，未发出的行不得再请求上游（首轮并发上限 6）
      if (status === 429) expect(fetchMock.mock.calls.length).toBeLessThanOrEqual(6);
    } finally {
      vi.unstubAllGlobals();
      vi.unstubAllEnvs();
    }
  });

  it('requires a fresh review after research replaces an approved price, and refuses imported rows', async () => {
    const app = Fastify();
    await app.register(sourceCandidateRoutes, { prefix: '/api/source-candidates' });
    const created = await app.inject({
      method: 'POST',
      url: '/api/source-candidates/batches',
      payload: { runInline: true, items: [{ ozonSku: '800000001', ozonPriceRub: 1625, weightGrams: 200, purchaseCostCny: 21 }] },
    });
    const batchId = created.json().data.batch.id;
    const item = [...state.items.values()][0];
    const apply = () => app.inject({
      method: 'POST',
      url: `/api/source-candidates/batches/${batchId}/items/${item.id}/apply-candidates`,
      payload: { candidates: [{ offerId: '1234567', priceCny: 35 }] },
    });

    state.items.set(item.id, { ...item, reviewStatus: 'APPROVED' });
    const replaced = await apply();
    expect(replaced.statusCode).toBe(200);
    expect(replaced.json().data.item.reviewStatus).toBe('UNREVIEWED');

    state.items.set(item.id, { ...item, reviewStatus: 'IMPORTED' });
    expect((await apply()).statusCode).toBe(409);
    expect(state.items.get(item.id).selectedPurchaseCostCny).toBe(21);
  });
});
