import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { previewTakealot } from '../services/takealot.js';
import { resolveManagedMarketSource as resolve } from '../services/managed-market-source.js';

const http = vi.fn<typeof fetch>();
const sellerId = 7;
const apiKey = 'synthetic-read-only-test';
const identity = { seller_id: sellerId };
const catalog = { action: 'catalog', apiKey } as const;

beforeEach(() => {
  vi.stubGlobal('fetch', http.mockReset());
  vi.stubEnv('ENCRYPTION_KEY', 'fixture-verification-only'.repeat(2));
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

it('stops between Takealot directory pages when an authorization has been revoked', async () => {
  const steps: string[] = [];
  const guard = vi.fn(async () => {
    steps.push('guard');
    if (steps.length === 5) throw new Error('revoked');
  });
  http.mockImplementationOnce(async () => { steps.push('identity'); return Response.json(identity); })
    .mockImplementationOnce(async () => {
      steps.push('first');
      return Response.json({ items: [{ offer_id: 1001 }], continuation_token: 'page2' });
    })
    .mockImplementationOnce(async () => { steps.push('second'); return Response.json({ items: [] }); });
  const access = { owner: 'a', actor: 'a', session: 'local' };
  await expect(previewTakealot(catalog, access, new AbortController().signal, sellerId, guard)).rejects.toThrow('revoked');
  expect(steps).toEqual(['guard', 'identity', 'guard', 'first', 'guard']);
  expect(http).toHaveBeenCalledTimes(2);
});

const config = { ...catalog, sellerId };
const warehouse = { action: 'warehouse', offerId: 405, sellerId, apiKey } as const;
const allowed = async () => {};

it('parses locally, separates seller identity from filters and never returns the API key', async () => {
  const guard = vi.fn(allowed);
  const source = await resolve(config, guard);
  expect(source.identity).toBe('7');
  expect(source.scopeKey).toBe('catalog:all');
  expect((await resolve({ ...config, status: 'buyable' }, allowed)).scopeKey).toBe('catalog:buyable');
  expect((await resolve({ ...config, apiKey: 'rotated' }, allowed)).scopeKey).toBe(source.scopeKey);
  expect((await resolve(warehouse, allowed)).scopeKey).toBe('warehouse:405');
  expect(source.scope).toContain('南非');
  expect(JSON.stringify(source)).not.toContain(apiKey);
  expect(http).not.toHaveBeenCalled();
  expect(guard).not.toHaveBeenCalled();
});

it('rejects unsupported actions and extra fields including cursors and credential overrides', async () => {
  for (const raw of [
    { ...config, action: 'stock-check' }, { ...config, sellerId: -1 }, { ...config, cursor: 'private' },
    { ...config, status: 'invalid' }, { ...config, apiKey: 'spaced key' }, { ...config, environment: 'live' },
    { ...warehouse, offerId: 0 }, { ...warehouse, offerId: 2_147_483_648 }, { ...config, exportCsv: true },
  ]) await expect(resolve(raw, allowed)).rejects.toMatchObject({ code: 'invalid' });
  expect(http).not.toHaveBeenCalled();
});

it.each([config, warehouse])('refuses a different seller before reading $action', async input => {
  const guard = vi.fn(allowed);
  const source = await resolve(input, guard);
  http.mockResolvedValueOnce(Response.json({ seller_id: sellerId + 1 }));
  await expect(source.read()).rejects.toMatchObject({ code: 'unauthorized' });
  expect(http).toHaveBeenCalledTimes(1);
  expect(guard).toHaveBeenCalledTimes(1);
});

it('keeps 5 pages, no cursor or merchant metadata, and checks all 6 requests before dispatch', async () => {
  const guard = vi.fn(allowed);
  const source = await resolve(config, guard);
  http.mockResolvedValueOnce(Response.json({ ...identity, display_name: 'redacted' }));
  for (let p = 0; p < 5; p++) http.mockResolvedValueOnce(Response.json({
    items: Array.from({ length: 20 }, (_, i) => ({ offer_id: 20 * p + i + 1, selling_price: i === 0 ? 0 : 345 })),
    continuation_token: 'cursor-' + p,
  }));
  const snapshot = await source.read();
  expect(guard).toHaveBeenCalledTimes(6);
  expect(http).toHaveBeenCalledTimes(6);
  expect(snapshot.hasMore).toBe(true);
  expect(snapshot.rows).toHaveLength(100);
  expect(snapshot.rows[0]).toMatchObject({ price: 0, currency: 'ZAR' });
  expect(snapshot.rows[1]).toMatchObject({ price: 345 });
  expect(JSON.stringify(snapshot)).not.toMatch(/cursor|redacted|synthetic/);
  http.mock.calls.forEach(([address, options]) => {
    expect(String(address)).toMatch(/^https:\/\/marketplace-api\.takealot\.com\/v1\/(seller|offers)\?/u);
    expect(options).toMatchObject({ method: 'GET', redirect: 'error', credentials: 'omit' });
  });
});

it('passes a guard error through a managed stock read and makes no request after revocation', async () => {
  const changed = new Error('changed');
  const guard = vi.fn(allowed).mockResolvedValueOnce(undefined).mockRejectedValueOnce(changed);
  const source = await resolve(warehouse, guard);
  http.mockResolvedValueOnce(Response.json({ ...identity, warehouses: [{ seller_warehouse_id: 38 }] }));
  await expect(source.read()).rejects.toBe(changed);
  expect(http).toHaveBeenCalledTimes(1);
});

it.each(['disabled_by_seller', null])('refuses a status-filtered snapshot if the returned offer status is %s', async status => {
  const source = await resolve({ ...config, status: 'buyable' }, allowed);
  http.mockResolvedValueOnce(Response.json(identity))
    .mockResolvedValueOnce(Response.json({ items: [{ offer_id: 1001, selling_price: 50, status }] }));
  await expect(source.read()).rejects.toMatchObject({ code: 'invalid-response' });
  expect(new URL(String(http.mock.calls[1]![0])).searchParams.get('status')).toBe('buyable');
});

it('does not leak the caller object or reuse its mutated authorization fields', async () => {
  const input: { action: 'catalog'; sellerId: number; apiKey: string } = { ...config };
  const source = await resolve(input, allowed);
  input.sellerId = 8;
  input.apiKey = 'other-credential';
  http.mockResolvedValueOnce(Response.json(identity)).mockResolvedValueOnce(Response.json({ items: [] }));
  await expect(source.read()).resolves.toEqual({ rows: [], hasMore: false });
  expect(http.mock.calls[0]![1]?.headers).toMatchObject({ 'X-API-Key': apiKey });
});

it('stops before seller lookup if the active revision changed and rejects missing guards', async () => {
  const changed = new Error('changed');
  const source = await resolve(config, async () => { throw changed; });
  await expect(source.read()).rejects.toBe(changed);
  await expect(resolve(config, undefined as never)).rejects.toMatchObject({ code: 'invalid' });
  expect(http).not.toHaveBeenCalled();
});

it('checks identity and offer scope while keeping seller and platform availability separate', async () => {
  const guard = vi.fn(allowed);
  const source = await resolve(warehouse, guard);
  http.mockResolvedValueOnce(Response.json({ ...identity, warehouses: [{ seller_warehouse_id: 38 }] }))
    .mockResolvedValueOnce(Response.json({ offer_id: 405, seller_warehouse_stock: [{ seller_warehouse_id: 38, quantity_available: 0 }],
      takealot_warehouse_stock: [{ region: 'CPT', quantity_available: -10 }] }));
  const data = await source.read();
  expect(guard).toHaveBeenCalledTimes(2);
  expect(data.rows).toMatchObject([{ key: '405/seller/38', stock: 0 }, { key: '405/takealot/CPT', stock: null }]);
  expect(data.hasMore).toBe(true);
});
