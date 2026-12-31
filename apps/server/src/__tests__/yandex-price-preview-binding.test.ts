import { afterEach, expect, it, vi } from 'vitest';
import { executeYandexProductOperation, prepareYandexProductPricePreview } from '../services/yandex-product-operations.js';

const db = vi.hoisted(() => ({ product: vi.fn(), findUnique: vi.fn(), transaction: vi.fn() }));
vi.mock('../lib/prisma.js', () => ({ prisma: {
  product: { findMany: db.product },
  yandexOfferPublishOperation: { findUnique: db.findUnique },
  $transaction: db.transaction,
} }));
afterEach(() => vi.resetAllMocks());

it('rejects a price confirmation previewed before an ERP shop was rebound to another campaign in the same business', async () => {
  const client = {
    getCampaign: vi.fn(async (id: string) => ({ id, business: { id: '77' }, apiAvailability: 'AVAILABLE' as const })),
    getCampaignOffers: vi.fn().mockResolvedValue({ offers: [{ offerId: '00042', status: 'PUBLISHED' }], nextPageToken: null }),
    getBusinessSettings: vi.fn().mockResolvedValue({ onlyDefaultPrice: false, currency: 'RUR', warehouseModel: 'WAREHOUSE' }),
    getProductPrices: vi.fn().mockResolvedValue([{ offerId: '00042', price: { value: 100, currencyId: 'RUR', vat: 14 } }]),
    getShopWarehouses: vi.fn(), getStocks: vi.fn(), updateProductPrices: vi.fn(), updateProductStocks: vi.fn(), setProductHidden: vi.fn(),
  };
  db.product.mockResolvedValue([{ id: 'sku', offerId: '00042' }]);
  db.findUnique.mockResolvedValue(null);
  const context = {
    client, ownerUserId: 'owner', actorUserId: 'owner',
    body: { productIds: ['sku'], priceChange: { mode: 'set', value: '120.00' } },
  };
  const shop = (campaignId: string) => ({
    id: 'stable-shop-id', clientId: campaignId, status: 'ACTIVE',
    config: { yandexMarket: { campaignId, businessId: '77' } },
  });
  const original = await prepareYandexProductPricePreview({ ...context, shop: shop('123') });
  const rebound = await prepareYandexProductPricePreview({ ...context, shop: shop('456') });
  expect(original.targets).toEqual(rebound.targets);
  expect(original.targets).toMatchObject([{ offerId: '00042', previousPrice: 100, price: { value: 120, currencyId: 'RUR', vat: 14 } }]);
  expect(original.previewHash).not.toBe(rebound.previewHash);

  const payload = { ...context.body, action: 'PRICE', confirm: true, idempotencyKey: 'fixture-base-saved-price', pricePreviewHash: original.previewHash };
  await expect(executeYandexProductOperation({ ...context, shop: shop('456'), body: payload }))
    .rejects.toMatchObject({ notDispatched: true, message: expect.stringContaining('重新预览') });
  expect(db.transaction).not.toHaveBeenCalled();
  expect(client.updateProductPrices).not.toHaveBeenCalled();
});
