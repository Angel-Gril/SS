import { formatOzonErrorMessage } from 'shared/ozon-error-hints';
import { prisma } from '../../lib/prisma.js';
import { randomOfferIdFrom } from '../../lib/randomize.js';
import { randomSuffix } from '../../lib/util.js';
import {
  containsCjkText,
  hasSuspiciousPublishName,
} from '../../services/collect-title-normalizer.js';
import { isOzonVideoMediaAttributeId } from '../../services/ozon-attributes.js';
import { normalizeOzonPublishImageUrl, resolveImageUrls } from '../../services/ozon-image-resolver.js';
import { ensureApparelThreeByFourImageUrl, isOzonApparelCategory } from '../../services/apparel-aspect-fit.js';
import { isLikelyNonImageMediaUrl } from '../../services/ozon-image-sanitizer.js';
import { buildOzonVideoMediaAttributesFromSourceVideos } from '../../services/ozon-rich-content.js';
import { metadataRecord } from './category-helpers.js';
import { resolvePublishName } from './ozon-attribute-helpers.js';
import { findVariantAttributeConflicts } from './variant-sanitize.js';

const OZON_MAX_PUBLISH_IMAGES = 30;
const WATERMARK_ITEM_CONCURRENCY = 3;

export function normalizePublishImageList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of value) {
    let image = String(raw || '').trim();
    if (!image) continue;
    if (isLikelyNonImageMediaUrl(image)) continue;
    if (/^(https?:)?\/\//i.test(image)) {
      try {
        image = normalizeOzonPublishImageUrl(image);
      } catch {
        // Keep the original value so the publish resolver can return the existing validation error.
      }
    }
    if (isLikelyNonImageMediaUrl(image)) continue;
    if (isKnownLowResolutionSourceThumbnail(image)) continue;
    if (seen.has(image)) continue;
    seen.add(image);
    out.push(image);
  }
  return out;
}

function isKnownLowResolutionSourceThumbnail(raw: string): boolean {
  try {
    const url = new URL(raw.startsWith('//') ? `https:${raw}` : raw);
    const path = decodeURIComponent(url.pathname).toLowerCase();
    return /\.(?:220x220|310x310|search|summ)\.(?:jpe?g|png|webp)(?:$|[?#])/i.test(path);
  } catch {
    return /\.(?:220x220|310x310|search|summ)\.(?:jpe?g|png|webp)(?:$|[?#])/i.test(String(raw || '').toLowerCase());
  }
}

export function mergePublishImageLists(...lists: unknown[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const list of lists) {
    for (const image of normalizePublishImageList(list)) {
      if (seen.has(image)) continue;
      seen.add(image);
      out.push(image);
    }
  }
  return out;
}

export function limitOzonPublishImages(images: string[]): string[] {
  return images.slice(0, OZON_MAX_PUBLISH_IMAGES);
}

export function sameStringList(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((value, index) => value === b[index]);
}

export function normalizeWatermarkOutputPaths(paths: string[]): string[] {
  return paths.map((p) => {
    if (p.startsWith('/watermarked/') || p.startsWith('/uploads/')) return p;
    // 兼容历史数据：剥离 http://localhost:port 前缀
    const m = p.match(/^https?:\/\/localhost(?::\d+)?(\/.*)$/);
    if (m) return m[1]!;
    return p;
  });
}

export function positiveInt(value: unknown): number | null {
  const numeric = Number(value);
  return Number.isInteger(numeric) && numeric > 0 ? numeric : null;
}

export function resolveItemPublishCategory(
  item: { metadata?: unknown },
  fallbackCategoryId?: unknown,
  fallbackTypeId?: unknown,
  preferItemCategory = true,
): { categoryId: number; typeId: number } {
  const meta = metadataRecord(item.metadata);
  const itemCategoryId = positiveInt(meta.descriptionCategoryId);
  const itemTypeId = positiveInt(meta.typeId);
  const fallbackCategory = positiveInt(fallbackCategoryId);
  const fallbackType = positiveInt(fallbackTypeId);
  return {
    categoryId: (preferItemCategory ? itemCategoryId : fallbackCategory) ?? itemCategoryId ?? fallbackCategory ?? 0,
    typeId: (preferItemCategory ? itemTypeId : fallbackType) ?? itemTypeId ?? fallbackType ?? 0,
  };
}

export function hasOwnPublishCategory(item: { metadata?: unknown }): boolean {
  const meta = metadataRecord(item.metadata);
  return !!positiveInt(meta.descriptionCategoryId) && !!positiveInt(meta.typeId);
}

export function shouldUseProductImportForPublishItem(
  item: { metadata?: unknown; sourcePlatform?: unknown; sourceProductId?: unknown; sku?: unknown },
  source?: unknown,
): boolean {
  const meta = metadataRecord(item.metadata);
  if (Array.isArray(meta.ozonAttributes) && meta.ozonAttributes.length > 0) return true;
  if (source !== 'source-publish-page') return false;
  const platform = String(item.sourcePlatform || meta.sourcePlatform || '').trim().toLowerCase();
  const sourceProductId = String(item.sourceProductId || meta.sourceProductId || '').trim();
  const hasSourceIdentity = Boolean(
    sourceProductId
      || (platform && platform !== 'ozon')
      || meta.sourceProductProfile
      || meta.sourceStandardAttributes,
  );
  return hasSourceIdentity && hasOwnPublishCategory(item);
}

export function groupPublishItemsByCategory<T extends { description_category_id?: unknown; type_id?: unknown }>(
  items: T[],
): Array<{ categoryId: number; typeId: number; items: T[] }> {
  const groups = new Map<string, { categoryId: number; typeId: number; items: T[] }>();
  for (const item of items) {
    const categoryId = positiveInt(item.description_category_id) ?? 0;
    const typeId = positiveInt(item.type_id) ?? 0;
    const key = `${categoryId}:${typeId}`;
    const group = groups.get(key);
    if (group) group.items.push(item);
    else groups.set(key, { categoryId, typeId, items: [item] });
  }
  return Array.from(groups.values());
}

export function resolveBasePublishImages(
  item: { images?: unknown; metadata?: unknown },
  clonedImages?: unknown,
): string[] {
  const meta = metadataRecord(item.metadata);
  const customOrWatermarked = normalizePublishImageList(meta.watermarkedImages);
  if (customOrWatermarked.length) return limitOzonPublishImages(customOrWatermarked);
  const cloned = normalizePublishImageList(clonedImages);
  if (cloned.length) return limitOzonPublishImages(cloned);
  return limitOzonPublishImages(normalizePublishImageList(item.images));
}

export function resolveVariantPublishImages(
  item: { images?: unknown; metadata?: unknown },
  variant: { images?: unknown; watermarkedImages?: unknown },
  baseImages: string[],
): string[] {
  const variantWatermarkedImages = normalizePublishImageList(variant.watermarkedImages);
  const variantImages = variantWatermarkedImages.length
    ? variantWatermarkedImages
    : normalizePublishImageList(variant.images);
  return limitOzonPublishImages(variantImages.length ? mergePublishImageLists(variantImages, baseImages) : baseImages);
}

function isLocalPublishUploadImage(raw: unknown): boolean {
  const image = String(raw || '').trim();
  if (image.startsWith('/watermarked/') || image.startsWith('/uploads/')) return true;
  return /^https?:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?\/(?:watermarked|uploads)\//i.test(image);
}

export function resolveOriginalBasePublishImages(
  item: { images?: unknown; metadata?: unknown },
  clonedImages?: unknown,
): string[] {
  const cloned = normalizePublishImageList(clonedImages);
  if (cloned.length) return limitOzonPublishImages(cloned);
  return limitOzonPublishImages(normalizePublishImageList(item.images));
}

export function resolveOriginalVariantPublishImages(
  item: { images?: unknown; metadata?: unknown },
  variant: { images?: unknown; watermarkedImages?: unknown },
  baseOriginalImages: string[],
): string[] {
  const variantImages = normalizePublishImageList(variant.images);
  return limitOzonPublishImages(variantImages.length ? mergePublishImageLists(variantImages, baseOriginalImages) : baseOriginalImages);
}

export function shouldFallbackToOriginalPublishImages(rawImagesInput: unknown, fallbackImagesInput: unknown, error: unknown): boolean {
  const rawImages = normalizePublishImageList(rawImagesInput);
  const fallbackImages = normalizePublishImageList(fallbackImagesInput).filter((image) => !isLocalPublishUploadImage(image));
  if (!rawImages.some(isLocalPublishUploadImage) || !fallbackImages.length) return false;
  const message = error && typeof error === 'object' && 'message' in error
    ? String((error as { message?: unknown }).message || '')
    : String(error || '');
  return /OZON CDN|水印图|cookie|company_id|鉴权|未同步|上传连接失败|握手阶段失败|公网暂不可读|OZON 可能下载失败|error=timeout|readiness/i.test(message);
}

export interface UntranslatedDomesticSourceImageWarning {
  id: string;
  sku: string;
  title: string;
  platform: string;
  rawImageCount: number;
}

const DOMESTIC_SOURCE_PLATFORM_RE = /^(?:1688|pdd|pinduoduo|taobao|tmall|xianyu|goofish)$/i;
const DOMESTIC_RAW_IMAGE_HOST_RE = /(?:alicdn\.com|1688\.com|taobaocdn\.com|pddpic\.com|yangkeduo\.com)/i;

export function findUntranslatedDomesticSourceImageItems(
  items: Array<{
    id: string;
    sku?: string | null;
    title?: string | null;
    sourcePlatform?: string | null;
    images?: unknown;
    metadata?: unknown;
  }>,
): UntranslatedDomesticSourceImageWarning[] {
  const warnings: UntranslatedDomesticSourceImageWarning[] = [];
  for (const item of Array.isArray(items) ? items : []) {
    const meta = metadataRecord(item.metadata);
    const platform = String(item.sourcePlatform || meta.sourcePlatform || '').trim().toLowerCase();
    const rawImages = normalizePublishImageList(item.images);
    const hasDomesticHost = rawImages.some((url) => DOMESTIC_RAW_IMAGE_HOST_RE.test(url));
    if (!DOMESTIC_SOURCE_PLATFORM_RE.test(platform) && !hasDomesticHost) continue;

    const watermarkedImages = normalizePublishImageList(meta.watermarkedImages);
    const translatedImages = normalizePublishImageList(meta.aiTranslatedImages || meta.translatedImages);
    const hasProcessedMedia = watermarkedImages.length > 0
      || translatedImages.length > 0
      || meta.watermarkApplied === true
      || meta.aiImageApplied === true
      || meta.chineseWatermarkRemoved === true;
    if (hasProcessedMedia) continue;

    if (rawImages.length > 0) {
      warnings.push({
        id: String(item.id || ''),
        sku: String(item.sku || item.id || ''),
        title: String(item.title || '').slice(0, 80),
        platform: platform || '1688',
        rawImageCount: rawImages.length,
      });
    }
  }
  return warnings;
}

export async function resolvePublishImageUrls(
  rawImages: string[],
  fallbackImages: string[],
  shopId: string,
  userId: string,
  options?: { descriptionCategoryId?: number | string | null; categoryLabel?: string | null; title?: string | null; publicBaseUrl?: string | null },
): Promise<string[]> {
  let effectiveImages = rawImages;
  if (
    isOzonApparelCategory({
      descriptionCategoryId: options?.descriptionCategoryId,
      categoryLabel: options?.categoryLabel,
      title: options?.title,
    })
  ) {
    effectiveImages = await Promise.all(
      rawImages.map((url) =>
        ensureApparelThreeByFourImageUrl(url, options?.publicBaseUrl || '').catch(() => url),
      ),
    );
  }
  try {
    return await resolveImageUrls(effectiveImages, shopId, userId);
  } catch (error) {
    if (!shouldFallbackToOriginalPublishImages(rawImages, fallbackImages, error)) throw error;
    const safeFallbackImages = normalizePublishImageList(fallbackImages).filter((image) => !isLocalPublishUploadImage(image));
    console.warn(`[publish-ozon] watermarked image upload failed, falling back to original images: ${(error as any)?.message || error}`);
    return await resolveImageUrls(safeFallbackImages, shopId, userId);
  }
}

export function setVariantWatermarkedImages(
  variantsInput: unknown,
  watermarkedBySku: Record<string, unknown>,
): any[] {
  const variants = Array.isArray(variantsInput) ? variantsInput as any[] : [];
  return variants.map((variant) => {
    const sku = String(variant?.sku || '').trim();
    const watermarkedImages = sku ? normalizePublishImageList(watermarkedBySku[sku]) : [];
    if (!watermarkedImages.length) return variant;
    return {
      ...variant,
      watermarkedImages,
      watermarkApplied: true,
    };
  });
}

type WatermarkProcessor = (
  images: string[],
  itemId: string,
  config: any,
) => Promise<{ watermarkedImages: string[]; failed: number }>;

export async function processWatermarkItemsWithConcurrency(
  items: any[],
  config: any,
  processItemWatermarks: WatermarkProcessor,
): Promise<{ processed: number; failed: number }> {
  let processed = 0;
  let failed = 0;
  let nextIndex = 0;
  const workerCount = Math.max(1, Math.min(WATERMARK_ITEM_CONCURRENCY, items.length));

  async function worker(): Promise<void> {
    while (nextIndex < items.length) {
      const index = nextIndex;
      nextIndex += 1;
      const item = items[index]!;
      const images = Array.isArray(item.images) ? (item.images as string[]) : [];
      const variants = Array.isArray(item.variants) ? item.variants as any[] : [];
      const existingMeta = (item.metadata as any) || {};
      const updateData: any = {};
      let itemProcessed = false;

      if (images.length) {
        const result = await processItemWatermarks(images, item.id, config);
        failed += result.failed;

        const relPaths = normalizeWatermarkOutputPaths(result.watermarkedImages);
        updateData.metadata = { ...existingMeta, watermarkedImages: relPaths, watermarkApplied: true };
        itemProcessed = true;
      }

      const variantWatermarkedBySku: Record<string, string[]> = {};
      for (let idx = 0; idx < variants.length; idx += 1) {
        const variant = variants[idx]!;
        const sku = String(variant?.sku || '').trim();
        const variantImages = Array.isArray(variant?.images) ? variant.images as string[] : [];
        if (!sku || !variantImages.length) continue;

        const result = await processItemWatermarks(variantImages, `${item.id}_v${idx}`, config);
        failed += result.failed;
        variantWatermarkedBySku[sku] = normalizeWatermarkOutputPaths(result.watermarkedImages);
        itemProcessed = true;
      }

      if (!itemProcessed) {
        failed++;
        continue;
      }

      if (Object.keys(variantWatermarkedBySku).length) {
        updateData.variants = setVariantWatermarkedImages(variants, variantWatermarkedBySku) as any;
      }

      await prisma.supplyGoods.update({
        where: { id: item.id },
        data: updateData,
      });
      processed++;
    }
  }

  await Promise.all(Array.from({ length: workerCount }, () => worker()));
  return { processed, failed };
}

export function recordOfferPublishImages(
  offerImageLists: Record<string, string[]>,
  offerImages: Record<string, string>,
  offerId: string,
  images: unknown,
): void {
  const normalizedImages = limitOzonPublishImages(normalizePublishImageList(images));
  if (!offerId || !normalizedImages.length) return;
  offerImageLists[offerId] = normalizedImages;
  offerImages[offerId] = normalizedImages[0]!;
}

export function hasOzonVideoMediaAttributes(attributes: unknown): boolean {
  return Array.isArray(attributes)
    && attributes.some((attr: any) => isOzonVideoMediaAttributeId(attr?.id ?? attr?.attribute_id));
}

export function appendCollectedOzonVideoMediaAttributes<T extends { id: number; complex_id?: number; values: any[] }>(
  attributes: T[] | null | undefined,
  sourceVideos: unknown,
): { attributes: Array<T | ReturnType<typeof buildOzonVideoMediaAttributesFromSourceVideos>[number]>; generatedCount: number } {
  const baseAttributes = Array.isArray(attributes) ? attributes : [];
  if (hasOzonVideoMediaAttributes(baseAttributes)) {
    return { attributes: baseAttributes, generatedCount: 0 };
  }
  const generated = buildOzonVideoMediaAttributesFromSourceVideos(sourceVideos);
  if (!generated.length) return { attributes: baseAttributes, generatedCount: 0 };
  return {
    attributes: [...baseAttributes, ...generated],
    generatedCount: generated.length,
  };
}

const CLONED_OZON_UNSAFE_VIDEO_URL_RE = /(?:(?:v-\d+|cdnvideo\.v)\.ozone\.ru\/vod\/|ir\.ozone\.ru\/s3\/video-)/i;
const OZON_TEMP_VIDEO_URL_RE = /https:\/\/(?:cdn\d*\.ozone\.ru|ir(?:-\d+)?\.ozone\.ru|ir(?:-\d+)?\.ozonstatic\.cn)\/s3\/sc-temporary\/[^\s"']+\.mp4/i;
const OZON_VIDEO_COVER_ATTR_IDS = new Set([21845, 21846]);

export function stripUnsupportedClonedOzonVideoAttrs<T extends { id?: unknown; attribute_id?: unknown; complex_id?: unknown; values?: any[] }>(
  attributes: T[] | null | undefined,
  options?: { isDomesticSource?: boolean; followBrand?: boolean },
): T[] {
  if (!Array.isArray(attributes) || !attributes.length) return [];
  const isDomesticSource = options?.isDomesticSource === true;
  const followBrand = options?.followBrand === true;

  // For cloned Ozon products (non-domestic), strip competitor Ozon VOD / video-cover media attrs
  // (Ozon Seller API rejects cross-seller ozone.ru/vod video-cover links with "视频封面链接无效"),
  // while preserving freshly re-uploaded seller-owned temporary MP4 videos (sc-temporary/*.mp4) on 21841/21837.
  const taintedComplexIds = new Set<number>();
  const safeTempComplexIds = new Set<number>();
  for (const attr of attributes) {
    const id = Number(attr?.id ?? attr?.attribute_id);
    if (!isOzonVideoMediaAttributeId(id)) continue;
    const rawValues = JSON.stringify(attr?.values || '');
    const cid = Number(attr?.complex_id || 0);
    if (id === 21841 && OZON_TEMP_VIDEO_URL_RE.test(rawValues) && !CLONED_OZON_UNSAFE_VIDEO_URL_RE.test(rawValues)) {
      if (cid > 0) safeTempComplexIds.add(cid);
    }
    const isCoverAttr = OZON_VIDEO_COVER_ATTR_IDS.has(id);
    const hasClonedOzonVod = CLONED_OZON_UNSAFE_VIDEO_URL_RE.test(rawValues);
    if (!isDomesticSource && (isCoverAttr || hasClonedOzonVod)) {
      if (cid > 0) taintedComplexIds.add(cid);
    }
  }
  for (const cid of taintedComplexIds) safeTempComplexIds.delete(cid);

  return attributes.filter((attr) => {
    const id = Number(attr?.id ?? attr?.attribute_id);
    if (!isOzonVideoMediaAttributeId(id)) return true;
    const rawValues = JSON.stringify(attr?.values || '');
    const cid = Number(attr?.complex_id || 0);
    if (isDomesticSource) {
      // On domestic source items, still drop invalid competitor Ozon VOD video-cover URLs if any slipped in
      if (OZON_VIDEO_COVER_ATTR_IDS.has(id) && CLONED_OZON_UNSAFE_VIDEO_URL_RE.test(rawValues)) return false;
      return true;
    }
    if (cid > 0 && taintedComplexIds.has(cid)) return false;
    if (OZON_VIDEO_COVER_ATTR_IDS.has(id) || CLONED_OZON_UNSAFE_VIDEO_URL_RE.test(rawValues)) {
      return false;
    }
    // Keep freshly re-uploaded seller-owned temporary MP4 (21841) and its companion title (21837) even when followBrand=false
    if (id === 21841 && OZON_TEMP_VIDEO_URL_RE.test(rawValues)) return true;
    if (id === 21837 && cid > 0 && safeTempComplexIds.has(cid)) return true;
    if (!followBrand) return false;
    return true;
  });
}

export function recordPictureUploadDiagnostic(
  diagnostics: any[],
  entry: {
    offerId: unknown;
    productId?: unknown;
    status: 'uploaded' | 'failed' | 'skipped';
    rawImages?: unknown;
    resolvedImages?: unknown;
    error?: unknown;
    message?: unknown;
  },
): void {
  const offerId = String(entry.offerId || '').trim();
  if (!offerId) return;
  const rawImages = normalizePublishImageList(entry.rawImages);
  const resolvedImages = normalizePublishImageList(entry.resolvedImages);
  const productId = positiveInt(entry.productId);
  const error = entry.error as any;
  const message = String(
    entry.message
    || (error?.message ? error.message : '')
    || (typeof entry.error === 'string' ? entry.error : ''),
  ).trim();
  diagnostics.push({
    offerId,
    productId,
    status: entry.status,
    imageCount: rawImages.length,
    resolvedCount: resolvedImages.length,
    ...(rawImages[0] ? { firstImage: rawImages[0] } : {}),
    ...(message ? { message: message.slice(0, 300) } : {}),
  });
}

export function recordVideoPublishDiagnostic(
  diagnostics: any[],
  entry: {
    offerId: unknown;
    productId?: unknown;
    status: 'uploaded' | 'failed' | 'pending' | 'skipped';
    videoUrl?: unknown;
    name?: unknown;
    sourceVideos?: unknown;
    error?: unknown;
    message?: unknown;
    reason?: unknown;
  },
): void {
  const offerId = String(entry.offerId || '').trim();
  if (!offerId) return;
  const productId = positiveInt(entry.productId);
  const sourceVideos = Array.isArray(entry.sourceVideos) ? entry.sourceVideos : [];
  const videoUrl = String(entry.videoUrl || '').trim();
  const name = String(entry.name || '').trim();
  const error = entry.error as any;
  const message = String(
    entry.message
    || (error?.message ? error.message : '')
    || (typeof entry.error === 'string' ? entry.error : ''),
  ).trim();
  const reason = String(entry.reason || '').trim();
  diagnostics.push({
    offerId,
    productId,
    status: entry.status,
    videoCount: sourceVideos.length || (videoUrl ? 1 : 0),
    ...(videoUrl ? { videoUrl } : {}),
    ...(name ? { name: name.slice(0, 200) } : {}),
    ...(reason ? { reason: reason.slice(0, 120) } : {}),
    ...(message ? { message: message.slice(0, 300) } : {}),
  });
}

export function sourceVideoTransferFailureTraceKey(importItem: { offer_id?: unknown; _sourceItemId?: unknown }, message?: unknown): string {
  const sourceItemId = String(importItem?._sourceItemId || '').trim();
  const offerId = String(importItem?.offer_id || '').trim();
  const errorKey = String(message || '').trim().slice(0, 180);
  return `source-video-transfer-failed:${sourceItemId || offerId}:${errorKey}`;
}

export function sourceVideoTransferFailureMessage(message?: unknown): string {
  const detail = String(message || 'Ozon CDN video upload failed').trim();
  return `源视频未自动附加到 Ozon 商品，不影响商品主体上架：${detail}`;
}

export function planFallbackPictureUploads(
  payloadInput: unknown,
  importItemsInput: unknown,
  sourceItemsInput: unknown,
): {
  operations: { offerId: string; productId: number; rawImages: string[] }[];
  skipped: { offerId: string; productId: number; rawImages: string[]; message: string }[];
  pendingCount: number;
  offerImageLists: Record<string, string[]>;
} {
  const payload = metadataRecord(payloadInput);
  const importItems = Array.isArray(importItemsInput) ? importItemsInput as any[] : [];
  const sourceItems = Array.isArray(sourceItemsInput) ? sourceItemsInput as any[] : [];
  const sourceById = new Map<string, any>();
  for (const item of sourceItems) {
    const id = String(item?.id || '').trim();
    if (id) sourceById.set(id, item);
  }
  const offerImageLists: Record<string, string[]> = {};

  const explicitLists = metadataRecord(payload.offerImageLists);
  for (const [offerId, images] of Object.entries(explicitLists)) {
    const normalized = limitOzonPublishImages(normalizePublishImageList(images));
    if (offerId && normalized.length) offerImageLists[offerId] = normalized;
  }

  const traces = Array.isArray(payload.variantTrace) ? payload.variantTrace as any[] : [];
  for (const trace of traces) {
    const offerId = String(trace?.offerId || '').trim();
    if (!offerId || offerImageLists[offerId]?.length) continue;
    const sourceItem = sourceById.get(String(trace?.sourceItemId || '').trim());
    if (!sourceItem) continue;
    const baseImages = resolveBasePublishImages(sourceItem);
    const variants = Array.isArray(sourceItem.variants) ? sourceItem.variants as any[] : [];
    const sourceVariantSku = String(trace?.sourceVariantSku || '').trim();
    const variant = sourceVariantSku
      ? variants.find((v) => String(v?.sku || '').trim() === sourceVariantSku)
      : null;
    const rawImages = variant
      ? resolveVariantPublishImages(sourceItem, variant, baseImages)
      : baseImages;
    if (rawImages.length) offerImageLists[offerId] = rawImages;
  }

  const firstImages = metadataRecord(payload.offerImages);
  for (const [offerId, image] of Object.entries(firstImages)) {
    if (offerImageLists[offerId]?.length) continue;
    const normalized = normalizePublishImageList([image]);
    if (offerId && normalized.length) offerImageLists[offerId] = normalized;
  }

  const uploadedOffers = new Set(
    (Array.isArray(payload.pictureUploads) ? payload.pictureUploads as any[] : [])
      .filter((entry) => String(entry?.status || '') === 'uploaded')
      .map((entry) => String(entry?.offerId || '').trim())
      .filter(Boolean),
  );

  const operations: { offerId: string; productId: number; rawImages: string[] }[] = [];
  const skipped: { offerId: string; productId: number; rawImages: string[]; message: string }[] = [];
  let pendingCount = 0;

  for (const item of importItems) {
    const offerId = String(item?.offer_id || item?.offerId || '').trim();
    if (!offerId || uploadedOffers.has(offerId)) continue;
    const productId = positiveInt(item?.product_id ?? item?.productId);
    const status = String(item?.status || '').toLowerCase();
    if (!productId) {
      if (!status || status === 'pending') pendingCount += 1;
      continue;
    }
    if (status === 'pending') {
      pendingCount += 1;
      continue;
    }
    if (status === 'failed') continue;
    const blockingErrors = Array.isArray(item?.errors)
      ? item.errors.filter((error: any) => {
        const level = String(error?.level || '').toLowerCase();
        const state = String(error?.state || '').toLowerCase();
        return level === 'error' || state === 'declined';
      })
      : [];
    if (blockingErrors.length) {
      skipped.push({
        offerId,
        productId,
        rawImages: offerImageLists[offerId] || [],
        message: `商品卡被 Ozon 拒绝，已跳过图片补传：${blockingErrors.map((error: any) => formatOzonErrorMessage(error)).join('； ')}`.slice(0, 300),
      });
      continue;
    }

    const rawImages = offerImageLists[offerId] || [];
    if (!rawImages.length) {
      skipped.push({
        offerId,
        productId,
        rawImages,
        message: '该 offer 没有可上传图片，可能采集阶段没有拿到图片',
      });
      continue;
    }
    operations.push({ offerId, productId, rawImages });
  }

  return { operations, skipped, pendingCount, offerImageLists };
}

export type FallbackRecreateConflict = {
  itemId: string;
  sku: string;
  reason: 'listed' | 'existing_job';
  jobId?: string;
  taskId?: number;
};

function collectFallbackSourceSkus(item: { sku?: unknown; variants?: unknown }): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const push = (value: unknown) => {
    const sku = String(value || '').trim();
    if (!sku || seen.has(sku)) return;
    seen.add(sku);
    out.push(sku);
  };
  push(item.sku);
  const variants = Array.isArray(item.variants) ? item.variants as any[] : [];
  for (const variant of variants) push(variant?.sku);
  return out;
}

export function findFallbackRecreateConflicts(
  itemsInput: unknown,
  jobsInput: unknown = [],
): FallbackRecreateConflict[] {
  const items = Array.isArray(itemsInput) ? itemsInput as any[] : [];
  const jobs = Array.isArray(jobsInput) ? jobsInput as any[] : [];
  const jobBySourceSku = new Map<string, { jobId?: string; taskId?: number }>();
  const jobBySourceItemId = new Map<string, { jobId?: string; taskId?: number }>();

  for (const job of jobs) {
    const status = String(job?.status || '').toUpperCase();
    if (status && status !== 'SUCCESS' && status !== 'RUNNING') continue;
    const payload = metadataRecord(job?.payload);
    if (payload.source === 'browser-one-click-listing' || payload.browserOneClickJob === true) continue;
    if (payload.source !== 'collect-publish-fallback' && payload.mode !== 'follow-by-sku') continue;
    const jobRef = {
      ...(job?.id ? { jobId: String(job.id) } : {}),
      ...(positiveInt(payload.taskId) ? { taskId: positiveInt(payload.taskId)! } : {}),
    };
    for (const sku of normalizePublishImageList(payload.sourceSkus)) {
      if (!jobBySourceSku.has(sku)) jobBySourceSku.set(sku, jobRef);
    }
    for (const itemId of normalizePublishImageList(payload.sourceItemIds)) {
      if (!jobBySourceItemId.has(itemId)) jobBySourceItemId.set(itemId, jobRef);
    }
    const traces = Array.isArray(payload.variantTrace) ? payload.variantTrace as any[] : [];
    for (const trace of traces) {
      const sourceItemId = String(trace?.sourceItemId || '').trim();
      const sourceVariantSku = String(trace?.sourceVariantSku || '').trim();
      if (sourceItemId && !jobBySourceItemId.has(sourceItemId)) jobBySourceItemId.set(sourceItemId, jobRef);
      if (sourceVariantSku && !jobBySourceSku.has(sourceVariantSku)) jobBySourceSku.set(sourceVariantSku, jobRef);
    }
  }

  const conflicts: FallbackRecreateConflict[] = [];
  for (const item of items) {
    const itemId = String(item?.id || '').trim();
    if (!itemId) continue;
    const skus = collectFallbackSourceSkus(item);
    const displaySku = skus[0] || itemId;
    const itemStatus = String(item?.status || '').toLowerCase();
    if (itemStatus === 'listed' || itemStatus === 'listing_pending') {
      conflicts.push({ itemId, sku: displaySku, reason: 'listed' });
      continue;
    }
    const sourceItemJob = jobBySourceItemId.get(itemId);
    if (sourceItemJob) {
      conflicts.push({ itemId, sku: displaySku, reason: 'existing_job', ...sourceItemJob });
      continue;
    }
    const sourceSkuJob = skus.map((sku) => jobBySourceSku.get(sku)).find(Boolean);
    if (sourceSkuJob) {
      conflicts.push({ itemId, sku: displaySku, reason: 'existing_job', ...sourceSkuJob });
    }
  }
  return conflicts;
}

export function resolvePublishOfferId(input: {
  sourceSku?: unknown;
  fallback: string;
  customOfferId?: unknown;
  randomizeEnabled: boolean;
  randomOfferIdEnabled: boolean;
  userRandomOfferId?: boolean;
  suffixFactory?: () => string;
}): string {
  const custom = String(input.customOfferId || '').trim();
  if (custom) return custom;

  const sourceSku = String(input.sourceSku || '').trim();
  if (
    sourceSku &&
    input.randomizeEnabled &&
    input.randomOfferIdEnabled &&
    input.userRandomOfferId !== false
  ) {
    return randomOfferIdFrom(sourceSku);
  }

  if (sourceSku) {
    const suffix = input.suffixFactory ? input.suffixFactory() : randomSuffix(4);
    return `${sourceSku}-${suffix}`;
  }
  return input.fallback;
}

export function removeVariantsBySkus(variantsInput: unknown, skusInput: unknown[]): {
  variants: any[];
  removed: number;
  missingSkus: string[];
} {
  const variants = Array.isArray(variantsInput) ? variantsInput as any[] : [];
  const skus = Array.from(new Set(
    skusInput.map((sku) => String(sku || '').trim()).filter(Boolean),
  ));
  const skuSet = new Set(skus);
  const found = new Set<string>();
  const next = variants.filter((variant) => {
    const sku = String(variant?.sku || '').trim();
    if (!sku || !skuSet.has(sku)) return true;
    found.add(sku);
    return false;
  });
  return {
    variants: next,
    removed: variants.length - next.length,
    missingSkus: skus.filter((sku) => !found.has(sku)),
  };
}

export function assertPublishNamesAreSafe(items: { id: string; sku?: string | null; title?: string | null; metadata?: unknown; variants?: unknown }[]) {
  const unsafe: string[] = [];
  const suspicious: string[] = [];
  const variantConflicts: string[] = [];
  for (const item of items) {
    const variants = Array.isArray(item.variants) ? item.variants as any[] : [];
    if (variants.length) {
      const conflicts = findVariantAttributeConflicts(variants);
      for (const conflict of conflicts.slice(0, 3)) {
        variantConflicts.push(`${item.sku || item.id}: ${conflict.skus.join('/')} -> ${Object.entries(conflict.attrs).map(([k, v]) => `${k}=${v}`).join(', ')}`);
      }
    }
    if (!variants.length) {
      const name = resolvePublishName(item);
      if (!name || containsCjkText(name)) unsafe.push(`${item.sku || item.id}: ${name || '空标题'}`);
      else if (hasSuspiciousPublishName(name)) suspicious.push(`${item.sku || item.id}: ${name}`);
      continue;
    }
    for (const v of variants) {
      const attrs = v?.attrs && typeof v.attrs === 'object' ? v.attrs as Record<string, string> : undefined;
      const name = resolvePublishName(item, attrs);
      if (!name || containsCjkText(name)) unsafe.push(`${v?.sku || item.sku || item.id}: ${name || '空标题'}`);
      else if (hasSuspiciousPublishName(name)) suspicious.push(`${v?.sku || item.sku || item.id}: ${name}`);
    }
  }
  if (unsafe.length) {
    const sample = unsafe.slice(0, 3).join('；');
    throw new Error(`上架标题包含中文或为空，OZON 可能无法识别。请先补采俄文标题或编辑上架标题：${sample}`);
  }
  if (suspicious.length) {
    const sample = suspicious.slice(0, 3).join('；');
    throw new Error(`上架标题疑似重复堆词，OZON 可能会判定“名称中有无意义文本或语法错误”。请先在采集改款里精简标题：${sample}`);
  }
  if (variantConflicts.length) {
    const sample = variantConflicts.slice(0, 3).join('；');
    console.warn(`[publish-ozon] variant attribute conflicts: ${sample}`);
    throw new Error(buildVariantAttributeConflictMessage(variantConflicts.length));
  }
}

export function buildVariantAttributeConflictMessage(conflictCount: number): string {
  const count = Number(conflictCount) || 0;
  return `变体属性重复，无法合并上架${count > 0 ? `（${count} 组）` : ''}。已避免提交到 Ozon；请保留单个同属性变体，或补齐颜色、尺码、型号等差异后再上架。`;
}

export function getOzonPublishErrorMessage(e: any): string {
  if (e?.name === 'OzonApiError' && typeof e.publicMessage === 'string' && e.publicMessage.trim()) {
    return e.publicMessage.slice(0, 500);
  }
  return (e?.message ? String(e.message) : '未知错误').slice(0, 500);
}

export function getOzonPublishErrorLogContext(e: any): Record<string, unknown> {
  if (e?.name === 'OzonApiError' && typeof e.toLogContext === 'function') {
    return e.toLogContext();
  }
  return {
    name: e?.name || 'Error',
    message: (e?.message ? String(e.message) : '未知错误').slice(0, 500),
  };
}
