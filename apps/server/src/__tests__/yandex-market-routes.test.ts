import Fastify from 'fastify';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { yandexMarketRoutes } from '../routes/yandex-market.js';
import { YandexMarketApiError } from '../services/yandex-market-client.js';
import { createHash } from 'node:crypto';
import { prepareYandexDrafts } from '../services/yandex-market-catalog.js';

const mocks = vi.hoisted(() => ({
  user: { userId: 'owner-a', tokenUse: 'account_session' } as Record<string, unknown> | null,
  shop: { id: 'shop-a', userId: 'owner-a', platform: 'YANDEX', status: 'ACTIVE', clientId: '123', apiKeyEncrypted: 'encrypted-key', config: null } as Record<string, unknown>,
  findFirst: vi.fn(), update: vi.fn(), decrypt: vi.fn(() => 'synthetic-key'),
  products: vi.fn(), publishFind: vi.fn(), publishCreate: vi.fn(), publishUpdate: vi.fn(), publishMany: vi.fn(),
  campaigns: vi.fn(), campaign: vi.fn(), tokenInfo: vi.fn(), test: vi.fn(), updateOffers: vi.fn(), settings: vi.fn(), mappings: vi.fn(), cards: vi.fn(), tree: vi.fn(), parameters: vi.fn(),
  addSync: vi.fn(), addOrder: vi.fn(), pendingProduct: vi.fn(), reconcileProduct: vi.fn(), syncJob: vi.fn(), businessSettings: vi.fn(), warehouses: vi.fn(), manage: vi.fn(), pricePreview: vi.fn(), orderContext: vi.fn(), orderPending: vi.fn(), orderCommand: vi.fn(), label: vi.fn(), services: vi.fn(), shipments: vi.fn(), shipment: vi.fn(), shipmentPending: vi.fn(), shipmentConfirm: vi.fn(), shipmentDocument: vi.fn(),
}));

vi.mock('../lib/auth.js', () => ({ authenticate: vi.fn(async (request: any, reply: any) => {
  if (!mocks.user) return reply.status(401).send({ code: 0, msg: '未登录' }); request.user = mocks.user;
}) }));
vi.mock('../lib/prisma.js', () => ({ prisma: { shop: { findFirst: mocks.findFirst, update: mocks.update }, syncJob: { findFirst: mocks.syncJob }, product: { findMany: mocks.products }, yandexOfferPublishOperation: { findUnique: mocks.publishFind, create: mocks.publishCreate, update: mocks.publishUpdate, findMany: mocks.publishMany } } }));
vi.mock('../workers/product-sync.js', () => ({ addProductSyncJob: mocks.addSync }));
vi.mock('../workers/order-sync.js', () => ({ addOrderSyncJob: mocks.addOrder }));
vi.mock('../services/yandex-product-operations.js', () => ({ executeYandexProductOperation: mocks.manage, prepareYandexProductPricePreview: mocks.pricePreview, listPendingYandexProductOperations: mocks.pendingProduct, readPendingYandexProductPage: mocks.pendingProduct, reconcileSavedYandexProductOperation: mocks.reconcileProduct }));
vi.mock('../services/yandex-shipment-operations.js', () => ({ readYandexShipments: mocks.shipments, readYandexShipmentContext: mocks.shipment, readYandexPendingShipmentCommand: mocks.shipmentPending, executeYandexShipmentConfirmation: mocks.shipmentConfirm, readYandexShipmentDocument: mocks.shipmentDocument }));
vi.mock('../services/yandex-order-operations.js', () => ({ readYandexOrderContext: mocks.orderContext, readYandexPendingOrderCommand: mocks.orderPending, executeYandexOrderOperation: mocks.orderCommand }));
vi.mock('../lib/crypto.js', () => ({ decrypt: mocks.decrypt }));
vi.mock('../services/yandex-market-client.js', async (original) => ({
  ...await original<typeof import('../services/yandex-market-client.js')>(),
  YandexMarketClient: class { getCampaigns = mocks.campaigns; getCampaign = mocks.campaign; getTokenInfo = mocks.tokenInfo; test = mocks.test; updateOfferMappings = mocks.updateOffers; getCampaignSettings = mocks.settings; getOfferMappings = mocks.mappings; getOfferCards = mocks.cards; getCategoryTree = mocks.tree; getCategoryParameters = mocks.parameters; getBusinessSettings = mocks.businessSettings; getShopWarehouses = mocks.warehouses; getOrderLabel = mocks.label; getDeliveryServices = mocks.services; },
}));

describe('Yandex Market route ownership and read-only connection boundary', () => {
  const apps: ReturnType<typeof Fastify>[] = [];
  beforeEach(() => {
    vi.clearAllMocks();
    for (const mock of [mocks.campaign, mocks.findFirst, mocks.tokenInfo, mocks.decrypt]) mock.mockReset();
    mocks.user = { userId: 'owner-a', role: 'USER', tokenUse: 'account_session' };
    mocks.shop = { id: 'shop-a', userId: 'owner-a', platform: 'YANDEX', status: 'ACTIVE', clientId: '123', apiKeyEncrypted: 'encrypted-key', config: null };
    mocks.findFirst.mockResolvedValue(mocks.shop); mocks.update.mockResolvedValue(mocks.shop);
    mocks.products.mockResolvedValue([]); mocks.publishFind.mockResolvedValue(null); mocks.publishCreate.mockImplementation(async ({ data }: any) => ({ ...data, id: 'publish-operation' }));
    mocks.publishUpdate.mockImplementation(async ({ data }: any) => ({ id: 'publish-operation', state: data.state, response: data.response || null }));
    mocks.publishMany.mockResolvedValue([]);
    mocks.campaigns.mockResolvedValue({ campaigns: [{ id: '123', placementType: 'FBS', apiAvailability: 'AVAILABLE' }], nextPageToken: null });
    mocks.campaign.mockResolvedValue({ id: '123', business: { id: '77' }, placementType: 'FBS', apiAvailability: 'AVAILABLE' });
    mocks.tokenInfo.mockResolvedValue({ authScopes: ['OFFERS_AND_CARDS_MANAGEMENT_READ_ONLY', 'PRICING_READ_ONLY', 'INVENTORY_AND_ORDER_PROCESSING_READ_ONLY'], unknownScopeCount: 0 });
    mocks.settings.mockResolvedValue({}); mocks.mappings.mockResolvedValue({ offerMappings: [], nextPageToken: null }); mocks.cards.mockResolvedValue({ offerCards: [], nextPageToken: null });
    mocks.tree.mockResolvedValue({ id: 0, name: 'root', children: [{ id: 10, name: 'Товары' }] });
    mocks.parameters.mockResolvedValue({ categoryId: 10, parameters: [] });
    mocks.test.mockResolvedValue({ id: '123', placementType: 'FBS', apiAvailability: 'AVAILABLE' });
    mocks.addSync.mockResolvedValue({ id: 'queue-job', syncJobId: 'sync-1' });
    mocks.addOrder.mockResolvedValue({ id: 'order-queue-job', syncJobId: 'order-sync-1' });
    mocks.businessSettings.mockResolvedValue({ warehouseModel: 'WAREHOUSE', onlyDefaultPrice: true, currency: 'RUR' });
    mocks.warehouses.mockResolvedValue([{ id: 9, campaignId: 123, name: 'warehouse' }]);
    mocks.orderPending.mockResolvedValue(null); mocks.shipmentPending.mockResolvedValue(null); mocks.services.mockResolvedValue([]);
  });
  afterEach(async () => { vi.unstubAllEnvs(); await Promise.all(apps.splice(0).map(app => app.close())); });
  async function call(url: string, method: 'GET' | 'POST' = 'GET', payload?: Record<string, unknown>, headers?: Record<string, string>): Promise<any> {
    const app = Fastify(); apps.push(app); await app.register(yandexMarketRoutes, { prefix: '/api/yandex-market' });
    return app.inject({ method, url, headers, ...(method === 'POST' && payload !== undefined ? { payload } : {}) } as any);
  }
  it('exposes native first-mile read, confirmation and PDF through the authenticated shop owner', async () => {
    mocks.shipments.mockResolvedValue({ shipments: [{ id: '88', availableActions: [] }] });
    expect((await call('/api/yandex-market/shop-a/shipments?dateFrom=2026-10-01&dateTo=2026-10-20')).json()).toMatchObject({ code: 1, data: { shipments: [{ id: '88' }] } });
    mocks.shipmentConfirm.mockResolvedValue({ id: 'op', state: 'SUBMITTING', replayed: false });
    const r = await call('/api/yandex-market/shop-a/shipments/88/confirm', 'POST', { confirm: true, idempotencyKey: 'synthetic-confirm-key' });
    expect(r.json()).toMatchObject({ code: 1, data: { state: 'SUBMITTING' } });
    expect(mocks.shipmentConfirm).toHaveBeenCalledWith(expect.objectContaining({ ownerUserId: 'owner-a', actorUserId: 'owner-a', shipmentId: '88' }));
    mocks.shipmentDocument.mockResolvedValue(Buffer.from('%PDF-1.4\nfixture'));
    expect((await call('/api/yandex-market/shop-a/shipments/88/document?type=ACT&encoding=base64')).json()).toMatchObject({ code: 1, data: { contentType: 'application/pdf' } });
    mocks.findFirst.mockResolvedValue(null);
    expect((await call('/api/yandex-market/shop-a/shipments/88')).statusCode).toBe(404);
  });
  it.each([401, 403])('keeps the ERP session active when Yandex rejects shop context or price preview with %s', async upstream => {
    const api = '/api/yandex-market/shop-a';
    mocks.campaign.mockRejectedValueOnce(new YandexMarketApiError(upstream, 'sensitive upstream data'));
    mocks.pricePreview.mockRejectedValueOnce(new YandexMarketApiError(upstream, 'sensitive upstream data'));
    for (const query of [await call(api + '/product-context'), await call(api + '/product-price-preview', 'POST', {})]) {
      expect(query.statusCode).toBe(409);
      expect(query.json()).toMatchObject({ code: 0, meta: { notDispatched: true }, msg: expect.stringContaining('授权') });
      expect(query.body).not.toContain('sensitive');
    }
  });

  it('previews product price changes without issuing a product write', async () => {
    mocks.pricePreview.mockResolvedValue({ previewHash: 'a'.repeat(64), targets: [] });
    const r = await call('/api/yandex-market/shop-a/product-price-preview', 'POST', { productIds: ['p'], priceChange: { mode: 'multiply', value: '1.1' } });
    expect(r.json()).toMatchObject({ code: 1, data: { targets: [] } }); expect(mocks.manage).not.toHaveBeenCalled();
  });

  it('restores and reconciles product journal records through the bound shop without dispatching a write', async () => {
    const id = 'e29f97f3-ab48-493f-8127-94384603420c';
    const base = '/api/yandex-market/shop-a/product-operations';
    mocks.pendingProduct.mockResolvedValue({ rows: [{ id, action: 'STOCK', state: 'SUBMITTING', productCount: 1 }], nextCursor: id });
    const pending = await call(base + '/pending');
    expect(pending.headers['cache-control']).toBe('no-store');
    expect(pending.json()).toMatchObject({ code: 1, data: [{ id, action: 'STOCK' }], meta: { nextCursor: id } });
    expect(mocks.pendingProduct).toHaveBeenCalledWith(expect.objectContaining({ ownerUserId: 'owner-a', shop: expect.objectContaining({ id: 'shop-a' }) }));
    expect((await call(base + '/' + id + '/reconcile', 'POST', { stock: 23 })).statusCode).toBe(400);
    expect((await call(base + '/foreign-uuid/reconcile', 'POST', {})).statusCode).toBe(400);
    expect(mocks.reconcileProduct).not.toHaveBeenCalled();
    mocks.reconcileProduct.mockResolvedValueOnce(null).mockResolvedValueOnce({ id, state: 'SUCCEEDED', reconciled: true });
    expect((await call(base + '/' + id + '/reconcile', 'POST', {})).statusCode).toBe(404);
    expect((await call(base + '/' + id + '/reconcile', 'POST', {})).json()).toMatchObject({ code: 1, data: { state: 'SUCCEEDED', reconciled: true } });
    expect(mocks.reconcileProduct).toHaveBeenCalledWith(expect.objectContaining({ ownerUserId: 'owner-a' }), id);
    expect(mocks.manage).not.toHaveBeenCalled();
  });

  it('keeps the pending array contract, rejects extraneous paging fields, and never requires a decrypted key to list local records', async () => {
    const base = '/api/yandex-market/shop-a/product-operations';
    const cursor = 'e29f97f3-ab48-493f-8127-94384603420c';
    mocks.pendingProduct.mockResolvedValue({ rows: [], nextCursor: null });
    for (const query of ['?limit=200', '?owner=other', '?after=x', '?after=', '?after=' + cursor + '&after=' + cursor]) {
      expect((await call(base + '/pending' + query)).statusCode).toBe(400);
    }
    expect(mocks.pendingProduct).not.toHaveBeenCalled();
    const paged = await call(base + '/pending?after=' + cursor);
    expect(paged.json()).toMatchObject({ code: 1, data: [], meta: { nextCursor: null } });
    expect(mocks.pendingProduct).toHaveBeenCalledWith(expect.objectContaining({
      ownerUserId: 'owner-a', shop: expect.objectContaining({ id: 'shop-a' }), after: cursor,
    }));
    expect(mocks.decrypt).not.toHaveBeenCalled();
    mocks.pendingProduct.mockResolvedValueOnce(null);
    expect((await call(base + '/pending?after=' + cursor)).statusCode).toBe(400);
    expect((await call(base + '/' + cursor + '/reconcile?stock=1', 'POST', {})).statusCode).toBe(400);
    expect(mocks.manage).not.toHaveBeenCalled();
    expect(mocks.reconcileProduct).not.toHaveBeenCalled();
  });

  it('keeps product changes and journal recovery outside the warehouse staff role', async () => {
    mocks.user = { userId: 'owner-a', actorUserId: 'worker', role: 'STAFF', tokenUse: 'account_session' };
    const base = '/api/yandex-market/shop-a/product-operations';
    expect((await call(base, 'POST', {})).statusCode).toBe(403);
    expect((await call(base + '/pending')).statusCode).toBe(403);
    expect((await call(base + '/e29f97f3-ab48-493f-8127-94384603420c/reconcile', 'POST', {})).statusCode).toBe(403);
    expect((await call('/api/yandex-market/shop-a/product-price-preview', 'POST', {})).statusCode).toBe(403);
    expect(mocks.findFirst).not.toHaveBeenCalled();
    expect(mocks.manage).not.toHaveBeenCalled();
  });

  it('uses only the effective owner and returns campaigns without credentials', async () => {
    const response = await call('/api/yandex-market/shop-a/campaigns');
    expect(response.statusCode).toBe(200); expect(response.json()).toMatchObject({ code: 1, data: { campaigns: [{ id: '123' }] } });
    expect(mocks.findFirst).toHaveBeenCalledWith({ where: { id: 'shop-a', userId: 'owner-a', platform: 'YANDEX', status: { not: 'DISABLED' } } });
    expect(response.body).not.toContain('synthetic-key'); expect(mocks.decrypt).toHaveBeenCalledWith('encrypted-key');
  });

  it.each(['logistics', 'product-context'])('reads %s warehouses with the live business model and the bound campaign', async endpoint => {
    for (const warehouseModel of ['WAREHOUSE', 'CAMPAIGN']) {
      mocks.businessSettings.mockResolvedValueOnce({ warehouseModel, currency: 'RUR', onlyDefaultPrice: true });
      const result = await call(`/api/yandex-market/shop-a/${endpoint}`);
      expect(result.statusCode).toBe(200);
      expect(result.json().data.warehouses).toEqual([{ id: 9, name: 'warehouse', campaignId: 123 }]);
      expect(mocks.warehouses).toHaveBeenLastCalledWith('77', '123', warehouseModel);
    }
    expect(mocks.campaign).toHaveBeenCalledTimes(2);
    expect(mocks.update).not.toHaveBeenCalled();
    expect(mocks.manage).not.toHaveBeenCalled();
  });

  it.each(['logistics', 'product-context'])('does not guess a warehouse version on %s settings failure', async endpoint => {
    mocks.businessSettings.mockRejectedValueOnce(new YandexMarketApiError(429, '请求过于频繁'));
    const result = await call(`/api/yandex-market/shop-a/${endpoint}`);
    expect(result.statusCode).toBe(429);
    expect(mocks.warehouses).not.toHaveBeenCalled();
    expect(mocks.services).not.toHaveBeenCalled();
  });

  it('prevents warehouse-only staff from querying the shop credential diagnostic', async () => {
    mocks.user = { userId: 'owner-a', role: 'STAFF', tokenUse: 'account_session' };
    expect((await call('/api/yandex-market/shop-a/diagnostics')).statusCode).toBe(403);
    expect(mocks.findFirst).not.toHaveBeenCalled();
    expect(mocks.decrypt).not.toHaveBeenCalled();
  });

  it('returns a read-only permission and business qualification diagnosis without credentials', async () => {
    mocks.shop.config = { yandexMarket: { campaignId: '123', businessId: '77' } };
    mocks.campaign.mockResolvedValueOnce({ id: '123', business: { id: '77', name: 'private label' }, placementType: 'FBS', apiAvailability: 'AVAILABLE', extra: 'private value' });
    const response = await call('/api/yandex-market/shop-a/diagnostics');
    expect(response.statusCode).toBe(200);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.json()).toMatchObject({
      code: 1,
      data: {
        token: { authScopes: expect.arrayContaining(['PRICING_READ_ONLY']) },
        campaign: { id: '123', businessId: '77', apiAvailability: 'AVAILABLE', placementType: 'FBS' },
        scopeChecks: { catalogRead: true, pricingRead: true, stockRead: true, warehouseRead: true, orderRead: true },
        qualification: { businessMapping: 'MATCHED', productSyncReadReady: true, orderSyncReadReady: true, shipmentReadReady: true },
      },
    });
    expect(response.body).not.toMatch(/synthetic-key|encrypted-key|private/);
    expect(mocks.findFirst).toHaveBeenCalledWith({ where: { id: 'shop-a', userId: 'owner-a', platform: 'YANDEX', status: { not: 'DISABLED' } } });
    expect(mocks.campaign).toHaveBeenCalledWith('123');
    expect(mocks.tokenInfo).toHaveBeenCalledOnce();
    for (const write of [mocks.update, mocks.updateOffers, mocks.addSync, mocks.addOrder, mocks.manage, mocks.orderCommand, mocks.shipmentConfirm]) expect(write).not.toHaveBeenCalled();
  });

  it('rejects diagnostic scope overrides, non-web sessions, another tenant and missing credentials before provider access', async () => {
    const path = '/api/yandex-market/shop-a/diagnostics';
    expect((await call(path + '?campaignId=789')).statusCode).toBe(400);
    mocks.user = { userId: 'owner-a', tokenUse: 'extension_device' };
    expect((await call(path)).statusCode).toBe(403);
    mocks.user = null;
    expect((await call(path)).statusCode).toBe(401);
    mocks.user = { userId: 'owner-b', role: 'USER', tokenUse: 'account_session' };
    mocks.findFirst.mockResolvedValueOnce(null);
    expect((await call(path)).statusCode).toBe(404);
    mocks.findFirst.mockResolvedValueOnce({ ...mocks.shop, apiKeyEncrypted: null });
    expect((await call(path)).statusCode).toBe(400);
    expect(mocks.decrypt).not.toHaveBeenCalled();
    expect(mocks.campaign).not.toHaveBeenCalled();
    expect(mocks.tokenInfo).not.toHaveBeenCalled();
  });

  it.each([
    ['ALL_METHODS', true, true, true, true],
    ['ALL_METHODS_READ_ONLY', true, true, true, true],
    ['INVENTORY_AND_ORDER_PROCESSING_READ_ONLY', false, true, true, false],
    ['INVENTORY_AND_ORDER_PROCESSING', false, true, true, false],
    ['OFFERS_AND_CARDS_MANAGEMENT_READ_ONLY', true, false, false, false],
    ['OFFERS_AND_CARDS_MANAGEMENT', true, false, false, false],
    ['FINANCE_AND_ACCOUNTING', false, false, true, false],
    ['PRICING', false, false, false, true],
    ['SETTINGS_MANAGEMENT', false, false, false, false],
  ] as const)('checks read requirements per method for %s', async (scope, products, warehouses, orders, prices) => {
    mocks.shop.config = { yandexMarket: { campaignId: '123', businessId: '77' } };
    mocks.tokenInfo.mockResolvedValueOnce({ authScopes: [scope], unknownScopeCount: 0 });
    const result = (await call('/api/yandex-market/shop-a/diagnostics')).json();
    expect(result).toMatchObject({ code: 1, data: {
      scopeChecks: { catalogRead: products, stockRead: products, pricingRead: prices, warehouseRead: warehouses, orderRead: orders,
        pricingWrite: scope === 'ALL_METHODS' || scope === 'PRICING',
        stockWrite: scope === 'ALL_METHODS' || scope === 'OFFERS_AND_CARDS_MANAGEMENT',
      },
      qualification: { productSyncReadReady: products && warehouses, orderSyncReadReady: orders, shipmentReadReady: warehouses },
    } });
  });

  it.each(['FBY', 'DBS', 'LAAS', null])('distinguishes %s warehouse and first-mile support from order access', async placementType => {
    mocks.shop.config = { yandexMarket: { campaignId: '123', businessId: '77' } };
    mocks.campaign.mockResolvedValueOnce({ id: '123', business: { id: '77' }, placementType, apiAvailability: 'AVAILABLE' });
    mocks.tokenInfo.mockResolvedValueOnce({ authScopes: ['OFFERS_AND_CARDS_MANAGEMENT', 'INVENTORY_AND_ORDER_PROCESSING_READ_ONLY'], unknownScopeCount: 0 });
    const result = (await call('/api/yandex-market/shop-a/diagnostics')).json();
    expect(result.data.qualification).toMatchObject({ productSyncReadReady: placementType === 'DBS', orderSyncReadReady: true, shipmentReadReady: false });
    expect(result.data.scopeChecks.pricingRead).toBe(false);
  });

  it('keeps missing bindings, untested shops and absent or disabled API status distinct from scope grants', async () => {
    const path = '/api/yandex-market/shop-a/diagnostics';
    const blocked = { productSyncReadReady: false, orderSyncReadReady: false, shipmentReadReady: false };
    expect((await call(path)).json().data.qualification).toMatchObject({ ...blocked, businessMapping: 'UNVERIFIED' });
    mocks.shop.config = { yandexMarket: { campaignId: '123', businessId: '77' } };
    mocks.shop.status = 'ERROR';
    expect((await call(path)).json().data.qualification).toMatchObject({ ...blocked, shopActive: false });
    mocks.shop.status = 'ACTIVE';
    for (const apiAvailability of [null, 'DISABLED_BY_NO_ACTIVE_CONTRACT', 'MANUALLY_DISABLED']) {
      mocks.campaign.mockResolvedValueOnce({ id: '123', business: { id: '77' }, placementType: 'FBS', apiAvailability });
      expect((await call(path)).json().data).toMatchObject({ campaign: { apiAvailability }, qualification: blocked });
    }
    expect(mocks.update).not.toHaveBeenCalled();
  });

  it('discards an in-flight result if the shop owner, credential, campaign or status changed', async () => {
    mocks.findFirst.mockResolvedValueOnce(mocks.shop).mockResolvedValueOnce(null);
    const result = await call('/api/yandex-market/shop-a/diagnostics');
    expect(result.statusCode).toBe(409);
    expect(mocks.findFirst).toHaveBeenLastCalledWith(expect.objectContaining({
      where: expect.objectContaining({ id: 'shop-a', userId: 'owner-a', platform: 'YANDEX', clientId: '123', status: 'ACTIVE', apiKeyEncrypted: 'encrypted-key' }),
    }));
    expect(result.body).not.toContain('PRICING');
  });

  it('does not disclose token information before validating the saved and returned IDs', async () => {
    const path = '/api/yandex-market/shop-a/diagnostics';
    mocks.shop.clientId = '123/other';
    expect((await call(path)).statusCode).toBe(400);
    expect(mocks.campaign).not.toHaveBeenCalled();
    mocks.shop.clientId = '123';
    mocks.campaign.mockResolvedValueOnce({ id: '123', business: null, apiAvailability: 'AVAILABLE' });
    expect((await call(path)).statusCode).toBe(409);
    expect(mocks.tokenInfo).not.toHaveBeenCalled();
  });

  it('refuses a stale binding, a different campaign or a changed business without disclosing token scopes', async () => {
    const path = '/api/yandex-market/shop-a/diagnostics';
    mocks.shop.config = { yandexMarket: { campaignId: '456', businessId: '77' } };
    expect((await call(path)).statusCode).toBe(409);
    expect(mocks.campaign).not.toHaveBeenCalled();
    mocks.shop.config = { yandexMarket: { campaignId: '123', businessId: '77' } };
    mocks.campaign.mockResolvedValueOnce({ id: '456', business: { id: '77' } });
    expect((await call(path)).statusCode).toBe(409);
    mocks.campaign.mockResolvedValueOnce({ id: '123', business: { id: '89' } });
    expect((await call(path)).statusCode).toBe(409);
    expect(mocks.tokenInfo).not.toHaveBeenCalled();
  });

  it('keeps ERP login active on provider credential rejection and sanitizes all errors', async () => {
    const path = '/api/yandex-market/shop-a/diagnostics';
    mocks.campaign.mockRejectedValueOnce(new YandexMarketApiError(401, 'private value'));
    const denied = await call(path);
    expect(denied.statusCode).toBe(409);
    expect(denied.body).toContain('Api-Key');
    mocks.tokenInfo.mockRejectedValueOnce(new YandexMarketApiError(420, 'private rejection'));
    const limited = await call(path);
    expect(limited.statusCode).toBe(429);
    mocks.decrypt.mockImplementationOnce(() => { throw new Error('private decrypt details'); });
    const failure = await call(path);
    expect(failure.statusCode).toBe(502);
    for (const response of [denied, limited, failure]) expect(response.body).not.toContain('private');
    expect(mocks.update).not.toHaveBeenCalled();
  });

  it('queues an owned Yandex sync and only exposes that shop task status', async () => {
    const r = await call('/api/yandex-market/shop-a/sync-products', 'POST', {});
    expect(r.statusCode).toBe(200); expect(r.json()).toMatchObject({ code: 1, data: { syncJobId: 'sync-1' } });
    expect(mocks.addSync).toHaveBeenCalledWith('shop-a');
    mocks.syncJob.mockResolvedValue({ id: 'sync-1', status: 'SUCCESS', result: { totalSynced: 2 } });
    expect((await call('/api/yandex-market/shop-a/sync-jobs/sync-1')).json().data.status).toBe('SUCCESS');
    expect(mocks.syncJob).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'sync-1', shopId: 'shop-a', type: 'PRODUCT_PULL' } }));
  });
  it('queues an owned Yandex order sync without using the Ozon sync route', async () => {
    const r = await call('/api/yandex-market/shop-a/sync-orders', 'POST', { since: '2026-10-01T00:00:00.000Z' });
    expect(r.statusCode).toBe(200); expect(r.json()).toMatchObject({ code: 1, data: { syncJobId: 'order-sync-1' } });
    expect(mocks.addOrder).toHaveBeenCalledWith('shop-a', '2026-10-01T00:00:00.000Z', { trigger: 'manual' });
  });
  it('returns current order actions and streams a checked PDF without leaking credentials', async () => {
    mocks.orderContext.mockResolvedValue({ businessId: '77', nativeOrderId: '456', order: { orderId: 456 }, actions: { label: true, PACK: true } });
    const r = await call('/api/yandex-market/shop-a/orders/local-order/workbench');
    expect(r.json()).toMatchObject({ code: 1, data: { order: { orderId: 456 }, actions: { PACK: true } } }); expect(r.body).not.toContain('synthetic-key');
    mocks.label.mockResolvedValue(Buffer.from('%PDF-1.4 fixture'));
    const pdf = await call('/api/yandex-market/shop-a/orders/local-order/label?format=A7');
    expect(pdf.headers['content-type']).toContain('application/pdf'); expect(pdf.body).toContain('%PDF');
    expect(mocks.label).toHaveBeenCalledWith('123', '456', 'A7');
  });
  it('keeps accepted async order writes pending and rejects non-account callers', async () => {
    mocks.orderCommand.mockResolvedValue({ id: 'op', state: 'SUBMITTING', replayed: false });
    const r = await call('/api/yandex-market/shop-a/orders/local-order/commands', 'POST', { action: 'CANCEL', confirm: true, idempotencyKey: 'synthetic-order-key-123', cancelReason: 'SHOP_FAILED' });
    expect(r.json()).toMatchObject({ code: 1, data: { state: 'SUBMITTING' } });
    mocks.user = { userId: 'owner-a', tokenUse: 'extension_device' };
    expect((await call('/api/yandex-market/shop-a/orders/local-order/commands', 'POST', {})).statusCode).toBe(403);
  });
  it('keeps product management behind owned account sessions and reports UNKNOWN without unlocking', async () => {
    mocks.manage.mockResolvedValue({ id: 'op1', state: 'UNKNOWN', replayed: false });
    const r = await call('/api/yandex-market/shop-a/product-operations', 'POST', { action: 'STOCK' });
    expect(r.json()).toMatchObject({ code: 0, data: { state: 'UNKNOWN' } }); expect(r.json().meta).toBeUndefined();
    expect(mocks.manage).toHaveBeenCalledWith(expect.objectContaining({ ownerUserId: 'owner-a', shop: mocks.shop }));
    mocks.manage.mockClear(); mocks.user = { userId: 'owner-a', tokenUse: 'extension_device' };
    expect((await call('/api/yandex-market/shop-a/product-operations', 'POST', {})).statusCode).toBe(403);
    expect(mocks.manage).not.toHaveBeenCalled();
  });

  it.each([
    ['SUBMITTING', 1, '已接收'],
    ['PARTIAL', 1, '部分'],
    ['REJECTED', 0, '拒绝'],
    ['NOT_FOUND', 0, '未找到'],
  ] as const)('shows product journal status %s without a false completion message', async (state, code, message) => {
    mocks.manage.mockResolvedValue({ id: 'operation', state, replayed: true, outcome: { accepted: 1, rejected: [] } });
    const r = await call('/api/yandex-market/shop-a/product-operations', 'POST', { checkOnly: true }, { 'x-yandex-operation-response': '2' });
    expect(r.json()).toMatchObject({ code, msg: expect.stringContaining(message), data: { state } });
  });

  it('keeps the existing Web client functional after a partial completion and preserves rejection data', async () => {
    const outcome = { accepted: 1, rejected: [{ offerId: 'SKU02', codes: ['OFFER_NOT_FOUND'] }] };
    mocks.manage.mockResolvedValue({ id: 'operation', state: 'PARTIAL', replayed: true, outcome });
    const endpoint = '/api/yandex-market/shop-a/product-operations';
    const legacy = await call(endpoint, 'POST', {});
    expect(legacy.json()).toMatchObject({ code: 1, msg: expect.stringContaining('部分'), data: { state: 'SUCCEEDED', partial: true, outcome } });
    expect(legacy.json().msg).toContain('接收 1 件');
    expect(legacy.json().msg).toContain('拒绝 1 件');
    expect(legacy.json().msg).toContain('勿整批');
    const modern = await call(endpoint, 'POST', { checkOnly: true }, { 'x-yandex-operation-response': '2' });
    expect(modern.json().data).toMatchObject({ state: 'PARTIAL', outcome });
    expect(modern.headers['cache-control']).toBe('no-store');
  });

  it('only reports a pre-dispatch product failure when the owner can prove it', async () => {
    mocks.manage.mockRejectedValueOnce(new Error('private detail'));
    const unknown = await call('/api/yandex-market/shop-a/product-operations', 'POST', {});
    expect(unknown.json().meta).toBeUndefined();
    expect(unknown.body).not.toContain('private detail');
    mocks.manage.mockRejectedValueOnce(Object.assign(new Error('请重新确认当前仓库'), { notDispatched: true }));
    const prevented = await call('/api/yandex-market/shop-a/product-operations', 'POST', {});
    expect(prevented.json()).toMatchObject({ code: 0, meta: { notDispatched: true } });
  });

  it.each(['extension_device', 'legacy_extension', undefined])('rejects non account sessions %s', async tokenUse => {
    mocks.user = { userId: 'owner-a', tokenUse }; expect((await call('/api/yandex-market/shop-a/campaigns')).statusCode).toBe(403);
    expect(mocks.findFirst).not.toHaveBeenCalled();
  });

  it('rejects another tenant and non-Yandex shops before provider access', async () => {
    mocks.findFirst.mockResolvedValue(null); expect((await call('/api/yandex-market/shop-a/campaigns')).statusCode).toBe(404);
    expect(mocks.decrypt).not.toHaveBeenCalled();
  });

  it('marks a shop active only after a successful campaign test', async () => {
    const response = await call('/api/yandex-market/shop-a/test', 'POST');
    expect(response.statusCode).toBe(200); expect(response.json()).toMatchObject({ code: 1, data: { id: '123' } });
    expect(mocks.update).toHaveBeenCalledWith({ where: { id: 'shop-a' }, data: expect.objectContaining({ status: 'ACTIVE', errorMessage: null, config: { yandexMarket: expect.objectContaining({ campaignId: '123', businessId: null, placementType: 'FBS', apiAvailability: 'AVAILABLE' }) } }) });
  });

  it('records a sanitized controlled failure and never writes a product', async () => {
    mocks.test.mockRejectedValue(new YandexMarketApiError(409, 'MANUALLY_DISABLED'));
    const response = await call('/api/yandex-market/shop-a/test', 'POST');
    expect(response.statusCode).toBe(409); expect(response.body).toContain('MANUALLY_DISABLED'); expect(response.body).not.toContain('synthetic-key');
    expect(mocks.update).toHaveBeenCalledWith({ where: { id: 'shop-a' }, data: { status: 'ERROR', errorMessage: 'MANUALLY_DISABLED' } });
  });

  it('requires explicit confirmation and records a successful Yandex offer publication', async () => {
    const previous = process.env.YANDEX_MARKET_PUBLISH_ENABLED;
    process.env.YANDEX_MARKET_PUBLISH_ENABLED = 'true';
    const source = { id: 'ozon-source', userId: 'owner-a', platform: 'OZON', status: 'ACTIVE' };
    const product = { id: 'product-1', platformProductId: '9001', sku: '4601234567890', offerId: null, title: 'Кружка', description: 'Керамическая кружка', categoryId: '10', price: { toString: () => '199.9' }, currency: 'RUB', stock: 2, images: ['https://cdn.example/image.jpg'], attributes: { vendor: 'SS', barcodes: ['4601234567890'] }, variants: [] };
    mocks.shop.config = { yandexMarket: { businessId: '77' } };
    mocks.findFirst.mockImplementation(async ({ where }: any) => where.platform === 'OZON' ? source : mocks.shop);
    mocks.products.mockResolvedValue([product]);
    mocks.updateOffers.mockResolvedValue({ status: 'OK', results: [{ offerId: 'ss-ozon-product-1' }] });
    const payload = { sourceShopId: 'ozon-source', productIds: ['product-1'], confirm: true, idempotencyKey: 'yandex-publish-key-001' };
    const targets = [{ sourceProductId: 'product-1', marketCategoryId: 10 }];
    const preview = await call('/api/yandex-market/shop-a/drafts/preview', 'POST', { sourceShopId: 'ozon-source', productIds: ['product-1'], targets });
    expect(preview.statusCode).toBe(200);
    const response = await call('/api/yandex-market/shop-a/offers/publish', 'POST', { ...payload, targets, expectedDraftHash: preview.json().data.draftHash });
    expect(response.statusCode).toBe(200); expect(response.json()).toMatchObject({ code: 1, data: { state: 'SUCCEEDED', replayed: false } });
    expect(mocks.updateOffers).toHaveBeenCalledOnce(); expect(mocks.publishCreate).toHaveBeenCalledWith({ data: expect.objectContaining({ state: 'SUBMITTING', businessId: '77' }) });
    if (previous === undefined) delete process.env.YANDEX_MARKET_PUBLISH_ENABLED; else process.env.YANDEX_MARKET_PUBLISH_ENABLED = previous;
  });

  it('keeps real Yandex writes disabled until the deployment owner enables them', async () => {
    const { payload } = await publishFixture();
    vi.stubEnv('YANDEX_MARKET_PUBLISH_ENABLED', 'false');
    const response = await call('/api/yandex-market/shop-a/offers/publish', 'POST', payload);
    expect(response.statusCode).toBe(403); expect(mocks.publishCreate).not.toHaveBeenCalled(); expect(mocks.updateOffers).not.toHaveBeenCalled();
  });

  it('exposes the durable journal without providing an automatic retry endpoint', async () => {
    mocks.publishMany.mockResolvedValue([{ id: 'publish-operation', state: 'UNKNOWN', sourceShopId: 'ozon-source', businessId: '77' }]);
    const response = await call('/api/yandex-market/shop-a/offers/publish-operations');
    expect(response.statusCode).toBe(200); expect(response.json()).toMatchObject({ code: 1, data: [{ id: 'publish-operation', state: 'UNKNOWN' }] });
    expect(mocks.publishMany.mock.calls[0]![0].where).toHaveProperty('NOT.sourceShopId', 'shop-a');
  });

  it('reads catalogue and card errors only in the verified shop business, and preserves cursor', async () => {
    mocks.mappings.mockResolvedValue({ offerMappings: [{ offer: { offerId: 'erp-1' } }], nextPageToken: 'next' });
    const r = await call('/api/yandex-market/shop-a/offers/read', 'POST', { limit: 5, pageToken: 'previous' });
    expect(r.statusCode).toBe(200); expect(r.json()).toMatchObject({ code: 1, data: { nextPageToken: 'next' } });
    expect(mocks.mappings).toHaveBeenCalledWith('77', { limit: 5, pageToken: 'previous' });
    mocks.cards.mockResolvedValue({ offerCards: [{ offerId: 'erp-1', errors: [{ code: 'MISSING_PARAMETER' }] }], nextPageToken: null });
    expect((await call('/api/yandex-market/shop-a/offer-cards/read', 'POST', { offerIds: ['erp-1'] })).json()).toMatchObject({ code: 1, data: { offerCards: [{ errors: [{ code: 'MISSING_PARAMETER' }] }] } });
    expect(mocks.updateOffers).not.toHaveBeenCalled(); expect(mocks.publishCreate).not.toHaveBeenCalled();
  });

  it('rejects caller-supplied business scope and cross-user reads before provider calls', async () => {
    expect((await call('/api/yandex-market/shop-a/offers/read', 'POST', { businessId: 'other' })).statusCode).toBe(400);
    expect(mocks.mappings).not.toHaveBeenCalled();
    mocks.findFirst.mockResolvedValue(null);
    expect((await call('/api/yandex-market/shop-a/offer-cards/read', 'POST', {})).statusCode).toBe(404);
    expect(mocks.cards).not.toHaveBeenCalled();
  });

  it('does not trust a stale saved business mapping after changing the campaign', async () => {
    mocks.shop.config = { yandexMarket: { campaignId: '456', businessId: '99' } };
    expect((await call('/api/yandex-market/shop-a/offers/read', 'POST', {})).statusCode).toBe(409);
    expect(mocks.mappings).not.toHaveBeenCalled();
  });

  async function publishFixture() {
    vi.stubEnv('YANDEX_MARKET_PUBLISH_ENABLED', 'true');
    mocks.shop.config = { yandexMarket: { campaignId: '123', businessId: '77' } };
    mocks.findFirst.mockImplementation(async ({ where }: any) => where.platform === 'OZON' ? { id: 'ozon-source' } : mocks.shop);
    const product = { id: 'product-1', title: 'Кружка', description: 'Керамическая кружка', categoryId: '876', images: ['https://cdn.example/image.jpg'], attributes: { vendor: 'SS', barcodes: ['4601234567890'] } };
    mocks.products.mockResolvedValue([product]);
    const targets = [{ sourceProductId: 'product-1', marketCategoryId: 10 }];
    const prepared = await prepareYandexDrafts([product], targets, { getCategoryTree: mocks.tree, getCategoryParameters: mocks.parameters }, '77');
    return { product, payload: { sourceShopId: 'ozon-source', productIds: ['product-1'], targets, confirm: true, idempotencyKey: 'synthetic-key-publish-123', expectedDraftHash: prepared.draftHash } };
  }

  it('rejects a changed preview and invalid target leaf before reserving or publishing', async () => {
    const { product, payload } = await publishFixture();
    mocks.products.mockResolvedValue([{ ...product, description: 'Измененное описание' }]);
    const r = await call('/api/yandex-market/shop-a/offers/publish', 'POST', payload);
    expect(r.statusCode).toBe(409); expect(r.json().meta.notDispatched).toBe(true);
    expect(mocks.publishCreate).not.toHaveBeenCalled(); expect(mocks.updateOffers).not.toHaveBeenCalled();
  });

  it('does not report envelope OK as success when Yandex reports per-offer errors', async () => {
    const { payload } = await publishFixture();
    mocks.updateOffers.mockResolvedValue({ status: 'OK', results: [{ offerId: 'ss-ozon-product-1', errors: [{ code: 'INVALID_CATEGORY' }] }] });
    const r = await call('/api/yandex-market/shop-a/offers/publish', 'POST', payload);
    expect(r.json()).toMatchObject({ code: 0, data: { state: 'REJECTED', replayed: false } });
    expect(mocks.publishUpdate).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ state: 'REJECTED' }) }));
  });

  it('preserves UNKNOWN and replays the original command after source content changes without re-sending', async () => {
    const { payload } = await publishFixture();
    mocks.updateOffers.mockRejectedValue(new YandexMarketApiError(504, 'timeout'));
    expect((await call('/api/yandex-market/shop-a/offers/publish', 'POST', payload)).json().data.state).toBe('UNKNOWN');
    const requestHash = createHash('sha256').update(JSON.stringify({ targetShopId: 'shop-a', ...payload })).digest('hex');
    mocks.publishFind.mockResolvedValue({ id: 'original-operation', requestHash, state: 'UNKNOWN', response: null });
    mocks.products.mockResolvedValue([]);
    const replay = await call('/api/yandex-market/shop-a/offers/publish', 'POST', payload);
    expect(replay.json()).toMatchObject({ code: 1, data: { id: 'original-operation', state: 'UNKNOWN', replayed: true } });
    expect(mocks.updateOffers).toHaveBeenCalledTimes(1);
    expect((await call('/api/yandex-market/shop-a/offers/publish', 'POST', { ...payload, targets: [] })).statusCode).toBe(409);
    expect(mocks.updateOffers).toHaveBeenCalledTimes(1);
  });

  it('will not expose a foreign source product in preview', async () => {
    const { payload } = await publishFixture(); mocks.products.mockResolvedValue([]);
    const r = await call('/api/yandex-market/shop-a/drafts/preview', 'POST', { sourceShopId: payload.sourceShopId, productIds: ['foreign'] });
    expect(r.statusCode).toBe(404); expect(mocks.updateOffers).not.toHaveBeenCalled();
    expect(mocks.products).toHaveBeenCalledWith(expect.objectContaining({ where: { id: { in: ['foreign'] }, shopId: 'ozon-source' } }));
  });

  it('marks missing source products as not dispatched so the editor can unlock safely', async () => {
    const { payload } = await publishFixture(); mocks.products.mockResolvedValue([]);
    const r = await call('/api/yandex-market/shop-a/offers/publish', 'POST', payload);
    expect(r.statusCode).toBe(404); expect(r.json()).toMatchObject({ meta: { notDispatched: true } });
    expect(mocks.publishCreate).not.toHaveBeenCalled(); expect(mocks.updateOffers).not.toHaveBeenCalled();
  });

  it('keeps an unavailable target unresolved rather than claiming an old request never dispatched', async () => {
    const { payload } = await publishFixture(); mocks.findFirst.mockResolvedValue(null);
    const r = await call('/api/yandex-market/shop-a/offers/publish', 'POST', payload);
    expect(r.statusCode).toBe(404); expect(r.json().meta).toBeUndefined();
    expect(mocks.decrypt).not.toHaveBeenCalled(); expect(mocks.updateOffers).not.toHaveBeenCalled();
  });

  it('still returns the original UNKNOWN operation after the publish switch is disabled', async () => {
    const { payload } = await publishFixture();
    const requestHash = createHash('sha256').update(JSON.stringify({ targetShopId: 'shop-a', ...payload })).digest('hex');
    mocks.publishFind.mockResolvedValue({ id: 'original-operation', requestHash, state: 'UNKNOWN', response: null });
    vi.stubEnv('YANDEX_MARKET_PUBLISH_ENABLED', 'false');
    const r = await call('/api/yandex-market/shop-a/offers/publish', 'POST', payload);
    expect(r.json()).toMatchObject({ code: 1, data: { state: 'UNKNOWN', replayed: true } });
    expect(r.json().meta).toBeUndefined(); expect(mocks.updateOffers).not.toHaveBeenCalled();
  });
});
