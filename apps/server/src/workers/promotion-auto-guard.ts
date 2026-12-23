import { Worker, Queue } from 'bullmq';
import { connection } from '../lib/bullmq-connection.js';
import { registerWorker } from '../lib/worker-registry.js';
import { prisma } from '../lib/prisma.js';
import { updateShopConfigLocked } from '../lib/shop-config-lock.js';
import { decrypt } from '../lib/crypto.js';
import { OzonClient } from '../services/ozon-client.js';
import {
  buildPromotionCostLookup, normalizePromotionActions, normalizePromotionProducts, summarizePromotionDeactivateResult,
  type PromotionAction, type PromotionProduct,
} from '../services/product-promotions.js';
import { evaluatePromotionGuardRow } from '../routes/business-insights.js';

const QUEUE_NAME = 'promotion-auto-guard';
const queue = new Queue(QUEUE_NAME, { connection });
const PAGE_SIZE = 100;
const MAX_PAGES = 20;

function guardSettings(config: unknown) {
  const guard = (config as { promotionAutoGuard?: unknown } | null)?.promotionAutoGuard;
  return guard && typeof guard === 'object' && !Array.isArray(guard) ? guard as Record<string, unknown> : null;
}

// 先翻完当前活动再退促，避免写操作改变待扫描的商品集合。
async function scanProducts(client: OzonClient, action: PromotionAction) {
  const products = new Map<number, PromotionProduct>();
  const cursors = new Set<string>();
  let lastId = '';
  let expected = action.participatingProductsCount;
  for (let page = 0; page < MAX_PAGES; page++) {
    const raw = await client.getPromotionProducts(action.id, { limit: PAGE_SIZE, last_id: lastId });
    const result = normalizePromotionProducts(raw);
    for (const item of result.products) products.set(item.productId, item);
    expected = Math.max(expected, result.total);
    if (!result.lastId) return { products: [...products.values()], partial: products.size < expected };
    if (cursors.has(result.lastId)) break;
    lastId = result.lastId;
    cursors.add(lastId);
  }
  return { products: [...products.values()], partial: true };
}

function confirmedCount(
  outcome: Awaited<ReturnType<OzonClient['deactivateOrProtectPromotionProducts']>>,
  ids: number[],
) {
  // 退促模式的 protectedCount 是请求数，必须核对 V2 回执中的成功 ID。
  const raw = outcome.raw as Record<string, any> | null;
  const receipt = raw?.result ?? raw;
  const rejected = new Set<number>();
  if (Array.isArray(receipt?.rejected)) {
    for (const row of receipt.rejected) {
      rejected.add(Number(row?.product_id ?? row?.productId ?? row?.id ?? row));
    }
  }
  if (outcome.mode === 'deactivated' && Array.isArray(receipt?.product_ids)) {
    return summarizePromotionDeactivateResult(receipt, ids.filter(id => !rejected.has(id))).successCount;
  }
  const rows = Array.isArray(receipt) ? receipt : receipt?.products ?? receipt?.items;
  if (!Array.isArray(rows)) return 0;
  const confirmed = new Map<number, boolean>();
  const protection = outcome.mode === 'unified_price_protection';
  for (const [index, row] of rows.entries()) {
    const id = Number(row?.product_id ?? row?.productId ?? row?.id ?? (protection ? ids[index] : undefined));
    if (!ids.includes(id) || rejected.has(id)) continue;
    const updated = protection ? row?.updated : row?.is_updated ?? row?.updated ?? row?.success ?? row?.is_success;
    const ok = updated === true && !row.errors?.length && !row.error && !row.error_message;
    confirmed.set(id, ok && confirmed.get(id) !== false);
  }
  return [...confirmed.values()].filter(Boolean).length;
}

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

  const totals = { shopsChecked: 0, totalDeactivated: 0, totalProtected: 0, totalFailed: 0, failedActions: 0 };

  for (const shop of shops) {
    const guardCfg = guardSettings(shop.config);
    if (guardCfg?.enabled !== true || !shop.clientId || !shop.apiKeyEncrypted) continue;

    totals.shopsChecked += 1;
    const minMarginPct = Number.isFinite(Number(guardCfg.minMarginPct)) ? Number(guardCfg.minMarginPct) : 10;
    const minProfitCny = Number.isFinite(Number(guardCfg.minProfitCny)) ? Number(guardCfg.minProfitCny) : 5;
    const commissionPct = Number.isFinite(Number(guardCfg.commissionPct)) ? Number(guardCfg.commissionPct) : 18;
    const shippingCny = Number.isFinite(Number(guardCfg.shippingCny)) ? Number(guardCfg.shippingCny) : 18;

    const run = { lastDeactivatedCount: 0, lastProtectedCount: 0, lastFailedCount: 0, partialScan: false };
    const failedActions: number[] = [];
    const errors: string[] = [];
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
          select: { sku: true, purchasePrice: true, metadata: true },
        }),
      ]);
      const localMap = new Map(localProducts.map((p) => [String(p.platformProductId), p]));
      const costLookup = buildPromotionCostLookup(supplyGoods);

      scan: for (const act of actions) {
        let pendingWrites = 0;
        try {
          const { products, partial } = await scanProducts(client, act);
          run.partialScan ||= partial;
          const losingRows = products.map((item) => {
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
          }).filter((row) => row.unprofitable && Number.isSafeInteger(row.productId) && row.productId > 0);

          for (let offset = 0; offset < losingRows.length; offset += PAGE_SIZE) {
            const items = losingRows.slice(offset, offset + PAGE_SIZE).map((row) => ({
              productId: row.productId,
              price: row.originalPrice > 0 ? row.originalPrice : row.actionPrice,
              minPrice: row.originalPrice > 0 ? Number((row.originalPrice * 0.95).toFixed(2)) : undefined,
              currencyCode: row.currency || 'CNY',
            }));
            const latest = await prisma.shop.findUnique({ where: { id: shop.id }, select: { config: true } });
            if (guardSettings(latest?.config)?.enabled !== true) {
              run.partialScan = true;
              break scan;
            }
            pendingWrites = items.length;
            const outcome = await client.deactivateOrProtectPromotionProducts(act.id, items);
            const confirmed = confirmedCount(outcome, items.map(item => item.productId));
            if (outcome.mode === 'deactivated') run.lastDeactivatedCount += confirmed;
            else run.lastProtectedCount += confirmed;
            run.lastFailedCount += items.length - confirmed;
            pendingWrites = 0;
          }
        } catch {
          failedActions.push(act.id);
          run.lastFailedCount += pendingWrites;
          run.partialScan = true;
        }
      }
    } catch {
      errors.push('店铺促销巡检失败');
      run.partialScan = true;
    } finally {
      totals.totalDeactivated += run.lastDeactivatedCount;
      totals.totalProtected += run.lastProtectedCount;
      totals.totalFailed += run.lastFailedCount;
      totals.failedActions += failedActions.length;
      if (failedActions.length) errors.push(`巡检失败的活动：${failedActions.join(', ')}`);
      if (run.lastFailedCount) errors.push(`${run.lastFailedCount} 件商品处理失败`);
      if (run.partialScan) errors.push('巡检未完成');
      await updateShopConfigLocked(shop.id, (prev) => {
        const guard = guardSettings(prev);
        if (!guard) return null;
        return {
          promotionAutoGuard: {
            ...guard, ...run, lastRunAt: new Date().toISOString(), lastError: errors.join('，').slice(0, 200) || null,
          },
        };
      }).catch(() => {
        console.error(`[PromotionAutoGuard] 店铺 ${shop.id} 巡检结果写回失败`);
      });
    }
  }

  return totals;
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
