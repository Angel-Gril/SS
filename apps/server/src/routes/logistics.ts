import type { FastifyInstance } from 'fastify';
import { authenticate } from '../lib/auth.js';
import { prisma } from '../lib/prisma.js';

export type NormalizedDomesticStatus = 'shipped' | 'in_transit' | 'received' | 'exception';

/** 将菜鸟/国内快递状态文本映射为 ERP 统一履约 domesticStatus（与 order-fulfillment-stage 对齐）。 */
export function mapCainiaoStatusToDomesticStatus(
  status?: string | null,
  statusDesc?: string | null,
): NormalizedDomesticStatus {
  const combined = `${String(status || '')} ${String(statusDesc || '')}`.toLowerCase();
  if (/异常|退回|退件|丢件|破损|滞留|拒收|疑难|exception|problem|abnormal|failed|return/i.test(combined)) {
    return 'exception';
  }
  if (/签收|代收|驿站已取|妥投|已送达|signed|delivered|received/i.test(combined)) {
    return 'received';
  }
  if (/派送|派件|运输|到达|离开|揽收|转运|分拨|发出|in_transit|transit|delivering|transport|picked/i.test(combined)) {
    return 'in_transit';
  }
  return 'shipped';
}

function parseUpdateTime(raw?: string | null): Date {
  if (!raw) return new Date();
  const parsed = new Date(String(raw).replace(/\//g, '-'));
  return Number.isFinite(parsed.getTime()) ? parsed : new Date();
}

function buildDomesticTrackingText(pkg: {
  carrier?: string | null;
  status?: string | null;
  statusDesc?: string | null;
  trackingNumber: string;
}, mapped: NormalizedDomesticStatus): string {
  const labelMap: Record<NormalizedDomesticStatus, string> = {
    shipped: '国内已发出',
    in_transit: '国内运输中',
    received: '国内已签收',
    exception: '国内物流异常',
  };
  const parts = [
    pkg.carrier ? String(pkg.carrier).trim() : '',
    pkg.statusDesc ? String(pkg.statusDesc).trim() : (pkg.status ? String(pkg.status).trim() : labelMap[mapped]),
  ].filter(Boolean);
  return (parts.join(' · ') || `${labelMap[mapped]} (${pkg.trackingNumber})`).slice(0, 300);
}

async function syncPackageStateToOrder(
  order: { id: string; domesticStatus?: string | null },
  pkg: {
    trackingNumber: string;
    carrier?: string | null;
    status?: string | null;
    statusDesc?: string | null;
    updateTime?: string | null;
  },
): Promise<boolean> {
  const mapped = mapCainiaoStatusToDomesticStatus(pkg.status, pkg.statusDesc);
  // 尊重已签收终态，避免旧状态倒退
  const nextStatus: NormalizedDomesticStatus = order.domesticStatus === 'received' && mapped !== 'exception'
    ? 'received'
    : mapped;
  const occurredAt = parseUpdateTime(pkg.updateTime);
  const statusText = buildDomesticTrackingText(pkg, nextStatus);
  const substatus = `domestic_${nextStatus}`;

  await prisma.order.update({
    where: { id: order.id },
    data: {
      domesticTrackingNumber: pkg.trackingNumber,
      domesticCarrier: pkg.carrier || '未知',
      domesticStatus: nextStatus,
    },
  });

  await prisma.orderTrackingEvent.upsert({
    where: { orderId_substatus: { orderId: order.id, substatus } },
    create: {
      orderId: order.id,
      substatus,
      statusText,
      source: 'cainiao',
      occurredAt,
    },
    update: {
      statusText,
      occurredAt,
    },
  });
  return true;
}

export async function logisticsRoutes(app: FastifyInstance) {
  app.addHook('preHandler', authenticate);

  // 接收扩展推送的菜鸟包裹数据，自动匹配已填单号或已绑定订单，推进 domesticStatus 并记录轨迹
  app.post('/cainiao-packages', async (request, reply) => {
    const { userId } = (request as any).user;
    const body = request.body as { packages: any[] };

    if (!body?.packages?.length) {
      return reply.status(400).send({ code: 0, msg: '无包裹数据' });
    }

    let saved = 0;
    let ordersUpdated = 0;
    for (const pkg of body.packages.slice(0, 200)) {
      if (!pkg.trackingNumber || pkg.trackingNumber.length < 8) continue;
      try {
        const upserted = await prisma.cainiaoPackage.upsert({
          where: { userId_trackingNumber: { userId, trackingNumber: pkg.trackingNumber } },
          create: {
            userId,
            trackingNumber: pkg.trackingNumber,
            carrier: pkg.carrier || null,
            carrierCode: pkg.carrierCode || null,
            status: pkg.status || null,
            statusDesc: pkg.statusDesc || null,
            updateTime: pkg.updateTime || null,
            sender: pkg.sender || null,
            receiver: pkg.receiver || null,
          },
          update: {
            carrier: pkg.carrier || undefined,
            carrierCode: pkg.carrierCode || undefined,
            status: pkg.status || undefined,
            statusDesc: pkg.statusDesc || undefined,
            updateTime: pkg.updateTime || undefined,
          },
        });
        saved++;

        const matchedOrders = await prisma.order.findMany({
          where: {
            shop: { userId, status: { not: 'DISABLED' } },
            OR: [
              ...(upserted?.boundToOrderId ? [{ id: upserted.boundToOrderId }] : []),
              { domesticTrackingNumber: pkg.trackingNumber },
            ],
          },
          select: { id: true, domesticStatus: true },
        });
        for (const order of matchedOrders) {
          await syncPackageStateToOrder(order, {
            trackingNumber: pkg.trackingNumber,
            carrier: pkg.carrier || upserted?.carrier,
            status: pkg.status || upserted?.status,
            statusDesc: pkg.statusDesc || upserted?.statusDesc,
            updateTime: pkg.updateTime || upserted?.updateTime,
          });
          if (upserted && !upserted.boundToOrderId) {
            await prisma.cainiaoPackage.update({
              where: { id: upserted.id },
              data: { boundToOrderId: order.id },
            });
          }
          ordersUpdated++;
        }
      } catch {
        // skip individual package errors
      }
    }

    return reply.send({
      code: 1,
      msg: `已同步 ${saved} 个包裹${ordersUpdated ? `，自动更新 ${ordersUpdated} 笔订单国内物流状态` : ''}`,
      data: { saved, ordersUpdated },
    });
  });

  // 获取未绑定的包裹列表（供前端下拉选择）
  app.get('/cainiao-packages', async (request) => {
    const { userId } = (request as any).user;
    const query = request.query as { bound?: string };

    const where: Record<string, unknown> = { userId };
    if (query.bound === 'false') where.boundToOrderId = null;

    const packages = await prisma.cainiaoPackage.findMany({
      where: where as any,
      orderBy: { syncedAt: 'desc' },
      take: 100,
    });

    return { code: 1, msg: 'ok', data: packages };
  });

  // 绑定包裹到订单（校验归属、同步真实国内物流状态并写入轨迹）
  app.post('/cainiao-packages/:id/bind', async (request, reply) => {
    const { userId } = (request as any).user;
    const { id } = request.params as { id: string };
    const body = request.body as { orderId: string };

    if (!body?.orderId) {
      return reply.status(400).send({ code: 0, msg: '请指定订单' });
    }

    const pkg = await prisma.cainiaoPackage.findFirst({ where: { id, userId } });
    if (!pkg) return reply.status(404).send({ code: 0, msg: '包裹不存在' });

    const order = await prisma.order.findFirst({
      where: { id: body.orderId, shop: { userId, status: { not: 'DISABLED' } } },
      select: { id: true, domesticStatus: true },
    });
    if (!order) return reply.status(404).send({ code: 0, msg: '订单不存在' });

    const mapped = mapCainiaoStatusToDomesticStatus(pkg.status, pkg.statusDesc);
    const nextStatus: NormalizedDomesticStatus = order.domesticStatus === 'received' && mapped !== 'exception'
      ? 'received'
      : mapped;
    const occurredAt = parseUpdateTime(pkg.updateTime);
    const statusText = buildDomesticTrackingText(pkg, nextStatus);
    const substatus = `domestic_${nextStatus}`;

    await prisma.$transaction([
      prisma.cainiaoPackage.update({
        where: { id },
        data: { boundToOrderId: order.id },
      }),
      prisma.order.update({
        where: { id: order.id },
        data: {
          domesticTrackingNumber: pkg.trackingNumber,
          domesticCarrier: pkg.carrier || '未知',
          domesticStatus: nextStatus,
        },
      }),
      prisma.orderTrackingEvent.upsert({
        where: { orderId_substatus: { orderId: order.id, substatus } },
        create: {
          orderId: order.id,
          substatus,
          statusText,
          source: 'cainiao',
          occurredAt,
        },
        update: {
          statusText,
          occurredAt,
        },
      }),
    ]);

    return reply.send({ code: 1, msg: '绑定成功' });
  });
}
