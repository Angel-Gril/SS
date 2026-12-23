import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { authenticate } from '../lib/auth.js';
import { requireFeatureEntitlement } from '../lib/entitlement.js';
import { prisma } from '../lib/prisma.js';
import { encrypt } from '../lib/crypto.js';
import {
  computeAdPerformanceMetrics,
  parseOzonPerformanceSkuRows,
  parseOzonPerformanceStatsReport,
  syncShopOzonAdvertisingSnapshot,
  type AdMetricsInput,
  type AdMetricsOutput,
  type AdSkuRow,
} from '../services/ozon-advertising-sync.js';

export {
  computeAdPerformanceMetrics,
  parseOzonPerformanceSkuRows,
  parseOzonPerformanceStatsReport,
  type AdMetricsInput,
  type AdMetricsOutput,
  type AdSkuRow,
};

const credsSchema = z.object({
  shopId: z.string().min(1),
  performanceClientId: z.string().trim().min(1).max(200),
  performanceClientSecret: z.string().trim().min(1).max(400),
});

export async function advertisingRoutes(app: FastifyInstance) {
  app.addHook('preHandler', authenticate);
  app.addHook('preHandler', requireFeatureEntitlement('advertising'));

  app.get('/summary', async (request) => {
    const { userId } = (request as any).user;
    const query = request.query as { shopId?: string };

    const shops = await prisma.shop.findMany({
      where: {
        userId,
        platform: 'OZON',
        status: { not: 'DISABLED' },
        ...(query.shopId ? { id: query.shopId } : {}),
      },
      select: { id: true, name: true, config: true },
    });

    const shopStates = shops.map((s) => {
      const cfg = (s.config && typeof s.config === 'object') ? (s.config as Record<string, any>) : {};
      const snap = cfg.performanceSnapshot || null;
      return {
        shopId: s.id,
        shopName: s.name,
        configured: Boolean(cfg.performanceClientId && cfg.performanceClientSecretEncrypted),
        performanceClientId: cfg.performanceClientId ? `${String(cfg.performanceClientId).slice(0, 10)}...` : null,
        syncedAt: snap?.syncedAt || null,
        campaigns: Array.isArray(snap?.campaigns) ? snap.campaigns : [],
        skuMetrics: Array.isArray(snap?.skuMetrics) ? snap.skuMetrics : [],
      };
    });

    const allCampaigns = shopStates.flatMap((st) =>
      st.campaigns.map((c: any) => ({ ...c, shopId: st.shopId, shopName: st.shopName })),
    );
    const allSkuMetrics = shopStates.flatMap((st) =>
      st.skuMetrics.map((r: any) => ({ ...r, shopId: st.shopId, shopName: st.shopName })),
    );

    const totals = computeAdPerformanceMetrics({
      impressions: allCampaigns.reduce((s, c) => s + Number(c.impressions || 0), 0),
      clicks: allCampaigns.reduce((s, c) => s + Number(c.clicks || 0), 0),
      spend: allCampaigns.reduce((s, c) => s + Number(c.spend || 0), 0),
      orders: allCampaigns.reduce((s, c) => s + Number(c.orders || 0), 0),
      revenue: allCampaigns.reduce((s, c) => s + Number(c.revenue || 0), 0),
    });

    return {
      code: 1,
      msg: 'ok',
      data: {
        shops: shopStates.map(({ campaigns: _omit, skuMetrics: _omitSku, ...s }) => s),
        totals,
        campaigns: allCampaigns,
        skuMetrics: allSkuMetrics,
      },
    };
  });

  app.put('/credentials', async (request, reply) => {
    const { userId } = (request as any).user;
    const parsed = credsSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ code: 0, msg: parsed.error.issues[0]?.message ?? '参数错误' });
    }
    const { shopId, performanceClientId, performanceClientSecret } = parsed.data;
    const shop = await prisma.shop.findFirst({ where: { id: shopId, userId, status: { not: 'DISABLED' } } });
    if (!shop) return reply.status(404).send({ code: 0, msg: '店铺不存在' });

    const prevConfig = (shop.config && typeof shop.config === 'object') ? (shop.config as Record<string, any>) : {};
    await prisma.shop.update({
      where: { id: shop.id },
      data: {
        config: {
          ...prevConfig,
          performanceClientId,
          performanceClientSecretEncrypted: encrypt(performanceClientSecret),
          performanceUpdatedAt: new Date().toISOString(),
        } as any,
      },
    });

    return reply.send({ code: 1, msg: '广告 API 凭证已加密保存' });
  });

  app.post('/sync', async (request, reply) => {
    const { userId } = (request as any).user;
    const body = request.body as { shopId?: string };
    if (!body?.shopId) return reply.status(400).send({ code: 0, msg: '缺少 shopId' });

    const shop = await prisma.shop.findFirst({ where: { id: body.shopId, userId, status: { not: 'DISABLED' } } });
    if (!shop) return reply.status(404).send({ code: 0, msg: '店铺不存在' });
    const cfg = (shop.config && typeof shop.config === 'object') ? (shop.config as Record<string, any>) : {};
    if (!cfg.performanceClientId || !cfg.performanceClientSecretEncrypted) {
      return reply.status(400).send({ code: 0, msg: '请先配置该店铺的 Ozon Performance 广告 API 凭证' });
    }

    try {
      const rateRow = await prisma.exchangeRate.findFirst({
        where: { fromCurrency: 'RUB', toCurrency: 'CNY' },
        orderBy: { date: 'desc' },
        select: { rate: true },
      }).catch(() => null);
      const rubToCnyRate = Number(rateRow?.rate) > 0 ? Number(rateRow!.rate) : 0.078;

      const { campaigns } = await syncShopOzonAdvertisingSnapshot(shop, rubToCnyRate);

      return reply.send({
        code: 1,
        msg: `已同步 ${campaigns.length} 个 Ozon 广告计划`,
        data: { count: campaigns.length, campaigns },
      });
    } catch (err: any) {
      return reply.status(400).send({ code: 0, msg: `广告同步失败: ${err?.message?.slice(0, 240) || '未知错误'}` });
    }
  });
}
