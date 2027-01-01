import { createHash } from 'node:crypto';
import { z } from 'zod';
import { decrypt, encrypt } from '../lib/crypto.js';
import { exportTakealotCatalog } from './takealot-catalog-export.js';
import {
  takealotCatalogFields, takealotCatalogOffer, takealotId, takealotRegion,
  takealotOffer, takealotOfferFields, takealotOfferStatus, takealotSeller,
  takealotSale, takealotStock, type TakealotPreview,
  takealotWarehouseOffer, takealotWarehouseSeller,
  takealotShipment, takealotShipmentDetail, takealotShipmentFilter, takealotShipmentType,
} from 'shared/takealot';

const failures = {
  TAKEALOT_CURSOR_INVALID: [400, '翻页信息不匹配或已过期，请使用同一店铺的 API Key 重新查询'],
  TAKEALOT_NOT_FOUND: [404, 'Takealot 未返回此店铺的报价或发货任务'],
  TAKEALOT_SELLER_MISMATCH: [409, 'API Key 对应卖家与此前查询不一致，请重新查询'],
  TAKEALOT_STOCK_UNAVAILABLE: [422, '当前店铺、报价或仓库状态无法预检库存调整，请重新查询'],
  TAKEALOT_STOCK_CHANGED: [409, '平台库存已变化，请重新查询仓库并核对数量'],
  TAKEALOT_ACCESS_DENIED: [422, 'Takealot 拒绝访问，请核对 API Key 和店铺权限'],
  TAKEALOT_RATE_LIMITED: [429, 'Takealot 请求频率已达上限，请稍后重试'],
  TAKEALOT_TIMEOUT: [504, 'Takealot 响应超时，请稍后重试'],
  TAKEALOT_INVALID_RESPONSE: [502, 'Takealot 返回的数据格式或大小异常，请稍后重试'],
  TAKEALOT_UNAVAILABLE: [502, '暂时无法读取 Takealot 数据，请稍后重试'],
} as const;

export class TakealotError extends Error {
  readonly status: number;
  constructor(readonly code: keyof typeof failures) {
    super(failures[code][1]);
    this.status = failures[code][0];
  }
}

const apiKey = z.string().min(1).max(512).regex(/^[!-~]+$/u);
const cursor = z.string().min(1).max(6_144).optional();
const offerId = takealotId.max(2_147_483_647);
const stockQty = z.number().int().nonnegative().max(2_147_483_647);
export const takealotInput = z.discriminatedUnion('action', [
  z.object({ action: z.literal('seller'), apiKey }).strict(),
  z.object({ action: z.literal('warehouse'), apiKey, offerId: offerId.optional() }).strict(),
  z.object({
    action: z.literal('stock-check'), apiKey, sellerId: takealotId, offerId, warehouseId: takealotId, expected: stockQty, target: stockQty,
  }).strict(),
  z.object({ action: z.literal('catalog'), apiKey, cursor, status: takealotOfferStatus.optional(), exportCsv: z.literal(true).optional() }).strict(),
  z.object({ action: z.literal('offers'), apiKey, cursor, status: takealotOfferStatus.optional() }).strict(),
  z.object({ action: z.literal('shipment-detail'), apiKey, shipmentId: takealotId, sellerId: takealotId }).strict(),
  z.object({ action: z.literal('shipments'), apiKey, cursor, shipmentType: takealotShipmentType.optional(), state: takealotShipmentFilter.optional() }).strict(),
  z.object({ action: z.literal('sales'), apiKey, cursor, from: z.string().date(), to: z.string().date(),
    orderId: takealotId.optional(), stockSourceRegion: takealotRegion.optional() }).strict(),
]).refine(input => {
  if (input.action !== 'sales') return true;
  const span = Date.parse(input.to) - Date.parse(input.from);
  return span >= 0 && span < 30 * 86_400_000;
});
const PAGE_SIZE = 20;
const continuation = z.string().min(1).max(2_048).regex(/^[!-~]+$/u);
const pageFields = z.object({
  continuation_token: continuation.nullish(),
  count: z.number().int().safe().nonnegative().nullish(),
});

type Access = { owner: string; actor: string; session: string };
type Input = z.infer<typeof takealotInput>;
const cursorData = z.object({
  scope: z.string(),
  seller: takealotSeller.shape.seller_id,
  token: continuation,
  expires: z.number().int(),
  lastOfferId: takealotId.optional(),
}).strict();

function readCursor(value: string, scope: string) {
  try {
    const result = cursorData.parse(JSON.parse(decrypt(value)));
    if (result.scope === scope && result.expires > Date.now()) return result;
  } catch { /* Never expose decoder details. */ }
  throw new TakealotError('TAKEALOT_CURSOR_INVALID');
}

const salesPage = pageFields.extend({ items: z.array(takealotSale).max(PAGE_SIZE) });
const offersPage = pageFields.extend({ items: z.array(takealotOffer).max(PAGE_SIZE) });
const shipmentsPage = pageFields.extend({ items: z.array(takealotShipment).max(PAGE_SIZE) });
const catalogPage = pageFields.extend({ items: z.array(takealotCatalogOffer).max(PAGE_SIZE) });
const CATALOG_PAGE_LIMIT = 5;
const MAX_BYTES = 512 * 1024;

async function readJson(response: Response): Promise<unknown> {
  if (!response.body || Number(response.headers.get('content-length')) > MAX_BYTES
    || response.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() !== 'application/json') {
    void response.body?.cancel().catch(() => {});
    throw new TakealotError('TAKEALOT_INVALID_RESPONSE');
  }
  const reader = response.body.getReader();
  const parts: Uint8Array[] = [];
  let bytes = 0;
  try {
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      bytes += part.value.byteLength;
      if (bytes > MAX_BYTES) {
        void reader.cancel().catch(() => {});
        throw new TakealotError('TAKEALOT_INVALID_RESPONSE');
      }
      parts.push(part.value);
    }
  } finally {
    reader.releaseLock();
  }
  try {
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(parts)));
  } catch {
    throw new TakealotError('TAKEALOT_INVALID_RESPONSE');
  }
}

const ENDPOINT = 'https://marketplace-api.takealot.com/v1/';

// Scan only the validated, bounded projection, never traverse arbitrary upstream objects.
function echoesKey(value: unknown, key: string): boolean {
  if (typeof value === 'string') return value.includes(key);
  return value !== null && typeof value === 'object' && Object.values(value).some(item => echoesKey(item, key));
}

type ReadGuard = () => Promise<void>;
async function readTakealot<T>(
  url: URL, key: string, signal: AbortSignal, schema: z.ZodType<T>, assertCurrent?: ReadGuard,
): Promise<T> {
  signal.throwIfAborted();
  if (assertCurrent) {
    await assertCurrent();
    signal.throwIfAborted();
  }
  const response = await fetch(url.href, {
    method: 'GET',
    headers: { Accept: 'application/json', 'X-API-Key': key, 'Cache-Control': 'no-store' },
    redirect: 'error',
    credentials: 'omit',
    signal,
  });
  if (response.status !== 200) {
    void response.body?.cancel().catch(() => {});
    if (response.status === 401 || response.status === 403) throw new TakealotError('TAKEALOT_ACCESS_DENIED');
    if (response.status === 404) throw new TakealotError('TAKEALOT_NOT_FOUND');
    if (response.status === 429) throw new TakealotError('TAKEALOT_RATE_LIMITED');
    throw new TakealotError('TAKEALOT_UNAVAILABLE');
  }
  const result = schema.safeParse(await readJson(response));
  if (!result.success || echoesKey(result.data, key)) throw new TakealotError('TAKEALOT_INVALID_RESPONSE');
  return result.data;
}

async function readWarehouseOffer(offerId: number, key: string, signal: AbortSignal, assertCurrent?: ReadGuard) {
  const detail = new URL(`offers/${offerId}`, ENDPOINT);
  for (const field of Object.keys(takealotCatalogFields.shape)) detail.searchParams.append('fields', field);
  for (const field of [...Object.keys(takealotStock.shape), 'replenishment_blocks']) detail.searchParams.append('expands', field);
  const offer = await readTakealot(detail, key, signal, takealotWarehouseOffer, assertCurrent);
  const stocks = offer.seller_warehouse_stock;
  const regions = offer.takealot_warehouse_stock;
  if (offer.offer_id !== offerId
      || (stocks && new Set(stocks.map(row => row.seller_warehouse_id)).size !== stocks.length)
      || (regions && new Set(regions.map(row => row.region)).size !== regions.length)) {
    throw new TakealotError('TAKEALOT_INVALID_RESPONSE');
  }
  return offer;
}

export async function previewTakealot(
  input: Input, access: Access, cancelled: AbortSignal, expectedSeller?: number, assertCurrent?: ReadGuard,
): Promise<TakealotPreview> {
  // Keep the platform token opaque. Only a digest of the account, session and request is encrypted with it.
  const scope = createHash('sha256').update(JSON.stringify(['takealot-v1', access, { ...input, cursor: undefined, exportCsv: undefined }])).digest('hex');
  const previous = 'cursor' in input && input.cursor ? readCursor(input.cursor, scope) : undefined;
  const signal = AbortSignal.any([cancelled, AbortSignal.timeout(12_000)]);
  const identity = new URL('seller', ENDPOINT);
  for (const field of Object.keys(takealotSeller.shape)) identity.searchParams.append('fields', field);
  if (input.action === 'warehouse' || input.action === 'stock-check') {
    identity.searchParams.append('fields', 'leadtime_enabled');
    identity.searchParams.set('expands', 'warehouses');
    const identityData = await readTakealot(identity, input.apiKey, signal, takealotWarehouseSeller, assertCurrent);
    const { warehouses, leadtime_enabled, ...seller } = identityData;
    if (expectedSeller !== undefined && expectedSeller !== seller.seller_id) throw new TakealotError('TAKEALOT_SELLER_MISMATCH');
    if (input.action === 'stock-check' && input.sellerId !== seller.seller_id) throw new TakealotError('TAKEALOT_SELLER_MISMATCH');
    const offer = input.offerId === undefined ? null : await readWarehouseOffer(input.offerId, input.apiKey, signal, assertCurrent);
    const indexed = new Map((offer?.seller_warehouse_stock ?? []).map(row => [row.seller_warehouse_id, row.quantity_available]));
    const declared = new Set((warehouses ?? []).map(row => row.seller_warehouse_id));
    if (declared.size !== (warehouses?.length ?? 0)) throw new TakealotError('TAKEALOT_INVALID_RESPONSE');
    if (input.action === 'stock-check') {
      const current = stockQty.safeParse(indexed.get(input.warehouseId));
      if (leadtime_enabled !== true || seller.on_vacation !== false || !declared.has(input.warehouseId) || !current.success || offer?.status === 'disabled_by_takealot') {
        throw new TakealotError('TAKEALOT_STOCK_UNAVAILABLE');
      }
      if (current.data !== input.expected) throw new TakealotError('TAKEALOT_STOCK_CHANGED');
      const { target, offerId, warehouseId } = input;
      return {
        action: input.action, seller, offerId, warehouseId, current: current.data, target,
        difference: target - current.data, dispatched: false,
        request: target === current.data ? null : {
          method: 'PATCH', path: `/v1/offers/${offerId}`,
          body: { seller_warehouse_stock: [{ seller_warehouse_id: warehouseId, quantity_available: target }] },
        },
      };
    }
    return {
      action: input.action, seller, offer, warehousesReturned: Array.isArray(warehouses),
      leadtimeEnabled: leadtime_enabled ?? null,
      warehouses: (warehouses ?? []).map(row => ({ ...row, quantity: indexed.get(row.seller_warehouse_id) ?? null })),
      unlistedStockWarehouseIds: [...indexed.keys()].filter(id => !declared.has(id)),
    };
  }
  const seller = await readTakealot(identity, input.apiKey, signal, takealotSeller, assertCurrent);
  if (expectedSeller !== undefined && expectedSeller !== seller.seller_id) throw new TakealotError('TAKEALOT_SELLER_MISMATCH');
  if (input.action === 'seller') return { action: input.action, seller };
  if (input.action === 'shipment-detail') {
    if (input.sellerId !== seller.seller_id) throw new TakealotError('TAKEALOT_SELLER_MISMATCH');
    const detail = new URL(`shipments/${input.shipmentId}`, ENDPOINT);
    for (const field of Object.keys(takealotShipment.shape)) detail.searchParams.append('fields', field);
    detail.searchParams.append('expands', 'shipment_items');
    detail.searchParams.append('expands', 'booking');
    const shipment = await readTakealot(detail, input.apiKey, signal, takealotShipmentDetail, assertCurrent);
    if (shipment.shipment_id !== input.shipmentId) throw new TakealotError('TAKEALOT_INVALID_RESPONSE');
    return { action: input.action, seller, shipment };
  }

  if (previous && previous.seller !== seller.seller_id) throw new TakealotError('TAKEALOT_CURSOR_INVALID');
  const url = new URL(input.action === 'catalog' ? 'offers' : input.action, ENDPOINT);
  if (previous) url.searchParams.set('continuation_token', previous.token);
  const nextCursor = (token?: string | null, lastOfferId?: number) => {
    if (!token) return null;
    if (token === previous?.token) throw new TakealotError('TAKEALOT_INVALID_RESPONSE');
    return encrypt(JSON.stringify({ scope, seller: seller.seller_id, token, lastOfferId, expires: Date.now() + 10 * 60_000 }));
  };
  url.searchParams.set('limit', String(PAGE_SIZE));
  url.searchParams.set('include_count', 'true');
  if (input.action === 'shipments') {
    if (input.shipmentType) url.searchParams.set('shipment_type__in', input.shipmentType);
    if (input.state) {
      url.searchParams.set('cancelled', String(input.state === 'cancelled'));
      if (input.state !== 'cancelled') url.searchParams.set('shipped', String(input.state === 'shipped'));
    }
    for (const field of Object.keys(takealotShipment.shape)) url.searchParams.append('fields', field);
    const page = await readTakealot(url, input.apiKey, signal, shipmentsPage, assertCurrent);
    return { action: input.action, seller, items: page.items, count: page.count ?? null, nextCursor: nextCursor(page.continuation_token) };
  }
  if (input.action === 'sales') {
    url.searchParams.set('order_date__gte', input.from);
    url.searchParams.set('order_date__lte', input.to);
    if (input.orderId !== undefined) url.searchParams.set('order_id', String(input.orderId));
    if (input.stockSourceRegion) url.searchParams.set('stock_source_region', input.stockSourceRegion);
    for (const field of Object.keys(takealotSale.shape)) url.searchParams.append('fields', field);
    const page = await readTakealot(url, input.apiKey, signal, salesPage, assertCurrent);
    return { action: input.action, seller, items: page.items, count: page.count ?? null, nextCursor: nextCursor(page.continuation_token) };
  }
  if (input.status) url.searchParams.set('status', input.status);
  if (input.action === 'catalog') {
    url.searchParams.set('order_by', 'offer_id');
    for (const field of Object.keys(takealotCatalogFields.shape)) url.searchParams.append('fields', field);
    for (const field of Object.keys(takealotStock.shape)) url.searchParams.append('expands', field);
    const items: z.infer<typeof takealotCatalogOffer>[] = [];
    const seenTokens = new Set<string>(previous ? [previous.token] : []);
    let count: number | null = null;
    let pagesRead = 0;
    let lastOfferId = previous?.lastOfferId;
    let continuationToken: string | null = null;
    do {
      const page = await readTakealot(url, input.apiKey, signal, catalogPage, assertCurrent);
      if (pagesRead === 0) count = page.count ?? null;
      pagesRead += 1;
      for (const item of page.items) {
        if (assertCurrent && input.status && item.status !== input.status) throw new TakealotError('TAKEALOT_INVALID_RESPONSE');
        if (lastOfferId !== undefined && item.offer_id <= lastOfferId) throw new TakealotError('TAKEALOT_INVALID_RESPONSE');
        lastOfferId = item.offer_id;
        items.push(item);
      }
      continuationToken = page.continuation_token ?? null;
      if (!continuationToken) break;
      if (seenTokens.has(continuationToken)) throw new TakealotError('TAKEALOT_INVALID_RESPONSE');
      seenTokens.add(continuationToken);
      url.searchParams.set('continuation_token', continuationToken);
      url.searchParams.delete('include_count');
    } while (pagesRead < CATALOG_PAGE_LIMIT);
    return {
      action: input.action, seller, items, pagesRead, count, nextCursor: nextCursor(continuationToken, lastOfferId),
      ...(input.exportCsv ? { csv: exportTakealotCatalog(seller.seller_id, items) } : {}),
    };
  }
  for (const field of Object.keys(takealotOfferFields.shape)) url.searchParams.append('fields', field);
  for (const field of Object.keys(takealotStock.shape)) url.searchParams.append('expands', field);
  const page = await readTakealot(url, input.apiKey, signal, offersPage, assertCurrent);
  return { action: input.action, seller, items: page.items, count: page.count ?? null, nextCursor: nextCursor(page.continuation_token) };
}
