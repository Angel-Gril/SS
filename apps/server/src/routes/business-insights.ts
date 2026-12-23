import type { FastifyInstance } from 'fastify';
import type { Prisma } from '@prisma/client';
import { OZON_LISTING_SUPPORTED_VAT_RATES } from 'shared';
import { z } from 'zod';
import { authenticate } from '../lib/auth.js';
import { requireFeatureEntitlement } from '../lib/entitlement.js';
import { prisma } from '../lib/prisma.js';
import { decrypt } from '../lib/crypto.js';
import { OzonClient } from '../services/ozon-client.js';
import { buildPromotionCostLookup, normalizePromotionProducts } from '../services/product-promotions.js';
import {
  cleanRussianKeyword,
  evaluateProductSeoCoverage,
  extractKeywordsFromTitlesRu,
  readCachedCategoryKeywords,
  upsertCachedCategoryKeywords,
} from '../services/ozon-category-keywords.js';
import {
  buildOzonSearchTagsAttribute,
  OZON_SEARCH_TAGS_ATTR_ID,
} from '../services/ozon-rich-content.js';

const KZT_TO_CNY = 0.015;

function decimalText(value: unknown) {
  if (typeof value !== 'number' && typeof value !== 'string') return undefined;
  const text = String(value).trim();
  return /^\d+(?:\.\d+)?$/.test(text) && Number.isFinite(Number(text)) ? text : undefined;
}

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
    : currency === 'KZT' ? KZT_TO_CNY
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

async function updateShopConfig(userId: string, shopId: string, patch: (config: Prisma.JsonObject) => Prisma.InputJsonObject) {
  return prisma.$transaction(async (tx) => {
    if (typeof (tx as any).$queryRaw === 'function') {
      await tx.$queryRaw`SELECT id FROM "shops" WHERE id = ${shopId} FOR UPDATE`;
    }
    const shop = await tx.shop.findFirst({
      where: { id: shopId, userId, status: { not: 'DISABLED' } },
      select: { config: true },
    });
    if (!shop) return false;
    const config = shop.config && typeof shop.config === 'object' && !Array.isArray(shop.config) ? shop.config : {};
    await tx.shop.update({ where: { id: shopId }, data: { config: { ...config, ...patch(config) } } });
    return true;
  });
}

export async function businessInsightsRoutes(app: FastifyInstance) {
  app.addHook('preHandler', authenticate);
  const guardPromotion = requireFeatureEntitlement('promotion_guard');
  const guardFollow = requireFeatureEntitlement('follow_patrol');
  const guardCompetitor = requireFeatureEntitlement('competitor_monitor');
  const guardInsights = requireFeatureEntitlement('business_insights');
  app.addHook('preHandler', async (request, reply) => {
    const url = request.url || '';
    if (url.includes('/promotions/')) return guardPromotion(request, reply);
    if (url.includes('/follow-patrol')) return guardFollow(request, reply);
    if (url.includes('/competitor-shops')) return guardCompetitor(request, reply);
    if (url.includes('/diagnoses') || url.includes('/seo-audit') || url.includes('/seo-optimize')) {
      return guardInsights(request, reply);
    }
  });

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
        select: { id: true, shopId: true, platformProductId: true, offerId: true, sku: true, title: true, stock: true, createdAt: true },
        take: 800,
      }),
      prisma.order.findMany({
        where: { shopId: { in: shopIds }, createdAt: { gte: since }, status: { not: 'cancelled' } },
        select: { shopId: true, totalAmount: true, currency: true, purchaseAmount: true, items: true },
      }),
      prisma.return.findMany({
        where: { shopId: { in: shopIds }, createdAt: { gte: since } },
        select: { shopId: true, product: true, quantity: true },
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

    // 先匹配同名字段，再兼容把其他标识写进 sku 的历史快照。所有统计按本地商品 ID 汇总。
    const identifiers = ['offerId', 'sku', 'platformProductId'] as const;
    const productByKey = new Map<string, typeof products[number]>();
    for (const p of products) {
      for (const field of identifiers) {
        const value = p[field]?.trim();
        if (value) productByKey.set(`${p.shopId}:${field}:${value}`, p);
      }
    }
    function lookupProduct(shopId: string, item: any) {
      const offerId = String(item?.offer_id || item?.offerId || '').trim();
      const sku = String(item?.sku || '').trim();
      const pid = String(item?.product_id || item?.productId || item?.platformProductId || '').trim();
      const refs = { offerId, sku, platformProductId: pid };
      for (const field of identifiers) {
        const match = refs[field] && productByKey.get(`${shopId}:${field}:${refs[field]}`);
        if (match) return match;
      }
      for (const value of [offerId, sku, pid]) {
        if (!value) continue;
        for (const field of identifiers) {
          const match = productByKey.get(`${shopId}:${field}:${value}`);
          if (match) return match;
        }
      }
    }

    const trafficByKey = new Map<string, { impressions: number; views: number; addToCart: number }>();
    for (const snap of analyticsSnapshots) {
      if (!snap?.data) continue;
      const raw = snap.data as any;
      const list = Array.isArray(raw) ? raw : (Array.isArray(raw?.items) ? raw.items : []);
      for (const it of list) {
        const product = lookupProduct(snap.shopId, it);
        if (!product) continue;
        trafficByKey.set(product.id, {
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
        const product = lookupProduct(s.id, sm);
        const spendCny = Math.max(0, Number(sm?.spend || 0)) * rubRate;
        if (product && spendCny > 0) {
          adSpendByKey.set(product.id, (adSpendByKey.get(product.id) || 0) + spendCny);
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
      const fx = code === 'CNY' || code === 'RMB' ? 1 : code === 'USD' ? 7.2 : code === 'KZT' ? KZT_TO_CNY : rubRate;
      const items = Array.isArray(o.items) ? (o.items as any[]) : [];
      let totalQty = 0;
      let unpricedQty = 0;
      let knownAmount = 0;
      const lines = items.map(it => {
        const qty = Math.max(1, Number(it?.quantity) || 1);
        const price = Number(it?.price);
        const amount = Number.isFinite(price) && price > 0 ? price * qty : null;
        totalQty += qty;
        if (amount == null) unpricedQty += qty;
        else knownAmount += amount;
        return { it, qty, amount };
      });
      const remaining = Math.max(0, Number(o.totalAmount || 0) - knownAmount);
      const unpricedUnitPrice = unpricedQty > 0 ? remaining / unpricedQty : 0;
      for (const { it, qty, amount } of lines) {
        const product = lookupProduct(o.shopId, it);
        if (!product) continue;
        const key = product.id;
        const prev = salesByKey.get(key) || { units: 0, revCny: 0, costCny: 0 };
        prev.units += qty;
        prev.revCny += (amount ?? unpricedUnitPrice * qty) * fx;
        prev.costCny += Number(o.purchaseAmount || 0) > 0
          ? Number(o.purchaseAmount) * (qty / totalQty)
          : (costMap.get(product.sku || '') ?? costMap.get(product.offerId || '') ?? costMap.get(product.platformProductId || '') ?? 0) * qty;
        salesByKey.set(key, prev);
      }
    }

    const returnsByKey = new Map<string, number>();
    for (const r of returns) {
      const product = lookupProduct(r.shopId, r.product);
      if (!product) continue;
      const qty = Math.max(1, Number(r.quantity || 1));
      returnsByKey.set(product.id, (returnsByKey.get(product.id) || 0) + qty);
    }

    const nowMs = Date.now();
    const inputs: DiagnosisProductInput[] = products.map((p) => {
      const sku = String(p.sku || p.offerId || p.platformProductId || '').trim();
      const key = p.id;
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
      prisma.supplyGoods.findMany({ where: { userId, purchasePrice: { not: null } }, select: { sku: true, purchasePrice: true, metadata: true } }),
      prisma.exchangeRate.findFirst({ where: { fromCurrency: 'RUB', toCurrency: 'CNY' }, orderBy: { date: 'desc' }, select: { rate: true } }).catch(() => null),
    ]);

    const rubToCnyRate = Number(rateRow?.rate) > 0 ? Number(rateRow!.rate) : 0.078;
    const localByPid = new Map(localProducts.map((p) => [String(p.platformProductId), { title: p.title, offerId: p.sku, images: p.images }]));
    const localMap = new Map(localProducts.map((p) => [String(p.platformProductId), p]));
    const normalized = normalizePromotionProducts(rawPromoProducts, localByPid);
    const costLookup = buildPromotionCostLookup(supplyGoods);

    const evaluated = normalized.products.map((item) => {
      const local = localMap.get(String(item.productId)) || null;
      return evaluatePromotionGuardRow({
        item,
        local,
        costCny: costLookup.resolve({ offerId: item.offerId, sku: local?.sku, productId: item.productId }),
        rubToCnyRate,
        commissionPct,
        shippingCny,
        minMarginPct,
        minProfitCny,
      });
    });

    const losingRows = evaluated.filter((e) => e.unprofitable && e.productId > 0);
    const losingIds = losingRows.map((e) => e.productId);
    let deactivatedCount = 0;
    let actionMode: 'deactivated' | 'unified_price_protection' = 'deactivated';
    if (!dryRun && losingRows.length > 0) {
      const resProtect = await client.deactivateOrProtectPromotionProducts(
        actionId,
        losingRows.map((row) => ({
          productId: row.productId,
          price: row.originalPrice > 0 ? row.originalPrice : row.actionPrice,
          minPrice: row.originalPrice > 0 ? Number((row.originalPrice * 0.95).toFixed(2)) : undefined,
          currencyCode: row.currency || 'CNY',
        })),
      );
      deactivatedCount = resProtect.protectedCount;
      actionMode = resProtect.mode;
    }

    return reply.send({
      code: 1,
      msg: dryRun
        ? `扫描完成：共 ${evaluated.length} 件促销品，发现 ${losingIds.length} 件低于毛利红线`
        : actionMode === 'unified_price_protection'
          ? `该店已启用 Ozon 统一价格逻辑：已为 ${deactivatedCount} 件亏本品关闭自动入促并上调最低保护价`
          : `已自动将 ${deactivatedCount} 件亏本商品移出促销活动`,
      data: {
        dryRun,
        actionMode,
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
    const saved = await updateShopConfig(userId, shopId, ({ promotionAutoGuard }) => {
      const guard = promotionAutoGuard && typeof promotionAutoGuard === 'object' && !Array.isArray(promotionAutoGuard)
        ? promotionAutoGuard : {};
      return { promotionAutoGuard: { ...guard, ...settings, updatedAt: new Date().toISOString() } };
    });
    if (!saved) return reply.status(404).send({ code: 0, msg: '店铺不存在' });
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

    const skus = [...new Set(products.map(p => p.sku).filter((sku): sku is string => !!sku?.trim()))];
    const costs = skus.length ? await prisma.supplyGoods.findMany({
      where: { userId, sku: { in: skus }, purchasePrice: { not: null } },
      select: { sku: true, purchasePrice: true },
      orderBy: { updatedAt: 'desc' },
      distinct: ['sku'],
    }) : [];
    const costBySku = new Map(costs.map(row => [row.sku, row.purchasePrice]));
    const createdIds: string[] = [];
    let archivedCount = 0;

    for (const p of products) {
      const imgs = Array.isArray(p.images) ? (p.images as string[]).filter(Boolean) : [];
      // Rotate cover image so the relisted card avoids visual duplicate detection
      const rotatedImages = imgs.length > 1 ? [...imgs.slice(1), imgs[0]!] : imgs;
      const newOfferSuffix = `RL${String(Date.now()).slice(-4)}`;
      const purchasePrice = costBySku.get(p.sku);
      const sg = await prisma.supplyGoods.create({
        data: {
          userId,
          sourcePlatform: 'ozon',
          sku: String(p.sku || p.platformProductId || ''),
          title: String(p.title || '待重上商品'),
          ...(purchasePrice != null ? { purchasePrice } : {}),
          currency: 'CNY',
          images: rotatedImages as any,
          status: 'collected',
          metadata: {
            sourcePlatform: 'ozon',
            relistedFromProductId: p.id,
            lastSellingPrice: p.price == null ? null : Number(p.price),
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
      const saved = await updateShopConfig(userId, item.shopId, () => ({ groupName: item.groupName || '默认分组' }));
      if (saved) updated++;
    }
    return reply.send({ code: 1, msg: `已更新 ${updated} 个店铺分组`, data: { updated } });
  });

  // ═══════════════════════════════════════════════════════
  // M13-3: SEO 词根覆盖体检 & 官方 OpenAPI 真实出词反哺 & 老品一键真词优化
  // ═══════════════════════════════════════════════════════
  app.get('/seo-audit', async (request) => {
    const { userId } = (request as any).user;
    const shops = await prisma.shop.findMany({
      where: { userId, platform: 'OZON', status: { not: 'DISABLED' } },
      select: { id: true, name: true },
    });
    const shopMap = new Map(shops.map((s) => [s.id, s.name]));
    const shopIds = shops.map((s) => s.id);
    if (!shopIds.length) {
      return {
        code: 1,
        data: { summary: { totalChecked: 0, lowCoverageCount: 0, lowExposure14dCount: 0, cachedCategoryCount: 0 }, items: [] },
      };
    }

    const products = await prisma.product.findMany({
      where: { shopId: { in: shopIds }, status: { in: ['ACTIVE', 'ON_SALE', 'active'] } },
      select: {
        id: true, shopId: true, sku: true, offerId: true, categoryId: true, platformProductId: true,
        title: true, stock: true, attributes: true, createdAt: true,
      },
      orderBy: { createdAt: 'asc' },
      take: 120,
    });

    const catCache = new Map<string, { keywords: string[]; source: string }>();
    const titlesByCat = new Map<string, string[]>();
    for (const p of products) {
      const meta = (p.attributes && typeof p.attributes === 'object' && !Array.isArray(p.attributes) ? p.attributes : {}) as Record<string, any>;
      const cid = Number(meta.descriptionCategoryId ?? meta.ozonSync?.descriptionCategoryId ?? p.categoryId ?? 0);
      const tid = Number(meta.typeId ?? meta.ozonSync?.typeId ?? 0);
      if (cid > 0 && tid > 0) {
        const key = `${cid}:${tid}`;
        if (!titlesByCat.has(key)) titlesByCat.set(key, []);
        titlesByCat.get(key)!.push(p.title);
      }
    }

    let cachedCategoryCount = 0;
    for (const key of titlesByCat.keys()) {
      const [cid = 0, tid = 0] = key.split(':').map(Number);
      if (cid <= 0 || tid <= 0) continue;
      const cached = await readCachedCategoryKeywords(cid, tid).catch(() => ({ hit: false, keywords: [], source: '' }));
      if (cached.hit && cached.keywords.length) {
        cachedCategoryCount += 1;
        catCache.set(key, { keywords: cached.keywords.map((k) => k.keyword), source: cached.source });
      } else {
        const fallback = extractKeywordsFromTitlesRu(titlesByCat.get(key) || [], 20);
        catCache.set(key, { keywords: fallback, source: 'catalog-titles' });
      }
    }

    const nowMs = Date.now();
    const items = products.map((p) => {
      const meta = (p.attributes && typeof p.attributes === 'object' && !Array.isArray(p.attributes) ? p.attributes : {}) as Record<string, any>;
      const cid = Number(meta.descriptionCategoryId ?? meta.ozonSync?.descriptionCategoryId ?? p.categoryId ?? 0);
      const tid = Number(meta.typeId ?? meta.ozonSync?.typeId ?? 0);
      const catKey = cid > 0 && tid > 0 ? `${cid}:${tid}` : '';
      const poolInfo = catKey ? catCache.get(catKey) : undefined;
      const topCategoryKeywords = poolInfo?.keywords || [];
      const existingTags = Array.isArray(meta.ozonHashtags)
        ? (meta.ozonHashtags as string[])
        : String(meta.ozonHashtags || '').split(/\s+/u).filter(Boolean);
      const audit = evaluateProductSeoCoverage(p.title, existingTags, topCategoryKeywords);
      const ageDays = Math.max(0, Math.floor((nowMs - p.createdAt.getTime()) / (24 * 3600 * 1000)));
      const views30d = Number(meta.views30d ?? meta.analytics?.views30d ?? 0) || 0;
      const lowExposure14d = ageDays >= 14 && views30d < 30;
      return {
        productId: p.id,
        shopId: p.shopId,
        shopName: shopMap.get(p.shopId) || '',
        sku: p.sku || p.offerId || '',
        offerId: p.offerId || p.sku || '',
        platformProductId: p.platformProductId,
        title: p.title,
        descriptionCategoryId: cid || null,
        typeId: tid || null,
        ageDays,
        views30d,
        lowExposure14d,
        keywordSource: poolInfo?.source || '',
        coveragePct: audit.coveragePct,
        lowCoverage: audit.lowCoverage,
        matchedKeywords: audit.matchedKeywords.slice(0, 10),
        missingKeywords: audit.missingKeywords.slice(0, 12),
        topCategoryKeywords: topCategoryKeywords.slice(0, 20),
      };
    });

    items.sort((a, b) => Number(b.lowExposure14d) - Number(a.lowExposure14d) || a.coveragePct - b.coveragePct);

    return {
      code: 1,
      data: {
        summary: {
          totalChecked: items.length,
          lowCoverageCount: items.filter((i) => i.lowCoverage).length,
          lowExposure14dCount: items.filter((i) => i.lowExposure14d).length,
          cachedCategoryCount,
        },
        items: items.slice(0, 80),
      },
    };
  });

  // 手动触发一次官方 OpenAPI /v1/analytics/product-queries 真实出词同步并写入 7 天类目词池
  app.post('/seo-audit/sync-queries', async (request, reply) => {
    const { userId } = (request as any).user;
    const shops = await prisma.shop.findMany({
      where: { userId, platform: 'OZON', status: 'ACTIVE', clientId: { not: null } },
      select: { id: true, name: true, clientId: true, apiKeyEncrypted: true },
    });
    const now = new Date();
    const dateTo = now.toISOString().slice(0, 10);
    const dateFrom = new Date(now.getTime() - 30 * 24 * 3600 * 1000).toISOString().slice(0, 10);

    let shopsSynced = 0;
    let queriesImported = 0;
    let categoriesUpdated = 0;

    for (const shop of shops) {
      if (!shop.clientId || !shop.apiKeyEncrypted) continue;
      try {
        const products = await prisma.product.findMany({
          where: { shopId: shop.id, status: { in: ['ACTIVE', 'ON_SALE', 'active'] } },
          select: { sku: true, offerId: true, categoryId: true, attributes: true },
          take: 100,
        });
        const skuToCat = new Map<string, { cid: number; tid: number }>();
        const skus: string[] = [];
        for (const p of products) {
          const meta = (p.attributes && typeof p.attributes === 'object' && !Array.isArray(p.attributes) ? p.attributes : {}) as Record<string, any>;
          const cid = Number(meta.descriptionCategoryId ?? meta.ozonSync?.descriptionCategoryId ?? p.categoryId ?? 0);
          const tid = Number(meta.typeId ?? meta.ozonSync?.typeId ?? 0);
          const ozonSku = String(meta.ozonSku ?? meta.ozonSync?.sku ?? p.sku ?? '').trim();
          if (cid > 0 && tid > 0 && /^\d+$/.test(ozonSku)) {
            skuToCat.set(ozonSku, { cid, tid });
            skus.push(ozonSku);
          }
        }
        if (!skus.length) continue;
        const client = new OzonClient({ clientId: shop.clientId, apiKey: decrypt(shop.apiKeyEncrypted) });
        const rows = await client.getAnalyticsProductQueries({ dateFrom, dateTo, skus: skus.slice(0, 80), pageSize: 200 });
        shopsSynced += 1;
        const byCat = new Map<string, { cid: number; tid: number; items: Array<{ keyword: string; frequency: number; source: 'openapi-product-queries' }> }>();
        for (const row of rows) {
          const cat = skuToCat.get(row.sku);
          const kw = cleanRussianKeyword(row.query);
          if (!cat || !kw) continue;
          const k = `${cat.cid}:${cat.tid}`;
          if (!byCat.has(k)) byCat.set(k, { cid: cat.cid, tid: cat.tid, items: [] });
          byCat.get(k)!.items.push({ keyword: kw, frequency: Math.max(1, row.impressions + row.orders * 50), source: 'openapi-product-queries' });
          queriesImported += 1;
        }
        for (const b of byCat.values()) {
          if (!b.items.length) continue;
          await upsertCachedCategoryKeywords({
            userId,
            descriptionCategoryId: b.cid,
            typeId: b.tid,
            keywords: b.items,
            source: 'openapi-product-queries',
          });
          categoriesUpdated += 1;
        }
      } catch {
        /* continue next shop */
      }
    }

    return reply.send({
      code: 1,
      msg: `已从 ${shopsSynced} 家店铺同步 ${queriesImported} 条真实搜索词，更新 ${categoriesUpdated} 个类目词库`,
      data: { shopsSynced, queriesImported, categoriesUpdated },
    });
  });

  // 预览对比老品「真词优化标题与 23171 #Хештеги」（零 Ozon 写入）
  const seoPreviewSchema = z.object({
    productId: z.string().min(1),
    customKeywords: z.array(z.string().max(40)).max(30).optional(),
  });

  app.post('/seo-optimize/preview', async (request, reply) => {
    const { userId } = (request as any).user;
    const parsed = seoPreviewSchema.safeParse(request.body);
    if (!parsed.success) return reply.status(400).send({ code: 0, msg: '参数错误' });

    const product = await prisma.product.findFirst({
      where: { id: parsed.data.productId, shop: { userId } },
      include: { shop: { select: { id: true, name: true } } },
    });
    if (!product) return reply.status(404).send({ code: 0, msg: '商品不存在或无权限' });

    const meta = (product.attributes && typeof product.attributes === 'object' && !Array.isArray(product.attributes) ? product.attributes : {}) as Record<string, any>;
    const cid = Number(meta.descriptionCategoryId ?? meta.ozonSync?.descriptionCategoryId ?? product.categoryId ?? 0);
    const tid = Number(meta.typeId ?? meta.ozonSync?.typeId ?? 0);
    const cached = (cid > 0 && tid > 0)
      ? await readCachedCategoryKeywords(cid, tid).catch(() => ({ hit: false, keywords: [] as Array<{ keyword: string }>, source: '' }))
      : { hit: false, keywords: [] as Array<{ keyword: string }>, source: '' };

    const basePool = [
      ...(parsed.data.customKeywords || []),
      ...cached.keywords.map((k) => k.keyword),
      ...extractKeywordsFromTitlesRu([product.title], 10),
    ];
    const cleanPool = Array.from(new Set(basePool.map(cleanRussianKeyword).filter(Boolean))).slice(0, 20);
    const oldHashtags = String(meta.ozonHashtags || '').trim();
    const audit = evaluateProductSeoCoverage(product.title, oldHashtags ? oldHashtags.split(/\s+/u) : [], cleanPool);

    // 温和拼接前 2 个未覆盖的核心俄文词根（总长严格 ≤ 140 字符，不破坏核心品类名词开头）
    const titleAdditions = audit.missingKeywords.filter((kw) => kw.length <= 22).slice(0, 2);
    let newTitle = product.title.trim();
    for (const add of titleAdditions) {
      const next = `${newTitle} ${add}`.trim();
      if (next.length <= 140) newTitle = next;
    }

    const tagsAttr = buildOzonSearchTagsAttribute(cleanPool);
    const newHashtags = tagsAttr?.values?.[0]?.value || '';

    return reply.send({
      code: 1,
      data: {
        productId: product.id,
        shopName: product.shop.name,
        sku: product.sku,
        oldTitle: product.title,
        newTitle,
        oldHashtags,
        newHashtags,
        adoptedKeywords: cleanPool,
        missingKeywords: audit.missingKeywords.slice(0, 12),
        keywordSource: cached.source || 'catalog-titles',
      },
    });
  });

  // 确认后回写 Ozon（更新标题与 23171 #Хештеги，自动剥离误填的 22232）
  const seoApplySchema = z.object({
    productId: z.string().min(1),
    title: z.string().trim().min(5).max(200),
    hashtags: z.string().trim().max(950),
  });

  app.post('/seo-optimize/apply', async (request, reply) => {
    const { userId } = (request as any).user;
    const parsed = seoApplySchema.safeParse(request.body);
    if (!parsed.success) return reply.status(400).send({ code: 0, msg: parsed.error.issues[0]?.message ?? '参数错误' });

    const product = await prisma.product.findFirst({
      where: { id: parsed.data.productId, shop: { userId } },
      include: { shop: { select: { id: true, name: true, clientId: true, apiKeyEncrypted: true } } },
    });
    if (!product || !product.shop.clientId || !product.shop.apiKeyEncrypted) {
      return reply.status(404).send({ code: 0, msg: '商品或店铺 Ozon API 凭证不存在' });
    }

    const clientId = product.shop.clientId;
    const apiKey = decrypt(product.shop.apiKeyEncrypted);
    const ozonCall = async (apiPath: string, body: unknown) => {
      const resp = await fetch(`https://api-seller.ozon.ru${apiPath}`, {
        method: 'POST',
        headers: { 'Client-Id': clientId, 'Api-Key': apiKey, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const raw = await resp.text();
      if (!resp.ok) throw new Error(`Ozon ${apiPath} HTTP ${resp.status}: ${raw.slice(0, 200)}`);
      return JSON.parse(raw);
    };

    try {
      const targetOfferId = String(product.offerId || product.sku || '').trim();
      if (!targetOfferId) {
        return reply.status(400).send({ code: 0, msg: '该商品缺少 Ozon 货号（offerId / sku）' });
      }
      const attrData = await ozonCall('/v4/product/info/attributes', {
        filter: { offer_id: [targetOfferId], visibility: 'ALL' },
        limit: 1,
      });
      const infoData = await ozonCall('/v3/product/info/list', { offer_id: [targetOfferId] });
      const row = attrData?.result?.[0];
      const info = infoData?.items?.[0];
      if (!row || !info) {
        return reply.status(404).send({ code: 0, msg: `Ozon 上未找到货号 ${targetOfferId}` });
      }

      const prevMeta = (product.attributes && typeof product.attributes === 'object' && !Array.isArray(product.attributes) ? product.attributes : {}) as Record<string, any>;
      const localCurrency = product.currency.trim().toUpperCase();
      const currency = String(info.currency_code || localCurrency).trim().toUpperCase();
      const localPrice = currency === localCurrency ? product.price?.toString() : undefined;
      const price = [info.price, localPrice]
        .map(decimalText)
        .find(value => Number(value) > 0);
      if (!price) {
        return reply.status(400).send({ code: 0, msg: `货号 ${targetOfferId} 缺少有效的正数价格，已跳过更新` });
      }
      const vat = [info.vat, prevMeta.ozonSync?.vat, prevMeta.vat]
        .map(decimalText)
        .map(value => OZON_LISTING_SUPPORTED_VAT_RATES.find(rate => Number(rate) === Number(value)))
        .find(rate => rate != null);
      if (vat == null) {
        return reply.status(400).send({ code: 0, msg: `货号 ${targetOfferId} 缺少有效的原税率，已跳过更新` });
      }

      const rawTagTokens = parsed.data.hashtags.split(/[\s,;#，；]+/u).map((s) => s.replace(/^#+/u, '').replace(/_/gu, ' ')).filter(Boolean);
      const tagsAttr = buildOzonSearchTagsAttribute(rawTagTokens);
      const attrs = (Array.isArray(row.attributes) ? row.attributes : [])
        .filter((a: any) => Number(a.id) !== OZON_SEARCH_TAGS_ATTR_ID && Number(a.id) !== 22232)
        .map((a: any) => ({
          id: Number(a.id),
          values: (Array.isArray(a.values) ? a.values : []).map((v: any) =>
            v.dictionary_value_id ? { dictionary_value_id: Number(v.dictionary_value_id), value: String(v.value || '') } : { value: String(v.value || '') },
          ),
        }));
      if (tagsAttr) attrs.push(tagsAttr);

      const imgs = Array.from(new Set([row.primary_image, ...(Array.isArray(row.images) ? row.images : [])].filter(Boolean))).slice(0, 15);
      const imp = await ozonCall('/v3/product/import', {
        items: [{
          offer_id: row.offer_id,
          name: parsed.data.title,
          description_category_id: row.description_category_id,
          type_id: row.type_id,
          price,
          ...(info.old_price ? { old_price: String(info.old_price) } : {}),
          currency_code: currency,
          vat,
          weight: row.weight || 250,
          weight_unit: row.weight_unit || 'g',
          width: row.width || 200,
          height: row.height || 40,
          depth: row.depth || 250,
          dimension_unit: row.dimension_unit || 'mm',
          primary_image: imgs[0],
          images: imgs,
          attributes: attrs,
        }],
      });

      await prisma.product.update({
        where: { id: product.id },
        data: {
          title: parsed.data.title,
          attributes: {
            ...prevMeta,
            ozonHashtags: tagsAttr?.values?.[0]?.value || parsed.data.hashtags,
            seoOptimizedAt: new Date().toISOString(),
          } as any,
        },
      });

      return reply.send({
        code: 1,
        msg: '已提交 Ozon 更新标题与 #Хештеги 标签',
        data: { taskId: imp?.result?.task_id ?? null, title: parsed.data.title, hashtags: tagsAttr?.values?.[0]?.value || '' },
      });
    } catch (error: any) {
      return reply.status(502).send({ code: 0, msg: `回写 Ozon 失败：${String(error?.message || error).slice(0, 200)}` });
    }
  });

  // ═══════════════════════════════════════════════════════
  // M15-P1: 租户级持久化「买家黑名单」「跟卖巡查」「竞品店铺监控」
  // ═══════════════════════════════════════════════════════
  const readTenantJson = async <T,>(key: string, fallback: T): Promise<T> => {
    const row = await prisma.systemConfig.findUnique({ where: { key } }).catch(() => null);
    if (!row?.value) return fallback;
    try { return JSON.parse(row.value) as T; } catch { return fallback; }
  };
  const writeTenantJson = async (key: string, value: unknown) => {
    const serialized = JSON.stringify(value);
    await prisma.systemConfig.upsert({
      where: { key },
      create: { key, value: serialized },
      update: { value: serialized },
    });
  };

  // 1) 买家黑名单（buyer_blacklist_v1:${userId}）
  const blacklistItemSchema = z.object({
    buyerId: z.string().trim().min(1).max(120),
    reason: z.string().trim().max(120).optional().default('恶意退货 / 差评敲诈'),
    note: z.string().trim().max(300).optional().default(''),
    orderNumber: z.string().trim().max(80).optional().default(''),
  });

  app.get('/blacklist', async (request) => {
    const { userId } = (request as any).user;
    const rows = await readTenantJson<any[]>(`buyer_blacklist_v1:${userId}`, []);
    return { code: 1, data: { rows } };
  });

  app.post('/blacklist', async (request, reply) => {
    const { userId } = (request as any).user;
    const parsed = blacklistItemSchema.safeParse(request.body);
    if (!parsed.success) return reply.status(400).send({ code: 0, msg: parsed.error.issues[0]?.message ?? '参数错误' });
    const key = `buyer_blacklist_v1:${userId}`;
    const rows = await readTenantJson<any[]>(key, []);
    const nowIso = new Date().toISOString();
    const nextItem = { ...parsed.data, updatedAt: nowIso, createdAt: nowIso };
    const idx = rows.findIndex((r) => String(r.buyerId) === parsed.data.buyerId);
    const next = idx >= 0
      ? rows.map((r, i) => (i === idx ? { ...r, ...parsed.data, updatedAt: nowIso } : r))
      : [nextItem, ...rows].slice(0, 500);
    await writeTenantJson(key, next);
    return reply.send({ code: 1, msg: '已加入买家黑名单', data: { rows: next } });
  });

  app.delete('/blacklist', async (request, reply) => {
    const { userId } = (request as any).user;
    const parsed = z.object({ buyerIds: z.array(z.string().min(1)).min(1).max(100) }).safeParse(request.body);
    if (!parsed.success) return reply.status(400).send({ code: 0, msg: '请选择要移除的买家 ID' });
    const removeSet = new Set(parsed.data.buyerIds);
    const key = `buyer_blacklist_v1:${userId}`;
    const rows = await readTenantJson<any[]>(key, []);
    const next = rows.filter((r) => !removeSet.has(String(r.buyerId)));
    await writeTenantJson(key, next);
    return reply.send({ code: 1, msg: `已移除 ${rows.length - next.length} 条黑名单记录`, data: { rows: next } });
  });

  // 2) 跟卖巡查（follow_sale_patrol_v1:${userId}，复用 OzonAnalyticsCache 24h 共享缓存 + 扩展实时扫）
  app.get('/follow-patrol', async (request) => {
    const { userId } = (request as any).user;
    const key = `follow_sale_patrol_v1:${userId}`;
    const rows = await readTenantJson<any[]>(key, []);
    const skus = rows.map((r) => String(r.sku || '')).filter(Boolean);
    const caches = skus.length
      ? await prisma.ozonAnalyticsCache.findMany({
        where: { sku: { in: skus }, expiresAt: { gt: new Date() } },
        orderBy: { capturedAt: 'desc' },
      })
      : [];
    const cacheBySku = new Map<string, any>();
    for (const c of caches) {
      if (!cacheBySku.has(c.sku)) cacheBySku.set(c.sku, c);
    }
    const enriched = rows.map((row) => {
      const hit = cacheBySku.get(String(row.sku || ''));
      const m = hit?.metrics && typeof hit.metrics === 'object' ? (hit.metrics as Record<string, any>) : null;
      return {
        ...row,
        sellerCount: m?.sellerCount ?? row.sellerCount ?? 0,
        hasFollowSales: m?.hasFollowSales ?? (Number(m?.sellerCount ?? row.sellerCount ?? 0) > 1),
        minFollowPriceRub: m?.minFollowPriceRub ?? row.minFollowPriceRub ?? null,
        maxFollowPriceRub: m?.maxFollowPriceRub ?? row.maxFollowPriceRub ?? null,
        sellerListText: m?.sellerListText ?? row.sellerListText ?? '',
        lastCheckedAt: hit?.capturedAt ? hit.capturedAt.toISOString() : (row.lastCheckedAt || null),
      };
    });
    return { code: 1, data: { rows: enriched } };
  });

  app.post('/follow-patrol', async (request, reply) => {
    const { userId } = (request as any).user;
    const schema = z.object({
      items: z.array(z.object({
        sku: z.string().trim().min(1).max(60),
        offerId: z.string().trim().max(120).optional().default(''),
        title: z.string().trim().max(260).optional().default(''),
        shopName: z.string().trim().max(80).optional().default(''),
        myPrice: z.string().trim().max(40).optional().default(''),
        sellerCount: z.number().int().min(0).optional(),
        minFollowPriceRub: z.number().nullable().optional(),
        maxFollowPriceRub: z.number().nullable().optional(),
        sellerListText: z.string().max(400).optional(),
        actionNote: z.string().max(200).optional(),
      })).min(1).max(100),
    });
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) return reply.status(400).send({ code: 0, msg: parsed.error.issues[0]?.message ?? '参数错误' });
    const key = `follow_sale_patrol_v1:${userId}`;
    const existing = await readTenantJson<any[]>(key, []);
    const map = new Map(existing.map((r) => [String(r.sku), r]));
    const nowIso = new Date().toISOString();
    for (const item of parsed.data.items) {
      const prev = map.get(item.sku) || { createdAt: nowIso };
      map.set(item.sku, {
        ...prev,
        ...item,
        lastCheckedAt: item.sellerCount !== undefined ? nowIso : (prev.lastCheckedAt || null),
        updatedAt: nowIso,
      });
    }
    const next = [...map.values()].slice(0, 200);
    await writeTenantJson(key, next);
    return reply.send({ code: 1, msg: `已保存 ${parsed.data.items.length} 条跟卖巡查记录`, data: { rows: next } });
  });

  app.delete('/follow-patrol', async (request, reply) => {
    const { userId } = (request as any).user;
    const parsed = z.object({ skus: z.array(z.string().min(1)).min(1).max(100) }).safeParse(request.body);
    if (!parsed.success) return reply.status(400).send({ code: 0, msg: '请选择要移出的 SKU' });
    const drop = new Set(parsed.data.skus);
    const key = `follow_sale_patrol_v1:${userId}`;
    const rows = await readTenantJson<any[]>(key, []);
    const next = rows.filter((r) => !drop.has(String(r.sku)));
    await writeTenantJson(key, next);
    return reply.send({ code: 1, msg: `已移出 ${rows.length - next.length} 个商品`, data: { rows: next } });
  });

  // 3) 竞品店铺监控（competitor_shop_monitor_v1:${userId}，每账号最多 30 家竞品 Ozon 店铺）
  app.get('/competitor-shops', async (request) => {
    const { userId } = (request as any).user;
    const rows = await readTenantJson<any[]>(`competitor_shop_monitor_v1:${userId}`, []);
    return { code: 1, data: { rows, limit: 30 } };
  });

  app.post('/competitor-shops', async (request, reply) => {
    const { userId } = (request as any).user;
    const schema = z.object({
      shopUrl: z.string().trim().min(5).max(300),
      shopName: z.string().trim().min(1).max(100),
      note: z.string().trim().max(240).optional().default(''),
      productCount: z.number().int().min(0).optional(),
      avgPriceRub: z.number().min(0).optional(),
    });
    const parsed = schema.safeParse(request.body);
    if (!parsed.success) return reply.status(400).send({ code: 0, msg: parsed.error.issues[0]?.message ?? '请填写有效的竞品店铺名称与链接' });
    const key = `competitor_shop_monitor_v1:${userId}`;
    const rows = await readTenantJson<any[]>(key, []);
    const sellerMatch = parsed.data.shopUrl.match(/seller\/[^/]*?-(\d+)|seller\/(\d+)/i);
    const ozonSellerId = sellerMatch ? (sellerMatch[1] || sellerMatch[2] || '') : '';
    const id = ozonSellerId || parsed.data.shopUrl.toLowerCase();
    const nowIso = new Date().toISOString();
    const existsIdx = rows.findIndex((r) => r.id === id);
    if (existsIdx < 0 && rows.length >= 30) {
      return reply.status(400).send({ code: 0, msg: '最多同时监控 30 家竞品店铺，请先移除不关注的店铺' });
    }
    const record = {
      id,
      ozonSellerId,
      shopName: parsed.data.shopName,
      shopUrl: parsed.data.shopUrl,
      note: parsed.data.note,
      productCount: parsed.data.productCount ?? (existsIdx >= 0 ? rows[existsIdx].productCount : null),
      avgPriceRub: parsed.data.avgPriceRub ?? (existsIdx >= 0 ? rows[existsIdx].avgPriceRub : null),
      lastCheckedAt: parsed.data.productCount !== undefined ? nowIso : (existsIdx >= 0 ? rows[existsIdx].lastCheckedAt : null),
      updatedAt: nowIso,
      createdAt: existsIdx >= 0 ? rows[existsIdx].createdAt : nowIso,
    };
    const next = existsIdx >= 0 ? rows.map((r, i) => (i === existsIdx ? record : r)) : [record, ...rows];
    await writeTenantJson(key, next);
    return reply.send({ code: 1, msg: '已加入竞品店铺监控', data: { rows: next } });
  });

  app.delete('/competitor-shops', async (request, reply) => {
    const { userId } = (request as any).user;
    const parsed = z.object({ ids: z.array(z.string().min(1)).min(1).max(30) }).safeParse(request.body);
    if (!parsed.success) return reply.status(400).send({ code: 0, msg: '请选择要移除的竞品店铺' });
    const drop = new Set(parsed.data.ids);
    const key = `competitor_shop_monitor_v1:${userId}`;
    const rows = await readTenantJson<any[]>(key, []);
    const next = rows.filter((r) => !drop.has(String(r.id)));
    await writeTenantJson(key, next);
    return reply.send({ code: 1, msg: `已移除 ${rows.length - next.length} 家竞品店铺`, data: { rows: next } });
  });
}
