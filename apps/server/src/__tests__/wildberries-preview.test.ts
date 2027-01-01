import rateLimit from '@fastify/rate-limit';
import Fastify from 'fastify';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const deps = vi.hoisted(() => ({
  user: null as Record<string, unknown> | null,
  set: vi.fn(),
  fetch: vi.fn<typeof fetch>(),
}));

vi.mock('../lib/auth.js', () => ({
  authenticate: async (request: { user: unknown }, reply: { status: (code: number) => { send: (data: unknown) => unknown } }) => {
    if (!deps.user) return reply.status(401).send({ code: 0 });
    request.user = deps.user;
  },
}));
vi.mock('../lib/redis.js', () => ({ redis: { set: deps.set }, redisDisabled: false }));

const timestamp = '2026-12-06T11:17:00.96577Z';
const sid = '00000000-0000-4000-8000-000000000001';
const readOnly = 2 ** 30;
const content = 2 ** 1;
const marketplace = 2 ** 4;
const now = () => Math.floor(Date.now() / 1000);
// Assemble non-credentials at runtime. Never sign, store, or contact WB.
function sample(claims: Record<string, unknown> = {}) {
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
  return [encode({ typ: 'JWT' }), encode({ acc: 2, t: true, sid, exp: now() + 600, ...claims }), 'synthetic'].join('.');
}

const sandbox = () => ({ token: sample(), environment: 'sandbox', region: 'cn', operation: 'check-content' });
const live = (s = readOnly + content + marketplace) => ({
  ...sandbox(), environment: 'live', token: sample({ acc: 1, t: false, s }),
});
const ping = () => Response.json({ TS: timestamp, Status: 'OK', other: 'discard' });
const card = (nmID: number) => ({
  nmID, title: '杯子', vendorCode: 'cup-1', subjectName: '家居', brand: '品牌', updatedAt: timestamp,
  photos: [{ big: 'https://untrusted.invalid' }], description: 'discard', documents: { number: 'private-number' },
});
const order = (id: number) => ({
  id, article: 'cup-1', nmId: 101, warehouseId: 42, createdAt: timestamp, deliveryType: 'fbs',
  address: { fullAddress: 'private-address' }, comment: 'private-comment', price: 500, currencyCode: 643,
});
const url = '/api/wildberries/preview';
const owner = { effectiveUserId: 'account-a', userId: 'account-a', role: 'USER', tokenUse: 'account_session' };

async function createApp() {
  const { wildberriesRoutes } = await import('../routes/wildberries.js');
  const instance = Fastify();
  await instance.register(rateLimit, { max: 200 });
  await instance.register(wildberriesRoutes, { prefix: '/api/wildberries' });
  return instance;
}
let app: Awaited<ReturnType<typeof createApp>> | undefined;
async function post(input: Record<string, unknown>) {
  app ??= await createApp();
  return app.inject({ method: 'POST', url, payload: input });
}

beforeEach(() => {
  deps.user = { ...owner };
  deps.set.mockReset().mockResolvedValue('OK');
  deps.fetch.mockReset();
  vi.stubGlobal('fetch', deps.fetch);
});

afterEach(async () => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  await app?.close();
  app = undefined;
});

describe('Wildberries read-only session and token boundary', () => {
  it.each([
    [null, 401],
    [{ ...owner, tokenUse: 'legacy_extension' }, 403],
    [{ ...owner, effectiveUserId: '' }, 403],
    [{ ...owner, role: 'STAFF' }, 403],
  ] as const)('requires a live shop-management account session %#', async (user, status) => {
    deps.user = user;
    expect((await post(sandbox())).statusCode).toBe(status);
    expect(deps.fetch).not.toHaveBeenCalled();
    expect(deps.set).not.toHaveBeenCalled();
  });

  it('refuses personal, service, mismatched, expired and write-enabled Base credentials locally and on the server', async () => {
    const { checkWildberriesToken } = await import('shared/wildberries-preview');
    for (const invalid of [
      { ...live(), token: sample({ acc: 3, for: 'self', t: false }) },
      { ...live(), token: sample({ acc: 4, for: 'asid:example', t: false }) },
      { ...live(), token: sample({ acc: 1, for: 'self', t: false, s: readOnly + content }) },
      { ...live(), token: sample({ acc: 1, t: true, s: readOnly + content }) },
      { ...live(), token: sample() },
      { ...live(), environment: 'sandbox' as const },
      { ...live(), token: sample({ acc: 1, t: false, s: readOnly + content, exp: now() - 1 }) },
      { ...live(), token: 'not-a-token' },
      { ...live(), token: sample() + '\r\nother: header' },
      live(content), live(readOnly + marketplace), live(2 ** 29 + content),
    ]) {
      expect(checkWildberriesToken(invalid.token, invalid.environment === 'live' ? 'live' : 'sandbox', 'check-content').ok).toBe(false);
      const response = await post(invalid);
      expect(response.statusCode).toBe(400);
      expect(response.body).not.toContain(invalid.token);
    }
    expect(deps.fetch).not.toHaveBeenCalled();
    expect(deps.set).not.toHaveBeenCalled();
  });

  it('refuses arbitrary URLs, tenant selectors, writes, oversized bodies and malformed JSON without exposing input', async () => {
    for (const extra of [
      { shopId: 'other' }, { userId: 'other' }, { region: 'test.invalid' }, { baseUrl: 'http://test.invalid' },
      { operation: 'publish' }, { operation: 'orders', cursor: { next: -1, until: now() } },
      { operation: 'orders', cursor: { next: 10, until: now() + 3600 } },
      { operation: 'cards', cursor: { updatedAt: 'yesterday', nmID: 42 } },
    ]) {
      expect((await post({ ...sandbox(), ...extra })).statusCode).toBe(400);
    }
    expect((await post({ ...sandbox(), token: 'x'.repeat(17000) })).statusCode).toBe(413);
    const failed = await app!.inject({
      method: 'POST', url, headers: { 'content-type': 'application/json' }, payload: '{"token":private-value}',
    });
    expect(failed.statusCode).toBe(400);
    expect(failed.body).not.toContain('private-value');
    expect(deps.fetch).not.toHaveBeenCalled();
  });

  it('rejects additional query parameters without sending a request', async () => {
    app = await createApp();
    const response = await app.inject({ method: 'POST', url: url + '?shopId=foreign', payload: sandbox() });
    expect(response.statusCode).toBe(400);
    expect(deps.fetch).not.toHaveBeenCalled();
    expect(deps.set).not.toHaveBeenCalled();
  });

  it('pings only the selected category, never shares credentials or caches a previous tenant result', async () => {
    deps.fetch.mockImplementation(async () => ping());
    const first = sandbox();
    const second = { ...live(readOnly + marketplace), operation: 'check-marketplace', region: 'ru' };
    for (const [index, request] of [first, second].entries()) {
      deps.user = { ...owner, effectiveUserId: 'account-' + index, userId: 'account-' + index };
      const result = await post(request);
      expect(result.statusCode).toBe(200);
      expect(result.headers['cache-control']).toContain('no-store');
      expect(result.json()).toMatchObject({ code: 1, data: { kind: 'check', checkedAt: timestamp } });
      expect(result.body).not.toContain(request.token);
      expect(result.body).not.toContain('discard');
      expect(result.body).not.toContain(sid);
      const [target, options] = deps.fetch.mock.calls[index]!;
      expect(String(target)).toBe(index ? 'https://marketplace-api.wildberries.ru/ping' : 'https://content-api-sandbox.wildberries.cn/ping');
      expect(options).toMatchObject({ method: 'GET', credentials: 'omit', redirect: 'error', signal: expect.any(AbortSignal) });
      expect(new Headers(options?.headers).get('authorization')).toBe(request.token);
      expect(options?.body).toBeUndefined();
      expect(JSON.stringify(deps.set.mock.calls)).not.toContain(request.token);
      expect(JSON.stringify(deps.set.mock.calls)).not.toContain(sid);
    }
    expect(deps.fetch).toHaveBeenCalledTimes(2);
  });

  it('does not send when the upstream budget is exhausted or unavailable', async () => {
    deps.set.mockResolvedValueOnce(null).mockRejectedValueOnce(new Error('private redis detail'));
    expect((await post(sandbox())).statusCode).toBe(429);
    const unavailable = await post(sandbox());
    expect(unavailable.statusCode).toBe(503);
    expect(unavailable.body).not.toContain('private');
    expect(deps.fetch).not.toHaveBeenCalled();
  });

  it('declines Noop Redis in a cloud runtime and applies per-seller limits in local development', async () => {
    const module = await import('../lib/redis.js');
    const disabled = vi.spyOn(module, 'redisDisabled', 'get').mockReturnValue(true);
    try {
      vi.stubEnv('RUNTIME_MODE', 'cloud');
      expect((await post(sandbox())).statusCode).toBe(503);
      vi.stubEnv('RUNTIME_MODE', 'local');
      deps.fetch.mockImplementation(async () => ping());
      expect((await post(sandbox())).statusCode).toBe(200);
      expect((await post({ ...sandbox(), region: 'ru' })).statusCode).toBe(429);
      expect(deps.fetch).toHaveBeenCalledTimes(1);
      expect(deps.set).not.toHaveBeenCalled();
    } finally {
      disabled.mockRestore();
      vi.unstubAllEnvs();
    }
  });

  it('shares the sandbox category request budget between connection ping and ordinary content reads', async () => {
    const token = sample({ sid: '00000000-0000-4000-8000-000000000042' });
    deps.fetch.mockResolvedValue(ping());
    const pinged = await post({ ...sandbox(), token });
    expect(pinged.statusCode).toBe(200);
    deps.set.mockResolvedValueOnce(null);
    const blocked = await post({ ...sandbox(), operation: 'cards', token });
    expect(blocked.statusCode).toBe(429);
    expect(deps.fetch).toHaveBeenCalledOnce();
    expect(deps.set.mock.calls[0]![0]).toBe(deps.set.mock.calls[2]![0]);
  });

  it('enforces the ERP route rate limit independently of the upstream', async () => {
    deps.fetch.mockImplementation(async () => ping());
    for (let i = 0; i < 12; i++) expect((await post(sandbox())).statusCode).toBe(200);
    expect((await post(sandbox())).statusCode).toBe(429);
    expect(deps.fetch).toHaveBeenCalledTimes(12);
  });
});

describe('Wildberries native projections and pagination', () => {
  it('limits a page to 20, preserves the exact WB timestamp and keeps private card data out of the response', async () => {
    const cursor = { nmID: 100, updatedAt: timestamp };
    deps.fetch.mockResolvedValueOnce(Response.json({
      cards: Array.from({ length: 20 }, (_, i) => card(101 + i)), cursor: { ...cursor, total: 20 },
    })).mockResolvedValueOnce(Response.json({ cards: [], cursor: { total: 0 } }));
    const first = await post({ ...sandbox(), operation: 'cards' });
    expect(first.statusCode).toBe(200);
    expect(first.json().data).toMatchObject({ kind: 'cards', next: cursor });
    expect(first.json().data.rows[0]).toEqual({
      nmID: 101, title: '杯子', vendorCode: 'cup-1', subjectName: '家居', brand: '品牌', updatedAt: timestamp,
    });
    expect(first.body).not.toMatch(/private-number|discard|untrusted/);
    const [target, options] = deps.fetch.mock.calls[0]!;
    expect(String(target)).toBe('https://content-api-sandbox.wildberries.cn/content/v2/get/cards/list');
    expect(options?.method).toBe('POST');
    expect(JSON.parse(String(options?.body))).toEqual({
      settings: { sort: { ascending: true }, filter: { withPhoto: -1 }, cursor: { limit: 20 } },
    });
    const last = await post({ ...sandbox(), operation: 'cards', cursor });
    expect(last.json().data).toEqual({ kind: 'cards', rows: [], next: null });
    expect(JSON.parse(String(deps.fetch.mock.calls[1]![1]?.body)).settings.cursor).toEqual({ ...cursor, limit: 20 });
  });


  it('uses the documented Chinese locale only in the live environment, and rejects an echoed token', async () => {
    const req = { ...live(), operation: 'cards' };
    deps.fetch.mockResolvedValueOnce(Response.json({ cards: [{ ...card(12), title: req.token }], cursor: { total: 1 } }));
    const response = await post(req);
    expect(String(deps.fetch.mock.calls[0]![0])).toBe('https://content-api.wildberries.cn/content/v2/get/cards/list?locale=zh');
    expect(response.statusCode).toBe(502);
    expect(response.body).not.toContain(req.token);
  });

  it('rejects a stuck or incomplete page, duplicate IDs, excess rows and unsafe IDs', async () => {
    const cursor = { updatedAt: timestamp, nmID: 44 };
    for (const payload of [
      { cards: Array.from({ length: 20 }, (_, i) => card(100 + i)), cursor: { ...cursor, total: 20 } },
      { cards: [card(1)], cursor: { total: 20 } },
      { cards: [card(1), card(1)], cursor: { total: 2 } },
      { cards: Array.from({ length: 21 }, (_, i) => card(100 + i)), cursor: { total: 21 } },
      { cards: [card(Number.MAX_SAFE_INTEGER + 1)], cursor: { total: 1 } },
    ]) {
      deps.fetch.mockResolvedValueOnce(Response.json(payload));
      expect((await post({ ...sandbox(), operation: 'cards', cursor })).statusCode).toBe(502);
    }
  });

  it('reads a fixed seven-day UTC window, joins statuses by native ID, and strips addresses and prices', async () => {
    const until = now() - 15;
    deps.fetch.mockResolvedValueOnce(Response.json({ orders: [order(6), order(7)], next: 7 }))
      .mockResolvedValueOnce(Response.json({ orders: [
        { id: 7, supplierStatus: 'complete', wbStatus: 'delivering_by_carrier', isCancellable: false },
        { id: 6, supplierStatus: 'new', wbStatus: 'waiting' },
      ] }));
    const response = await post({ ...live(), region: 'ru', operation: 'orders', cursor: { next: 5, until } });
    expect(response.json().data).toMatchObject({
      kind: 'orders', rows: [
        { id: 6, article: 'cup-1', nmId: 101, supplierStatus: 'new', wbStatus: 'waiting' },
        { id: 7, supplierStatus: 'complete', wbStatus: 'delivering_by_carrier' },
      ],
    });
    // A short page does not imply EOF for WB orders. Only next=0 or an empty array does.
    expect(response.json().data.next).toEqual({ next: 7, until });
    expect(response.body).not.toMatch(/private-|price|currencyCode|isCancellable/);
    const target = new URL(String(deps.fetch.mock.calls[0]![0]));
    expect(target.origin + target.pathname).toBe('https://marketplace-api.wildberries.ru/api/v3/orders');
    expect(Object.fromEntries(target.searchParams)).toEqual({
      limit: '20', next: '5', dateFrom: String(until - 7 * 86400), dateTo: String(until),
    });
    const [statusTarget, options] = deps.fetch.mock.calls[1]!;
    expect(String(statusTarget)).toBe('https://marketplace-api.wildberries.ru/api/v3/orders/status');
    expect(options?.method).toBe('POST');
    expect(JSON.parse(String(options?.body))).toEqual({ orders: [6, 7] });
  });

  it('preserves the list when WB rate limits status and stops at next=0 for non-empty pages', async () => {
    deps.fetch.mockResolvedValueOnce(Response.json({ orders: [order(7)], next: 0 }))
      .mockResolvedValueOnce(new Response('private data', { status: 429, headers: { 'X-Ratelimit-Retry': '33' } }));
    const result = await post({ ...live(), operation: 'orders' });
    expect(result.statusCode).toBe(200);
    expect(result.json().data).toMatchObject({ rows: [{ id: 7 }], next: null, statusNotice: expect.stringContaining('33') });
    expect(result.body).not.toMatch(/private data|supplierStatus|wbStatus/);
    expect(deps.set).toHaveBeenLastCalledWith(expect.stringContaining('Marketplace'), '1', 'PX', 33000);
    expect(deps.fetch).toHaveBeenCalledTimes(2);
  });

  it('rejects reversed cursors at sub-millisecond precision', async () => {
    const cursor = { updatedAt: timestamp, nmID: 50 };
    deps.fetch.mockResolvedValueOnce(Response.json({
      cards: Array.from({ length: 20 }, (_, i) => card(100 + i)),
      cursor: { updatedAt: '2026-12-06T11:17:00.96576Z', nmID: 100, total: 20 },
    }));
    expect((await post({ ...sandbox(), operation: 'cards', cursor })).statusCode).toBe(502);
  });

  it('keeps the full-page time window stable and reports missing or foreign statuses without inventing state', async () => {
    deps.fetch.mockResolvedValueOnce(Response.json({ orders: Array.from({ length: 20 }, (_, i) => order(i + 1)), next: 20 }))
      .mockResolvedValueOnce(Response.json({ orders: [{ id: 77, supplierStatus: 'cancel', wbStatus: 'canceled' }] }));
    const response = await post({ ...sandbox(), operation: 'orders' });
    const data = response.json().data;
    const target = new URL(String(deps.fetch.mock.calls[0]![0]));
    expect(target.origin).toBe('https://marketplace-api-sandbox.wildberries.cn');
    expect(target.searchParams.get('next')).toBe('0');
    expect(data.next).toEqual({ next: 20, until: Number(target.searchParams.get('dateTo')) });
    expect(data.statusNotice).toBeTruthy();
    expect(response.body).not.toContain('canceled');
  });

  it('does not request status for an empty FBS page and rejects non-progressing cursors', async () => {
    deps.fetch.mockResolvedValueOnce(Response.json({ orders: [], next: 0 }))
      .mockResolvedValueOnce(Response.json({ orders: [order(10)], next: 8 }));
    const cursor = { next: 8, until: now() };
    const input = { ...sandbox(), operation: 'orders', cursor };
    expect((await post(input)).json().data).toMatchObject({ kind: 'orders', rows: [], next: null });
    expect((await post(input)).statusCode).toBe(502);
    expect(deps.fetch).toHaveBeenCalledTimes(2);
  });
});

describe('Wildberries transport failures are bounded and sanitized', () => {
  it.each([[301, 502], [401, 422], [402, 422], [403, 422], [420, 429], [429, 429], [500, 502]])('maps WB HTTP %i to %i without invalidating the ERP session', async (status, expected) => {
    deps.fetch.mockResolvedValueOnce(new Response('private provider response', { status, headers: { 'X-Ratelimit-Retry': '24' } }));
    const response = await post(sandbox());
    expect(response.statusCode).toBe(expected);
    expect(response.body).not.toContain('private');
    if (status === 420 || status === 429) {
      expect(response.body).toContain('24');
      expect(response.headers['retry-after']).toBe('24');
    }
    expect(deps.fetch).toHaveBeenCalledTimes(1);
  });

  it('rejects broken JSON, successful error objects, oversized declared and streamed bodies, and transport failures', async () => {
    for (const response of [
      new Response('private invalid JSON'),
      Response.json({ Status: 'FAIL', TS: timestamp, detail: 'private-token' }),
      Response.json({ Status: 'OK', TS: timestamp }, { headers: { 'content-length': '8000000' } }),
      new Response('x'.repeat(4 * 1024 * 1024 + 1)),
    ]) {
      deps.fetch.mockResolvedValueOnce(response);
      expect((await post(sandbox())).statusCode).toBe(502);
    }
    deps.fetch.mockRejectedValueOnce(new Error('private network detail'));
    const failed = await post(sandbox());
    expect(failed.statusCode).toBe(502);
    expect(failed.body).not.toContain('private');
  });

  it('aborts a pending connection and returns a timeout without retrying', async () => {
    app = await createApp();
    await app.ready();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    deps.fetch.mockImplementationOnce((_target, options) => new Promise((_resolve, reject) => {
      options!.signal!.addEventListener('abort', () => reject(new Error('private timeout')));
    }));
    const response = post(sandbox());
    await vi.waitFor(() => expect(deps.fetch).toHaveBeenCalledTimes(1));
    await vi.advanceTimersByTimeAsync(15_000);
    const result = await response;
    expect(result.statusCode).toBe(504);
    expect(result.body).not.toContain('private');
    expect(deps.fetch).toHaveBeenCalledTimes(1);
  });
});
