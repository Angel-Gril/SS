import { Queue, UnrecoverableError, Worker } from 'bullmq';
import { redisDisabled } from '../lib/redis.js';
import { connection } from '../lib/bullmq-connection.js';
import { registerWorker } from '../lib/worker-registry.js';
import { prisma } from '../lib/prisma.js';
import { decrypt } from '../lib/crypto.js';
import { OzonClient, type OzonPosting } from '../services/ozon-client.js';
import { isPermanentShopCredentialError } from '../services/shop-auto-sync.js';
import { createNotification } from '../routes/notification.js';
import { describeSubstatus, resolveOzonTrackingEventTime } from '../lib/ozon-substatus.js';
import { iterateOzonPostingPages, calculateOzonOrderTotalRub } from '../services/ozon-order-sync-contract.js';
import {
  extractWebhookPostingNumber,
  mapWithConcurrency,
  resolveOrderSyncSince,
} from '../services/ozon-sync-performance.js';
import { matchCatalogDistributionForPosting } from '../services/platform-catalog.js';

import { reservePlatformSync, readSyncPayload, startPlatformSyncRun } from '../services/platform-sync-reservation.js';

const QUEUE_NAME = 'order-sync';
const ORDER_UPSERT_CONCURRENCY = 8;

export const orderSyncQueue: Queue | null = redisDisabled ? null : new Queue(QUEUE_NAME, { connection });

export interface OrderSyncJobOptions {
  syncJobId?: string;
  jobId?: string;
  trigger?: string;
  eventType?: string;
  eventKey?: string;
  payload?: Record<string, unknown>;
  automaticIntervalMs?: number;
}

export async function addOrderSyncJob(shopId: string, since?: string, options: OrderSyncJobOptions = {}) {
  let sinceDate = since;
  if (!sinceDate) {
    const shopMeta = (options.trigger === 'scheduled' || options.trigger === 'ozon_notification')
      ? await prisma.shop.findUnique({ where: { id: shopId }, select: { lastSyncAt: true } }).catch(() => null)
      : null;
    sinceDate = resolveOrderSyncSince({
      requestedSince: since,
      trigger: options.trigger,
      lastSyncAt: shopMeta?.lastSyncAt ?? null,
    });
  }
  const webhookPostingNumber = options.trigger === 'ozon_notification'
    ? extractWebhookPostingNumber(options.payload, options.eventKey)
    : null;
  const jobPayload = {
    ...buildSyncPayload(sinceDate, options),
    ...(webhookPostingNumber ? { postingNumber: webhookPostingNumber } : {}),
  };
  const reservation = await reservePlatformSync({ shopId, type: 'ORDER_PULL', payload: jobPayload, options });
  const syncJobId = reservation.row.id;
  if (!reservation.dispatch) return { id: `platform-sync-${syncJobId}`, syncJobId };
  const reservedPayload = readSyncPayload(reservation.row.payload);
  sinceDate = String(reservedPayload.since || sinceDate);
  const postingNumber = typeof reservedPayload.postingNumber === 'string' ? reservedPayload.postingNumber : webhookPostingNumber;
  if (redisDisabled) {
    runOrderSyncInline(shopId, sinceDate, syncJobId, postingNumber).catch((e) => {
      console.error(`[OrderSync inline] shop ${shopId} failed:`, e.message);
    });
    return { id: 'inline-' + Date.now(), syncJobId };
  }
  const job = await orderSyncQueue!.add(
    'sync',
    { shopId, since: sinceDate, syncJobId, ...(postingNumber ? { postingNumber } : {}) },
    {
      jobId: `platform-sync-${syncJobId}`,
      attempts: 3,
      backoff: { type: 'exponential', delay: 5000 },
      removeOnComplete: 50,
      removeOnFail: 20,
    },
  );
  return { id: job.id, syncJobId };
}

async function runOrderSyncInline(shopId: string, since: string, syncJobId?: string, postingNumber?: string | null) {
  const shop = await prisma.shop.findUnique({
    where: { id: shopId },
    include: { user: { include: { account: true } } },
  });
  if (!shop || shop.status !== 'ACTIVE') {
    throw new Error(`Shop ${shopId} not found or inactive`);
  }
  const runId = syncJobId || await createPendingSyncJob(shopId, since, {});
  if (!await startPlatformSyncRun(runId, shopId, 'ORDER_PULL')) return { skipped: true };
  try {
    const result = await syncOrdersCore(shopId, since, shop, postingNumber);
    await prisma.syncJob.update({
      where: { id: runId },
      data: { status: 'SUCCESS', finishedAt: new Date(), result },
    });
  } catch (e: any) {
    await markSyncJobFailed(runId, e);
    throw e;
  }
}

async function syncOrdersCore(shopId: string, since: string, shop: any, postingNumber?: string | null) {
  if (shop.platform === 'YANDEX') {
    const { syncYandexOrders } = await import('../services/yandex-order-sync.js');
    return syncYandexOrders(shop, since);
  }
  if (shop.platform !== 'OZON') throw new Error('该平台尚未接入订单同步');
  const isSolo = shop.user.tenantType === 'solo';
  let soloFee = 0;
  if (isSolo) {
    const shopConfig = await prisma.shopBillingConfig.findUnique({ where: { shopId } });
    if (shopConfig?.isActive) {
      soloFee = Number(shopConfig.perOrderFee);
    } else if (shop.user.perOrderFee != null) {
      soloFee = Number(shop.user.perOrderFee);
    }
  }

  if (isSolo && soloFee > 0 && shop.user.account) {
    const balance = Number(shop.user.account.balance);
    if (balance <= 0) {
      await createNotification(shop.userId, {
        type: 'balance_warning',
        title: '余额不足，同步已暂停',
        content: `账户余额为 ¥${balance.toFixed(2)}，订单同步已暂停。请充值后重新同步。`,
        link: '/finance',
      });
      throw new Error(`SoloSeller ${shop.userId} balance depleted (${balance}), sync paused`);
    }
    if (balance < soloFee * 5) {
      await createNotification(shop.userId, {
        type: 'balance_warning',
        title: '余额即将不足',
        content: `账户余额 ¥${balance.toFixed(2)}，预计仅够 ${Math.floor(balance / soloFee)} 单服务费，请及时充值。`,
        link: '/finance',
      });
    }
  }

  const client = new OzonClient({
    clientId: shop.clientId!,
    apiKey: decrypt(shop.apiKeyEncrypted),
  });

  const rateCache = new Map<string, number>();

  let totalSynced = 0;
  let soloFeeTotal = 0;
  const toDate = new Date().toISOString();
  const orderCurrency = shop.platform === 'OZON' ? 'RUB' : 'CNY';

  const processPage = async (postings: OzonPosting[]) => {
    if (!postings.length) return;
    const { offerMap, skuMap } = await prefetchPageProductImages(shopId, postings);
    const persistPosting = async (posting: OzonPosting) => {
      const enrichedProducts = attachImagesFromMaps(posting.products, offerMap, skuMap);
      const intlTracking = posting.tracking_number || null;
      const totalAmount = await calculateOzonOrderTotalRub(posting.products, new Date(), rateCache);
      const catalogAttribution = await matchCatalogDistributionForPosting(prisma, shopId, posting.products).catch(() => null);

      const orderIdStr = String(posting.order_id);
      const postingNum = String(posting.posting_number || '').trim() || orderIdStr;

      // 兼容拆包（1 个 order_id 对应多个 posting_number）：
      // 先按 postingNumber 匹配已有包裹；未命中时再查 legacy platformOrderId，若其已被另一包裹占用则以 postingNumber 独立落库防覆盖
      let existingRow = await prisma.order.findFirst({
        where: { shopId, postingNumber: postingNum },
        select: { id: true, platformOrderId: true, postingNumber: true },
      });
      if (!existingRow) {
        const legacyRow = await prisma.order.findUnique({
          where: { shopId_platformOrderId: { shopId, platformOrderId: orderIdStr } },
          select: { id: true, platformOrderId: true, postingNumber: true },
        });
        if (legacyRow && (!legacyRow.postingNumber || legacyRow.postingNumber === postingNum)) {
          existingRow = legacyRow;
        }
      }
      const targetPlatformOrderId = existingRow
        ? existingRow.platformOrderId
        : (await prisma.order.findUnique({
            where: { shopId_platformOrderId: { shopId, platformOrderId: orderIdStr } },
            select: { id: true },
          }))
          ? postingNum
          : orderIdStr;

      const upserted = await prisma.order.upsert({
        where: {
          shopId_platformOrderId: {
            shopId,
            platformOrderId: targetPlatformOrderId,
          },
        },
        create: {
          shopId,
          platformOrderId: targetPlatformOrderId,
          postingNumber: postingNum,
          status: posting.status,
          subStatus: posting.substatus || null,
          trackingNumber: intlTracking,
          internationalTrackingNumber: intlTracking,
          items: enrichedProducts,
          totalAmount,
          currency: orderCurrency,
          ...(catalogAttribution ? catalogAttribution : {}),
          inProcessAt: posting.in_process_at ? new Date(posting.in_process_at) : null,
          shipmentDate: posting.shipment_date ? new Date(posting.shipment_date) : null,
          deliveringDate: posting.delivering_date ? new Date(posting.delivering_date) : null,
          createdAt: posting.in_process_at ? new Date(posting.in_process_at) : new Date(),
        },
        update: {
          postingNumber: postingNum,
          status: posting.status,
          subStatus: posting.substatus || null,
          trackingNumber: intlTracking ?? undefined,
          internationalTrackingNumber: intlTracking ?? undefined,
          items: enrichedProducts,
          totalAmount,
          inProcessAt: posting.in_process_at ? new Date(posting.in_process_at) : null,
          shipmentDate: posting.shipment_date ? new Date(posting.shipment_date) : null,
          deliveringDate: posting.delivering_date ? new Date(posting.delivering_date) : null,
          createdAt: posting.in_process_at ? new Date(posting.in_process_at) : undefined,
        },
      });
      totalSynced++;

      await recordTrackingEvent(upserted.id, posting);

      if (isSolo && soloFee > 0 && !upserted.soloFeeBilledAt && shop.user.account) {
        const account = shop.user.account;
        const charged = await prisma.$transaction(async (tx) => {
          const claimed = await tx.order.updateMany({
            where: { id: upserted.id, soloFeeBilledAt: null },
            data: { soloFee, soloFeeBilledAt: new Date() },
          });
          if (claimed.count === 0) return 0;

          const debited = await tx.userAccount.updateMany({
            where: { id: account.id, balance: { gte: soloFee } },
            data: { balance: { decrement: soloFee } },
          });
          if (debited.count === 0) {
            throw new Error(`SOLO_BALANCE_DEPLETED:${shop.userId}`);
          }
          const acct = await tx.userAccount.findUnique({ where: { id: account.id } });
          await tx.transaction.create({
            data: {
              accountId: account.id,
              type: 'consume',
              amount: -soloFee,
              balanceAfter: acct ? acct.balance : 0,
              orderId: upserted.id,
              module: 'solo_fee',
              description: `SoloSeller 服务费 - 订单 ${postingNum}`,
            },
          });
          return soloFee;
        }).catch(async (err: any) => {
          if (String(err?.message || '').startsWith('SOLO_BALANCE_DEPLETED:')) {
            await createNotification(shop.userId, {
              type: 'balance_warning',
              title: '余额不足，订单同步已暂停',
              content: `同步期间余额不足以扣除单笔服务费 ¥${soloFee.toFixed(2)}，已暂停后续扣费。请充值后重新同步。`,
              link: '/finance',
            }).catch(() => {});
            throw new UnrecoverableError(`SoloSeller ${shop.userId} balance insufficient for soloFee ${soloFee}, sync paused`);
          }
          throw err;
        });
        soloFeeTotal += charged;
      }
    };

    // 按 order_id 分组：不同订单可并发落库，同一 order_id 的拆包严格串行选键写入避免并发竞态覆盖
    const groupsByOrderId = new Map<string, OzonPosting[]>();
    for (const posting of postings) {
      const k = String(posting.order_id);
      const bucket = groupsByOrderId.get(k);
      if (bucket) bucket.push(posting);
      else groupsByOrderId.set(k, [posting]);
    }
    const groups = [...groupsByOrderId.values()];
    const concurrency = isSolo && soloFee > 0 ? 1 : ORDER_UPSERT_CONCURRENCY;
    await mapWithConcurrency(groups, concurrency, async (group) => {
      for (const posting of group) {
        await persistPosting(posting);
      }
    });
  };

  // Webhook 单笔快路径：携带具体 posting_number 时直接单笔拉取落库（<200ms），失败自动降级增量窗口
  let handledByFastPath = false;
  if (postingNumber) {
    try {
      const single = await client.getPostingByNumber(postingNumber);
      if (single && single.order_id && Array.isArray(single.products)) {
        await processPage([single]);
        handledByFastPath = true;
      }
    } catch (err: any) {
      console.warn(`[OrderSync] Single-posting fast path failed for ${postingNumber}, falling back to incremental window:`, err?.message);
    }
  }

  if (!handledByFastPath) {
    for await (const postings of iterateOzonPostingPages(client, since, toDate)) {
      await processPage(postings);
      await sleep(150);
    }
  }

  await prisma.shop.update({
    where: { id: shopId },
    data: { lastSyncAt: new Date() },
  });

  return { totalSynced, soloFeeTotal };
}

export function startOrderSyncWorker() {
  if (redisDisabled) return null;
  const worker = new Worker(
    QUEUE_NAME,
    async (job) => {
      const { shopId, since, syncJobId, postingNumber } = job.data;
      const shop = await prisma.shop.findUnique({
        where: { id: shopId },
        include: { user: { include: { account: true } } },
      });
      if (!shop || shop.status !== 'ACTIVE') {
        throw new Error(`Shop ${shopId} not found or inactive`);
      }
      const runId = syncJobId || await createPendingSyncJob(shopId, since, {});
      if (!await startPlatformSyncRun(runId, shopId, 'ORDER_PULL')) return { skipped: true };
      let result;
      try {
        result = await syncOrdersCore(shopId, since, shop, postingNumber);
      } catch (err: any) {
        if (isPermanentShopCredentialError(err?.message)) {
          throw new UnrecoverableError(String(err.message));
        }
        throw err;
      }
      await prisma.syncJob.update({
        where: { id: runId },
        data: { status: 'SUCCESS', finishedAt: new Date(), result },
      });
      return result;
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
          where: { shopId: job.data.shopId, type: 'ORDER_PULL', status: 'RUNNING' },
          data: { status: 'FAILED', finishedAt: new Date(), errorMessage: err.message },
        });
      }
    }
    console.error(`[OrderSync] Job ${job?.id} failed:`, err.message);
  });

  worker.on('completed', (job, result) => {
    console.log(`[OrderSync] Job ${job.id} completed:`, result);
  });

  registerWorker(worker);
  return worker;
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function recordTrackingEvent(orderId: string, posting: OzonPosting) {
  const sub = posting.substatus;
  if (!sub) return;
  const meta = describeSubstatus(sub);
  const occurredAt = resolveOzonTrackingEventTime(posting);

  try {
    await prisma.orderTrackingEvent.upsert({
      where: { orderId_substatus: { orderId, substatus: sub } },
      create: {
        orderId,
        substatus: sub,
        statusText: meta.text,
        source: 'ozon',
        occurredAt,
      },
      update: { statusText: meta.text, ...(meta.phase === 'created' && posting.in_process_at ? { occurredAt } : {}) },
    });
  } catch (e: any) {
    console.warn(`[OrderSync] tracking event upsert failed for ${orderId}:`, e.message);
  }
}

/** 整页所有订单的商品主图一次批量预取（2 次 DB 查询替代逐单 2×N 次 N+1 查询）。 */
async function prefetchPageProductImages(
  shopId: string,
  postings: OzonPosting[],
): Promise<{ offerMap: Map<string, string>; skuMap: Map<string, string> }> {
  const offerSet = new Set<string>();
  const skuSet = new Set<string>();
  for (const posting of postings) {
    for (const p of posting.products || []) {
      if (p.offer_id) offerSet.add(p.offer_id);
      if (p.sku) skuSet.add(String(p.sku));
    }
  }
  const offerIds = Array.from(offerSet);
  const skus = Array.from(skuSet);
  const [byOffer, bySku] = await Promise.all([
    offerIds.length
      ? prisma.product.findMany({
          where: { shopId, offerId: { in: offerIds } },
          select: { offerId: true, images: true },
        })
      : Promise.resolve([]),
    skus.length
      ? prisma.product.findMany({
          where: { shopId, sku: { in: skus } },
          select: { sku: true, images: true },
        })
      : Promise.resolve([]),
  ]);

  const offerMap = new Map<string, string>();
  for (const p of byOffer) {
    const url = pickFirstImage(p.images);
    if (p.offerId && url) offerMap.set(p.offerId, url);
  }
  const skuMap = new Map<string, string>();
  for (const p of bySku) {
    const url = pickFirstImage(p.images);
    if (p.sku && url) skuMap.set(p.sku, url);
  }
  return { offerMap, skuMap };
}

function attachImagesFromMaps(
  products: { sku: number; name: string; quantity: number; offer_id: string; price: string }[],
  offerMap: Map<string, string>,
  skuMap: Map<string, string>,
) {
  return products.map((p) => {
    const image = offerMap.get(p.offer_id) || skuMap.get(String(p.sku)) || null;
    return image ? { ...p, image } : p;
  });
}

function pickFirstImage(raw: unknown): string | null {
  if (Array.isArray(raw)) {
    const first = raw.find((x) => typeof x === 'string' && x.trim());
    return typeof first === 'string' ? first : null;
  }
  if (raw && typeof raw === 'object') {
    const arr = (raw as any).images || (raw as any).primary_image;
    if (Array.isArray(arr)) {
      const first = arr.find((x) => typeof x === 'string' && x.trim());
      return typeof first === 'string' ? first : null;
    }
  }
  return null;
}

function buildSyncPayload(since: string, options: OrderSyncJobOptions): Record<string, unknown> {
  const payload: Record<string, unknown> = { since };
  if (options.trigger) payload.trigger = options.trigger;
  if (options.eventType) payload.eventType = options.eventType;
  if (options.eventKey) payload.eventKey = options.eventKey;
  if (options.payload && Object.keys(options.payload).length) payload.notification = options.payload;
  return payload;
}

async function createPendingSyncJob(shopId: string, since: string, options: OrderSyncJobOptions): Promise<string> {
  const syncJob = await prisma.syncJob.create({
    data: {
      shopId,
      type: 'ORDER_PULL',
      status: 'PENDING',
      payload: buildSyncPayload(since, options) as any,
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
