
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { executeYandexProductOperation, listPendingYandexProductOperations, readPendingYandexProductPage, reconcileSavedYandexProductOperation, yandexProductCommand } from '../services/yandex-product-operations.js';
import { createHash } from 'node:crypto';

const mocks = vi.hoisted(() => ({
  findFirst: vi.fn(), findMany: vi.fn(), findUnique: vi.fn(), updateMany: vi.fn(), transaction: vi.fn(), shop: vi.fn(),
}));
vi.mock('../lib/prisma.js', () => ({ prisma: {
  shop: { findFirst: mocks.shop },
  yandexOfferPublishOperation: { findFirst: mocks.findFirst, findMany: mocks.findMany, findUnique: mocks.findUnique, updateMany: mocks.updateMany },
  $transaction: mocks.transaction,
} }));

const command = { action: 'PRICE', productIds: ['p1'], confirm: true, idempotencyKey: 'mock-saved-command-key', price: '18.00',
  allowBusinessPrice: false, allowWarehouseGroup: false };
const requestHash = createHash('sha256').update(JSON.stringify({ kind: 'PRODUCT_MANAGEMENT', shopId: 'shop', command })).digest('hex');
const record = {
  id: 'e29f97f3-ab48-493f-8127-94384603420c', ownerUserId: 'owner', shopId: 'shop', businessId: '77',
  state: 'SUBMITTING', requestHash, idempotencyKey: command.idempotencyKey, createdAt: new Date(0), updatedAt: new Date(1),
  requestPayload: { kind: 'PRODUCT_MANAGEMENT', campaignId: '123', command, offerIds: ['000-A'],
    priceTargets: [{ offerId: '000-A', price: { value: 18, currencyId: 'RUR' } }],
    settings: { currency: 'RUR', onlyDefaultPrice: false, warehouseModel: 'WAREHOUSE' } },
  response: { kind: 'PRODUCT_WRITE_RECEIPT', acceptedOfferIds: ['000-A'], rejectedOffers: [] },
};
const shop = { id: 'shop', userId: 'owner', status: 'ACTIVE', clientId: '123', config: {} };
const makeClient = () => ({
  getCampaign: vi.fn().mockResolvedValue({ id: '123', business: { id: '77' }, apiAvailability: 'AVAILABLE' }),
  getBusinessSettings: vi.fn(), getCampaignOffers: vi.fn(), getShopWarehouses: vi.fn(), getStocks: vi.fn(),
  updateProductPrices: vi.fn(), updateProductStocks: vi.fn(), setProductHidden: vi.fn(),
  getProductPrices: vi.fn().mockResolvedValue([{ offerId: '000-A', price: { value: 18, currencyId: 'RUR' } }]),
});
describe('Yandex saved product operation recovery', () => {
  beforeEach(() => vi.resetAllMocks());
  it('lists pending product operations of the authenticated shop without exposing writable content', async () => {
    mocks.findMany.mockResolvedValueOnce([record]);
    const response = await listPendingYandexProductOperations({ shop, ownerUserId: 'owner' });
    expect(mocks.findMany.mock.calls[0]![0]).toMatchObject({ take: 21, where: { ownerUserId: 'owner', shopId: 'shop',
      state: { in: ['SUBMITTING', 'UNKNOWN'] }, requestPayload: { path: ['kind'], equals: 'PRODUCT_MANAGEMENT' } } });
    expect(response).toMatchObject([{ id: record.id, action: 'PRICE', state: 'SUBMITTING', productCount: 1, createdAt: record.createdAt.toISOString(),
      scope: 'CAMPAIGN_PRICE', review: 'READBACK',
      outcome: { accepted: 1, rejected: [] } }]);
    expect(JSON.stringify(response)).not.toMatch(/mock-saved-command-key|priceTargets|ownerUserId/);
  });

  it('paginates the scoped journal including tied timestamps and previously reconciled anchors', async () => {
    const rows = Array.from({ length: 21 }, (_, i) => ({ ...record, id: 'e29f97f3-ab48-493f-8127-9438460342' + String(i).padStart(2, '0') }));
    mocks.findMany.mockResolvedValueOnce(rows).mockResolvedValueOnce(rows.slice(20));
    const input = { shop, ownerUserId: 'owner' };
    const first = await readPendingYandexProductPage(input);
    expect(first?.rows).toHaveLength(20);
    expect(first?.nextCursor).toBe(rows[19]!.id);
    const after = rows[19]!.id;
    mocks.findFirst.mockResolvedValueOnce({ id: after, createdAt: record.createdAt, state: 'SUCCEEDED' });
    const second = await readPendingYandexProductPage({ ...input, after });
    expect(second).toMatchObject({ nextCursor: null, rows: [{ id: rows[20]!.id }] });
    expect(mocks.findFirst.mock.calls[0]![0]).toMatchObject({ where: { id: after, ownerUserId: 'owner', shopId: 'shop', requestPayload: { path: ['kind'], equals: 'PRODUCT_MANAGEMENT' } } });
    expect(mocks.findFirst.mock.calls[0]![0].where).not.toHaveProperty('state');
    expect(mocks.findMany.mock.calls[1]![0].where).toMatchObject({ OR: [{ createdAt: { gt: record.createdAt } }, { createdAt: record.createdAt, id: { gt: after } }] });
    mocks.findFirst.mockResolvedValueOnce(null);
    expect(await readPendingYandexProductPage({ ...input, after })).toBeNull();
    expect(mocks.findMany).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['CAMPAIGN_CHANGED', { ...shop, clientId: '456' }],
    ['BUSINESS_CHANGED', { ...shop, config: { yandexMarket: { businessId: '88' } } }],
    ['SHOP_INACTIVE', { ...shop, status: 'ERROR' }],
  ] as const)('keeps a %s record visible without authorizing readback or exposing the request', async (reason, shop) => {
    const client = makeClient();
    mocks.findMany.mockResolvedValue([record]);
    mocks.findFirst.mockResolvedValue(record);
    const input = { shop, ownerUserId: 'owner', client };
    const page = await readPendingYandexProductPage(input);
    expect(page?.rows).toMatchObject([{ id: record.id, review: 'MANUAL', reason, scope: 'CAMPAIGN_PRICE' }]);
    const result = await reconcileSavedYandexProductOperation(input, record.id);
    expect(result).toMatchObject({ id: record.id, state: 'SUBMITTING', replayed: true, reason, message: expect.stringContaining('人工') });
    expect(JSON.stringify([page, result])).not.toMatch(/mock-saved|requestPayload|ownerUserId|previousPrice|campaignId|priceTargets|currencyId/);
    expect(client.getCampaign).not.toHaveBeenCalled();
    expect(mocks.updateMany).not.toHaveBeenCalled();
  });

  it('projects only bounded rejected SKU samples and does not return unrecognized codes', async () => {
    const ids = Array.from({ length: 12 }, (_, index) => 'sku' + index);
    const original = { ...command, productIds: ids };
    const hash = createHash('sha256').update(JSON.stringify({ kind: 'PRODUCT_MANAGEMENT', shopId: shop.id, command: original })).digest('hex');
    const sample = { ...record, requestHash: hash,
      requestPayload: { ...record.requestPayload, command: original, offerIds: ids,
        priceTargets: ids.map(offerId => ({ offerId, price: { value: 18, currencyId: 'RUR' } })) },
      response: { ...record.response, acceptedOfferIds: [ids[0]], rejectedOffers: ids.slice(1).map(offerId => ({
        offerId, codes: ['OFFER_NOT_FOUND', 'provider note must never be exposed'],
      })) } };
    mocks.findMany.mockResolvedValue([sample]);
    const page = await readPendingYandexProductPage({ shop, ownerUserId: 'owner' });
    expect(page?.rows[0]?.outcome).toMatchObject({ accepted: 1, rejectedCount: 11 });
    expect(page?.rows[0]?.outcome?.rejected).toHaveLength(5);
    expect(page?.rows[0]?.outcome?.rejected[0]).toEqual({ offerId: 'sku1', codes: ['OFFER_NOT_FOUND', 'OTHER'] });
    expect(JSON.stringify(page)).not.toContain('provider note');
  });

  it('identifies damaged local commands and incomplete receipts without sending or modifying anything', async () => {
    const corrupted = { ...record, requestHash: 'mismatch' };
    const incomplete = { ...record, response: { ...record.response, acceptedOfferIds: ['unexpected'] } };
    mocks.findMany.mockResolvedValue([corrupted, incomplete]);
    const client = makeClient();
    const input = { shop, ownerUserId: 'owner', client };
    const page = await readPendingYandexProductPage(input);
    expect(page?.rows).toMatchObject([
      { review: 'MANUAL', reason: 'INVALID_JOURNAL' }, { review: 'MANUAL', reason: 'INVALID_RECEIPT' },
    ]);
    mocks.findFirst.mockResolvedValueOnce(incomplete);
    expect(await reconcileSavedYandexProductOperation(input, record.id)).toMatchObject({ state: 'SUBMITTING', reason: 'INVALID_RECEIPT' });
    expect(client.getCampaign).not.toHaveBeenCalled();
    expect(mocks.updateMany).not.toHaveBeenCalled();
  });

  it('distinguishes observed original and other conflicting prices without returning raw prices', async () => {
    const saved = { ...record, requestPayload: { ...record.requestPayload,
      priceTargets: [{ ...record.requestPayload.priceTargets[0], previousPrice: 17.5 }] } };
    const client = makeClient();
    mocks.findFirst.mockResolvedValue(saved);
    const input = { shop, ownerUserId: 'owner', client };
    for (const [value, reason] of [[17.5, 'ORIGINAL_PRICE'], [16.5, 'PRICE_CONFLICT']] as const) {
      client.getProductPrices.mockResolvedValueOnce([{ offerId: '000-A', price: { value, currencyId: 'RUR' } }]);
      const result = await reconcileSavedYandexProductOperation(input, record.id);
      expect(result).toMatchObject({ state: 'SUBMITTING', reason });
      expect(JSON.stringify(result)).not.toContain(String(value));
    }
    expect(mocks.updateMany).not.toHaveBeenCalled();
  });

  it('holds a journal if the stored fixed price no longer agrees with the authorized command', async () => {
    mocks.findFirst.mockResolvedValueOnce({ ...record, requestPayload: { ...record.requestPayload,
      priceTargets: [{ offerId: '000-A', price: { value: 20, currencyId: 'RUR' } }] } });
    const client = makeClient();
    client.getProductPrices.mockResolvedValueOnce([{ offerId: '000-A', price: { value: 20, currencyId: 'RUR' } }]);
    mocks.updateMany.mockResolvedValue({ count: 1 });
    expect(await reconcileSavedYandexProductOperation({ shop, ownerUserId: 'owner', client }, record.id))
      .toMatchObject({ state: 'SUBMITTING', reason: 'INVALID_JOURNAL' });
    expect(client.getCampaign).not.toHaveBeenCalled();
    expect(mocks.updateMany).not.toHaveBeenCalled();
  });

  it('reports missing data and price fields that did not take effect, with no false success', async () => {
    mocks.findFirst.mockResolvedValue(record);
    const client = makeClient();
    const access = { shop, ownerUserId: 'owner', client };
    for (const read of [[], [{ offerId: '000-A', price: { value: 18 } }]]) {
      client.getProductPrices.mockResolvedValueOnce(read);
      expect(await reconcileSavedYandexProductOperation(access, record.id)).toMatchObject({ state: 'SUBMITTING', reason: 'INCOMPLETE_READ' });
    }
    client.getProductPrices.mockResolvedValueOnce([{ offerId: '000-A', price: { value: 18, currencyId: 'RUR', discountBase: 24 } }]);
    expect(await reconcileSavedYandexProductOperation(access, record.id)).toMatchObject({ state: 'SUBMITTING', reason: 'PRICE_FIELDS_CONFLICT' });
    expect(mocks.updateMany).not.toHaveBeenCalled();
  });

  it('reports the warehouse scope, stock mismatch and missing stock as three different outcomes', async () => {
    const row = olderRecord('STOCK', false, '123');
    const stocked = { ...row, requestPayload: { ...row.requestPayload, stockTarget: { warehouseId: 9, groupId: null } } };
    mocks.findFirst.mockResolvedValue(stocked);
    const client = makeClient();
    const access = { shop, ownerUserId: 'owner', client };
    client.getBusinessSettings.mockResolvedValue({ currency: 'RUR', warehouseModel: 'WAREHOUSE', onlyDefaultPrice: false });
    client.getShopWarehouses.mockResolvedValueOnce([]).mockResolvedValue([{ id: 9, campaignId: 123 }]);
    expect(await reconcileSavedYandexProductOperation(access, row.id)).toMatchObject({ state: 'UNKNOWN', reason: 'WAREHOUSE_CHANGED' });
    expect(client.getStocks).not.toHaveBeenCalled();
    client.getStocks.mockResolvedValueOnce([{ warehouseId: 9, offers: [] }])
      .mockResolvedValueOnce([{ warehouseId: 9, offers: [{ offerId: '000-A', stocks: [{ type: 'AVAILABLE', count: 0 }] }] }]);
    expect(await reconcileSavedYandexProductOperation(access, row.id)).toMatchObject({ state: 'UNKNOWN', reason: 'INCOMPLETE_READ' });
    expect(await reconcileSavedYandexProductOperation(access, row.id)).toMatchObject({ state: 'UNKNOWN', reason: 'STOCK_CONFLICT' });
    expect(mocks.updateMany).not.toHaveBeenCalled();
  });

  it('recovers with server-side immutable targets and only reads the platform', async () => {
    const client = makeClient();
    mocks.findFirst.mockResolvedValue(record);
    mocks.updateMany.mockResolvedValue({ count: 1 });
    const result = await reconcileSavedYandexProductOperation({ shop, ownerUserId: 'owner', client }, record.id);
    expect(result).toMatchObject({ state: 'SUCCEEDED', reconciled: true });
    expect(mocks.findFirst.mock.calls[0]![0]).toMatchObject({ where: { id: record.id, ownerUserId: 'owner', shopId: 'shop',
      requestPayload: { path: ['kind'], equals: 'PRODUCT_MANAGEMENT' } } });
    expect(client.getProductPrices).toHaveBeenCalledWith('77', '123', 'CAMPAIGN', ['000-A']);
    expect(client.updateProductPrices).not.toHaveBeenCalled();
    expect(client.updateProductStocks).not.toHaveBeenCalled();
    expect(mocks.transaction).not.toHaveBeenCalled();
  });

  const manualCheck = '旧版记录未保存原 Yandex 店铺或仓库组，无法自动确认。请在 Yandex 卖家后台人工核对原店铺及适用仓库，勿再次提交。';
  function olderRecord(action: 'PRICE' | 'STOCK' | 'HIDE' | 'SHOW', business = false, campaignId?: string) {
    const original = yandexProductCommand.parse({ ...command, action, price: action === 'PRICE' ? command.price : undefined,
      allowBusinessPrice: business, ...(action === 'STOCK' ? { stock: 5, warehouseId: 9 } : {}) });
    const requestHash = createHash('sha256').update(JSON.stringify({ kind: 'PRODUCT_MANAGEMENT', shopId: shop.id, command: original })).digest('hex');
    return { ...record, state: 'UNKNOWN', response: null, requestHash,
      requestPayload: { ...record.requestPayload, campaignId, command: original,
        settings: { ...record.requestPayload.settings, onlyDefaultPrice: business } } };
  }

  it.each(['PRICE', 'STOCK', 'HIDE', 'SHOW'] as const)(
    'keeps a legacy %s lock after a campaign rebind, even when the replacement campaign has matching values',
    async action => {
      const row = olderRecord(action);
      const rebound = { ...shop, clientId: '456' }, client = makeClient();
      client.getCampaign.mockResolvedValue({ id: '456', business: { id: '77' }, apiAvailability: 'AVAILABLE' });
      client.getStocks.mockResolvedValue([{ warehouseId: 9, offers: [{ offerId: '000-A', stocks: [{ type: 'AVAILABLE', count: 5 }] }] }]);
      client.getCampaignOffers.mockResolvedValue({ offers: [{ offerId: '000-A', status: action === 'HIDE' ? 'DISABLED_BY_PARTNER' : 'PUBLISHED' }] });
      mocks.findMany.mockResolvedValue([row]);
      mocks.findFirst.mockResolvedValue(row);
      mocks.findUnique.mockResolvedValue(row);
      mocks.updateMany.mockResolvedValue({ count: 1 });
      const access = { shop: rebound, ownerUserId: 'owner', client };
      expect(await listPendingYandexProductOperations(access)).toMatchObject([{ id: row.id, action, state: 'UNKNOWN', message: manualCheck }]);
      const pending = { id: row.id, state: 'UNKNOWN', replayed: true, message: manualCheck };
      expect(await reconcileSavedYandexProductOperation(access, row.id)).toMatchObject(pending);
      const input = { ...access, actorUserId: 'owner', body: row.requestPayload.command };
      expect(await executeYandexProductOperation({ ...input, body: { ...input.body, checkOnly: true } })).toMatchObject(pending);
      expect(await executeYandexProductOperation(input)).toMatchObject(pending);
      expect(client.getCampaign).not.toHaveBeenCalled();
      expect(client.updateProductPrices).not.toHaveBeenCalled();
      expect(client.updateProductStocks).not.toHaveBeenCalled();
      expect(client.setProductHidden).not.toHaveBeenCalled();
      expect(mocks.updateMany).not.toHaveBeenCalled();
      expect(mocks.transaction).not.toHaveBeenCalled();
    },
  );

  it('requires the original warehouse scope to verify a stock journal even if the campaign is known', async () => {
    const row = olderRecord('STOCK', false, '123');
    const client = makeClient();
    mocks.findFirst.mockResolvedValue(row);
    expect(await reconcileSavedYandexProductOperation({ shop, ownerUserId: 'owner', client }, row.id))
      .toMatchObject({ state: 'UNKNOWN', message: manualCheck });
    expect(client.getCampaign).not.toHaveBeenCalled();
    expect(mocks.updateMany).not.toHaveBeenCalled();
  });

  it('reads a legacy business price only if the original business is still accessible', async () => {
    const row = olderRecord('PRICE', true), client = makeClient();
    mocks.findFirst.mockResolvedValue(row);
    mocks.updateMany.mockResolvedValue({ count: 1 });
    const access = { shop: { ...shop, clientId: '456' }, ownerUserId: 'owner', client };
    client.getCampaign.mockResolvedValueOnce({ id: '456', business: { id: '999' }, apiAvailability: 'AVAILABLE' });
    expect(await reconcileSavedYandexProductOperation(access, row.id)).toMatchObject({ state: 'UNKNOWN' });
    expect(client.getProductPrices).not.toHaveBeenCalled();
    client.getCampaign.mockResolvedValueOnce({ id: '456', business: { id: '77' }, apiAvailability: 'AVAILABLE' });
    expect(await reconcileSavedYandexProductOperation(access, row.id)).toMatchObject({ state: 'SUCCEEDED', reconciled: true });
    expect(client.getProductPrices).toHaveBeenCalledExactlyOnceWith('77', '456', 'BUSINESS', ['000-A']);
    expect(client.updateProductPrices).not.toHaveBeenCalled();
  });

  it('does not reconcile a missing, foreign or corrupted record', async () => {
    const client = makeClient();
    mocks.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce({ ...record, requestHash: 'incorrect' }).mockResolvedValueOnce({ ...record, shopId: 'other' });
    for (const id of [1, 2, 3]) {
      expect(await reconcileSavedYandexProductOperation({ shop, ownerUserId: 'owner', client }, record.id), String(id)).toBeNull();
    }
    expect(client.getCampaign).not.toHaveBeenCalled();
    expect(mocks.updateMany).not.toHaveBeenCalled();
  });
});
