import { describe, it, expect, vi } from 'vitest';
import { collectYandexProducts, projectYandexProduct } from '../services/yandex-product-sync.js';

function fixture() {
  return {
    getBusinessSettings: vi.fn().mockResolvedValue({ warehouseModel: 'WAREHOUSE', currency: 'RUR', onlyDefaultPrice: true }),
    getShopWarehouses: vi.fn().mockResolvedValue([{ id: 9, name: 'warehouse', campaignId: 123 }]),
    getCampaignOffers: vi.fn().mockResolvedValue({ offers: [{ offerId: '000-A', status: 'PUBLISHED', basicPrice: { value: 25, currencyId: 'RUR' } }], nextPageToken: null }),
    getOfferMappings: vi.fn().mockResolvedValue({ offerMappings: [{ offer: { offerId: '000-A', name: 'Товар', pictures: ['https://cdn.example/a.jpg'], description: 'Описание', marketCategoryId: 10 } }], nextPageToken: null }),
    getStocks: vi.fn().mockResolvedValue([{ warehouseId: 9, offers: [{ offerId: '000-A', stocks: [{ type: 'AVAILABLE', count: 3 }, { type: 'FIT', count: 5 }, { type: 'FREEZE', count: 2 }] }] }]),
  };
}

describe('Yandex campaign product snapshot', () => {
  it('uses the live model for warehouse selection and leaves absent independent stock unknown', async () => {
    const c = fixture();
    c.getShopWarehouses.mockResolvedValueOnce([]);
    const [row] = await collectYandexProducts(c as any, '77', '123');
    expect(c.getShopWarehouses).toHaveBeenCalledWith('77', '123', 'WAREHOUSE');
    expect(c.getStocks).not.toHaveBeenCalled();
    expect(row).toMatchObject({ stock: undefined, variants: { yandexMarket: { stockKnown: false } } });
  });

  it('counts one shared group once and rejects differing quantities under CAMPAIGN', async () => {
    const c = fixture();
    c.getBusinessSettings.mockResolvedValue({ warehouseModel: 'CAMPAIGN', currency: 'RUR', onlyDefaultPrice: false });
    c.getShopWarehouses.mockResolvedValue([9, 10].map(id => ({ id, name: 'warehouse', campaignId: 123, groupInfo: { id: 8, name: 'shared' } })));
    const stockRow = (warehouseId: number, count: number) => ({ warehouseId, offers: [{ offerId: '000-A', stocks: [{ type: 'AVAILABLE', count }] }] });
    c.getStocks.mockResolvedValueOnce([stockRow(9, 5), stockRow(10, 5)]);
    expect((await collectYandexProducts(c as any, '77', '123'))[0]?.stock).toBe(5);
    expect(c.getShopWarehouses).toHaveBeenCalledWith('77', '123', 'CAMPAIGN');
    expect(c.getStocks).toHaveBeenCalledWith('77', '123', 'CAMPAIGN', ['000-A']);
    c.getStocks.mockResolvedValueOnce([stockRow(9, 5), stockRow(10, 1)]);
    await expect(collectYandexProducts(c as any, '77', '123')).rejects.toThrow('同一仓库组');
  });

  it('reads all matched independent warehouses within the existing four-request business budget', async () => {
    const c = fixture();
    c.getShopWarehouses.mockResolvedValue(Array.from({ length: 7 }, (_, index) => ({ id: index + 1, name: 'warehouse', campaignId: 123 })));
    let active = 0, high = 0;
    c.getStocks.mockImplementation(async (_business, _campaign, _model, _ids, warehouseId) => {
      high = Math.max(high, ++active);
      await Promise.resolve();
      active -= 1;
      return [{ warehouseId, offers: [{ offerId: '000-A', stocks: [{ type: 'AVAILABLE', count: 2 }] }] }];
    });
    const [row] = await collectYandexProducts(c as any, '77', '123');
    expect(c.getStocks).toHaveBeenCalledTimes(7);
    expect(high).toBeLessThanOrEqual(4);
    expect(row?.stock).toBe(14);
  });

  it('does not treat a missing independent warehouse quantity as zero in a multi-warehouse total', async () => {
    const c = fixture();
    c.getShopWarehouses.mockResolvedValue([9, 10].map(id => ({ id, name: 'warehouse', campaignId: 123 })));
    c.getStocks.mockResolvedValueOnce([{ warehouseId: 9, offers: [{ offerId: '000-A', stocks: [{ type: 'AVAILABLE', count: 3 }] }] }])
      .mockResolvedValueOnce([{ warehouseId: 10, offers: [] }]);
    expect((await collectYandexProducts(c as any, '77', '123'))[0]).toMatchObject({ stock: undefined, variants: { yandexMarket: { stockKnown: false } } });
  });

  it('imports the actual category from the official mapping when the source offer omits it', async () => {
    const c = fixture();
    c.getOfferMappings.mockResolvedValue({ offerMappings: [{ offer: { offerId: '000-A', name: 'Товар' }, mapping: { marketCategoryId: 61516298, marketCategoryName: 'Листовые чаи' } }], nextPageToken: null });
    const rows = await collectYandexProducts(c as any, '77', '123');
    expect(rows[0]).toMatchObject({ categoryId: '61516298', variants: { yandexMarket: { category: { id: 61516298, name: 'Листовые чаи', source: 'mapping' } } } });
    expect(projectYandexProduct(rows[0]!)).toMatchObject({ categoryId: '61516298', categoryLabel: 'Листовые чаи' });
  });
  it('uses the assigned platform category and keeps the originally supplied category separately', async () => {
    const c = fixture();
    c.getOfferMappings.mockResolvedValue({ offerMappings: [{ offer: { offerId: '000-A', name: 'Товар', marketCategoryId: 10 }, mapping: { marketCategoryId: 20, marketCategoryName: 'Чай' } }], nextPageToken: null });
    expect((await collectYandexProducts(c as any, '77', '123'))[0]).toMatchObject({ categoryId: '20', variants: { yandexMarket: { category: { id: 20, source: 'mapping', offeredCategoryId: 10 } } } });
    expect(projectYandexProduct({ categoryId: '10', variants: { yandexMarket: { category: { id: 20, name: 'Чай' } } } }).categoryLabel).toBeNull();
  });
  it('does not guess a category when neither offer nor mapping has one', async () => {
    const c = fixture(); c.getOfferMappings.mockResolvedValue({ offerMappings: [{ offer: { offerId: '000-A', name: 'Товар' }, mapping: {} }], nextPageToken: null });
    expect((await collectYandexProducts(c as any, '77', '123'))[0]).toMatchObject({ categoryId: null });
  });
  it('projects Yandex state and timestamp without borrowing Ozon price or buyer-cost fields', () => {
    const row = projectYandexProduct({ sku: '000-A', status: 'NO_STOCKS', price: { toString: () => '20' }, stock: 0, variants: { yandexMarket: { stockKnown: false, syncedAt: '2026-10-28T00:00:00Z' } } });
    expect(row).toMatchObject({ sku: '000-A', price: '20', platformStockKnown: false, platformStatusName: '无可售库存', platformSyncedAt: '2026-10-28T00:00:00Z' });
    expect(row).not.toHaveProperty('variants'); expect(row).not.toHaveProperty('ozonStatusName');
  });
  it('keeps the exact SKU, campaign price and AVAILABLE stock separate from reservations', async () => {
    const c = fixture(); const result = await collectYandexProducts(c as any, '77', '123');
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({ platformProductId: '000-A', sku: '000-A', title: 'Товар', price: 25, currency: 'RUB', stock: 3, syncStatus: 'SYNCED', variants: { yandexMarket: { stockKnown: true } } });
    expect(result[0]).not.toHaveProperty('lastOzonSyncAt');
    expect(c.getOfferMappings).toHaveBeenCalledWith('77', { offerIds: ['000-A'] });
  });
  it('keeps a missing stock unknown and never counts FIT plus FREEZE as available', async () => {
    const c = fixture(); c.getStocks.mockResolvedValue([{ warehouseId: 9, offers: [] }]);
    expect((await collectYandexProducts(c as any, '77', '123'))[0]).toMatchObject({ stock: undefined, variants: { yandexMarket: { stockKnown: false } } });
  });
  it('recognizes an explicit zero FIT as zero stock without inventing a positive available count', async () => {
    const c = fixture(); c.getStocks.mockResolvedValue([{ warehouseId: 9, offers: [{ offerId: '000-A', stocks: [{ type: 'FIT', count: 0 }] }] }]);
    expect((await collectYandexProducts(c as any, '77', '123'))[0]).toMatchObject({ stock: 0, variants: { yandexMarket: { stockKnown: true } } });
  });
  it('fails a stuck page or stock read instead of producing a successful partial sync', async () => {
    const c = fixture(); c.getCampaignOffers.mockResolvedValue({ offers: [{ offerId: '000-A', status: 'PUBLISHED' }], nextPageToken: 'same' });
    await expect(collectYandexProducts(c as any, '77', '123')).rejects.toThrow();
    const d = fixture(); d.getStocks.mockRejectedValue(new Error('stock unavailable'));
    await expect(collectYandexProducts(d as any, '77', '123')).rejects.toThrow('stock unavailable');
  });
  it('does not import business offers which are not listed in this campaign', async () => {
    const c = fixture(); c.getOfferMappings.mockResolvedValue({ offerMappings: [{ offer: { offerId: 'foreign', name: 'Другой товар' } }], nextPageToken: null });
    await expect(collectYandexProducts(c as any, '77', '123')).rejects.toThrow();
  });
});
