import { describe, expect, it, vi } from 'vitest';
import { YandexMarketApiError, YandexMarketClient } from '../services/yandex-market-client.js';
import { acquireYandexApiPermit, recordYandexApiCooldown } from '../services/yandex-api-budget.js';
import { collectYandexProducts } from '../services/yandex-product-sync.js';
vi.mock('../services/yandex-api-budget.js', () => ({ acquireYandexApiPermit: vi.fn().mockResolvedValue(undefined), recordYandexApiCooldown: vi.fn().mockResolvedValue(undefined) }));

const campaign = { id: 123, domain: 'market.example', business: { id: 77, name: '测试商家' }, placementType: 'FBS', apiAvailability: 'AVAILABLE' };

function clientFor(body: unknown, status = 200) {
  const fetchImpl = vi.fn().mockResolvedValue(new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }));
  return { client: new YandexMarketClient({ apiKey: 'synthetic-yandex-key', fetchImpl }), fetchImpl };
}

describe('Yandex Market Partner API client', () => {
  it('records resource-limit evidence after one provider attempt and never retries the write', async () => {
    const until = new Date(Date.now() + 180000).toUTCString();
    const output = new Response(null, { status: 420, headers: {
      'x-ratelimit-resource-until': until, 'x-ratelimit-resource-remaining': '1',
    } });
    const fetchImpl = vi.fn().mockResolvedValue(output);
    const client = new YandexMarketClient({ apiKey: 'synthetic-key', fetchImpl });
    await expect(client.updateProductStocks('77', '123', 'WAREHOUSE', [{ offerId: 'A', count: 1 }, { offerId: 'B', count: 2 }], 9))
      .rejects.toMatchObject({ status: 420 });
    expect(fetchImpl).toHaveBeenCalledOnce();
    const path = '/v4/businesses/77/offers/stocks/update';
    expect(acquireYandexApiPermit).toHaveBeenLastCalledWith('synthetic-key', path, undefined, 'POST');
    expect(recordYandexApiCooldown).toHaveBeenLastCalledWith('synthetic-key', null, undefined, {
      path, method: 'POST', requestCost: 2, resourceUntil: until, resourceRemaining: '1',
    });
  });

  it('reads the official Api-Key scope declaration without exposing the key', async () => {
    const c = clientFor({ status: 'OK', result: { apiKey: {
      name: 'private label', value: 'do not forward', authScopes: ['OFFERS_AND_CARDS_MANAGEMENT_READ_ONLY', 'PRICING_READ_ONLY', 'NEW_SCOPE'],
    } } });
    await expect(c.client.getTokenInfo()).resolves.toEqual({
      authScopes: ['OFFERS_AND_CARDS_MANAGEMENT_READ_ONLY', 'PRICING_READ_ONLY'], unknownScopeCount: 1,
    });
    const [url, init] = c.fetchImpl.mock.calls[0] as [URL, RequestInit];
    expect(String(url)).toBe('https://api.partner.market.yandex.ru/v2/auth/token');
    expect(init).toMatchObject({ method: 'POST', redirect: 'error', credentials: 'omit', headers: { 'Api-Key': 'synthetic-yandex-key' } });
    expect(init.body).toBeUndefined();
    expect(c.fetchImpl).toHaveBeenCalledOnce();
  });

  it.each([
    { authScopes: undefined }, { authScopes: null }, { authScopes: {} },
    { authScopes: ['ALL_METHODS', 'ALL_METHODS'] }, { authScopes: [''] },
    { authScopes: Array.from({ length: 65 }, (_, index) => `FUTURE_${index}`) },
  ])('rejects malformed token declarations %#', async ({ authScopes }) => {
    const c = clientFor({ status: 'OK', result: { apiKey: { name: 'read', authScopes } } });
    await expect(c.client.getTokenInfo()).rejects.toMatchObject({ status: 502 });
  });

  it('limits the small token response before decoding and sanitizes upstream rejection', async () => {
    const c = clientFor({ status: 'OK', result: { apiKey: { name: 'read', authScopes: ['ALL_METHODS'] } }, padding: 'x'.repeat(64 * 1024) });
    await expect(c.client.getTokenInfo()).rejects.toThrow('大小限制');
    const denied = clientFor({ errors: [{ message: 'private echo' }] }, 401);
    await expect(denied.client.getTokenInfo()).rejects.toMatchObject({ status: 401, message: expect.not.stringContaining('private echo') });
  });
  it('reads the current delivery directory envelope and marking validation result', async () => {
    const c = clientFor({ result: { deliveryService: [{ id: 9, name: 'carrier' }] } });
    expect(await c.client.getDeliveryServices()).toEqual([{ id: 9, name: 'carrier' }]);
    const ids = clientFor({ status: 'OK', result: { items: [{ id: 1, cis: [{ value: 'code', status: 'OK' }] }] } });
    expect(await ids.client.getOrderIdentifiersStatus('123', '456')).toMatchObject({ items: [{ id: 1 }] });
  });
  it('rejects a request exceeding the official 512KB body limit before dispatch', async () => {
    const c = clientFor({ status: 'OK' });
    await expect(c.client.updateOfferMappings('77', [{ offer: { offerId: 'x', name: 'x', description: 'x'.repeat(524289), marketCategoryId: 10, pictures: [], vendor: 'x', barcodes: [] } }])).rejects.toMatchObject({ dispatched: false });
    expect(c.fetchImpl).not.toHaveBeenCalled();
  });
  it('reads a single current order by official orderIds without creation-date filters', async () => {
    const c = clientFor({ orders: [] }); await c.client.getOrder('77', '123', '456');
    const [url, init] = c.fetchImpl.mock.calls[0] as [URL, RequestInit];
    expect(url.pathname).toBe('/v1/businesses/77/orders');
    expect(JSON.parse(String(init.body))).toEqual({ campaignIds: [123], orderIds: [456], fake: false });
    expect(url.searchParams.has('pageToken')).toBe(false);
  });
  it('queries shipment members in bounded exact batches and rejects incomplete pagination', async () => {
    const c = clientFor({ orders: [] }); expect(await c.client.getOrdersByIds('77', '123', ['456', '457'])).toEqual([]);
    expect(JSON.parse(c.fetchImpl.mock.calls[0]![1].body)).toEqual({ campaignIds: [123], orderIds: [456, 457], fake: false });
    await expect(c.client.getOrdersByIds('77', '123', ['456', '456'])).rejects.toThrow();
    const truncated = clientFor({ orders: [], paging: { nextPageToken: 'more' } }); await expect(truncated.client.getOrder('77', '123', '456')).rejects.toThrow('分页');
  });
  it('uses the official first-mile methods, date format, confirmation and fixed PDF path', async () => {
    const c = clientFor({ status: 'OK', result: { shipments: [] } });
    expect(await c.client.getShipments('123', { dateFrom: '2026-10-01', dateTo: '2026-10-10' })).toEqual({ shipments: [], nextPageToken: null });
    expect(c.fetchImpl.mock.calls[0]![0].pathname).toBe('/v2/campaigns/123/first-mile/shipments');
    expect(c.fetchImpl.mock.calls[0]![1].method).toBe('PUT');
    expect(JSON.parse(c.fetchImpl.mock.calls[0]![1].body)).toEqual({ dateFrom: '01-10-2026', dateTo: '10-10-2026', cancelledOrders: false });
    const ack = clientFor({ status: 'OK' }); expect(await ack.client.confirmShipment('123', '88')).toEqual({ status: 'OK' });
    expect(ack.fetchImpl.mock.calls[0]![0].pathname).toBe('/v2/campaigns/123/first-mile/shipments/88/confirm');
  });
  it('validates Excel shipment documents instead of misreading them as PDFs', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(new Response(Buffer.from([0x50,0x4b,0x03,0x04,0,0]), { headers: { 'content-type': 'application/vnd.ms-excel' } }));
    const c = new YandexMarketClient({ apiKey: 'fixture', fetchImpl });
    expect((await c.getShipmentDocument('123', '88', 'DISCREPANCY_ACT')).byteLength).toBe(6);
    fetchImpl.mockResolvedValue(new Response('<html>error</html>', { headers: { 'content-type': 'application/vnd.ms-excel' } }));
    await expect(c.getShipmentDocument('123', '88', 'TRANSPORTATION_WAYBILL')).rejects.toThrow('Excel');
  });
  it('uses official status, complete box layout and operation endpoints with no write retries', async () => {
    const c = clientFor({ operation: { id: 'op-1', type: 'ORDER_STATUS_UPDATE' } });
    expect(await c.client.updateOrderStatus('123', '456', { status: 'CANCELLED', substatus: 'SHOP_FAILED' })).toEqual({ operation: { id: 'op-1', type: 'ORDER_STATUS_UPDATE' } });
    expect(c.fetchImpl.mock.calls[0]![1].method).toBe('PUT');
    const b = clientFor({ status: 'OK', result: { boxes: [{ boxId: 9, items: [{ id: 1, fullCount: 2 }] }] } });
    await b.client.setOrderBoxes('123', '456', [{ items: [{ id: 1, fullCount: 2 }] }]);
    expect(JSON.parse(b.fetchImpl.mock.calls[0]![1].body)).toEqual({ boxes: [{ items: [{ id: 1, fullCount: 2 }] }], allowRemove: false });
    const o = clientFor({ status: 'OK', result: { operations: [{ id: 'op-1', type: 'ORDER_STATUS_UPDATE', status: 'DONE' }] } });
    expect(await o.client.getOrderOperation('77', 'op-1')).toMatchObject({ status: 'DONE' });
    expect(String(o.fetchImpl.mock.calls[0]![0])).toContain('/v1/businesses/77/operations');
  });
  it('downloads bounded official PDF bytes and rejects HTML masquerading as a label', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(new Response('%PDF-1.4\nfixture', { headers: { 'content-type': 'application/pdf' } }));
    const c = new YandexMarketClient({ apiKey: 'fixture', fetchImpl });
    expect(Buffer.from(await c.getOrderLabel('123', '456', 'A7')).subarray(0, 5).toString()).toBe('%PDF-');
    fetchImpl.mockResolvedValue(new Response('<html>error</html>', { headers: { 'content-type': 'application/pdf' } }));
    await expect(c.getOrderLabel('123', '456', 'A7')).rejects.toThrow('PDF');
  });
  it('uses the new business order API with exact campaign and real-order filtering', async () => {
    const { client, fetchImpl } = clientFor({ orders: [], paging: { nextPageToken: 'n' } });
    expect(await client.getBusinessOrders('77', '123', { from: '2026-10-01', to: '2026-10-28' }, 'p')).toEqual({ orders: [], nextPageToken: 'n' });
    const [url, init] = fetchImpl.mock.calls[0] as [URL, RequestInit];
    expect(url.pathname).toBe('/v1/businesses/77/orders'); expect(url.searchParams.get('limit')).toBe('50');
    expect(JSON.parse(String(init.body))).toEqual({ campaignIds: [123], fake: false, dates: { creationDateFrom: '2026-10-01', creationDateTo: '2026-10-28' } });
  });
  it('rejects order windows exceeding 30 days before credential use', async () => {
    const { client, fetchImpl } = clientFor({ orders: [] });
    await expect(client.getBusinessOrders('77', '123', { from: '2026-01-01', to: '2026-10-28' })).rejects.toThrow();
    expect(fetchImpl).not.toHaveBeenCalled();
  });
  it('reads shop offers and business settings without changing platform data', async () => {
    const c = clientFor({ status: 'OK', result: { offers: [{ offerId: '000-A', status: 'PUBLISHED', basicPrice: { value: 25, currencyId: 'RUR' } }], paging: { nextPageToken: 'n' } } });
    expect(await c.client.getCampaignOffers('123', { limit: 5 })).toMatchObject({ offers: [{ offerId: '000-A' }], nextPageToken: 'n' });
    expect(String(c.fetchImpl.mock.calls[0]![0])).toContain('/v2/campaigns/123/offers?limit=5');
    const settings = clientFor({ status: 'OK', result: { settings: { warehouseModel: 'WAREHOUSE', onlyDefaultPrice: true, currency: 'RUR' } } });
    expect(await settings.client.getBusinessSettings('77')).toMatchObject({ warehouseModel: 'WAREHOUSE', onlyDefaultPrice: true });
  });

  it('reads exact stocks using the official warehouse model and preserves stock types', async () => {
    const c = clientFor({ status: 'OK', result: { partnerWarehouseId: 9, offers: [{ offerId: '000-A', stocks: [{ type: 'AVAILABLE', count: 3 }, { type: 'FREEZE', count: 2 }] }] } });
    const result = await c.client.getStocks('77', '123', 'WAREHOUSE', ['000-A'], 9);
    expect(result[0]).toMatchObject({ warehouseId: 9, offers: [{ offerId: '000-A', stocks: [{ type: 'AVAILABLE', count: 3 }, { type: 'FREEZE', count: 2 }] }] });
    expect(String(c.fetchImpl.mock.calls[0]![0])).toBe('https://api.partner.market.yandex.ru/v3/businesses/77/offers/stocks');
    expect(JSON.parse(c.fetchImpl.mock.calls[0]![1].body)).toEqual({ partnerWarehouseId: 9, offerIds: ['000-A'] });
  });

  it('reads all v3 pages and projects only accessible warehouse models explicitly bound to this campaign', async () => {
    const model = { placementType: 'FBS', campaignId: 123, apiAvailability: 'AVAILABLE' };
    const other = { ...model, campaignId: 456 };
    const fetchImpl = vi.fn()
      .mockResolvedValueOnce(Response.json({ status: 'OK', result: { warehouses: [
        { id: 1, name: 'another shop', models: [other] },
        { id: 2, name: 'unknown shop', campaignId: 123, models: [{ placementType: 'DBS', apiAvailability: 'AVAILABLE' }] },
        { id: 3, name: 'disabled', models: [{ ...model, apiAvailability: 'MANUALLY_DISABLED' }, other] },
      ], paging: { nextPageToken: 'next+page' } } }))
      .mockResolvedValueOnce(Response.json({ status: 'OK', result: { warehouses: [
        { id: 4, name: 'current', address: { city: 'private' }, models: [other, model, { ...model, placementType: 'EXPRESS' }] },
        { id: 5, name: 'DBS', models: [{ ...model, placementType: 'DBS' }] },
      ] } }));
    const client = new YandexMarketClient({ apiKey: 'fixture', fetchImpl });
    expect(await client.getShopWarehouses('77', '123', 'WAREHOUSE')).toEqual([
      { id: 4, name: 'current', campaignId: 123 }, { id: 5, name: 'DBS', campaignId: 123 },
    ]);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    for (const [index, [url, init]] of fetchImpl.mock.calls.entries()) {
      expect(url.origin + url.pathname).toBe('https://api.partner.market.yandex.ru/v3/businesses/77/warehouses');
      expect(url.searchParams.get('limit')).toBe('30');
      expect(url.searchParams.get('pageToken')).toBe(index ? 'next+page' : null);
      expect(init).toMatchObject({ method: 'POST', redirect: 'error', credentials: 'omit' });
      expect(JSON.parse(init.body)).toEqual({});
    }
  });

  it('keeps the v2 scoped warehouse and group projection for CAMPAIGN and the two-argument caller', async () => {
    const warehouse = { id: 9, name: 'grouped', campaignId: 123, groupInfo: { id: 7, name: 'shared' } };
    for (const model of [undefined, 'CAMPAIGN'] as const) {
      const c = clientFor({ status: 'OK', result: { warehouses: [warehouse] } });
      expect(await c.client.getShopWarehouses('77', '123', model)).toEqual([warehouse]);
      const [url, init] = c.fetchImpl.mock.calls[0]!;
      expect(String(url)).toBe('https://api.partner.market.yandex.ru/v2/businesses/77/warehouses?limit=30');
      expect(JSON.parse(init.body)).toEqual({ campaignIds: [123] });
    }
    const foreign = clientFor({ status: 'OK', result: { warehouses: [{ ...warehouse, campaignId: 456 }] } });
    await expect(foreign.client.getShopWarehouses('77', '123', 'CAMPAIGN')).rejects.toThrow('归属');
  });

  it('runs the product collector through settings, the owned v3 model and only its matching stock endpoint', async () => {
    const other = { placementType: 'FBS', campaignId: 456, apiAvailability: 'AVAILABLE' };
    const item = { offerId: '000-A' };
    const responses = new Map<string, object>([
      ['/v2/businesses/77/settings', { settings: { warehouseModel: 'WAREHOUSE', currency: 'RUR', onlyDefaultPrice: false } }],
      ['/v3/businesses/77/warehouses', { warehouses: [
        { id: 9, name: 'shop', models: [{ ...other, campaignId: 123 }] },
        { id: 10, name: 'other', models: [other] },
      ] }],
      ['/v2/campaigns/123/offers', { offers: [{ ...item, status: 'PUBLISHED' }] }],
      ['/v2/businesses/77/offer-mappings', { offerMappings: [{ offer: { ...item, name: 'Товар' } }] }],
      ['/v3/businesses/77/offers/stocks', { partnerWarehouseId: 9, offers: [{ ...item, stocks: [{ type: 'AVAILABLE', count: 4 }] }] }],
    ]);
    const fetchImpl = vi.fn(async (url: Parameters<typeof fetch>[0], init?: RequestInit) => {
      const result = responses.get((url as URL).pathname);
      if (!result || init?.method !== 'POST') throw new Error('unexpected provider request');
      return Response.json({ status: 'OK', result });
    });
    const client = new YandexMarketClient({ apiKey: 'fixture', fetchImpl });
    const [row] = await collectYandexProducts(client, '77', '123');
    expect(row).toMatchObject({ stock: 4, variants: { yandexMarket: { stockKnown: true, stockMode: 'WAREHOUSE' } } });
    expect(fetchImpl.mock.calls.map(([url]) => (url as URL).pathname)).toEqual([...responses.keys()]);
    expect(JSON.parse(String(fetchImpl.mock.calls.at(-1)?.[1]?.body))).toEqual({ partnerWarehouseId: 9, offerIds: ['000-A'] });
  });

  it('rejects malformed or unexpectedly grouped v3 records without exposing their raw values or falling back to v2', async () => {
    const model = { placementType: 'FBS', campaignId: 123, apiAvailability: 'AVAILABLE' };
    for (const extra of [
      { models: [{ ...model, apiAvailability: 'private echo' }] },
      { models: [model], groupInfo: { id: 8, name: 'shared' } },
      { campaignId: 123 }, { models: [{ ...model, campaignId: Number.MAX_SAFE_INTEGER + 1 }] },
    ]) {
      const c = clientFor({ status: 'OK', result: { warehouses: [{ id: 9, name: 'private echo', ...extra }] } });
      await expect(c.client.getShopWarehouses('77', '123', 'WAREHOUSE')).rejects.toMatchObject({ status: 502, message: expect.not.stringContaining('private echo') });
      expect(c.fetchImpl).toHaveBeenCalledOnce();
    }
  });

  it('never publishes a partial v3 list with duplicate IDs, repeated cursors or an exhausted page budget', async () => {
    const warehouse = { id: 9, name: 'warehouse', models: [{ placementType: 'FBS', campaignId: 123, apiAvailability: 'AVAILABLE' }] };
    for (const condition of ['duplicate', 'stuck', 'budget']) {
      let page = 0;
      const fetchImpl = vi.fn(async () => {
        page += 1;
        return Response.json({ status: 'OK', result: {
          warehouses: [{ ...warehouse, id: condition === 'duplicate' ? 9 : page }],
          paging: { nextPageToken: condition === 'stuck' ? 'same' : String(page) },
        } });
      });
      const client = new YandexMarketClient({ apiKey: 'fixture', fetchImpl });
      await expect(client.getShopWarehouses('77', '123', 'WAREHOUSE')).rejects.toMatchObject({ status: 502 });
      expect(fetchImpl).toHaveBeenCalledTimes(condition === 'budget' ? 20 : 2);
    }
  });

  it('rejects an unsafe or unsupported warehouse selector before dispatch', async () => {
    const c = clientFor({ status: 'OK', result: { warehouses: [] } });
    await expect(c.client.getShopWarehouses('77', '9007199254740993', 'CAMPAIGN')).rejects.toThrow();
    await expect(c.client.getShopWarehouses('77', '123', 'OTHER' as never)).rejects.toThrow();
    expect(c.fetchImpl).not.toHaveBeenCalled();
  });

  it.each(['BUSINESS', 'CAMPAIGN'] as const)('submits %s pricing only to v3 and preserves the selected scope fields', async scope => {
    const c = clientFor({ status: 'OK', result: {} });
    const price = { value: 12, currencyId: 'RUR', ...(scope === 'BUSINESS' ? { minimumForBestseller: 10 } : { vat: 14 as const }) };
    expect(await c.client.updateProductPrices('77', '123', scope, [{ offerId: '000-A', price }])).toEqual({ acceptedOfferIds: ['000-A'], rejectedOffers: [] });
    const [url, init] = c.fetchImpl.mock.calls[0]!;
    expect(String(url)).toBe('https://api.partner.market.yandex.ru/v3/businesses/77/offer-prices/update');
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body)).toEqual({ offers: [{ offerId: '000-A', ...(scope === 'CAMPAIGN' ? { campaignId: 123 } : {}), price }] });
  });

  it.each(['WAREHOUSE', 'CAMPAIGN'] as const)('submits %s inventory to v4 with exactly one scope and preserves zero stock', async model => {
    const c = clientFor({ status: 'OK', result: {} });
    await c.client.updateProductStocks('77', '123', model, [{ offerId: '0007', count: 0 }], 9);
    const [url, init] = c.fetchImpl.mock.calls[0]!;
    expect(String(url)).toBe('https://api.partner.market.yandex.ru/v4/businesses/77/offers/stocks/update');
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body)).toEqual({ offers: [{ offerId: '0007', count: 0, ...(model === 'WAREHOUSE' ? { partnerWarehouseId: 9 } : { campaignId: 123 }) }] });
  });

  it('projects bounded per-offer rejections and ignores arbitrary upstream descriptions', async () => {
    const c = clientFor({ status: 'OK', result: { rejectedOffers: [
      { offerId: '0007', partnerWarehouseId: 9, errors: [{ code: 'GROUPED_WAREHOUSE', message: 'private echo' }, { code: 'UNRECOGNIZED_SECRET' }] },
    ] } });
    expect(await c.client.updateProductStocks('77', '123', 'WAREHOUSE', [{ offerId: '0007', count: 0 }, { offerId: '7', count: 7 }], 9))
      .toEqual({ acceptedOfferIds: ['7'], rejectedOffers: [{ offerId: '0007', codes: ['GROUPED_WAREHOUSE', 'OTHER'] }] });
  });

  it.each([undefined, { rejectedOffers: [{ offerId: 'unknown', campaignId: 123, errors: [{ code: 'OFFER_NOT_FOUND' }] }] },
    { rejectedOffers: [{ offerId: '000-A', campaignId: 456, errors: [{ code: 'OFFER_NOT_FOUND' }] }] },
    { rejectedOffers: [{ offerId: '000-A', campaignId: 123, errors: [] }] }, { operationId: 'unsupported' },
  ])('treats malformed, wrongly scoped or undocumented acknowledgements as unknown %#', async result => {
    const c = clientFor({ status: 'OK', result });
    await expect(c.client.updateProductPrices('77', '123', 'CAMPAIGN', [{ offerId: '000-A', price: { value: 12, currencyId: 'RUR' } }]))
      .rejects.toMatchObject({ status: 502, dispatched: true });
    expect(c.fetchImpl).toHaveBeenCalledOnce();
  });

  it('rejects duplicate SKUs, unsupported scope fields and unsafe numeric campaign IDs before dispatch', async () => {
    const c = clientFor({ status: 'OK', result: {} });
    const item = { offerId: '000-A', price: { value: 12, currencyId: 'RUR' } };
    await expect(c.client.updateProductPrices('77', '123', 'BUSINESS', [{ ...item, price: { ...item.price, vat: 14 } }])).rejects.toThrow();
    await expect(c.client.updateProductPrices('77', '9007199254740993', 'CAMPAIGN', [item])).rejects.toThrow();
    await expect(c.client.updateProductPrices('77', '123', 'CAMPAIGN', [item, item])).rejects.toThrow();
    expect(c.fetchImpl).not.toHaveBeenCalled();
  });

  it.each(['BUSINESS', 'CAMPAIGN'] as const)('reads back %s prices by exact SKU using the documented v2 read method', async scope => {
    const offer = { offerId: '000-A', price: { value: 12, currencyId: 'RUR', ...(scope === 'BUSINESS' ? { minimumForBestseller: 9 } : { vat: 14 }) } };
    const c = clientFor({ status: 'OK', result: { offers: [offer] } });
    expect(await c.client.getProductPrices('77', '123', scope, ['000-A'])).toEqual([offer]);
    const [url, init] = c.fetchImpl.mock.calls[0]!;
    expect(String(url)).toBe(`https://api.partner.market.yandex.ru/v2/${scope === 'BUSINESS' ? 'businesses/77' : 'campaigns/123'}/offer-prices`);
    expect(JSON.parse(init.body)).toEqual({ offerIds: ['000-A'] });
  });
  it('accepts a large official category dictionary within the bounded response byte limit', async () => {
    const values = Array.from({ length: 20001 }, (_, index) => ({ id: index + 1, value: `value-${index}` }));
    const { client } = clientFor({ status: 'OK', result: { categoryId: 10, parameters: [{ id: 1, type: 'ENUM', required: false, multivalue: false, allowCustomValues: false, values }] } });
    expect((await client.getCategoryParameters(10, '77')).parameters[0]!.values).toHaveLength(20001);
  });
  it('reads nested catalogue pages with limit/pageToken in the query, not the request body', async () => {
    const { client, fetchImpl } = clientFor({ status: 'OK', result: { offerMappings: [{ offer: { offerId: 'erp-1', name: 'Товар' } }], paging: { nextPageToken: 'page-2' } } });
    await expect(client.getOfferMappings('77', { limit: 5, pageToken: 'page-1' })).resolves.toMatchObject({ offerMappings: [{ offer: { offerId: 'erp-1' } }], nextPageToken: 'page-2' });
    const [url, init] = fetchImpl.mock.calls[0] as [URL, RequestInit];
    expect(url.searchParams.get('limit')).toBe('5'); expect(url.searchParams.get('pageToken')).toBe('page-1');
    expect(JSON.parse(String(init.body))).toEqual({});
    expect(init).toMatchObject({ method: 'POST', credentials: 'omit', redirect: 'error' });
  });

  it('reads exact offer IDs without combining the pagination parameters prohibited by Yandex', async () => {
    const { client, fetchImpl } = clientFor({ status: 'OK', result: { offerMappings: [] } });
    await client.getOfferMappings('77', { offerIds: ['erp-1'] });
    const [url, init] = fetchImpl.mock.calls[0] as [URL, RequestInit];
    expect(url.searchParams.has('limit')).toBe(false); expect(url.searchParams.has('pageToken')).toBe(false);
    expect(JSON.parse(String(init.body))).toEqual({ offerIds: ['erp-1'] });
  });

  it('rejects ERROR envelopes and missing result arrays even when HTTP status is 200', async () => {
    await expect(clientFor({ status: 'ERROR', errors: [{ message: 'synthetic-yandex-key' }] }).client.getOfferMappings('77')).rejects.toThrow('Yandex');
    await expect(clientFor({ status: 'OK', result: {} }).client.getOfferMappings('77')).rejects.toThrow();
  });

  it('rejects an unapproved port or embedded credential in the official origin', () => {
    for (const baseUrl of ['https://api.partner.market.yandex.ru:8443', 'https://user:pass@api.partner.market.yandex.ru', 'https://api.partner.market.yandex.ru/other']) {
      expect(() => new YandexMarketClient({ apiKey: 'fixture', baseUrl })).toThrow();
    }
  });

  it('reads the category contract with its business binding and reads card status separately', async () => {
    const { client, fetchImpl } = clientFor({ status: 'OK', result: { categoryId: 10, parameters: [] } });
    await expect(client.getCategoryParameters(10, '77')).resolves.toEqual({ categoryId: 10, parameters: [] });
    expect(String(fetchImpl.mock.calls[0]![0])).toBe('https://api.partner.market.yandex.ru/v2/category/10/parameters?businessId=77');
    const cards = clientFor({ status: 'OK', result: { offerCards: [{ offerId: 'erp-1', cardStatus: 'HAS_CARD_CAN_NOT_UPDATE' }] } });
    await expect(cards.client.getOfferCards('77')).resolves.toMatchObject({ offerCards: [{ offerId: 'erp-1', cardStatus: 'HAS_CARD_CAN_NOT_UPDATE' }], nextPageToken: null });
  });
  it('uses Api-Key and the v2 campaigns contract for read-only connection checks', async () => {
    const { client, fetchImpl } = clientFor({ campaigns: [campaign], paging: { nextPageToken: 'next' } });
    await expect(client.test('123')).resolves.toMatchObject({ id: '123', placementType: 'FBS', apiAvailability: 'AVAILABLE' });
    expect(fetchImpl).toHaveBeenCalledOnce();
    const [url, init] = fetchImpl.mock.calls[0] as [URL, RequestInit];
    expect(String(url)).toBe('https://api.partner.market.yandex.ru/v2/campaigns?limit=100');
    expect(init).toMatchObject({ method: 'GET', headers: { 'Api-Key': 'synthetic-yandex-key' } });
  });

  it('builds the official offer-mappings update request without retrying or leaking credentials', async () => {
    const { client, fetchImpl } = clientFor({ status: 'OK', results: [{ offerId: 'ss-ozon-1' }] });
    await client.updateOfferMappings('77', [{ offer: { offerId: 'ss-ozon-1', name: 'Товар', description: 'Описание', marketCategoryId: 10, pictures: ['https://cdn.example/a.jpg'], vendor: 'SS', barcodes: ['4601234567890'] } }]);
    const [url, init] = fetchImpl.mock.calls[0] as [URL, RequestInit];
    expect(String(url)).toBe('https://api.partner.market.yandex.ru/v2/businesses/77/offer-mappings/update?language=RU');
    expect(init).toMatchObject({ method: 'POST', headers: { 'Api-Key': 'synthetic-yandex-key', 'Content-Type': 'application/json' } });
    expect(String(init.body)).toContain('ss-ozon-1'); expect(String(init.body)).not.toContain('synthetic-yandex-key');
  });

  it('unwraps the campaign detail response', async () => {
    const { client } = clientFor({ campaign });
    await expect(client.getCampaign('123')).resolves.toMatchObject({ id: '123', business: { id: '77' } });
  });

  it('rejects a configured campaign that is not returned by the token', async () => {
    const { client } = clientFor({ campaigns: [] });
    await expect(client.test('123')).rejects.toMatchObject({ status: 404 });
  });

  it('surfaces API availability as a controlled 409 without leaking raw bodies', async () => {
    const { client } = clientFor({ campaigns: [{ ...campaign, apiAvailability: 'MANUALLY_DISABLED' }] });
    await expect(client.test('123')).rejects.toThrow('MANUALLY_DISABLED');
  });

  it('sanitizes provider errors and rejects untrusted API origins', async () => {
    const { client } = clientFor({ errors: [{ message: 'secret-token-from-provider' }] }, 401);
    await expect(client.getCampaigns()).rejects.toMatchObject({ status: 401 });
    await expect(client.getCampaigns()).rejects.not.toThrow('secret-token-from-provider');
    expect(() => new YandexMarketClient({ apiKey: 'fixture', baseUrl: 'https://evil.example' })).toThrow('地址不受信任');
  });

  it('normalizes timeout and transport failures to a bounded API error', async () => {
    const fetchImpl = vi.fn().mockRejectedValue(new Error('network secret')); const client = new YandexMarketClient({ apiKey: 'fixture', fetchImpl });
    await expect(client.getCampaigns()).rejects.toBeInstanceOf(YandexMarketApiError);
    await expect(client.getCampaigns()).rejects.not.toThrow('network secret');
  });
});
