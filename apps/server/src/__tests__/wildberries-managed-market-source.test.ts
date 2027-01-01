import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { previewWildberries } from '../services/wildberries-client.js';
import { resolveManagedMarketSource as resolve } from '../services/managed-market-source.js';

const sid = '00000000-0000-4000-8000-0000000000ab';
const readonly = 2 ** 30;
const content = 2 ** 1;
const marketplace = 2 ** 4;
function synthetic(claims: Record<string, unknown> = {}) {
  const payload = { sid, exp: Math.floor(Date.now() / 1000) + 3600, acc: 1, t: false, s: readonly + marketplace + content, ...claims };
  return ['synthetic', Buffer.from(JSON.stringify(payload)).toString('base64url'), 'fixture'].join('.');
}

const deps = vi.hoisted(() => ({ http: vi.fn<typeof fetch>(), reserve: vi.fn() }));
vi.mock('../lib/redis.js', () => ({ redis: { set: deps.reserve }, redisDisabled: false }));
const cards = { action: 'cards', region: 'cn', token: synthetic() } as const;

beforeEach(() => {
  deps.reserve.mockReset().mockResolvedValue('OK');
  vi.stubGlobal('fetch', deps.http.mockReset());
});
afterEach(() => { vi.unstubAllGlobals(); });

it('checks revocation after obtaining the WB quota and before the actual request', async () => {
  const steps: string[] = [];
  deps.reserve.mockImplementationOnce(async () => { steps.push('quota'); return 'OK'; });
  deps.http.mockImplementationOnce(async () => { steps.push('request'); return Response.json({ cards: [], cursor: { total: 0 } }); });
  const guard = vi.fn(async () => { steps.push('guard'); throw new Error('revoked'); });
  const request = { region: cards.region, environment: 'live', token: cards.token, operation: cards.action };
  await expect(previewWildberries(request, undefined, guard)).rejects.toThrow('revoked');
  expect(steps).toEqual(['quota', 'guard']);
  expect(deps.http).not.toHaveBeenCalled();
});

const stocks = { action: 'stocks', region: 'ru', token: cards.token, warehouseId: 35, chrtIds: [202, 201] };
const warehouse = { id: 35, name: 'sensitive', deliveryType: 1, isDeleting: false, isProcessing: false };
const exampleCard = { nmID: 88, vendorCode: 'WB-0009', updatedAt: '2026-12-02T04:56:10.123456Z', title: 'Сумка', brand: 'sensitive' };
const allowed = async () => {};

it('derives a canonical merchant and range without sending or serializing credentials', async () => {
  const guard = vi.fn(allowed);
  const subject = await resolve({ ...stocks, token: synthetic({ sid: sid.toUpperCase() }) }, guard);
  expect(subject.identity).toBe(sid);
  expect(subject.scopeKey).toBe('stocks:ru:35:201,202');
  expect(subject.scope).toContain('俄罗斯站');
  expect(subject.scope).toContain('35');
  expect(JSON.stringify(subject)).not.toMatch(/synthetic|fixture/);
  expect((await resolve({ ...stocks, chrtIds: [201, 202], token: synthetic({ jti: 'rotated' }) }, allowed)).scopeKey).toBe(subject.scopeKey);
  expect((await resolve(cards, allowed)).scopeKey).toBe('cards:cn');
  expect(deps.http).not.toHaveBeenCalled();
  expect(guard).not.toHaveBeenCalled();
});

it.each(['cn', 'ru'])('limits %s Content to the first 20 cards and only returns named catalog fields', async region => {
  const guard = vi.fn(allowed);
  const source = await resolve({ ...cards, region, token: synthetic({ s: readonly + content }) }, guard);
  const rows = Array.from({ length: 20 }, (_, i) => ({ ...exampleCard, nmID: 88 + i }));
  deps.http.mockResolvedValueOnce(Response.json({ cards: rows, cursor: { total: 20, updatedAt: exampleCard.updatedAt, nmID: 107 } }));
  const snapshot = await source.read();
  expect(snapshot.rows).toHaveLength(20);
  expect(snapshot.rows[0]).toEqual({ key: 'nmID:88', sellerSku: 'WB-0009', title: 'Сумка' });
  expect(snapshot.hasMore).toBe(true);
  expect(JSON.stringify(snapshot)).not.toMatch(/sensitive|synthetic|cursor|updatedAt/);
  expect(guard).toHaveBeenCalledTimes(1);
  expect(deps.http).toHaveBeenCalledTimes(1);
  const [url, init] = deps.http.mock.calls[0]!;
  expect(url).toBe('https://content-api.wildberries.' + region + '/content/v2/get/cards/list?locale=zh');
  expect(init).toMatchObject({ method: 'POST', redirect: 'error', credentials: 'omit' });
  expect(JSON.parse(String(init?.body))).toEqual({ settings: { sort: { ascending: true }, filter: { withPhoto: -1 }, cursor: { limit: 20 } } });
});

it('keeps a short card page complete and rejects a repeated card', async () => {
  const source = await resolve(cards, allowed);
  deps.http.mockResolvedValueOnce(Response.json({ cards: [exampleCard], cursor: { total: 1 } }))
    .mockResolvedValueOnce(Response.json({ cards: [exampleCard, exampleCard], cursor: { total: 2 } }));
  expect((await source.read()).hasMore).toBe(false);
  await expect(source.read()).rejects.toMatchObject({ code: 'invalid-response' });
});

it('rechecks authorization before warehouse and stock reads and distinguishes zero and missing', async () => {
  const guard = vi.fn(allowed);
  const managed = await resolve(stocks, guard);
  deps.http.mockResolvedValueOnce(Response.json([warehouse]))
    .mockResolvedValueOnce(Response.json({ stocks: [{ chrtId: 202, amount: 0 }] }));
  expect((await managed.read()).rows.map(row => row.stock)).toEqual([null, 0]);
  expect(guard).toHaveBeenCalledTimes(2);
  expect(deps.http.mock.calls.map(([url, options]) => [url, options?.method])).toEqual([
    ['https://marketplace-api.wildberries.ru/api/v3/warehouses', 'GET'],
    ['https://marketplace-api.wildberries.ru/api/v3/stocks/35', 'POST'],
  ]);
});

it('propagates stale credentials before the second outbound call with no silent retries', async () => {
  const changed = new Error('changed');
  const guard = vi.fn(allowed).mockResolvedValueOnce(undefined).mockRejectedValueOnce(changed);
  const source = await resolve(stocks, guard);
  deps.http.mockResolvedValueOnce(Response.json([warehouse]));
  await expect(source.read()).rejects.toBe(changed);
  expect(deps.http).toHaveBeenCalledTimes(1);
});

it('rechecks the token expiration if the authorization window closes during the guard', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  try {
    const source = await resolve(cards, async () => { vi.setSystemTime(Date.now() + 3_601_000); });
    await expect(source.read()).rejects.toMatchObject({ code: 'unauthorized' });
    expect(deps.http).not.toHaveBeenCalled();
  } finally { vi.useRealTimers(); }
});

it('refuses an absent guard, never broadens the old single-profile reader and never retries a rate limit', async () => {
  const { resolveMarketReadSource } = await import('../services/market-read-source.js');
  await expect(resolve(cards, undefined as never)).rejects.toMatchObject({ code: 'invalid' });
  await expect(resolveMarketReadSource('owner', cards)).rejects.toMatchObject({ code: 'invalid' });
  const source = await resolve(cards, allowed);
  deps.http.mockResolvedValueOnce(new Response('hidden', { status: 420 }));
  await expect(source.read()).rejects.toMatchObject({ code: 'limited', message: 'limited' });
  expect(deps.http).toHaveBeenCalledTimes(1);
});

it('only accepts configured, live, read-only Base credentials with the correct category', async () => {
  for (const raw of [
    ...[{ t: true, acc: 2 }, { acc: 3, for: 'self' }, { acc: 4 }, { s: content }, { s: readonly + marketplace }].map(claims => ({ ...cards, token: synthetic(claims) })),
    { ...cards, region: 'us' }, { ...cards, environment: 'sandbox' }, { ...cards, host: 'invalid' },
    { ...cards, action: 'prices' }, { ...cards, cursor: {} }, { ...cards, sid }, { ...stocks, chrtIds: [201, 201] },
  ]) await expect(resolve(raw, allowed)).rejects.toMatchObject({ code: 'invalid' });
  await expect(resolve({ ...cards, token: synthetic({ exp: 1 }) }, allowed)).rejects.toMatchObject({ code: 'unauthorized' });
  expect(deps.http).not.toHaveBeenCalled();
});
