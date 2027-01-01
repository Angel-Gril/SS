import { createHash } from 'node:crypto';
import { z } from 'zod';
import { checkWildberriesToken, wildberriesId, wildberriesPageSize } from 'shared/wildberries-preview';
import { MarketReadError, type MarketReadSource, type MarketReadSnapshot } from './market-read-contract.js';
import { invalidWildberriesResponse, previewWildberries, WildberriesError } from './wildberries-client.js';

export const sourcePlatform = 'wildberries';

const base = z.object({
  region: z.enum(['cn', 'ru']),
  token: z.string().trim().min(1).max(8192),
}).strict();
const profile = z.discriminatedUnion('action', [
  base.extend({
    action: z.literal('stocks'),
    warehouseId: wildberriesId,
    chrtIds: z.array(wildberriesId).min(1).max(wildberriesPageSize).refine(ids => new Set(ids).size === ids.length),
  }),
  base.extend({ action: z.literal('cards') }),
]);
type Profile = z.infer<typeof profile>;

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

export function parseWildberriesReadProfile(raw: unknown) {
  const input = profile.safeParse(raw);
  if (!input.success) throw new MarketReadError('invalid');
  const data = input.data;
  const checked = checkWildberriesToken(data.token, 'live', data.action);
  if (!checked.ok) throw new MarketReadError(checked.message.includes('已过期') ? 'unauthorized' : 'invalid');
  if (data.action === 'stocks') data.chrtIds.sort((a, b) => a - b);
  return { data, sid: checked.sid.toLowerCase() };
}

export async function readWildberriesSnapshot(data: Profile, assertCurrent?: () => Promise<void>): Promise<MarketReadSnapshot> {
  const auth = { region: data.region, environment: 'live', token: data.token } as const;
  let interrupted = false;
  const guard = assertCurrent && (async () => {
    try {
      await assertCurrent();
    } catch (error) {
      interrupted = true;
      throw error;
    }
    // The token may have expired while checking the binding or acquiring quota.
    if (!checkWildberriesToken(data.token, 'live', data.action).ok) throw new MarketReadError('unauthorized');
  });
  try {
    if (data.action === 'cards') {
      const page = await previewWildberries({ ...auth, operation: 'cards' }, undefined, guard);
      if (page.kind !== 'cards') throw new MarketReadError('invalid-response');
      return {
        hasMore: page.next !== null,
        rows: page.rows.map(row => ({
          key: 'nmID:' + row.nmID, title: row.title ?? undefined, sellerSku: row.vendorCode,
        })),
      };
    }
    const { warehouseId, chrtIds } = data;
    const warehouses = await previewWildberries({ ...auth, operation: 'warehouses' }, undefined, guard);
    if (warehouses.kind !== 'warehouses') throw new MarketReadError('invalid-response');
    const warehouse = warehouses.rows.find(row => row.id === warehouseId);
    if (warehouse?.deliveryType !== 1 || warehouse.isDeleting !== false || warehouse.isProcessing !== false) {
      throw new MarketReadError('unauthorized');
    }
    // WB uses POST for this read and may omit requested sizes.
    const stocks = await previewWildberries({ ...auth, operation: 'stocks', warehouseId, chrtIds }, undefined, guard);
    if (stocks.kind !== 'stocks' || stocks.warehouseId !== warehouseId) throw new MarketReadError('invalid-response');
    return {
      hasMore: false,
      rows: stocks.rows.map(({ chrtId, amount }) => ({
        key: 'chrtId:' + chrtId, warehouse: 'FBS ' + warehouseId, stock: amount,
        state: amount === null ? '平台未返回' : '已返回',
      })),
    };
  } catch (error) {
    if (interrupted) throw error;
    throw readError(error);
  }
}

export async function resolveMarketReadSource(ownerId: string, raw: unknown): Promise<MarketReadSource> {
  const { data } = parseWildberriesReadProfile(raw);
  if (!ownerId.trim() || data.action !== 'stocks') throw new MarketReadError('invalid');
  const { action, region, token, warehouseId, chrtIds } = data;
  return {
    scope: (region === 'cn' ? '中国站' : '俄罗斯站') + ' · 单个 FBS 仓 · 指定 ' + chrtIds.length + ' 个尺码库存',
    binding: createHash('sha256').update(JSON.stringify([
      sourcePlatform, ownerId, action, region, 'live', token, warehouseId, chrtIds,
    ])).digest('hex'),
    read: () => readWildberriesSnapshot(data),
  };
}
