import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { authenticate } from '../lib/auth.js';
import { prisma } from '../lib/prisma.js';
import {
  readCachedCategoryKeywords,
  upsertCachedCategoryKeywords,
} from '../services/ozon-category-keywords.js';

export const ANALYTICS_CACHE_TTL_MS = 24 * 60 * 60 * 1000;

const SHARED_METRIC_KEYS = new Set([
  'sku', 'variantId', 'modelId', 'title', 'name', 'brand',
  'category', 'category1', 'category3', 'category1Id', 'category2Id', 'category3Id', 'categoryPath',
  'price', 'oldPrice', 'avgPrice', 'minSellerPrice', 'currency', 'images',
  'soldCount', 'soldSum', 'salesDynamics', 'views', 'stock',
  'adExpenseShare', 'convToCartPdp', 'convToCartSearch', 'convViewToOrder',
  'promoDays', 'promoDiscountPercent', 'promoConversionRate', 'paidPromotionDays',
  'daysWithTrafarets', 'promoRevenueShare', 'productCardViews', 'productCardAddToCartRate',
  'searchCatalogViews', 'searchCatalogAddToCartRate', 'showConversionRate',
  'productClickRate', 'returnCancelRate', 'nullableRedemptionRate',
  'salesSchema', 'createDate', 'nullableCreateDate',
  'weightGrams', 'productWeightGrams', 'lengthMm', 'widthMm', 'heightMm',
  'sellerCount', 'hasFollowSales', 'minFollowPriceRub', 'maxFollowPriceRub',
  'sellerListText', 'avgDeliveryDays', 'commission', 'commissionRate',
  'rfbsCommission', 'fbpCommission', 'ptj', 'isCopyAllowed',
]);

export function sanitizeSharedOzonMetrics(metrics: unknown): Record<string, unknown> {
  if (!metrics || typeof metrics !== 'object' || Array.isArray(metrics)) return {};
  const source = metrics as Record<string, unknown>;
  const cleaned: Record<string, unknown> = {};
  for (const key of Object.keys(source)) {
    if (!SHARED_METRIC_KEYS.has(key)) continue;
    const value = source[key];
    if (value !== undefined) cleaned[key] = value;
  }
  return cleaned;
}

const cacheSchema = z.object({
  sku: z.string().trim().min(1),
  metrics: z.record(z.any()),
  source: z.enum(['seller-analytics', 'seller-search', 'public-api']),
});

const batchCacheSchema = z.object({
  items: z.array(z.object({
    sku: z.string().trim().min(1),
    metrics: z.record(z.any()),
    source: z.enum(['seller-analytics', 'seller-search', 'public-api']),
  })),
});

export function normalizeSkus(values: unknown[]): string[] {
  return Array.from(
    new Set(
      (Array.isArray(values) ? values : [])
        .map((value) => String(value || '').trim())
        .filter(Boolean),
    ),
  ).slice(0, 100);
}

export function dedupeCacheItems<T extends { sku: string }>(items: T[]): T[] {
  return Array.from(new Map((Array.isArray(items) ? items : []).map((item) => [item.sku, item])).values()).slice(0, 100);
}

export async function ozonAnalyticsRoutes(app: FastifyInstance) {
  app.addHook('preHandler', authenticate);

  // 存储脱敏后的市场公开商品指标（24h TTL，供平台用户共享复用）
  app.post('/cache', async (request, reply) => {
    const { userId } = (request as any).user;
    const parsed = cacheSchema.safeParse(request.body);

    if (!parsed.success) {
      return reply.status(400).send({
        code: 0,
        msg: parsed.error.issues[0]?.message ?? '参数错误',
      });
    }

    const { sku, metrics, source } = parsed.data;
    const sanitized = sanitizeSharedOzonMetrics(metrics);
    if (!Object.keys(sanitized).length) {
      return reply.status(400).send({ code: 0, msg: '无有效可缓存的市场指标' });
    }
    const expiresAt = new Date(Date.now() + ANALYTICS_CACHE_TTL_MS);

    await prisma.ozonAnalyticsCache.create({
      data: {
        userId,
        sku,
        metrics: sanitized as any,
        source,
        expiresAt,
      },
    });

    return reply.send({ code: 1, msg: '已缓存' });
  });

  // 批量存储脱敏后的市场公开商品指标（单次 createMany 写入）
  app.post('/cache/batch', async (request, reply) => {
    const { userId } = (request as any).user;
    const parsed = batchCacheSchema.safeParse(request.body);

    if (!parsed.success) {
      return reply.status(400).send({
        code: 0,
        msg: parsed.error.issues[0]?.message ?? '参数错误',
      });
    }

    const items = dedupeCacheItems(parsed.data.items);
    const expiresAt = new Date(Date.now() + ANALYTICS_CACHE_TTL_MS);
    const rows = items
      .map((item) => ({
        userId,
        sku: item.sku,
        metrics: sanitizeSharedOzonMetrics(item.metrics) as any,
        source: item.source,
        expiresAt,
      }))
      .filter((row) => Object.keys(row.metrics as Record<string, unknown>).length > 0);

    if (!rows.length) {
      return reply.send({ code: 1, msg: '已缓存 0 条数据', data: { saved: 0 } });
    }

    const created = await prisma.ozonAnalyticsCache.createMany({ data: rows });
    const saved = Number(created?.count ?? rows.length);

    return reply.send({ code: 1, msg: `已缓存 ${saved} 条数据`, data: { saved } });
  });

  // 读取单个 SKU 的 24h 脱敏共享市场指标缓存
  app.get('/cache', async (request, reply) => {
    const { userId } = (request as any).user;
    const query = request.query as { sku?: string };
    const sku = String(query.sku || '').trim();

    if (!sku) {
      return reply.status(400).send({ code: 0, msg: '缺少 sku 参数' });
    }

    const cache = await prisma.ozonAnalyticsCache.findFirst({
      where: {
        sku,
        expiresAt: { gt: new Date() },
      },
      orderBy: { capturedAt: 'desc' },
    });

    if (!cache) {
      return reply.send({ code: 0, msg: '无缓存数据' });
    }

    return reply.send({
      code: 1,
      data: {
        sku: cache.sku,
        metrics: sanitizeSharedOzonMetrics(cache.metrics),
        source: cache.source,
        shared: cache.userId !== userId,
        capturedAt: cache.capturedAt.toISOString(),
      },
    });
  });

  // 批量读取 24h 脱敏共享市场指标缓存（最多 100 个 SKU / 次）
  app.post('/cache/batch-get', async (request, reply) => {
    const { userId } = (request as any).user;
    const body = request.body as { skus: string[] };

    if (!body?.skus?.length) {
      return reply.status(400).send({ code: 0, msg: '缺少 skus 参数' });
    }

    const skus = normalizeSkus(body.skus);
    if (!skus.length) {
      return reply.status(400).send({ code: 0, msg: '缺少 skus 参数' });
    }

    const caches = await prisma.ozonAnalyticsCache.findMany({
      where: {
        sku: { in: skus },
        expiresAt: { gt: new Date() },
      },
      orderBy: { capturedAt: 'desc' },
    });

    // 每个 SKU 只返回最新的一条脱敏指标
    const result: Record<string, any> = {};
    for (const cache of caches) {
      if (!result[cache.sku]) {
        result[cache.sku] = {
          sku: cache.sku,
          metrics: sanitizeSharedOzonMetrics(cache.metrics),
          source: cache.source,
          shared: cache.userId !== userId,
          capturedAt: cache.capturedAt.toISOString(),
        };
      }
    }

    return reply.send({ code: 1, data: result });
  });

  // 清理当前用户的过期缓存。全局清理应放到 worker/admin ops，避免普通用户影响其他账号数据。
  app.delete('/cache/expired', async (request, reply) => {
    const { userId } = (request as any).user;
    const deleted = await prisma.ozonAnalyticsCache.deleteMany({
      where: {
        userId,
        expiresAt: { lt: new Date() },
      },
    });

    return reply.send({
      code: 1,
      msg: `已清理 ${deleted.count} 条过期数据`,
      data: { deleted: deleted.count },
    });
  });

  // 7 天共享类目真实俄文热搜词池：50ms 秒命中，避免重复打 Ozon
  app.get('/category-keywords', async (request, reply) => {
    const q = request.query as { descriptionCategoryId?: string; typeId?: string };
    const cid = Math.trunc(Number(q.descriptionCategoryId));
    const tid = Math.trunc(Number(q.typeId));
    if (!Number.isSafeInteger(cid) || cid <= 0 || !Number.isSafeInteger(tid) || tid <= 0) {
      return reply.status(400).send({ code: 0, msg: '缺少有效的 descriptionCategoryId / typeId' });
    }
    const data = await readCachedCategoryKeywords(cid, tid);
    return reply.send({ code: 1, data });
  });

  const categoryKeywordsBodySchema = z.object({
    descriptionCategoryId: z.coerce.number().int().positive(),
    typeId: z.coerce.number().int().positive(),
    source: z.enum(['openapi-product-queries', 'seller-all-queries', 'ozon-autocomplete', 'bestseller-titles']).optional(),
    keywords: z.array(z.union([
      z.string().min(1).max(60),
      z.object({
        keyword: z.string().min(1).max(60),
        frequency: z.coerce.number().nonnegative().optional(),
        source: z.enum(['openapi-product-queries', 'seller-all-queries', 'ozon-autocomplete', 'bestseller-titles']).optional(),
      }),
    ])).min(1).max(80),
  });

  app.post('/category-keywords', async (request, reply) => {
    const { userId } = (request as any).user;
    const parsed = categoryKeywordsBodySchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ code: 0, msg: parsed.error.issues[0]?.message ?? '参数错误' });
    }
    const result = await upsertCachedCategoryKeywords({
      userId,
      descriptionCategoryId: parsed.data.descriptionCategoryId,
      typeId: parsed.data.typeId,
      keywords: parsed.data.keywords,
      source: parsed.data.source,
    });
    return reply.send({ code: 1, msg: `已更新 ${result.savedCount} 个类目真词`, data: result });
  });
}
