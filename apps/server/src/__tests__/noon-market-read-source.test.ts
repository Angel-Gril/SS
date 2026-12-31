import { expect, it, vi } from 'vitest';
import { NoonError } from '../services/noon-client.js';
import { resolveMarketReadSource } from '../services/market-read-source.js';
const read = vi.hoisted(() => vi.fn());
vi.mock('../services/noon-config.js', () => ({
  localNoonClient: async () => ({ sandboxListingBinding: () => 'fixture', readListingBatch: read }),
}));
it('requires an explicit bounded selection and keeps unreturned values distinct from zero', async () => {
  const input = { action: 'prices', market: 'ae', skus: ['SKU1', 'SKU2'] };
  await expect(resolveMarketReadSource('a', { ...input, mode: 'sandbox' })).rejects.toThrow();
  await expect(resolveMarketReadSource('a', { ...input, skus: [] })).rejects.toThrow();
  const source = await resolveMarketReadSource('a', input);
  read.mockResolvedValueOnce({ rows: [{ sku: 'SKU1', state: 'confirmed', price: 12 }, { sku: 'SKU2', state: 'missing' }] });
  expect(await source.read()).toMatchObject({ hasMore: true, rows: [{ price: 12, currency: 'AED' }, { price: null }] });
  expect(read).toHaveBeenCalledWith({ ...input, mode: 'live-readonly' });
});

it('classifies limits and access failures without exposing the provider message', async () => {
  const source = await resolveMarketReadSource('a', { action: 'prices', market: 'ae', skus: ['SKU1'] });
  read.mockRejectedValueOnce(new NoonError(429, 'private'));
  await expect(source.read()).rejects.toMatchObject({ code: 'limited', message: 'limited' });
  read.mockRejectedValueOnce(new NoonError(502, 'private', 'unauthorized'));
  await expect(source.read()).rejects.toMatchObject({ code: 'unauthorized', message: 'unauthorized' });
});
