import { prisma } from '../../lib/prisma.js';
import { decrypt } from '../../lib/crypto.js';
import { OzonClient, type OzonImportInfo, type OzonProductInfo } from '../../services/ozon-client.js';
import { getListingTaskRefreshSettings } from '../../services/listing-task-refresh.js';
import { collectOzonImportReviewIssues, summarizeOzonImportItems } from '../../services/ozon-import-status.js';
import { resolveImageUrls } from '../../services/ozon-image-resolver.js';
import { resolveOzonProductImages } from '../../services/product-sync-metadata.js';
import { planFallbackPictureUploads, recordPictureUploadDiagnostic } from '../collect/publish-media-helpers.js';
import {
  BROWSER_ONE_CLICK_STAGE_STALE_MS,
  objectRecord,
  uniqueStrings,
} from './browser-one-click-helpers.js';

const OZON_MARKING_CODE_REQUIRED_ATTR_ID = 23536;

export function importErrorMessage(error: unknown): string {
  const anyError = error as any;
  const code = String(anyError?.code || anyError?.cause?.code || '').trim();
  const message = String(anyError?.message || error || '未知错误').trim();
  return code && !message.includes(code) ? `${message} (${code})` : message;
}

export interface RefreshListingProductPushJobOptions {
  ozonApiTimeoutMs?: number;
}

function positiveInt(value: unknown, fallback: number): number {
  const num = Number(value);
  return Number.isFinite(num) && num > 0 ? Math.floor(num) : fallback;
}

async function resolveListingOzonApiTimeoutMs(options: RefreshListingProductPushJobOptions): Promise<number> {
  const explicit = positiveInt(options.ozonApiTimeoutMs, 0);
  if (explicit > 0) return explicit;
  const settings = await getListingTaskRefreshSettings();
  return positiveInt(settings.ozonApiTimeoutMs, 20000);
}

export function extractListingOfferIds(payload: unknown): string[] {
  const data = objectRecord(payload);
  const fromOfferIds = Array.isArray(data.offerIds) ? data.offerIds : [];
  const fromItems = Array.isArray(data.items)
    ? data.items.map((item: any) => item?.offer_id || item?.offerId)
    : [];
  const fromImages = data.offerImageLists && typeof data.offerImageLists === 'object' && !Array.isArray(data.offerImageLists)
    ? Object.keys(data.offerImageLists)
    : [];
  return uniqueStrings([...fromOfferIds, ...fromItems, ...fromImages]);
}

function isOzonMarkingCodeAutoCorrectedError(error: unknown): boolean {
  const row = objectRecord(error);
  const code = String(row.code || '').trim().toLowerCase();
  if (code !== 'marking_auto_corrected') return false;
  const attributeId = Number(row.attribute_id || row.attributeId || 0);
  return attributeId === OZON_MARKING_CODE_REQUIRED_ATTR_ID;
}

export function buildOzonMarkingCodeRepairItems(
  importItems: Array<{ offer_id?: unknown; errors?: unknown[] }> | null | undefined,
  alreadySubmittedOfferIds: unknown[] = [],
): Array<{ offer_id: string; attributes: { id: number; values: { value: string }[] }[] }> {
  const skipped = new Set(uniqueStrings(alreadySubmittedOfferIds));
  const seen = new Set<string>();
  const out: Array<{ offer_id: string; attributes: { id: number; values: { value: string }[] }[] }> = [];
  for (const item of Array.isArray(importItems) ? importItems : []) {
    const offerId = String(item?.offer_id || '').trim();
    if (!offerId || skipped.has(offerId) || seen.has(offerId)) continue;
    const errors = Array.isArray(item?.errors) ? item.errors : [];
    if (!errors.some(isOzonMarkingCodeAutoCorrectedError)) continue;
    seen.add(offerId);
    out.push({
      offer_id: offerId,
      attributes: [{
        id: OZON_MARKING_CODE_REQUIRED_ATTR_ID,
        values: [{ value: 'false' }],
      }],
    });
  }
  return out;
}

export function buildImportInfoFromProductInfoFallback(payload: unknown, products: OzonProductInfo[]): OzonImportInfo | null {
  const offerIds = extractListingOfferIds(payload);
  if (!offerIds.length) return null;

  const productByOfferId = new Map<string, OzonProductInfo>();
  for (const product of products || []) {
    const offerId = String((product as any)?.offer_id || '').trim();
    if (offerId) productByOfferId.set(offerId, product);
  }

  const items = offerIds.map((offerId) => {
    const product = productByOfferId.get(offerId);
    const productId = Number((product as any)?.id || (product as any)?.product_id || 0);
    return {
      offer_id: offerId,
      product_id: Number.isFinite(productId) ? productId : 0,
      status: productId > 0 ? 'imported' : 'pending',
      errors: [],
    };
  });

  return { total: items.length, items };
}

async function getImportInfoWithProductFallback(client: OzonClient, taskId: number, payload: unknown): Promise<{
  info: OzonImportInfo | null;
  source: 'import-info' | 'product-info-fallback' | 'unavailable';
  errorMessage: string | null;
}> {
  try {
    return { info: await client.getImportInfo(taskId), source: 'import-info', errorMessage: null };
  } catch (error) {
    const errorMessage = importErrorMessage(error);
    const offerIds = extractListingOfferIds(payload);
    if (!offerIds.length) return { info: null, source: 'unavailable', errorMessage };

    try {
      const products = await client.getProductInfoByOfferId(offerIds);
      const fallbackInfo = buildImportInfoFromProductInfoFallback(payload, products);
      return { info: fallbackInfo, source: 'product-info-fallback', errorMessage };
    } catch (fallbackError) {
      return {
        info: null,
        source: 'unavailable',
        errorMessage: `${errorMessage}; offer_id 兜底查询也失败: ${importErrorMessage(fallbackError)}`,
      };
    }
  }
}

function isBrowserOneClickStageStale(data: Record<string, any>): boolean {
  const stage = String(data.stage || '').trim();
  if (!['preparing_browser_data', 'collecting', 'collected', 'watermarking', 'watermarked', 'publishing'].includes(stage)) return false;
  const updatedAt = new Date(String(data.updatedAt || data.submittedAt || ''));
  if (!Number.isFinite(updatedAt.getTime())) return false;
  return Date.now() - updatedAt.getTime() > BROWSER_ONE_CLICK_STAGE_STALE_MS;
}

export function missingTaskIdMessage(payload: unknown): string {
  const data = objectRecord(payload);
  if (data.source === 'browser-one-click-listing') {
    const stage = String(data.stage || '').trim();
    if (isBrowserOneClickStageStale(data)) return 'ERP 后台队列执行可能已中断；请稍后刷新队列状态，确认未重复上架后再重新提交';
    if (stage === 'collecting') return 'ERP 后台队列正在写入临时采集商品，请稍后刷新';
    if (stage === 'preparing_browser_data') return '浏览器扩展正在补全商品数据，完成后会自动进入 ERP 后台队列';
    if (stage === 'collected') return 'ERP 后台队列已写入临时采集商品，正在准备打水印/提交上架';
    if (stage === 'watermarking') return 'ERP 后台队列正在打水印，请稍后刷新';
    if (stage === 'watermarked') return 'ERP 后台队列已完成打水印，正在提交到 Ozon';
    if (stage === 'publishing') return 'ERP 后台队列正在提交到 Ozon，请稍后刷新';
    if (stage === 'collect_failed') return 'ERP 后台队列写入临时采集商品失败，请重新提交';
    if (stage === 'watermark_failed') return 'ERP 后台队列打水印失败，请检查水印模板后重新提交';
    if (stage === 'publish_failed') return '提交到 Ozon 失败，请查看错误信息后重新提交';
    return '任务还未进入 Ozon 提交阶段，请稍后刷新；如果长期停留，说明 ERP 后台队列执行中断，请重新提交';
  }
  return '任务缺少 taskId';
}

export function buildDirectImportBySkuTitle(input: { title?: string; sku: number }): string {
  const title = String(input.title || '').trim();
  return title ? title.slice(0, 500) : `Ozon SKU ${input.sku}`;
}

export function buildDirectImportBySkuPrice(input: { price?: number; oldPrice?: number }): { price: string; oldPrice: string } {
  const price = Number.isFinite(input.price) && Number(input.price) > 0 ? Number(input.price) : 100;
  const oldPrice = Number.isFinite(input.oldPrice) && Number(input.oldPrice) >= price
    ? Number(input.oldPrice)
    : Math.ceil(price * 1.2);
  return {
    price: String(Math.round(price * 100) / 100),
    oldPrice: String(Math.round(oldPrice * 100) / 100),
  };
}

export function isPictureUploadRepairJob(payload: Record<string, any>): boolean {
  if (payload.source === 'collect-publish-fallback' || payload.mode === 'follow-by-sku') return true;
  if (payload.source !== 'collect-publish') return false;
  const offerImageLists = payload.offerImageLists && typeof payload.offerImageLists === 'object' && !Array.isArray(payload.offerImageLists)
    ? payload.offerImageLists as Record<string, unknown>
    : {};
  const offerImages = payload.offerImages && typeof payload.offerImages === 'object' && !Array.isArray(payload.offerImages)
    ? payload.offerImages as Record<string, unknown>
    : {};
  return Object.keys(offerImageLists).length > 0 || Object.keys(offerImages).length > 0;
}

function mergePictureUploadDiagnostics(existingInput: unknown, next: any[]): any[] {
  const existing = Array.isArray(existingInput) ? existingInput as any[] : [];
  if (!next.length) return existing;
  const nextOfferIds = new Set(next.map((entry) => String(entry?.offerId || '')).filter(Boolean));
  return [
    ...existing.filter((entry) => !nextOfferIds.has(String(entry?.offerId || ''))),
    ...next,
  ];
}

function summarizePictureUploadDiagnostics(diagnosticsInput: unknown, pendingCount: number): {
  status: 'pending' | 'success' | 'failed' | 'partial_pending' | 'partial_failed';
  failedCount: number;
  skippedCount: number;
  pendingCount: number;
  errorMessage: string | null;
} {
  const diagnostics = Array.isArray(diagnosticsInput) ? diagnosticsInput as any[] : [];
  const failedCount = diagnostics.filter((entry) => entry?.status === 'failed').length;
  const skippedCount = diagnostics.filter((entry) => entry?.status === 'skipped').length;
  const blockedCount = failedCount + skippedCount;
  if (pendingCount > 0) {
    return {
      status: blockedCount > 0 ? 'partial_pending' : 'pending',
      failedCount,
      skippedCount,
      pendingCount,
      errorMessage: blockedCount > 0
        ? `图片补传进行中：已阻塞 ${blockedCount} 个，待补传 ${pendingCount} 个`
        : `图片补传等待 OZON 生成 product_id：剩余 ${pendingCount} 个`,
    };
  }
  if (failedCount || skippedCount) {
    return {
      status: 'partial_failed',
      failedCount,
      skippedCount,
      pendingCount,
      errorMessage: `图片补传未完成：失败 ${failedCount} 个，缺图 ${skippedCount} 个`,
    };
  }
  return {
    status: 'success',
    failedCount,
    skippedCount,
    pendingCount,
    errorMessage: null,
  };
}

type PictureActivationClient = Pick<OzonClient, 'getProductInfoList' | 'getProductInfoAttributes'>;

function getImportProductRefs(importItems: any[]): Array<{ productId: string; offerId: string }> {
  const seen = new Set<string>();
  const refs: Array<{ productId: string; offerId: string }> = [];
  for (const item of importItems) {
    const productId = String(item?.product_id || item?.productId || '').trim();
    if (!productId || seen.has(productId)) continue;
    seen.add(productId);
    refs.push({
      productId,
      offerId: String(item?.offer_id || item?.offerId || '').trim(),
    });
  }
  return refs;
}

export async function findPictureActivationPendingItems(
  client: PictureActivationClient,
  shopId: string,
  importItems: any[],
): Promise<any[]> {
  const refs = getImportProductRefs(importItems);
  const productIds = importItems
    .map((item) => String(item?.product_id || item?.productId || '').trim())
    .filter(Boolean);
  if (!productIds.length) return [];

  const numericProductIds = refs
    .map((ref) => Number(ref.productId))
    .filter((productId) => Number.isFinite(productId) && productId > 0);

  if (numericProductIds.length) {
    try {
      const liveDetails = await client.getProductInfoList(numericProductIds);
      const attributesByProductId = new Map<string, any>();
      try {
        const attributes = await client.getProductInfoAttributes({
          product_id: numericProductIds.map(String),
          limit: Math.min(numericProductIds.length, 100),
        });
        for (const item of attributes) attributesByProductId.set(String(item.id), item);
      } catch {
        // Product info already carries primary_image/images; attributes are only an extra source.
      }
      const detailsByProductId = new Map(liveDetails.map((item) => [String(item.id), item]));
      return refs
        .map((ref) => {
          const info = detailsByProductId.get(ref.productId);
          const images = info ? resolveOzonProductImages(info, attributesByProductId.get(ref.productId)) : [];
          if (images.length > 0) return null;
          return {
            offerId: ref.offerId || String(info?.offer_id || '').trim(),
            productId: ref.productId,
            reason: 'Ozon 商品详情暂未返回图片',
          };
        })
        .filter(Boolean);
    } catch {
      // Fall back to the last local sync snapshot if Ozon detail lookup is temporarily unavailable.
    }
  }

  const products = await prisma.product.findMany({
    where: {
      shopId,
      platformProductId: { in: productIds },
    },
    select: {
      platformProductId: true,
      offerId: true,
      images: true,
    },
  });
  const byProductId = new Map(products.map((product) => [String(product.platformProductId), product]));

  return importItems
    .map((item) => {
      const productId = String(item?.product_id || item?.productId || '').trim();
      if (!productId) return null;
      const product = byProductId.get(productId);
      if (!product) return null;
      const images = Array.isArray(product.images) ? product.images : [];
      if (images.length > 0) return null;
      return {
        offerId: String(item?.offer_id || item?.offerId || product.offerId || '').trim(),
        productId,
        reason: 'Ozon 商品详情暂未返回图片',
      };
    })
    .filter(Boolean);
}

export async function refreshListingProductPushJob(
  id: string,
  userId?: string,
  options: RefreshListingProductPushJobOptions = {},
): Promise<{
  code: 1 | 0;
  msg: string;
  statusCode?: number;
  data?: {
    id: string;
    status: string;
    finishedAt: Date | null;
    payload: unknown;
  };
}> {
  const job = await prisma.syncJob.findFirst({
    where: { id, type: 'PRODUCT_PUSH' },
    include: { shop: true },
  });
  if (!job || (userId && job.shop.userId !== userId)) {
    return { code: 0, msg: '任务不存在', statusCode: 404 };
  }

  const taskId = (job.payload as any)?.taskId;
  if (!taskId) {
    return { code: 0, msg: missingTaskIdMessage(job.payload) };
  }

  const payload = (job.payload && typeof job.payload === 'object' && !Array.isArray(job.payload))
    ? job.payload as Record<string, any>
    : {};
  const ozonApiTimeoutMs = await resolveListingOzonApiTimeoutMs(options);
  const client = new OzonClient({
    clientId: job.shop.clientId!,
    apiKey: decrypt(job.shop.apiKeyEncrypted),
    maxRetries: 0,
    timeoutMs: ozonApiTimeoutMs,
  });

  try {
    const importLookup = await getImportInfoWithProductFallback(client, Number(taskId), payload);
    const checkedAt = new Date().toISOString();
    if (!importLookup.info) {
      const updated = await prisma.syncJob.update({
        where: { id: job.id },
        data: {
          status: job.status,
          payload: {
            ...payload,
            ozonImportInfoSource: importLookup.source,
            lastImportInfoError: importLookup.errorMessage,
            lastImportInfoCheckedAt: checkedAt,
          },
        },
      });
      return {
        code: 1,
        msg: 'Ozon import 状态暂时无法读取，任务继续等待自动重试',
        data: {
          id: updated.id,
          status: updated.status,
          finishedAt: updated.finishedAt,
          payload: updated.payload,
        },
      };
    }

    const info = importLookup.info;
    const { total, failed, allDone } = summarizeOzonImportItems(info.items);
    const reviewIssues = collectOzonImportReviewIssues(info.items || []);
    const reviewIssueMessage = reviewIssues[0]?.messages?.[0] || null;
    let nextPayload: Record<string, any> = {
      ...payload,
      itemCount: total,
      failedCount: failed,
      items: info.items,
      ozonReviewStatus: reviewIssues.length ? 'needs_correction' : 'ok',
      ozonReviewIssueCount: reviewIssues.length,
      ozonReviewIssues: reviewIssues.length ? reviewIssues : null,
      ozonImportInfoSource: importLookup.source,
      lastImportInfoError: importLookup.errorMessage,
      lastImportInfoCheckedAt: checkedAt,
    };
    let pictureErrorMessage: string | null = null;

    if (importLookup.source === 'import-info') {
      const previousRepair = objectRecord(payload.ozonMarkingCodeRepair);
      const alreadySubmittedOfferIds = String(previousRepair.status || '') === 'submitted'
        ? (Array.isArray(previousRepair.offerIds) ? previousRepair.offerIds : [])
        : [];
      const markingRepairItems = buildOzonMarkingCodeRepairItems(info.items, alreadySubmittedOfferIds);
      if (markingRepairItems.length) {
        try {
          const repairResult = await client.updateProductAttributes(markingRepairItems);
          nextPayload = {
            ...nextPayload,
            ozonMarkingCodeRepair: {
              status: 'submitted',
              offerIds: markingRepairItems.map((item) => item.offer_id),
              taskId: Number((repairResult as any)?.result?.task_id) || null,
              updatedAt: checkedAt,
            },
          };
        } catch (error: any) {
          nextPayload = {
            ...nextPayload,
            ozonMarkingCodeRepair: {
              status: 'failed',
              offerIds: markingRepairItems.map((item) => item.offer_id),
              error: String(error?.message || error || 'unknown').slice(0, 300),
              updatedAt: checkedAt,
            },
          };
        }
      }
    }

    if (isPictureUploadRepairJob(payload)) {
      const traces = Array.isArray(payload.variantTrace) ? payload.variantTrace as any[] : [];
      const sourceItemIds = Array.from(new Set(
        traces
          .map((trace) => String(trace?.sourceItemId || '').trim())
          .filter(Boolean),
      ));
      const sourceItems = sourceItemIds.length
        ? await prisma.supplyGoods.findMany({
          where: {
            id: { in: sourceItemIds },
            userId: job.shop.userId,
          },
        })
        : [];
      const plan = planFallbackPictureUploads(payload, info.items, sourceItems);
      const pictureDiagnostics: any[] = [];

      for (const skipped of plan.skipped) {
        recordPictureUploadDiagnostic(pictureDiagnostics, {
          offerId: skipped.offerId,
          productId: skipped.productId,
          status: 'skipped',
          rawImages: skipped.rawImages,
          message: skipped.message,
        });
      }

      for (const operation of plan.operations) {
        try {
          const resolvedImages = await resolveImageUrls(operation.rawImages, job.shopId, job.shop.userId);
          const pictureTask = await client.importProductPictures({ offer_id: operation.offerId, images: resolvedImages });
          await client.waitForImportTask(pictureTask.task_id);
          recordPictureUploadDiagnostic(pictureDiagnostics, {
            offerId: operation.offerId,
            productId: operation.productId,
            status: 'uploaded',
            rawImages: operation.rawImages,
            resolvedImages,
          });
        } catch (e: any) {
          recordPictureUploadDiagnostic(pictureDiagnostics, {
            offerId: operation.offerId,
            productId: operation.productId,
            status: 'failed',
            rawImages: operation.rawImages,
            error: e,
          });
        }
      }

      const mergedDiagnostics = mergePictureUploadDiagnostics(payload.pictureUploads, pictureDiagnostics);
      const pictureSummary = summarizePictureUploadDiagnostics(mergedDiagnostics, plan.pendingCount);
      pictureErrorMessage = pictureSummary.errorMessage;
      nextPayload = {
        ...nextPayload,
        offerImageLists: Object.keys(plan.offerImageLists).length ? plan.offerImageLists : payload.offerImageLists ?? null,
        pictureUploads: mergedDiagnostics.length ? mergedDiagnostics : null,
        pictureUploadStatus: pictureSummary.status,
        pictureUploadFailedCount: pictureSummary.failedCount,
        pictureUploadSkippedCount: pictureSummary.skippedCount,
        pictureUploadPendingCount: pictureSummary.pendingCount,
        pictureUploadError: pictureSummary.errorMessage,
      };
    }

    const pictureStatus = String(nextPayload.pictureUploadStatus || '').toLowerCase();
    const canCheckPictureActivation = allDone
      && failed < total
      && pictureStatus !== 'failed'
      && pictureStatus !== 'partial_failed'
      && pictureStatus !== 'pending';
    if (canCheckPictureActivation) {
      const pendingActivation = await findPictureActivationPendingItems(client, job.shopId, info.items || []);
      nextPayload = {
        ...nextPayload,
        pictureActivationPendingCount: pendingActivation.length,
        pictureActivationPending: pendingActivation.length ? pendingActivation : null,
      };
    }

    const newStatus = allDone ? (failed > 0 ? 'FAILED' : 'SUCCESS') : 'RUNNING';
    const finalStatus = pictureErrorMessage
      ? (
        allDone
        && nextPayload.pictureUploadStatus !== 'pending'
        && nextPayload.pictureUploadStatus !== 'partial_pending'
        && (nextPayload.pictureUploadStatus === 'failed' || nextPayload.pictureUploadStatus === 'partial_failed')
          ? 'FAILED'
          : 'RUNNING'
      )
      : newStatus;
    const errorMessage = pictureErrorMessage
      || (reviewIssueMessage ? `Ozon 返回 ${failed} 个商品需更正：${reviewIssueMessage}` : null)
      || (failed > 0 ? `${failed} 个商品上架失败` : null);

    const updated = await prisma.syncJob.update({
      where: { id: job.id },
      data: {
        status: finalStatus,
        finishedAt: allDone && finalStatus !== 'RUNNING' ? new Date() : null,
        payload: nextPayload,
        errorMessage,
      },
    });

    return {
      code: 1,
      msg: 'ok',
      data: {
        id: updated.id,
        status: updated.status,
        finishedAt: updated.finishedAt,
        payload: updated.payload,
      },
    };
  } catch (e: any) {
    return { code: 0, msg: `刷新失败: ${e.message}` };
  }
}
