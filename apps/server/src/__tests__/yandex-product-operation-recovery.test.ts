
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { listPendingYandexProductOperations, reconcileSavedYandexProductOperation } from '../services/yandex-product-operations.js';
import { createHash } from 'node:crypto';

const mocks = vi.hoisted(() => ({
  findFirst: vi.fn(), findMany: vi.fn(), updateMany: vi.fn(), transaction: vi.fn(), shop: vi.fn(),
}));
vi.mock('../lib/prisma.js', () => ({ prisma: {
  shop: { findFirst: mocks.shop },
  yandexOfferPublishOperation: { findFirst: mocks.findFirst, findMany: mocks.findMany, updateMany: mocks.updateMany },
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
