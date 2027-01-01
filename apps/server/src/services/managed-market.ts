import { createHash, randomUUID } from 'node:crypto';
import { Prisma, type ManagedMarketConnection, type ManagedMarketRun } from '@prisma/client';
import { z } from 'zod';
import { catalogId, catalogRevision } from 'shared/catalog-workspace';
import { catalogVariantsOf } from './catalog-workspace.js';
import { prisma } from '../lib/prisma.js';
import { sourcePlatform } from './market-read-source.js';
import { resolveManagedMarketSource } from './managed-market-source.js';
import { MarketReadError } from './market-read-contract.js';
import {
  ManagedMarketFailure, managedAutomatic, managedEnabled, openSource, parseManagedImport,
  requireManaged, sealSource, snapshotValue,
} from './managed-market-vault.js';

type Tx = Prisma.TransactionClient;
const platform = sourcePlatform;
const maxAttempts = 3;
const leaseMs = 90_000;
const maxAge = 24 * 60 * 60_000;
const keepSnapshotMs = 7 * maxAge;
const digest = (text: string) => createHash('sha256').update(text).digest('hex');
const byOwner = (ownerUserId: string) => ({ ownerUserId, platform });
const eligible = { status: 'ACTIVE', parentId: null, role: { in: ['USER', 'ADMIN'] }, activePortal: { not: 'warehouse' } } as const;
const iso = (value: Date | null) => value?.toISOString() ?? null;
const busyStates = ['pending', 'running'];
const missing = () => new ManagedMarketFailure(404, '没有可用的店铺连接');
const changed = () => new ManagedMarketFailure(409, '连接已变化，请刷新列表再确认');
const accountFilter = () => ({ ...eligible, role: { in: ['USER', 'ADMIN'] as Array<'USER' | 'ADMIN'> } });
const uuid = z.string().uuid().transform(value => value.toLowerCase());
const revision = z.number().int().positive().max(2_147_483_646);
export const managedSettings = z.discriminatedUnion('operation', [
  z.object({ revision, operation: z.literal('pause') }).strict(),
  z.object({ revision, operation: z.literal('resume') }).strict(),
  z.object({ revision, operation: z.literal('revoke') }).strict(),
  z.object({ revision, operation: z.literal('schedule'), automatic: z.boolean(), intervalMinutes: z.number().int().min(15).max(1440) }).strict(),
]);
export const managedIntent = z.object({ revision, requestId: uuid }).strict();
export const managedConnectionId = uuid;
const selection = z.object({
  revision, runId: uuid, rowKey: z.string().min(1).max(255), confirmed: z.literal(true),
}).strict();
export const managedLink = z.discriminatedUnion('operation', [
  selection.extend({ operation: z.literal('link'), productId: catalogId, productRevision: catalogRevision, variantKey: catalogId.nullable() }),
  selection.extend({ operation: z.literal('unlink'), linkId: uuid }),
]);

function present(c: ManagedMarketConnection) {
  return {
    id: c.id, name: c.name, scope: c.scope, status: c.status, revision: c.revision, automatic: c.automatic,
    intervalMinutes: c.intervalMinutes, verifiedAt: iso(c.verifiedAt), nextAllowedAt: iso(c.nextAllowedAt), updatedAt: c.updatedAt.toISOString(),
  };
}
function runView(row: Pick<ManagedMarketRun, 'id' | 'status' | 'trigger' | 'attempts' | 'reason' | 'createdAt' | 'finishedAt'>) {
  return { id: row.id, status: row.status, trigger: row.trigger, attempts: row.attempts,
    reason: row.reason, createdAt: row.createdAt.toISOString(), finishedAt: iso(row.finishedAt) };
}
async function lock(tx: Tx, id: string) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${'managed:' + platform + ':' + id.toLowerCase()}, 0))`;
}
async function owned(tx: Tx, ownerUserId: string, id: string, revision?: number) {
  const row = await tx.managedMarketConnection.findFirst({
    where: { id, ...byOwner(ownerUserId), owner: accountFilter() },
    include: { owner: { select: { authVersion: true } } },
  });
  if (!row) throw missing();
  if (revision !== undefined && row.revision !== revision) throw changed();
  return row;
}
async function audit(tx: Tx, row: ManagedMarketConnection, operation: string) {
  await tx.managedMarketAudit.create({ data: {
    id: randomUUID(), connectionId: row.id, ...byOwner(row.ownerUserId), operation, revision: row.revision,
    settings: { automatic: row.automatic, intervalMinutes: row.intervalMinutes, status: row.status, credentialRevision: row.credentialRevision },
  } });
}
async function cancel(tx: Tx, row: ManagedMarketConnection, clear: boolean) {
  const scope = { ...byOwner(row.ownerUserId), connectionId: row.id };
  await tx.managedMarketRun.updateMany({
    where: { ...scope, status: { in: busyStates } },
    data: { status: 'cancelled', reason: 'changed', finishedAt: new Date(), leaseToken: null, leaseUntil: null },
  });
  if (clear) {
    await tx.managedMarketLink.deleteMany({ where: scope });
    await tx.managedMarketRun.updateMany({ where: scope, data: { snapshot: Prisma.DbNull } });
  }
}

// Import has no HTTP route. A rotated credential cannot change an existing seller or resource.
export async function importManagedConnection(raw: unknown) {
  requireManaged();
  const input = parseManagedImport(raw, platform);
  const { ownerUserId, name, intervalMinutes } = input;
  const source = await resolveManagedMarketSource(input.source, async () => { throw changed(); });
  const identityKey = digest(JSON.stringify([platform, source.identity]));
  const scopeKey = digest(JSON.stringify([platform, source.scopeKey]));
  try {
    return await prisma.$transaction(async tx => {
      await lock(tx, 'account:' + ownerUserId);
      const owner = await tx.user.findFirst({ where: { id: ownerUserId, ...accountFilter() }, select: { id: true } });
      if (!owner) throw missing();
      const id = input.connectionId?.toLowerCase() ?? randomUUID();
      if (input.connectionId) await lock(tx, id);
      const prior = input.connectionId ? await owned(tx, ownerUserId, id, input.revision) : null;
      if (prior && (prior.status === 'revoked' || prior.identityKey !== identityKey || prior.scopeKey !== scopeKey)) throw changed();
      if (!prior && await tx.managedMarketConnection.count({ where: { ...byOwner(ownerUserId), status: { not: 'revoked' } } }) >= 100) {
        throw new ManagedMarketFailure(409, '同一平台最多保留 100 个未撤销的连接');
      }
      const credentialRevision = (prior?.credentialRevision ?? 0) + 1;
      const ctx = { ...byOwner(ownerUserId), id, identityKey, scopeKey, credentialRevision };
      const sealedSource = sealSource(ctx, input.source);
      const data = { name, scope: source.scope, sealedSource, intervalMinutes, status: 'paused', automatic: false, verifiedAt: null };
      if (prior) await cancel(tx, prior, true);
      const row = prior
        ? await tx.managedMarketConnection.update({ where: { id }, data: { ...data, credentialRevision, revision: { increment: 1 } } })
        : await tx.managedMarketConnection.create({ data: { ...ctx, ...data } });
      await audit(tx, row, prior ? 'rotate' : 'import');
      return present(row);
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      throw new ManagedMarketFailure(409, '该账号已经绑定相同的店铺与读取范围，请明确指定连接及版本进行轮换');
    }
    throw error;
  }
}

export async function listManagedConnections(ownerUserId: string) {
  if (!managedEnabled()) return { enabled: false, automaticEnabled: false, connections: [] };
  const rows = await prisma.managedMarketConnection.findMany({
    where: { ...byOwner(ownerUserId), owner: accountFilter() },
    orderBy: [{ status: 'asc' }, { createdAt: 'desc' }, { id: 'asc' }], take: 200,
  });
  return { enabled: true, automaticEnabled: managedAutomatic(), connections: rows.map(present) };
}

export async function readManagedDetail(ownerUserId: string, id: string) {
  requireManaged();
  return prisma.$transaction(async tx => {
    const connection = await owned(tx, ownerUserId, id);
    const where = { ...byOwner(ownerUserId), connectionId: id };
    const history = await tx.managedMarketRun.findMany({
      where, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 20,
      omit: { snapshot: true },
    });
    const recent = await latestSnapshot(tx, connection, ['success', 'partial']);
    const full = recent?.data.coverage === 'complete' ? recent : await latestSnapshot(tx, connection, ['success']);
    const mappings = recent && recent.data.rows.length ? await tx.managedMarketLink.findMany({
      where: { ...where, rowKey: { in: recent.data.rows.map(row => row.key) } },
      select: { id: true, rowKey: true, productId: true, productRevision: true, variantKey: true,
        product: { select: { title: true, revision: true, hintData: true } } },
    }) : [];
    const links = mappings.map(({ product, ...link }) => {
      const variant = catalogVariantsOf(product).find(row => row.key === link.variantKey);
      return { ...link, productTitle: product.title, variantLabel: variant?.label ?? null,
        changed: product.revision !== link.productRevision || (link.variantKey !== null && !variant) };
    });
    return { connection: present(connection), runs: history.map(runView), links, latestRunId: recent?.runId ?? null,
      lastRead: recent?.data ?? null, lastComplete: full?.data ?? null };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
}

async function latestSnapshot(tx: Tx, connection: ManagedMarketConnection, status: string[]) {
  if (connection.status === 'revoked') return null;
  const row = await tx.managedMarketRun.findFirst({
    where: { ...byOwner(connection.ownerUserId), connectionId: connection.id, credentialRevision: connection.credentialRevision,
      status: { in: status }, finishedAt: { gte: new Date(Date.now() - keepSnapshotMs) }, snapshot: { not: Prisma.DbNull } },
    orderBy: [{ finishedAt: 'desc' }, { id: 'desc' }], select: { id: true, snapshot: true, finishedAt: true },
  });
  return row?.snapshot && row.finishedAt ? { runId: row.id, data: snapshotValue(row.snapshot, row.finishedAt) } : null;
}

// A manual match has no effect on either channel stock or the original ERP product.
export async function applyManagedLink(ownerUserId: string, id: string, raw: z.infer<typeof managedLink>) {
  requireManaged();
  const input = managedLink.parse(raw);
  return prisma.$transaction(async tx => {
    await lock(tx, id);
    const connection = await owned(tx, ownerUserId, id, input.revision);
    if (connection.status !== 'active') throw changed();
    const current = await latestSnapshot(tx, connection, ['success', 'partial']);
    const item = current?.data.rows.find(row => row.key === input.rowKey);
    if (!item || current?.runId !== input.runId) throw new ManagedMarketFailure(409, '快照已变化，请先刷新再选择');
    const identity = { ...byOwner(ownerUserId), connectionId: connection.id, rowKey: input.rowKey };
    const receipt = { operation: input.operation, rowKey: input.rowKey };
    if (input.operation === 'unlink') {
      const removed = await tx.managedMarketLink.deleteMany({ where: { ...identity, id: input.linkId } });
      if (removed.count !== 1) throw changed();
      return receipt;
    }
    if (item.state === 'missing' || item.state === 'rejected') throw new ManagedMarketFailure(409, '平台未确认该商品，请先核对原记录');
    const product = await tx.catalogWorkspaceProduct.findFirst({
      where: { id: input.productId, ownerUserId },
      select: { revision: true, hintData: true },
    });
    if (!product) throw new ManagedMarketFailure(404, '找不到可关联的商品');
    const options = catalogVariantsOf(product);
    if (product.revision !== input.productRevision ||
        (options.length ? !options.some(row => row.key === input.variantKey) : input.variantKey !== null)) {
      throw new ManagedMarketFailure(409, '商品资料或规格已变化，请重新选择');
    }
    const existing = await tx.managedMarketLink.findFirst({ where: identity });
    if (existing) {
      if (existing.productId !== input.productId || existing.variantKey !== input.variantKey || existing.productRevision !== input.productRevision) {
        throw new ManagedMarketFailure(409, '该行已有其他关联，请先核对并解除原关联');
      }
      return receipt;
    }
    await tx.managedMarketLink.create({ data: {
      id: randomUUID(), ...identity, runId: input.runId, productId: input.productId,
      productRevision: input.productRevision, variantKey: input.variantKey,
    } });
    return receipt;
  });
}

export async function changeManagedSettings(ownerUserId: string, id: string, settings: z.infer<typeof managedSettings>) {
  requireManaged();
  const input = managedSettings.parse(settings);
  return prisma.$transaction(async tx => {
    await lock(tx, id);
    const previous = await owned(tx, ownerUserId, id, input.revision);
    if (previous.status === 'revoked' || (input.operation === 'pause' && previous.status !== 'active')
      || (input.operation === 'resume' && previous.status !== 'paused')) throw changed();
    if (input.operation === 'schedule' &&
        (previous.status !== 'active' || (input.automatic && (!managedAutomatic() || !previous.verifiedAt)))) {
      throw new ManagedMarketFailure(409, '请先恢复连接并手动读取成功，再启用自动读取');
    }
    const revoke = input.operation === 'revoke';
    await cancel(tx, previous, revoke);
    const data = input.operation === 'schedule' ? { automatic: input.automatic, intervalMinutes: input.intervalMinutes,
      nextAllowedAt: previous.nextAllowedAt ? new Date(Math.max(previous.nextAllowedAt.getTime(), Date.now() + input.intervalMinutes * 60000)) : null }
      : { automatic: false, status: revoke ? 'revoked' : input.operation === 'pause' ? 'paused' : 'active',
        ...(revoke && { sealedSource: null, verifiedAt: null, nextAllowedAt: null }) };
    const row = await tx.managedMarketConnection.update({ where: { id }, data: { ...data, revision: { increment: 1 } } });
    await audit(tx, row, input.operation);
    return present(row);
  });
}

async function reserve(ownerUserId: string, id: string, revision: number, requestId: string, trigger: 'manual' | 'automatic') {
  requireManaged();
  return prisma.$transaction(async tx => {
    await lock(tx, id);
    const connection = await owned(tx, ownerUserId, id, revision);
    if (connection.status !== 'active' || !connection.sealedSource ||
      (trigger === 'automatic' && (!managedAutomatic() || !connection.automatic || !connection.verifiedAt))) throw changed();
    const base = { ...byOwner(ownerUserId), connectionId: id };
    const receipt = trigger === 'manual' && await tx.managedMarketIntent.findUnique({
      where: { connectionId_requestId: { connectionId: connection.id, requestId } }, include: { run: true },
    });
    if (receipt) {
      const original = receipt.run;
      if (original.revision !== revision || original.ownerUserId !== ownerUserId || original.platform !== platform) throw changed();
      return { run: runView(original), reused: true };
    }
    const recordIntent = async (runId: string) => {
      if (trigger === 'manual') await tx.managedMarketIntent.create({ data: { connectionId: connection.id, requestId, runId } });
    };
    const pending = await tx.managedMarketRun.findFirst({ where: { ...base, status: { in: busyStates } } });
    if (pending) {
      if (pending.revision !== revision || pending.authVersion !== connection.owner.authVersion) throw changed();
      if (await tx.managedMarketIntent.count({ where: { runId: pending.id } }) >= 100) {
        throw new ManagedMarketFailure(429, '已有读取任务，请查看最近回执');
      }
      await recordIntent(pending.id);
      return { run: runView(pending), reused: true };
    }
    const now = new Date();
    if (connection.nextAllowedAt && connection.nextAllowedAt > now) throw new ManagedMarketFailure(429, '读取间隔尚未结束，请稍后再试');
    const run = await tx.managedMarketRun.create({ data: { ...base, requestId, id: randomUUID(), trigger, revision,
      credentialRevision: connection.credentialRevision, authVersion: connection.owner.authVersion } });
    await tx.managedMarketConnection.update({ where: { id }, data: {
      nextAllowedAt: new Date(now.getTime() + connection.intervalMinutes * 60000),
    } });
    await recordIntent(run.id);
    return { run: runView(run), reused: false };
  });
}

export function requestManagedRead(ownerUserId: string, id: string, revision: number, requestId: string) {
  return reserve(ownerUserId, id, revision, requestId, 'manual');
}

export async function readManagedReceipt(ownerUserId: string, id: string, requestId: string) {
  requireManaged();
  await owned(prisma, ownerUserId, id);
  const receipt = await prisma.managedMarketIntent.findFirst({
    where: { connectionId: id, requestId, run: { ...byOwner(ownerUserId), connection: { owner: accountFilter() } } },
    select: { run: { omit: { snapshot: true, leaseToken: true, leaseUntil: true, requestId: true } } },
  });
  return { run: receipt ? runView(receipt.run) : null };
}

export async function dueManagedReads() {
  if (!managedAutomatic()) return;
  const candidates = await prisma.managedMarketConnection.findMany({
    where: { platform, status: 'active', automatic: true, verifiedAt: { not: null }, owner: accountFilter(),
      OR: [{ nextAllowedAt: null }, { nextAllowedAt: { lte: new Date() } }], runs: { none: { status: { in: busyStates } } } },
    orderBy: [{ nextAllowedAt: 'asc' }, { id: 'asc' }], take: 30,
    select: { id: true, ownerUserId: true, revision: true },
  });
  for (const item of candidates) {
    try { await reserve(item.ownerUserId, item.id, item.revision, randomUUID(), 'automatic'); }
    catch (error) { if (!(error instanceof ManagedMarketFailure)) throw error; }
  }
}

const validAt = (run: ManagedMarketRun) => ({
  ...byOwner(run.ownerUserId), id: run.connectionId, revision: run.revision, credentialRevision: run.credentialRevision,
  status: 'active', sealedSource: { not: null },
  ...(run.trigger === 'automatic' && { automatic: true, verifiedAt: { not: null } }),
  owner: { ...accountFilter(), authVersion: run.authVersion },
});
function permits(run: ManagedMarketRun) {
  return managedEnabled() && (run.trigger !== 'automatic' || managedAutomatic());
}
async function currentRun(tx: Tx, run: ManagedMarketRun, token: string) {
  if (!permits(run)) return null;
  return tx.managedMarketRun.findFirst({
    where: { id: run.id, platform, status: 'running', leaseToken: token, leaseUntil: { gt: new Date() },
      connection: validAt(run) }, select: { id: true },
  });
}

async function claim(id: string) {
  return prisma.$transaction(async tx => {
    const entry = await tx.managedMarketRun.findFirst({ where: { id, platform }, select: { connectionId: true } });
    if (!entry) return null;
    await lock(tx, entry.connectionId);
    const now = new Date();
    const run = await tx.managedMarketRun.findFirst({ where: { id, platform, status: 'pending', dueAt: { lte: now } } });
    if (!run) return null;
    const connection = permits(run) && await tx.managedMarketConnection.findFirst({ where: validAt(run) });
    if (!connection || !connection.sealedSource || now.getTime() - run.createdAt.getTime() > maxAge || run.attempts >= maxAttempts) {
      await tx.managedMarketRun.update({ where: { id }, data: { status: 'cancelled', reason: connection ? 'expired' : 'changed', finishedAt: now } });
      return null;
    }
    // Per-merchant budget also survives a token rotation or a second scope on the same account.
    await lock(tx, 'merchant:' + connection.identityKey);
    const sibling = await tx.managedMarketRun.findFirst({
      where: { platform, id: { not: id }, connection: { identityKey: connection.identityKey }, OR: [
        { status: 'running', leaseUntil: { gt: now } },
        { status: 'failed', reason: 'limited', finishedAt: { gt: new Date(now.getTime() - 60_000) } },
      ] }, orderBy: { finishedAt: 'desc' }, select: { status: true, finishedAt: true },
    });
    if (sibling) {
      const dueAt = sibling.finishedAt ? new Date(sibling.finishedAt.getTime() + 60_000) : new Date(now.getTime() + 10_000);
      await tx.managedMarketRun.updateMany({ where: { id, status: 'pending' }, data: { dueAt, reason: 'limited' } });
      return null;
    }
    const token = randomUUID();
    const acquired = await tx.managedMarketRun.updateMany({
      where: { id, platform, status: 'pending', attempts: run.attempts, dueAt: { lte: now }, connection: validAt(run) },
      data: { status: 'running', attempts: { increment: 1 }, leaseToken: token, leaseUntil: new Date(now.getTime() + leaseMs), reason: null },
    });
    if (acquired.count !== 1) return null;
    const next = new Date(now.getTime() + connection.intervalMinutes * 60_000);
    await tx.managedMarketConnection.updateMany({ where: { id: connection.id, OR: [
      { nextAllowedAt: { lt: next } }, { nextAllowedAt: null },
    ] }, data: { nextAllowedAt: next } });
    return { token, connection, sealed: connection.sealedSource, run: { ...run, attempts: run.attempts + 1 } };
  });
}

export async function executeManagedRead(id: string) {
  if (!managedEnabled() || !uuid.safeParse(id).success) return;
  const claimed = await claim(id);
  if (!claimed) return;
  const { token, connection, sealed, run } = claimed;
  const guard = async () => { if (!await currentRun(prisma, run, token)) throw changed(); };
  let snapshot: ReturnType<typeof snapshotValue> | null = null;
  let reason: string | null = null;
  try {
    const raw = openSource(connection, sealed);
    const source = await resolveManagedMarketSource(raw, guard);
    if (digest(JSON.stringify([platform, source.identity])) !== connection.identityKey ||
        digest(JSON.stringify([platform, source.scopeKey])) !== connection.scopeKey) throw new MarketReadError('invalid');
    await guard();
    snapshot = snapshotValue(await source.read());
  } catch (error) {
    reason = error instanceof MarketReadError ? error.code : error instanceof ManagedMarketFailure ? 'changed' : 'unavailable';
  }
  await prisma.$transaction(async tx => {
    await lock(tx, run.connectionId);
    const now = new Date();
    if (!await currentRun(tx, run, token)) {
      await tx.managedMarketRun.updateMany({ where: { id, platform, status: 'running', leaseToken: token },
        data: { status: 'cancelled', reason: 'changed', leaseToken: null, leaseUntil: null, finishedAt: now } });
      return;
    }
    const retry = !snapshot && reason === 'unavailable' && run.attempts < maxAttempts;
    const status = snapshot ? (snapshot.coverage === 'partial' ? 'partial' : 'success') :
      retry ? 'pending' : reason === 'changed' ? 'cancelled' : 'failed';
    const delay = 30_000 * 2 ** (run.attempts - 1) + Math.floor(Math.random() * 10_000);
    const committed = await tx.managedMarketRun.updateMany({
      where: { id, platform, status: 'running', leaseToken: token, leaseUntil: { gt: new Date() }, connection: validAt(run) },
      data: {
        status, reason, finishedAt: retry ? null : now, leaseToken: null, leaseUntil: null,
        ...(retry && { dueAt: new Date(now.getTime() + delay) }),
        ...(snapshot && { snapshot: snapshot as Prisma.InputJsonValue }),
      },
    });
    if (committed.count !== 1) return;
    if (snapshot) {
      // Unknown or rejected rows can be displayed without certifying a first scheduled use.
      const usable = snapshot.rows.some(item => item.stock != null || item.price != null ||
        (item.title && item.stock === undefined && item.price === undefined));
      if (usable) await tx.managedMarketConnection.updateMany({ where: validAt(run), data: { verifiedAt: now } });
    } else if (reason === 'unauthorized' || reason === 'invalid') {
      const paused = await tx.managedMarketConnection.update({ where: { id: run.connectionId }, data: {
        status: 'paused', automatic: false, verifiedAt: null, revision: { increment: 1 },
      } });
      await audit(tx, paused, 'authorization-failed');
    }
    const next = new Date(now.getTime() + connection.intervalMinutes * 60_000);
    await tx.managedMarketConnection.updateMany({
      where: { id: connection.id, revision: run.revision, nextAllowedAt: { lt: next } }, data: { nextAllowedAt: next },
    });
  });
}

// PostgreSQL is the durable dispatch record. A worker crash releases no reservation until this sweep.
export async function recoverManagedReads() {
  const now = new Date();
  const expired = { platform, status: 'running', leaseUntil: { lte: now } };
  await prisma.managedMarketRun.updateMany({ where: { ...expired, attempts: { gte: maxAttempts } },
    data: { status: 'failed', reason: 'expired', finishedAt: now, leaseUntil: null, leaseToken: null } });
  await prisma.managedMarketRun.updateMany({ where: { ...expired, attempts: { lt: maxAttempts } },
    data: { status: 'pending', reason: 'expired', dueAt: now, leaseUntil: null, leaseToken: null } });
  await prisma.managedMarketRun.updateMany({ where: { platform, status: 'pending', createdAt: { lt: new Date(now.getTime() - maxAge) } },
    data: { status: 'cancelled', reason: 'expired', finishedAt: now } });
  await prisma.managedMarketRun.updateMany({ where: { platform, snapshot: { not: Prisma.DbNull }, finishedAt: { lt: new Date(now.getTime() - keepSnapshotMs) } },
    data: { snapshot: Prisma.DbNull } });
}
