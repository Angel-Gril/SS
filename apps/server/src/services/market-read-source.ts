import { createHash } from 'node:crypto';
import { z } from 'zod';
import { checkWildberriesToken, wildberriesId, wildberriesPageSize } from 'shared/wildberries-preview';
import { MarketReadError, type MarketReadSource } from './market-read-contract.js';
import { invalidWildberriesResponse, previewWildberries, WildberriesError } from './wildberries-client.js';

export const sourcePlatform = 'wildberries';

const profile = z.object({
  action: z.literal('stocks'),
  region: z.enum(['cn', 'ru']),
  token: z.string().trim().min(1).max(8192),
  warehouseId: wildberriesId,
  chrtIds: z.array(wildberriesId).min(1).max(wildberriesPageSize).refine(ids => new Set(ids).size === ids.length),
}).strict();

function readError(error: unknown) {
  if (error instanceof MarketReadError) return error;
  if (error instanceof WildberriesError) {
    if (error.status === 429 || error.status === 420) return new MarketReadError('limited');
    if (error.status === 422 || error.status === 400) return new MarketReadError('unauthorized');
    // The existing transport also reports network errors as 502.
    if (error.status === 502 && error.message === invalidWildberriesResponse().message) {
      return new MarketReadError('invalid-response');
    }
  }
  return new MarketReadError('unavailable');
}

export async function resolveMarketReadSource(ownerId: string, raw: unknown): Promise<MarketReadSource> {
  const input = profile.safeParse(raw);
  if (!input.success || !ownerId.trim()) throw new MarketReadError('invalid');
  const { action, region, token, warehouseId, chrtIds } = input.data;
  const auth = { region, environment: 'live', token } as const;
  const checked = checkWildberriesToken(token, auth.environment, action);
  if (!checked.ok) {
    throw new MarketReadError(checked.message.includes('已过期') ? 'unauthorized' : 'invalid');
  }
  chrtIds.sort((a, b) => a - b);
  const binding = createHash('sha256').update(JSON.stringify([
    sourcePlatform, ownerId, action, region, auth.environment, token, warehouseId, chrtIds,
  ])).digest('hex');

  return {
    scope: (region === 'cn' ? '中国站' : '俄罗斯站') + ' · 单个 FBS 仓 · 指定 ' + chrtIds.length + ' 个尺码库存',
    binding,
    async read() {
      try {
        const warehouses = await previewWildberries({ ...auth, operation: 'warehouses' });
        if (warehouses.kind !== 'warehouses') throw new MarketReadError('invalid-response');
        const warehouse = warehouses.rows.find(row => row.id === warehouseId);
        if (warehouse?.deliveryType !== 1 || warehouse.isDeleting !== false || warehouse.isProcessing !== false) {
          throw new MarketReadError('unauthorized');
        }

        // WB uses POST for this read. The adapter rejects duplicate and unrequested IDs,
        // and fills in omitted sizes with a null amount.
        const stocks = await previewWildberries({ ...auth, operation: action, warehouseId, chrtIds });
        if (stocks.kind !== 'stocks' || stocks.warehouseId !== warehouseId) throw new MarketReadError('invalid-response');
        return {
          hasMore: false,
          rows: stocks.rows.map(({ chrtId, amount }) => ({
            key: 'chrtId:' + chrtId,
            warehouse: 'FBS ' + warehouseId,
            stock: amount,
            state: amount === null ? '平台未返回' : '已返回',
          })),
        };
      } catch (error) {
        throw readError(error);
      }
    },
  };
}
