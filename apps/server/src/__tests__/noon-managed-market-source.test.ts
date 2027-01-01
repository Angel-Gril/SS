import { generateKeyPairSync } from 'node:crypto';
import { afterEach, expect, it, vi } from 'vitest';
import { resolveManagedMarketSource } from '../services/managed-market-source.js';

const account = { type: 'apijwt', project_code: 'project-x', key_id: 'fixture-only',
  private_key: generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ type: 'pkcs8', format: 'pem' }).toString() };
const base = { account, action: 'prices', market: 'ae', skus: ['B', 'A'] };
const ok = () => Response.json({}, { headers: { 'set-cookie': 'fixture=synthetic-noon-session' } });
afterEach(() => vi.unstubAllGlobals());
it('parses locally and enforces an owner check before each fixed-endpoint Noon request', async () => {
  const send = vi.fn().mockResolvedValueOnce(ok()).mockResolvedValueOnce(Response.json({ items: [
    { partner_sku: 'A', country_code: 'ae', status: { status_id: 0 }, price: 13.5 },
  ] }));
  vi.stubGlobal('fetch', send);
  const guard = vi.fn().mockResolvedValue(undefined);
  const source = await resolveManagedMarketSource(base, guard);
  expect(source.identity).toBe('project-x');
  expect(source.scopeKey).toBe((await resolveManagedMarketSource({ ...base, skus: ['A', 'B'] }, guard)).scopeKey);
  expect(JSON.stringify(source)).not.toContain('PRIVATE KEY');
  expect(send).not.toHaveBeenCalled();
  const snap = await source.read();
  expect(snap.hasMore).toBe(true);
  expect(snap.rows).toEqual(expect.arrayContaining([expect.objectContaining({ price: 13.5, currency: 'AED' }), expect.objectContaining({ price: null })]));
  expect(guard).toHaveBeenCalledTimes(2);
  expect(send.mock.calls.map(call => call[0])).toEqual(['https://noon-api-gateway.noon.partners/identity/public/v1/api/login',
    'https://noon-api-gateway.noon.partners/pricing/v1/pricing/get']);
});
it('abandons the lookup after login if its revision changed', async () => {
  const send = vi.fn().mockResolvedValueOnce(ok());
  vi.stubGlobal('fetch', send);
  const failure = new Error('changed');
  const check = vi.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(failure);
  const source = await resolveManagedMarketSource(base, check);
  await expect(source.read()).rejects.toBe(failure);
  expect(send).toHaveBeenCalledTimes(1);
});
it('rejects invalid keys, overridden hosts, unknown actions or a forced sandbox environment without a network call', async () => {
  const send = vi.fn();
  vi.stubGlobal('fetch', send);
  for (const change of [{ mode: 'sandbox' }, { url: 'https://example.org' }, { account: { ...account, private_key: 'invalid' } },
    { action: 'publish' }, { market: 'fr' }, { skus: ['A', 'A'] }]) {
    await expect(resolveManagedMarketSource({ ...base, ...change }, async () => {})).rejects.toMatchObject({ code: 'invalid' });
  }
  expect(send).not.toHaveBeenCalled();
});
