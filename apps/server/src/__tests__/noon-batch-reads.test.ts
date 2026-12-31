import { generateKeyPairSync } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { NoonClient } from '../services/noon-client.js';
import { noonBatchLookup } from 'shared/noon-batch-reads';

const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const credentials = { private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
  key_id: 'fake-key', project_code: 'PRJ-SYNTHETIC' };
const price = { action: 'prices' as const, mode: 'live-readonly' as const, market: 'ae' as const, skus: ['SKU-1', 'SKU-2', 'SKU-3'] };
const inventory = { action: 'warehouseStock' as const, mode: 'live-readonly' as const, warehouse: 'S-1', skus: price.skus };
const success = { status_id: 0, status_code: 'OK' };

function fixture(items: unknown[]) {
  const send = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json({}, { headers: { 'set-cookie': 'sid=example_fixture_cookie' } }))
    .mockResolvedValueOnce(Response.json({ items }));
  return { client: new NoonClient(credentials, 'live-readonly', send), send };
}

describe('Noon 官方按 SKU 批量查询', () => {
  it('makes one exact read for a country, preserves row order, missing price and disabled offers', async () => {
    const { client, send } = fixture([
      { partner_sku: 'SKU-2', country_code: 'ae', status: success, price: 32, msrp: 40, is_active: false, extra: 'should-not-appear' },
      { partner_sku: 'SKU-1', country_code: 'ae', status: success, price: null },
    ]);
    const page = await client.readListingBatch(price);
    expect(send).toHaveBeenCalledTimes(2);
    expect(send.mock.calls[1]![0]).toBe('https://noon-api-gateway.noon.partners/pricing/v1/pricing/get');
    expect(JSON.parse(String(send.mock.calls[1]![1]!.body))).toEqual({ items: price.skus.map(partner_sku => ({ partner_sku, country_code: 'ae' })) });
    expect(page.rows).toEqual([
      { sku: 'SKU-1', state: 'confirmed', price: null, msrp: null, active: null },
      { sku: 'SKU-2', state: 'confirmed', price: 32, msrp: 40, active: false },
      { sku: 'SKU-3', state: 'missing' },
    ]);
  });
  it('retains zero stock and row failures separately instead of synthesizing stock', async () => {
    const { client, send } = fixture([
      { partner_sku: 'SKU-1', warehouse_code: 'S-1', status: success, qty: 0 },
      { partner_sku: 'SKU-2', warehouse_code: 'S-1', status: { status_id: 3, message: 'secret' }, qty: 99 },
    ]);
    const page = await client.readListingBatch(inventory);
    expect(send.mock.calls[1]![0]).toBe('https://noon-api-gateway.noon.partners/stock/v1/stock-list');
    expect(page.rows).toEqual([
      { sku: 'SKU-1', state: 'confirmed', quantity: 0, updatedAt: null },
      { sku: 'SKU-2', state: 'rejected' }, { sku: 'SKU-3', state: 'missing' },
    ]);
  });
  it('does not accept extra rows, duplicates, country mismatch or unknown quantity on a successful row', async () => {
    const row = { partner_sku: 'SKU-1', status: success, country_code: 'ae', price: 20 };
    for (const items of [[row, row], [{ ...row, partner_sku: 'FOREIGN' }], [{ ...row, country_code: 'eg' }]]) {
      await expect(fixture(items).client.readListingBatch(price)).rejects.toMatchObject({ status: 502 });
    }
    await expect(fixture([{ partner_sku: 'SKU-1', warehouse_code: 'S-1', status: success }]).client.readListingBatch(inventory)).rejects.toMatchObject({ status: 502 });
  });
  it('rejects over-limit, repeated and malformed IDs or mixed scopes before an outbound request', async () => {
    const { client, send } = fixture([]);
    for (const bad of [
      { ...price, skus: [] }, { ...price, skus: ['a', 'a '] },
      { ...inventory, market: 'ae' }, { ...price, skus: Array.from({ length: 21 }, (_, index) => 'Sku' + index) },
      { ...price, market: 'ru' }, { ...price, skus: ['../a'] },
    ]) expect(noonBatchLookup.safeParse(bad).success).toBe(false);
    await expect(client.readListingBatch({ ...price, mode: 'sandbox' })).rejects.toMatchObject({ status: 400 });
    expect(send).not.toHaveBeenCalled();
  });
});
