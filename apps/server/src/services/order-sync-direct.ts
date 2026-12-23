import { prisma } from '../lib/prisma.js';
import { decrypt } from '../lib/crypto.js';
import { OzonClient } from './ozon-client.js';
import { describeSubstatus, resolveOzonTrackingEventTime } from '../lib/ozon-substatus.js';
import { iterateOzonPostingPages, calculateOzonOrderTotalRub } from './ozon-order-sync-contract.js';
import { mapWithConcurrency } from './ozon-sync-performance.js';
import { matchCatalogDistributionForPosting } from './platform-catalog.js';

export interface DirectSyncResult {
  created: number;
  updated: number;
}

export class DirectSyncError extends Error {
  constructor(message: string, public readonly partial: DirectSyncResult) {
    super(message);
  }
}

function pickFirstImageUrl(raw: unknown): string | null {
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

async function fetchOfferImages(
  shopId: string,
  client: OzonClient,
  postings: Array<{ products: Array<{ offer_id: string }> }>,
): Promise<Map<string, string>> {
  const imageMap = new Map<string, string>();
  const allOfferIds = [...new Set(postings.flatMap((p) => p.products.map((prod) => prod.offer_id)).filter(Boolean))];
  if (!allOfferIds.length) return imageMap;

  // 先查本地商品表（毫秒级），仅对本地缺失的 offer_id 回源调用 Ozon API
  const localProducts = await prisma.product.findMany({
    where: { shopId, offerId: { in: allOfferIds } },
    select: { offerId: true, images: true },
  });
  for (const lp of localProducts) {
    const img = pickFirstImageUrl(lp.images);
    if (lp.offerId && img) imageMap.set(lp.offerId, img);
  }

  const missingOfferIds = allOfferIds.filter((id) => !imageMap.has(id));
  if (!missingOfferIds.length) return imageMap;

  try {
    const batchSize = 100;
    for (let i = 0; i < missingOfferIds.length; i += batchSize) {
      const batch = missingOfferIds.slice(i, i + batchSize);
      const infos = await client.getProductInfoByOfferId(batch);
      for (const info of infos) {
        const img = info.primary_image || info.images?.[0];
        if (img) imageMap.set(info.offer_id, img);
      }
    }
  } catch {
    // non-critical: proceed without images
  }
  return imageMap;
}


function pickShippingInfo(posting: any): any {
  if (!posting.customer?.address && !posting.delivery_method) return undefined;
  return {
    ...(posting.customer?.address || {}),
    deliveryMethod: posting.delivery_method?.name,
    warehouse: posting.delivery_method?.warehouse,
    tplProvider: posting.delivery_method?.tpl_provider,
  };
}

async function recordTrackingEvent(orderId: string, posting: any): Promise<void> {
  if (!posting.substatus) return;
  const meta = describeSubstatus(posting.substatus);
  const occurredAt = resolveOzonTrackingEventTime(posting);
  try {
    await prisma.orderTrackingEvent.upsert({
      where: { orderId_substatus: { orderId, substatus: posting.substatus } },
      create: { orderId, substatus: posting.substatus, statusText: meta.text, source: 'ozon', occurredAt },
      update: { statusText: meta.text, ...(meta.phase === 'created' && posting.in_process_at ? { occurredAt } : {}) },
    });
  } catch {
    // non-critical
  }
}

export async function syncOrdersDirect(
  shopId: string,
  userId: string,
  since?: string,
): Promise<DirectSyncResult> {
  const shop = await prisma.shop.findFirst({ where: { id: shopId, userId } });
  if (!shop) throw new Error('店铺不存在');
  if (shop.status !== 'ACTIVE') throw new Error('店铺状态异常，请先测试连接');

  if (shop.platform === 'YANDEX') {
    const { syncYandexOrders } = await import('./yandex-order-sync.js');
    return syncYandexOrders(shop, since);
  }
  if (shop.platform !== 'OZON') throw new Error('该平台尚未接入订单同步');

  const client = new OzonClient({
    clientId: shop.clientId!,
    apiKey: decrypt(shop.apiKeyEncrypted),
  });

  const requestedSince = since || new Date(Date.now() - 90 * 24 * 3600 * 1000).toISOString();
  const finalTo = new Date().toISOString();
  const rateCache = new Map<string, number>();
  let created = 0;
  let updated = 0;

  try {
    for await (const postings of iterateOzonPostingPages(client, requestedSince, finalTo)) {
      const postingNumbers = [...new Set(
        postings.map((p) => String(p.posting_number || '').trim() || String(p.order_id)),
      )];
      const [imageMap, existingRows] = await Promise.all([
        fetchOfferImages(shop.id, client, postings),
        prisma.order.findMany({
          where: { shopId: shop.id, postingNumber: { in: postingNumbers } },
          select: { postingNumber: true },
        }),
      ]);
      const existingSet = new Set(existingRows.map((r) => r.postingNumber));
      const seenInPage = new Set<string>();

      await mapWithConcurrency(postings, 8, async (posting) => {
        const itemsWithImages = posting.products.map((p) => ({
          ...p,
          image: imageMap.get(p.offer_id) || null,
        }));

        const intlTracking = posting.tracking_number || null;
        const orderDate = posting.in_process_at ? new Date(posting.in_process_at) : new Date();
        const totalAmount = await calculateOzonOrderTotalRub(posting.products, orderDate, rateCache);
        const shippingInfo = pickShippingInfo(posting);
        const pid = String(posting.order_id);
        const postingNum = String(posting.posting_number || '').trim() || pid;
        const catalogAttribution = await matchCatalogDistributionForPosting(prisma, shop.id, posting.products).catch(() => null);

        const upserted = await prisma.order.upsert({
          where: { shopId_postingNumber: { shopId: shop.id, postingNumber: postingNum } },
          create: {
            shopId: shop.id,
            platformOrderId: pid,
            postingNumber: postingNum,
            status: posting.status,
            subStatus: posting.substatus || null,
            trackingNumber: intlTracking,
            internationalTrackingNumber: intlTracking,
            items: itemsWithImages,
            totalAmount,
            currency: 'RUB',
            ...(catalogAttribution ? catalogAttribution : {}),
            buyerInfo: posting.addressee ? { name: posting.addressee.name, phone: posting.addressee.phone } : undefined,
            shippingInfo,
            inProcessAt: posting.in_process_at ? new Date(posting.in_process_at) : null,
            shipmentDate: posting.shipment_date ? new Date(posting.shipment_date) : null,
            deliveringDate: posting.delivering_date ? new Date(posting.delivering_date) : null,
            deliveredAt: posting.delivered_at ? new Date(posting.delivered_at) : null,
            createdAt: posting.in_process_at ? new Date(posting.in_process_at) : new Date(),
          },
          update: {
            platformOrderId: pid,
            status: posting.status,
            subStatus: posting.substatus || null,
            trackingNumber: intlTracking ?? undefined,
            internationalTrackingNumber: intlTracking ?? undefined,
            items: itemsWithImages,
            totalAmount,
            buyerInfo: posting.addressee ? { name: posting.addressee.name, phone: posting.addressee.phone } : undefined,
            shippingInfo,
            inProcessAt: posting.in_process_at ? new Date(posting.in_process_at) : null,
            shipmentDate: posting.shipment_date ? new Date(posting.shipment_date) : null,
            deliveringDate: posting.delivering_date ? new Date(posting.delivering_date) : null,
            deliveredAt: posting.delivered_at ? new Date(posting.delivered_at) : null,
            createdAt: posting.in_process_at ? new Date(posting.in_process_at) : undefined,
          },
        });

        await recordTrackingEvent(upserted.id, posting);

        if (existingSet.has(postingNum) || seenInPage.has(postingNum)) updated++;
        else created++;
        seenInPage.add(postingNum);
      });
    }

    await prisma.shop.update({
      where: { id: shop.id },
      data: { lastSyncAt: new Date() },
    });

    return { created, updated };
  } catch (e: any) {
    throw new DirectSyncError(e.message || '未知错误', { created, updated });
  }
}

export function humanizeSyncError(message: string): string {
  if (message.includes('fetch') || message.includes('ECONNREFUSED')) return '网络连接失败，请检查服务器是否能访问 OZON API';
  if (message.includes('401') || message.includes('403')) return 'API 密钥无效或已过期，请重新配置店铺';
  if (message.includes('timeout') || message.includes('ETIMEDOUT')) return '请求超时，请稍后重试';
  return message;
}
