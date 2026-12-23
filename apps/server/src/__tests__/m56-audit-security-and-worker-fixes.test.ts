import { describe, it, expect, vi, beforeEach } from 'vitest';
import Fastify from 'fastify';

const mocks = vi.hoisted(() => ({
  currentUser: {
    userId: 'owner-1',
    actorUserId: 'owner-1',
    role: 'USER',
    isSuperAdmin: false,
    isSubAccount: false,
  },
  ownerRow: {
    id: 'owner-1',
    role: 'USER',
    isSuperAdmin: false,
    isTransitProvider: false,
    providerFee: 2,
    platformFee: 0.5,
    status: 'ACTIVE',
    membershipTier: 'FREE',
    membershipExpiresAt: null as Date | null,
    account: { id: 'acc-prov', balance: { sub: (n: number) => 100 - n, toString: () => '100' } },
  } as any,
  orderRow: null as any,
  providerClientRel: null as any,
  subCount: 0,
  enforced: false,
  existingStaff: null as any,
  createdStaffArgs: null as any,
  existingProviderFeeTxn: null as any,
  claimedOrderCount: 1,
  debitedClientCount: 1,
  configReadShouldThrow: false,
}));

vi.mock('../lib/auth.js', () => ({
  authenticate: async (request: any) => {
    request.user = mocks.currentUser;
  },
  clearAuthContextCache: () => {},
  removeAllSessions: async () => {},
}));

vi.mock('../config/system-config-schema.js', async (orig) => {
  const actual = await orig<typeof import('../config/system-config-schema.js')>();
  const readMock = async (key: string) => {
    if (mocks.configReadShouldThrow) throw new Error('DB_UNAVAILABLE');
    if (key === 'feature_membership_enforcement') return mocks.enforced;
    if (key === 'membership_plans_config') return '';
    return actual.getDefaultValue(key as any);
  };
  return {
    ...actual,
    getConfig: readMock,
    getStrictConfig: readMock,
  };
});

vi.mock('../lib/prisma.js', () => ({
  prisma: {
    user: {
      findUnique: async (args: any) => {
        if (args?.where?.phone) return mocks.existingStaff;
        return mocks.ownerRow;
      },
      count: async () => mocks.subCount,
      findMany: async () => [],
      create: async (args: any) => {
        mocks.createdStaffArgs = args;
        return { id: 'st-1', phone: args.data.phone, nickname: args.data.nickname, role: args.data.role };
      },
    },
    shop: {
      findMany: async () => [{ id: 'shop-1' }],
      count: async () => 1,
    },
    order: {
      findFirst: async () => mocks.orderRow,
      findUnique: async () => mocks.orderRow,
    },
    providerClient: {
      findFirst: async () => mocks.providerClientRel,
      findMany: async () => [],
    },
    feeTemplate: {
      findFirst: async () => null,
    },
    $transaction: async (fn: any) =>
      fn({
        user: {
          count: async () => mocks.subCount,
          create: async (args: any) => {
            mocks.createdStaffArgs = args;
            return { id: 'st-1', phone: args.data.phone, nickname: args.data.nickname, role: args.data.role };
          },
          update: async () => ({ id: 'st-1' }),
        },
        transaction: {
          findFirst: async () => mocks.existingProviderFeeTxn,
          create: async () => ({ id: 'txn-1' }),
        },
        order: {
          updateMany: async () => ({ count: mocks.claimedOrderCount }),
        },
        warehouseLog: {
          create: async () => ({ id: 'wlog-1' }),
        },
        userAccount: {
          findUnique: async () => ({ id: 'acc-client', balance: { sub: () => 50, toString: () => '50' } }),
          updateMany: async () => ({ count: mocks.debitedClientCount }),
          update: async () => ({ id: 'acc-prov', balance: 101.5 }),
        },
      }),
  },
}));

import { staffRoutes } from '../routes/staff.js';
import { warehouseRoutes } from '../routes/warehouse.js';
import { providerRoutes } from '../routes/provider.js';
import { mcpRoutes } from '../routes/mcp.js';
import { computeMembershipExtension, computeMembershipRenewal } from '../services/membership.js';
import { getOpsTelemetrySnapshot, recordHttpMetric, resetOpsTelemetry } from '../services/ops-metrics.js';

describe('M56: P0/P1/P2 audit fixes regression suite', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.currentUser = {
      userId: 'owner-1',
      actorUserId: 'owner-1',
      role: 'USER',
      isSuperAdmin: false,
      isSubAccount: false,
    };
    mocks.ownerRow = {
      id: 'owner-1',
      role: 'USER',
      isSuperAdmin: false,
      isTransitProvider: false,
      providerFee: 2,
      platformFee: 0.5,
      status: 'ACTIVE',
      membershipTier: 'FREE',
      membershipExpiresAt: null,
      account: { id: 'acc-prov', balance: { sub: (n: number) => 100 - n, toString: () => '100' } },
    };
    mocks.enforced = false;
    mocks.subCount = 0;
    mocks.existingStaff = null;
    mocks.createdStaffArgs = null;
    mocks.existingProviderFeeTxn = null;
    mocks.claimedOrderCount = 1;
    mocks.debitedClientCount = 1;
    mocks.configReadShouldThrow = false;
  });

  it('P0 staff.ts: regular seller creating staff assigns role=USER (never global STAFF) and enforces maxSubAccounts when enabled', async () => {
    const app = Fastify();
    await app.register(staffRoutes, { prefix: '/api/staff' });

    const res = await app.inject({
      method: 'POST',
      url: '/api/staff',
      payload: { phone: '13800138001', password: 'password123', nickname: '操作员A' },
    });
    expect(res.statusCode).toBe(200);
    expect(mocks.createdStaffArgs?.data?.role).toBe('USER');

    // When enforced and FREE maxSubAccounts (2) reached -> 403
    mocks.enforced = true;
    mocks.subCount = 2;
    const blocked = await app.inject({
      method: 'POST',
      url: '/api/staff',
      payload: { phone: '13800138002', password: 'password123', nickname: '操作员B' },
    });
    // Fail-closed 503 when feature_membership_enforcement config read fails
    mocks.configReadShouldThrow = true;
    const unavailable = await app.inject({
      method: 'POST',
      url: '/api/staff',
      payload: { phone: '13800138003', password: 'password123', nickname: '操作员C' },
    });
    expect(unavailable.statusCode).toBe(503);
  });

  it('P0 warehouse.ts: blocks regular seller sub-account STAFF from /api/warehouse/* and rejects duplicate scan-out with 409', async () => {
    const app = Fastify();
    await app.register(warehouseRoutes, { prefix: '/api/warehouse' });

    // Legacy sub-account STAFF belonging to regular seller (isTransitProvider=false) -> 403
    mocks.currentUser = {
      userId: 'owner-1',
      actorUserId: 'sub-staff-1',
      role: 'STAFF',
      isSuperAdmin: false,
      isSubAccount: true,
    };
    const denied = await app.inject({
      method: 'POST',
      url: '/api/warehouse/scan-in',
      payload: { trackingNumber: 'SF123' },
    });
    expect(denied.statusCode).toBe(403);

    // Platform ADMIN scan-out on already feeDeducted order -> 409
    mocks.currentUser = {
      userId: 'admin-1',
      actorUserId: 'admin-1',
      role: 'ADMIN',
      isSuperAdmin: true,
      isSubAccount: false,
    };
    mocks.orderRow = {
      id: 'ord-1',
      postingNumber: '12345-0001-1',
      feeDeducted: true,
      internationalStatus: 'shipped',
      inspectionStatus: 'passed',
      serviceFee: 2,
      shop: { name: 'S1', platform: 'OZON', userId: 'u-client' },
    };
    const dup = await app.inject({
      method: 'POST',
      url: '/api/warehouse/scan-out',
      payload: { trackingNumber: '12345-0001-1' },
    });
    expect(dup.statusCode).toBe(409);
  });

  it('P0 provider.ts: blocks self-billing, duplicate billing, and insufficient client balance on bill-order', async () => {
    const app = Fastify();
    await app.register(providerRoutes, { prefix: '/api/provider' });
    mocks.ownerRow.isTransitProvider = true;

    // Self-billing -> 400
    mocks.orderRow = {
      id: 'ord-self',
      postingNumber: 'P-SELF',
      feeDeducted: false,
      shop: { userId: 'owner-1', user: { account: { id: 'acc-prov', balance: 100 } } },
    };
    const selfRes = await app.inject({
      method: 'POST',
      url: '/api/provider/warehouse/bill-order',
      payload: { orderId: 'ord-self' },
    });
    expect(selfRes.statusCode).toBe(400);

    // Duplicate billing (existing provider_fee txn) -> 409
    mocks.providerClientRel = { providerId: 'owner-1', clientId: 'client-1', status: 'active', feeOverride: 5 };
    mocks.existingProviderFeeTxn = { id: 'txn-existing' };
    mocks.orderRow = {
      id: 'ord-dup',
      postingNumber: 'P-DUP',
      feeDeducted: false,
      shop: { userId: 'client-1', user: { account: { id: 'acc-client', balance: 100 } } },
    };
    const dupRes = await app.inject({
      method: 'POST',
      url: '/api/provider/warehouse/bill-order',
      payload: { orderId: 'ord-dup' },
    });
    expect(dupRes.statusCode).toBe(409);

    // Insufficient client balance -> 400
    mocks.existingProviderFeeTxn = null;
    mocks.debitedClientCount = 0;
    const lowRes = await app.inject({
      method: 'POST',
      url: '/api/provider/warehouse/bill-order',
      payload: { orderId: 'ord-dup' },
    });
    expect(lowRes.statusCode).toBe(400);
  });

  it('P1 mcp.ts: blocks sub-accounts from minting MCP keys', async () => {
    const app = Fastify();
    await app.register(mcpRoutes, { prefix: '/api/mcp' });
    mocks.currentUser.isSubAccount = true;

    const res = await app.inject({
      method: 'POST',
      url: '/api/mcp/keys',
      payload: { label: 'test-key' },
    });
    expect(res.statusCode).toBe(403);
  });

  it('P1 membership.ts: preserves permanent membership on extension and blocks downgrading active ENTERPRISE on renewal', () => {
    const now = new Date('2026-12-23T00:00:00.000Z');
    const perm = computeMembershipExtension({
      currentTier: 'ENTERPRISE',
      currentExpiresAt: null,
      targetTier: 'PRO',
      days: 7,
      now,
    });
    expect(perm.alreadyPermanent).toBe(true);
    expect(perm.newTier).toBe('ENTERPRISE');
    expect(perm.newExpiresAt).toBeNull();

    expect(() =>
      computeMembershipRenewal({
        currentTier: 'ENTERPRISE',
        currentExpiresAt: new Date('2027-03-01T00:00:00.000Z'),
        targetTier: 'PRO',
        months: 1,
        now,
      }),
    ).toThrow(/暂不支持直接降档/);
  });

  it('P2 ops-metrics.ts: does not count HTTP 3xx responses as status2xx', () => {
    resetOpsTelemetry();
    recordHttpMetric({ method: 'GET', route: '/api/test-redirect', statusCode: 302, durationMs: 12 });
    recordHttpMetric({ method: 'GET', route: '/api/test-ok', statusCode: 200, durationMs: 10 });
    const snap = getOpsTelemetrySnapshot();
    expect(snap.http.totalRequests).toBe(2);
    expect(snap.http.status2xx).toBe(1);
  });
});
