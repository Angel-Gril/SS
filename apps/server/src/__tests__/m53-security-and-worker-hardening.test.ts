import { describe, it, expect, vi, beforeEach } from 'vitest';
import Fastify from 'fastify';

const mocks = vi.hoisted(() => ({
  currentUser: { userId: 'user-regular-1', role: 'USER', isSuperAdmin: false },
  userFindUnique: vi.fn(),
  userUpdate: vi.fn(),
  balanceLogCreate: vi.fn(),
  auditLogCreate: vi.fn(),
}));

vi.mock('../lib/auth.js', () => ({
  authenticate: async (request: any) => {
    request.user = mocks.currentUser;
  },
}));

vi.mock('../lib/prisma.js', () => ({
  prisma: {
    user: {
      findUnique: mocks.userFindUnique,
      update: mocks.userUpdate,
    },
    balanceLog: {
      create: mocks.balanceLogCreate,
    },
    auditLog: {
      create: mocks.auditLogCreate,
    },
    $transaction: async (fn: any) =>
      fn({
        user: {
          findUnique: mocks.userFindUnique,
          update: mocks.userUpdate,
        },
        balanceLog: {
          create: mocks.balanceLogCreate,
        },
      }),
  },
}));

import { financeRoutes } from '../routes/finance.js';
import { escapeCsv, parseOptionalExportDate } from '../routes/export.js';
import { accountRoutes } from '../routes/account.js';

describe('M53: security & finance recharge privilege escalation guard', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.currentUser = { userId: 'user-regular-1', role: 'USER', isSuperAdmin: false };
    mocks.userFindUnique.mockResolvedValue({
      id: 'user-regular-1',
      balance: {
        add: (n: number) => ({ toString: () => String(100 + n) }),
        toString: () => '100',
      },
    });
    mocks.balanceLogCreate.mockResolvedValue({ id: 'log-1' });
  });

  it('rejects regular USER calling POST /api/finance/recharge with 403', async () => {
    const app = Fastify();
    await app.register(financeRoutes, { prefix: '/api/finance' });

    const res = await app.inject({
      method: 'POST',
      url: '/api/finance/recharge',
      payload: { amount: 99999, description: 'self-credit attempt' },
    });

    expect(res.statusCode).toBe(403);
    expect(mocks.userUpdate).not.toHaveBeenCalled();
    expect(mocks.balanceLogCreate).not.toHaveBeenCalled();
  });

  it('allows ADMIN calling POST /api/finance/recharge', async () => {
    mocks.currentUser = { userId: 'admin-1', role: 'ADMIN', isSuperAdmin: true };
    const app = Fastify();
    await app.register(financeRoutes, { prefix: '/api/finance' });

    const res = await app.inject({
      method: 'POST',
      url: '/api/finance/recharge',
      payload: { amount: 50, description: 'admin adjustment' },
    });

    expect(res.statusCode).toBe(200);
    expect(mocks.userUpdate).toHaveBeenCalledTimes(1);
    expect(mocks.balanceLogCreate).toHaveBeenCalledTimes(1);
  });

  it('neutralizes CSV formula injection while preserving legitimate negative amounts', () => {
    expect(escapeCsv('=CMD()')).toBe("'=CMD()");
    expect(escapeCsv('+1+1')).toBe("'+1+1");
    expect(escapeCsv('@SUM(A1:A2)')).toBe("'@SUM(A1:A2)");
    expect(escapeCsv('-cmd|calc')).toBe("'-cmd|calc");
    expect(escapeCsv('-99.50')).toBe('-99.50');
    expect(escapeCsv('normal,text')).toBe('"normal,text"');
  });

  it('validates optional export dates cleanly instead of producing Invalid Date', () => {
    expect(parseOptionalExportDate(undefined)).toEqual({ valid: true, date: null });
    expect(parseOptionalExportDate('not-a-date')).toEqual({ valid: false });
    const ok = parseOptionalExportDate('2026-12-23');
    expect(ok.valid).toBe(true);
  });

  it('blocks sub-accounts from spending parent balance on POST /api/account/membership/upgrade', async () => {
    mocks.currentUser = {
      userId: 'parent-1',
      actorUserId: 'sub-1',
      role: 'USER',
      isSuperAdmin: false,
      isSubAccount: true,
    } as any;
    const app = Fastify();
    await app.register(accountRoutes, { prefix: '/api/account' });

    const res = await app.inject({
      method: 'POST',
      url: '/api/account/membership/upgrade',
      payload: { tier: 'PRO', months: 1 },
    });

    expect(res.statusCode).toBe(403);
  });
});
