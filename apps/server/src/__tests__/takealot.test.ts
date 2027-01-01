import Fastify from 'fastify';
import { request as httpRequest } from 'node:http';
import cookie from '@fastify/cookie';
import rateLimit from '@fastify/rate-limit';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { signLegacyExtensionToken, signToken } from '../lib/auth.js';
import { takealotRoutes } from '../routes/takealot.js';

const storage = vi.hoisted(() => ({
  session: vi.fn(),
  account: vi.fn(),
  config: vi.fn(),
}));
vi.mock('../lib/redis.js', () => ({ redis: { exists: storage.session } }));
vi.mock('../lib/prisma.js', () => ({ prisma: { user: { findUnique: storage.account }, systemConfig: { findUnique: storage.config } } }));

const account = { id: 'operator', parentId: 'tenant-a', parent: { status: 'ACTIVE' }, role: 'USER', authVersion: 0 };
const key = 'synthetic-credential';
const seller = { seller_id: 123, display_name: 'Example', account_verified: true, on_vacation: false };
const fetcher = vi.fn<typeof fetch>();
const url = '/api/takealot/preview';
const testConnection = { apiKey: key, action: 'seller' };
let app: ReturnType<typeof Fastify>;
let session: string;

beforeEach(async () => {
  vi.stubEnv('EXTENSION_AUTH_MODE', 'compat');
  vi.stubEnv('AUTH_ACCEPT_LEGACY_ACCOUNT_TOKENS', 'true');
  vi.stubEnv('ENCRYPTION_KEY', 'synthetic-test-only'.repeat(2));
  vi.stubGlobal('fetch', fetcher.mockReset());
  session = signToken({ userId: account.id, role: 'USER' });
  storage.session.mockResolvedValue(1);
  storage.account.mockResolvedValue(account);
  storage.config.mockResolvedValue(null);
  app = Fastify();
  await app.register(cookie);
  await app.register(rateLimit);
  await app.register(takealotRoutes, { prefix: '/api/takealot' });
});
afterEach(async () => {
  await app.close();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

function preview(payload: Record<string, unknown> = testConnection, token = session) {
  return app.inject({ method: 'POST', url, payload, cookies: { sserp_token: token } });
}

it('checks the live web session and shop-management role before any Takealot request', async () => {
  expect((await preview(testConnection, '')).statusCode).toBe(401);
  storage.session.mockResolvedValueOnce(0);
  expect((await preview()).statusCode).toBe(401);
  const legacy = signLegacyExtensionToken({ userId: account.id, role: 'USER' });
  expect((await preview(testConnection, legacy)).statusCode).toBe(403);
  storage.account.mockResolvedValueOnce({ ...account, role: 'STAFF' });
  expect((await preview()).statusCode).toBe(403);
  storage.account.mockResolvedValueOnce({ ...account, parent: { status: 'SUSPENDED' } });
  expect((await preview()).statusCode).toBe(403);
  expect(fetcher).not.toHaveBeenCalled();
});

it('connects once over the documented v1 seller endpoint and returns only public account fields', async () => {
  fetcher.mockResolvedValueOnce(Response.json({ ...seller, warehouses: [{ address_line_1: 'private' }], legal_name: key }));
  const result = await preview();
  expect(result.statusCode).toBe(200);
  expect(result.headers['cache-control']).toContain('no-store');
  expect(result.json().data).toEqual({ action: 'seller', seller });
  expect(fetcher).toHaveBeenCalledTimes(1);
  const [address, init] = fetcher.mock.calls[0]!;
  const request = new URL(String(address));
  expect(request.origin + request.pathname).toBe('https://marketplace-api.takealot.com/v1/seller');
  expect(request.searchParams.getAll('fields')).toEqual(['seller_id', 'display_name', 'account_verified', 'on_vacation']);
  expect(request.href).not.toContain(key);
  expect(init).toMatchObject({
    method: 'GET', redirect: 'error', credentials: 'omit',
    headers: { Accept: 'application/json', 'X-API-Key': key, 'Cache-Control': 'no-store' }, signal: expect.any(AbortSignal),
  });
  expect(init?.body).toBeUndefined();
  expect(new Headers(init?.headers).has('authorization')).toBe(false);
});

it.each([
  [401, 422, 'TAKEALOT_ACCESS_DENIED'],
  [403, 422, 'TAKEALOT_ACCESS_DENIED'],
  [429, 429, 'TAKEALOT_RATE_LIMITED'],
  [500, 502, 'TAKEALOT_UNAVAILABLE'],
  [302, 502, 'TAKEALOT_UNAVAILABLE'],
] as const)('stops after upstream HTTP %i and hides raw errors without triggering an ERP logout', async (status, expected, errorCode) => {
  fetcher.mockResolvedValueOnce(Response.json({ ...seller, message: key }, { status }));
  const result = await preview();
  expect(result.statusCode).toBe(expected);
  expect(result.json()).toMatchObject({ code: 0, errorCode });
  expect(result.body).not.toContain(key);
  expect(fetcher).toHaveBeenCalledTimes(1);
});

it('rejects query inputs, malformed JSON and oversized requests without echoing the input', async () => {
  for (const extra of [{ apiKey: '' }, { apiKey: 'a b' }, { apiKey: 'abc\r\nAuthorization: x' },
    { apiKey: 'x'.repeat(513) }, { userId: 'other' }, { shopId: 'other' }, { baseUrl: 'https://invalid.test' }]) {
    expect((await preview({ ...testConnection, ...extra })).statusCode).toBe(400);
  }
  const options = { method: 'POST', url, cookies: { sserp_token: session } } as const;
  expect((await app.inject({ ...options, url: url + '?tenant=other', payload: testConnection })).statusCode).toBe(400);
  const malformed = await app.inject({ ...options, headers: { 'content-type': 'application/json' }, payload: '{"apiKey":' + key });
  expect(malformed.statusCode).toBe(400);
  expect(malformed.body).not.toContain(key);
  expect((await preview({ ...testConnection, apiKey: 'x'.repeat(9000) })).statusCode).toBe(413);
  expect(fetcher).not.toHaveBeenCalled();
});

it('caps the declared and streamed response size, masks transport failures and rejects key echoes', async () => {
  const headers = { 'content-type': 'application/json' };
  const tooLarge = JSON.stringify({ ...seller, ignored: 'x'.repeat(512 * 1024) });
  fetcher
    .mockResolvedValueOnce(new Response(tooLarge, { headers }))
    .mockResolvedValueOnce(Response.json(seller, { headers: { 'content-length': '600000' } }))
    .mockResolvedValueOnce(Response.json({ ...seller, display_name: 'prefix-' + key }))
    .mockResolvedValueOnce(Response.json({ ...seller, seller_id: 0 }))
    .mockResolvedValueOnce(new Response('invalid ' + key, { headers }))
    .mockResolvedValueOnce(new Response(JSON.stringify(seller), { headers: { 'content-type': 'text/html' } }))
    .mockRejectedValueOnce(new Error('network ' + key));
  for (let i = 0; i < 7; i++) {
    const result = await preview();
    expect(result.statusCode).toBe(502);
    expect(result.body).not.toContain(key);
  }
  fetcher.mockRejectedValueOnce(Object.assign(new Error(key), { name: 'TimeoutError' }));
  const timeout = await preview();
  expect(timeout.statusCode).toBe(504);
  expect(timeout.body).not.toContain(key);
});

it('limits repeated ERP requests before any additional dispatch', async () => {
  fetcher.mockImplementation(async () => Response.json(seller));
  for (let i = 0; i < 12; i++) expect((await preview()).statusCode).toBe(200);
  expect((await preview()).statusCode).toBe(429);
  expect(fetcher).toHaveBeenCalledTimes(12);
});

const offer = {
  offer_id: 778, tsin_id: 31, sku: 'SKU-0007', title: 'Cable', status: 'buyable', selling_price: 399, rrp: 445,
  seller_warehouse_stock: [{ seller_warehouse_id: 11, quantity_available: 0 }],
  takealot_warehouse_stock: [{ region: 'CPT', quantity_available: 7 }],
};
const offers = { apiKey: key, action: 'offers', status: 'buyable' };

it('reads a filtered offer page with native ZAR prices and separate seller / regional stock', async () => {
  fetcher.mockResolvedValueOnce(Response.json(seller)).mockResolvedValueOnce(Response.json({
    items: [{ ...offer, image_url: 'https://invalid.test', takealot_warehouse_stock: [
      { ...offer.takealot_warehouse_stock[0], stock_on_way: 16 },
    ] }], count: 1, limit: 20,
  }));
  const result = await preview(offers);
  expect(result.statusCode).toBe(200);
  expect(result.json().data).toEqual({ seller, action: 'offers', items: [offer], count: 1, nextCursor: null });
  expect(fetcher).toHaveBeenCalledTimes(2);
  const [address, init] = fetcher.mock.calls[1]!;
  const page = new URL(String(address));
  expect(page.origin + page.pathname).toBe('https://marketplace-api.takealot.com/v1/offers');
  expect(page.searchParams.get('limit')).toBe('20');
  expect(page.searchParams.get('include_count')).toBe('true');
  expect(page.searchParams.get('status')).toBe('buyable');
  expect(page.searchParams.getAll('fields')).toEqual(['offer_id', 'tsin_id', 'sku', 'title', 'status', 'selling_price', 'rrp']);
  expect(page.searchParams.getAll('expands')).toEqual(['seller_warehouse_stock', 'takealot_warehouse_stock']);
  expect(init?.method).toBe('GET');
  expect(init?.signal).toBe(fetcher.mock.calls[0]![1]?.signal);
});

const sales = { apiKey: key, action: 'sales', from: '2026-12-02', to: '2026-12-31' };

it('requests an inclusive SAST sales range and returns line items without customer or fee data', async () => {
  const sale = {
    order_id: 99, order_item_id: 108, order_date: '2026-12-02T00:10:00+02:00', sale_status: 'Preparing for Customer',
    offer_id: 778, sku: 'SKU-0007', quantity: 3, selling_price: 399, stock_source_region: 'JHB',
  };
  fetcher.mockResolvedValueOnce(Response.json(seller)).mockResolvedValueOnce(Response.json({
    items: [{ ...sale, customer: 'private', total_fees: 18.5 }],
  }));
  const result = await preview(sales);
  expect(result.statusCode).toBe(200);
  expect(result.json().data).toEqual({ seller, action: 'sales', items: [sale], count: null, nextCursor: null });
  const page = new URL(String(fetcher.mock.calls[1]![0]));
  expect(page.origin + page.pathname).toBe('https://marketplace-api.takealot.com/v1/sales');
  expect(page.searchParams.get('order_date__gte')).toBe('2026-12-02');
  expect(page.searchParams.get('order_date__lte')).toBe('2026-12-31');
  expect(page.searchParams.getAll('fields')).toEqual(Object.keys(sale));
  expect(page.searchParams.has('expands')).toBe(false);
  expect(page.searchParams.get('limit')).toBe('20');
});

it('rejects non-calendar dates, reversed dates, ranges over 30 inclusive days, and mixed filters before dispatch', async () => {
  for (const payload of [
    { ...sales, from: '2026-02-29' }, { ...sales, from: '2026-12-01' }, { ...sales, to: '2026-12-01' },
    { ...sales, status: 'buyable' }, { ...offers, status: 'other' }, { ...offers, limit: 2000 },
    { ...offers, continuation_token: 'untrusted' }, { ...offers, action: 'delete' },
  ]) {
    expect((await preview(payload)).statusCode).toBe(400);
  }
  expect(fetcher).not.toHaveBeenCalled();
});

it('continues offers with an opaque cursor restricted to this session, tenant, seller, key and filter', async () => {
  const next = 'page+/=2';
  fetcher.mockResolvedValueOnce(Response.json(seller)).mockResolvedValueOnce(Response.json({
    items: [offer], count: 40, continuation_token: next,
  }));
  const first = await preview(offers);
  const { nextCursor } = first.json().data;
  expect(nextCursor).toEqual(expect.any(String));
  expect(first.body).not.toContain(next);
  expect(first.body).not.toContain(key);
  const second = { ...offers, cursor: nextCursor };
  for (const change of [{ status: 'not_buyable' }, { apiKey: 'different' }, { cursor: 'fake' }]) {
    expect((await preview({ ...second, ...change })).statusCode).toBe(400);
  }
  storage.account.mockResolvedValueOnce({ ...account, parentId: 'tenant-b' });
  expect((await preview(second)).statusCode).toBe(400);
  const newSession = signToken({ userId: account.id, role: 'USER' }, '2h');
  expect((await preview(second, newSession)).statusCode).toBe(400);
  expect(fetcher).toHaveBeenCalledTimes(2);

  fetcher.mockResolvedValueOnce(Response.json({ ...seller, seller_id: 124 }));
  expect((await preview(second)).statusCode).toBe(400);
  expect(fetcher).toHaveBeenCalledTimes(3);

  fetcher.mockResolvedValueOnce(Response.json(seller)).mockResolvedValueOnce(Response.json({ items: [] }));
  expect((await preview(second)).json().data).toEqual({ action: 'offers', seller, items: [], count: null, nextCursor: null });
  const page = new URL(String(fetcher.mock.calls[4]![0]));
  expect(page.searchParams.get('continuation_token')).toBe(next);
  expect(page.searchParams.get('status')).toBe('buyable');
});

it('stops on a repeated sales cursor and refuses a changed interval or expired page', async () => {
  const page = { items: [], continuation_token: 'fixture-page' };
  fetcher.mockResolvedValueOnce(Response.json(seller)).mockResolvedValueOnce(Response.json(page));
  const result = await preview(sales);
  const next = { ...sales, cursor: result.json().data.nextCursor };
  expect((await preview({ ...next, to: '2026-12-30' })).statusCode).toBe(400);
  expect(fetcher).toHaveBeenCalledTimes(2);

  fetcher.mockResolvedValueOnce(Response.json(seller)).mockResolvedValueOnce(Response.json(page));
  expect((await preview(next)).statusCode).toBe(502);
  const now = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 11 * 60_000);
  try {
    expect((await preview(next)).statusCode).toBe(400);
    expect(fetcher).toHaveBeenCalledTimes(4);
  } finally { now.mockRestore(); }
});

it.each([
  { items: [null] },
  { items: [{ ...offer, title: 'prefix ' + key }] },
  { items: [{ ...offer, selling_price: 1.99 }] },
  { items: [{ ...offer, offer_id: Number.MAX_SAFE_INTEGER + 2 }] },
  { items: Array.from({ length: 21 }, () => offer) },
  { items: [], continuation_token: key },
  { items: [], continuation_token: 'x'.repeat(2049) },
  { message: 'not an offer page' },
])('fails closed on malformed pages or reflected credentials %#', async page => {
  fetcher.mockResolvedValueOnce(Response.json(seller)).mockResolvedValueOnce(Response.json(page));
  const response = await preview(offers);
  expect(response.statusCode).toBe(502);
  expect(response.body).not.toContain(key);
});

it('rejects an invalid sales timezone before the browser formats the date', async () => {
  fetcher.mockResolvedValueOnce(Response.json(seller)).mockResolvedValueOnce(Response.json({
    items: [{ order_id: 12, order_item_id: 123, order_date: '2026-12-29T01:00:00+99:90' }],
  }));
  expect((await preview(sales)).statusCode).toBe(502);
});

const catalogue = { apiKey: key, action: 'catalog', status: 'buyable' };
it('collects a bounded catalogue batch by following official cursors without persisting credentials or rows', async () => {
  fetcher.mockResolvedValueOnce(Response.json(seller));
  for (let i = 0; i < 5; i++) {
    fetcher.mockResolvedValueOnce(Response.json({
      items: [{ ...offer, offer_id: 778 + i, updated_at: '2026-12-30T10:00:00+02:00' }],
      count: 9, continuation_token: 'native-' + (i + 1),
    }));
  }
  const result = await preview(catalogue);
  expect(result.statusCode).toBe(200);
  expect(result.json().data).toMatchObject({ action: 'catalog', seller, count: 9, pagesRead: 5, nextCursor: expect.any(String) });
  expect(result.json().data.items.map((row: typeof offer) => row.offer_id)).toEqual([778, 779, 780, 781, 782]);
  expect(result.body).not.toContain('native-5');
  expect(fetcher).toHaveBeenCalledTimes(6);
  const lists = fetcher.mock.calls.slice(1).map(([address]) => new URL(String(address)));
  expect(lists.map(url => url.pathname)).toEqual(Array(5).fill('/v1/offers'));
  expect(lists.map(url => url.searchParams.get('continuation_token'))).toEqual([null, 'native-1', 'native-2', 'native-3', 'native-4']);
  expect(lists[0]!.searchParams.get('order_by')).toBe('offer_id');
  expect(lists[0]!.searchParams.getAll('fields')).toContain('updated_at');
  expect(lists[0]!.searchParams.get('status')).toBe('buyable');
  expect(lists[1]!.searchParams.has('include_count')).toBe(false);
});

it('reads seller warehouses and reconciles exact offer stock without returning addresses or treating unknown quantities as zero', async () => {
  fetcher.mockResolvedValueOnce(Response.json({
    ...seller, leadtime_enabled: true, warehouses: [
      { seller_warehouse_id: 11, name: 'Cape Depot', region: 'CPT', address_line_1: 'private' },
      { seller_warehouse_id: 12, name: 'North Depot', region: 'JHB', city: 'private' },
    ],
  })).mockResolvedValueOnce(Response.json({
    ...offer, takealot_warehouse_stock: [{ region: 'CPT', quantity_available: 7, stock_on_way: 4, stock_in_receiving: 0 }],
    replenishment_blocks: [{ region: 'CPT', status: 'Limited', replenishment_limit: 5, explanation: 'not returned' }],
  }));
  const result = await preview({ apiKey: key, action: 'warehouse', offerId: 778 });
  expect(result.statusCode).toBe(200);
  expect(result.json().data).toMatchObject({
    action: 'warehouse', seller, leadtimeEnabled: true, offer: { offer_id: 778, takealot_warehouse_stock: [{ stock_on_way: 4, stock_in_receiving: 0 }] },
    warehouses: [
      { seller_warehouse_id: 11, name: 'Cape Depot', region: 'CPT', quantity: 0 },
      { seller_warehouse_id: 12, name: 'North Depot', region: 'JHB', quantity: null },
    ],
    unlistedStockWarehouseIds: [],
  });
  expect(result.body).not.toMatch(/private|not returned/);
  const [identity, detail] = fetcher.mock.calls.map(([addr]) => new URL(String(addr)));
  expect(identity?.searchParams.get('expands')).toBe('warehouses');
  expect(detail?.pathname).toBe('/v1/offers/778');
  expect(detail?.searchParams.getAll('expands')).toEqual(['seller_warehouse_stock','takealot_warehouse_stock','replenishment_blocks']);
});

const stockCheck = { apiKey: key, action: 'stock-check', sellerId: 123, offerId: 778, warehouseId: 11, expected: 0, target: 25 };
const sellerWarehouse = { ...seller, leadtime_enabled: true, warehouses: [{ seller_warehouse_id: 11, name: 'Cape Depot', region: 'CPT' }] };

it('preflights a seller warehouse update with the official PATCH shape using only GET', async () => {
  fetcher.mockResolvedValueOnce(Response.json(sellerWarehouse)).mockResolvedValueOnce(Response.json(offer));
  const response = await preview(stockCheck);
  expect(response.statusCode).toBe(200);
  expect(response.json().data).toMatchObject({
    action: 'stock-check', seller, offerId: 778, warehouseId: 11, current: 0, target: 25, difference: 25,
    request: { method: 'PATCH', path: '/v1/offers/778', body: { seller_warehouse_stock: [
      { seller_warehouse_id: 11, quantity_available: 25 },
    ] } }, dispatched: false,
  });
  expect(response.body).not.toContain(key);
  expect(fetcher.mock.calls.map(([, init]) => init?.method)).toEqual(['GET', 'GET']);
});

it('rejects list drift before returning a catalogue export, and stops on a platform limit without retries', async () => {
  fetcher.mockResolvedValueOnce(Response.json(seller))
    .mockResolvedValueOnce(Response.json({ items: [offer], continuation_token: 'next-1' }))
    .mockResolvedValueOnce(Response.json({ items: [offer], continuation_token: 'next-2' }));
  const drift = await preview(catalogue);
  expect(drift.statusCode).toBe(502);
  expect(drift.json().data).toBeUndefined();
  expect(fetcher).toHaveBeenCalledTimes(3);
  fetcher.mockResolvedValueOnce(Response.json(seller))
    .mockResolvedValueOnce(Response.json({ items: [offer], continuation_token: 'next-1' }))
    .mockResolvedValueOnce(Response.json({ message: key }, { status: 429 }));
  const limited = await preview(catalogue);
  expect(limited.statusCode).toBe(429);
  expect(limited.json().data).toBeUndefined();
  expect(limited.body).not.toContain(key);
  expect(fetcher).toHaveBeenCalledTimes(6);
});

it('returns an official fulfilment task page with documented type and sent/cancelled filters', async () => {
  const shipment = {
    shipment_id: 71, reference: 'PO-88', purchase_order_number: 88, shipment_type: 'customer_order',
    shipped: false, cancelled: false, destination_region: 'CPT', destination_facility_id: 4, due_date: '2027-01-12',
  };
  fetcher.mockResolvedValueOnce(Response.json(seller)).mockResolvedValueOnce(Response.json({ items: [shipment], count: 20, continuation_token: 'ship-page' }));
  const response = await preview({ action: 'shipments', apiKey: key, shipmentType: 'customer_order', state: 'pending' });
  expect(response.statusCode).toBe(200);
  expect(response.json().data).toEqual({ action: 'shipments', seller, items: [shipment], count: 20, nextCursor: expect.any(String) });
  const address = new URL(String(fetcher.mock.calls[1]![0]));
  expect(address.pathname).toBe('/v1/shipments');
  expect(address.searchParams.get('shipment_type__in')).toBe('customer_order');
  expect(address.searchParams.get('shipped')).toBe('false');
  expect(address.searchParams.get('cancelled')).toBe('false');
  expect(address.searchParams.has('expands')).toBe(false);
});

it('looks up a fulfilment task by ID with a fresh expected seller, booking and PO item quantities only', async () => {
  const input = { action: 'shipment-detail', apiKey: key, sellerId: 123, shipmentId: 71 };
  const item = { shipment_item_id: 20, offer_id: 778, shipment_item_type: 'replenishment', cancelled: false,
    quantity_required: 10, quantity_sending: 9, purchase_order_quantity_received: 7, purchase_order_quantity_damaged: 2 };
  const booking = { booking_id: 22, booking_start_date: '2026-12-30T14:00:00+02:00', booking_status: 'created' };
  fetcher.mockResolvedValueOnce(Response.json({ ...seller, seller_id: 124 }));
  expect((await preview(input)).statusCode).toBe(409);
  expect(fetcher).toHaveBeenCalledTimes(1);
  fetcher.mockResolvedValueOnce(Response.json(seller)).mockResolvedValueOnce(Response.json({
    shipment_id: 71, shipment_type: 'mixed', booking: { ...booking, buyer: 'private' }, shipment_items: [{ ...item, tracking_note: 'private' }],
  }));
  const response = await preview(input);
  expect(response.statusCode).toBe(200);
  expect(response.json().data).toEqual({ action: 'shipment-detail', seller, shipment: { shipment_id: 71, shipment_type: 'mixed', booking, shipment_items: [item] } });
  expect(response.body).not.toContain('private');
  const address = new URL(String(fetcher.mock.calls[2]![0]));
  expect(address.pathname).toBe('/v1/shipments/71');
  expect(address.searchParams.getAll('expands')).toEqual(['shipment_items','booking']);
  expect(fetcher.mock.calls.every(([, init]) => init?.method === 'GET')).toBe(true);
});

it('filters sales by official order ID and source region without turning it into a shipment lookup', async () => {
  fetcher.mockResolvedValueOnce(Response.json(seller)).mockResolvedValueOnce(Response.json({ items: [] }));
  const response = await preview({ ...sales, orderId: 107, stockSourceRegion: 'DBN' });
  expect(response.statusCode).toBe(200);
  const address = new URL(String(fetcher.mock.calls[1]![0]));
  expect(address.pathname).toBe('/v1/sales');
  expect(address.searchParams.get('order_id')).toBe('107');
  expect(address.searchParams.get('stock_source_region')).toBe('DBN');
});

it('checks batch export entitlement before querying Takealot and neutralizes spreadsheet cells', async () => {
  storage.config.mockRejectedValueOnce(new Error('config unavailable'));
  const body = { ...catalogue, exportCsv: true };
  expect((await preview(body)).statusCode).toBe(503);
  expect(fetcher).not.toHaveBeenCalled();
  fetcher.mockResolvedValueOnce(Response.json(seller))
    .mockResolvedValueOnce(Response.json({ items: [{ ...offer, sku: '00124', title: '   =SUM("X",2)' }], continuation_token: 'next' }))
    .mockResolvedValueOnce(Response.json({ items: [{ ...offer, offer_id: 780, sku: '@injected', title: 'Cable, "A"' }] }));
  const response = await preview(body);
  expect(response.statusCode).toBe(200);
  const data = response.json().data;
  expect(data.csv).toContain('"seller_id","offer_id"');
  expect(data.csv).toContain('"123","778"');
  expect(data.csv).toContain("'00124");
  expect(data.csv).toContain("'   =SUM");
  expect(data.csv).toContain("'@injected");
  expect(data.csv).toContain('"Cable, ""A"""');
  expect(data.csv).not.toContain(key);
  expect(data.csv.split('\r\n')).toHaveLength(3);
  expect(data.pagesRead).toBe(2);
});

it.each([
  [{ ...sellerWarehouse, seller_id: 7 }, offer, 409, 'TAKEALOT_SELLER_MISMATCH', 1],
  [sellerWarehouse, { ...offer, offer_id: 87 }, 502, 'TAKEALOT_INVALID_RESPONSE', 2],
  [sellerWarehouse, { ...offer, seller_warehouse_stock: [{ seller_warehouse_id: 11, quantity_available: 1 }] }, 409, 'TAKEALOT_STOCK_CHANGED', 2],
  [sellerWarehouse, { ...offer, seller_warehouse_stock: [{ seller_warehouse_id: 11, quantity_available: null }] }, 422, 'TAKEALOT_STOCK_UNAVAILABLE', 2],
  [{ ...sellerWarehouse, warehouses: [] }, offer, 422, 'TAKEALOT_STOCK_UNAVAILABLE', 2],
  [{ ...sellerWarehouse, leadtime_enabled: false }, offer, 422, 'TAKEALOT_STOCK_UNAVAILABLE', 2],
  [{ ...sellerWarehouse, on_vacation: true }, offer, 422, 'TAKEALOT_STOCK_UNAVAILABLE', 2],
  [{ seller_id: sellerWarehouse.seller_id, on_vacation: undefined, leadtime_enabled: true,
     warehouses: sellerWarehouse.warehouses }, offer, 422, 'TAKEALOT_STOCK_UNAVAILABLE', 2],
  [sellerWarehouse, { ...offer, status: 'disabled_by_takealot' }, 422, 'TAKEALOT_STOCK_UNAVAILABLE', 2],
] as const)('rejects a stale or ineligible stock adjustment %# with no generated patch', async (identity, item, status, errorCode, calls) => {
  fetcher.mockResolvedValueOnce(Response.json(identity)).mockResolvedValueOnce(Response.json(item));
  const response = await preview(stockCheck);
  expect(response.statusCode).toBe(status);
  expect(response.json()).toMatchObject({ code: 0, errorCode });
  expect(response.json().data).toBeUndefined();
  expect(fetcher).toHaveBeenCalledTimes(calls);
  expect(fetcher.mock.calls.every(([, init]) => init?.method === 'GET')).toBe(true);
});

it('does not generate a request for a no-op or accept prohibited stock input', async () => {
  for (const payload of [
    { ...stockCheck, target: -1 }, { ...stockCheck, target: 1.5 }, { ...stockCheck, target: 2_147_483_648 },
    { ...stockCheck, origin: 'https://elsewhere.invalid' }, { ...stockCheck, action: 'update-stock' },
    { ...stockCheck, takealot_warehouse_stock: [{ region: 'CPT', quantity_available: 4 }] },
  ]) {
    expect((await preview(payload)).statusCode).toBe(400);
  }
  expect(fetcher).not.toHaveBeenCalled();
  fetcher.mockResolvedValueOnce(Response.json(sellerWarehouse)).mockResolvedValueOnce(Response.json(offer));
  expect((await preview({ ...stockCheck, target: 0 })).json().data).toMatchObject({ request: null, difference: 0, dispatched: false });
});

it('stops a multi-page read when the browser closes its HTTP request', async () => {
  let notifyStarted!: () => void;
  const started = new Promise<void>(resolve => { notifyStarted = resolve; });
  let upstreamSignal: AbortSignal | null | undefined;
  fetcher.mockResolvedValueOnce(Response.json(seller));
  fetcher.mockImplementationOnce(async (_, options) => {
    upstreamSignal = options?.signal;
    notifyStarted();
    await new Promise(resolve => setTimeout(resolve, 70));
    return Response.json({ items: [offer], continuation_token: 'extra-page' });
  });
  const base = await app.listen({ host: '127.0.0.1', port: 0 });
  const payload = JSON.stringify(catalogue);
  const request = httpRequest(new URL(url, base), {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(payload), cookie: `sserp_token=${session}` },
  });
  request.on('error', () => {});
  request.end(payload);
  try {
    await started;
    request.destroy();
    await vi.waitFor(() => { expect(upstreamSignal?.aborted).toBe(true); });
    await new Promise(resolve => setTimeout(resolve, 80));
    expect(fetcher).toHaveBeenCalledTimes(2);
  } finally {
    request.destroy();
  }
});
