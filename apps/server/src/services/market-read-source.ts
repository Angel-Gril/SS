import { createHash } from 'node:crypto';
import { noonBatchLookup } from 'shared/noon-batch-reads';
import type { NoonBatchLookup } from 'shared/noon-batch-reads';
import { type NoonClient, NoonError } from './noon-client.js';
import { localNoonClient } from './noon-config.js';
import { MarketReadError, type MarketReadSource } from './market-read-contract.js';

export const sourcePlatform = 'noon';
export async function resolveMarketReadSource(ownerId: string, raw: unknown): Promise<MarketReadSource> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || 'mode' in raw) throw new MarketReadError('invalid');
  const parsed = noonBatchLookup.safeParse({ ...raw, mode: 'live-readonly' });
  if (!parsed.success || !ownerId.trim()) throw new MarketReadError('invalid');
  const input = parsed.data;
  const client = await localNoonClient(ownerId, 'live-readonly');
  return {
    binding: createHash('sha256').update(JSON.stringify([ownerId, input, client.sandboxListingBinding()])).digest('hex'),
    scope: input.skus.length + (input.action === 'prices' ? ' 个 SKU · 站点价格' : ' 个 SKU · 单仓库存'),
    read: () => readNoonSnapshot(client, input),
  };
}

export async function readNoonSnapshot(client: Pick<NoonClient, 'readListingBatch'>, input: NoonBatchLookup) {
  const { rows } = await client.readListingBatch(input).catch((error: unknown) => {
    if (error instanceof NoonError) {
      if (error.status === 429) throw new MarketReadError('limited');
      if (error.reason) throw new MarketReadError(error.reason);
      if (error.status === 400) throw new MarketReadError('invalid');
    }
    throw new MarketReadError('unavailable');
  });
  return {
    hasMore: rows.some(row => row.state !== 'confirmed'),
    rows: rows.map(row => {
      const common = { key: row.sku, sellerSku: row.sku, state: row.state };
      if (input.action === 'warehouseStock') return {
        ...common, warehouse: input.warehouse, stock: 'quantity' in row ? row.quantity : null,
      };
      return {
        ...common, currency: { ae: 'AED', sa: 'SAR', eg: 'EGP' }[input.market],
        price: 'price' in row ? row.price : null,
        state: 'active' in row && row.active === false ? 'inactive' : row.state,
      };
    }),
  };
}
