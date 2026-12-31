
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { executeYandexProductOperation, listPendingYandexProductOperations, reconcileSavedYandexProductOperation, yandexProductCommand } from '../services/yandex-product-operations.js';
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
    expect(mocks.findMany.mock.calls[0]![0]).toMatchObject({ take: 20, where: { ownerUserId: 'owner', shopId: 'shop',
      state: { in: ['SUBMITTING', 'UNKNOWN'] }, requestPayload: { path: ['kind'], equals: 'PRODUCT_MANAGEMENT' } } });
    expect(response).toEqual([{ id: record.id, action: 'PRICE', state: 'SUBMITTING', productCount: 1, createdAt: record.createdAt.toISOString(),
      outcome: { accepted: 1, rejected: [] } }]);
    expect(JSON.stringify(response)).not.toMatch(/mock-saved-command-key|priceTargets|ownerUserId/);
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
