import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { resolveMarketReadSource, sourcePlatform } from '../services/market-read-source.js';
import { MarketReadError, type MarketReadFailure } from '../services/market-read-contract.js';

const deps = vi.hoisted(() => ({ http: vi.fn<typeof fetch>(), set: vi.fn() }));
vi.mock('../lib/redis.js', () => ({ redis: { set: deps.set }, redisDisabled: false }));

const sid = '00000000-0000-4000-8000-000000000012';
function synthetic(extra: Record<string, unknown> = {}) {
  const claims = { sid, exp: Math.floor(Date.now() / 1000) + 3600, acc: 1, t: false, s: 2 ** 30 + 2 ** 4, ...extra };
  return ['synthetic', Buffer.from(JSON.stringify(claims)).toString('base64url'), 'fixture'].join('.');
}
const profile = { action: 'stocks', region: 'cn', token: synthetic(), warehouseId: 327, chrtIds: [73, 74, 75] };
const warehouse = { id: 327, name: 'hidden@example.invalid', deliveryType: 1, isDeleting: false, isProcessing: false };
const source = (overrides: Record<string, unknown> = {}) => resolveMarketReadSource('owner', { ...profile, ...overrides });

async function rejectsWith(promise: Promise<unknown>, failure: MarketReadFailure) {
  const error = await promise.catch((reason: unknown) => reason);
  expect(error).toBeInstanceOf(MarketReadError);
  expect(error).toMatchObject({ code: failure, message: failure });
  expect(String(error) + JSON.stringify(error)).not.toMatch(/synthetic|hidden|wildberries\.|00000000-0000/u);
}

beforeEach(() => {
  deps.set.mockReset().mockResolvedValue('OK');
  vi.stubGlobal('fetch', deps.http.mockReset());
});
afterEach(() => { vi.unstubAllGlobals(); });

it.each(['cn', 'ru'])('reads one verified %s warehouse and distinguishes missing stock from explicit zero', async region => {
  const selected = await source({ region });
  expect(sourcePlatform).toBe('wildberries');
  expect(selected.scope).toContain(region === 'ru' ? '俄罗斯' : '中国');
  expect(selected.scope).toContain('3 个尺码');
  expect(selected.scope).not.toMatch(/synthetic|327|00000000-0000|hidden/u);
  expect(JSON.stringify(selected)).not.toMatch(/synthetic|00000000-0000|hidden/u);
  expect(deps.http).not.toHaveBeenCalled();
  deps.http.mockResolvedValueOnce(Response.json([warehouse])).mockResolvedValueOnce(Response.json({
    stocks: [{ chrtId: 75, amount: 4, sku: 'hidden' }, { chrtId: 73, amount: 0 }], contact: 'hidden',
  }));
  expect(await selected.read()).toEqual({
    hasMore: false,
    rows: [
      { key: 'chrtId:73', warehouse: 'FBS 327', stock: 0, state: '已返回' },
      { key: 'chrtId:74', warehouse: 'FBS 327', stock: null, state: '平台未返回' },
      { key: 'chrtId:75', warehouse: 'FBS 327', stock: 4, state: '已返回' },
    ],
  });
  const base = 'https://marketplace-api.wildberries.' + region + '/api/v3/';
  expect(deps.http.mock.calls.map(([url, init]) => [url, init?.method, init?.body])).toEqual([
    [base + 'warehouses', 'GET', undefined],
    [base + 'stocks/327', 'POST', JSON.stringify({ chrtIds: profile.chrtIds })],
  ]);
  for (const [, init] of deps.http.mock.calls) {
    expect(init).toMatchObject({ headers: { Authorization: profile.token }, redirect: 'error', credentials: 'omit' });
  }
  for (const family of ['warehouses', 'inventory']) {
    expect(deps.set).toHaveBeenCalledWith(expect.stringContaining(':live:Marketplace:' + family), '1', 'PX', 400, 'NX');
  }
  expect(JSON.stringify(deps.set.mock.calls)).not.toMatch(/synthetic|00000000-0000/u);
});

it('binds effective credentials, owner, region, warehouse and set of sizes without retaining caller references', async () => {
  const ids = [75, 73, 74];
  const selected = await source({ chrtIds: ids, token: ' ' + profile.token + ' ' });
  expect(selected.binding).toMatch(/^[a-f0-9]{64}$/u);
  expect(selected.binding).toBe((await source()).binding);
  expect(selected.binding).not.toBe((await resolveMarketReadSource('another', profile)).binding);
  for (const patch of [{ token: synthetic({ jti: 'rotated' }) }, { region: 'ru' }, { warehouseId: 328 }, { chrtIds: [74] }]) {
    expect(selected.binding).not.toBe((await source(patch)).binding);
  }
  ids.push(123);
  deps.http.mockResolvedValueOnce(Response.json([warehouse])).mockResolvedValueOnce(Response.json({ stocks: [] }));
  const snapshot = await selected.read();
  expect(snapshot.rows.map(row => row.stock)).toEqual([null, null, null]);
  expect(JSON.parse(String(deps.http.mock.calls[1]?.[1]?.body)).chrtIds).toEqual([73, 74, 75]);
});

it('rejects unsupported sources, unsafe IDs, excess sizes and non-read-only Marketplace credentials locally', async () => {
  for (const patch of [
    { action: 'cards' }, { action: 'orders' }, { action: 'confirm-change' }, { url: 'https://hidden.invalid' },
    { region: 'us' }, { warehouseId: 0 }, { warehouseId: '327' }, { environment: 'sandbox' },
    { chrtIds: [] }, { chrtIds: [1, 1] }, { chrtIds: [Number.MAX_SAFE_INTEGER + 1] },
    { chrtIds: Array.from({ length: 21 }, (_, i) => i + 1) }, { token: 'invalid' },
    ...[{ acc: 2, t: true }, { acc: 3 }, { acc: 4 }, { for: 'self' }, { s: 16 }, { s: 2 ** 30 + 2 }].map(claims => ({ token: synthetic(claims) })),
  ]) await rejectsWith(source(patch), 'invalid');
  await rejectsWith(source({ token: synthetic({ exp: 1 }) }), 'unauthorized');
  expect(deps.http).not.toHaveBeenCalled();
  expect(deps.set).not.toHaveBeenCalled();
});

it('stops before the stock query if the seller no longer has an active FBS warehouse', async () => {
  for (const patch of [{ id: 4 }, { deliveryType: 2 }, { isDeleting: true }, { isProcessing: true }, { isProcessing: undefined }]) {
    deps.http.mockResolvedValueOnce(Response.json([{ ...warehouse, ...patch }]));
    await rejectsWith((await source()).read(), 'unauthorized');
  }
  expect(deps.http.mock.calls.map(([, init]) => init?.method)).toEqual(Array(5).fill('GET'));
});

it('rejects malformed, duplicate, unrelated and oversized WB responses', async () => {
  const stock = { chrtId: 73, amount: 1 };
  for (const response of [
    Response.json({ stocks: [stock, stock] }), Response.json({ stocks: [{ ...stock, chrtId: 99 }] }),
    Response.json({ stocks: [{ ...stock, amount: -1 }] }), Response.json({ stocks: null }),
    Response.json({ stocks: [], hidden: profile.token }), new Response(null),
    new Response('{}', { headers: { 'content-length': '4194305' } }),
  ]) {
    deps.http.mockResolvedValueOnce(Response.json([warehouse])).mockResolvedValueOnce(response);
    await rejectsWith((await source()).read(), 'invalid-response');
  }
  deps.http.mockResolvedValueOnce(Response.json([warehouse, warehouse]));
  await rejectsWith((await source()).read(), 'invalid-response');
});

it('honors quotas, does not retry and never exposes a provider error or secret', async () => {
  const selected = await source();
  deps.set.mockResolvedValueOnce(null);
  await rejectsWith(selected.read(), 'limited');
  deps.set.mockRejectedValueOnce(new Error('hidden'));
  await rejectsWith(selected.read(), 'unavailable');
  expect(deps.http).not.toHaveBeenCalled();
  for (const [status, failure] of [[401, 'unauthorized'], [403, 'unauthorized'], [429, 'limited'], [503, 'unavailable']] as const) {
    deps.http.mockResolvedValueOnce(new Response(profile.token, { status }));
    await rejectsWith(selected.read(), failure);
  }
  deps.http.mockRejectedValueOnce(new Error('hidden'));
  await rejectsWith(selected.read(), 'unavailable');
  expect(deps.http).toHaveBeenCalledTimes(5);
});
it('rechecks authorization before the second request if the token expires during the warehouse read', async () => {
  const selected = await source();
  vi.useFakeTimers({ toFake: ['Date'] });
  try {
    deps.http.mockImplementationOnce(async () => {
      vi.setSystemTime(Date.now() + 3_601_000);
      return Response.json([warehouse]);
    });
    await rejectsWith(selected.read(), 'unauthorized');
    expect(deps.http).toHaveBeenCalledTimes(1);
  } finally {
    vi.useRealTimers();
  }
});

it('supports the full selection of twenty sizes and refuses to fetch when the inventory quota is busy', async () => {
  const chrtIds = Array.from({ length: 20 }, (_, i) => i + 1);
  const selected = await source({ chrtIds });
  deps.set.mockResolvedValueOnce('OK').mockResolvedValueOnce(null);
  deps.http.mockResolvedValueOnce(Response.json([warehouse]));
  await rejectsWith(selected.read(), 'limited');
  expect(deps.http).toHaveBeenCalledTimes(1);
  deps.http.mockResolvedValueOnce(Response.json([warehouse])).mockResolvedValueOnce(Response.json({
    stocks: chrtIds.map(chrtId => ({ chrtId, amount: chrtId * 2 })).reverse(),
  }));
  const snapshot = await selected.read();
  expect(snapshot.rows.map(row => row.stock)).toEqual(chrtIds.map(id => id * 2));
  expect(new Set(snapshot.rows.map(row => row.key)).size).toBe(20);
});
