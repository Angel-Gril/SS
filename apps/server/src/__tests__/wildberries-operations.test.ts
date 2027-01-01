import Fastify from 'fastify';
import sharp from 'sharp';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const deps = vi.hoisted(() => ({
  fetch: vi.fn<typeof fetch>(),
  user: { userId: 'tenant-a', effectiveUserId: 'tenant-a', actorUserId: 'actor-a', role: 'USER', tokenUse: 'account_session' },
  redisDisabled: false,
  values: new Map<string, string>(),
  set: vi.fn(),
  get: vi.fn(),
  eval: vi.fn(),
}));

vi.mock('../lib/auth.js', () => ({ authenticate: async (r: { user: unknown }) => { r.user = deps.user; } }));
vi.mock('../lib/redis.js', () => ({
  redis: { set: deps.set, get: deps.get, eval: deps.eval },
  get redisDisabled() { return deps.redisDisabled; },
}));

// Exercise the real transport and state code without waiting between fake HTTP responses.
vi.mock('node:timers/promises', () => ({ setTimeout: async () => undefined }));

const expiry = Math.floor(Date.now() / 1000) + 600;
const orderTime = '2026-12-06T11:17:00Z';
const tinyPng = await sharp({ create: { width: 580, height: 400, channels: 3, background: 'white' } }).png().toBuffer();
function sample(live = false, scope = 2 ** 30 + 2 ** 3 + 2 ** 4, sid = '00000000-0000-4000-8000-000000000001') {
  const claims = { sid, exp: expiry, acc: live ? 1 : 2, t: !live, s: scope };
  return ['synthetic', Buffer.from(JSON.stringify(claims)).toString('base64url'), 'synthetic'].join('.');
}
const card = (id = 42, price = 1200) => ({
  nmID: id, vendorCode: 'sku', currencyIsoCode4217: 'RUB', discount: 10, clubDiscount: 5,
  editableSizePrice: false, sizes: [{ sizeID: 23, price, discountedPrice: price * .9, techSizeName: 'XL' }],
});
const prices = (...rows: ReturnType<typeof card>[]) => Response.json({ data: { listGoods: rows }, error: false });
const warehouses = (rows = [{ id: 12, name: 'fixture', deliveryType: 1, isProcessing: false, isDeleting: false }]) => Response.json(rows);
const stocks = (amount: number, chrtId = 23) => Response.json({ stocks: [{ chrtId, amount }] });
const status = (supplierStatus = 'confirm') => Response.json({ orders: [{ id: 18, supplierStatus, wbStatus: 'waiting' }] });
const orders = (border = 0, id = 18) => Response.json({
  next: 0, orders: [{ id, warehouseId: 12, nmId: 42, article: 'sku', createdAt: orderTime, deliveryType: 'fbs', crossBorderType: border }],
});
const sticker = (file: Buffer, id = 18) => Response.json({ stickers: [{ orderId: id, file: file.toString('base64'), barcode: 'secret' }] });
const readyPdf = () => Buffer.from('%PDF-1.4\nfixture\n%%EOF\n');
let app: ReturnType<typeof Fastify>;
async function send(operation: string, args: Record<string, unknown> = {}, options: { live?: boolean; token?: string } = {}) {
  return app.inject({
    method: 'POST', url: '/api/wildberries/preview',
    payload: { operation, region: 'cn', environment: options.live ? 'live' : 'sandbox', token: options.token ?? sample(options.live), ...args },
  });
}
const call = (idx: number) => {
  const [target, init] = deps.fetch.mock.calls[idx]!;
  return { url: String(target), method: init?.method, body: init?.body ? JSON.parse(String(init.body)) : undefined };
};
const stockChange = { warehouseId: 12, chrtId: 23, expectedAmount: 2, amount: 7 };
const priceChange = { nmId: 42, expectedPrice: 1200, expectedDiscount: 10, currency: 'RUB', price: 1300 };
function previewStock() { return send('preview-stock-change', stockChange); }
async function plannedStock() {
  deps.fetch.mockResolvedValueOnce(warehouses()).mockResolvedValueOnce(stocks(2));
  return (await previewStock()).json().data.changeId as string;
}

beforeEach(async () => {
  deps.user.effectiveUserId = 'tenant-a';
  deps.user.actorUserId = 'actor-a';
  deps.user.tokenUse = 'account_session';
  deps.redisDisabled = false;
  deps.values.clear();
  deps.fetch.mockReset();
  deps.set.mockReset().mockImplementation(async (key, value, ...options) => {
    if (key.startsWith('wb-preview:')) return 'OK';
    if (options.includes('NX') && deps.values.has(key)) return null;
    deps.values.set(key, value);
    return 'OK';
  });
  deps.get.mockReset().mockImplementation(async key => deps.values.get(key) ?? null);
  deps.eval.mockReset().mockImplementation(async (_script, _count, key: string, owner: string) => {
    if (deps.values.get(key) !== owner) return 0;
    deps.values.delete(key);
    return 1;
  });
  vi.stubGlobal('fetch', deps.fetch);
  vi.stubEnv('WB_ENABLE_SANDBOX_WRITES', '1');
  vi.stubEnv('RUNTIME_MODE', 'local');
  app = Fastify();
  const { wildberriesRoutes } = await import('../routes/wildberries.js');
  await app.register(wildberriesRoutes, { prefix: '/api/wildberries' });
});
afterEach(async () => {
  await app.close();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

it('reads current prices by offset or original WB ID and enforces the restricted Base category quota', async () => {
  deps.fetch.mockResolvedValueOnce(prices(card())).mockResolvedValueOnce(prices(card()));
  const first = await send('prices', {}, { live: true });
  expect(first.statusCode).toBe(200);
  expect(first.json().data).toMatchObject({ kind: 'prices', next: { offset: 20 }, rows: [card()] });
  expect(call(0)).toMatchObject({ method: 'GET', url: 'https://discounts-prices-api.wildberries.cn/api/v2/list/goods/filter?limit=20&offset=0' });
  expect(deps.set).toHaveBeenCalledWith(expect.stringContaining('Prices and Discounts'), '1', 'PX', 900_000, 'NX');
  const second = await send('prices', { nmId: 42 });
  expect(second.json().data.next).toBeNull();
  expect(call(1).url).toEqual('https://discounts-prices-api-sandbox.wildberries.cn/api/v2/list/goods/filter?limit=20&offset=0&filterNmID=42');
  expect((await send('prices', {}, { live: true, token: sample(true, 2 ** 30 + 2 ** 4) })).statusCode).toBe(400);
  expect(deps.fetch).toHaveBeenCalledTimes(2);
});

it('uses a scoped recent live price for preview without spending another restricted WB request', async () => {
  const liveToken = sample(true);
  deps.fetch.mockResolvedValueOnce(prices(card()));
  expect((await send('prices', { nmId: 42 }, { live: true, token: liveToken })).statusCode).toBe(200);
  const preview = await send('preview-price-change', priceChange, { live: true, token: liveToken });
  expect(preview.json().data).toMatchObject({ kind: 'change-preview', changeId: null, note: expect.stringContaining('最近一次') });
  expect(deps.fetch).toHaveBeenCalledTimes(1);
  expect(JSON.stringify([...deps.values])).not.toContain(liveToken);
  deps.user.effectiveUserId = 'tenant-b';
  deps.fetch.mockResolvedValueOnce(prices(card(42, 1100)));
  expect((await send('preview-price-change', priceChange, { live: true, token: liveToken })).statusCode).toBe(409);
  expect(deps.fetch).toHaveBeenCalledTimes(2);
});

it('returns seller warehouses, reads sizing stock IDs, and distinguishes zero from a missing entry', async () => {
  deps.fetch.mockResolvedValueOnce(warehouses()).mockResolvedValueOnce(stocks(0));
  expect((await send('warehouses')).json().data.rows[0]).toMatchObject({ id: 12, name: 'fixture' });
  const response = await send('stocks', { warehouseId: 12, chrtIds: [23, 24] });
  expect(response.json().data.rows).toEqual([{ chrtId: 23, amount: 0 }, { chrtId: 24, amount: null }]);
  expect(call(1)).toEqual({ url: 'https://marketplace-api-sandbox.wildberries.cn/api/v3/stocks/12', method: 'POST', body: { chrtIds: [23, 24] } });
  expect((await send('stocks', { warehouseId: 12, chrtIds: [23, 23] })).statusCode).toBe(400);
});

it('continues price pagination beyond the former 100,000 offset instead of silently completing', async () => {
  const rows = Array.from({ length: 20 }, (_, index) => card(100001 + index));
  deps.fetch.mockResolvedValueOnce(prices(...rows));
  const result = await send('prices', { cursor: { offset: 100000 } }, { live: true });
  expect(result.statusCode).toBe(200);
  expect(result.json().data.next).toEqual({ offset: 100020 });
  expect(call(0).url).toContain('limit=20&offset=100000');
  expect(deps.fetch).toHaveBeenCalledOnce();
});

it('fails explicitly at the maximum supported price offset instead of reporting an incomplete directory as complete', async () => {
  expect((await send('prices', { cursor: { offset: 2_147_483_630 } }, { live: true })).statusCode).toBe(409);
  expect(deps.fetch).not.toHaveBeenCalled();
});

it('previews only a current, seller-owned and writable warehouse stock record', async () => {
  deps.fetch.mockResolvedValueOnce(warehouses()).mockResolvedValueOnce(stocks(2));
  const preview = await previewStock();
  expect(preview.statusCode).toBe(200);
  expect(preview.json().data).toMatchObject({ kind: 'change-preview', changeId: expect.any(String), before: { amount: 2 }, after: { amount: 7 },
    request: { method: 'PUT', path: '/api/v3/stocks/12', body: { stocks: [{ chrtId: 23, amount: 7 }] } } });
  expect(deps.fetch.mock.calls.map((_, i) => call(i).method)).toEqual(['GET', 'POST']);
  deps.fetch.mockResolvedValueOnce(warehouses()).mockResolvedValueOnce(stocks(3));
  expect((await previewStock()).statusCode).toBe(409);
  deps.fetch.mockResolvedValueOnce(warehouses([]));
  expect((await previewStock()).statusCode).toBe(409);
  expect(deps.fetch).toHaveBeenCalledTimes(5);
});

it('previews precise price differences and leaves a live read-only plan with no confirmation ticket', async () => {
  deps.fetch.mockResolvedValueOnce(prices(card()));
  const preview = await send('preview-price-change', priceChange, { live: true });
  expect(preview.json().data).toMatchObject({ kind: 'change-preview', changeId: null, before: { price: 1200, discount: 10, currency: 'RUB' },
    after: { price: 1300, discount: 10, currency: 'RUB' }, request: { method: 'POST', path: '/api/v2/upload/task', body: { data: [{ nmID: 42, price: 1300 }] } } });
  expect(call(0).body).toEqual({ nmList: [42] });
  expect(deps.values.size).toBe(0);
  deps.fetch.mockResolvedValueOnce(prices({ ...card(), editableSizePrice: true }));
  expect((await send('preview-price-change', priceChange)).statusCode).toBe(409);
  expect((await send('preview-price-change', { ...priceChange, price: 1200 })).statusCode).toBe(400);
});

it('never returns an unrelated or invalid sticker and never reads stickers for the wrong status', async () => {
  deps.fetch.mockResolvedValueOnce(orders()).mockResolvedValueOnce(status('new'));
  expect((await send('order-label', { orderId: 18 })).statusCode).toBe(409);
  deps.fetch.mockResolvedValueOnce(orders(0, 99));
  expect((await send('order-label', { orderId: 18 })).statusCode).toBe(404);
  deps.fetch.mockResolvedValueOnce(orders()).mockResolvedValueOnce(status()).mockResolvedValueOnce(sticker(tinyPng, 99));
  expect((await send('order-label', { orderId: 18 })).statusCode).toBe(502);
  deps.fetch.mockResolvedValueOnce(orders()).mockResolvedValueOnce(status()).mockResolvedValueOnce(sticker(Buffer.from('<svg/ >')));
  expect((await send('order-label', { orderId: 18 })).statusCode).toBe(502);
});

it('returns an inert bounded PNG only for a current eligible FBS order', async () => {
  deps.fetch.mockResolvedValueOnce(orders()).mockResolvedValueOnce(status()).mockResolvedValueOnce(sticker(tinyPng));
  const response = await send('order-label', { orderId: 18 });
  expect(response.statusCode).toBe(200);
  expect(response.headers['cache-control']).toContain('no-store');
  expect(response.json().data).toMatchObject({ kind: 'order-label', orderId: 18, format: 'png', state: 'ready' });
  expect(response.body).not.toContain('secret');
  expect(call(2)).toEqual({ url: 'https://marketplace-api-sandbox.wildberries.cn/api/v3/orders/stickers?type=png&width=58&height=40', method: 'POST', body: { orders: [18] } });
});

it('keeps cross-border documents separate and never uses the production endpoint for sandbox', async () => {
  deps.fetch.mockResolvedValueOnce(orders(1));
  expect((await send('order-label', { orderId: 18 })).statusCode).toBe(409);
  expect(deps.fetch).toHaveBeenCalledTimes(1);
  deps.fetch.mockResolvedValueOnce(orders(1)).mockResolvedValueOnce(status())
    .mockResolvedValueOnce(Response.json({ stickers: [{ orderId: 18, status: 'awaitingTrackNumber', file: '' }] }));
  expect((await send('order-label', { orderId: 18 }, { live: true })).json().data).toMatchObject({ format: 'pdf', state: 'pending' });
  expect(call(3).url).toContain('/api/v3/orders/stickers/cross-border');
  deps.fetch.mockResolvedValueOnce(orders(1)).mockResolvedValueOnce(status())
    .mockResolvedValueOnce(Response.json({ stickers: [{ orderId: 18, status: 'ready', file: readyPdf().toString('base64') }] }));
  expect((await send('order-label', { orderId: 18 }, { live: true })).json().data).toMatchObject({ format: 'pdf', state: 'ready' });
});

it('fails closed for live, cloud, disabled Redis, mismatched account or token and missing explicit confirmation', async () => {
  const changeId = await plannedStock();
  expect(changeId).toBeTruthy();
  expect((await send('confirm-change', { changeId, change: 'stock', confirm: true }, { live: true })).statusCode).toBe(400);
  expect((await send('confirm-change', { changeId, change: 'stock', confirm: false })).statusCode).toBe(400);
  deps.user.effectiveUserId = 'tenant-b';
  expect((await send('confirm-change', { changeId, change: 'stock', confirm: true })).statusCode).toBe(404);
  deps.user.effectiveUserId = 'tenant-a';
  deps.user.actorUserId = 'actor-b';
  expect((await send('confirm-change', { changeId, change: 'stock', confirm: true })).statusCode).toBe(404);
  deps.user.actorUserId = 'actor-a';
  expect((await send('confirm-change', { changeId, change: 'stock', confirm: true }, { token: sample(false, undefined, '00000000-0000-4000-8000-000000000002') })).statusCode).toBe(404);
  vi.stubEnv('RUNTIME_MODE', 'cloud');
  expect((await send('confirm-change', { changeId, change: 'stock', confirm: true })).statusCode).toBe(403);
  vi.stubEnv('RUNTIME_MODE', 'local');
  deps.redisDisabled = true;
  expect((await send('confirm-change', { changeId, change: 'stock', confirm: true })).statusCode).toBe(403);
  expect(deps.fetch).toHaveBeenCalledTimes(2);
}, 12_000);

it('re-reads live sandbox inventory at confirmation, sends once and verifies a 204 by readback', async () => {
  const changeId = await plannedStock();
  deps.fetch.mockResolvedValueOnce(warehouses()).mockResolvedValueOnce(stocks(2))
    .mockResolvedValueOnce(new Response(null, { status: 204 })).mockResolvedValueOnce(stocks(7));
  const confirm = () => send('confirm-change', { changeId, change: 'stock', confirm: true });
  expect((await confirm()).json().data).toMatchObject({ kind: 'change-result', state: 'verified' });
  expect((await confirm()).json().data).toMatchObject({ kind: 'change-result', state: 'verified' });
  expect(call(4)).toEqual({ url: 'https://marketplace-api-sandbox.wildberries.cn/api/v3/stocks/12', method: 'PUT', body: { stocks: [{ chrtId: 23, amount: 7 }] } });
  expect(deps.fetch).toHaveBeenCalledTimes(6);
  expect(JSON.stringify([...deps.values])).not.toContain(sample());
}, 12_000);

it('retains ambiguous sandbox attempts without resending after a timeout and allows an explicit read-only recheck', async () => {
  const changeId = await plannedStock();
  deps.fetch.mockResolvedValueOnce(warehouses()).mockResolvedValueOnce(stocks(2))
    .mockRejectedValueOnce(new Error('do not disclose'));
  const confirm = () => send('confirm-change', { changeId, change: 'stock', confirm: true });
  expect((await confirm()).json().data).toMatchObject({ state: 'unknown' });
  expect((await confirm()).json().data).toMatchObject({ state: 'unknown' });
  expect(deps.fetch).toHaveBeenCalledTimes(5);
  deps.fetch.mockResolvedValueOnce(stocks(7));
  expect((await send('inspect-change', { changeId, change: 'stock' })).json().data).toMatchObject({ state: 'verified' });
  expect(deps.fetch.mock.calls.filter((_, i) => call(i).method === 'PUT')).toHaveLength(1);
}, 12_000);

it('blocks another confirmation for an uncertain target and keeps its lock for the receipt period', async () => {
  const first = await plannedStock();
  const second = await plannedStock();
  deps.fetch.mockResolvedValueOnce(warehouses()).mockResolvedValueOnce(stocks(2))
    .mockRejectedValueOnce(new Error('lost response'));
  const confirm = (changeId: string) => send('confirm-change', { changeId, change: 'stock', confirm: true });
  expect((await confirm(first)).json().data.state).toBe('unknown');
  const locked = deps.set.mock.calls.find(([key]) => key.startsWith('wb-sandbox-change:target:'));
  expect(locked?.slice(1)).toEqual([JSON.stringify(first), 'PX', 86_400_000, 'NX']);
  expect((await confirm(second)).json().data.state).toBe('not-sent');
  expect(deps.fetch.mock.calls.filter((_, i) => call(i).method === 'PUT')).toHaveLength(1);
  deps.fetch.mockResolvedValueOnce(stocks(7));
  expect((await send('inspect-change', { changeId: first, change: 'stock' })).json().data.state).toBe('verified');
  expect(deps.values.has(locked![0])).toBe(false);
});

it('does not offer an expired preview or write changed stock after the final readback', async () => {
  const id = await plannedStock();
  const unchanged = () => send('confirm-change', { changeId: id, change: 'stock', confirm: true });
  vi.setSystemTime(Date.now() + 301_000);
  expect((await unchanged()).statusCode).toBe(409);
  vi.useRealTimers();
  deps.fetch.mockResolvedValueOnce(warehouses()).mockResolvedValueOnce(stocks(3));
  const current = await unchanged();
  expect(current.json().data.state).toBe('not-sent');
  expect(deps.fetch).toHaveBeenCalledTimes(4);
  expect(deps.values.size).toBe(2);
});

it('refuses requests that did not use JSON even in a live ERP session', async () => {
  const response = await app.inject({
    method: 'POST', url: '/api/wildberries/preview',
    headers: { 'content-type': 'text/plain', 'sec-fetch-site': 'cross-site' },
    payload: '{}',
  });
  expect(response.statusCode).toBe(415);
  expect(deps.fetch).not.toHaveBeenCalled();
});

it('captures a sandbox price upload as pending and verifies the processed task and price separately', async () => {
  deps.fetch.mockResolvedValueOnce(prices(card()));
  const planned = (await send('preview-price-change', priceChange)).json().data;
  deps.fetch.mockResolvedValueOnce(prices(card())).mockResolvedValueOnce(Response.json({ data: { id: 90, alreadyExists: false }, error: false }));
  const args = { changeId: planned.changeId, change: 'price' };
  expect((await send('confirm-change', { ...args, confirm: true })).json().data).toMatchObject({ state: 'pending', uploadId: 90 });
  expect(call(2).url).toContain('discounts-prices-api-sandbox.wildberries.cn/api/v2/upload/task');
  deps.fetch.mockResolvedValueOnce(Response.json({ data: { uploadID: 90, status: 3, overAllGoodsNumber: 1, successGoodsNumber: 1 }, error: false }))
    .mockResolvedValueOnce(prices(card(42, 1300)));
  expect((await send('inspect-change', args)).json().data).toMatchObject({ state: 'verified', uploadId: 90 });
  expect(call(3).url).toContain('/api/v2/history/tasks?uploadID=90');
  expect(deps.fetch.mock.calls.filter((_, i) => call(i).url.endsWith('/api/v2/upload/task'))).toHaveLength(1);
}, 12_000);

it('serializes a target before the final seller readback and never releases a different confirmation lock', async () => {
  const first = await plannedStock();
  const second = await plannedStock();
  const start = deps.fetch.mock.calls.length;
  let reached: () => void = () => undefined;
  let resume: () => void = () => undefined;
  const inRead = new Promise<void>(resolve => { reached = resolve; });
  const readRelease = new Promise<void>(resolve => { resume = resolve; });
  deps.fetch.mockImplementationOnce(async () => {
    reached();
    await readRelease;
    return warehouses();
  });
  deps.fetch.mockResolvedValueOnce(stocks(2)).mockResolvedValueOnce(new Response(null, { status: 204 })).mockResolvedValueOnce(stocks(7));
  const confirm = (changeId: string) => send('confirm-change', { changeId, change: 'stock', confirm: true });
  const primary = confirm(first);
  await inRead;
  const locked = [...deps.values.entries()].find(([key]) => key.startsWith('wb-sandbox-change:target:'));
  let replay: Awaited<typeof primary>;
  try {
    replay = await confirm(second);
    expect(locked?.[1]).toBe(JSON.stringify(first));
    expect(replay.json().data.state).toBe('not-sent');
    expect(deps.fetch.mock.calls.length).toBe(start + 1);
    expect(deps.values.get(locked![0])).toBe(JSON.stringify(first));
  } finally {
    resume();
    await primary;
  }
  expect((await primary).json().data.state).toBe('verified');
  expect(deps.fetch.mock.calls.filter((_, i) => call(i).method === 'PUT')).toHaveLength(1);
});

it('reports a locally rate-limited write as not dispatched and releases the target', async () => {
  const changeId = await plannedStock();
  const base = deps.set.getMockImplementation()!;
  deps.set.mockImplementation(async (key, value, ...options) => {
    // Block only the upstream PUT permit after warehouse and stock rechecks.
    if (key.startsWith('wb-preview:') && deps.fetch.mock.calls.length === 4) return null;
    return base(key, value, ...options);
  });
  deps.fetch.mockResolvedValueOnce(warehouses()).mockResolvedValueOnce(stocks(2));
  const result = await send('confirm-change', { changeId, change: 'stock', confirm: true });
  expect(result.json().data.state).toBe('not-sent');
  expect(deps.fetch.mock.calls.map((_, i) => call(i).method)).toEqual(['GET', 'POST', 'GET', 'POST']);
  expect([...deps.values.keys()].some(key => key.startsWith('wb-sandbox-change:target:'))).toBe(false);
});
