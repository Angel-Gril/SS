import Fastify from 'fastify';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { businessInsightsRoutes, type DiagnosisItem } from '../routes/business-insights.js';
import { chatRoutes } from '../routes/chat.js';
import { yandexMarketRoutes } from '../routes/yandex-market.js';

const { db, tx } = vi.hoisted(() => {
  const tx = { $queryRaw: vi.fn(), shop: { findFirst: vi.fn(), update: vi.fn() } };
  const db = {
    $transaction: vi.fn(async (work) => work(tx)),
    shop: { findFirst: vi.fn(), findMany: vi.fn(), update: vi.fn() },
    product: { findMany: vi.fn(), findFirst: vi.fn(), update: vi.fn() },
    order: { findMany: vi.fn() },
    return: { findMany: vi.fn() },
    supplyGoods: { findMany: vi.fn(), create: vi.fn() },
    exchangeRate: { findFirst: vi.fn() },
    shopAnalyticsSnapshot: { findFirst: vi.fn() },
  };
  return { db, tx };
});
vi.mock('../lib/prisma.js', () => ({ prisma: db }));
vi.mock('../lib/auth.js', () => ({
  authenticate: async (request: any) => { request.user = { userId: 'u1', tokenUse: 'account_session' }; },
}));
vi.mock('../lib/entitlement.js', () => ({ requireFeatureEntitlement: () => async () => {} }));
vi.mock('../lib/crypto.js', () => ({ decrypt: () => 'fixture' }));
vi.mock('../services/yandex-market-client.js', () => ({
  YandexMarketClient: class { async test() { return { id: '123', business: { id: '77' } }; } },
}));

const app = Fastify();
const shop = { id: 's1', name: 'Shop', userId: 'u1', clientId: '123', apiKeyEncrypted: 'fixture' };
beforeAll(async () => {
  await app.register(businessInsightsRoutes);
  await app.register(chatRoutes, { prefix: '/chat' });
  await app.register(yandexMarketRoutes, { prefix: '/yandex' });
});
beforeEach(() => {
  vi.clearAllMocks();
  db.shop.findFirst.mockResolvedValue({ ...shop, config: { stale: true } });
  tx.shop.findFirst.mockResolvedValue({ ...shop, config: { concurrent: true, promotionAutoGuard: { lastRunAt: 'recent' } } });
});
afterEach(() => { vi.unstubAllGlobals(); });
afterAll(async () => { await app.close(); });

function product(id: string) {
  return {
    id, shopId: shop.id, sku: 'sku-' + id, offerId: 'offer-' + id, platformProductId: 'pid-' + id,
    title: id, stock: 10, createdAt: new Date(0),
  };
}

describe('M57 /diagnoses', () => {
  beforeEach(() => {
    db.shop.findMany.mockResolvedValue([shop]);
    db.product.findMany.mockResolvedValue([product('a')]);
    db.return.findMany.mockResolvedValue([]);
    db.supplyGoods.findMany.mockResolvedValue([]);
    db.exchangeRate.findFirst.mockResolvedValue({ rate: 0.078 });
    db.shopAnalyticsSnapshot.findFirst.mockResolvedValue(null);
  });

  async function diagnoses() {
    const response = await app.inject({ url: '/diagnoses' });
    expect(response.statusCode).toBe(200);
    return response.json().data.diagnoses as DiagnosisItem[];
  }

  it('converts KZT at 0.015 independently of the RUB rate', async () => {
    db.order.findMany.mockResolvedValue([{
      shopId: 's1', currency: 'KZT', totalAmount: 1000, purchaseAmount: 100,
      items: [{ sku: 'sku-a', quantity: 2, price: '500' }],
    }]);
    expect(await diagnoses()).toMatchObject([{ metrics: { revenueCny: 15, costCny: 100 } }]);
  });

  it('allocates only the remainder to unpriced units, keeping cost proportional to all units', async () => {
    db.product.findMany.mockResolvedValue(['a', 'b', 'c'].map(product));
    db.order.findMany.mockResolvedValue([{
      shopId: 's1', currency: 'CNY', totalAmount: 150, purchaseAmount: 500,
      items: [{ sku: 'sku-b', quantity: 1 }, { sku: 'sku-a', quantity: 2, price: 60 }, { sku: 'sku-c', quantity: 2, price: '0' }],
    }]);
    const metrics = Object.fromEntries((await diagnoses()).map(d => [d.productId, d.metrics]));
    expect(metrics).toMatchObject({
      a: { revenueCny: 120, costCny: 200 },
      b: { revenueCny: 10, costCny: 100 },
      c: { revenueCny: 20, costCny: 200 },
    });
  });

  it('combines offer, SKU and platform ID only within the matching shop', async () => {
    db.shop.findMany.mockResolvedValue([shop, { id: 's2', name: 'Other' }]);
    db.product.findMany.mockResolvedValue([product('a'), { ...product('a'), id: 'other', shopId: 's2' }]);
    db.order.findMany.mockResolvedValue([{
      shopId: 's1', currency: 'CNY', totalAmount: 30, purchaseAmount: 60,
      items: [{ offer_id: 'offer-a' }, { sku: 'sku-a' }, { product_id: 'pid-a' }],
    }]);
    db.return.findMany.mockResolvedValue([{ shopId: 's1', product: { offer_id: 'offer-a' }, quantity: 2 }]);
    const rows = await diagnoses();
    expect(db.product.findMany.mock.calls[0]![0].select.offerId).toBe(true);
    expect(rows.filter(d => d.anomalyType === 'ZERO_SALES_30D').map(d => d.productId)).toEqual(['other']);
    expect(rows.find(d => d.productId === 'a')?.metrics).toMatchObject({ units30d: 3, returns30d: 2, revenueCny: 30 });
  });

  it('counts returned units and applies a minimum of one per return', async () => {
    db.order.findMany.mockResolvedValue([{
      shopId: 's1', currency: 'CNY', totalAmount: 100, items: [{ sku: 'sku-a', quantity: 10 }],
    }]);
    db.return.findMany.mockResolvedValue([3, 0].map(quantity => ({ shopId: 's1', product: { sku: 'sku-a' }, quantity })));
    expect(await diagnoses()).toMatchObject([{ metrics: { returns30d: 4, returnRatePct: 40 } }]);
    expect(db.return.findMany.mock.calls[0]![0].select.quantity).toBe(true);
  });

  it('matches a legacy offer containing the platform ID even if the reported SKU is unknown', async () => {
    db.supplyGoods.findMany.mockResolvedValue([{ sku: 'sku-a', purchasePrice: 12 }]);
    db.order.findMany.mockResolvedValue([{
      shopId: 's1', currency: 'CNY', totalAmount: 10, items: [{ offer_id: 'pid-a', sku: 'unmapped' }],
    }]);
    expect(await diagnoses()).toMatchObject([{ metrics: { units30d: 1, revenueCny: 10, costCny: 12 } }]);
  });
});

it('M57 /relist reuses only matching owner SKU costs and keeps retail prices in metadata', async () => {
  db.product.findMany.mockResolvedValue([{ ...product('a'), price: '950.50' }, { ...product('b'), price: 800 }]);
  db.supplyGoods.findMany.mockResolvedValue([{ sku: 'sku-a', purchasePrice: 18.5 }]);
  db.supplyGoods.create.mockResolvedValue({ id: 'new' });
  const response = await app.inject({ method: 'POST', url: '/relist', payload: { productIds: ['a', 'b'] } });
  expect(response.json()).toMatchObject({ code: 1 });
  const drafts = db.supplyGoods.create.mock.calls.map(([args]) => args.data);
  expect(drafts).toMatchObject([
    { sku: 'sku-a', purchasePrice: 18.5, currency: 'CNY', metadata: { lastSellingPrice: 950.5 } },
    { sku: 'sku-b', metadata: { lastSellingPrice: 800 } },
  ]);
  expect(drafts[1]).not.toHaveProperty('purchasePrice');
  expect(db.supplyGoods.findMany.mock.calls[0]![0].where).toMatchObject({
    userId: 'u1', sku: { in: ['sku-a', 'sku-b'] }, purchasePrice: { not: null },
  });
});

describe('M57 /seo-optimize/apply', () => {
  async function apply(info: object, price: number | null, attributes: object) {
    db.product.findFirst.mockResolvedValue({ ...product('a'), shop, price, attributes, currency: 'RUB' });
    const ozon = vi.fn()
      .mockResolvedValueOnce(Response.json({ result: [{ offer_id: 'offer-a' }] }))
      .mockResolvedValueOnce(Response.json({ items: [info] }))
      .mockResolvedValueOnce(Response.json({ result: { task_id: 1 } }));
    vi.stubGlobal('fetch', ozon);
    const response = await app.inject({
      method: 'POST', url: '/seo-optimize/apply', payload: { productId: 'a', title: 'New title', hashtags: '' },
    });
    return { response, ozon };
  }

  it.each([
    { info: { price: '291.50', vat: '0.22' }, attributes: { vat: '0.2' }, expected: { price: '291.50', vat: '0.22' } },
    { info: {}, attributes: { ozonSync: { vat: '0.1' } }, expected: { price: '250', vat: '0.1' } },
    { info: {}, attributes: { vat: 0 }, expected: { price: '250', vat: '0' } },
  ])('preserves price and VAT $expected', async ({ info, attributes, expected }) => {
    const { response, ozon } = await apply(info, 250, attributes);
    expect(response.json()).toMatchObject({ code: 1 });
    const [url, init] = ozon.mock.calls[2]!;
    expect(url).toContain('/v3/product/import');
    expect(JSON.parse(init.body).items[0]).toMatchObject(expected);
  });

  it.each([
    { info: {}, price: null, attributes: { vat: '0.1' }, reason: '价格' },
    { info: { price: 'Infinity' }, price: -1, attributes: { vat: '0' }, reason: '价格' },
    { info: { price: '0' }, price: 0, attributes: { vat: '0' }, reason: '价格' },
    { info: { currency_code: 'KZT' }, price: 250, attributes: { vat: '0' }, reason: '价格' },
    { info: {}, price: 250, attributes: {}, reason: '税率' },
  ])('skips import and local mutation for invalid $reason ($price)', async ({ info, price, attributes, reason }) => {
    const { response, ozon } = await apply(info, price, attributes);
    expect(response.json()).toMatchObject({ code: 0, msg: expect.stringContaining(reason) });
    expect(ozon.mock.calls.some(([url]) => url.endsWith('/import'))).toBe(false);
    expect(db.product.update).not.toHaveBeenCalled();
  });
});

describe('M57 shop.config', () => {
  it.each([
    { url: '/promotions/auto-guard/settings', payload: { shopId: 's1', enabled: true }, patch: { promotionAutoGuard: { enabled: true, lastRunAt: 'recent' } } },
    { url: '/shop-groups', payload: { assignments: [{ shopId: 's1', groupName: 'B' }] }, patch: { groupName: 'B' } },
    { url: '/chat/auto-followups', payload: { shopId: 's1', enabled: true }, patch: { chatAutoFollowups: { enabled: true } } },
    { url: '/yandex/s1/test', payload: {}, patch: { yandexMarket: { campaignId: '123', businessId: '77' } } },
  ])('locks before reading and merging $url', async ({ url, payload, patch }) => {
    const response = await app.inject({ url, method: url.startsWith('/yandex') ? 'POST' : 'PUT', payload });
    expect(response.json()).toMatchObject({ code: 1 });
    expect(db.$transaction).toHaveBeenCalledOnce();
    expect(tx.$queryRaw).toHaveBeenCalledWith(['SELECT id FROM "shops" WHERE id = ', ' FOR UPDATE'], 's1');
    expect(tx.$queryRaw).toHaveBeenCalledBefore(tx.shop.findFirst);
    expect(tx.shop.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ id: 's1', userId: 'u1', status: { not: 'DISABLED' } }),
    }));
    expect(tx.shop.findFirst).toHaveBeenCalledBefore(tx.shop.update);
    expect(tx.shop.update.mock.calls[0]![0]).toMatchObject({ where: { id: 's1' }, data: { config: { concurrent: true, ...patch } } });
    expect(db.shop.update).not.toHaveBeenCalled();
  });

  it('does not reactivate a shop lost while checking Yandex', async () => {
    tx.shop.findFirst.mockResolvedValueOnce(null);
    const response = await app.inject({ method: 'POST', url: '/yandex/s1/test' });
    expect(response.statusCode).toBe(404);
    expect(tx.shop.update).not.toHaveBeenCalled();
    expect(db.shop.update).not.toHaveBeenCalled();
  });
});
