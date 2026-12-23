import { describe, it, expect, vi, beforeEach } from 'vitest';
import Fastify from 'fastify';

const mocks = vi.hoisted(() => ({
  currentUser: { userId: 'u-1', actorUserId: 'u-1', role: 'ADMIN', isSuperAdmin: true, isSubAccount: false },
  returnRow: { id: 'ret-1', status: 'pending_review', raw: {}, amount: null as any },
  returnUpdateCount: 1,
  returnUpdateArgs: null as any,
  orderRow: { id: 'ord-1', purchaseOrderId: 'PO-OLD', shop: { userId: 'u-1', status: 'ACTIVE' } } as any,
  orderUpdateArgs: null as any,
  activeTags: [] as any[],
  orderFindManyResults: [] as any[],
}));

vi.mock('../lib/auth.js', () => ({
  authenticate: async (request: any) => {
    request.user = mocks.currentUser;
  },
  requireRole: () => async () => {},
}));

vi.mock('../lib/prisma.js', () => ({
  prisma: {
    return: {
      findUnique: async () => mocks.returnRow,
      updateMany: async (args: any) => {
        mocks.returnUpdateArgs = args;
        return { count: mocks.returnUpdateCount };
      },
    },
    shop: {
      findMany: async () => [{ id: 'shop-1' }],
    },
    order: {
      findUnique: async () => mocks.orderRow,
      findFirst: async () => mocks.orderRow,
      findMany: async () => mocks.orderFindManyResults,
      update: async (args: any) => {
        mocks.orderUpdateArgs = args;
        return { id: 'ord-1' };
      },
    },
    serviceTagConfig: {
      findMany: async () => mocks.activeTags,
    },
  },
}));

import { returnRoutes } from '../routes/return.js';
import { orderRoutes } from '../routes/order.js';

describe('M58: core routes audit fixes (return concurrency, order backfill & service tags)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.currentUser = { userId: 'u-1', actorUserId: 'u-1', role: 'ADMIN', isSuperAdmin: true, isSubAccount: false };
    mocks.returnRow = { id: 'ret-1', status: 'pending_review', raw: {}, amount: null };
    mocks.returnUpdateCount = 1;
    mocks.returnUpdateArgs = null;
    mocks.orderRow = { id: 'ord-1', purchaseOrderId: 'PO-OLD', shop: { userId: 'u-1', status: 'ACTIVE' } };
    mocks.orderUpdateArgs = null;
    mocks.activeTags = [];
    mocks.orderFindManyResults = [];
  });

  it('return.ts: enforces atomic pending_review condition (409 on concurrent review) and clears acceptedAt on reject', async () => {
    const app = Fastify();
    await app.register(returnRoutes, { prefix: '/api/returns' });

    const okReject = await app.inject({
      method: 'POST',
      url: '/api/returns/ret-1/review',
      payload: { action: 'reject', resolution: '不符合退件标准' },
    });
    expect(okReject.statusCode).toBe(200);
    expect(mocks.returnUpdateArgs.where).toEqual({ id: 'ret-1', status: 'pending_review' });
    expect(mocks.returnUpdateArgs.data.acceptedAt).toBeNull();

    // Concurrent second review returns 409
    mocks.returnUpdateCount = 0;
    const conflict = await app.inject({
      method: 'POST',
      url: '/api/returns/ret-1/review',
      payload: { action: 'approve' },
    });
    expect(conflict.statusCode).toBe(409);
  });

  it('order.ts: rejects disabled/invalid service tags and clears stale purchaseAmount when purchaseOrderId changes', async () => {
    const app = Fastify();
    await app.register(orderRoutes, { prefix: '/api/orders' });

    // Inactive tag submitted -> 400
    mocks.activeTags = [{ id: 'tag-1', fee: 2, needInspection: false }];
    const badTag = await app.inject({
      method: 'PUT',
      url: '/api/orders/ord-1/service-tags',
      payload: { tagIds: ['tag-1', 'tag-disabled'] },
    });
    expect(badTag.statusCode).toBe(400);

    // Changing purchaseOrderId without supplying purchaseAmount clears stale purchaseAmount
    const trackRes = await app.inject({
      method: 'PUT',
      url: '/api/orders/ord-1/domestic-tracking',
      payload: { domesticTrackingNumber: 'SF999888777', domesticCarrier: '顺丰', purchaseOrderId: 'PO-NEW' },
    });
    expect(trackRes.statusCode).toBe(200);
    expect(mocks.orderUpdateArgs.data.purchaseAmount).toBeNull();

    // Ambiguous purchase-backfill (2 orders matched by same purchaseOrderId) -> rejected without update
    mocks.orderFindManyResults = [{ id: 'ord-a', purchaseOrderId: 'PO-X' }, { id: 'ord-b', purchaseOrderId: 'PO-X' }];
    const ambRes = await app.inject({
      method: 'POST',
      url: '/api/orders/purchase-backfill',
      payload: { items: [{ purchaseOrderId: 'PO-X', purchasePlatform: '1688' }] },
    });
    expect(ambRes.statusCode).toBe(200);
    expect(ambRes.json().data.updated).toBe(0);
    expect(ambRes.json().data.results[0].msg).toContain('歧义');
  });
});
