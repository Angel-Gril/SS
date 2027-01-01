import { createHash } from 'node:crypto';
import { z } from 'zod';
import { takealotId, takealotOfferStatus } from 'shared/takealot';
import { MarketReadError, type MarketReadSource, type MarketReadSnapshot } from './market-read-contract.js';
import { previewTakealot, TakealotError } from './takealot.js';

export const sourcePlatform = 'takealot';
const base = z.object({ sellerId: takealotId, apiKey: z.string().min(1).max(512).regex(/^[!-~]+$/u) }).strict();
const profile = z.discriminatedUnion('action', [
  base.extend({ action: z.literal('catalog'), status: takealotOfferStatus.optional() }),
  base.extend({ action: z.literal('warehouse'), offerId: takealotId.max(2_147_483_647) }),
]);

function readError(error: unknown) {
  if (error instanceof MarketReadError) return error;
  if (error instanceof TakealotError) {
    switch (error.code) {
      case 'TAKEALOT_ACCESS_DENIED':
      case 'TAKEALOT_SELLER_MISMATCH':
        return new MarketReadError('unauthorized');
      case 'TAKEALOT_RATE_LIMITED':
        return new MarketReadError('limited');
      case 'TAKEALOT_INVALID_RESPONSE':
        return new MarketReadError('invalid-response');
    }
  }
  return new MarketReadError('unavailable');
}

// The API schema permits integers, but defines no meaning for negative availability.
function availableStock(amount?: number | null) {
  if (amount === undefined || amount === null) return { stock: null };
  return amount < 0 ? { stock: null, state: '平台返回负库存' } : { stock: amount };
}

type Profile = z.infer<typeof profile>;

export function parseTakealotReadProfile(raw: unknown): Profile {
  const parsed = profile.safeParse(raw);
  if (!parsed.success) throw new MarketReadError('invalid');
  return parsed.data;
}

export function takealotReadScope(data: Profile) {
  return data.action === 'catalog' ? '首批目录 · 前 5 页 · 最多 100 个报价' : '报价 ' + data.offerId + ' · 卖家仓与 Takealot 区域可用库存';
}

export async function readTakealotSnapshot(data: Profile, ownerId: string, assertCurrent?: () => Promise<void>): Promise<MarketReadSnapshot> {
  const { sellerId, ...input } = data;
  let interrupted = false;
  const guard = assertCurrent && (async () => {
    try {
      await assertCurrent();
    } catch (error) {
      interrupted = true;
      throw error;
    }
  });
  try {
    const access = { owner: ownerId, actor: ownerId, session: assertCurrent ? 'managed' : 'local' };
    const result = await previewTakealot(input, access, AbortSignal.timeout(12_000), sellerId, guard);
    if (result.action === 'catalog') return {
      hasMore: Boolean(result.nextCursor) || (result.count !== null && result.count > result.items.length),
      rows: result.items.map(row => ({
        key: String(row.offer_id), title: row.title ?? undefined, sellerSku: row.sku ?? undefined,
        // Marketplace v1 SellingPrice is an integer in rand.
        price: row.selling_price ?? null, currency: 'ZAR', state: row.status ?? undefined,
      })),
    };
    if (result.action !== 'warehouse' || input.action !== 'warehouse' || !result.offer) throw new MarketReadError('invalid-response');
    const regions = result.offer.takealot_warehouse_stock;
    if (!result.warehousesReturned && !regions) throw new MarketReadError('invalid-response');
    const prefix = String(input.offerId);
    const rows = [
      ...result.warehouses.map(row => ({
        key: prefix + '/seller/' + row.seller_warehouse_id,
        warehouse: '卖家仓 ' + row.seller_warehouse_id, ...availableStock(row.quantity),
      })),
      ...(regions ?? []).map(row => ({
        key: prefix + '/takealot/' + row.region,
        warehouse: 'Takealot 区域 ' + row.region, ...availableStock(row.quantity_available),
      })),
    ];
    return {
      hasMore: !result.warehousesReturned || result.unlistedStockWarehouseIds.length > 0 || regions == null
        || rows.some(row => row.stock === null),
      rows,
    };
  } catch (error) {
    if (interrupted) throw error;
    throw readError(error);
  }
}

export async function resolveMarketReadSource(ownerId: string, raw: unknown): Promise<MarketReadSource> {
  if (!ownerId.trim()) throw new MarketReadError('invalid');
  const data = parseTakealotReadProfile(raw);
  return {
    binding: createHash('sha256').update(JSON.stringify([ownerId, data])).digest('hex'),
    scope: takealotReadScope(data),
    read: () => readTakealotSnapshot(data, ownerId),
  };
}
