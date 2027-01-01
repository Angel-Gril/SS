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
    if (k === 'AND' && Array.isArray(v)) {
      if (!v.every((cond) => matchWhere(record, cond))) return false;
      continue;
    }
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      if ('in' in v && Array.isArray((v as any).in)) {
        if (!(v as any).in.includes(record[k])) return false;
        continue;
      }
      if ('notIn' in v && Array.isArray((v as any).notIn)) {
        if ((v as any).notIn.includes(record[k])) return false;
        continue;
      }
      if ('lte' in v) {
        if (record[k] === null || record[k] === undefined || record[k] > (v as any).lte) return false;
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
    exchangeRate: { findFirst: vi.fn(async () => ({ rate: 0.08 })) },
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
      upsert: vi.fn(async () => null),
    },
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
  isCloudImageSearchConfigured,
  normalizeSourceImageOffers,
  queryPluggableCloudImageSearch,
} from '../services/source-image-search.js';
import { sourceCandidateRoutes } from '../routes/source-candidates.js';

describe('M65: multi-platform local research candidates & OneBound L2 cloud adapter', () => {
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

  it('keeps the admin L2 cloud image search switch off by default and enforces it in batch costing', async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ items: [{ offerId: '900112233', title: '同款', priceCny: 21.5 }] }),
    }));
    vi.stubEnv('SOURCE_IMAGE_SEARCH_API_URL', 'https://img-search.example.test/v1/search');
    vi.stubGlobal('fetch', fetchMock);
    try {
      const app = Fastify();
      await app.register(sourceCandidateRoutes, { prefix: '/api/source-candidates' });
      // 默认（未在后台设置里开启）即使批次配置勾选了 L2 也不得调用商用云图搜
      const off = await app.inject({
        method: 'POST',
        url: '/api/source-candidates/batches',
        payload: {
          runInline: true,
          config: { enablePreSearchPrune: false, allowCloudImageSearch: true },
          items: [{ ozonSku: '910000001', ozonImage: 'https://cdn.ozon.ru/l2-switch-off.jpg', ozonPriceRub: 1625, weightGrams: 200 }],
        },
      });
      expect(off.statusCode).toBe(201);
      expect(fetchMock).not.toHaveBeenCalled();
      expect(off.json().data.cloudImageSearchConfigured).toBe(false);

      // 后台设置打开 feature_cloud_image_search 后才允许调用（Worker 读取同一配置）
      state.systemConfig.set('feature_cloud_image_search', 'true');
      const { queryPluggableCloudImageSearch: _unused, ...rest } = await import('../services/source-image-search.js');
      expect(Object.keys(rest)).toContain('isCloudImageSearchEnabledForServer');
      const on = await app.inject({
        method: 'POST',
        url: '/api/source-candidates/batches',
        payload: {
          runInline: true,
          config: { enablePreSearchPrune: false, allowCloudImageSearch: true },
          items: [{ ozonSku: '910000002', ozonImage: 'https://cdn.ozon.ru/l2-switch-on.jpg', ozonPriceRub: 1625, weightGrams: 200 }],
        },
      });
      expect(on.statusCode).toBe(201);
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(on.json().data.cloudImageSearchConfigured).toBe(true);
    } finally {
      vi.unstubAllGlobals();
      vi.unstubAllEnvs();
    }
  });

  it('treats OneBound cloud search as configured only when URL, key and secret are all present', () => {
    expect(isCloudImageSearchConfigured({ SOURCE_IMAGE_SEARCH_API_URL: '' })).toBe(false);
    expect(isCloudImageSearchConfigured({ SOURCE_IMAGE_SEARCH_API_URL: 'https://api-gw.onebound.cn/1688/' })).toBe(false);
    expect(isCloudImageSearchConfigured({
      SOURCE_IMAGE_SEARCH_API_URL: 'https://api-gw.onebound.cn/1688/',
      SOURCE_IMAGE_SEARCH_API_KEY: 'k',
    })).toBe(false);
    expect(isCloudImageSearchConfigured({
      SOURCE_IMAGE_SEARCH_API_URL: 'https://api-gw.onebound.cn/1688/',
      SOURCE_IMAGE_SEARCH_API_KEY: 'k',
      SOURCE_IMAGE_SEARCH_API_SECRET: 's',
    })).toBe(true);
    // 自定义 HTTP 适配器只需 URL（TOKEN 可选）
    expect(isCloudImageSearchConfigured({ SOURCE_IMAGE_SEARCH_API_URL: 'https://img-search.example.test/v1/search' })).toBe(true);
  });

  it('normalizes OneBound items.item[] and Taobao/Pinduoduo local offers into standard offers', () => {
    const onebound = normalizeSourceImageOffers({
      items: {
        page: '1',
        total_results: 670,
        item: [
          {
            title: '斗牛2.0篮球袜长筒男实战精英袜子',
            pic_url: 'https://cbu01.alicdn.com/O1CN01.jpg',
            promotion_price: '4.50',
            price: '5.00',
            sales: 25452,
            num_iid: 741422477524,
            turn_head: '17%',
            one_psale: true,
            detail_url: 'https://detail.1688.com/offer/741422477524.html',
          },
        ],
      },
      error_code: '0000',
    }, '1688');
    expect(onebound).toHaveLength(1);
    expect(onebound[0]).toMatchObject({
      platform: '1688',
      offerId: '741422477524',
      title: '斗牛2.0篮球袜长筒男实战精英袜子',
      priceCny: 4.5,
      imageUrl: 'https://cbu01.alicdn.com/O1CN01.jpg',
      detailUrl: 'https://detail.1688.com/offer/741422477524.html',
    });

    const local = normalizeSourceImageOffers([
      { platform: 'taobao', offerId: '1004571665798', title: '3M电工胶布', priceCny: 3.84, shopName: '圳牌', salesText: '20万+人付款', imageUrl: 'https://g-search3.alicdn.com/a.jpg', detailUrl: 'https://detail.tmall.com/item.htm?id=1004571665798' },
      { platform: 'pdd', offerId: '5566778899', title: '厨房抹布', priceCny: 4.5, shopName: '义乌日用', imageUrl: 'https://img.pddpic.com/a.jpg', detailUrl: 'https://pifa.pinduoduo.com/goods/detail/?gid=5566778899' },
    ], '1688');
    expect(local.map((o) => o.platform)).toEqual(['taobao', 'pdd']);
    expect(local[1]?.offerId).toBe('5566778899');
  });

  it('OneBound adapter uploads the image then searches by imgid, and maps no-result / rate-limit / auth error codes', async () => {
    const calls: string[] = [];
    const fetcher = vi.fn(async (url: string) => {
      calls.push(url);
      if (url.includes('/upload_img/')) {
        return { ok: true, status: 200, json: async () => ({ status: 1, name: 'TB14_img_id', error_code: '0000', reason: 'ok' }) };
      }
      if (url.includes('/item_search_img/')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            items: { item: [{ num_iid: 741422477524, title: '篮球袜', price: '4.50', pic_url: 'https://cbu01.alicdn.com/x.jpg', detail_url: 'https://detail.1688.com/offer/741422477524.html' }] },
            error_code: '0000',
          }),
        };
      }
      throw new Error('unexpected ' + url);
    });
    const base = {
      platform: '1688',
      imageUrl: 'https://ir-20.ozonstatic.cn/s3/multimedia-1-9/wc1000/8258104233.jpg',
      apiUrl: 'https://api-gw.onebound.cn/1688/',
      apiKey: 'k-test',
      apiSecret: 's-test',
      imageLoader: async () => ({ base64: 'aGVsbG8=', contentType: 'image/jpeg' }),
      fetcher: fetcher as any,
    };
    const ok = await queryPluggableCloudImageSearch(base);
    expect(ok.ok).toBe(true);
    expect(ok.vendor).toBe('onebound');
    expect(calls[0]).toContain('/upload_img/?');
    expect(calls[1]).toContain('/item_search_img/?');
    expect(ok.items[0]).toMatchObject({ offerId: '741422477524', priceCny: 4.5 });
    expect(calls[0]).toContain('upload_img');
    expect(calls[0]).toContain('key=k-test');
    expect(calls[0]).toContain('secret=s-test');
    expect(calls[0]).toContain('imgcode=aGVsbG8%3D');
    expect(calls[1]).toContain('item_search_img');
    expect(calls[1]).toContain('imgid=TB14_img_id');
    expect(calls[1]).toContain('cache=no');
    // 密钥不得出现在返回给前端的错误里
    expect(JSON.stringify(ok)).not.toContain('s-test');

    const noResult = await queryPluggableCloudImageSearch({
      ...base,
      fetcher: vi.fn(async (url: string) => ({
        ok: true, status: 200,
        json: async () => (url.includes('/upload_img/')
          ? { status: 1, name: 'X', error_code: '0000' }
          : { error: 'item-not-found', reason: '商品没找到', error_code: '2000', success: 0 }),
      })) as any,
    });
    expect(noResult.ok).toBe(false);
    expect(noResult.rateLimited).toBeFalsy();
    expect(noResult.error).toContain('未返回同款');

    const limited = await queryPluggableCloudImageSearch({
      ...base,
      fetcher: vi.fn(async (url: string) => ({
        ok: true, status: 200,
        json: async () => (url.includes('/upload_img/')
          ? { status: 1, name: 'X', error_code: '0000' }
          : { error_code: '4008', reason: 'API rate limit exceeded' }),
      })) as any,
    });
    expect(limited.ok).toBe(false);
    expect(limited.rateLimited).toBe(true);
    expect(limited.error).not.toContain('s-test');

    const authFailed = await queryPluggableCloudImageSearch({
      ...base,
      fetcher: vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ error_code: '4005', reason: 'Invalid authentication credentials' }) })) as any,
    });
    expect(authFailed.ok).toBe(false);
    expect(authFailed.error).toContain('鉴权');
    expect(authFailed.error).not.toContain('k-test');

    // 内置万邦适配器只接 1688，其它平台不得用 1688 结果冒充
    const otherPlatform = await queryPluggableCloudImageSearch({ ...base, platform: 'taobao' });
    expect(otherPlatform.ok).toBe(false);
    expect(otherPlatform.vendor).toBe('onebound');
    expect(otherPlatform.items).toEqual([]);
  });

  it('apply-candidates pools 1688 wholesale quotes first and caches each platform separately; local-research-queue and image endpoints work', async () => {
    const app = Fastify();
    await app.register(sourceCandidateRoutes, { prefix: '/api/source-candidates' });

    const createRes = await app.inject({
      method: 'POST',
      url: '/api/source-candidates/batches',
      payload: {
        name: 'M65 多平台补查',
        runInline: true,
        config: { vatPct: 22, targetMarginPct: 20, enablePreSearchPrune: false },
        items: [
          { ozonSku: '555666777', ozonTitle: 'Коврик', ozonPriceRub: 1625, weightGrams: 200 },
          { ozonSku: '555666778', ozonTitle: 'Коврик 2', ozonPriceRub: 1625, weightGrams: 200, ozonImage: 'https://ir-20.ozonstatic.cn/s3/two.jpg' },
        ],
      },
    });
    expect(createRes.statusCode).toBe(201);
    const batchId = createRes.json().data.batch.id;
    const list = [...state.items.values()].sort((a, b) => a.rowIndex - b.rowIndex);
    const noImageItem = list[0];
    const withImageItem = list[1];

    // 1. 本地补查队列只返回未审核、非剪枝、无报价的条目
    const queueRes = await app.inject({ method: 'GET', url: `/api/source-candidates/batches/${batchId}/local-research-queue` });
    expect(queueRes.statusCode).toBe(200);
    expect(queueRes.json().data.items.map((x: any) => x.id).sort()).toEqual([noImageItem.id, withImageItem.id].sort());
    expect(queueRes.json().data.items.find((x: any) => x.id === noImageItem.id).ozonImage).toBe('');

    // 2. 按 SKU 取到主图后回填；已存在的图片不被覆盖
    const imgRes = await app.inject({
      method: 'PATCH',
      url: `/api/source-candidates/batches/${batchId}/items/${noImageItem.id}/image`,
      payload: { ozonImage: 'https://ir-20.ozonstatic.cn/s3/one.jpg' },
    });
    expect(imgRes.statusCode).toBe(200);
    expect(imgRes.json().data.item.ozonImage).toBe('https://ir-20.ozonstatic.cn/s3/one.jpg');
    const keepRes = await app.inject({
      method: 'PATCH',
      url: `/api/source-candidates/batches/${batchId}/items/${withImageItem.id}/image`,
      payload: { ozonImage: 'https://ir-20.ozonstatic.cn/s3/other.jpg' },
    });
    expect(keepRes.statusCode).toBe(200);
    expect(keepRes.json().data.item.ozonImage).toBe('https://ir-20.ozonstatic.cn/s3/two.jpg');
    const badImg = await app.inject({
      method: 'PATCH',
      url: `/api/source-candidates/batches/${batchId}/items/${noImageItem.id}/image`,
      payload: { ozonImage: 'javascript:alert(1)' },
    });
    expect(badImg.statusCode).toBe(400);

    // 3. 多平台候选写入：1688 批发价进入报价池，淘宝零售价只作为备选候选；各平台分别写入 L1
    const applyRes = await app.inject({
      method: 'POST',
      url: `/api/source-candidates/batches/${batchId}/items/${withImageItem.id}/apply-candidates`,
      payload: {
        quoteSource: 'l3_local',
        candidates: [
          { platform: 'taobao', offerId: '1004571665798', title: '淘宝零售同款', priceCny: 58, detailUrl: 'https://detail.tmall.com/item.htm?id=1004571665798' },
          { platform: '1688', offerId: '111', title: '1688 同款 A', priceCny: 18, detailUrl: 'https://detail.1688.com/offer/111.html' },
          { platform: '1688', offerId: '112', title: '1688 同款 B', priceCny: 20, detailUrl: 'https://detail.1688.com/offer/112.html' },
          { platform: 'pdd', offerId: '5566778899', title: '拼多多批发', priceCny: 15, detailUrl: 'https://pifa.pinduoduo.com/goods/detail/?gid=5566778899' },
        ],
      },
    });
    expect(applyRes.statusCode).toBe(200);
    const applied = applyRes.json().data.item;
    expect(applied.candidates).toHaveLength(4);
    expect(applied.quoteSource).toBe('l3_local');
    expect(applied.selectedSourcePlatform).toBe('1688');
    // 只按 1688 两个批发价做去极值均值：(18+20)/2 = 19；淘宝 58 和拼多多批发 15 只作为备选候选，不混进 1688 报价池
    expect(applied.selectedPurchaseCostCny).toBe(19);
    const writePlatforms = state.cachedWrites.map((w) => w.platform).sort();
    expect(writePlatforms).toEqual(['1688', 'pdd', 'taobao']);

    // 4. 已有报价的条目不再出现在补查队列；租户隔离
    const queueAfter = await app.inject({ method: 'GET', url: `/api/source-candidates/batches/${batchId}/local-research-queue` });
    expect(queueAfter.json().data.items.map((x: any) => x.id)).toEqual([noImageItem.id]);
    state.currentUser.userId = 'user-b';
    expect((await app.inject({ method: 'GET', url: `/api/source-candidates/batches/${batchId}/local-research-queue` })).statusCode).toBe(404);
    expect((await app.inject({
      method: 'PATCH',
      url: `/api/source-candidates/batches/${batchId}/items/${noImageItem.id}/image`,
      payload: { ozonImage: 'https://ir-20.ozonstatic.cn/s3/x.jpg' },
    })).statusCode).toBe(404);
  });
});
