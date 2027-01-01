import { z } from 'zod';
import { catalogId, catalogRevision } from 'shared/catalog-workspace';

const uuid = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu);
const timestamp = z.string().datetime({ offset: true });
const minutes = z.number().int().min(15).max(1440);
const label = (max: number) => z.string().trim().min(1).max(max).refine(value => !/[\p{Cc}\p{Cf}]/u.test(value));
const connection = z.object({
  id: uuid,
  revision: z.number().int().safe().positive(),
  name: label(255),
  scope: label(512),
  status: z.enum(['active', 'paused', 'revoked']),
  automatic: z.boolean(),
  intervalMinutes: minutes,
  verifiedAt: timestamp.nullable(),
  nextAllowedAt: timestamp.nullable(),
  updatedAt: timestamp,
});
const directory = z.object({
  enabled: z.boolean(), automaticEnabled: z.boolean(),
  connections: z.array(connection).max(500).refine(rows => new Set(rows.map(item => item.id)).size === rows.length),
});
const reasonLabels: ReadonlyMap<string, string> = new Map([
  ['limited', '平台限流'], ['unauthorized', '授权不可用'], ['unavailable', '平台暂时不可用'],
  ['invalid-response', '平台响应异常'], ['invalid', '配置无效'], ['changed', '配置已变更'], ['expired', '任务已过期'],
]);
const run = z.object({
  id: label(128),
  status: z.enum(['pending', 'running', 'success', 'partial', 'failed', 'cancelled']),
  trigger: z.enum(['manual', 'automatic']),
  attempts: z.number().int().safe().nonnegative(),
  reason: z.string().nullable().transform(value => !value || reasonLabels.has(value) ? value : 'other'),
  createdAt: timestamp,
  finishedAt: timestamp.nullable(),
});
const row = z.object({
  key: z.string().min(1).max(255), title: z.string().max(1024).optional(), sellerSku: z.string().max(255).optional(),
  price: z.number().finite().nonnegative().nullable().optional(), currency: z.string().regex(/^[A-Z]{3}$/u).optional(),
  stock: z.number().int().safe().nonnegative().nullable().optional(),
  warehouse: z.string().max(128).optional(), state: z.string().max(64).optional(),
});
const snapshot = z.object({
  at: timestamp, coverage: z.enum(['complete', 'partial']), hasMore: z.boolean(),
  rows: z.array(row).max(200).refine(rows => new Set(rows.map(item => item.key)).size === rows.length),
}).refine(value => value.coverage === 'partial'
  || (!value.hasMore && !value.rows.some(item => item.stock === null || item.price === null)));
const linkedItem = z.object({
  id: uuid, rowKey: z.string().min(1).max(255), productId: catalogId, productTitle: z.string().max(500),
  productRevision: catalogRevision, variantKey: catalogId.nullable(), variantLabel: z.string().max(200).nullable(), changed: z.boolean(),
});
const detail = z.object({
  latestRunId: uuid.nullish(), links: z.array(linkedItem).max(200).optional(),
  connection, runs: z.array(run).max(20).refine(rows => new Set(rows.map(item => item.id)).size === rows.length),
  lastRead: snapshot.nullable(),
  lastComplete: snapshot.refine(value => value.coverage === 'complete').nullable(),
}).refine(data => {
  if (!data.links?.length) return true;
  const rows = new Set(data.lastRead?.rows.map(item => item.key));
  return Boolean(data.latestRunId) && new Set(data.links.map(item => item.id)).size === data.links.length
    && new Set(data.links.map(item => item.rowKey)).size === data.links.length
    && data.links.every(item => rows.has(item.rowKey));
});
const command = z.discriminatedUnion('operation', [
  z.object({ operation: z.literal('read'), requestId: uuid }).strict(),
  z.object({ operation: z.literal('pause') }).strict(),
  z.object({ operation: z.literal('resume') }).strict(),
  z.object({ operation: z.literal('revoke') }).strict(),
  z.object({ operation: z.literal('schedule'), intervalMinutes: minutes, automatic: z.boolean() }).strict(),
]);
const receipt = z.object({ run, reused: z.boolean() });

export const connectionsPath = '/api/managed-market/connections';
export type ManagedDirectory = z.infer<typeof directory>;
export type ManagedConnection = z.infer<typeof connection>;
export type ManagedRecord = z.infer<typeof detail>;
export type ManagedCommand = z.infer<typeof command>;
export type ManagedSetting = Exclude<ManagedCommand, { operation: 'read' }>;

export function managedTab(query: Pick<URLSearchParams, 'get' | 'keys'>) {
  return query.get('tab') === 'managed' && Array.from(query.keys()).length === 1;
}

export function managedDirectory(value: unknown): ManagedDirectory | null {
  const result = directory.safeParse(value);
  if (!result.success) return null;
  return result.data.enabled ? result.data : { enabled: false, automaticEnabled: false, connections: [] };
}

export function managedRecord(value: unknown, expectedId: string): ManagedRecord | null {
  const result = detail.safeParse(value);
  if (!result.success || result.data.connection.id !== expectedId) return null;
  return result.data.connection.status === 'revoked'
    ? { ...result.data, lastComplete: null, lastRead: null, latestRunId: null, links: [] } : result.data;
}

export type ManagedLink = z.infer<typeof linkedItem>;
const source = z.object({
  connectionId: uuid, revision: z.number().int().safe().positive(), runId: uuid,
  rowKey: z.string().min(1).max(255), confirmed: z.literal(true),
});
const request = z.discriminatedUnion('operation', [
  source.extend({ operation: z.literal('unlink'), linkId: uuid }).strict(),
  source.extend({ operation: z.literal('link'), product: z.object({
    id: catalogId, revision: catalogRevision,
    variants: z.array(z.object({ key: catalogId })).max(20).refine(items => new Set(items.map(item => item.key)).size === items.length),
  }), variantKey: catalogId.nullable() }).strict(),
]);
export type ManagedLinkIntent = z.infer<typeof request>;

export function linkRights(record: ManagedRecord, key: string, historical: boolean) {
  const row = record.lastRead?.rows.find(item => item.key === key);
  const enabled = !historical && Boolean(row && record.latestRunId && record.links && record.connection.status === 'active');
  const link = historical || record.connection.status === 'revoked' ? undefined : record.links?.find(item => item.rowKey === key);
  const missing = row?.state === 'missing' || row?.state === 'rejected';
  return { link, missing, canLink: enabled && !link && !missing, canUnlink: enabled && Boolean(link) };
}

function isCurrent(record: ManagedRecord, selection: ManagedLinkIntent) {
  return record.connection.id === selection.connectionId && record.connection.revision === selection.revision
    && record.latestRunId === selection.runId && record.connection.status === 'active' && Boolean(record.links)
    && record.lastRead?.rows.some(item => item.key === selection.rowKey);
}

export function managedLinkRequest(record: ManagedRecord, payload: ManagedLinkIntent) {
  const parsed = request.safeParse(payload);
  if (!parsed.success || !isCurrent(record, parsed.data)) return null;
  const choice = parsed.data;
  const { revision, runId, rowKey, confirmed, operation } = choice;
  const details = linkRights(record, rowKey, false);
  const path = connectionsPath + '/' + record.connection.id + '/links';
  const common = { revision, runId, rowKey, confirmed };
  if (choice.operation === 'unlink') {
    if (!details.canUnlink || details.link?.id !== choice.linkId) return null;
    return { path, body: { ...common, operation, linkId: choice.linkId } };
  }
  const { product, variantKey } = choice;
  if (!details.canLink || (product.variants.length ? !product.variants.some(item => item.key === variantKey) : variantKey !== null)) return null;
  return { path, body: { ...common, operation, productId: product.id, productRevision: product.revision, variantKey } };
}

const linkReceipt = z.object({ operation: z.enum(['link', 'unlink']), rowKey: z.string().min(1).max(255) });
export function matchingLinkReceipt(value: unknown, selection: ManagedLinkIntent) {
  const result = linkReceipt.safeParse(value);
  return result.success && result.data.operation === selection.operation && result.data.rowKey === selection.rowKey;
}

export function completedLink(record: ManagedRecord, selection: ManagedLinkIntent) {
  if (!isCurrent(record, selection)) return false;
  const linked = record.links?.find(item => item.rowKey === selection.rowKey);
  if (selection.operation === 'unlink') return !linked;
  return Boolean(linked && !linked.changed && linked.productId === selection.product.id
    && linked.productRevision === selection.product.revision && linked.variantKey === selection.variantKey);
}

export function managedReceiptLookup(subject: ManagedConnection, requestId: string) {
  if (!connection.safeParse(subject).success || subject.status === 'revoked' || !uuid.safeParse(requestId).success) return null;
  return connectionsPath + '/' + subject.id + '/receipts/' + requestId;
}

const lookupResult = z.object({ run: run.nullable() });
export function receiptResponse(value: unknown) {
  const result = lookupResult.safeParse(value);
  return result.success ? result.data : null;
}

export function managedReadReceipt(value: unknown) {
  const result = receipt.safeParse(value);
  return result.success ? result.data : null;
}

export function managedSettingsReceipt(value: unknown, before: ManagedConnection, action: ManagedSetting) {
  const result = connection.safeParse(value);
  if (!result.success || result.data.id !== before.id || result.data.revision !== before.revision + 1) return null;
  const next = result.data;
  if (action.operation === 'schedule') {
    return next.status === before.status && next.automatic === action.automatic && next.intervalMinutes === action.intervalMinutes ? next : null;
  }
  const expected = { pause: 'paused', resume: 'active', revoke: 'revoked' } as const;
  return next.status === expected[action.operation] && !next.automatic ? next : null;
}

export function actionRequest(subject: ManagedConnection, input: ManagedCommand, automaticEnabled = false) {
  const check = connection.safeParse(subject);
  const parsed = command.safeParse(input);
  if (!check.success || !parsed.success || subject.status === 'revoked') return null;
  const { revision, status } = check.data;
  const action = parsed.data;
  const base = connectionsPath + '/' + check.data.id;
  if (action.operation === 'read') {
    return status === 'active' ? { path: base + '/read', body: { revision, requestId: action.requestId } } : null;
  }
  if ((action.operation === 'pause' && status !== 'active') || (action.operation === 'resume' && status !== 'paused')) return null;
  if (action.operation === 'schedule'
    && (status !== 'active' || (action.automatic && (!automaticEnabled || !check.data.verifiedAt)))) return null;
  return { path: base + '/settings', body: { revision, ...action } };
}

export function scheduleMinutes(raw: string): number | null {
  if (!/^[1-9]\d{1,3}$/u.test(raw)) return null;
  const checked = minutes.safeParse(Number(raw));
  return checked.success ? checked.data : null;
}

export function availability(value: ManagedRecord, now: number) {
  const pending = value.runs.some(entry => entry.status === 'pending' || entry.status === 'running');
  const next = value.connection.nextAllowedAt;
  const cooldown = next ? Math.max(0, Math.ceil((Date.parse(next) - now) / 1000)) : 0;
  return { pending, cooldown, canRead: !pending && cooldown === 0 && value.connection.status === 'active' };
}

const runLabels: ReadonlyMap<string, string> = new Map([
  ['pending', '等待执行'], ['running', '读取中'], ['success', '读取完成'],
  ['partial', '部分读取'], ['failed', '读取失败'], ['cancelled', '已取消'],
]);
export const managedRunLabel = (status: string) => runLabels.get(status) ?? '结果未确认';
export const managedReason = (reason: string | null) => reason ? reasonLabels.get(reason) ?? '原因待核对' : '';
