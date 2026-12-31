import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { resolveMarketReadSource } from '../services/market-read-source.js';
import { previewTakealot } from '../services/takealot.js';

const apiKey = 'synthetic-takealot-test';
const sellerId = 9791;
const offerId = 987;
const catalog = { action: 'catalog', apiKey, sellerId } as const;
const warehouse = { action: 'warehouse', apiKey, sellerId, offerId } as const;
const seller = { seller_id: sellerId, display_name: 'Not for storage' };
const http = vi.fn<typeof fetch>();

beforeEach(() => {
  vi.stubGlobal('fetch', http.mockReset());
  vi.stubEnv('ENCRYPTION_KEY', 'synthetic-test-only'.repeat(2));
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

it.each([catalog, warehouse])('checks the configured seller before $action', async ({ sellerId, ...input }) => {
  http.mockResolvedValueOnce(Response.json({ seller_id: sellerId + 1 }));
  await expect(previewTakealot(input, { owner: 'a', actor: 'a', session: 'local' },
    new AbortController().signal, sellerId)).rejects.toMatchObject({ code: 'TAKEALOT_SELLER_MISMATCH' });
  expect(http).toHaveBeenCalledTimes(1);
  expect(new URL(String(http.mock.calls[0]![0])).pathname).toBe('/v1/seller');
});

it.each([
  { ...catalog, status: 'available' },
  { ...catalog, apiKey: 'test\nkey' },
  { ...warehouse, offerId: '123' },
  { ...warehouse, sellerId: 0 },
  { ...catalog, cursor: 'foreign' },
  { ...catalog, endpoint: 'https://example.invalid' },
])('rejects unsupported local profile fields before any requests', async input => {
  await expect(resolveMarketReadSource('a', input)).rejects.toMatchObject({ code: 'invalid' });
  expect(http).not.toHaveBeenCalled();
});

it('binds every snapshot to seller, local account, credential and selection', async () => {
  const original = await resolveMarketReadSource('a', catalog);
  expect((await resolveMarketReadSource('a', { sellerId, apiKey, action: 'catalog' })).binding).toBe(original.binding);
  for (const variant of [
    await resolveMarketReadSource('b', catalog),
    await resolveMarketReadSource('a', { ...catalog, apiKey: 'another-token' }),
    await resolveMarketReadSource('a', { ...catalog, sellerId: sellerId + 1 }),
    await resolveMarketReadSource('a', { ...catalog, status: 'buyable' }),
    await resolveMarketReadSource('a', warehouse),
  ]) expect(variant.binding).not.toBe(original.binding);
  expect(JSON.stringify(original)).not.toContain(apiKey);
  expect(http).not.toHaveBeenCalled();
});

it('reads the first five pages only, keeps full rand prices, and stores a small safe projection', async () => {
  http.mockResolvedValueOnce(Response.json(seller));
  for (let p = 0; p < 5; p++) {
    http.mockResolvedValueOnce(Response.json({
      ...(p === 0 ? { count: 125 } : {}), continuation_token: 'platform-cursor-' + p,
      items: Array.from({ length: 20 }, (_, i) => ({
        offer_id: 20 * p + i + 1, title: 'Example item', sku: 'SKU-' + i,
        selling_price: i === 0 ? 0 : i === 1 ? null : 345,
        title_locale: 'private metadata', status: 'buyable', rrp: 399,
        seller_warehouse_stock: [{ seller_warehouse_id: 93, quantity_available: 800 }],
      })),
    }));
  }
  const source = await resolveMarketReadSource('a', { ...catalog, status: 'buyable' });
  const result = await source.read();
  expect(result.rows).toHaveLength(100);
  expect(result.hasMore).toBe(true);
  expect(result.rows[0]).toEqual({ key: '1', title: 'Example item', sellerSku: 'SKU-0', price: 0, currency: 'ZAR', state: 'buyable' });
  expect(result.rows[1]?.price).toBeNull();
  expect(result.rows[2]?.price).toBe(345);
  expect(result.rows.at(-1)?.key).toBe('100');
  expect(JSON.stringify(result)).not.toMatch(/platform-cursor|synthetic-takealot-test|private metadata|800|Not for storage/);
  expect(http).toHaveBeenCalledTimes(6);
  http.mock.calls.slice(1).forEach(([address, init], p) => {
    const url = new URL(String(address));
    expect(url.origin + url.pathname).toBe('https://marketplace-api.takealot.com/v1/offers');
    expect(url.searchParams.get('limit')).toBe('20');
    expect(url.searchParams.get('status')).toBe('buyable');
    expect(url.searchParams.get('order_by')).toBe('offer_id');
    expect(url.searchParams.get('include_count')).toBe(p === 0 ? 'true' : null);
    expect(url.searchParams.get('continuation_token')).toBe(p === 0 ? null : 'platform-cursor-' + (p - 1));
    expect(init?.method).toBe('GET');
  });
});

it.each([[0, false], [9, true]] as const)('distinguishes a truly empty catalog from missing results when count is %i', async (count, hasMore) => {
  http.mockResolvedValueOnce(Response.json(seller))
    .mockResolvedValueOnce(Response.json({ count, items: [] }));
  expect(await (await resolveMarketReadSource('a', catalog)).read()).toEqual({ rows: [], hasMore });
});

it('preserves zero and flags negative availability without combining stock sources', async () => {
  http.mockResolvedValueOnce(Response.json({ ...seller, warehouses: [
    { seller_warehouse_id: 7, name: 'Not for storage' },
    { seller_warehouse_id: 8 }, { seller_warehouse_id: 9 },
  ] }))
    .mockResolvedValueOnce(Response.json({ offer_id: offerId, seller_warehouse_stock: [
      { seller_warehouse_id: 7, quantity_available: 0 },
      { seller_warehouse_id: 9, quantity_available: -3 },
    ], takealot_warehouse_stock: [
      { region: 'CPT', quantity_available: 50, stock_on_way: 17 },
      { region: 'JHB', quantity_available: -3 },
    ] }));
  const result = await (await resolveMarketReadSource('a', warehouse)).read();
  expect(result).toEqual({
    hasMore: true,
    rows: [
      { key: '987/seller/7', warehouse: '卖家仓 7', stock: 0 },
      { key: '987/seller/8', warehouse: '卖家仓 8', stock: null },
      { key: '987/seller/9', warehouse: '卖家仓 9', stock: null, state: '平台返回负库存' },
      { key: '987/takealot/CPT', warehouse: 'Takealot 区域 CPT', stock: 50 },
      { key: '987/takealot/JHB', warehouse: 'Takealot 区域 JHB', stock: null, state: '平台返回负库存' },
    ],
  });
  expect(http).toHaveBeenCalledTimes(2);
  expect(new URL(String(http.mock.calls[1]![0])).pathname).toBe('/v1/offers/987');
});

it('does not publish stock from an undeclared seller warehouse or assume missing regional data is zero', async () => {
  http.mockResolvedValueOnce(Response.json({ ...seller, warehouses: [] }))
    .mockResolvedValueOnce(Response.json({ offer_id: offerId, seller_warehouse_stock: [
      { seller_warehouse_id: 91, quantity_available: 800 },
    ] }));
  expect(await (await resolveMarketReadSource('a', warehouse)).read()).toEqual({ hasMore: true, rows: [] });
});

it('rejects duplicate Takealot regions instead of returning conflicting inventory keys', async () => {
  http.mockResolvedValueOnce(Response.json({ ...seller, warehouses: [] }))
    .mockResolvedValueOnce(Response.json({ offer_id: offerId, takealot_warehouse_stock: [
      { region: 'CPT', quantity_available: 10 }, { region: 'CPT', quantity_available: 11 },
    ] }));
  await expect((await resolveMarketReadSource('a', warehouse)).read()).rejects.toMatchObject({ code: 'invalid-response' });
});

it.each([[401, 'unauthorized'], [403, 'unauthorized'], [404, 'unavailable'], [429, 'limited'], [503, 'unavailable']])(
  'reduces an upstream HTTP %s to a safe category before preserving the previous snapshot',
  async (status, code) => {
    http.mockResolvedValueOnce(Response.json(seller))
      .mockResolvedValueOnce(new Response('should-not-leak-secret', { status }));
    await expect((await resolveMarketReadSource('a', catalog)).read()).rejects.toMatchObject({ code, message: code });
    expect(http).toHaveBeenCalledTimes(2);
  },
);

it('classifies seller mismatch as a permission failure before fetching any offer', async () => {
  http.mockResolvedValueOnce(Response.json({ seller_id: sellerId + 1 }));
  await expect((await resolveMarketReadSource('a', warehouse)).read()).rejects.toMatchObject({ code: 'unauthorized' });
  expect(http).toHaveBeenCalledTimes(1);
});

it('rejects a repeat pagination token without publishing the pages already read', async () => {
  http.mockResolvedValueOnce(Response.json(seller))
    .mockResolvedValueOnce(Response.json({ items: [{ offer_id: 1 }], continuation_token: 'same' }))
    .mockResolvedValueOnce(Response.json({ items: [{ offer_id: 2 }], continuation_token: 'same' }));
  await expect((await resolveMarketReadSource('a', catalog)).read()).rejects.toMatchObject({ code: 'invalid-response' });
  expect(http).toHaveBeenCalledTimes(3);
});

it('maps malformed JSON and API key echoes to invalid response without publishing data', async () => {
  http.mockResolvedValueOnce(Response.json(seller))
    .mockResolvedValueOnce(new Response('{private', { headers: { 'content-type': 'application/json' } }))
    .mockResolvedValueOnce(Response.json(seller))
    .mockResolvedValueOnce(Response.json({ items: [{ offer_id: 5, sku: apiKey }] }));
  const source = await resolveMarketReadSource('a', catalog);
  for (let i = 0; i < 2; i++) {
    await expect(source.read()).rejects.toMatchObject({ code: 'invalid-response', message: 'invalid-response' });
  }
});
