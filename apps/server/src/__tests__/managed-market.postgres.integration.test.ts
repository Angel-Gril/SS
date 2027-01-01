import { afterAll, beforeEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { randomUUID, randomBytes } from 'node:crypto';
import { prisma } from '../lib/prisma.js';
import { applyManagedLink, importManagedConnection, changeManagedSettings, readManagedDetail, listManagedConnections, requestManagedRead,
  executeManagedRead, dueManagedReads, recoverManagedReads, readManagedReceipt } from '../services/managed-market.js';
import { MarketReadError } from '../services/market-read-contract.js';
import { sourcePlatform } from '../services/market-read-source.js';

const fake = vi.hoisted(() => ({ read: vi.fn() }));
vi.mock('../services/managed-market-source.js', () => ({
  resolveManagedMarketSource: async (raw: { id: string; scope: string }, check: () => Promise<void>) =>
    ({ identity: raw.id, scopeKey: raw.scope, scope: '测试 · 一仓库存', read: async () => { await check(); return fake.read(check); } }),
}));
const enabled = process.env.RUN_MANAGED_MARKET_TESTS === '1';
const owner = 'sim_' + randomUUID(), other = 'sim_' + randomUUID();
const input = (name: string) => ({ ownerUserId: owner, platform: sourcePlatform, name, intervalMinutes: 15,
  source: { id: name + '-seller', scope: 'inventory', token: 'private-fixture-placeholder' } });
async function setup() {
  const first = await importManagedConnection(input(randomUUID()));
  return changeManagedSettings(owner, first.id, { operation: 'resume', revision: first.revision });
}

describe.skipIf(!enabled)('PostgreSQL managed marketplace reads', () => {
  beforeAll(async () => {
    const url = new URL(process.env.DATABASE_URL!);
    if (url.hostname !== '127.0.0.1' || url.port !== '55589' || url.pathname !== '/mp3_' + sourcePlatform) throw Error('test database only');
    vi.stubEnv('RUNTIME_MODE', 'local');
    vi.stubEnv('MARKET_CONNECTIONS_ENABLED', '1');
    vi.stubEnv('MARKET_CONNECTIONS_AUTOMATIC', '1');
    vi.stubEnv('MARKET_CONNECTIONS_KEY', randomBytes(32).toString('base64'));
    await prisma.user.createMany({ data: [owner, other].map(id => ({ id, phone: id, passwordHash: 'synthetic-placeholder' })) });
  });
  afterAll(async () => {
    await prisma.user.deleteMany({ where: { id: { in: [owner, other] } } });
    vi.unstubAllEnvs();
    await prisma.$disconnect();
  });
  beforeEach(() => fake.read.mockReset());

  it('imports paused encrypted profiles, separates owners and refuses implicit replacement', async () => {
    const initial = input(randomUUID());
    const one = await importManagedConnection(initial);
    expect(one).toMatchObject({ status: 'paused', automatic: false, revision: 1, verifiedAt: null });
    expect(JSON.stringify(one)).not.toMatch(/private-fixture|seller|identityKey|secret/i);
    const stored = await prisma.managedMarketConnection.findUniqueOrThrow({ where: { id: one.id } });
    expect(stored.sealedSource).toBeTruthy();
    expect(JSON.stringify(stored)).not.toMatch(/private-fixture/);
    await expect(importManagedConnection(initial)).rejects.toMatchObject({ status: 409 });
    await expect(readManagedDetail(other, one.id)).rejects.toMatchObject({ status: 404 });
    await expect(changeManagedSettings(other, one.id, { operation: 'resume', revision: 1 })).rejects.toMatchObject({ status: 404 });
    await expect(requestManagedRead(owner, one.id, 1, randomUUID())).rejects.toMatchObject({ status: 409 });
    expect((await listManagedConnections(other)).connections).toHaveLength(0);
    await expect(changeManagedSettings(owner, one.id, { operation: 'schedule', revision: 1, automatic: true, intervalMinutes: 15 })).rejects.toMatchObject({ status: 409 });
    expect(fake.read).not.toHaveBeenCalled();
  });

  it('deduplicates on enqueue and fences two workers publishing a single snapshot with an unknown value', async () => {
    const one = await setup();
    const request = randomUUID();
    const ask = () => requestManagedRead(owner, one.id, one.revision, request);
    const runs = await Promise.all([ask(), ask(), requestManagedRead(owner, one.id, one.revision, randomUUID())]);
    expect(new Set(runs.map(row => row.run.id)).size).toBe(1);
    const id = runs[0].run.id;
    fake.read.mockResolvedValue({ hasMore: false, rows: [{ key: '01', stock: 0 }, { key: '02', stock: null }] });
    await Promise.all([executeManagedRead(id), executeManagedRead(id)]);
    const view = await readManagedDetail(owner, one.id);
    expect(view.runs).toHaveLength(1);
    expect(view.runs[0]).toMatchObject({ status: 'partial', attempts: 1 });
    expect(view.lastRead?.rows.map(item => item.stock)).toEqual([0, null]);
    expect(view.lastComplete).toBeNull();
    expect(fake.read).toHaveBeenCalledOnce();
    expect((await ask()).run.id).toBe(id);
    await expect(requestManagedRead(owner, one.id, one.revision, randomUUID())).rejects.toMatchObject({ status: 429 });
  });

  it('uses a read-only receipt check for a coalesced request throughout cooldown', async () => {
    const one = await setup();
    const a = randomUUID(), b = randomUUID(), unknown = randomUUID();
    const created = await requestManagedRead(owner, one.id, one.revision, a);
    await requestManagedRead(owner, one.id, one.revision, b);
    expect(await readManagedReceipt(owner, one.id, b)).toMatchObject({ run: { id: created.run.id, status: 'pending' } });
    expect(await readManagedReceipt(owner, one.id, unknown)).toEqual({ run: null });
    await expect(readManagedReceipt(other, one.id, b)).rejects.toMatchObject({ status: 404 });
    fake.read.mockResolvedValueOnce({ hasMore: false, rows: [{ key: '001', stock: 0 }] });
    await executeManagedRead(created.run.id);
    expect(await readManagedReceipt(owner, one.id, b)).toMatchObject({ run: { id: created.run.id, status: 'success' } });
    expect((await readManagedDetail(owner, one.id)).runs).toHaveLength(1);
    expect(fake.read).toHaveBeenCalledTimes(1);
  });

  it('remembers the UUID of a second request coalesced into another run, even beyond cooldown', async () => {
    const one = await setup();
    const a = randomUUID(), b = randomUUID();
    const first = await requestManagedRead(owner, one.id, one.revision, a);
    const otherIntent = await requestManagedRead(owner, one.id, one.revision, b);
    expect(otherIntent.run.id).toBe(first.run.id);
    fake.read.mockResolvedValue({ hasMore: false, rows: [{ key: '01', stock: 0 }] });
    await executeManagedRead(first.run.id);
    await prisma.managedMarketConnection.update({ where: { id: one.id }, data: { nextAllowedAt: new Date(1) } });
    const second = await requestManagedRead(owner, one.id, one.revision, b);
    expect(second.run.id).toBe(first.run.id);
    expect(second.reused).toBe(true);
    expect(second.run.status).toBe('success');
  });

  it('does not publish or verify credentials on a lease invalidated before write', async () => {
    const one = await setup();
    const row = (await requestManagedRead(owner, one.id, one.revision, randomUUID())).run;
    fake.read.mockImplementationOnce(async () => {
      await prisma.managedMarketRun.update({ where: { id: row.id }, data: { leaseUntil: new Date(1) } });
      await recoverManagedReads();
      return { hasMore: false, rows: [{ key: 'stale', stock: 33 }] };
    });
    await executeManagedRead(row.id);
    const waiting = await readManagedDetail(owner, one.id);
    expect(waiting.connection.verifiedAt).toBeNull();
    expect(waiting.runs[0]).toMatchObject({ status: 'pending', reason: 'expired' });
    expect(waiting.lastRead).toBeNull();
    fake.read.mockResolvedValue({ hasMore: false, rows: [{ key: 'fresh', stock: 0 }] });
    await executeManagedRead(row.id);
    expect((await readManagedDetail(owner, one.id)).lastRead?.rows[0]?.key).toBe('fresh');
  });

  it('does not enable automatic reads when every SKU was rejected or missing', async () => {
    const one = await setup();
    const run = await requestManagedRead(owner, one.id, one.revision, randomUUID());
    fake.read.mockResolvedValueOnce({ hasMore: true, rows: [{ key: 'A', price: null, state: 'rejected' }, { key: 'B', price: null, state: 'missing' }] });
    await executeManagedRead(run.run.id);
    expect((await readManagedDetail(owner, one.id)).connection.verifiedAt).toBeNull();
    await expect(changeManagedSettings(owner, one.id, {
      revision: one.revision, operation: 'schedule', automatic: true, intervalMinutes: 15,
    })).rejects.toMatchObject({ status: 409 });
  });

  it('canonicalizes rotation identifiers and starts the cooldown from the actual read, even if the queue was delayed', async () => {
    const profile = input(randomUUID());
    const created = await importManagedConnection(profile);
    const rotated = await importManagedConnection({ ...profile, connectionId: created.id.toUpperCase(), revision: 1 });
    const current = await changeManagedSettings(owner, rotated.id, { operation: 'resume', revision: 2 });
    const run = (await requestManagedRead(owner, current.id, current.revision, randomUUID())).run;
    await prisma.managedMarketConnection.update({ where: { id: current.id }, data: { nextAllowedAt: new Date(1) } });
    fake.read.mockResolvedValue({ rows: [{ key: '001', stock: 9 }], hasMore: false });
    await executeManagedRead(run.id);
    const result = await readManagedDetail(owner, current.id);
    expect(result.runs[0]?.status).toBe('success');
    expect(Date.parse(result.connection.nextAllowedAt!)).toBeGreaterThan(Date.now() + 899000);
    await expect(requestManagedRead(owner, current.id, current.revision, randomUUID())).rejects.toMatchObject({ status: 429 });
  });

  it('shares a provider cooldown across scopes for the same seller while keeping independent sellers runnable', async () => {
    const firstInput = input(randomUUID());
    const seller = await importManagedConnection(firstInput);
    const sibling = await importManagedConnection({ ...firstInput, name: 'Sibling', source: { ...firstInput.source, scope: 'other warehouse' } });
    const a = await changeManagedSettings(owner, seller.id, { revision: 1, operation: 'resume' });
    const b = await changeManagedSettings(owner, sibling.id, { revision: 1, operation: 'resume' });
    const independent = await setup();
    const one = await requestManagedRead(owner, a.id, a.revision, randomUUID());
    const two = await requestManagedRead(owner, b.id, b.revision, randomUUID());
    fake.read.mockRejectedValueOnce(new MarketReadError('limited'));
    await executeManagedRead(one.run.id);
    fake.read.mockResolvedValue({ rows: [{ key: 'other', stock: 8 }], hasMore: false });
    await executeManagedRead(two.run.id);
    expect(fake.read).toHaveBeenCalledTimes(1);
    const later = await readManagedDetail(owner, b.id);
    expect(later.runs[0]).toMatchObject({ status: 'pending', attempts: 0, reason: 'limited' });
    await executeManagedRead((await requestManagedRead(owner, independent.id, independent.revision, randomUUID())).run.id);
    expect(fake.read).toHaveBeenCalledTimes(2);
  });

  it('audits only the operator change and bounded settings, without storing source or credentials', async () => {
    const one = await setup();
    await changeManagedSettings(owner, one.id, { revision: one.revision, operation: 'schedule', automatic: false, intervalMinutes: 75 });
    const event = await prisma.managedMarketAudit.findFirstOrThrow({
      where: { connectionId: one.id, operation: 'schedule' },
    });
    expect(event.settings).toEqual({ automatic: false, intervalMinutes: 75, status: 'active', credentialRevision: 1 });
    expect(JSON.stringify(event)).not.toMatch(/private-fixture|seller|secret|token/);
  });

  it('links only an existing owned variant and a current confirmed row without copying stock or price', async () => {
    const c = await setup();
    const key = 'stock-01';
    const run = await requestManagedRead(owner, c.id, c.revision, randomUUID());
    fake.read.mockResolvedValueOnce({ hasMore: true, rows: [{ key, stock: 0 }, { key: 'missing', state: 'missing', stock: null }] });
    await executeManagedRead(run.run.id);
    const box = { lengthMm: null, widthMm: null, heightMm: null, weightG: null };
    const product = await prisma.catalogWorkspaceProduct.create({ data: {
      ownerUserId: owner, originType: 'manual', title: 'Shop test item', hintData: {
        reviewedVariants: [{ key: 'blue', label: '蓝色', internalSku: 'blue-fixture', options: [], packaging: box }],
      },
    } });
    const otherProduct = await prisma.catalogWorkspaceProduct.create({ data: { ownerUserId: other, originType: 'manual', title: 'Other' } });
    const before = await readManagedDetail(owner, c.id);
    expect(before.latestRunId).toBe(run.run.id);
    expect(before.links).toEqual([]);
    const body = { operation: 'link' as const, revision: c.revision, runId: run.run.id, rowKey: key,
      productId: product.id, productRevision: 1, variantKey: 'blue', confirmed: true as const };
    for (const bad of [{ variantKey: null }, { variantKey: 'wrong' }, { rowKey: 'missing' }, { rowKey: 'foreign' },
      { revision: c.revision + 1 }, { productRevision: 2 }, { runId: randomUUID() }]) {
      await expect(applyManagedLink(owner, c.id, { ...body, ...bad })).rejects.toMatchObject({ status: 409 });
    }
    await expect(applyManagedLink(other, c.id, body)).rejects.toMatchObject({ status: 404 });
    await expect(applyManagedLink(owner, c.id, { ...body, productId: otherProduct.id, variantKey: null })).rejects.toMatchObject({ status: 404 });
    const receipts = await Promise.all([applyManagedLink(owner, c.id, body), applyManagedLink(owner, c.id, body)]);
    expect(receipts[0]).toEqual({ operation: 'link', rowKey: key });
    const saved = await readManagedDetail(owner, c.id);
    expect(saved.links).toHaveLength(1);
    expect(saved.links[0]).toMatchObject({ productId: product.id, rowKey: key, variantKey: 'blue', variantLabel: '蓝色', changed: false });
    expect(await prisma.catalogWorkspaceProduct.findUnique({ where: { id: product.id } })).toEqual(product);
    expect(fake.read).toHaveBeenCalledTimes(1);
    const next = await prisma.catalogWorkspaceProduct.create({ data: { ownerUserId: owner, originType: 'manual', title: 'Replacement' } });
    await expect(applyManagedLink(owner, c.id, { ...body, productId: next.id, variantKey: null })).rejects.toMatchObject({ status: 409 });
    await prisma.catalogWorkspaceProduct.update({ where: { id: product.id }, data: { revision: { increment: 1 }, hintData: {} } });
    expect((await readManagedDetail(owner, c.id)).links[0]).toMatchObject({ changed: true, variantLabel: null });
    const undo = { operation: 'unlink' as const, rowKey: key, runId: run.run.id, confirmed: true as const, revision: c.revision, linkId: saved.links[0]!.id };
    await expect(applyManagedLink(owner, c.id, { ...undo, linkId: randomUUID() })).rejects.toMatchObject({ status: 409 });
    await applyManagedLink(owner, c.id, undo);
    expect((await readManagedDetail(owner, c.id)).links).toHaveLength(0);
    await applyManagedLink(owner, c.id, { ...body, productId: next.id, variantKey: null });
    await expect(applyManagedLink(owner, c.id, undo)).rejects.toMatchObject({ status: 409 });
    await changeManagedSettings(owner, c.id, { operation: 'revoke', revision: c.revision });
    expect(await prisma.managedMarketLink.count({ where: { connectionId: c.id } })).toBe(0);
  });

  it('keeps a complete snapshot on partial, rejects stale settings and cancels queued work on revoke', async () => {
    const one = await setup();
    const run = await requestManagedRead(owner, one.id, one.revision, randomUUID());
    fake.read.mockResolvedValueOnce({ hasMore: false, rows: [{ key: 'sku', stock: 12 }] });
    await executeManagedRead(run.run.id);
    const success = await readManagedDetail(owner, one.id);
    expect(success.lastRead).toEqual(success.lastComplete);
    expect(success.connection.verifiedAt).toBeTruthy();
    const schedule = { operation: 'schedule' as const, revision: one.revision, automatic: true, intervalMinutes: 15 };
    const scheduled = await changeManagedSettings(owner, one.id, schedule);
    await expect(changeManagedSettings(owner, one.id, schedule)).rejects.toMatchObject({ status: 409 });
    await prisma.managedMarketConnection.update({ where: { id: one.id }, data: { nextAllowedAt: new Date(1) } });
    await Promise.all([dueManagedReads(), dueManagedReads()]);
    const auto = await readManagedDetail(owner, one.id);
    expect(auto.runs.filter(row => row.trigger === 'automatic')).toHaveLength(1);
    fake.read.mockResolvedValueOnce({ hasMore: true, rows: [{ key: 'sku', stock: null }] });
    await executeManagedRead(auto.runs[0]!.id);
    const partial = await readManagedDetail(owner, one.id);
    expect(partial.lastRead?.coverage).toBe('partial');
    expect(partial.lastComplete).toEqual(success.lastRead);
    await prisma.managedMarketConnection.update({ where: { id: one.id }, data: { nextAllowedAt: new Date(1) } });
    const pending = await requestManagedRead(owner, one.id, scheduled.revision, randomUUID());
    await changeManagedSettings(owner, one.id, { operation: 'revoke', revision: scheduled.revision });
    await executeManagedRead(pending.run.id);
    const revoked = await readManagedDetail(owner, one.id);
    expect(revoked).toMatchObject({ lastComplete: null, lastRead: null, connection: { status: 'revoked', automatic: false } });
    expect(revoked.runs[0]?.status).toBe('cancelled');
    expect((await prisma.managedMarketConnection.findUniqueOrThrow({ where: { id: one.id } })).sealedSource).toBeNull();
    expect(fake.read).toHaveBeenCalledTimes(2);
  });

  it('aborts in flight on credential rotation and cannot change seller or scope', async () => {
    const init = input(randomUUID());
    const added = await importManagedConnection(init);
    const one = await changeManagedSettings(owner, added.id, { operation: 'resume', revision: 1 });
    const run = await requestManagedRead(owner, one.id, one.revision, randomUUID());
    const rotating = { ...init, connectionId: one.id, revision: one.revision };
    await expect(importManagedConnection({ ...rotating, source: { ...init.source, id: 'another-seller' } })).rejects.toMatchObject({ status: 409 });
    fake.read.mockImplementationOnce(async (guard: () => Promise<void>) => {
      const replacement = await importManagedConnection({ ...rotating, source: { ...init.source, token: 'new-fixture-only' } });
      expect(replacement.status).toBe('paused');
      await expect(guard()).rejects.toThrow();
      return { rows: [{ key: 'old', stock: 5 }], hasMore: false };
    });
    await executeManagedRead(run.run.id);
    const view = await readManagedDetail(owner, one.id);
    expect(view.connection).toMatchObject({ status: 'paused', revision: 3, verifiedAt: null });
    expect(view.runs[0]).toMatchObject({ status: 'cancelled', reason: 'changed' });
    expect(view.lastRead).toBeNull();
  });

  it('recovers expired leases and stops after the retry budget, without publishing an untrusted error', async () => {
    const one = await setup();
    const row = (await requestManagedRead(owner, one.id, one.revision, randomUUID())).run;
    await prisma.managedMarketRun.update({ where: { id: row.id }, data: {
      status: 'running', leaseToken: randomUUID(), leaseUntil: new Date(0), attempts: 3,
    } });
    await recoverManagedReads();
    const view = await readManagedDetail(owner, one.id);
    expect(view.runs[0]).toMatchObject({ status: 'failed', reason: 'expired' });
    expect(fake.read).not.toHaveBeenCalled();
  });

  it('never retries unavailable credentials or enables a scheduler before verification', async () => {
    const one = await setup();
    await expect(changeManagedSettings(owner, one.id, { revision: one.revision, operation: 'schedule',
      automatic: true, intervalMinutes: 15 })).rejects.toMatchObject({ status: 409 });
    fake.read.mockRejectedValueOnce(new MarketReadError('unauthorized'));
    await executeManagedRead((await requestManagedRead(owner, one.id, one.revision, randomUUID())).run.id);
    const view = await readManagedDetail(owner, one.id);
    expect(view.runs[0]).toMatchObject({ status: 'failed', reason: 'unauthorized', attempts: 1 });
    expect(view.connection.status).toBe('paused');
  });
});
