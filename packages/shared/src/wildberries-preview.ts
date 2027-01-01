import { z } from 'zod';

export const wildberriesPageSize = 20;
export const wildberriesId = z.number().int().safe().positive();
export const wildberriesTime = z.string().max(45).datetime({ offset: true });
const cardCursor = z.object({ updatedAt: wildberriesTime, nmID: wildberriesId }).strict();
const orderCursor = z.object({ next: wildberriesId, until: wildberriesId }).strict();
const priceCursor = z.object({ offset: z.number().int().min(0).max(2_147_483_647) }).strict();
export const wildberriesStockAmount = z.number().int().min(0).max(100_000);
export const wildberriesDiscount = z.number().int().min(0).max(99);
const stockIDs = z.array(wildberriesId).min(1).max(wildberriesPageSize).refine(ids => new Set(ids).size === ids.length);
const price = z.number().finite().positive().max(1_000_000_000);
const currency = z.string().regex(/^[A-Z]{3}$/u);
const changeBinding = { changeId: z.string().uuid(), change: z.enum(['stock', 'price']) };
const base = z.object({
  region: z.enum(['cn', 'ru']),
  environment: z.enum(['sandbox', 'live']),
  token: z.string().trim().min(1).max(8192),
}).strict();

export const wildberriesRequest = z.discriminatedUnion('operation', [
  base.extend({ operation: z.literal('check-content') }),
  base.extend({ operation: z.literal('check-marketplace') }),
  base.extend({ operation: z.literal('check-prices') }),
  base.extend({ operation: z.literal('cards'), cursor: cardCursor.optional() }),
  base.extend({ operation: z.literal('orders'), cursor: orderCursor.optional() }),
  base.extend({ operation: z.literal('prices'), cursor: priceCursor.optional(), nmId: wildberriesId.optional() }),
  base.extend({ operation: z.literal('warehouses') }),
  base.extend({ operation: z.literal('stocks'), warehouseId: wildberriesId, chrtIds: stockIDs }),
  base.extend({ operation: z.literal('order-label'), orderId: wildberriesId,
    cursor: z.object({ next: z.number().int().safe().nonnegative(), until: wildberriesId }).strict().optional() }),
  base.extend({ operation: z.literal('preview-stock-change'), warehouseId: wildberriesId, chrtId: wildberriesId, expectedAmount: wildberriesStockAmount, amount: wildberriesStockAmount }),
  base.extend({ operation: z.literal('preview-price-change'), nmId: wildberriesId, currency, expectedPrice: price, expectedDiscount: wildberriesDiscount,
    price: price.int().optional(), discount: wildberriesDiscount.optional() }),
  base.extend({ operation: z.literal('confirm-change'), ...changeBinding, confirm: z.literal(true) }),
  base.extend({ operation: z.literal('inspect-change'), ...changeBinding }),
]);

export type WildberriesRequest = z.infer<typeof wildberriesRequest>;
export type WildberriesOperation = WildberriesRequest['operation'];

export const wildberriesCard = z.object({
  nmID: wildberriesId,
  title: z.string().max(500).nullish(),
  vendorCode: z.string().max(255),
  subjectName: z.string().max(300).nullish(),
  brand: z.string().max(255).nullish(),
  updatedAt: wildberriesTime,
  sizes: z.array(z.object({ chrtID: wildberriesId, techSize: z.string().max(80).optional() })).max(300).optional(),
});
export const wildberriesOrder = z.object({
  id: wildberriesId,
  article: z.string().max(255),
  nmId: wildberriesId,
  warehouseId: wildberriesId,
  createdAt: wildberriesTime,
  deliveryType: z.string().max(50),
  crossBorderType: z.union([z.literal(0), z.literal(1)]).nullish(),
});
export const wildberriesStatus = z.object({
  id: wildberriesId,
  supplierStatus: z.string().regex(/^[a-z_]{1,64}$/u),
  wbStatus: z.string().regex(/^[a-z_]{1,64}$/u),
});

export const wildberriesPrice = z.object({
  nmID: wildberriesId,
  vendorCode: z.string().max(255),
  currencyIsoCode4217: currency,
  discount: wildberriesDiscount,
  clubDiscount: wildberriesDiscount.nullish(),
  editableSizePrice: z.boolean(),
  sizes: z.array(z.object({
    sizeID: wildberriesId, price, discountedPrice: z.number().finite().nonnegative().max(1_000_000_000),
    techSizeName: z.string().max(80), clubDiscountedPrice: z.number().finite().nonnegative().max(1_000_000_000).nullish(),
  })).max(300),
});

export const wildberriesWarehouse = z.object({
  id: wildberriesId,
  name: z.string().max(255),
  officeId: wildberriesId.nullish(),
  cargoType: z.number().int().min(1).max(3).nullish(),
  deliveryType: z.number().int().min(1).max(20).nullish(),
  isProcessing: z.boolean().optional(),
  isDeleting: z.boolean().optional(),
});

type WildberriesCategory = 'Content' | 'Marketplace' | 'Prices and Discounts';
export type WildberriesChangePreview = {
  kind: 'change-preview';
  changeId: string | null;
  expiresAt: string | null;
  note: string;
} & ({
  change: 'stock';
  before: { amount: number };
  after: { amount: number };
  request: { method: 'PUT'; path: string; body: { stocks: { chrtId: number; amount: number }[] } };
} | {
  change: 'price';
  before: { price: number; discount: number; currency: string };
  after: { price: number; discount: number; currency: string };
  request: { method: 'POST'; path: '/api/v2/upload/task'; body: { data: { nmID: number; price?: number; discount?: number }[] } };
});

export type WildberriesChangeResult = {
  kind: 'change-result';
  changeId: string;
  change: 'stock' | 'price';
  state: 'not-sent' | 'submitting' | 'pending' | 'unknown' | 'verified' | 'rejected';
  message: string;
  uploadId?: number;
};

export type WildberriesLabel = {
  kind: 'order-label';
  orderId: number;
  format: 'png' | 'pdf';
  state: 'pending' | 'ready';
  file?: string;
};

export type WildberriesPreview =
  | { kind: 'check'; category: WildberriesCategory; checkedAt: string; expiresAt: number }
  | { kind: 'prices'; rows: z.infer<typeof wildberriesPrice>[]; next: z.infer<typeof priceCursor> | null }
  | { kind: 'warehouses'; rows: z.infer<typeof wildberriesWarehouse>[] }
  | { kind: 'stocks'; warehouseId: number; rows: { chrtId: number; amount: number | null }[] }
  | WildberriesChangePreview | WildberriesChangeResult | WildberriesLabel
  | { kind: 'cards'; rows: z.infer<typeof wildberriesCard>[]; next: z.infer<typeof cardCursor> | null }
  | {
    kind: 'orders';
    rows: (z.infer<typeof wildberriesOrder> & Partial<z.infer<typeof wildberriesStatus>>)[];
    next: z.infer<typeof orderCursor> | null;
    windowEnd?: number;
    statusNotice: string | null;
  };

const claims = z.object({
  acc: z.number().int(),
  t: z.boolean(),
  exp: z.number().int().positive().max(253402300799),
  sid: z.string().uuid(),
  s: z.number().int().safe().nonnegative().optional(),
  for: z.never().optional(),
});

export function wildberriesCategory(operation: WildberriesOperation, change?: 'stock' | 'price'): WildberriesCategory {
  if (operation === 'cards' || operation === 'check-content') return 'Content';
  if (operation === 'prices' || operation === 'check-prices' || operation === 'preview-price-change'
    || ((operation === 'confirm-change' || operation === 'inspect-change') && change === 'price')) return 'Prices and Discounts';
  return 'Marketplace';
}

// This is a rejection-only preflight. WB authenticates the unmodified token on every read.
export function checkWildberriesToken(
  token: string,
  environment: WildberriesRequest['environment'],
  operation: WildberriesOperation,
  change?: 'stock' | 'price',
): { ok: true; sid: string; expiresAt: number } | { ok: false; message: string } {
  const invalid = { ok: false as const, message: '请粘贴完整的 WB API 令牌，不要附加 Bearer 或其他文字。' };
  if (token.length > 8192 || !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/u.test(token)) return invalid;
  let data: z.infer<typeof claims>;
  try {
    const payload = token.split('.')[1]!.replace(/-/gu, '+').replace(/_/gu, '/');
    const bytes = Uint8Array.from(atob(payload), c => c.charCodeAt(0));
    const decoded = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
    if (decoded?.acc === 3 || decoded?.acc === 4 || decoded?.for !== undefined) {
      return { ok: false, message: '请勿提交个人令牌或绑定其他服务的令牌。仅支持 Test 和只读 Base。' };
    }
    data = claims.parse(decoded);
  } catch {
    return invalid;
  }
  if (data.exp <= Date.now() / 1000) return { ok: false, message: 'WB 令牌已过期，请在卖家后台重新创建。' };
  if (environment === 'sandbox') {
    if (data.acc !== 2 || !data.t) return { ok: false, message: '沙箱仅接受 Test 令牌。' };
  } else {
    if (data.acc !== 1 || data.t) return { ok: false, message: '正式店铺仅接受只读 Base 令牌。' };
    // WB documents bit positions, not permission ordinals. Test tokens cover all sandbox categories.
    const enabled = (position: number) => Math.floor((data.s ?? 0) / 2 ** position) % 2 === 1;
    if (!enabled(30)) return { ok: false, message: '请使用只读 Base 令牌，勿授予写入权限。' };
    const category = wildberriesCategory(operation, change);
    if (!enabled(category === 'Content' ? 1 : category === 'Prices and Discounts' ? 3 : 4)) return { ok: false, message: '请为只读 Base 令牌开通 ' + category + ' 权限。' };
  }
  return { ok: true, sid: data.sid, expiresAt: data.exp };
}
