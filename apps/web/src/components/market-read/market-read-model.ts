import { z } from 'zod';
import type { DashboardSessionResult } from '@/lib/dashboard-session';

const short = z.string().max(2048);
const time = z.string().datetime({ offset: true });
const row = z.object({
  key: z.string().trim().min(1).max(1024),
  title: short.optional(),
  sellerSku: short.optional(),
  price: z.number().finite().nonnegative().nullable().optional(),
  currency: z.string().regex(/^[A-Z]{3}$/u).optional(),
  stock: z.number().int().safe().nonnegative().nullable().optional(),
  warehouse: short.optional(),
  state: short.optional(),
});
const snapshot = z.object({
  at: time,
  hasMore: z.boolean(),
  coverage: z.enum(['complete', 'partial']).optional(),
  rows: z.array(row).max(200).refine(rows => new Set(rows.map(item => item.key)).size === rows.length),
});
const view = z.object({
  scope: z.string().trim().min(1).max(512),
  retryAfter: z.number().int().min(0).max(86_400),
  intervalMinutes: z.number().int().min(15).max(1440),
  automatic: z.boolean().optional(),
  lastRead: snapshot.nullable(),
  lastComplete: snapshot.nullish(),
  runs: z.array(z.object({ at: time, status: z.string().min(1).max(80) })).max(10),
});

type Row = z.infer<typeof row>;
export type MarketSnapshot = z.infer<typeof snapshot>;
export type MarketReadView = z.infer<typeof view>;

export function readView(value: unknown): MarketReadView | null {
  const data = view.safeParse(value);
  return data.success ? data.data : null;
}

export function ownAccount(session: DashboardSessionResult) {
  if (session.status !== 'authenticated') return null;
  const user = session.user as typeof session.user & { activePortal?: string };
  return user.status === 'ACTIVE' && user.id.trim() && user.isSubAccount === false
    && user.activePortal !== 'warehouse' && (user.role === 'USER' || user.role === 'ADMIN') ? user.id : null;
}

export function hasPartialCoverage(value: MarketSnapshot) {
  return value.coverage === 'partial' || value.hasMore
    || value.rows.some(item => item.stock === null || item.price === null);
}

const states: ReadonlyMap<string, string> = new Map([
  ['confirmed', '已确认'],
  ['missing', '平台未返回'],
  ['rejected', '平台未确认'],
  ['inactive', '未启用'],
  ['buyable', '可售'],
  ['not_buyable', '暂不可售'],
  ['disabled_by_seller', '卖家已停用'],
  ['disabled_by_takealot', '平台已停用'],
]);

export function snapshotFields(item: Row) {
  const fields = [];
  if (item.sellerSku && item.sellerSku !== item.key) fields.push({ label: '卖家 SKU', value: item.sellerSku });
  if (item.warehouse) fields.push({ label: '仓库', value: item.warehouse });
  if (item.price !== undefined) {
    fields.push({ label: '售价', value: item.price === null ? '未返回' : [item.currency, item.price].filter(part => part !== undefined).join(' ') });
  }
  if (item.stock !== undefined) {
    fields.push({ label: '库存', value: item.stock === null ? '未返回' : item.stock + ' 件' });
  }
  if (item.state) fields.push({ label: '状态', value: states.get(item.state) ?? item.state });
  return fields;
}

const statuses: ReadonlyMap<string, string> = new Map([
  ['success', '读取完成'],
  ['partial', '部分读取'],
  ['limited', '平台限流'],
  ['invalid', '配置无效'],
  ['unauthorized', '平台授权不可用'],
  ['invalid-response', '平台响应异常'],
  ['unavailable', '暂时无法读取'],
]);

export const runLabel = (status: string) => statuses.get(status) ?? '未能确认结果';
