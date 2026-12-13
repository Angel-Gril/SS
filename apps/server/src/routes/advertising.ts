import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { authenticate } from '../lib/auth.js';
import { prisma } from '../lib/prisma.js';
import { decrypt, encrypt } from '../lib/crypto.js';

const OZON_PERFORMANCE_API = 'https://api-performance.ozon.ru';

export interface AdMetricsInput {
  impressions: number;
  clicks: number;
  spend: number;
  orders: number;
  revenue: number;
}

export interface AdMetricsOutput extends AdMetricsInput {
  ctrPct: number;
  cpc: number;
  roi: number;
  acosPct: number;
}

export function computeAdPerformanceMetrics(input: AdMetricsInput): AdMetricsOutput {
  const impressions = Math.max(0, Number(input.impressions) || 0);
  const clicks = Math.max(0, Number(input.clicks) || 0);
  const spend = Math.max(0, Number(input.spend) || 0);
  const orders = Math.max(0, Number(input.orders) || 0);
  const revenue = Math.max(0, Number(input.revenue) || 0);
  const r2 = (v: number) => Math.round(v * 100) / 100;

  return {
    impressions,
    clicks,
    spend: r2(spend),
    orders,
    revenue: r2(revenue),
    ctrPct: impressions > 0 ? r2((clicks / impressions) * 100) : 0,
    cpc: clicks > 0 ? r2(spend / clicks) : 0,
    roi: spend > 0 ? r2(revenue / spend) : 0,
    acosPct: revenue > 0 ? r2((spend / revenue) * 100) : 0,
  };
}

async function fetchOzonPerformanceToken(clientId: string, clientSecret: string): Promise<string> {
  const resp = await fetch(`${OZON_PERFORMANCE_API}/api/client/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({
      client_id: clientId,
      client_secret: clientSecret,
      grant_type: 'client_credentials',
    }),
  });
  const json: any = await resp.json().catch(() => null);
  if (!resp.ok || !json?.access_token) {
    throw new Error(json?.error_description || json?.message || `Ozon Performance OAuth HTTP ${resp.status}`);
  }
  return String(json.access_token);
}

const credsSchema = z.object({
  shopId: z.string().min(1),
  performanceClientId: z.string().trim().min(1).max(200),
  performanceClientSecret: z.string().trim().min(1).max(400),
});

export async function advertisingRoutes(app: FastifyInstance) {
  app.addHook('preHandler', authenticate);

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
      };
    });

    const allCampaigns = shopStates.flatMap((st) =>
      st.campaigns.map((c: any) => ({ ...c, shopId: st.shopId, shopName: st.shopName })),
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
        shops: shopStates.map(({ campaigns: _omit, ...s }) => s),
        totals,
        campaigns: allCampaigns,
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
      const token = await fetchOzonPerformanceToken(
        String(cfg.performanceClientId),
        decrypt(String(cfg.performanceClientSecretEncrypted)),
      );
      const listResp = await fetch(`${OZON_PERFORMANCE_API}/api/client/campaign`, {
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
      });
      const listJson: any = await listResp.json().catch(() => null);
      if (!listResp.ok) {
        throw new Error(listJson?.message || `获取广告计划失败 HTTP ${listResp.status}`);
      }
      const rawCampaigns = Array.isArray(listJson?.list) ? listJson.list : [];
      const campaigns = rawCampaigns.map((c: any) => ({
        id: String(c.id || ''),
        title: String(c.title || `计划 ${c.id}`),
        state: String(c.state || ''),
        advObjectType: String(c.advObjectType || ''),
        dailyBudget: Number(c.dailyBudget || 0) / 1_000_000,
        ...computeAdPerformanceMetrics({
          impressions: Number(c.views || c.impressions || 0),
          clicks: Number(c.clicks || 0),
          spend: Number(c.moneySpent || c.spend || 0),
          orders: Number(c.orders || 0),
          revenue: Number(c.ordersMoney || c.revenue || 0),
        }),
      }));

      await prisma.shop.update({
        where: { id: shop.id },
        data: {
          config: {
            ...cfg,
            performanceSnapshot: {
              syncedAt: new Date().toISOString(),
              campaigns,
            },
          } as any,
        },
      });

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
