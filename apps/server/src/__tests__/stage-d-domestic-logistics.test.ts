import Fastify from 'fastify';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockPrisma = vi.hoisted(() => ({
  cainiaoPackage: {
    upsert: vi.fn(),
    findFirst: vi.fn(),
    findMany: vi.fn(),
    update: vi.fn(),
  },
  order: {
    findFirst: vi.fn(),
    findMany: vi.fn(),
    findUnique: vi.fn(),
    update: vi.fn(),
  },
  orderTrackingEvent: {
    upsert: vi.fn(),
    findMany: vi.fn(),
  },
  warehouseLog: {
    findMany: vi.fn(),
  },
  $transaction: vi.fn(async (arg: any) => (typeof arg === 'function' ? arg(mockPrisma) : Promise.all(arg))),
}));

vi.mock('../lib/prisma.js', () => ({ prisma: mockPrisma }));
vi.mock('../lib/auth.js', () => ({
  authenticate: async (request: any) => {
    request.user = { userId: 'user-owner', actorUserId: 'user-owner', role: 'USER' };
  },
}));

import { logisticsRoutes, mapCainiaoStatusToDomesticStatus } from '../routes/logistics.js';
import { orderRoutes } from '../routes/order.js';

describe('Stage D: domestic logistics status propagation & tracking events', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockPrisma.$transaction.mockImplementation(async (arg: any) => (
      typeof arg === 'function' ? arg(mockPrisma) : Promise.all(arg)
    ));
  });

  it('D2-1: maps Chinese/English Cainiao status descriptions to normalized domesticStatus', () => {
    expect(mapCainiaoStatusToDomesticStatus('已签收', '您的快件已由驿站代收')).toBe('received');
    expect(mapCainiaoStatusToDomesticStatus('运输中', '已到达义乌分拨中心')).toBe('in_transit');
    expect(mapCainiaoStatusToDomesticStatus('派件中', '快递员正在派送')).toBe('in_transit');
    expect(mapCainiaoStatusToDomesticStatus('异常', '包裹破损退回发件人')).toBe('exception');
    expect(mapCainiaoStatusToDomesticStatus('已发货', '')).toBe('shipped');
  });

  it('D2-2: POST /api/logistics/cainiao-packages auto-links matching order, advances domesticStatus, and writes tracking event', async () => {
    const app = Fastify();
    await app.register(logisticsRoutes, { prefix: '/api/logistics' });

    mockPrisma.cainiaoPackage.upsert.mockResolvedValue({
      id: 'pkg-1',
      userId: 'user-owner',
      trackingNumber: 'YT778899001122',
      carrier: '圆通',
      status: '已签收',
      statusDesc: '快件已被杭州仓签收',
      updateTime: '2026-12-12 10:30:00',
      boundToOrderId: null,
    });
    mockPrisma.order.findMany.mockResolvedValue([
      { id: 'ord-1', domesticStatus: 'shipped', domesticTrackingNumber: 'YT778899001122' },
    ]);
    mockPrisma.cainiaoPackage.update.mockResolvedValue({});
    mockPrisma.order.update.mockResolvedValue({});
    mockPrisma.orderTrackingEvent.upsert.mockResolvedValue({});

    const res = await app.inject({
      method: 'POST',
      url: '/api/logistics/cainiao-packages',
      payload: {
        packages: [{
          trackingNumber: 'YT778899001122',
          carrier: '圆通',
          status: '已签收',
          statusDesc: '快件已被杭州仓签收',
          updateTime: '2026-12-12 10:30:00',
        }],
      },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ code: 1, data: { saved: 1, ordersUpdated: 1 } });
    expect(mockPrisma.order.update).toHaveBeenCalledWith({
      where: { id: 'ord-1' },
      data: expect.objectContaining({ domesticStatus: 'received', domesticCarrier: '圆通' }),
    });
    expect(mockPrisma.orderTrackingEvent.upsert).toHaveBeenCalledWith(expect.objectContaining({
      where: { orderId_substatus: { orderId: 'ord-1', substatus: 'domestic_received' } },
    }));
    await app.close();
  });

  it('D2-3: POST /api/logistics/cainiao-packages/:id/bind applies mapped domesticStatus and writes tracking event', async () => {
    const app = Fastify();
    await app.register(logisticsRoutes, { prefix: '/api/logistics' });

    mockPrisma.cainiaoPackage.findFirst.mockResolvedValue({
      id: 'pkg-2',
      userId: 'user-owner',
      trackingNumber: 'SF9988776655',
      carrier: '顺丰',
      status: '已签收',
      statusDesc: '仓库已签收',
      updateTime: '2026-12-12 09:00:00',
    });
    mockPrisma.order.findFirst.mockResolvedValue({ id: 'ord-2', domesticStatus: 'pending' });
    mockPrisma.cainiaoPackage.update.mockResolvedValue({});
    mockPrisma.order.update.mockResolvedValue({});
    mockPrisma.orderTrackingEvent.upsert.mockResolvedValue({});

    const res = await app.inject({
      method: 'POST',
      url: '/api/logistics/cainiao-packages/pkg-2/bind',
      payload: { orderId: 'ord-2' },
    });
    expect(res.statusCode).toBe(200);
    expect(mockPrisma.order.update).toHaveBeenCalledWith({
      where: { id: 'ord-2' },
      data: expect.objectContaining({
        domesticTrackingNumber: 'SF9988776655',
        domesticCarrier: '顺丰',
        domesticStatus: 'received',
      }),
    });
    expect(mockPrisma.orderTrackingEvent.upsert).toHaveBeenCalledTimes(1);
    await app.close();
  });

  it('D2-4: GET /api/orders/:id/logistics includes trackingEvents timeline', async () => {
    const app = Fastify();
    await app.register(orderRoutes, { prefix: '/api/orders' });

    mockPrisma.order.findUnique.mockResolvedValue({
      id: 'ord-3',
      postingNumber: 'POST-3',
      platformOrderId: 'PLAT-3',
      status: 'awaiting_deliver',
      subStatus: 'posting_awaiting_deliver',
      domesticTrackingNumber: 'SF9988776655',
      domesticCarrier: '顺丰',
      domesticStatus: 'received',
      shop: { userId: 'user-owner', name: 'Shop 1', platform: 'OZON', status: 'ACTIVE' },
    });
    mockPrisma.warehouseLog.findMany.mockResolvedValue([]);
    mockPrisma.orderTrackingEvent.findMany.mockResolvedValue([
      { id: 'ev-1', substatus: 'domestic_received', statusText: '顺丰 · 仓库已签收', source: 'cainiao', occurredAt: new Date('2026-12-12T01:00:00Z') },
    ]);

    const res = await app.inject({ method: 'GET', url: '/api/orders/ord-3/logistics' });
    expect(res.statusCode).toBe(200);
    expect(res.json().data.trackingEvents).toHaveLength(1);
    expect(res.json().data.trackingEvents[0].source).toBe('cainiao');
    await app.close();
  });
});
