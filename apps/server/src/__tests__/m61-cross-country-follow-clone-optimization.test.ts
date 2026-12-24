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
  syncJob: null as any,
  supplyGoodsRows: [] as any[],
  updatedSupplyGoods: [] as any[],
}));

vi.mock('../lib/auth.js', () => ({
  authenticate: async (req: any) => {
    req.user = { ...mocks.currentUser };
  },
}));

vi.mock('../lib/prisma.js', () => ({
  prisma: {
    syncJob: {
      findFirst: vi.fn(async () => mocks.syncJob),
    },
    supplyGoods: {
      findMany: vi.fn(async () => mocks.supplyGoodsRows),
      update: vi.fn(async (args: any) => {
        mocks.updatedSupplyGoods.push(args);
        return { id: args.where.id, ...args.data };
      }),
    },
  },
}));

import {
  explainOzonError,
  isCrossCountrySellerCopyError,
} from 'shared/ozon-error-hints';
import {
  inferOzonSourceSellerOrigin,
  summarizeFollowSellerOriginRisk,
} from 'shared/ozon-seller-origin';
import { buildCollectedGoodsMetadata } from '../routes/collect/metadata-and-draft-helpers.js';
import { listingRoutes } from '../routes/listing.js';

describe('M61: cross-country follow vs clone seller origin detection, hints & convert-to-clone', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.currentUser = {
      userId: 'user-1',
      actorUserId: 'user-1',
      role: 'USER',
      isSuperAdmin: false,
      isSubAccount: false,
    };
    mocks.syncJob = null;
    mocks.supplyGoodsRows = [];
    mocks.updatedSupplyGoods = [];
  });

  it('Step 2: classifies Chinese, Russian, English and error-code cross-country seller copy rejections', () => {
    const samples = [
      { message: '无法复制商品 —— 该商品卡属于来自其他国家的卖家。请确保您复制的是您所在国家卖家的商品卡。' },
      { description: 'Невозможно скопировать товар — карточка принадлежит продавцу из другой страны' },
      { message: 'Cannot copy product: card belongs to a seller from another country (forbidden)' },
      { code: 'seller_from_another_country', message: 'copy forbidden' },
    ];
    for (const err of samples) {
      const hint = explainOzonError(err);
      expect(hint?.code).toBe('OZON_CROSS_COUNTRY_SELLER_COPY_FORBIDDEN');
      expect(hint?.label).toContain('跨国');
      expect(hint?.message).toContain('/v3/product/import');
      expect(isCrossCountrySellerCopyError(err)).toBe(true);
    }
    expect(isCrossCountrySellerCopyError({ code: 'price_too_low', message: 'invalid price' })).toBe(false);
  });

  it('Step 1: infers Ozon source seller origin (crossborder vs russia_local vs unknown) accurately', () => {
    expect(inferOzonSourceSellerOrigin({
      sourcePlatform: 'ozon',
      metadata: { ozonInsights: { salesSchema: 'FBO' } },
    })).toBe('russia_local');

    expect(inferOzonSourceSellerOrigin({
      sourcePlatform: 'ozon',
      metadata: { deliveryText: 'Доставка из-за рубежа' },
    })).toBe('crossborder');

    expect(inferOzonSourceSellerOrigin({
      sourcePlatform: 'ozon',
      metadata: { ozonInsights: { salesSchema: 'CROSSBORDER' } },
    })).toBe('crossborder');

    // Origin country = China in product attributes does NOT prove the seller is crossborder (RU local sellers sell China-made goods!)
    expect(inferOzonSourceSellerOrigin({
      sourcePlatform: 'ozon',
      metadata: { ozonAttributes: [{ id: 4389, values: [{ value: 'Китай' }] }] },
    })).toBe('unknown');

    const summary = summarizeFollowSellerOriginRisk([
      { id: 'sg-ru', title: 'RU Card', sourcePlatform: 'ozon', metadata: { sourceSellerOrigin: 'russia_local' } },
      { id: 'sg-cn', title: 'CN Card', sourcePlatform: 'ozon', metadata: { sourceSellerOrigin: 'crossborder' } },
      { id: 'sg-unk', title: 'Unknown Card', sourcePlatform: 'ozon', metadata: {} },
    ]);
    expect(summary.russiaLocalCount).toBe(1);
    expect(summary.crossborderCount).toBe(1);
    expect(summary.unknownCount).toBe(1);
    expect(summary.russiaLocalIds).toEqual(['sg-ru']);
    expect(summary.shouldRecommendClone).toBe(true);
  });

  it('Step 1: buildCollectedGoodsMetadata persists inferred sourceSellerOrigin automatically', () => {
    const metaRu = buildCollectedGoodsMetadata({
      sourcePlatform: 'ozon',
      ozonInsights: { salesSchema: 'FBO' },
    });
    expect(metaRu.sourceSellerOrigin).toBe('russia_local');

    const metaCb = buildCollectedGoodsMetadata({
      sourcePlatform: 'ozon',
      deliveryText: 'Доставка из-за рубежа, Китай',
    });
    expect(metaCb.sourceSellerOrigin).toBe('crossborder');
  });

  it('Step 3: POST /api/listing/tasks/:id/convert-to-clone finds cross-country failed items, marks russia_local, and returns /collect handoff URL', async () => {
    const app = Fastify();
    await app.register(listingRoutes, { prefix: '/api/listing' });

    mocks.syncJob = {
      id: 'job-1',
      type: 'PRODUCT_PUSH',
      shopId: 'shop-1',
      shop: { userId: 'user-1', name: 'BINI', platform: 'OZON' },
      payload: {
        mode: 'follow-by-sku',
        sourceItemIds: ['sg-ru-1', 'sg-ok-2'],
        sourceSkus: ['3889932247', '2912066495'],
        items: [
          {
            offer_id: '3889932247-L559',
            status: 'failed',
            errors: [{ message: '无法复制商品 —— 该商品卡属于来自其他国家的卖家。' }],
          },
          {
            offer_id: '2912066495-L559',
            status: 'imported',
            errors: [],
          },
        ],
      },
    };
    mocks.supplyGoodsRows = [
      {
        id: 'sg-ru-1',
        userId: 'user-1',
        sku: '3889932247',
        sourceProductId: '3889932247',
        metadata: { typeId: 92670 },
      },
      {
        id: 'sg-ok-2',
        userId: 'user-1',
        sku: '2912066495',
        sourceProductId: '2912066495',
        metadata: { typeId: 92670 },
      },
    ];

    const res = await app.inject({
      method: 'POST',
      url: '/api/listing/tasks/job-1/convert-to-clone',
      payload: {},
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.code).toBe(1);
    expect(body.data.supplyGoodsIds).toEqual(['sg-ru-1']);
    expect(body.data.redirectUrl).toBe('/collect?convertCloneIds=sg-ru-1');
    expect(mocks.updatedSupplyGoods).toHaveLength(1);
    expect(mocks.updatedSupplyGoods[0].data.metadata).toMatchObject({
      typeId: 92670,
      sourceSellerOrigin: 'russia_local',
    });
  });
});
