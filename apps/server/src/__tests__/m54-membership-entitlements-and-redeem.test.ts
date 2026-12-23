import { describe, it, expect, vi, beforeEach } from 'vitest';
import Fastify from 'fastify';

const mocks = vi.hoisted(() => ({
  currentUser: { userId: 'u-1', actorUserId: 'u-1', role: 'USER', isSuperAdmin: false, isSubAccount: false },
  enforced: false,
  plansJson: '',
  codeRecord: null as any,
  claimCount: 1,
  userRow: { id: 'u-1', role: 'USER', isSuperAdmin: false, membershipTier: 'FREE', membershipExpiresAt: null as Date | null },
  userUpdate: vi.fn(),
  auditCreate: vi.fn(),
}));

vi.mock('../lib/auth.js', () => ({
  authenticate: async (request: any) => {
    request.user = mocks.currentUser;
  },
}));

vi.mock('../config/system-config-schema.js', async (orig) => {
  const actual = await orig<typeof import('../config/system-config-schema.js')>();
  const readMock = async (key: string) => {
    if (key === 'feature_membership_enforcement') return mocks.enforced;
    if (key === 'membership_plans_config') return mocks.plansJson;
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
      findUnique: async () => mocks.userRow,
      update: mocks.userUpdate,
    },
    auditLog: {
      create: mocks.auditCreate,
    },
    $transaction: async (fn: any) =>
      fn({
        membershipRedeemCode: {
          findUnique: async () => mocks.codeRecord,
          updateMany: async () => ({ count: mocks.claimCount }),
        },
        user: {
          findUnique: async () => mocks.userRow,
          update: mocks.userUpdate,
        },
      }),
  },
}));

import {
  checkFeatureEntitlement,
  computeMembershipExtension,
  computeSignupTrialGrant,
  generateRedeemCode,
  normalizeRedeemCode,
  parseMembershipPlansConfig,
  resolveEffectiveMembership,
} from '../services/membership.js';
import { requireFeatureEntitlement } from '../lib/entitlement.js';
import { accountRoutes } from '../routes/account.js';

describe('M54: configurable ERP membership entitlements, duration extension & redeem codes', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.currentUser = { userId: 'u-1', actorUserId: 'u-1', role: 'USER', isSuperAdmin: false, isSubAccount: false };
    mocks.enforced = false;
    mocks.plansJson = '';
    mocks.claimCount = 1;
    mocks.userRow = { id: 'u-1', role: 'USER', isSuperAdmin: false, membershipTier: 'FREE', membershipExpiresAt: null };
    mocks.codeRecord = {
      id: 'code-1',
      code: 'SS-ABCD-2345-EFGH',
      tier: 'PRO',
      days: 30,
      status: 'UNUSED',
      expiresAt: null,
    };
  });

  it('parses custom plan prices, quotas & feature matrix and falls back cleanly on malformed JSON', () => {
    const custom = parseMembershipPlansConfig(JSON.stringify({
      PRO: { label: '卖家专业版', monthlyPriceCny: 129, maxShops: 30, maxSubAccounts: 15, features: ['promotion_guard', 'advertising', 'invalid_key'] },
      FREE: { monthlyPriceCny: 999, maxShops: 5, features: [] },
    }));
    expect(custom.PRO.label).toBe('卖家专业版');
    expect(custom.PRO.monthlyPriceCny).toBe(129);
    expect(custom.PRO.maxShops).toBe(30);
    expect(custom.PRO.features).toEqual(['promotion_guard', 'advertising']);
    // FREE always remains 0 CNY
    expect(custom.FREE.monthlyPriceCny).toBe(0);
    expect(custom.FREE.maxShops).toBe(5);
    expect(custom.FREE.features).toEqual([]);

    const fallback = parseMembershipPlansConfig('{broken json');
    expect(fallback.PRO.monthlyPriceCny).toBe(99);
  });

  it('stacks remaining days on extension and never downgrades an active ENTERPRISE user', () => {
    const now = new Date('2026-12-23T00:00:00.000Z');
    const futureExp = new Date('2027-01-02T00:00:00.000Z'); // +10 days remaining

    // Active PRO + 30 days -> +40 days total
    const extPro = computeMembershipExtension({
      currentTier: 'PRO',
      currentExpiresAt: futureExp,
      targetTier: 'PRO',
      days: 30,
      now,
    });
    expect(extPro.newTier).toBe('PRO');
    expect(extPro.newExpiresAt?.toISOString()).toBe('2027-02-01T00:00:00.000Z');

    // Active ENTERPRISE redeeming a PRO gift card keeps ENTERPRISE and stacks days
    const extEnt = computeMembershipExtension({
      currentTier: 'ENTERPRISE',
      currentExpiresAt: futureExp,
      targetTier: 'PRO',
      days: 7,
      now,
    });
    expect(extEnt.newTier).toBe('ENTERPRISE');
    expect(extEnt.newExpiresAt?.toISOString()).toBe('2027-01-09T00:00:00.000Z');

    // Expired PRO starts cleanly from now
    const extExpired = computeMembershipExtension({
      currentTier: 'PRO',
      currentExpiresAt: new Date('2026-12-01T00:00:00.000Z'),
      targetTier: 'PRO',
      days: 7,
      now,
    });
    expect(extExpired.newExpiresAt?.toISOString()).toBe('2026-12-30T00:00:00.000Z');
  });

  it('generates and normalizes unambiguous redeem codes', () => {
    const code = generateRedeemCode('SS');
    expect(code).toMatch(/^SS-[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]{4}$/);
    expect(normalizeRedeemCode('  ss-abcd-2345-efgh  ')).toBe('SS-ABCD-2345-EFGH');
  });

  it('checks feature entitlement softly when unenforced and blocks strictly when enforced', async () => {
    const freeMembership = resolveEffectiveMembership({ rawTier: 'FREE', role: 'USER' });
    expect(checkFeatureEntitlement({ membership: freeMembership, feature: 'advertising', enforced: false }).allowed).toBe(true);
    expect(checkFeatureEntitlement({ membership: freeMembership, feature: 'advertising', enforced: true }).allowed).toBe(false);

    const app = Fastify();
    app.get('/test-adv', {
      preHandler: [
        async (req: any) => { req.user = mocks.currentUser; },
        requireFeatureEntitlement('advertising'),
      ],
    }, async () => ({ code: 1 }));

    // Unenforced -> 200
    mocks.enforced = false;
    expect((await app.inject({ method: 'GET', url: '/test-adv' })).statusCode).toBe(200);

    // Enforced + FREE user -> 403
    mocks.enforced = true;
    const blocked = await app.inject({ method: 'GET', url: '/test-adv' });
    expect(blocked.statusCode).toBe(403);
    expect(blocked.json().errorCode).toBe('MEMBERSHIP_FEATURE_REQUIRED');

    // Enforced + active PRO user -> 200
    mocks.userRow = {
      id: 'u-1',
      role: 'USER',
      isSuperAdmin: false,
      membershipTier: 'PRO',
      membershipExpiresAt: new Date(Date.now() + 86400000 * 10),
    };
    expect((await app.inject({ method: 'GET', url: '/test-adv' })).statusCode).toBe(200);
  });

  it('atomically redeems valid code, rejects sub-accounts and rejects concurrent double-redemption', async () => {
    const app = Fastify();
    await app.register(accountRoutes, { prefix: '/api/account' });

    // Valid redeem -> 200 + user updated
    const ok = await app.inject({
      method: 'POST',
      url: '/api/account/membership/redeem',
      payload: { code: 'ss-abcd-2345-efgh' },
    });
    expect(ok.statusCode).toBe(200);
    expect(ok.json().data.daysAdded).toBe(30);
    expect(mocks.userUpdate).toHaveBeenCalledTimes(1);

    // Concurrent race where atomic updateMany returns count=0 -> 400
    mocks.claimCount = 0;
    const race = await app.inject({
      method: 'POST',
      url: '/api/account/membership/redeem',
      payload: { code: 'SS-ABCD-2345-EFGH' },
    });
    expect(race.statusCode).toBe(400);

    // Sub-account blocked -> 403
    mocks.currentUser = { ...mocks.currentUser, isSubAccount: true };
    const sub = await app.inject({
      method: 'POST',
      url: '/api/account/membership/redeem',
      payload: { code: 'SS-ABCD-2345-EFGH' },
    });
    expect(sub.statusCode).toBe(403);
  });

  it('computes configurable signup free trial grants accurately (0=off, 7d PRO, 14d ENTERPRISE)', () => {
    const now = new Date('2026-12-23T00:00:00.000Z');
    const off = computeSignupTrialGrant({ trialDays: 0, trialTier: 'PRO', now });
    expect(off).toEqual({
      granted: false,
      days: 0,
      membershipTier: 'FREE',
      membershipExpiresAt: null,
      membershipNote: null,
    });

    const pro7 = computeSignupTrialGrant({ trialDays: 7, trialTier: 'PRO', now });
    expect(pro7.granted).toBe(true);
    expect(pro7.membershipTier).toBe('PRO');
    expect(pro7.days).toBe(7);
    expect(pro7.membershipExpiresAt?.toISOString()).toBe('2026-12-30T00:00:00.000Z');

    const ent14 = computeSignupTrialGrant({ trialDays: 14, trialTier: 'ENTERPRISE', now });
    expect(ent14.granted).toBe(true);
    expect(ent14.membershipTier).toBe('ENTERPRISE');
    expect(ent14.membershipExpiresAt?.toISOString()).toBe('2027-01-06T00:00:00.000Z');
  });
});
