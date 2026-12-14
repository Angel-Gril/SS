import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { authenticate } from '../lib/auth.js';
import { prisma } from '../lib/prisma.js';
import { decrypt } from '../lib/crypto.js';
import { OzonClient } from '../services/ozon-client.js';
import { normalizePromotionProducts } from '../services/product-promotions.js';

export type DiagnosisAnomalyType =
  | 'NEGATIVE_MARGIN'
  | 'LOW_MARGIN'
  | 'HIGH_RETURN_RATE'
  | 'ZERO_SALES_30D'
  | 'HIGH_IMPRESSION_LOW_CTR'
  | 'HIGH_VIEW_LOW_CART';

export interface DiagnosisItem {
  id: string;
  shopId: string;
  shopName: string;
  productId: string;
  platformProductId: string;
  sku: string;
  title: string;
  anomalyType: DiagnosisAnomalyType;
  anomalyLabel: string;
  severity: 'critical' | 'high' | 'medium';
  priority: 'P0' | 'P1' | 'P2';
  confidence: 'high' | 'medium';
  factors: string[];
  suggestion: string;
  metrics: {
    units30d: number;
    returns30d: number;
    returnRatePct: number;
    revenueCny: number;
    costCny: number;
    profitCny: number;
    marginPct: number;
    stock: number;
  };
}

export interface DiagnosisProductInput {
  id: string;
  shopId: string;
  shopName: string;
  platformProductId: string;
  sku: string;
  title: string;
  stock: number;
  units30d: number;
  returns30d: number;
  revenueCny: number;
  costCny: number;
  ageDays: number;
  impressions30d?: number;
  views30d?: number;
  addToCart30d?: number;
}

export interface PromotionGuardEvalRow {
  productId: number;
  sku: string;
  offerId: string | null;
  title: string;
  image: string | null;
  originalPrice: number;
  actionPrice: number;
  maxActionPrice: number | null;
  currency: string;
  actionPriceCny: number;
  stock: number | null;
  costCny: number;
  estimatedProfitCny: number;
  estimatedMarginPct: number;
  unprofitable: boolean;
  verdict: 'UNPROFITABLE' | 'MISSING_COST' | 'SAFE';
}

export function evaluatePromotionGuardRow(input: {
  item: {
    productId?: number;
    id?: number;
    product_id?: number;
    title?: string | null;
    offerId?: string | null;
    image?: string | null;
    price?: string | number | null;
    actionPrice?: string | number | null;
    action_price?: string | number | null;
    maxActionPrice?: string | number | null;
    stock?: number | null;
    currency?: string | null;
  };
  local?: { title?: string | null; sku?: string | null; currency?: string | null; images?: unknown } | null;
  costCny: number;
  rubToCnyRate: number;
  commissionPct: number;
  shippingCny: number;
  minMarginPct: number;
  minProfitCny: number;
}): PromotionGuardEvalRow {
  const r2 = (v: number) => Math.round(v * 100) / 100;
  const item = input.item;
  const pid = Number(item.productId ?? item.id ?? item.product_id ?? 0);
  const sku = String(item.offerId || input.local?.sku || (pid > 0 ? pid : '')).trim() || String(pid);
  const rawOriginal = Number(item.price ?? 0) || 0;
  const rawAction = Number(item.actionPrice ?? item.action_price ?? item.price ?? 0) || 0;
  const rawMaxAction = item.maxActionPrice != null && item.maxActionPrice !== '' ? Number(item.maxActionPrice) : null;
  const currency = String(item.currency || input.local?.currency || 'CNY').trim().toUpperCase();
  const fx = currency === 'RUB' ? (input.rubToCnyRate > 0 ? input.rubToCnyRate : 0.078)
    : currency === 'USD' ? 7.25
    : currency === 'KZT' ? 0.015
    : 1;
  const actionPriceCny = r2(rawAction * fx);
  const costCny = Math.max(0, Number(input.costCny) || 0);
  const estimatedProfitCny = r2(actionPriceCny * (1 - input.commissionPct / 100) - costCny - input.shippingCny);
  const estimatedMarginPct = actionPriceCny > 0 ? r2((estimatedProfitCny / actionPriceCny) * 100) : 0;
  // 即使尚未录采购价，只要扣除佣金与运费后已实际跌破红线（如毛利为负），也必须判定为亏本必踢！
  const unprofitable = estimatedProfitCny < input.minProfitCny || estimatedMarginPct < input.minMarginPct;
  const verdict: PromotionGuardEvalRow['verdict'] = unprofitable
    ? 'UNPROFITABLE'
    : costCny <= 0
      ? 'MISSING_COST'
      : 'SAFE';
  const localFirstImg = Array.isArray(input.local?.images) ? String((input.local?.images as any[])[0] || '') || null : null;
  return {
    productId: pid,
    sku,
    offerId: item.offerId || input.local?.sku || null,
    title: String(item.title || input.local?.title || `商品 ${pid}`),
    image: item.image || localFirstImg || null,
    originalPrice: r2(rawOriginal),
    actionPrice: r2(rawAction),
    maxActionPrice: rawMaxAction != null && Number.isFinite(rawMaxAction) ? r2(rawMaxAction) : null,
    currency,
    actionPriceCny,
    stock: item.stock == null ? null : Number(item.stock),
    costCny: r2(costCny),
    estimatedProfitCny,
    estimatedMarginPct,
    unprofitable,
    verdict,
  };
}

export function evaluateBusinessDiagnoses(inputs: DiagnosisProductInput[]): DiagnosisItem[] {
  const results: DiagnosisItem[] = [];
  const r2 = (v: number) => Math.round(v * 100) / 100;

  for (const p of inputs) {
    const profitCny = r2(p.revenueCny - p.costCny);
    const marginPct = p.revenueCny > 0 ? r2((profitCny / p.revenueCny) * 100) : 0;
    const returnRatePct = p.units30d > 0 ? r2((p.returns30d / p.units30d) * 100) : 0;
    const metrics = {
      units30d: p.units30d,
      returns30d: p.returns30d,
      returnRatePct,
      revenueCny: r2(p.revenueCny),
      costCny: r2(p.costCny),
      profitCny,
      marginPct,
      stock: p.stock,
    };

    if (p.units30d > 0 && p.costCny > 0 && profitCny < 0) {
      results.push({
        id: `${p.id}:NEGATIVE_MARGIN`,
        shopId: p.shopId,
        shopName: p.shopName,
        productId: p.id,
        platformProductId: p.platformProductId,
        sku: p.sku,
        title: p.title,
        anomalyType: 'NEGATIVE_MARGIN',
        anomalyLabel: '负毛利亏损',
        severity: 'critical',
        priority: 'P0',
        confidence: 'high',
        factors: [
          `30 天净亏 ¥${Math.abs(profitCny).toFixed(2)}（毛利率 ${marginPct.toFixed(1)}%）`,
          '可能被平台拉入低价促销或售价未覆盖采购与跨境成本',
        ],
        suggestion: '立即检查是否参与亏本促销，并上调售价或暂时归档止损',
        metrics,
      });
    } else if (p.units30d >= 2 && p.costCny > 0 && marginPct < 10) {
      results.push({
        id: `${p.id}:LOW_MARGIN`,
        shopId: p.shopId,
        shopName: p.shopName,
        productId: p.id,
        platformProductId: p.platformProductId,
        sku: p.sku,
        title: p.title,
        anomalyType: 'LOW_MARGIN',
        anomalyLabel: '低毛利预警',
        severity: 'high',
        priority: 'P1',
        confidence: 'high',
        factors: [`近 30 天毛利率仅 ${marginPct.toFixed(1)}%（低于 10% 安全红线）`],
        suggestion: '建议适当提价 8%~15% 或优化采购货源成本',
        metrics,
      });
    }

    if (p.units30d >= 3 && returnRatePct >= 15) {
      results.push({
        id: `${p.id}:HIGH_RETURN_RATE`,
        shopId: p.shopId,
        shopName: p.shopName,
        productId: p.id,
        platformProductId: p.platformProductId,
        sku: p.sku,
        title: p.title,
        anomalyType: 'HIGH_RETURN_RATE',
        anomalyLabel: '高退货率异常',
        severity: returnRatePct >= 25 ? 'critical' : 'high',
        priority: returnRatePct >= 25 ? 'P0' : 'P1',
        confidence: p.units30d >= 5 ? 'high' : 'medium',
        factors: [
          `30 天售 ${p.units30d} 件、退货 ${p.returns30d} 件（退货率 ${returnRatePct.toFixed(1)}%）`,
          '常见原因：尺码表不准、主图与实物差异或包装破损',
        ],
        suggestion: '核查买家退货原因，补充俄文尺码对照图与防破损包装',
        metrics,
      });
    }

    if (p.units30d === 0 && p.stock > 0 && p.ageDays >= 30) {
      results.push({
        id: `${p.id}:ZERO_SALES_30D`,
        shopId: p.shopId,
        shopName: p.shopName,
        productId: p.id,
        platformProductId: p.platformProductId,
        sku: p.sku,
        title: p.title,
        anomalyType: 'ZERO_SALES_30D',
        anomalyLabel: '30天 0 出单滞销',
        severity: 'medium',
        priority: 'P2',
        confidence: 'medium',
        factors: [
          `在售已满 ${p.ageDays} 天且有库存（${p.stock} 件），但近 30 天零成交`,
          '可能存在权重衰减、主图雷同或定价高于同款竞争带',
        ],
        suggestion: '建议一键「下架重上」（归档老链接、换新货号与首图重新上架）',
        metrics,
      });
    }

    const impressions = Math.max(0, Number(p.impressions30d) || 0);
    const views = Math.max(0, Number(p.views30d) || 0);
    const addToCart = Math.max(0, Number(p.addToCart30d) || 0);
    const ctrPct = impressions > 0 ? r2((views / impressions) * 100) : 0;
    const cartPct = views > 0 ? r2((addToCart / views) * 100) : 0;

    if (impressions >= 500 && ctrPct < 1.5) {
      results.push({
        id: `${p.id}:HIGH_IMPRESSION_LOW_CTR`,
        shopId: p.shopId,
        shopName: p.shopName,
        productId: p.id,
        platformProductId: p.platformProductId,
        sku: p.sku,
        title: p.title,
        anomalyType: 'HIGH_IMPRESSION_LOW_CTR',
        anomalyLabel: '高曝光低点击',
        severity: 'high',
        priority: 'P1',
        confidence: 'medium',
        factors: [
          `近 30 天曝光 ${impressions} 次，详情页点击仅 ${views} 次（CTR ${ctrPct.toFixed(2)}%）`,
          '主图吸引力不足或列表页展示价高于同款竞品带',
        ],
        suggestion: '优先更换差异化首图并核查 Ozon 价格指数，必要时下调售价或优化俄文标题前 35 字',
        metrics,
      });
    } else if (views >= 80 && cartPct < 3) {
      results.push({
        id: `${p.id}:HIGH_VIEW_LOW_CART`,
        shopId: p.shopId,
        shopName: p.shopName,
        productId: p.id,
        platformProductId: p.platformProductId,
        sku: p.sku,
        title: p.title,
        anomalyType: 'HIGH_VIEW_LOW_CART',
        anomalyLabel: '高浏览低加购',
        severity: 'medium',
        priority: 'P2',
        confidence: 'medium',
        factors: [
          `近 30 天详情页浏览 ${views} 次，加购仅 ${addToCart} 次（加购率 ${cartPct.toFixed(2)}%）`,
          '详情页卖点/尺码表/评论或交货时效转化偏弱',
        ],
        suggestion: '补充俄文尺码对照图与富文本详情卖点，核查物流时效与竞品促销差价',
        metrics,
      });
    }
  }

  const orderRank = { P0: 0, P1: 1, P2: 2 };
  return results.sort((a, b) => orderRank[a.priority] - orderRank[b.priority] || a.metrics.profitCny - b.metrics.profitCny);
}

const autoGuardSchema = z.object({
  shopId: z.string().min(1),
  actionId: z.coerce.number().int().positive(),
  minMarginPct: z.coerce.number().min(-50).max(90).default(10),
  minProfitCny: z.coerce.number().min(-500).max(10000).default(5),
  commissionPct: z.coerce.number().min(0).max(60).default(18),
  shippingCny: z.coerce.number().min(0).max(1000).default(18),
  dryRun: z.boolean().default(true),
});

const relistSchema = z.object({
  productIds: z.array(z.string().min(1)).min(1).max(50),
  archiveOldOnOzon: z.boolean().default(false),
});

const shopGroupsSchema = z.object({
  assignments: z.array(z.object({
    shopId: z.string().min(1),
    groupName: z.string().trim().max(40),
  })).min(1).max(100),
});

export async function businessInsightsRoutes(app: FastifyInstance) {
  app.addHook('preHandler', authenticate);

  app.get('/diagnoses', async (request) => {
    const { userId } = (request as any).user;
    const query = request.query as { shopId?: string };

    const shops = await prisma.shop.findMany({
      where: {
        userId,
        status: { not: 'DISABLED' },
        ...(query.shopId ? { id: query.shopId } : {}),
      },
      select: { id: true, name: true, config: true },
    });
    const shopIds = shops.map((s) => s.id);
    const shopNameMap = new Map(shops.map((s) => [s.id, s.name]));

    if (!shopIds.length) {
      return {
        code: 1,
        msg: 'ok',
        data: {
          summary: { totalDiagnoses: 0, criticalCount: 0, negativeMarginCount: 0, highReturnCount: 0, stagnantCount: 0 },
          diagnoses: [],
        },
      };
    }

    const since = new Date();
    since.setUTCDate(since.getUTCDate() - 30);

    const [products, orders, returns, supplyGoods, rateRow, analyticsSnapshots] = await Promise.all([
      prisma.product.findMany({
        where: { shopId: { in: shopIds }, visibility: { notIn: ['ARCHIVED', 'archived'] } },
        select: { id: true, shopId: true, platformProductId: true, sku: true, title: true, stock: true, createdAt: true },
        take: 800,
      }),
      prisma.order.findMany({
        where: { shopId: { in: shopIds }, createdAt: { gte: since }, status: { not: 'cancelled' } },
        select: { shopId: true, totalAmount: true, currency: true, purchaseAmount: true, items: true },
      }),
      prisma.return.findMany({
        where: { shopId: { in: shopIds }, createdAt: { gte: since } },
        select: { shopId: true, product: true },
      }).catch(() => []),
      prisma.supplyGoods.findMany({
        where: { userId, purchasePrice: { not: null } },
        select: { sku: true, purchasePrice: true },
      }),
      prisma.exchangeRate.findFirst({
        where: { fromCurrency: 'RUB', toCurrency: 'CNY' },
        orderBy: { date: 'desc' },
        select: { rate: true },
      }).catch(() => null),
      Promise.all(
        shopIds.slice(0, 12).map((sid) =>
          prisma.shopAnalyticsSnapshot.findFirst({
            where: { shopId: sid },
            orderBy: { syncedAt: 'desc' },
            select: { shopId: true, data: true },
          }).catch(() => null),
        ),
      ),
    ]);

    const trafficByKey = new Map<string, { impressions: number; views: number; addToCart: number }>();
    for (const snap of analyticsSnapshots) {
      if (!snap?.data) continue;
      const raw = snap.data as any;
      const list = Array.isArray(raw) ? raw : (Array.isArray(raw?.items) ? raw.items : []);
      for (const it of list) {
        const skuKey = String(it?.offerId || it?.offer_id || it?.sku || '').trim();
        if (!skuKey) continue;
        trafficByKey.set(`${snap.shopId}:${skuKey}`, {
          impressions: Number(it?.hitsViewSearch || it?.impressions || it?.hitsView || 0) || 0,
          views: Number(it?.hitsViewPdp || it?.sessionViewPdp || it?.views || 0) || 0,
          addToCart: Number(it?.hitsTocartPdp || it?.hitsTocart || it?.addToCart || 0) || 0,
        });
      }
    }

    const rubRate = Number(rateRow?.rate) > 0 ? Number(rateRow!.rate) : 0.078;
    const adSpendByKey = new Map<string, number>();
    for (const s of shops) {
      const skuMetrics = Array.isArray((s.config as any)?.performanceSnapshot?.skuMetrics)
        ? ((s.config as any).performanceSnapshot.skuMetrics as any[])
        : [];
      for (const sm of skuMetrics) {
        const sku = String(sm?.sku || '').trim();
        const spendCny = Math.max(0, Number(sm?.spend || 0)) * rubRate;
        if (sku && spendCny > 0) {
          adSpendByKey.set(`${s.id}:${sku}`, (adSpendByKey.get(`${s.id}:${sku}`) || 0) + spendCny);
        }
      }
    }
    const costMap = new Map<string, number>();
    for (const sg of supplyGoods) {
      if (sg.sku && sg.purchasePrice != null) costMap.set(sg.sku, Number(sg.purchasePrice));
    }

    const salesByKey = new Map<string, { units: number; revCny: number; costCny: number }>();
    for (const o of orders) {
      const code = String(o.currency || 'RUB').trim().toUpperCase();
      const fx = code === 'CNY' || code === 'RMB' ? 1 : code === 'USD' ? 7.2 : rubRate;
      const items = Array.isArray(o.items) ? (o.items as any[]) : [];
      const totalQty = items.reduce((a, it) => a + Math.max(1, Number(it?.quantity || 1)), 0) || 1;
      for (const it of items) {
        const sku = String(it?.offer_id || it?.sku || '').trim();
        if (!sku) continue;
        const qty = Math.max(1, Number(it?.quantity || 1));
        const key = `${o.shopId}:${sku}`;
        const prev = salesByKey.get(key) || { units: 0, revCny: 0, costCny: 0 };
        prev.units += qty;
        prev.revCny += (Number(it?.price || 0) > 0 ? Number(it.price) * qty * fx : Number(o.totalAmount || 0) * fx * (qty / totalQty));
        prev.costCny += Number(o.purchaseAmount || 0) > 0
          ? Number(o.purchaseAmount) * (qty / totalQty)
          : (costMap.get(sku) || 0) * qty;
        salesByKey.set(key, prev);
      }
    }

    const returnsByKey = new Map<string, number>();
    for (const r of returns as any[]) {
      const sid = r?.shopId;
      const prod = (r?.product && typeof r.product === 'object') ? r.product : {};
      const sku = String(prod.offer_id || prod.sku || '').trim();
      if (sid && sku) returnsByKey.set(`${sid}:${sku}`, (returnsByKey.get(`${sid}:${sku}`) || 0) + 1);
    }

    const nowMs = Date.now();
    const inputs: DiagnosisProductInput[] = products.map((p) => {
      const sku = String(p.sku || p.platformProductId || '').trim();
      const key = `${p.shopId}:${sku}`;
      const stat = salesByKey.get(key) || { units: 0, revCny: 0, costCny: 0 };
      const ageDays = Math.max(0, Math.floor((nowMs - p.createdAt.getTime()) / (24 * 3600 * 1000)));
      const traffic = trafficByKey.get(key);
      return {
        id: p.id,
        shopId: p.shopId,
        shopName: shopNameMap.get(p.shopId) || p.shopId,
        platformProductId: String(p.platformProductId || ''),
        sku,
        title: String(p.title || sku),
        stock: Number(p.stock || 0),
        units30d: stat.units,
        returns30d: returnsByKey.get(key) || 0,
        revenueCny: stat.revCny,
        costCny: stat.costCny + (adSpendByKey.get(key) || 0),
        ageDays,
        ...(traffic ? { impressions30d: traffic.impressions, views30d: traffic.views, addToCart30d: traffic.addToCart } : {}),
      };
    });

    const diagnoses = evaluateBusinessDiagnoses(inputs);
    return {
      code: 1,
      msg: 'ok',
      data: {
        summary: {
          totalDiagnoses: diagnoses.length,
          criticalCount: diagnoses.filter((d) => d.severity === 'critical').length,
          negativeMarginCount: diagnoses.filter((d) => d.anomalyType === 'NEGATIVE_MARGIN').length,
          highReturnCount: diagnoses.filter((d) => d.anomalyType === 'HIGH_RETURN_RATE').length,
          stagnantCount: diagnoses.filter((d) => d.anomalyType === 'ZERO_SALES_30D').length,
        },
        diagnoses: diagnoses.slice(0, 150),
      },
    };
  });

  app.post('/promotions/auto-guard', async (request, reply) => {
    const { userId } = (request as any).user;
    const parsed = autoGuardSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ code: 0, msg: parsed.error.issues[0]?.message ?? '参数错误' });
    }
    const { shopId, actionId, minMarginPct, minProfitCny, commissionPct, shippingCny, dryRun } = parsed.data;
    const shop = await prisma.shop.findFirst({ where: { id: shopId, userId, status: { not: 'DISABLED' } } });
    if (!shop || !shop.clientId || !shop.apiKeyEncrypted) {
      return reply.status(404).send({ code: 0, msg: '店铺不存在或凭证不完整' });
    }

    const client = new OzonClient({ clientId: shop.clientId, apiKey: decrypt(shop.apiKeyEncrypted) });
    const [rawPromoProducts, localProducts, supplyGoods, rateRow] = await Promise.all([
      client.getPromotionProducts(actionId, { limit: 100 }),
      prisma.product.findMany({
        where: { shopId },
        select: { platformProductId: true, sku: true, title: true, currency: true, images: true },
      }),
      prisma.supplyGoods.findMany({ where: { userId, purchasePrice: { not: null } }, select: { sku: true, purchasePrice: true } }),
      prisma.exchangeRate.findFirst({ where: { fromCurrency: 'RUB', toCurrency: 'CNY' }, orderBy: { date: 'desc' }, select: { rate: true } }).catch(() => null),
    ]);

    const rubToCnyRate = Number(rateRow?.rate) > 0 ? Number(rateRow!.rate) : 0.078;
    const localByPid = new Map(localProducts.map((p) => [String(p.platformProductId), { title: p.title, offerId: p.sku, images: p.images }]));
    const localMap = new Map(localProducts.map((p) => [String(p.platformProductId), p]));
    const normalized = normalizePromotionProducts(rawPromoProducts, localByPid);
    const costMap = new Map(supplyGoods.filter((s) => s.sku).map((s) => [s.sku!, Number(s.purchasePrice)]));

    const evaluated = normalized.products.map((item) => {
      const local = localMap.get(String(item.productId)) || null;
      const sku = item.offerId || local?.sku || String(item.productId);
      return evaluatePromotionGuardRow({
        item,
        local,
        costCny: costMap.get(sku) || 0,
        rubToCnyRate,
        commissionPct,
        shippingCny,
        minMarginPct,
        minProfitCny,
      });
    });

    const losingIds = evaluated.filter((e) => e.unprofitable && e.productId > 0).map((e) => e.productId);
    let deactivatedCount = 0;
    if (!dryRun && losingIds.length > 0) {
      await client.deactivatePromotionProducts(actionId, losingIds);
      deactivatedCount = losingIds.length;
    }

    return reply.send({
      code: 1,
      msg: dryRun
        ? `扫描完成：共 ${evaluated.length} 件促销品，发现 ${losingIds.length} 件低于毛利红线`
        : `已自动将 ${deactivatedCount} 件亏本商品移出促销活动`,
      data: {
        dryRun,
        rubToCnyRate,
        totalScanned: evaluated.length,
        losingCount: losingIds.length,
        missingCostCount: evaluated.filter((e) => e.verdict === 'MISSING_COST').length,
        deactivatedCount,
        items: evaluated,
      },
    });
  });

  app.get('/promotions/auto-guard/settings', async (request, reply) => {
    const { userId } = (request as any).user;
    const { shopId } = request.query as { shopId?: string };
    if (!shopId) return reply.status(400).send({ code: 0, msg: '缺少 shopId' });
    const shop = await prisma.shop.findFirst({ where: { id: shopId, userId, status: { not: 'DISABLED' } }, select: { id: true, config: true } });
    if (!shop) return reply.status(404).send({ code: 0, msg: '店铺不存在' });
    const guard = ((shop.config as any)?.promotionAutoGuard) || {};
    return reply.send({
      code: 1,
      msg: 'ok',
      data: {
        enabled: Boolean(guard.enabled),
        minMarginPct: Number.isFinite(Number(guard.minMarginPct)) ? Number(guard.minMarginPct) : 10,
        minProfitCny: Number.isFinite(Number(guard.minProfitCny)) ? Number(guard.minProfitCny) : 5,
        commissionPct: Number.isFinite(Number(guard.commissionPct)) ? Number(guard.commissionPct) : 18,
        shippingCny: Number.isFinite(Number(guard.shippingCny)) ? Number(guard.shippingCny) : 18,
        lastRunAt: guard.lastRunAt || null,
        lastDeactivatedCount: Number(guard.lastDeactivatedCount || 0),
        lastError: guard.lastError || null,
      },
    });
  });

  app.put('/promotions/auto-guard/settings', async (request, reply) => {
    const { userId } = (request as any).user;
    const schema = z.object({
      shopId: z.string().min(1),
      enabled: z.boolean(),
      minMarginPct: z.coerce.number().min(-50).max(90).default(10),
      minProfitCny: z.coerce.number().min(-500).max(10000).default(5),
      commissionPct: z.coerce.number().min(0).max(60).default(18),
      shippingCny: z.coerce.number().min(0).max(1000).default(18),
    });
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ code: 0, msg: parsed.error.issues[0]?.message ?? '参数错误' });
    }
    const { shopId, ...settings } = parsed.data;
    const shop = await prisma.shop.findFirst({ where: { id: shopId, userId, status: { not: 'DISABLED' } }, select: { id: true, config: true } });
    if (!shop) return reply.status(404).send({ code: 0, msg: '店铺不存在' });
    const prev = (shop.config && typeof shop.config === 'object') ? (shop.config as Record<string, any>) : {};
    await prisma.shop.update({
      where: { id: shop.id },
      data: {
        config: {
          ...prev,
          promotionAutoGuard: {
            ...(prev.promotionAutoGuard || {}),
            ...settings,
            updatedAt: new Date().toISOString(),
          },
        } as any,
      },
    });
    return reply.send({ code: 1, msg: settings.enabled ? '已开启每小时定时促销自动防守' : '已关闭定时促销自动防守' });
  });

  app.post('/relist', async (request, reply) => {
    const { userId } = (request as any).user;
    const parsed = relistSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ code: 0, msg: parsed.error.issues[0]?.message ?? '参数错误' });
    }
    const { productIds, archiveOldOnOzon } = parsed.data;
    const products = await prisma.product.findMany({
      where: { id: { in: productIds }, shop: { userId, status: { not: 'DISABLED' } } },
      include: { shop: true },
    });
    if (!products.length) return reply.status(404).send({ code: 0, msg: '未找到可重上的商品' });

    const createdIds: string[] = [];
    let archivedCount = 0;

    for (const p of products) {
      const imgs = Array.isArray(p.images) ? (p.images as string[]).filter(Boolean) : [];
      // Rotate cover image so the relisted card avoids visual duplicate detection
      const rotatedImages = imgs.length > 1 ? [...imgs.slice(1), imgs[0]!] : imgs;
      const newOfferSuffix = `RL${String(Date.now()).slice(-4)}`;
      const sg = await prisma.supplyGoods.create({
        data: {
          userId,
          sourcePlatform: 'ozon',
          sku: String(p.sku || p.platformProductId || ''),
          title: String(p.title || '待重上商品'),
          purchasePrice: p.price ?? undefined,
          currency: 'CNY',
          images: rotatedImages as any,
          status: 'collected',
          metadata: {
            sourcePlatform: 'ozon',
            relistedFromProductId: p.id,
            suggestedOfferId: `${String(p.sku || p.platformProductId)}-${newOfferSuffix}`,
          } as any,
        },
      });
      createdIds.push(sg.id);

      if (archiveOldOnOzon && p.platformProductId && p.shop.clientId && p.shop.apiKeyEncrypted) {
        try {
          const client = new OzonClient({ clientId: p.shop.clientId, apiKey: decrypt(p.shop.apiKeyEncrypted) });
          await client.archiveProducts([Number(p.platformProductId)]);
          archivedCount++;
        } catch {
          /* continue best-effort */
        }
      }
    }

    return reply.send({
      code: 1,
      msg: `已将 ${createdIds.length} 件滞销品轮换首图并送入待上架库${archivedCount ? `，已归档 ${archivedCount} 条老链接` : ''}`,
      data: { createdIds, archivedCount },
    });
  });

  app.get('/shop-groups', async (request) => {
    const { userId } = (request as any).user;
    const shops = await prisma.shop.findMany({
      where: { userId, status: { not: 'DISABLED' } },
      select: { id: true, name: true, platform: true, config: true },
      orderBy: { createdAt: 'asc' },
    });
    const rows = shops.map((s) => ({
      shopId: s.id,
      shopName: s.name,
      platform: s.platform,
      groupName: String((s.config as any)?.groupName || '默认分组'),
    }));
    const groups = Array.from(new Set(rows.map((r) => r.groupName)));
    return { code: 1, msg: 'ok', data: { groups, rows } };
  });

  app.put('/shop-groups', async (request, reply) => {
    const { userId } = (request as any).user;
    const parsed = shopGroupsSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ code: 0, msg: parsed.error.issues[0]?.message ?? '参数错误' });
    }
    let updated = 0;
    for (const item of parsed.data.assignments) {
      const shop = await prisma.shop.findFirst({ where: { id: item.shopId, userId, status: { not: 'DISABLED' } } });
      if (!shop) continue;
      const prevConfig = (shop.config && typeof shop.config === 'object') ? (shop.config as Record<string, unknown>) : {};
      await prisma.shop.update({
        where: { id: shop.id },
        data: { config: { ...prevConfig, groupName: item.groupName || '默认分组' } as any },
      });
      updated++;
    }
    return reply.send({ code: 1, msg: `已更新 ${updated} 个店铺分组`, data: { updated } });
  });
}
