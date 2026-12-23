import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { authenticate } from '../lib/auth.js';
import { prisma } from '../lib/prisma.js';
import { logAudit, extractRequestMeta } from '../lib/audit-log.js';
import { platformShopScopeSchema, restrictOwnedShopIds } from '../services/platform-shop-scope.js';

const rechargeSchema = z.object({
  amount: z.coerce.number().positive('充值金额必须大于 0').max(100000),
  description: z.string().optional(),
});

export interface ParsedPurchaseCostRow {
  sku: string;
  postingNumber: string;
  purchaseCostCny: number;
}

/**
 * 含税零售价剥离增值税（VAT）估算：
 * 若商品含税售价为 R、增值税率为 r（例如 0.22 代表 22%），则税额 = R * r / (1 + r)。
 */
export function computeInclusiveVat(revenueCny: number, vatRate: number): number {
  const rev = Number(revenueCny);
  const rate = Number(vatRate);
  if (!Number.isFinite(rev) || rev <= 0 || !Number.isFinite(rate) || rate <= 0) return 0;
  const clamped = Math.min(0.5, rate);
  return (rev * clamped) / (1 + clamped);
}

export function parsePurchaseCostCsvRows(csvText: string): ParsedPurchaseCostRow[] {
  const cleaned = String(csvText || '').replace(/^﻿/, '');
  const lines = cleaned.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (!lines.length) return [];

  const splitLine = (line: string) =>
    (line.includes('\t') ? line.split('\t') : line.split(',')).map((c) => c.trim().replace(/^"|"$/g, ''));

  const headerCells = splitLine(lines[0]!).map((h) => h.toLowerCase());
  const hasHeader = headerCells.some((h) => /sku|货号|posting|订单|price|cost|采购/i.test(h));
  const skuIdx = hasHeader ? headerCells.findIndex((h) => /sku|offer|货号/i.test(h)) : 0;
  const costIdx = hasHeader ? headerCells.findIndex((h) => /price|cost|amount|采购|成本/i.test(h)) : 1;
  const postIdx = hasHeader ? headerCells.findIndex((h) => /posting|order|订单/i.test(h)) : 2;

  const start = hasHeader ? 1 : 0;
  const rows: ParsedPurchaseCostRow[] = [];
  for (let i = start; i < lines.length && rows.length < 2000; i++) {
    const cells = splitLine(lines[i]!);
    const sku = skuIdx >= 0 ? String(cells[skuIdx] || '').trim().slice(0, 100) : '';
    const postingNumber = postIdx >= 0 ? String(cells[postIdx] || '').trim().slice(0, 100) : '';
    const rawCost = costIdx >= 0 ? String(cells[costIdx] || '').replace(/[¥￥,\s]/g, '') : '';
    const cost = Number(rawCost);
    if ((!sku && !postingNumber) || !Number.isFinite(cost) || cost <= 0) continue;
    rows.push({ sku, postingNumber, purchaseCostCny: Math.round(cost * 100) / 100 });
  }
  return rows;
}

export async function financeRoutes(app: FastifyInstance) {
  app.addHook('preHandler', authenticate);

  app.get('/balance', async (request) => {
    const { userId } = (request as any).user;
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { balance: true },
    });
    return { code: 1, msg: 'ok', data: { balance: user?.balance.toString() ?? '0' } };
  });

  app.post('/recharge', async (request, reply) => {
    const { userId, role } = (request as any).user;
    if (role !== 'ADMIN') {
      return reply.status(403).send({
        code: 0,
        msg: '无权手动充值，请使用在线支付或联系管理员',
      });
    }

    const parsed = rechargeSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ code: 0, msg: parsed.error.issues[0]?.message ?? '参数错误' });
    }

    const { amount, description } = parsed.data;

    const result = await prisma.$transaction(async (tx) => {
      const user = await tx.user.findUnique({ where: { id: userId } });
      if (!user) throw new Error('用户不存在');

      const balanceBefore = user.balance;
      const balanceAfter = balanceBefore.add(amount);

      await tx.user.update({
        where: { id: userId },
        data: { balance: balanceAfter },
      });

      const log = await tx.balanceLog.create({
        data: {
          userId,
          type: 'RECHARGE',
          amount,
          balanceBefore,
          balanceAfter,
          description: description || '管理员手动充值',
        },
      });

      return { balance: balanceAfter.toString(), logId: log.id };
    });

    await logAudit({
      actorId: userId,
      actorRole: role,
      action: 'finance.manual_recharge',
      target: `user:${userId}`,
      after: { amount, logId: result.logId },
      ...extractRequestMeta(request),
    }).catch(() => {});

    return reply.send({ code: 1, msg: '充值成功', data: result });
  });

  app.get('/logs', async (request) => {
    const { userId } = (request as any).user;
    const query = request.query as { offset?: string; limit?: string; type?: string };

    const offset = Math.max(0, Number(query.offset) || 0);
    const limit = Math.min(100, Math.max(1, Number(query.limit) || 20));

    const where: Record<string, unknown> = { userId };
    if (query.type) where.type = query.type;

    const [total, rows] = await Promise.all([
      prisma.balanceLog.count({ where: where as any }),
      prisma.balanceLog.findMany({
        where: where as any,
        skip: offset,
        take: limit,
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          type: true,
          amount: true,
          balanceBefore: true,
          balanceAfter: true,
          description: true,
          metadata: true,
          createdAt: true,
        },
      }),
    ]);

    return {
      code: 1,
      msg: 'ok',
      data: {
        total,
        rows: rows.map((r) => ({
          ...r,
          amount: r.amount.toString(),
          balanceBefore: r.balanceBefore.toString(),
          balanceAfter: r.balanceAfter.toString(),
        })),
      },
    };
  });

  app.get('/stats', async (request) => {
    const { userId } = (request as any).user;

    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { balance: true },
    });

    const totalRecharge = await prisma.balanceLog.aggregate({
      where: { userId, type: 'RECHARGE' },
      _sum: { amount: true },
    });

    const totalConsume = await prisma.balanceLog.aggregate({
      where: { userId, type: 'CONSUME' },
      _sum: { amount: true },
    });

    const recentLogs = await prisma.balanceLog.findMany({
      where: { userId },
      take: 5,
      orderBy: { createdAt: 'desc' },
      select: { type: true, amount: true, description: true, createdAt: true },
    });

    return {
      code: 1,
      msg: 'ok',
      data: {
        balance: user?.balance.toString() ?? '0',
        totalRecharge: totalRecharge._sum.amount?.toString() ?? '0',
        totalConsume: totalConsume._sum.amount?.toString() ?? '0',
        recentLogs: recentLogs.map((l) => ({ ...l, amount: l.amount.toString() })),
      },
    };
  });

  app.get('/profit', async (request, reply) => {
    const { userId } = (request as any).user;
    const query = request.query as {
      shopId?: string;
      platform?: string;
      startDate?: string;
      endDate?: string;
      commissionRate?: string;
      exchangeRate?: string;
      shippingCost?: string;
    };

    const scope = platformShopScopeSchema.safeParse(request.query);
    if (!scope.success) return reply.status(400).send({ code: 0, msg: '平台或店铺参数无效' });
    const userShops = await prisma.shop.findMany({ where: { userId, status: { not: 'DISABLED' }, ...(scope.data.platform ? { platform: scope.data.platform } : {}) }, select: { id: true, name: true, platform: true, config: true } });
    const shopIds = restrictOwnedShopIds(userShops.map(shop => shop.id), scope.data.shopId);

    const startDate = query.startDate ? new Date(query.startDate) : new Date(Date.now() - 30 * 24 * 3600 * 1000);
    const endDate = query.endDate
      ? (/^\d{4}-\d{2}-\d{2}$/u.test(query.endDate.trim())
          ? new Date(`${query.endDate.trim()}T23:59:59.999Z`)
          : new Date(query.endDate))
      : new Date();

    const commissionRate = Number(query.commissionRate) || 0.15;
    const exchangeRate = Number(query.exchangeRate) || 0.078;
    const defaultShipping = Number(query.shippingCost) || 0;
    const rawVatRate = Number((query as any).vatRate);
    const vatRate = Number.isFinite(rawVatRate) && rawVatRate > 0 ? Math.min(0.5, rawVatRate) : 0;

    const orders = await prisma.order.findMany({
      where: {
        shopId: { in: shopIds },
        status: { notIn: ['cancelled'] },
        createdAt: { gte: startDate, lte: endDate },
      },
      select: {
        id: true,
        postingNumber: true,
        totalAmount: true,
        currency: true,
        purchaseAmount: true,
        items: true,
        createdAt: true,
        shop: { select: { name: true, platform: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 500,
    });

    const supplyGoods = await prisma.supplyGoods.findMany({
      where: { userId },
      select: { sku: true, purchasePrice: true },
    });
    const costMap = new Map(supplyGoods.filter((s) => s.sku && s.purchasePrice).map((s) => [s.sku!, Number(s.purchasePrice)]));

    let totalRevenue = 0;
    let totalCost = 0;
    let totalCommission = 0;
    let totalShipping = 0;
    let totalVat = 0;

    const rows = orders.map((order) => {
      const revenue = Number(order.totalAmount || 0);
      const currencyCode = String(order.currency || 'RUB').trim().toUpperCase();
      const fx = currencyCode === 'CNY' || currencyCode === 'RMB'
        ? 1
        : currencyCode === 'USD'
          ? 7.25
          : currencyCode === 'KZT'
            ? 0.015
            : exchangeRate;
      const revenueCny = revenue * fx;
      const commission = revenueCny * commissionRate;
      const vat = computeInclusiveVat(revenueCny, vatRate);

      let purchaseCost = Number(order.purchaseAmount || 0);
      if (!(purchaseCost > 0) && Array.isArray(order.items)) {
        purchaseCost = 0;
        for (const item of order.items as any[]) {
          const sku = item.offer_id || item.sku || '';
          const unitCost = costMap.get(sku) || 0;
          purchaseCost += unitCost * (item.quantity || 1);
        }
      }

      const shipping = defaultShipping;
      const totalCostItem = purchaseCost + commission + shipping + vat;
      const profit = revenueCny - totalCostItem;
      const margin = revenueCny > 0 ? profit / revenueCny : 0;

      totalRevenue += revenueCny;
      totalCost += totalCostItem;
      totalCommission += commission;
      totalShipping += shipping;
      totalVat += vat;

      return {
        id: order.id,
        postingNumber: order.postingNumber,
        shopName: order.shop.name,
        platform: order.shop.platform,
        revenue: revenueCny.toFixed(2),
        purchaseCost: purchaseCost.toFixed(2),
        commission: commission.toFixed(2),
        shipping: shipping.toFixed(2),
        vat: vat.toFixed(2),
        profit: profit.toFixed(2),
        margin: (margin * 100).toFixed(1),
        createdAt: order.createdAt,
      };
    });

    const selectedShopSet = new Set(shopIds);
    let totalAdSpend = 0;
    for (const shop of userShops) {
      if (!selectedShopSet.has(shop.id)) continue;
      const snap = (shop.config as any)?.performanceSnapshot;
      if (!snap) continue;
      if (typeof snap.totalSpendCny === 'number' && Number.isFinite(snap.totalSpendCny)) {
        totalAdSpend += Math.max(0, snap.totalSpendCny);
      } else if (Array.isArray(snap.campaigns)) {
        const spendRub = snap.campaigns.reduce((s: number, c: any) => s + Math.max(0, Number(c?.spend || 0)), 0);
        totalAdSpend += spendRub * exchangeRate;
      }
    }

    const totalProfit = totalRevenue - totalCost;
    const netProfit = totalProfit - totalAdSpend;
    const avgMargin = totalRevenue > 0 ? (netProfit / totalRevenue) * 100 : 0;

    return {
      code: 1,
      msg: 'ok',
      data: {
        summary: {
          totalRevenue: totalRevenue.toFixed(2),
          totalCost: totalCost.toFixed(2),
          totalCommission: totalCommission.toFixed(2),
          totalShipping: totalShipping.toFixed(2),
          totalVat: totalVat.toFixed(2),
          vatRate: (vatRate * 100).toFixed(1),
          totalAdSpend: totalAdSpend.toFixed(2),
          totalProfit: totalProfit.toFixed(2),
          netProfit: netProfit.toFixed(2),
          avgMargin: avgMargin.toFixed(1),
          orderCount: rows.length,
        },
        rows,
      },
    };
  });

  app.post('/purchase-costs/import', async (request, reply) => {
    const { userId } = (request as any).user;
    const body = request.body as { csv?: string };
    const parsedRows = parsePurchaseCostCsvRows(String(body?.csv || ''));
    if (!parsedRows.length) {
      return reply.status(400).send({ code: 0, msg: '未解析到有效采购成本行（请确保包含 sku/postingNumber 与正数采购价）' });
    }

    const ownedShops = await prisma.shop.findMany({ where: { userId }, select: { id: true } });
    const ownedShopIds = ownedShops.map((s) => s.id);
    let updatedSupplyCount = 0;
    let updatedOrderCount = 0;

    for (const row of parsedRows) {
      if (row.sku) {
        const res = await prisma.supplyGoods.updateMany({
          where: { userId, sku: row.sku },
          data: { purchasePrice: row.purchaseCostCny },
        });
        if (res.count > 0) {
          updatedSupplyCount += res.count;
        } else {
          await prisma.supplyGoods.create({
            data: {
              userId,
              sourcePlatform: 'csv_import',
              sku: row.sku,
              title: `SKU ${row.sku}`,
              purchasePrice: row.purchaseCostCny,
              currency: 'CNY',
              status: 'collected',
            },
          });
          updatedSupplyCount += 1;
        }
      }
      if (row.postingNumber && ownedShopIds.length > 0) {
        const res = await prisma.order.updateMany({
          where: { shopId: { in: ownedShopIds }, postingNumber: row.postingNumber },
          data: { purchaseAmount: row.purchaseCostCny },
        });
        updatedOrderCount += res.count;
      }
    }

    return reply.send({
      code: 1,
      msg: `批量导入完成：更新 ${updatedSupplyCount} 条 SKU 采购成本、${updatedOrderCount} 笔订单采购金额`,
      data: { parsedCount: parsedRows.length, updatedSupplyCount, updatedOrderCount },
    });
  });
}
