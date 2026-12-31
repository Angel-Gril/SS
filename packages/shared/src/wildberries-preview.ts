import { z } from 'zod';

export const wildberriesPageSize = 20;
export const wildberriesId = z.number().int().safe().positive();
export const wildberriesTime = z.string().max(45).datetime({ offset: true });
const cardCursor = z.object({ updatedAt: wildberriesTime, nmID: wildberriesId }).strict();
const orderCursor = z.object({ next: wildberriesId, until: wildberriesId }).strict();
const base = z.object({
  region: z.enum(['cn', 'ru']),
  environment: z.enum(['sandbox', 'live']),
  token: z.string().trim().min(1).max(8192),
}).strict();

export const wildberriesRequest = z.discriminatedUnion('operation', [
  base.extend({ operation: z.literal('check-content') }),
  base.extend({ operation: z.literal('check-marketplace') }),
  base.extend({ operation: z.literal('cards'), cursor: cardCursor.optional() }),
  base.extend({ operation: z.literal('orders'), cursor: orderCursor.optional() }),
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
});
export const wildberriesOrder = z.object({
  id: wildberriesId,
  article: z.string().max(255),
  nmId: wildberriesId,
  warehouseId: wildberriesId,
  createdAt: wildberriesTime,
  deliveryType: z.string().max(50),
});
export const wildberriesStatus = z.object({
  id: wildberriesId,
  supplierStatus: z.string().regex(/^[a-z_]{1,64}$/u),
  wbStatus: z.string().regex(/^[a-z_]{1,64}$/u),
});

export type WildberriesPreview =
  | { kind: 'check'; category: 'Content' | 'Marketplace'; checkedAt: string; expiresAt: number }
  | { kind: 'cards'; rows: z.infer<typeof wildberriesCard>[]; next: z.infer<typeof cardCursor> | null }
  | {
    kind: 'orders';
    rows: (z.infer<typeof wildberriesOrder> & Partial<z.infer<typeof wildberriesStatus>>)[];
    next: z.infer<typeof orderCursor> | null;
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

export function wildberriesCategory(operation: WildberriesOperation): 'Content' | 'Marketplace' {
  return operation === 'cards' || operation === 'check-content' ? 'Content' : 'Marketplace';
}

// This is a rejection-only preflight. WB authenticates the unmodified token on every read.
export function checkWildberriesToken(
  token: string,
  environment: WildberriesRequest['environment'],
  operation: WildberriesOperation,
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
    const category = wildberriesCategory(operation);
    if (!enabled(category === 'Content' ? 1 : 4)) return { ok: false, message: '请为只读 Base 令牌开通 ' + category + ' 权限。' };
  }
  return { ok: true, sid: data.sid, expiresAt: data.exp };
}
