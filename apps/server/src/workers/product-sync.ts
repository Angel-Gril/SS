import { Queue, UnrecoverableError, Worker } from 'bullmq';
import type { Prisma } from '@prisma/client';
import { redisDisabled } from '../lib/redis.js';
import { connection } from '../lib/bullmq-connection.js';
import { registerWorker } from '../lib/worker-registry.js';
import { prisma } from '../lib/prisma.js';
import { decrypt } from '../lib/crypto.js';
import { OzonClient } from '../services/ozon-client.js';
import { isPermanentShopCredentialError } from '../services/shop-auto-sync.js';
import {
  buildProductSyncMeta,
  getProductSyncCategory,
  mergeProductOzonPriceMeta,
  normalizeOzonSku,
  resolveOzonPackageWeightG,
  resolveOzonProductImages,
  resolveOzonSalesCommissionPercent,
} from '../services/product-sync-metadata.js';
import type { ProductSyncJobOptions } from '../services/post-publish-sync.js';
import { getMissingPlatformProductIds, parseOzonDate } from '../services/product-sync-state.js';
import { upsertSyncedOzonProduct } from '../services/product-sync-upsert.js';
import { mapWithConcurrency } from '../services/ozon-sync-performance.js';

import { reservePlatformSync, readSyncPayload, startPlatformSyncRun } from '../services/platform-sync-reservation.js';

const QUEUE_NAME = 'product-sync';
const PRODUCT_UPSERT_CONCURRENCY = 8;
export const PRODUCT_ATTR_REFRESH_TTL_MS = 12 * 60 * 60 * 1000;

export function selectAttributeRefreshProductIds(
  productIds: number[],
  existingByPlatformId: Map<string, { attributes?: unknown; weight?: number | null; lastOzonSyncAt?: Date | null }>,
  nowMs: number = Date.now(),
): number[] {
  const result: number[] = [];
  for (const id of productIds) {
    const existing = existingByPlatformId.get(String(id));
    if (!existing) {
      result.push(id);
      continue;
    }
    const hasAttrs = Array.isArray(existing.attributes)
      ? existing.attributes.length > 0
      : Boolean(existing.attributes && typeof existing.attributes === 'object');
    const lastSyncMs = existing.lastOzonSyncAt ? existing.lastOzonSyncAt.getTime() : 0;
    const isStale = !Number.isFinite(lastSyncMs) || lastSyncMs <= 0 || (nowMs - lastSyncMs >= PRODUCT_ATTR_REFRESH_TTL_MS);
    if (!hasAttrs || existing.weight == null || isStale) {
      result.push(id);
    }
  }
  return result;
}

export const productSyncQueue: Queue | null = redisDisabled ? null : new Queue(QUEUE_NAME, { connection });

export async function addProductSyncJob(shopId: string, options: ProductSyncJobOptions = {}) {
  const reservation = await reservePlatformSync({ shopId, type: 'PRODUCT_PULL', payload: buildSyncPayload(options) ?? {}, options });
  const syncJobId = reservation.row.id;
  if (!reservation.dispatch) return { id: `platform-sync-${syncJobId}`, syncJobId };
  const notBefore = readSyncPayload(reservation.row.payload).syncNotBefore;
  const delayMs = notBefore ? Math.max(0, Date.parse(String(notBefore)) - Date.now()) : 0;
  if (redisDisabled) {
    // Redis 不在时直接同步执行，避免前端转圈
    const run = () => {
      runProductSyncInline(shopId, syncJobId).catch((e) => {
        console.error(`[ProductSync inline] shop ${shopId} failed:`, e.message);
      });
    };
    if (delayMs > 0) setTimeout(run, delayMs);
    else run();
    return { id: 'inline-' + Date.now(), syncJobId };
  }
  const job = await productSyncQueue!.add('sync', { shopId, syncJobId }, {
    delay: delayMs,
    jobId: `platform-sync-${syncJobId}`,
    attempts: 3,
    backoff: { type: 'exponential', delay: 5000 },
    removeOnComplete: 50,
    removeOnFail: 20,
  });
  return { id: job.id, syncJobId };
}

async function runProductSyncInline(shopId: string, syncJobId?: string) {
  const shop = await prisma.shop.findUnique({ where: { id: shopId } });
  if (!shop || shop.status !== 'ACTIVE') {
    throw new Error(`Shop ${shopId} not found or inactive`);
  }
  const runId = syncJobId || await createPendingSyncJob(shopId, {});
  if (!await startPlatformSyncRun(runId, shopId, 'PRODUCT_PULL')) return { skipped: true };
  try {
    const totalSynced = await syncProductsCore(shopId, shop);
    await prisma.syncJob.update({
      where: { id: runId },
      data: { status: 'SUCCESS', finishedAt: new Date(), result: { totalSynced } },
    });
  } catch (e: any) {
    await markSyncJobFailed(runId, e);
    throw e;
  }
}

async function syncProductsCore(shopId: string, shop: any): Promise<number> {
  if (shop.platform === 'YANDEX') {
    const { syncYandexProducts } = await import('../services/yandex-product-sync.js');
    return syncYandexProducts(shop);
  }
  if (shop.platform !== 'OZON') throw new Error('该平台尚未接入商品同步');
  const client = new OzonClient({
    clientId: shop.clientId!,
    apiKey: decrypt(shop.apiKeyEncrypted),
  });

  let lastId = '';
  let totalSynced = 0;
  const batchSize = 100;
  const syncStartedAt = new Date();
  const syncedPlatformProductIds = new Set<string>();
  const seenCursors = new Set<string>();
  let listComplete = true;
  let expectedTotal = 0;

  while (true) {
    const list = await client.getProductList({ last_id: lastId || undefined, limit: batchSize });
    if (Number(list.total) > expectedTotal) expectedTotal = Number(list.total);
    if (!list.items.length) break;

    const productIds = list.items.map((i) => i.product_id);
    // 先登记商品列表已确认存在的全部平台商品 ID，防止详情接口偶发部分漏返时误将正常商品标为 MISSING 并清零库存
    for (const pid of productIds) {
      syncedPlatformProductIds.add(String(pid));
    }
    // 冷热分层：已入库且 12h 内已拉过完整属性/重量的 SKU 跳过重型 getProductInfoAttributes，仅拉价格/状态/库存
    const existingRows = await prisma.product.findMany({
      where: { shopId, platformProductId: { in: productIds.map(String) } },
      select: { platformProductId: true, attributes: true, weight: true, lastOzonSyncAt: true, images: true },
    });
    const existingByPlatformId = new Map(existingRows.map((row) => [String(row.platformProductId), row]));
    const attrRefreshIds = selectAttributeRefreshProductIds(productIds, existingByPlatformId, syncStartedAt.getTime());

    // 3 个独立 Ozon 批量接口并发拉取（替代串行等待，且热态 SKU 免拉重型属性包）
    const [details, attributesResult, stockResult] = await Promise.all([
      client.getProductInfoList(productIds),
      attrRefreshIds.length > 0
        ? client.getProductInfoAttributes({
            product_id: attrRefreshIds.map(String),
            limit: attrRefreshIds.length,
          }).catch((e: any) => {
            console.warn(`[ProductSync] Product attribute image sync failed for shop ${shopId}:`, e.message?.slice(0, 200));
            return [] as any[];
          })
        : Promise.resolve([] as any[]),
      client.getProductStocks(productIds).catch((e: any) => {
        console.warn(`[ProductSync] Warehouse stock detail sync failed for shop ${shopId}:`, e.message?.slice(0, 200));
        return [] as any[];
      }),
    ]);

    const attributesByProductId = new Map<string, any>();
    for (const item of attributesResult) {
      attributesByProductId.set(String(item.id), item);
    }
    const stockDetailsByProductId = new Map<string, any[]>();
    for (const item of stockResult) {
      stockDetailsByProductId.set(String(item.product_id), item.stocks || []);
    }

    await mapWithConcurrency(details, PRODUCT_UPSERT_CONCURRENCY, async (info) => {
      syncedPlatformProductIds.add(String(info.id));
      const warehouseStocks = stockDetailsByProductId.get(String(info.id)) || [];
      const totalStock = warehouseStocks.length
        ? warehouseStocks.reduce((sum, s) => sum + (Number(s.present) || 0) + (Number(s.reserved) || 0), 0)
        : info.stocks?.stocks?.reduce((sum, s) => sum + s.present, 0) ?? 0;
      const modelId = info.model_info?.model_id ? String(info.model_info.model_id) : null;
      const productAttributes = attributesByProductId.get(String(info.id));
      const existingCached = existingByPlatformId.get(String(info.id));
      const description = info.description || productAttributes?.attributes?.find((attribute: { id: number }) => attribute.id === 4191)?.values?.map((value: { value?: string }) => value.value || '').filter(Boolean).join('\n') || null;
      const resolvedImages = resolveOzonProductImages(info, productAttributes);
      const images = resolvedImages.length > 0
        ? resolvedImages
        : (Array.isArray(existingCached?.images) ? (existingCached.images as string[]) : []);
      const weight = resolveOzonPackageWeightG(productAttributes);
      const ozonSku = normalizeOzonSku(info.sku);
      const syncMeta = buildProductSyncMeta({
        ...info,
        description_category_id: info.description_category_id || productAttributes?.description_category_id,
        type_id: info.type_id || productAttributes?.type_id,
      }, warehouseStocks);
      const syncCategory = getProductSyncCategory(syncMeta);
      const platformProductId = String(info.id);
      const attrUpdated = Boolean(productAttributes);
      await upsertSyncedOzonProduct({
        product: prisma.product,
        shopId,
        platformProductId,
        offerId: info.offer_id,
        create: {
          shopId,
          platformProductId,
          sku: ozonSku,
          offerId: info.offer_id,
          title: info.name,
          description: description || '',
          attributes: productAttributes?.attributes ?? undefined,
          categoryId: syncCategory ? String(syncCategory.descriptionCategoryId) : null,
          price: info.price ? parseFloat(info.price) : null,
          oldPrice: info.old_price ? parseFloat(info.old_price) : null,
          currency: info.currency_code || 'RUB',
          stock: totalStock,
          weight,
          images,
          modelId,
          status: info.statuses?.status || null,
          visibility: info.is_archived ? 'ARCHIVED' : info.stocks?.has_stock ? 'VISIBLE' : 'HIDDEN',
          variants: syncMeta as any,
          syncStatus: 'SYNCED',
          ozonCreatedAt: parseOzonDate(info.created_at),
          ozonUpdatedAt: parseOzonDate(info.updated_at),
          lastOzonSyncAt: syncStartedAt,
        },
        update: {
          sku: ozonSku,
          title: info.name,
          description: description ?? undefined,
          attributes: productAttributes?.attributes ?? undefined,
          categoryId: syncCategory ? String(syncCategory.descriptionCategoryId) : undefined,
          price: info.price ? parseFloat(info.price) : null,
          oldPrice: info.old_price ? parseFloat(info.old_price) : null,
          currency: info.currency_code || 'RUB',
          stock: totalStock,
          weight: weight ?? undefined,
          ...(resolvedImages.length > 0 ? { images } : {}),
          modelId,
          status: info.statuses?.status || null,
          visibility: info.is_archived ? 'ARCHIVED' : info.stocks?.has_stock ? 'VISIBLE' : 'HIDDEN',
          variants: syncMeta as any,
          syncStatus: 'SYNCED',
          ozonCreatedAt: parseOzonDate(info.created_at),
          ozonUpdatedAt: parseOzonDate(info.updated_at),
          ...(attrUpdated ? { lastOzonSyncAt: syncStartedAt } : {}),
        },
      });
      totalSynced++;
    });

    if (list.items.length < batchSize) break;
    const nextCursor = String(list.last_id || '').trim();
    if (!nextCursor || seenCursors.has(nextCursor)) {
      throw new Error(`ProductSync pagination cursor invalid or repeated for shop ${shopId} (cursor="${nextCursor}")`);
    }
    seenCursors.add(nextCursor);
    lastId = nextCursor;
    await sleep(150);
  }

  // 对照平台返回的 total 复核抓取完整性，未抓全时绝不误判 MISSING 或清零库存
  if (expectedTotal > 0 && syncedPlatformProductIds.size < expectedTotal) {
    listComplete = false;
    console.warn(`[ProductSync] Shop ${shopId} fetched ${syncedPlatformProductIds.size}/${expectedTotal} products; skipping MISSING sweep to avoid wiping active inventory`);
  }

  const localProducts = listComplete
    ? await prisma.product.findMany({
        where: { shopId, platformProductId: { not: null } },
        select: { platformProductId: true },
      })
    : [];
  const missingPlatformProductIds = getMissingPlatformProductIds(
    localProducts.map((p) => p.platformProductId),
    syncedPlatformProductIds,
  );
  if (missingPlatformProductIds.length) {
    await prisma.product.updateMany({
      where: { shopId, platformProductId: { in: missingPlatformProductIds } },
      data: {
        visibility: 'MISSING',
        syncStatus: 'MISSING',
        status: 'missing',
        stock: 0,
        lastOzonSyncAt: syncStartedAt,
      },
    });
  }

  await prisma.shop.update({
    where: { id: shopId },
    data: { lastSyncAt: new Date() },
  });

  // Sync commission rates after product sync
  try {
    const allProducts = await prisma.product.findMany({
      where: { shopId, platformProductId: { in: Array.from(syncedPlatformProductIds) } },
      select: { id: true, platformProductId: true, variants: true },
    });
    const productByPlatformId = new Map<number, (typeof allProducts)[number]>();
    for (const p of allProducts) {
      const numId = Number(p.platformProductId);
      if (Number.isFinite(numId)) productByPlatformId.set(numId, p);
    }
    const allProductIds = Array.from(productByPlatformId.keys());
    const priceBatchSize = 1000;
    for (let i = 0; i < allProductIds.length; i += priceBatchSize) {
      const batch = allProductIds.slice(i, i + priceBatchSize);
      const priceItems = await client.getProductPrices(batch);
      await mapWithConcurrency(priceItems, PRODUCT_UPSERT_CONCURRENCY, async (item) => {
        const product = productByPlatformId.get(item.product_id);
        if (!product) return;
        const commissionRate = resolveOzonSalesCommissionPercent(item);
        const minPriceValue = Number(item.price?.min_price);
        const minPrice = Number.isFinite(minPriceValue) && minPriceValue > 0 ? minPriceValue : null;
        await prisma.product.update({
          where: { id: product.id },
          data: {
            commissionRate: commissionRate != null ? commissionRate : undefined,
            minPrice: minPrice != null ? minPrice : undefined,
            variants: mergeProductOzonPriceMeta(product.variants, item) as Prisma.InputJsonValue,
          },
        });
      });
      await sleep(150);
    }
  } catch (e: any) {
    console.error(`[ProductSync] Commission sync error for shop ${shopId}:`, e.message);
  }

  return totalSynced;
}

export function startProductSyncWorker() {
  if (redisDisabled) return null;
  const worker = new Worker(
    QUEUE_NAME,
    async (job) => {
      const { shopId, syncJobId } = job.data;
      const shop = await prisma.shop.findUnique({ where: { id: shopId } });
      if (!shop || shop.status !== 'ACTIVE') {
        throw new Error(`Shop ${shopId} not found or inactive`);
      }
      const runId = syncJobId || await createPendingSyncJob(shopId, {});
      if (!await startPlatformSyncRun(runId, shopId, 'PRODUCT_PULL')) return { skipped: true };
      let totalSynced: number;
      try {
        totalSynced = await syncProductsCore(shopId, shop);
      } catch (err: any) {
        if (isPermanentShopCredentialError(err?.message)) {
          throw new UnrecoverableError(String(err.message));
        }
        throw err;
      }
      await prisma.syncJob.update({
        where: { id: runId },
        data: { status: 'SUCCESS', finishedAt: new Date(), result: { totalSynced } },
      });
      return { totalSynced };
    },
    {
      connection,
      concurrency: 4,
      limiter: { max: 5, duration: 1000 },
    },
  );

  worker.on('failed', async (job, err) => {
    if (job) {
      if (job.data.syncJobId) {
        await markSyncJobFailed(job.data.syncJobId, err);
      } else {
        await prisma.syncJob.updateMany({
          where: { shopId: job.data.shopId, type: 'PRODUCT_PULL', status: 'RUNNING' },
          data: { status: 'FAILED', finishedAt: new Date(), errorMessage: err.message },
        });
      }
    }
    console.error(`[ProductSync] Job ${job?.id} failed:`, err.message);
  });

  worker.on('completed', (job, result) => {
    console.log(`[ProductSync] Job ${job.id} completed:`, result);
  });

  registerWorker(worker);
  return worker;
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function buildSyncPayload(options: ProductSyncJobOptions): Record<string, unknown> | undefined {
  const payload: Record<string, unknown> = {};
  if (options.trigger) payload.trigger = options.trigger;
  if (options.eventType) payload.eventType = options.eventType;
  if (options.eventKey) payload.eventKey = options.eventKey;
  if (options.payload && Object.keys(options.payload).length) payload.notification = options.payload;
  return Object.keys(payload).length ? payload : undefined;
}

async function createPendingSyncJob(shopId: string, options: ProductSyncJobOptions): Promise<string> {
  const syncJob = await prisma.syncJob.create({
    data: {
      shopId,
      type: 'PRODUCT_PULL',
      status: 'PENDING',
      payload: buildSyncPayload(options) as any,
    },
  });
  return syncJob.id;
}

async function markSyncJobFailed(syncJobId: string, error: Error & { message?: string }) {
  await prisma.syncJob.update({
    where: { id: syncJobId },
    data: { status: 'FAILED', finishedAt: new Date(), errorMessage: error.message || '同步失败' },
  });
}
