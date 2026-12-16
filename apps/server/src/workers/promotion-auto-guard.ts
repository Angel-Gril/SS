import { Worker, Queue } from 'bullmq';
import { connection } from '../lib/bullmq-connection.js';
import { registerWorker } from '../lib/worker-registry.js';
import { prisma } from '../lib/prisma.js';
import { decrypt } from '../lib/crypto.js';
import { OzonClient } from '../services/ozon-client.js';
import { normalizePromotionActions, normalizePromotionProducts } from '../services/product-promotions.js';
import { evaluatePromotionGuardRow } from '../routes/business-insights.js';

const QUEUE_NAME = 'promotion-auto-guard';
const queue = new Queue(QUEUE_NAME, { connection });

export async function runScheduledPromotionAutoGuard() {
  const shops = await prisma.shop.findMany({
    where: { platform: 'OZON', status: 'ACTIVE' },
    select: { id: true, userId: true, name: true, clientId: true, apiKeyEncrypted: true, config: true },
  });

  const rateRow = await prisma.exchangeRate.findFirst({
    where: { fromCurrency: 'RUB', toCurrency: 'CNY' },
    orderBy: { date: 'desc' },
    select: { rate: true },
  }).catch(() => null);
  const rubToCnyRate = Number(rateRow?.rate) > 0 ? Number(rateRow!.rate) : 0.078;

  let shopsChecked = 0;
  let totalDeactivated = 0;

  for (const shop of shops) {
    const cfg = shop.config && typeof shop.config === 'object' ? (shop.config as Record<string, any>) : {};
    const guardCfg = cfg.promotionAutoGuard;
    if (!guardCfg?.enabled || !shop.clientId || !shop.apiKeyEncrypted) continue;

    shopsChecked += 1;
    const minMarginPct = Number.isFinite(Number(guardCfg.minMarginPct)) ? Number(guardCfg.minMarginPct) : 10;
    const minProfitCny = Number.isFinite(Number(guardCfg.minProfitCny)) ? Number(guardCfg.minProfitCny) : 5;
    const commissionPct = Number.isFinite(Number(guardCfg.commissionPct)) ? Number(guardCfg.commissionPct) : 18;
    const shippingCny = Number.isFinite(Number(guardCfg.shippingCny)) ? Number(guardCfg.shippingCny) : 18;

    try {
      const client = new OzonClient({ clientId: shop.clientId, apiKey: decrypt(shop.apiKeyEncrypted) });
      const rawActions = await client.getPromotionActions();
      const actions = normalizePromotionActions(rawActions).filter((a) => a.participatingProductsCount > 0);
      if (!actions.length) continue;

      const [localProducts, supplyGoods] = await Promise.all([
        prisma.product.findMany({
          where: { shopId: shop.id },
          select: { platformProductId: true, sku: true, title: true, currency: true, images: true },
        }),
        prisma.supplyGoods.findMany({
          where: { userId: shop.userId, purchasePrice: { not: null } },
          select: { sku: true, purchasePrice: true },
        }),
      ]);
      const localMap = new Map(localProducts.map((p) => [String(p.platformProductId), p]));
      const costMap = new Map(supplyGoods.filter((s) => s.sku).map((s) => [s.sku!, Number(s.purchasePrice)]));

      let shopDeactivated = 0;
      for (const act of actions.slice(0, 10)) {
        const rawPromoProducts = await client.getPromotionProducts(act.id, { limit: 100 });
        const normalized = normalizePromotionProducts(rawPromoProducts);
        const losingRows = normalized.products
          .map((item) => {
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
          })
          .filter((row) => row.unprofitable && row.productId > 0);

        if (losingRows.length > 0) {
          const outcome = await client.deactivateOrProtectPromotionProducts(
            act.id,
            losingRows.map((row) => ({
              productId: row.productId,
              price: row.originalPrice > 0 ? row.originalPrice : row.actionPrice,
              minPrice: row.originalPrice > 0 ? Number((row.originalPrice * 0.95).toFixed(2)) : undefined,
              currencyCode: row.currency || 'CNY',
            })),
          );
          shopDeactivated += outcome.protectedCount;
        }
      }

      totalDeactivated += shopDeactivated;
      await prisma.shop.update({
        where: { id: shop.id },
        data: {
          config: {
            ...cfg,
            promotionAutoGuard: {
              ...guardCfg,
              lastRunAt: new Date().toISOString(),
              lastDeactivatedCount: shopDeactivated,
              lastError: null,
            },
          } as any,
        },
      });
    } catch (err: any) {
      await prisma.shop.update({
        where: { id: shop.id },
        data: {
          config: {
            ...cfg,
            promotionAutoGuard: {
              ...guardCfg,
              lastRunAt: new Date().toISOString(),
              lastError: String(err?.message || '巡检失败').slice(0, 200),
            },
          } as any,
        },
      }).catch(() => {});
    }
  }

  return { shopsChecked, totalDeactivated };
}

export function startPromotionAutoGuardWorker() {
  queue.upsertJobScheduler(
    'hourly-promotion-auto-guard',
    { pattern: '15 * * * *' },
    { name: 'scan-promotions' },
  ).catch((err) => console.error('[PromotionAutoGuard] Failed to register scheduler:', err.message));

  const worker = new Worker(
    QUEUE_NAME,
    async () => runScheduledPromotionAutoGuard(),
    { connection, concurrency: 1 },
  );

  worker.on('failed', (job, err) => {
    console.error(`[PromotionAutoGuard] Job ${job?.id} failed:`, err.message);
  });

  worker.on('completed', (job) => {
    console.log(`[PromotionAutoGuard] Job ${job.id} completed:`, job.returnvalue);
  });

  registerWorker(worker);
  return worker;
}
