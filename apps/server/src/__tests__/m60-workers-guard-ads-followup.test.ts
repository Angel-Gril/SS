import Fastify from 'fastify';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { updateShopConfigLocked } from '../lib/shop-config-lock.js';
import { advertisingRoutes } from '../routes/advertising.js';
import { chatFollowupLogKey } from '../routes/chat.js';
import { OzonClient } from '../services/ozon-client.js';
import { fetchOzonPerformanceStatistics, syncShopOzonAdvertisingSnapshot } from '../services/ozon-advertising-sync.js';
import { runScheduledAdvertisingSync } from '../workers/advertising-sync.js';
import { runScheduledChatAutoFollowups } from '../workers/chat-auto-followup.js';
import { runScheduledPromotionAutoGuard } from '../workers/promotion-auto-guard.js';

const { db, tx } = vi.hoisted(() => {
  const tx = { $queryRaw: vi.fn(), shop: { findUnique: vi.fn(), update: vi.fn() } };
  const db = {
    $transaction: vi.fn(async work => work(tx)),
    shop: { findFirst: vi.fn(), findMany: vi.fn(), findUnique: vi.fn(), update: vi.fn() },
    exchangeRate: { findFirst: vi.fn() },
    product: { findMany: vi.fn() },
    supplyGoods: { findMany: vi.fn() },
    order: { findMany: vi.fn() },
    systemConfig: { findUnique: vi.fn(), upsert: vi.fn() },
  };
  return { db, tx };
});
vi.mock('../lib/prisma.js', () => ({ prisma: db }));
vi.mock('../lib/auth.js', () => ({
  authenticate: async (request: any) => { request.user = { userId: 'u1' }; },
}));
vi.mock('../lib/entitlement.js', () => ({ requireFeatureEntitlement: () => async () => {} }));
vi.mock('../lib/crypto.js', () => ({ encrypt: () => 'encrypted', decrypt: () => 'fixture' }));
vi.mock('bullmq', () => ({ Queue: class {}, Worker: class {} }));
vi.mock('../lib/bullmq-connection.js', () => ({ connection: {} }));
vi.mock('../lib/worker-registry.js', () => ({ registerWorker: vi.fn() }));

const now = '2026-12-20T12:00:00.000Z';
const shop = { id: 's1', userId: 'u1', clientId: 'client', apiKeyEncrypted: 'fixture' };
const latest = { concurrent: true, promotionAutoGuard: { enabled: true, minMarginPct: 32 } };

beforeEach(() => {
  vi.resetAllMocks();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(now));
  db.exchangeRate.findFirst.mockResolvedValue(null);
  db.shop.update.mockResolvedValue({});
  tx.shop.findUnique.mockResolvedValue({ config: latest });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function savedConfig() {
  expect(tx.shop.update).toHaveBeenCalledOnce();
  expect(db.shop.update).not.toHaveBeenCalled();
  expect(tx.$queryRaw).toHaveBeenCalledBefore(tx.shop.findUnique);
  expect(tx.shop.findUnique).toHaveBeenCalledBefore(tx.shop.update);
  return tx.shop.update.mock.calls[0]![0].data.config;
}

describe('M60 shop config', () => {
  it('locks before reading the latest config and merges only the patch', async () => {
    await updateShopConfigLocked('s1', prev => ({ enabledBefore: prev.promotionAutoGuard.enabled }));
    expect(db.$transaction).toHaveBeenCalledOnce();
    expect(tx.$queryRaw).toHaveBeenCalledWith(['SELECT id FROM "shops" WHERE id = ', ' FOR UPDATE'], 's1');
    expect(tx.shop.findUnique).toHaveBeenCalledWith({ where: { id: 's1' }, select: { config: true } });
    expect(savedConfig()).toEqual({ ...latest, enabledBefore: true });
  });

  it('normalizes invalid config and skips a null patch even without $queryRaw', async () => {
    tx.shop.findUnique.mockResolvedValue({ config: [] });
    const updater = vi.fn(() => null);
    db.$transaction.mockImplementationOnce(async work => work({ shop: tx.shop }));
    await updateShopConfigLocked('s1', updater);
    expect(updater).toHaveBeenCalledWith({});
    expect(tx.shop.update).not.toHaveBeenCalled();
  });

  it('never falls back to an unlocked update if acquiring the lock fails', async () => {
    tx.$queryRaw.mockRejectedValueOnce(new Error('lock failed'));
    await expect(updateShopConfigLocked('s1', () => ({}))).rejects.toThrow('lock failed');
    expect(tx.shop.findUnique).not.toHaveBeenCalled();
    expect(tx.shop.update).not.toHaveBeenCalled();
    expect(db.shop.update).not.toHaveBeenCalled();
  });

  it('PUT /credentials keeps the ownership check and concurrent settings', async () => {
    const app = Fastify();
    await app.register(advertisingRoutes);
    const payload = { shopId: 's1', performanceClientId: 'new-id', performanceClientSecret: 'fixture' };
    try {
      db.shop.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce({ ...shop, config: { stale: true } });
      const request = { method: 'PUT' as const, url: '/credentials', payload };
      expect((await app.inject(request)).statusCode).toBe(404);
      expect(db.$transaction).not.toHaveBeenCalled();
      expect((await app.inject(request)).json()).toMatchObject({ code: 1 });
      expect(db.shop.findFirst.mock.calls[0]![0].where).toMatchObject({ id: 's1', userId: 'u1' });
      expect(savedConfig()).toEqual({
        ...latest, performanceClientId: 'new-id', performanceClientSecretEncrypted: 'encrypted', performanceUpdatedAt: now,
      });
    } finally {
      await app.close();
    }
  });
});

describe('M60 advertising', () => {
  const configured = { ...shop, config: { performanceClientId: 'client', performanceClientSecretEncrypted: 'encrypted' } };
  const options = { pollDelayMs: 0, maxPollAttempts: 1, batchSize: 1 };
  const created = { UUID: 'batch' };
  const ready = { state: 'OK' };
  const report = { a: { report: { totals: { moneySpent: 0 }, rows: [{ sku: 'sku', moneySpent: 0 }] } } };

  function api(...responses: object[]) {
    const fetchImpl = vi.fn<typeof fetch>();
    for (const r of responses) {
      if (r instanceof Error) fetchImpl.mockRejectedValueOnce(r);
      else fetchImpl.mockResolvedValueOnce(r instanceof Response ? r : Response.json(r));
    }
    return fetchImpl;
  }

  it.each([
    { name: 'create HTTP error', responses: [Response.json(created, { status: 503 })] },
    { name: 'missing UUID', responses: [{}] },
    { name: 'network exception', responses: [new Error('offline')] },
    { name: 'poll error', responses: [created, { state: 'ERROR' }] },
    { name: 'poll HTTP error', responses: [created, Response.json(ready, { status: 502 })] },
    { name: 'timeout', responses: [created, { state: 'IN_PROGRESS' }] },
    { name: 'report HTTP error', responses: [created, ready, Response.json(report, { status: 500 })] },
    { name: 'invalid JSON', responses: [created, ready, new Response('broken')] },
    { name: 'error payload', responses: [created, ready, { error: 'failed' }] },
  ])('exposes $name and still collects the next batch', async ({ responses }) => {
    const fetchImpl = api(...responses, created, ready, report);
    const result = await fetchOzonPerformanceStatistics('fixture', ['b', 'b', 'a'], 'from', 'to', { ...options, fetchImpl });
    expect(result).toMatchObject({ failedBatchCount: 1, failedCampaignIds: ['b'], skuRows: [{ sku: 'sku' }] });
    expect(result.campaigns.get('a')?.spend).toBe(0);
  });

  it('counts failed batches separately from the affected campaign IDs', async () => {
    const fetchImpl = api({}, new Error('offline'));
    const result = await fetchOzonPerformanceStatistics('fixture', ['a', 'b', 'c'], 'from', 'to', {
      ...options, batchSize: 2, fetchImpl,
    });
    expect(result).toMatchObject({ failedBatchCount: 2, failedCampaignIds: ['a', 'b', 'c'] });
  });

  it('never treats a malformed campaign list as an empty account', async () => {
    const fetchImpl = api({ access_token: 'fixture' }, { error: 'unavailable' });
    await expect(syncShopOzonAdvertisingSnapshot(configured, 0.08, { ...options, fetchImpl })).rejects.toThrow(/列表/);
    expect(tx.shop.update).not.toHaveBeenCalled();
    expect(db.shop.update).not.toHaveBeenCalled();
  });

  it('preserves the latest complete snapshot when even one batch fails', async () => {
    const config = { ...latest, performanceSnapshot: { totalSpendRub: 120 } };
    tx.shop.findUnique.mockResolvedValue({ config });
    const fetchImpl = api({ access_token: 'fixture' }, { list: [{ id: 'a' }, { id: 'b' }] }, created, ready, report, {});
    await expect(syncShopOzonAdvertisingSnapshot(configured, 0.08, { ...options, fetchImpl })).rejects.toThrow(/不完整/);
    expect(savedConfig()).toEqual({ ...config, performanceLastError: expect.stringContaining('不完整'), performanceLastAttemptAt: now });
  });

  it('accepts confirmed zero spend, clears the error and retains concurrent changes', async () => {
    tx.shop.findUnique.mockResolvedValue({ config: { ...latest, performanceLastError: 'old' } });
    const fetchImpl = api({ access_token: 'fixture' }, { list: [{ id: 'a', spend: 80 }] }, created, ready, report);
    const result = await syncShopOzonAdvertisingSnapshot(configured, 0.08, { ...options, fetchImpl });
    expect(result.totalSpendRub).toBe(0);
    expect(savedConfig()).toMatchObject({
      ...latest, performanceLastError: null, performanceSnapshot: { statsFetched: true, totalSpendRub: 0 },
    });
  });

  it('isolates a failed shop without counting it as synced', async () => {
    db.shop.findMany.mockResolvedValue([configured, { ...configured, id: 's2' }]);
    vi.stubGlobal('fetch', api({ access_token: 'fixture' }, { list: [{ id: 'a' }] }, {}, { access_token: 'fixture' }, { list: [] }));
    expect(await runScheduledAdvertisingSync()).toMatchObject({ shopsSynced: 1, shopsFailed: 1 });
  });
});

describe('M60 promotion guard', () => {
  function actions(count: number) {
    return Array.from({ length: count }, (_, index) => ({ id: index + 1, participating_products_count: 1 }));
  }
  function product(id: number, price = 1) {
    return { id, price: '20', action_price: String(price) };
  }
  function mockPromotions() {
    db.shop.findMany.mockResolvedValue([{ ...shop, config: { promotionAutoGuard: { enabled: true, lastDeactivatedCount: 9 } } }]);
    db.shop.findUnique.mockResolvedValue({ config: latest });
    db.product.findMany.mockResolvedValue([]);
    db.supplyGoods.findMany.mockResolvedValue([]);
    const client = OzonClient.prototype;
    return {
      list: vi.spyOn(client, 'getPromotionActions').mockResolvedValue(actions(1)),
      page: vi.spyOn(client, 'getPromotionProducts').mockResolvedValue({ products: [product(1)] }),
      deactivate: vi.spyOn(client, 'deactivatePromotionProducts').mockResolvedValue({ product_ids: ['1'] }),
      protect: vi.spyOn(client, 'updatePrices').mockResolvedValue({ result: [] }),
    };
  }

  it('continues after a failed action and follows last_id beyond the tenth action', async () => {
    const { list, page, deactivate } = mockPromotions();
    list.mockResolvedValue([...actions(11), { id: 12, participating_products_count: 0 }]);
    page.mockImplementation(async (id, params) => {
      if (id === 1) throw new Error('unavailable');
      if (id !== 11) return { products: [product(id, 200)] };
      return params?.last_id === 'next'
        ? { products: [product(1)], total: 2 }
        : { products: [product(11, 200)], total: 2, last_id: 'next' };
    });
    const result = await runScheduledPromotionAutoGuard();
    expect(page).toHaveBeenCalledTimes(12);
    expect(page).toHaveBeenCalledWith(11, expect.objectContaining({ last_id: 'next' }));
    expect(deactivate).toHaveBeenCalledWith(11, [1]);
    expect(result).toMatchObject({ failedActions: 1, totalDeactivated: 1 });
    expect(savedConfig()).toMatchObject({
      ...latest, promotionAutoGuard: { ...latest.promotionAutoGuard, lastRunAt: now, lastDeactivatedCount: 1,
        partialScan: true, lastError: expect.any(String) },
    });
  });

  it('counts only confirmed removals and successful price protections in mixed receipts', async () => {
    const { list, page, deactivate, protect } = mockPromotions();
    list.mockResolvedValue(actions(2));
    page.mockResolvedValue({ products: [product(1), product(2)] });
    deactivate.mockResolvedValueOnce({ product_ids: ['1', '1', '99'] }).mockRejectedValueOnce(new Error('unified price'));
    const result = [
      { product_id: 1, updated: true, errors: [] },
      { product_id: 2, updated: false, errors: ['failed'] },
      { product_id: 99, updated: true, errors: [] },
    ];
    protect.mockResolvedValue({ result });
    expect(await runScheduledPromotionAutoGuard()).toMatchObject({ totalDeactivated: 1, totalProtected: 1, totalFailed: 2 });
    expect(savedConfig().promotionAutoGuard).toMatchObject({
      lastDeactivatedCount: 1, lastProtectedCount: 1, lastFailedCount: 2, partialScan: false,
    });
  });

  it('counts failed writes and still processes the next action', async () => {
    const { list, deactivate } = mockPromotions();
    list.mockResolvedValue(actions(2));
    deactivate.mockRejectedValueOnce(new Error('write failed'));
    expect(await runScheduledPromotionAutoGuard()).toMatchObject({ failedActions: 1, totalFailed: 1, totalDeactivated: 1 });
    expect(savedConfig().promotionAutoGuard).toMatchObject({ lastDeactivatedCount: 1, lastFailedCount: 1 });
  });

  it('never counts an explicit rejection or missing confirmation as a removal', async () => {
    const { page, deactivate } = mockPromotions();
    page.mockResolvedValue({ products: [product(1), product(2), product(3)] });
    deactivate.mockResolvedValue({ result: { product_ids: ['1', '2'], rejected: [{ product_id: 2 }] } });
    expect(await runScheduledPromotionAutoGuard()).toMatchObject({ totalDeactivated: 1, totalFailed: 2 });
  });

  it('resets stale counters and errors when no actions have participants', async () => {
    const { list, page } = mockPromotions();
    list.mockResolvedValue([{ id: 1, participating_products_count: 0 }]);
    tx.shop.findUnique.mockResolvedValue({ config: { promotionAutoGuard: {
      enabled: true, lastDeactivatedCount: 7, lastProtectedCount: 9, lastFailedCount: 2, partialScan: true, lastError: 'old',
    } } });
    await runScheduledPromotionAutoGuard();
    expect(page).not.toHaveBeenCalled();
    expect(savedConfig().promotionAutoGuard).toEqual({
      enabled: true, lastRunAt: now, lastDeactivatedCount: 0, lastProtectedCount: 0, lastFailedCount: 0,
      partialScan: false, lastError: null,
    });
  });

  it('stops on a repeated cursor without attempting to remove a product twice', async () => {
    const { page, deactivate } = mockPromotions();
    page.mockResolvedValue({ products: [product(1)], last_id: 'same', total: 10 });
    await runScheduledPromotionAutoGuard();
    expect(page).toHaveBeenCalledTimes(2);
    expect(deactivate).toHaveBeenCalledExactlyOnceWith(1, [1]);
    expect(savedConfig().promotionAutoGuard).toMatchObject({ lastDeactivatedCount: 1, partialScan: true });
  });

  it('checks enabled before every write and preserves newly disabled settings', async () => {
    const { list, deactivate } = mockPromotions();
    list.mockResolvedValue(actions(2));
    const disabled = { concurrent: true, promotionAutoGuard: { enabled: false, minProfitCny: 83 } };
    db.shop.findUnique.mockResolvedValueOnce({ config: latest }).mockResolvedValue({ config: disabled });
    tx.shop.findUnique.mockResolvedValue({ config: disabled });
    await runScheduledPromotionAutoGuard();
    expect(deactivate).toHaveBeenCalledTimes(1);
    expect(savedConfig()).toMatchObject(disabled);
  });

  it('bounds a never-ending cursor and marks an incomplete scan', async () => {
    const { page } = mockPromotions();
    let index = 0;
    page.mockImplementation(async () => ({ products: [product(++index, 200)], last_id: String(index), total: 30 }));
    await runScheduledPromotionAutoGuard();
    expect(page).toHaveBeenCalledTimes(20);
    expect(savedConfig().promotionAutoGuard).toMatchObject({ partialScan: true, lastDeactivatedCount: 0 });
  });

  it('clears stale success counters when listing actions fails', async () => {
    const { list } = mockPromotions();
    list.mockRejectedValue(new Error('unavailable'));
    tx.shop.findUnique.mockResolvedValue({ config: { promotionAutoGuard: { enabled: true, lastDeactivatedCount: 9, lastProtectedCount: 2 } } });
    await runScheduledPromotionAutoGuard();
    expect(savedConfig().promotionAutoGuard).toMatchObject({
      lastRunAt: now, lastDeactivatedCount: 0, lastProtectedCount: 0, partialScan: true, lastError: expect.any(String),
    });
  });
});

describe('M60 chat follow-up', () => {
  const config = { chatAutoFollowups: { enabled: true, maxDailyMessages: 3 } };
  function order(id: string, status = 'delivered') {
    return { id, status, postingNumber: 'post-' + id, updatedAt: new Date(now) };
  }
  beforeEach(() => {
    db.shop.findMany.mockResolvedValue([{ ...shop, config }]);
    db.systemConfig.findUnique.mockResolvedValue(null);
    db.order.findMany.mockResolvedValue([order('a')]);
  });

  it('skips unreadable, malformed and non-array logs but initializes a missing log for the next shop', async () => {
    db.shop.findMany.mockResolvedValue(['unreadable', 'invalid', 'object', 'empty', 'missing'].map(id => ({ id, config })));
    db.systemConfig.findUnique
      .mockRejectedValueOnce(new Error('read failed'))
      .mockResolvedValueOnce({ value: '{' })
      .mockResolvedValueOnce({ value: '{}' })
      .mockResolvedValueOnce({ value: '' });
    expect(await runScheduledChatAutoFollowups()).toMatchObject({ queuedTotal: 1 });
    expect(db.systemConfig.upsert).toHaveBeenCalledOnce();
    const { where, create, update } = db.systemConfig.upsert.mock.calls[0]![0];
    expect(where.key).toBe(chatFollowupLogKey('missing'));
    expect(create).toEqual({ key: where.key, value: update.value });
    expect(JSON.parse(create.value)).toMatchObject([{
      idempotencyKey: 'a:reviewInvite', status: 'pending_dispatch', createdAt: now, sentAt: null,
    }]);
  });

  it('finds delivered orders past 150 rows with the same timestamp and never marks them sent', async () => {
    const firstPage = Array.from({ length: 150 }, (_, i) => order(String(999 - i), 'delivering'));
    db.order.findMany.mockResolvedValueOnce(firstPage);
    expect(await runScheduledChatAutoFollowups()).toMatchObject({ queuedTotal: 1 });
    const [first, second] = db.order.findMany.mock.calls;
    expect(first![0]).toMatchObject({
      where: { shopId: 's1', updatedAt: { gte: new Date('2026-12-06T12:00:00.000Z') }, status: { not: 'cancelled' } },
      orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
    });
    expect(second![0].where.OR).toEqual(expect.arrayContaining([
      { updatedAt: { lt: new Date(now) } }, { updatedAt: new Date(now), id: { lt: '850' } },
    ]));
    const { update } = db.systemConfig.upsert.mock.calls[0]![0];
    expect(JSON.parse(update.value)).toMatchObject([{ orderId: 'a', status: 'pending_dispatch', createdAt: now, sentAt: null }]);
  });

  it('shares the daily cap across pending and legacy entries and deduplicates repeated runs', async () => {
    const logs = [
      { idempotencyKey: 'a:reviewInvite', status: 'pending_dispatch', createdAt: now, sentAt: null },
      { idempotencyKey: 'b:reviewInvite', sentAt: now },
      { idempotencyKey: 'c:reviewInvite', sentAt: '2026-12-19T10:00:00.000Z' },
    ];
    db.order.findMany.mockResolvedValue(['a', 'b', 'c', 'd', 'e'].map(id => order(id)));
    db.systemConfig.findUnique.mockResolvedValue({ value: JSON.stringify(logs) });
    expect(await runScheduledChatAutoFollowups()).toMatchObject({ queuedTotal: 1 });
    const { update } = db.systemConfig.upsert.mock.calls[0]![0];
    expect(JSON.parse(update.value)).toEqual([expect.objectContaining({ idempotencyKey: 'd:reviewInvite' }), ...logs]);
    db.systemConfig.findUnique.mockResolvedValue(update);
    expect(await runScheduledChatAutoFollowups()).toMatchObject({ queuedTotal: 0 });
    expect(db.systemConfig.upsert).toHaveBeenCalledOnce();
  });

  it('bounds a full 14-day scan at 1000 orders per shop', async () => {
    let scanned = 0;
    db.order.findMany.mockImplementation(async ({ take }) => {
      if (scanned >= 1000) throw new Error('scan limit exceeded');
      return Array.from({ length: take }, () => order(String(9999 - scanned++), 'delivering'));
    });
    await runScheduledChatAutoFollowups();
    expect(scanned).toBe(1000);
    expect(db.order.findMany).toHaveBeenCalledTimes(7);
    expect(db.systemConfig.upsert).not.toHaveBeenCalled();
  });

  it('retains idempotency keys for more than 500 recent candidates', async () => {
    const logs = Array.from({ length: 500 }, (_, i) => ({
      idempotencyKey: i + ':reviewInvite', createdAt: '2026-12-16T10:00:00.000Z', sentAt: null,
    }));
    db.systemConfig.findUnique.mockResolvedValue({ value: JSON.stringify(logs) });
    await runScheduledChatAutoFollowups();
    const { update } = db.systemConfig.upsert.mock.calls[0]![0];
    expect(JSON.parse(update.value)).toHaveLength(501);
    db.systemConfig.findUnique.mockResolvedValue(update);
    db.order.findMany.mockResolvedValue([order('499')]);
    expect(await runScheduledChatAutoFollowups()).toMatchObject({ queuedTotal: 0 });
  });
});
