import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import Fastify from 'fastify';

const mocks = vi.hoisted(() => ({
  currentUser: {
    userId: 'user-1',
    actorUserId: 'user-1',
    role: 'USER',
    isSuperAdmin: false,
    isSubAccount: false,
  } as any,
  userShops: [{ id: 'shop-1' }] as Array<{ id: string }>,
  logisticsBillRows: [] as any[],
  logisticsBillWhere: null as any,
  logisticsBillUpdateManyCount: 1,
  logisticsBillDeleteManyCount: 1,
  logisticsBillFindUnique: { id: 'bill-1', status: 'settled', fee: '50' } as any,
  inventoryItem: { id: 'inv-1', userId: 'user-1', sku: 'SKU-1', quantity: 5, costPrice: 10 } as any,
  inventoryUpdateManyCount: 1,
  inventoryLastUpdateData: null as any,
  inventoryRecordCreated: 0,
  inventoryTxCalled: false,
  whCommand: {
    id: 'cmd-1',
    shopId: 'shop-1',
    status: 'pending',
    commandType: 'create_warehouse',
    template: { name: 'W1', phone: '123', warehouseType: 'aggregator', workingDays: ['MONDAY'], cutInTime: 15, timeslotId: 1, isKgt: false },
  } as any,
  whClaimCount: 1,
  whOzonCalled: 0,
  whPollCommands: [] as any[],
  whPollUpdated: [] as any[],
  whShopById: {} as Record<string, any>,
  rechargeOrder: {
    id: 'rch-1',
    userId: 'user-1',
    paymentType: 'manual',
    status: 'pending',
    isProcessed: false,
    proofImage: null,
    proofNote: null,
  } as any,
  rechargeUpdateManyCount: 1,
  paymentProvider: { id: 'prov-1', type: 'epay', merchantKeyEncrypted: '' } as any,
  issueRow: { id: 'iss-1', status: 'open', resolution: null, shop: { userId: 'user-1' } } as any,
  issueUpdateManyCount: 1,
  supplyCreatedData: null as any,
  directSyncUpserts: [] as any[],
  directSyncExisting: [] as any[],
  ozonPages: [] as any[],
  decryptThrowsFor: '' as string,
}));

vi.mock('../lib/auth.js', () => ({
  authenticate: async (req: any) => {
    req.user = { ...mocks.currentUser };
  },
}));

vi.mock('../lib/crypto.js', () => ({
  decrypt: (v: string) => {
    if (mocks.decryptThrowsFor && v === mocks.decryptThrowsFor) throw new Error('corrupt cipher');
    return v;
  },
  encrypt: (v: string) => v,
}));

vi.mock('../routes/notification.js', () => ({
  createNotification: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('../services/exchange-rate.js', () => ({
  getRate: vi.fn(async (currency: string, date?: Date) => {
    const day = date ? date.toISOString().slice(0, 10) : '2026-10-01';
    if (currency === 'RUB') {
      return { rate: day === '2026-10-02' ? 0.1 : 0.08, source: 'test' };
    }
    if (currency === 'CNY') return { rate: 1, source: 'base' };
    return { rate: 1, source: 'unknown_currency' };
  }),
}));

vi.mock('../services/catalog-distribution.js', () => ({
  matchCatalogDistributionForPosting: vi.fn().mockResolvedValue(null),
}));

vi.mock('../services/ozon-client.js', () => ({
  OzonApiError: class extends Error {},
  OzonClient: class {
    async createWarehouseAggregator() {
      mocks.whOzonCalled += 1;
      return { operation_id: 'op-1' };
    }
    async getOperationStatus() {
      return { status: 'in_progress' };
    }
    async getPostingsList() {
      const next = mocks.ozonPages.shift() || { postings: [], has_next: false, cursor: '' };
      return next;
    }
    async getProductInfoList() {
      return [];
    }
  },
}));

vi.mock('../lib/prisma.js', () => {
  const tx = {
    inventoryItem: {
      create: vi.fn(async ({ data }: any) => ({ id: 'inv-new', ...data })),
      updateMany: vi.fn(async ({ data }: any) => {
        mocks.inventoryLastUpdateData = data;
        return { count: mocks.inventoryUpdateManyCount };
      }),
    },
    inventoryRecord: {
      create: vi.fn(async () => {
        mocks.inventoryRecordCreated += 1;
        return { id: 'rec-1' };
      }),
    },
  };
  return {
    prisma: {
      $transaction: vi.fn(async (arg: any) => {
        mocks.inventoryTxCalled = true;
        if (typeof arg === 'function') return arg(tx);
        return Promise.all(arg);
      }),
      shop: {
        findMany: vi.fn(async () => mocks.userShops),
        findFirst: vi.fn(async ({ where }: any) => ({
          id: where?.id || 'shop-1',
          userId: mocks.currentUser.userId,
          platform: 'OZON',
          status: 'ACTIVE',
          clientId: 'cid-1',
          apiKeyEncrypted: 'key-1',
        })),
        findUnique: vi.fn(async ({ where }: any) => {
          if (mocks.whShopById[where.id] !== undefined) return mocks.whShopById[where.id];
          return {
            id: where.id,
            userId: mocks.currentUser.userId,
            name: 'Shop 1',
            platform: 'OZON',
            status: 'ACTIVE',
            clientId: 'cid-1',
            apiKeyEncrypted: 'key-1',
          };
        }),
        update: vi.fn(async () => ({})),
      },
      logisticsBill: {
        count: vi.fn(async ({ where }: any) => {
          mocks.logisticsBillWhere = where;
          return mocks.logisticsBillRows.length;
        }),
        findMany: vi.fn(async ({ where }: any) => {
          mocks.logisticsBillWhere = where;
          return mocks.logisticsBillRows;
        }),
        findUnique: vi.fn(async () => mocks.logisticsBillFindUnique),
        updateMany: vi.fn(async () => ({ count: mocks.logisticsBillUpdateManyCount })),
        deleteMany: vi.fn(async () => ({ count: mocks.logisticsBillDeleteManyCount })),
      },
      inventoryItem: {
        findUnique: vi.fn(async () => mocks.inventoryItem),
        create: tx.inventoryItem.create,
        updateMany: tx.inventoryItem.updateMany,
      },
      inventoryRecord: {
        create: tx.inventoryRecord.create,
      },
      warehouseUpdateCommand: {
        findUnique: vi.fn(async () => mocks.whCommand),
        findMany: vi.fn(async () => mocks.whPollCommands),
        updateMany: vi.fn(async (args: any) => {
          mocks.whPollUpdated.push(args);
          return { count: mocks.whClaimCount };
        }),
        update: vi.fn(async (args: any) => {
          mocks.whPollUpdated.push(args);
          return { id: args.where.id, ...args.data };
        }),
      },
      rechargeOrder: {
        findFirst: vi.fn(async () => mocks.rechargeOrder),
        findUnique: vi.fn(async () => mocks.rechargeOrder),
        updateMany: vi.fn(async () => ({ count: mocks.rechargeUpdateManyCount })),
        update: vi.fn(async () => mocks.rechargeOrder),
      },
      paymentProvider: {
        findUnique: vi.fn(async () => mocks.paymentProvider),
      },
      paymentNotifyLog: {
        create: vi.fn(async () => ({})),
      },
      expressIssue: {
        findUnique: vi.fn(async () => mocks.issueRow),
        updateMany: vi.fn(async () => ({ count: mocks.issueUpdateManyCount })),
        update: vi.fn(async ({ data }: any) => ({ ...mocks.issueRow, ...data })),
      },
      supplyGoods: {
        count: vi.fn(async () => 0),
        findMany: vi.fn(async () => []),
        aggregate: vi.fn(async () => ({ _sum: { purchasePrice: 0 } })),
        create: vi.fn(async ({ data }: any) => {
          mocks.supplyCreatedData = data;
          return { id: 'sup-1', ...data };
        }),
      },
      product: {
        findMany: vi.fn(async () => []),
      },
      order: {
        findMany: vi.fn(async () => mocks.directSyncExisting),
        upsert: vi.fn(async (args: any) => {
          mocks.directSyncUpserts.push(args);
          return { id: `ord-${mocks.directSyncUpserts.length}` };
        }),
      },
      orderTrackingEvent: {
        upsert: vi.fn(async () => ({})),
      },
    },
  };
});

import { calculateOzonOrderTotalRub } from '../services/ozon-order-sync-contract.js';
import { readEffectiveFinanceTransactions } from '../services/ozon-finance-accrual.js';
import { syncOrdersDirect } from '../services/order-sync-direct.js';
import { logisticsBillRoutes } from '../routes/logistics-bill.js';
import { inventoryRoutes } from '../routes/inventory.js';
import { warehouseCommandRoutes } from '../routes/warehouse-command.js';
import { pollOnce } from '../workers/warehouse-command-poll.js';
import { handleEpayNotify, uploadManualRechargeProof } from '../services/recharge.js';
import { rechargeRoutes } from '../routes/recharge.js';
import { issueRoutes } from '../routes/issue.js';
import { supplyRoutes } from '../routes/supply.js';

describe('M59: orders split-posting schema & peripheral audit fixes', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.currentUser = { userId: 'user-1', actorUserId: 'user-1', role: 'USER', isSuperAdmin: false, isSubAccount: false };
    mocks.userShops = [{ id: 'shop-1' }];
    mocks.logisticsBillRows = [];
    mocks.logisticsBillWhere = null;
    mocks.logisticsBillUpdateManyCount = 1;
    mocks.logisticsBillDeleteManyCount = 1;
    mocks.logisticsBillFindUnique = { id: 'bill-1', status: 'settled', fee: '50' };
    mocks.inventoryItem = { id: 'inv-1', userId: 'user-1', sku: 'SKU-1', quantity: 5, costPrice: 10 };
    mocks.inventoryUpdateManyCount = 1;
    mocks.inventoryLastUpdateData = null;
    mocks.inventoryRecordCreated = 0;
    mocks.inventoryTxCalled = false;
    mocks.whClaimCount = 1;
    mocks.whOzonCalled = 0;
    mocks.whPollCommands = [];
    mocks.whPollUpdated = [];
    mocks.whShopById = {};
    mocks.rechargeOrder = { id: 'rch-1', userId: 'user-1', paymentType: 'manual', status: 'pending', isProcessed: false, proofImage: null, proofNote: null };
    mocks.rechargeUpdateManyCount = 1;
    mocks.paymentProvider = { id: 'prov-1', type: 'epay', merchantKeyEncrypted: '' };
    mocks.issueRow = { id: 'iss-1', status: 'open', resolution: null, shop: { userId: 'user-1' } };
    mocks.issueUpdateManyCount = 1;
    mocks.supplyCreatedData = null;
    mocks.directSyncUpserts = [];
    mocks.directSyncExisting = [];
    mocks.ozonPages = [];
    mocks.decryptThrowsFor = '';
  });

  it('Order schema uses non-null postingNumber unique per shop and indexes [shopId, platformOrderId]', async () => {
    const schema = readFileSync(resolve(process.cwd(), 'prisma/schema.prisma'), 'utf8');
    const orderBlock = schema.slice(schema.indexOf('model Order {'), schema.indexOf('model OrderTrackingEvent {'));
    expect(orderBlock).toContain('postingNumber   String    @map("posting_number")');
    expect(orderBlock).toContain('@@unique([shopId, postingNumber])');
    expect(orderBlock).toContain('@@index([shopId, platformOrderId])');
    expect(orderBlock).not.toContain('@@unique([shopId, platformOrderId])');

    const migrationSql = readFileSync(
      resolve(process.cwd(), 'prisma/migrations/20261223120000_order_unique_posting_number/migration.sql'),
      'utf8',
    );
    expect(migrationSql).toContain('RAISE EXCEPTION');
    expect(migrationSql).not.toContain('-dup-');

    const fakeFinanceDb = {
      ozonFinanceTransaction: {
        findMany: vi.fn(async () => [
          {
            operationId: 'op-p1',
            operationType: 'OperationAgentDeliveredToCustomer',
            operationDate: new Date('2026-10-01T10:00:00Z'),
            orderId: '9001',
            postingNumber: '9001-0001-1',
            category: 'commission',
            amountCny: -12,
            raw: {},
          },
          {
            operationId: 'op-p2',
            operationType: 'OperationAgentDeliveredToCustomer',
            operationDate: new Date('2026-10-01T10:00:00Z'),
            orderId: '9001',
            postingNumber: '9001-0001-2',
            category: 'commission',
            amountCny: -25,
            raw: {},
          },
        ]),
      },
    } as any;
    const p2Txns = await readEffectiveFinanceTransactions(fakeFinanceDb, {
      shopId: 'shop-1',
      orderId: '9001',
      postingNumber: '9001-0001-2',
    });
    expect(p2Txns).toHaveLength(1);
    expect(p2Txns[0]?.operationId).toBe('op-p2');
  });

  it('P1 order-sync-direct: preserves split postings under the same order_id via shopId_postingNumber', async () => {
    mocks.ozonPages = [{
      has_next: false,
      cursor: '',
      postings: [
        {
          order_id: 9001,
          posting_number: '9001-0001-1',
          status: 'awaiting_packaging',
          in_process_at: '2026-10-01T10:00:00Z',
          products: [{ offer_id: 'A', price: '100', quantity: 1, currency_code: 'RUB' }],
        },
        {
          order_id: 9001,
          posting_number: '9001-0001-2',
          status: 'awaiting_deliver',
          in_process_at: '2026-10-01T10:05:00Z',
          products: [{ offer_id: 'B', price: '200', quantity: 1, currency_code: 'RUB' }],
        },
      ],
    }];

    const res = await syncOrdersDirect('shop-1', 'user-1', '2026-10-01T00:00:00Z');
    expect(res).toEqual({ created: 2, updated: 0 });
    expect(mocks.directSyncUpserts).toHaveLength(2);
    expect(mocks.directSyncUpserts[0].where).toEqual({
      shopId_postingNumber: { shopId: 'shop-1', postingNumber: '9001-0001-1' },
    });
    expect(mocks.directSyncUpserts[1].where).toEqual({
      shopId_postingNumber: { shopId: 'shop-1', postingNumber: '9001-0001-2' },
    });
    expect(mocks.directSyncUpserts[0].create.platformOrderId).toBe('9001');
    expect(mocks.directSyncUpserts[1].create.platformOrderId).toBe('9001');
  });

  it('P1 ozon-order-sync-contract: caches FX rates per date so multi-day syncs never reuse wrong-day rates', async () => {
    const sharedRates = new Map<string, number>();
    const resolveRate = vi.fn(async (currency: string, date: Date) => {
      if (currency === 'CNY') return { rate: 1, source: 'base' };
      const day = date.toISOString().slice(0, 10);
      return { rate: day === '2026-10-02' ? 0.1 : 0.08, source: 'test' };
    });

    const day1 = await calculateOzonOrderTotalRub(
      [{ price: '80', quantity: 1, currency_code: 'CNY' }],
      new Date('2026-10-01T10:00:00Z'),
      sharedRates,
      resolveRate,
    );
    const day2 = await calculateOzonOrderTotalRub(
      [{ price: '80', quantity: 1, currency_code: 'CNY' }],
      new Date('2026-10-02T10:00:00Z'),
      sharedRates,
      resolveRate,
    );
    expect(day1).toBe(1000);
    expect(day2).toBe(800);
  });

  it('P0/P1/P2 logistics-bill.ts: blocks cross-tenant shopId IDOR, protects settled bills, and reports real settled count', async () => {
    const app = Fastify();
    await app.register(logisticsBillRoutes, { prefix: '/api/logistics-bills' });

    // P0 IDOR: regular USER passing another tenant's shopId gets empty result without querying it
    const idor = await app.inject({
      method: 'GET',
      url: '/api/logistics-bills?shopId=other-tenant-shop',
    });
    expect(idor.statusCode).toBe(200);
    expect(idor.json().data).toEqual({ total: 0, rows: [] });
    expect(mocks.logisticsBillWhere).toBeNull();

    // P1 settled bill update/delete returns 409
    mocks.currentUser = { userId: 'admin-1', actorUserId: 'admin-1', role: 'ADMIN', isSuperAdmin: true, isSubAccount: false };
    mocks.logisticsBillUpdateManyCount = 0;
    mocks.logisticsBillDeleteManyCount = 0;
    const putSettled = await app.inject({
      method: 'PUT',
      url: '/api/logistics-bills/bill-1',
      payload: { fee: 1 },
    });
    expect(putSettled.statusCode).toBe(409);

    const delSettled = await app.inject({
      method: 'DELETE',
      url: '/api/logistics-bills/bill-1',
    });
    expect(delSettled.statusCode).toBe(409);

    // P2 settle reports actual DB count, not request ids.length
    mocks.logisticsBillUpdateManyCount = 1;
    const settleRes = await app.inject({
      method: 'POST',
      url: '/api/logistics-bills/settle',
      payload: { ids: ['b1', 'b2', 'b1'] },
    });
    expect(settleRes.statusCode).toBe(200);
    expect(settleRes.json().data).toMatchObject({ settledCount: 1, skippedCount: 1 });
    expect(settleRes.json().msg).toContain('1');
  });

  it('P1/P2 inventory.ts: prevents negative stock race, omits stale costPrice, and wraps initial stock in transaction', async () => {
    const app = Fastify();
    await app.register(inventoryRoutes, { prefix: '/api/inventory' });

    // P1 concurrent OUT where conditional updateMany affects 0 rows -> no record created
    mocks.inventoryUpdateManyCount = 0;
    const outRace = await app.inject({
      method: 'POST',
      url: '/api/inventory/record',
      payload: { sku: 'SKU-1', type: 'OUT', quantity: 4 },
    });
    expect(outRace.json().code).toBe(0);
    expect(mocks.inventoryRecordCreated).toBe(0);

    // P2 OUT without costPrice must omit costPrice from DB update payload
    mocks.inventoryUpdateManyCount = 1;
    const outOk = await app.inject({
      method: 'POST',
      url: '/api/inventory/record',
      payload: { sku: 'SKU-1', type: 'OUT', quantity: 2 },
    });
    expect(outOk.json().code).toBe(1);
    expect(mocks.inventoryLastUpdateData).not.toHaveProperty('costPrice');

    // P2 POST / with quantity > 0 uses $transaction
    mocks.inventoryItem = null;
    mocks.inventoryTxCalled = false;
    const createRes = await app.inject({
      method: 'POST',
      url: '/api/inventory',
      payload: { sku: 'SKU-NEW', productName: 'Widget', quantity: 10 },
    });
    expect(createRes.statusCode).toBe(201);
    expect(mocks.inventoryTxCalled).toBe(true);
  });

  it('P1/P2 warehouse-command & poll: atomically claims accept/reject and isolates decrypt errors + timeouts', async () => {
    const app = Fastify();
    await app.register(warehouseCommandRoutes, { prefix: '/api/warehouse-commands' });

    // P1 concurrent accept loses atomic claim -> 409 and never calls Ozon
    mocks.whClaimCount = 0;
    const acceptRace = await app.inject({ method: 'POST', url: '/api/warehouse-commands/cmd-1/accept' });
    expect(acceptRace.statusCode).toBe(409);
    expect(mocks.whOzonCalled).toBe(0);

    // P1 concurrent reject loses atomic claim -> 409
    const rejectRace = await app.inject({ method: 'POST', url: '/api/warehouse-commands/cmd-1/reject' });
    expect(rejectRace.statusCode).toBe(409);

    // P2 pollOnce isolates corrupt decrypt on cmd-bad and still times out cmd-stale
    mocks.decryptThrowsFor = 'BAD_KEY';
    mocks.whShopById = {
      'shop-bad': { id: 'shop-bad', userId: 'u1', name: 'Bad', clientId: 'c1', apiKeyEncrypted: 'BAD_KEY' },
      'shop-old': { id: 'shop-old', userId: 'u2', name: 'Old', clientId: 'c2', apiKeyEncrypted: 'OK_KEY' },
    };
    mocks.whPollCommands = [
      { id: 'cmd-bad', shopId: 'shop-bad', status: 'running', operationId: 'op-bad', acceptedAt: new Date(), template: { name: 'T1' } },
      { id: 'cmd-old', shopId: 'shop-old', status: 'running', operationId: 'op-old', acceptedAt: new Date(Date.now() - 25 * 3600 * 1000), template: { name: 'T2' } },
    ];
    await pollOnce();
    const updatedIds = mocks.whPollUpdated.map((u) => u.where.id);
    expect(updatedIds).toContain('cmd-bad');
    expect(updatedIds).toContain('cmd-old');
  });

  it('P1/P2 recharge: atomic proof upload, empty provider key rejection, and safe proofImage validation', async () => {
    // P1 empty key must never verify MD5 with ''
    const notify = await handleEpayNotify({
      providerId: 'prov-1',
      rawParams: { out_trade_no: 'ORD1', sign: 'anything' },
      ip: '127.0.0.1',
    });
    expect(notify.success).toBe(false);
    expect(notify.response).toBe('provider error');

    // P1 concurrent proof upload fails when updateMany count !== 1
    mocks.rechargeUpdateManyCount = 0;
    await expect(uploadManualRechargeProof('rch-1', 'user-1', { proofNote: 'paid' })).rejects.toThrow(/不能提交凭证/);

    // P2 javascript: URL rejected at route boundary
    const app = Fastify();
    await app.register(rechargeRoutes, { prefix: '/api/recharge' });
    const badProof = await app.inject({
      method: 'POST',
      url: '/api/recharge/rch-1/upload-proof',
      payload: { proofImage: 'javascript:alert(1)' },
    });
    expect(badProof.statusCode).toBe(400);
  });

  it('P2 issue.ts: atomic close & blocks mutating already-closed issues', async () => {
    const app = Fastify();
    await app.register(issueRoutes, { prefix: '/api/issues' });

    mocks.issueUpdateManyCount = 0;
    const closeRace = await app.inject({
      method: 'POST',
      url: '/api/issues/iss-1/close',
      payload: { resolution: 'done' },
    });
    expect(closeRace.statusCode).toBe(409);

    mocks.issueRow = { id: 'iss-1', status: 'closed', resolution: 'final', shop: { userId: 'user-1' } };
    const reopen = await app.inject({
      method: 'PUT',
      url: '/api/issues/iss-1',
      payload: { status: 'resolved' },
    });
    expect(reopen.statusCode).toBe(409);
  });

  it('P2 supply.ts: normalizes non-CNY purchasePrice into CNY before storing so totals never mix currencies', async () => {
    const app = Fastify();
    await app.register(supplyRoutes, { prefix: '/api/supply' });

    // P2 supply.ts fixed-point Decimal conversion & existing schema columns
    const res = await app.inject({
      method: 'POST',
      url: '/api/supply',
      payload: { title: 'Rub Item', purchasePrice: 1000, currency: 'RUB' },
    });
    expect(res.statusCode).toBe(200);
    expect(mocks.supplyCreatedData.currency).toBe('CNY');
    expect(Number(mocks.supplyCreatedData.purchasePrice)).toBe(80);
    expect(mocks.supplyCreatedData.originalCurrency).toBe('RUB');
    expect(Number(mocks.supplyCreatedData.originalPrice)).toBe(1000);
    expect(mocks.supplyCreatedData.metadata).toMatchObject({ originalCurrency: 'RUB', originalPurchasePrice: 1000 });

    // P2 logistics-bill rejects coerced boolean/decimal weight; recharge rejects empty https://
    const appBill = Fastify();
    await appBill.register(logisticsBillRoutes, { prefix: '/api/logistics-bills' });
    mocks.currentUser = { userId: 'admin-1', actorUserId: 'admin-1', role: 'ADMIN', isSuperAdmin: true, isSubAccount: false };
    const badWeight = await appBill.inject({
      method: 'PUT',
      url: '/api/logistics-bills/bill-1',
      payload: { weight: 0.9 },
    });
    expect(badWeight.statusCode).toBe(400);

    const appRch = Fastify();
    await appRch.register(rechargeRoutes, { prefix: '/api/recharge' });
    const bareUrl = await appRch.inject({
      method: 'POST',
      url: '/api/recharge/rch-1/upload-proof',
      payload: { proofImage: 'https://' },
    });
    expect(bareUrl.statusCode).toBe(400);
  });
});
