import { createHash } from 'crypto';
import type { FastifyInstance, FastifyReply } from 'fastify';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { authenticate } from '../lib/auth.js';
import {
  assertLegacySourceOzonPublishAllowed,
  sourceWorkflowFeatureFlags,
  SourceWorkflowLegacyPublishError,
  type SourceCaptureRolloutStage,
  type SourceWorkflowFeatureDecision,
  type SourceWorkflowFeatureFlagEvaluator,
} from '../services/source-workflow-feature-flags.js';
import {
  getDefaultLegacySourceListingWorkflowAdapter,
  resolveLegacySourceListingCompatibility,
  sourceListingCompatibilityMetadata,
  type LegacySourceListingDraftPointer,
  type LegacySourceListingWorkflowAdapter,
} from './source-listing-workflow-compat.js';
import {
  assertSourceListingDraftIdentity,
  normalizeSourceListingDraftIdentityRefs,
  SourceListingDraftIdentityError,
} from '../services/source-listing-draft-identity.js';
import { findBrowserOneClickReviewProtectedSupplyGoodsIds } from '../services/browser-one-click-review-handoff.js';
import { prisma } from '../lib/prisma.js';
import { getRandomizeConfig, randomOfferIdFrom, jitterDimensionMm, bucketWeightG } from '../lib/randomize.js';
import { randomSuffix, chunkArray } from '../lib/util.js';
import { resolveCollectedPrice } from '../services/collect-pricing.js';
import { normalizeOzonPublishImageUrl, resolveImageUrls } from '../services/ozon-image-resolver.js';
import { isLikelyNonImageMediaUrl } from '../services/ozon-image-sanitizer.js';
import {
  convertOzonRawAttrs,
  extractSourceBrandNames,
  findBrandDictionaryEntry,
  findNoBrandDictionaryEntry,
  isOzonVideoMediaAttributeId,
  resolveBrandPublishPolicy,
  shouldCopySourceRichMedia,
  shouldSkipOzonPublishAttr,
  stripSourceBrandFromText,
} from '../services/ozon-attributes.js';
import {
  createPrismaOzonAttributeDictionaryCacheStore,
  getCachedOzonAttributeValues,
} from '../services/ozon-attribute-dictionary-cache.js';
import {
  createPrismaOzonAttributeDefinitionCacheStore,
  getCachedOzonAttributeDefinitions,
  OzonAttributeDefinitionsRequiredError,
  type OzonAttributeDefinition,
} from '../services/ozon-attribute-definition-cache.js';
import {
  applyOzonCategoryCatalogLocalTranslations,
  buildOzonCategoryCatalog,
  buildMergedOzonCategoryCatalog,
  createPrismaOzonCategoryCatalogStore,
  deriveOzonCategoryCatalogRevision,
  enrichMissingOzonCategoryCatalogTranslations,
  searchOrRefreshOzonCategoryCatalogForShop,
  translateOzonCategoryText as translateOzonCategoryCatalogText,
  type OzonCategoryCatalogEntry,
  type OzonCategoryCatalogStore,
  type OzonCategoryTranslationStatus,
} from '../services/ozon-category-catalog.js';
import {
  deriveSourceOzonCategoryIdentity,
  SourceOzonCategoryMappingError,
  type CanonicalSourceOzonCategoryInput,
  type OfficialOzonCategoryTarget,
  type SourceOzonCategoryMappingRecord,
} from '../services/source-ozon-category-mapping.js';
import { SourceOzonCategoryContextError } from '../services/source-ozon-category-context.js';
import {
  createSourceWorkflowOzonClient,
  findSourceWorkflowOzonCredentialsUnavailableError,
} from '../services/source-workflow-ozon-client.js';
import { categoryTextScore, sourceCategorySearchTerms } from '../services/source-ozon-category-recommendation.js';
import {
  appendOzonRichContentAttribute,
  appendOzonSizeChartAttribute,
  buildOzonRichContentAttribute,
  buildOzonSizeChartAttribute,
  buildOzonVideoMediaAttributesFromSourceVideos,
  planCollectedVideoPublish,
  resolveOzonRichContentAttributeDef,
  resolveOzonSizeChartAttributeDef,
  transferRichContentImage,
  uploadGeneratedSizeChartImage,
} from '../services/ozon-rich-content.js';
import { enqueueProductSyncAfterPublish } from '../services/post-publish-sync.js';
import { getConfig } from '../config/system-config-schema.js';
import { generateAiText } from '../services/ai-text.js';
import { createPrismaAiTranslationCacheStore, getCachedAiTranslation } from '../services/ai-translation-cache.js';
import {
  createPrismaAiUsageStore,
  isUnknownAiOutcome,
  recordAiUsageEvent,
  reserveAiDailyLimit,
} from '../services/ai-usage.js';
import { generateProductContentDraft, type ProductContentField } from '../services/product-content-ai.js';
import { buildSourceProductProfile, type SourceProductProfile } from '../services/source-product-profile.js';
import { transferSourceProductImages } from '../services/source-image-transfer.js';
import { transferSourceProductVideos } from '../services/source-video-transfer.js';
import { parseCollectWatermarkInput } from '../services/image-processing-input.js';
import { formatOzonErrorMessage } from 'shared/ozon-error-hints';
import { normalizeSourceStandardAttributes, sanitizeSourceStandardSizeValues } from 'shared/source-standard-attributes';
import { buildSourceRichContentPlan } from 'shared/source-rich-content-plan';
import {
  cleanPublishName,
  containsCjkText,
  containsCyrillicText,
  containsRussianText,
  hasSuspiciousPublishName,
  normalizeProductId,
  resolveCollectedDisplayTitle,
} from '../services/collect-title-normalizer.js';
import { registerCollectOzonAndCategoryRoutes } from './collect/ozon-fetch-and-category-routes.js';
import {
  buildSourceOzonCategoryCandidatesCore,
  createAiOzonCategoryTranslationEnricher,
  loadSourceOzonCategoryCatalogForCandidates,
  metadataRecord,
  sourceCategorySignature,
  sourceOzonCategoryKey,
  sourceOzonLegacyConfirmedMappingWhere,
  type SourceOzonCategoryCandidate,
  type SourceOzonCategoryTreeNode,
  type SourceOzonConfirmedMapping,
} from './collect/category-helpers.js';
export {
  loadSourceOzonCategoryCatalogForCandidates,
  sourceCategorySignature,
  sourceOzonLegacyConfirmedMappingWhere,
} from './collect/category-helpers.js';
import {
  DESCRIPTION_MAX_LENGTH,
  OZON_VARIANT_ATTR_NAME_BY_ID,
  extractSafeColorValue,
  extractStrictOzonColorValue,
  findVariantAttributeConflicts,
  isLikelyDescriptiveColorVariantValue,
  isStrictColorVariantName,
  normalizeOzonDictionaryText,
  normalizeVariantConflictValue,
  normalizeVariantTitleParts,
  resolvePublishDescription,
  sanitizeOzonAttrText,
  sanitizeOzonVariantPublishAttributeSets,
  sanitizeOzonVariantPublishAttributes,
  sanitizePublishDescription,
  sanitizeVariantAttrSetsForOzonPublish,
  sanitizeVariantAttrsForOzonPublish,
  sanitizeVariantAttrsForPublish,
  shortenSpammyPublishName,
  sourceInternationalSizeToRussianSize,
  splitOzonCompositeDictionaryValue,
  translateSourceColorValueToOzon,
  translateSourceMaterialValueToOzon,
} from './collect/variant-sanitize.js';
export {
  cleanPublishName,
  containsCjkText,
  hasSuspiciousPublishName,
  resolveCollectedDisplayTitle,
} from '../services/collect-title-normalizer.js';
export {
  findVariantAttributeConflicts,
  resolvePublishDescription,
  sanitizeOzonVariantPublishAttributeSets,
  sanitizeOzonVariantPublishAttributes,
  sanitizePublishDescription,
  sanitizeVariantAttrSetsForOzonPublish,
  sanitizeVariantAttrsForOzonPublish,
  sanitizeVariantAttrsForPublish,
} from './collect/variant-sanitize.js';
import {
  applyAiContentDraftsToPublishMetadata,
  buildCollectedGoodsMetadata,
  cloneMetadataJson,
  finiteMetadataNumber,
  isDomesticCollectedSource,
  isPublishableSourceRichContentDraft,
  normalizeCollectedSourceVideos,
  prepareCollectedSourceImageMetadata,
  publishableSourceRichContentPayload,
  validateDomesticCollectPayload,
} from './collect/metadata-and-draft-helpers.js';
export {
  applyAiContentDraftsToPublishMetadata,
  buildCollectedGoodsMetadata,
  normalizeCollectedSourceVideos,
} from './collect/metadata-and-draft-helpers.js';
import {
  buildSourceStandardOzonAttributePlan,
  buildSourceStandardOzonPublishAttributes,
  calcPublishPrice,
  enrichOzonVariantAttrsFromLink,
  enrichOzonVariantSpecs,
  getVariantOverridePrice,
  normalizeOzonMarkingCodeRequirementForChinaSeller,
  normalizeOzonOriginCountryForChinaSeller,
  parseOzonVariantSpecFromText,
  resolveOzonDictionaryAttributeValues,
  resolvePublishName,
  resolveVariantPublishPriceCny,
  shouldApplyCollectedVariantAttrOverride,
  suggestNeutralOzonPublishTitle,
  syncOzonCoreTextAttributes,
  syncOzonTitleAttribute,
  syncOzonVariantGroupingAttributes,
  type SourceStandardOzonAttributeDef,
} from './collect/ozon-attribute-helpers.js';
export {
  buildSourceStandardOzonAttributePlan,
  buildSourceStandardOzonPublishAttributes,
  calcPublishPrice,
  enrichOzonVariantAttrsFromLink,
  enrichOzonVariantSpecs,
  getVariantOverridePrice,
  normalizeOzonMarkingCodeRequirementForChinaSeller,
  normalizeOzonOriginCountryForChinaSeller,
  parseOzonVariantSpecFromText,
  resolveOzonDictionaryAttributeValues,
  resolvePublishName,
  resolveVariantPublishPriceCny,
  shouldApplyCollectedVariantAttrOverride,
  suggestNeutralOzonPublishTitle,
  syncOzonCoreTextAttributes,
  syncOzonTitleAttribute,
  syncOzonVariantGroupingAttributes,
} from './collect/ozon-attribute-helpers.js';
import {
  appendCollectedOzonVideoMediaAttributes,
  assertPublishNamesAreSafe,
  buildVariantAttributeConflictMessage,
  findFallbackRecreateConflicts,
  getOzonPublishErrorLogContext,
  getOzonPublishErrorMessage,
  groupPublishItemsByCategory,
  hasOwnPublishCategory,
  hasOzonVideoMediaAttributes,
  limitOzonPublishImages,
  mergePublishImageLists,
  normalizePublishImageList,
  normalizeWatermarkOutputPaths,
  planFallbackPictureUploads,
  positiveInt,
  processWatermarkItemsWithConcurrency,
  recordOfferPublishImages,
  recordPictureUploadDiagnostic,
  recordVideoPublishDiagnostic,
  removeVariantsBySkus,
  resolveBasePublishImages,
  resolveItemPublishCategory,
  resolveOriginalBasePublishImages,
  resolveOriginalVariantPublishImages,
  resolvePublishImageUrls,
  resolvePublishOfferId,
  resolveVariantPublishImages,
  sameStringList,
  setVariantWatermarkedImages,
  shouldFallbackToOriginalPublishImages,
  shouldUseProductImportForPublishItem,
  sourceVideoTransferFailureMessage,
  sourceVideoTransferFailureTraceKey,
  type FallbackRecreateConflict,
} from './collect/publish-media-helpers.js';
export {
  appendCollectedOzonVideoMediaAttributes,
  buildVariantAttributeConflictMessage,
  findFallbackRecreateConflicts,
  groupPublishItemsByCategory,
  hasOwnPublishCategory,
  hasOzonVideoMediaAttributes,
  planFallbackPictureUploads,
  processWatermarkItemsWithConcurrency,
  recordOfferPublishImages,
  recordPictureUploadDiagnostic,
  removeVariantsBySkus,
  resolveBasePublishImages,
  resolveItemPublishCategory,
  resolveOriginalBasePublishImages,
  resolvePublishOfferId,
  resolveVariantPublishImages,
  setVariantWatermarkedImages,
  shouldFallbackToOriginalPublishImages,
  shouldUseProductImportForPublishItem,
  sourceVideoTransferFailureMessage,
  sourceVideoTransferFailureTraceKey,
  type FallbackRecreateConflict,
} from './collect/publish-media-helpers.js';

const OZON_ORIGIN_COUNTRY_ATTR_ID = 4389;
const OZON_MARKING_CODE_REQUIRED_ATTR_ID = 23536;
const EPHEMERAL_LISTING_TTL_MS = 5 * 60 * 1000;

const collectSchema = z.object({
  title: z.string().min(1),
  publishTitle: z.string().optional(),
  sourceTitleRaw: z.string().optional(),
  sourceLocale: z.string().optional(),
  sourceUrl: z.string().optional(),
  sourcePlatform: z.string().optional(),
  images: z.array(z.string()).optional(),
  sourceMainImages: z.array(z.string()).optional(),
  sourceDetailImages: z.array(z.string()).optional(),
  sourcePackagingRows: z.array(z.any()).optional(),
  sourceRichContentDraft: z.any().optional(),
  price: z.union([z.string(), z.number()]).optional(),
  priceText: z.string().optional(),
  unitPriceText: z.string().optional(),
  displayPrice: z.string().optional(),
  ladderPrices: z.array(z.any()).optional(),
  currency: z.string().optional(),
  categoryId: z.number().optional(),
  categoryName: z.string().optional(),
  categoryPath: z.array(z.string()).optional(),
  attributes: z.array(z.object({ id: z.number().optional(), name: z.string(), value: z.string() })).optional(),
  description: z.string().optional(),
  richDescriptionJson: z.string().optional(),
  sourceVideos: z.array(z.any()).optional(),
  descriptionFetchDiagnostics: z.any().optional(),
  descriptionFetchTrace: z.any().optional(),
  weight: z.number().optional(),
  weightG: z.number().optional(),
  lengthMm: z.number().optional(),
  widthMm: z.number().optional(),
  heightMm: z.number().optional(),
  shippingCny: z.number().optional(),
  totalCostCny: z.number().optional(),
  priceSourceType: z.string().optional(),
  priceConfidence: z.string().optional(),
  selectedSku: z.any().optional(),
  skuItems: z.array(z.any()).optional(),
  variants: z.array(z.any()).optional(),
  modelId: z.string().optional(),
  rawSourceProduct: z.any().optional(),
  rejectedAssets: z.array(z.any()).optional(),
  extractionDiagnostics: z.any().optional(),
  sku: z.string().optional(),
  sourceProductId: z.string().optional(),
  extensionVersion: z.string().optional(),
});

const batchDeleteVariantsSchema = z.object({
  skus: z.array(z.string().min(1)).min(1).max(100),
});

const productContentDraftSchema = z.object({
  fields: z.array(z.enum(['title', 'description'])).min(1).max(2).default(['title', 'description']),
  applyToPublish: z.boolean().optional().default(true),
});

export function buildSourceOzonCategoryCandidates(input: {
  item: { sourcePlatform?: unknown; metadata?: unknown; title?: unknown; variants?: unknown };
  sourceSignature?: string;
  sourceProfile?: SourceProductProfile;
  categoryTree?: SourceOzonCategoryTreeNode[] | null;
  categoryCatalog?: OzonCategoryCatalogEntry[] | null;
  attributesByCategory?: Record<string, SourceStandardOzonAttributeDef[]>;
  confirmedMappings?: SourceOzonConfirmedMapping[];
}): SourceOzonCategoryCandidate[] {
  return buildSourceOzonCategoryCandidatesCore(input, {
    getCollectedSourceStandardAttributes,
    buildSourceStandardOzonAttributePlan,
  });
}

async function upsertPublishOzonSyncJob(input: {
  jobId?: string | null;
  shopId: string;
  payload: Record<string, any>;
  status?: 'RUNNING' | 'SUCCESS' | 'FAILED';
  errorMessage?: string | null;
  finishedAt?: Date | null;
}): Promise<{ id: string }> {
  const status = input.status || 'RUNNING';
  if (input.jobId) {
    return await prisma.syncJob.update({
      where: { id: input.jobId },
      data: {
        status,
        payload: input.payload,
        errorMessage: input.errorMessage ?? null,
        ...(input.finishedAt !== undefined ? { finishedAt: input.finishedAt } : {}),
      },
      select: { id: true },
    });
  }

  return await prisma.syncJob.create({
    data: {
      shopId: input.shopId,
      type: 'PRODUCT_PUSH',
      status,
      startedAt: new Date(),
      payload: input.payload,
      errorMessage: input.errorMessage ?? null,
      ...(input.finishedAt !== undefined ? { finishedAt: input.finishedAt } : {}),
    },
    select: { id: true },
  });
}

function isEphemeralListingMetadata(value: unknown): boolean {
  return metadataRecord(value).ephemeralListing === true;
}

function ephemeralListingMetadataWhere(): Record<string, unknown> {
  return {
    metadata: { path: ['ephemeralListing'], equals: true } as any,
  };
}

const DOMESTIC_SOURCE_PLATFORMS = ['1688', 'pdd', 'taobao', 'tmall', 'xianyu', 'goofish'];

function escapePostgresLike(value: string): string {
  return value.replace(/[\\%_]/g, '\\$&');
}

function visibleSupplyGoodsWhereSql(input: {
  userId: string;
  status?: string;
  sourceGroup?: string;
  search?: string;
}): Prisma.Sql {
  const conditions: Prisma.Sql[] = [
    Prisma.sql`user_id = ${input.userId}`,
    Prisma.sql`coalesce((metadata->>'ephemeralListing')::boolean, false) is not true`,
  ];
  if (input.status) {
    conditions.push(Prisma.sql`status = ${input.status}`);
  }
  if (input.sourceGroup === 'source') {
    conditions.push(Prisma.sql`source_platform in (${Prisma.join(DOMESTIC_SOURCE_PLATFORMS)})`);
  } else if (input.sourceGroup === 'ozon') {
    conditions.push(Prisma.sql`source_platform = ${'ozon'}`);
  }
  if (input.search) {
    const pattern = `%${escapePostgresLike(input.search)}%`;
    conditions.push(Prisma.sql`(
      title ilike ${pattern} escape '\\'
      or sku ilike ${pattern} escape '\\'
      or source_product_id ilike ${pattern} escape '\\'
    )`);
  }
  return Prisma.join(conditions, ' AND ');
}

async function findVisibleSupplyGoodsPage(input: {
  userId: string;
  status?: string;
  sourceGroup?: string;
  search?: string;
  offset: number;
  limit: number;
}): Promise<{ total: number; rows: any[] }> {
  const whereSql = visibleSupplyGoodsWhereSql(input);
  const [countRows, idRows] = await Promise.all([
    prisma.$queryRaw<Array<{ count: number | bigint | string }>>(Prisma.sql`
      select count(*)::int as count
      from supply_goods
      where ${whereSql}
    `),
    prisma.$queryRaw<Array<{ id: string }>>(Prisma.sql`
      select id
      from supply_goods
      where ${whereSql}
      order by updated_at desc
      offset ${input.offset}
      limit ${input.limit}
    `),
  ]);
  const total = Number(countRows[0]?.count || 0);
  const ids = idRows.map((row) => String(row.id)).filter(Boolean);
  if (!ids.length) return { total, rows: [] };

  const rows = await prisma.supplyGoods.findMany({
    where: {
      userId: input.userId,
      id: { in: ids },
    },
  });
  const byId = new Map(rows.map((row) => [row.id, row]));
  return {
    total,
    rows: ids.map((id) => byId.get(id)).filter(Boolean),
  };
}

function visibleSupplyGoodsSkuWhereSql(userId: string, skus: string[]): Prisma.Sql {
  return Prisma.sql`
    user_id = ${userId}
    and coalesce((metadata->>'ephemeralListing')::boolean, false) is not true
    and (source_product_id in (${Prisma.join(skus)}) or sku in (${Prisma.join(skus)}))
  `;
}

async function findVisibleSupplyGoodsIdsBySku(userId: string, skus: string[], limit?: number): Promise<string[]> {
  if (!skus.length) return [];
  const whereSql = visibleSupplyGoodsSkuWhereSql(userId, skus);
  const rows = limit
    ? await prisma.$queryRaw<Array<{ id: string }>>(Prisma.sql`
      select id
      from supply_goods
      where ${whereSql}
      order by updated_at desc
      limit ${limit}
    `)
    : await prisma.$queryRaw<Array<{ id: string }>>(Prisma.sql`
      select id
      from supply_goods
      where ${whereSql}
      order by updated_at desc
    `);
  return rows.map((row) => String(row.id)).filter(Boolean);
}

function scheduleEphemeralListingCleanup(items: Array<{ id: string; metadata?: unknown }>, userId: string, delayMs = EPHEMERAL_LISTING_TTL_MS): void {
  const ids = Array.from(new Set((Array.isArray(items) ? items : [])
    .filter((item) => item && item.id && isEphemeralListingMetadata(item.metadata))
    .map((item) => item.id)));
  if (!ids.length) return;

  const timeout = setTimeout(() => {
    prisma.supplyGoods.deleteMany({
      where: {
        id: { in: ids },
        userId,
        ...ephemeralListingMetadataWhere(),
      } as any,
    }).catch((error) => {
      console.warn('[ephemeral-listing] cleanup failed:', error?.message || error);
    });
  }, Math.max(0, delayMs));
  timeout.unref?.();
}

function purgeExpiredEphemeralListingRecords(userId: string): Promise<unknown> {
  return prisma.supplyGoods.deleteMany({
    where: {
      userId,
      updatedAt: { lt: new Date(Date.now() - EPHEMERAL_LISTING_TTL_MS) },
      ...ephemeralListingMetadataWhere(),
    } as any,
  }).catch((error) => {
    console.warn('[ephemeral-listing] purge failed:', error?.message || error);
    return null;
  });
}

export function getCollectedRichDescriptionJson(item: { metadata?: unknown }): string {
  const meta = metadataRecord(item.metadata);
  const richDescriptionJson = meta.sourceRichDescriptionJson;
  if (typeof richDescriptionJson === 'string' && richDescriptionJson.trim()) return richDescriptionJson.trim();
  if (richDescriptionJson && typeof richDescriptionJson === 'object') return JSON.stringify(richDescriptionJson);
  const richContentDraft = meta.sourceRichContentDraft;
  if (isDomesticCollectedSource(meta.sourcePlatform) && !isPublishableSourceRichContentDraft(richContentDraft)) return '';
  const publishablePayload = publishableSourceRichContentPayload(richContentDraft);
  if (publishablePayload) return publishablePayload;
  if (typeof richContentDraft === 'string' && richContentDraft.trim()) return richContentDraft.trim();
  if (richContentDraft && typeof richContentDraft === 'object') return JSON.stringify(richContentDraft);
  return '';
}

function getCollectedSourceVideos(item: { metadata?: unknown }): unknown[] {
  const meta = metadataRecord(item.metadata);
  return Array.isArray(meta.sourceVideos) ? meta.sourceVideos : [];
}

function collectItemResponse(row: any): any {
  return {
    ...row,
    purchasePrice: row?.purchasePrice?.toString?.() ?? row?.purchasePrice ?? null,
    originalPrice: row?.originalPrice?.toString?.() ?? row?.originalPrice ?? null,
    exchangeRateUsed: row?.exchangeRateUsed?.toString?.() ?? row?.exchangeRateUsed ?? null,
  };
}

function sourceVideoRetryKey(value: unknown): string {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return '';
  const row = value as Record<string, unknown>;
  return String(row.originalUrl || row.url || row.videoUrl || row.src || row.link || '').trim();
}

function sourceVideosNeedingRetransfer(value: unknown[]): Array<Record<string, unknown>> {
  const out: Array<Record<string, unknown>> = [];
  const seen = new Set<string>();
  for (const item of value) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const row = item as Record<string, unknown>;
    const status = String(row.transferStatus || row.status || '').trim();
    const reason = String(row.transferReason || row.reason || '').trim();
    if (status === 'uploaded' || status === 'ozon_cdn_ready' || reason === 'ozon_cdn_ready') continue;
    const url = sourceVideoRetryKey(row);
    if (!url || seen.has(url)) continue;
    seen.add(url);
    const retry: Record<string, unknown> = { url };
    const coverUrl = String(row.coverUrl || row.cover || row.poster || row.preview || row.thumbnail || '').trim();
    const title = String(row.title || row.name || row.caption || '').trim();
    if (coverUrl) retry.coverUrl = coverUrl;
    if (title) retry.title = title;
    out.push(retry);
  }
  return out;
}

function mergeRetransferredSourceVideos(original: unknown[], retryVideos: Array<Record<string, unknown>>, transferredVideos: unknown[]): unknown[] {
  const replacementByKey = new Map<string, unknown>();
  retryVideos.forEach((retryVideo, index) => {
    const key = sourceVideoRetryKey(retryVideo);
    const replacement = transferredVideos[index];
    if (key && replacement) replacementByKey.set(key, replacement);
  });
  return original.map((item) => {
    const key = sourceVideoRetryKey(item);
    return key && replacementByKey.has(key) ? replacementByKey.get(key) : item;
  });
}

function mergeSourceStandardAttributes(
  existing: Record<string, any>,
  inferred: Record<string, any>,
): Record<string, any> {
  const out: Record<string, any> = { ...inferred, ...existing };
  for (const key of ['colors', 'sizes', 'materials', 'seasons', 'categoryHints'] as const) {
    if (!Array.isArray(existing[key]) || existing[key].length === 0) out[key] = inferred[key];
  }
  if (!existing.gender?.value && inferred.gender?.value) out.gender = inferred.gender;
  if (!existing.brand?.value && !existing.brand?.isBrandless && inferred.brand) out.brand = inferred.brand;
  const existingPackageWeight = Number(existing.packageWeightG);
  const existingHasPackageDimensions = !!existing.packageDimensionsMm;
  if (
    inferred.packageWeightG
    && (!existing.packageWeightG || (Number.isFinite(existingPackageWeight) && existingPackageWeight <= 5 && !existingHasPackageDimensions))
  ) {
    out.packageWeightG = inferred.packageWeightG;
  }
  if (!existing.packageDimensionsMm && inferred.packageDimensionsMm) out.packageDimensionsMm = inferred.packageDimensionsMm;
  return out;
}

export function getCollectedSourceStandardAttributes(item: {
  title?: unknown;
  variants?: unknown;
  sourcePlatform?: unknown;
  metadata?: unknown;
}): Record<string, any> | null {
  const meta = metadataRecord(item.metadata);
  const standard = meta.sourceStandardAttributes;
  const existing = standard && typeof standard === 'object' && !Array.isArray(standard) ? standard as Record<string, any> : {};
  if (!isDomesticCollectedSource(item.sourcePlatform ?? meta.sourcePlatform)) {
    return Object.keys(existing).length ? existing : null;
  }
  const inferred = normalizeSourceStandardAttributes({
    title: item.title ?? meta.sourceTitleRaw,
    variants: Array.isArray(item.variants) ? item.variants : meta.skuItems,
    metadata: {
      sourceAttributes: Array.isArray(meta.sourceAttributes) ? meta.sourceAttributes : [],
      sourcePackagingRows: Array.isArray(meta.sourcePackagingRows) ? meta.sourcePackagingRows : [],
      categoryPath: Array.isArray(meta.categoryPath) ? meta.categoryPath : [],
      categoryName: meta.categoryName,
      weightG: finiteMetadataNumber(meta.weightG),
      lengthMm: finiteMetadataNumber(meta.lengthMm),
      widthMm: finiteMetadataNumber(meta.widthMm),
      heightMm: finiteMetadataNumber(meta.heightMm),
    },
  });
  return mergeSourceStandardAttributes(existing, inferred as any);
}

export function getSupplyGoodsLookupId(item: { sourceProductId?: string | null; sku?: string | null }): string | null {
  return normalizeProductId(item.sourceProductId) || normalizeProductId(item.sku);
}

export function buildCollectSnapshot(item: {
  id: string;
  title: string;
  sourceProductId?: string | null;
  sku?: string | null;
  sourceUrl?: string | null;
  status: string;
  createdAt: Date;
  updatedAt?: Date;
  purchasePrice?: { toString(): string } | null;
  images?: unknown;
  metadata?: unknown;
}) {
  const meta = (item.metadata && typeof item.metadata === 'object' ? item.metadata : {}) as Record<string, any>;
  return {
    collected: true,
    collectId: item.id,
    title: item.title,
    sourceProductId: item.sourceProductId || null,
    sku: item.sku || null,
    sourceUrl: item.sourceUrl || null,
    status: item.status,
    lastCollectedAt: (item.updatedAt || item.createdAt).toISOString(),
    price: item.purchasePrice?.toString() || null,
    imageCount: Array.isArray(item.images) ? item.images.length : 0,
    listed: item.status === 'listed',
    lastError: meta.lastError || null,
  };
}

function isNonEmptyObject(value: unknown): value is Record<string, any> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function mergeCollectedMetadata(
  existing: unknown,
  incoming: Record<string, unknown>,
): Record<string, unknown> {
  const current = isNonEmptyObject(existing) ? { ...(existing as Record<string, unknown>) } : {};
  const next = { ...current, ...incoming };

  if (current.publishTitleRu) next.publishTitleRu = current.publishTitleRu;
  if (current.publishDescriptionRu) next.publishDescriptionRu = current.publishDescriptionRu;
  if (current.publishOfferId) next.publishOfferId = current.publishOfferId;
  if (current.watermarkedImages) next.watermarkedImages = current.watermarkedImages;
  if (current.watermarkApplied !== undefined) next.watermarkApplied = current.watermarkApplied;

  return next;
}

async function ensureSourceProductProfileForListRow<T extends {
  id: string;
  title?: string | null;
  sourcePlatform?: string | null;
  sourceProductId?: string | null;
  sku?: string | null;
  metadata?: unknown;
  variants?: unknown;
}>(row: T): Promise<T> {
  const meta = metadataRecord(row.metadata);
  if (!isDomesticCollectedSource(row.sourcePlatform ?? meta.sourcePlatform)) return row;
  if (isNonEmptyObject(meta.sourceProductProfile)) return row;

  const sourceProductProfile = buildSourceProductProfile({
    id: row.id,
    title: String(meta.sourceTitleRaw ?? row.title ?? ''),
    sourcePlatform: String(row.sourcePlatform ?? meta.sourcePlatform ?? ''),
    sourceProductId: String(row.sourceProductId ?? row.sku ?? meta.sourceProductId ?? ''),
    metadata: meta,
    variants: row.variants,
  });
  const metadata = {
    ...meta,
    sourceProductProfile: cloneMetadataJson(sourceProductProfile, 200),
  };
  try {
    await prisma.supplyGoods.update({
      where: { id: row.id },
      data: { metadata: metadata as any },
    });
  } catch {
    // Best-effort backfill: the list response already carries the generated profile.
  }
  return { ...row, metadata };
}

async function findExistingCollectedOzonGoods(userId: string, item: {
  sourcePlatform?: unknown;
  sourceProductId?: unknown;
  sku?: unknown;
}) {
  const sourcePlatform = String(item.sourcePlatform || 'ozon').trim().toLowerCase();
  if (sourcePlatform !== 'ozon') return null;

  const lookupId = normalizeProductId(item.sourceProductId || item.sku);
  if (!lookupId) return null;

  return prisma.supplyGoods.findFirst({
    where: {
      userId,
      sourcePlatform: 'ozon',
      OR: [
        { sourceProductId: lookupId },
        { sku: lookupId },
      ],
    },
    orderBy: { updatedAt: 'desc' },
  });
}

export interface SourceOzonCategoryCanonicalContext {
  source: CanonicalSourceOzonCategoryInput;
  profile: SourceProductProfile;
}

export interface AuthoritativeOzonCategoryCatalogSnapshot {
  entries: OzonCategoryCatalogEntry[];
  categoryTree: SourceOzonCategoryTreeNode[];
  catalogRevision: string;
}

export interface SourceOzonCategoryMappingRouteService {
  listVisibleMappings(input: {
    ownerUserId: string;
    source: CanonicalSourceOzonCategoryInput;
  }): Promise<SourceOzonCategoryMappingRecord[]>;
  confirmTenantMapping(input: {
    ownerUserId: string;
    actorUserId: string;
    expectedTransitionVersion: number;
    source: CanonicalSourceOzonCategoryInput;
    target: OfficialOzonCategoryTarget;
  }): Promise<{ mapping: SourceOzonCategoryMappingRecord; idempotent: boolean }>;
}

type LoadAuthoritativeOzonCategoryCatalog = (input: {
  shopId: string;
  fetchTree(language: 'DEFAULT' | 'ZH_HANS'): Promise<SourceOzonCategoryTreeNode[]>;
}) => Promise<AuthoritativeOzonCategoryCatalogSnapshot>;

export interface CollectRoutesOptions {
  featureFlags?: SourceWorkflowFeatureFlagEvaluator;
  sourceListingWorkflowAdapter?: LegacySourceListingWorkflowAdapter;
  findBrowserOneClickReviewProtectedGoods?(input: {
    ownerUserId: string;
    shopId: string;
    supplyGoodsIds: string[];
  }): Promise<string[]>;
  publisherParityObserver?: {
    observe(input: {
      ownerUserId: string;
      shopId: string;
      rolloutRevision: string;
      entrypoint: 'COLLECT_PUBLISH_OZON' | 'BROWSER_ONE_CLICK';
      legacy: {
        endpoint: '/v3/product/import' | '/v1/product/import-by-sku';
        payload: { items: unknown[] };
        itemTrace?: Array<{
          ordinal: number;
          supplyGoodsId: string;
          sourceSkuAlias?: string | null;
        }>;
      };
      drafts: LegacySourceListingDraftPointer[];
    }): Promise<Record<string, unknown>>;
  };
  publisherParityTimeoutMs?: number;
  sourceCaptureService?: {
    ensureLegacyProjection(input: {
      trusted: {
        ownerUserId: string;
        actorUserId: string;
        rolloutRevision: string;
        rolloutStage: Exclude<SourceCaptureRolloutStage, 'off'>;
        ingestChannel: 'LEGACY_ADAPTER';
      };
      item: Record<string, unknown>;
    }): Promise<{ supplyGoodsId: string }>;
    ingestLegacy(input: {
      trusted: {
        ownerUserId: string;
        actorUserId: string;
        rolloutRevision: string;
        rolloutStage: Exclude<SourceCaptureRolloutStage, 'off'>;
        ingestChannel: 'LEGACY_ADAPTER';
      };
      item: Record<string, unknown>;
      supplyGoodsId: string;
    }): Promise<unknown>;
  };
  sourceOzonCategoryMappingService?: SourceOzonCategoryMappingRouteService;
  loadCanonicalSourceOzonCategoryContext?(input: {
    ownerUserId: string;
    supplyGoodsId: string;
  }): Promise<SourceOzonCategoryCanonicalContext | null>;
  loadAuthoritativeOzonCategoryCatalog?: LoadAuthoritativeOzonCategoryCatalog;
}

export interface CollectBatchRequestBody {
  items: any[];
  collectPhase?: string;
  ephemeralListing?: boolean;
  ephemeralListingSource?: string;
}

export interface CollectBatchDependencies {
  featureFlags?: SourceWorkflowFeatureFlagEvaluator;
  sourceCaptureService?: CollectRoutesOptions['sourceCaptureService'];
}

export interface CollectBatchResult {
  statusCode: number;
  body: Record<string, unknown>;
}

/**
 * Persists a browser-collected batch for an already authenticated owner.
 * Both account-token and scoped device routes use this function so the
 * authorization transport cannot change the ownership and validation rules.
 */
export async function collectBatchForOwner(input: {
  ownerUserId: string;
  body: CollectBatchRequestBody;
  dependencies?: CollectBatchDependencies;
  log?: { warn: (metadata: unknown, message: string) => void };
}): Promise<CollectBatchResult> {
  const userId = String(input.ownerUserId || '').trim();
  const body = input.body;
  if (!userId) return { statusCode: 401, body: { code: 0, errorCode: 'invalid_owner', msg: '无效的 ERP 账号' } };
  if (!Array.isArray(body?.items) || !body.items.length) {
    return { statusCode: 400, body: { code: 0, msg: '请提供商品数据' } };
  }
  if (body.items.length > 50) {
    return {
      statusCode: 413,
      body: {
        code: 0,
        errorCode: 'source_collect_batch_limit_exceeded',
        msg: '单次最多提交 50 件商品，请分批重试',
        data: { observedCount: body.items.length, limit: 50, recoverable: true },
      },
    };
  }

  const featureFlags = input.dependencies?.featureFlags || sourceWorkflowFeatureFlags;
  const sourceCaptureService = input.dependencies?.sourceCaptureService || null;
  const captureRollouts = new Map<string, SourceWorkflowFeatureDecision>();
  if (sourceCaptureService) {
    const platforms = [...new Set(body.items.map((item) => (
      String(item?.sourcePlatform || '').trim().toLowerCase()
    )).filter((platform) => platform === '1688'))];
    for (const platform of platforms) {
      let decision: SourceWorkflowFeatureDecision;
      try {
        decision = await featureFlags.evaluate('SOURCE_CAPTURE_V2', { ownerUserId: userId, platform });
      } catch {
        return { statusCode: 503, body: { code: 0, errorCode: 'source_workflow_rollout_unavailable', msg: '来源商品采集策略暂不可用' } };
      }
      captureRollouts.set(platform, decision);
      if (!decision.legacyAllowed) {
        return {
          statusCode: decision.enabled ? 409 : 503,
          body: {
            code: 0,
            errorCode: decision.enabled ? 'source_capture_v2_required' : 'source_workflow_rollout_unavailable',
            msg: decision.enabled ? '该来源商品已启用采集 V2，请升级扩展后重试' : '来源商品采集策略暂不可用',
            rolloutRevision: decision.revision,
          },
        };
      }
    }
  }

  const collectPhase = String(body.collectPhase || 'collect').trim().toLowerCase();
  const shouldUpdateExisting = collectPhase === 'enrichment';
  let saved = 0;
  const errors: { sku?: string; sourceProductId?: string; title?: string; error: string }[] = [];
  for (const item of body.items) {
    try {
      const validationError = validateDomesticCollectPayload(item as Record<string, unknown>);
      if (validationError) throw new Error(validationError);
      const sourceProductId = normalizeProductId(item.sourceProductId || item.sku);
      const sourcePlatform = String(item.sourcePlatform || '').trim().toLowerCase();
      const captureRollout = captureRollouts.get(sourcePlatform) as SourceWorkflowFeatureDecision | null;
      const legacyCaptureTrusted = sourceCaptureService
        && captureRollout?.enabled
        && (captureRollout.captureStage === 'shadow_write' || captureRollout.captureStage === 'dual_read')
        ? {
          ownerUserId: userId,
          actorUserId: userId,
          rolloutRevision: captureRollout.revision,
          rolloutStage: captureRollout.captureStage,
          ingestChannel: 'LEGACY_ADAPTER' as const,
        }
        : null;
      const imageState = await prepareCollectedSourceImageMetadata(item, userId);
      const metadata: Record<string, unknown> = {
        ...buildCollectedGoodsMetadata({ ...item, ...imageState.metadataPatch }),
        ...imageState.metadataPatch,
      };
      if (item.ozonAttributes) metadata.ozonAttributes = item.ozonAttributes;
      if (item.descriptionCategoryId) metadata.descriptionCategoryId = item.descriptionCategoryId;
      if (item.typeId) metadata.typeId = item.typeId;
      if (item.weightG) metadata.weightG = item.weightG;
      if (item.lengthMm) metadata.lengthMm = item.lengthMm;
      if (item.widthMm) metadata.widthMm = item.widthMm;
      if (item.heightMm) metadata.heightMm = item.heightMm;
      if (item.manufacturerName) metadata.manufacturerName = item.manufacturerName;
      if (item.brandName) metadata.brandName = item.brandName;
      if (item.priceText) metadata.priceText = String(item.priceText);
      if (item.unitPriceText) metadata.unitPriceText = String(item.unitPriceText);
      if (item.shippingCny !== undefined) metadata.shippingCny = item.shippingCny;
      if (item.totalCostCny !== undefined) metadata.totalCostCny = item.totalCostCny;
      if (item.priceSourceType) metadata.priceSourceType = String(item.priceSourceType);
      if (item.selectedSku) metadata.selectedSku = item.selectedSku;
      if (item.skuItems) metadata.skuItems = Array.isArray(item.skuItems) ? item.skuItems.slice(0, 100) : item.skuItems;
      if (item.rawSourceProduct) metadata.rawSourceProduct = item.rawSourceProduct;
      if (item.widgetStatesDump) metadata.widgetStatesDump = item.widgetStatesDump;
      const ephemeralListing = body.ephemeralListing === true || item.ephemeralListing === true;
      if (ephemeralListing) {
        metadata.ephemeralListing = true;
        metadata.ephemeralListingSource = String(item.ephemeralListingSource || body.ephemeralListingSource || 'browser-one-click-listing').slice(0, 120);
        metadata.ephemeralListingExpiresAt = new Date(Date.now() + EPHEMERAL_LISTING_TTL_MS).toISOString();
      }
      const hasVariants = Array.isArray(item.variants) && item.variants.length > 0;
      const sourceDescription = sanitizePublishDescription(item.description);
      const priceInfo = await resolveCollectedPrice(item.priceText || item.price, item.currency, item.sourceUrl);
      const displayTitle = resolveCollectedDisplayTitle({
        title: item.title,
        publishTitle: item.publishTitle,
        sourceTitleRaw: item.sourceTitleRaw,
        sourceUrl: item.sourceUrl,
        sourceProductId,
        sku: item.sku,
        sourcePlatform: item.sourcePlatform,
      });
      const ensuredProjection = sourceCaptureService && legacyCaptureTrusted
        ? await sourceCaptureService.ensureLegacyProjection({ trusted: legacyCaptureTrusted, item })
        : null;
      const existing = ensuredProjection
        ? await prisma.supplyGoods.findFirst({ where: { id: ensuredProjection.supplyGoodsId, userId } })
        : shouldUpdateExisting
          ? await findExistingCollectedOzonGoods(userId, { sourcePlatform: item.sourcePlatform, sourceProductId, sku: item.sku })
          : null;
      if (ensuredProjection && !existing) throw new Error('稳定采集投影不存在，请重试');
      const data = {
        title: displayTitle,
        sourceUrl: item.sourceUrl || null,
        sourcePlatform: item.sourcePlatform || 'ozon',
        sourceProductId,
        sku: item.sku || sourceProductId,
        images: imageState.images.length ? imageState.images : undefined,
        purchasePrice: priceInfo.purchasePriceCny,
        currency: 'CNY',
        originalPrice: priceInfo.originalPrice,
        originalCurrency: priceInfo.originalCurrency,
        exchangeRateUsed: priceInfo.exchangeRateUsed,
        priceNeedsReview: priceInfo.needsReview,
        notes: sourceDescription.slice(0, 500) || null,
        metadata: Object.keys(metadata).length ? (metadata as any) : undefined,
        variants: hasVariants ? (item.variants as any) : undefined,
        modelId: item.modelId ? String(item.modelId) : null,
        status: 'collected',
      };
      const persisted = existing
        ? await prisma.supplyGoods.update({ where: { id: existing.id }, data: { ...data, metadata: mergeCollectedMetadata(existing.metadata, metadata) as any } })
        : await prisma.supplyGoods.create({ data: { user: { connect: { id: userId } }, ...data } });
      if (sourceCaptureService && legacyCaptureTrusted) {
        try {
          await sourceCaptureService.ingestLegacy({ trusted: legacyCaptureTrusted, item, supplyGoodsId: persisted.id });
        } catch (caught) {
          input.log?.warn({ err: caught, sourcePlatform, sourceProductId }, 'source capture V2 shadow write failed');
        }
      }
      saved++;
    } catch (e: any) {
      const errMsg = (e?.message ? String(e.message) : '未知错误').slice(0, 300);
      errors.push({
        sku: item.sku ? String(item.sku) : undefined,
        sourceProductId: item.sourceProductId ? String(item.sourceProductId) : undefined,
        title: item.title ? String(item.title).slice(0, 100) : undefined,
        error: errMsg,
      });
    }
  }
  return {
    statusCode: 200,
    body: {
      code: saved > 0 ? 1 : 0,
      msg: saved > 0
        ? (errors.length ? `成功采集 ${saved} 件商品，${errors.length} 件失败` : `成功采集 ${saved} 件商品`)
        : (errors.length ? `采集失败：${errors[0]!.error}` : '采集失败'),
      data: { saved, errors },
    },
  };
}


class SourceOzonCategoryRouteError extends Error {
  constructor(
    readonly errorCode: string,
    readonly statusCode: number,
    message: string,
  ) {
    super(message);
    this.name = 'SourceOzonCategoryRouteError';
  }
}

const sourceOzonCategoryConfirmationSchema = z.object({
  shopId: z.string().trim().min(1).max(200),
  categoryId: z.number().int().positive(),
  typeId: z.number().int().positive(),
  expectedCatalogRevision: z.string().trim().min(1).max(200),
  expectedTransitionVersion: z.number().int().nonnegative(),
});

async function loadLiveAuthoritativeOzonCategoryCatalog(input: {
  shopId: string;
  fetchTree(language: 'DEFAULT' | 'ZH_HANS'): Promise<SourceOzonCategoryTreeNode[]>;
}): Promise<AuthoritativeOzonCategoryCatalogSnapshot> {
  const [defaultTree, zhHansTree] = await Promise.all([
    input.fetchTree('DEFAULT'),
    input.fetchTree('ZH_HANS'),
  ]);
  const entries = buildMergedOzonCategoryCatalog(defaultTree, zhHansTree);
  return {
    entries,
    categoryTree: defaultTree,
    catalogRevision: deriveOzonCategoryCatalogRevision(entries),
  };
}

function selectableOfficialOzonCategoryTarget(
  snapshot: AuthoritativeOzonCategoryCatalogSnapshot,
  categoryId: number,
  typeId: number,
): OfficialOzonCategoryTarget | null {
  const entry = snapshot.entries.find((candidate) => (
    candidate.descriptionCategoryId === categoryId
    && candidate.typeId === typeId
    && candidate.disabled !== true
    && candidate.selectable !== false
  ));
  if (!entry) return null;
  const categoryName = String(entry.categoryNameRu || '').trim();
  const typeName = String(entry.typeNameRu || '').trim();
  if (!categoryName || !typeName) return null;
  return {
    categoryId,
    typeId,
    categoryName,
    typeName,
    catalogRevision: snapshot.catalogRevision,
  };
}

const SOURCE_OZON_CATEGORY_CONFIRMATION_V2 = 'source-ozon-category-confirmed/v2';
const SOURCE_OZON_CATEGORY_CONFIRMATION_LEGACY_V1 = 'source-ozon-category-confirmed/legacy-v1';

function sourcePublishCategoryItemLabel(item: { id: string; sku?: unknown; title?: unknown }): string {
  return String(item.sku || item.title || item.id).trim() || item.id;
}

function sourcePublishCategoryGateError(
  errorCode: 'source_ozon_category_confirmation_required'
    | 'source_ozon_category_confirmation_mismatch'
    | 'source_ozon_category_confirmation_stale',
  statusCode: 409 | 422,
  item: { id: string; sku?: unknown; title?: unknown },
  message: string,
): SourceOzonCategoryRouteError {
  return new SourceOzonCategoryRouteError(
    errorCode,
    statusCode,
    `${sourcePublishCategoryItemLabel(item)}: ${message}`,
  );
}

async function assertSourcePublishCategoryConfirmations(input: {
  ownerUserId: string;
  items: Array<{
    id: string;
    sku?: unknown;
    title?: unknown;
    sourcePlatform?: unknown;
    metadata?: unknown;
  }>;
  fallbackCategoryId?: unknown;
  fallbackTypeId?: unknown;
  preferItemCategory: boolean;
  catalogSnapshot: AuthoritativeOzonCategoryCatalogSnapshot;
  mappingService?: SourceOzonCategoryMappingRouteService;
  loadCanonicalContext?(input: {
    ownerUserId: string;
    supplyGoodsId: string;
  }): Promise<SourceOzonCategoryCanonicalContext | null>;
}): Promise<void> {
  for (const item of input.items) {
    const effective = resolveItemPublishCategory(
      item,
      input.fallbackCategoryId,
      input.fallbackTypeId,
      input.preferItemCategory,
    );
    if (!selectableOfficialOzonCategoryTarget(
      input.catalogSnapshot,
      effective.categoryId,
      effective.typeId,
    )) {
      throw sourcePublishCategoryGateError(
        'source_ozon_category_confirmation_mismatch',
        422,
        item,
        `Ozon 类目/type ${effective.categoryId}/${effective.typeId} 不在当前可用官方目录中`,
      );
    }

    const confirmed = metadataRecord(metadataRecord(item.metadata).sourceOzonCategoryConfirmed);
    const version = String(confirmed.version || '').trim();
    if (!version) {
      throw sourcePublishCategoryGateError(
        'source_ozon_category_confirmation_required',
        409,
        item,
        '发布前必须先确认 Ozon 类目',
      );
    }
    if (positiveInt(confirmed.categoryId) !== effective.categoryId
      || positiveInt(confirmed.typeId) !== effective.typeId) {
      throw sourcePublishCategoryGateError(
        'source_ozon_category_confirmation_mismatch',
        422,
        item,
        '已确认类目与当前发布类目不一致，请重新确认',
      );
    }
    if (String(confirmed.catalogRevision || '').trim() !== input.catalogSnapshot.catalogRevision) {
      throw sourcePublishCategoryGateError(
        'source_ozon_category_confirmation_stale',
        409,
        item,
        'Ozon 类目目录已更新，请刷新候选并重新确认',
      );
    }

    if (version === SOURCE_OZON_CATEGORY_CONFIRMATION_LEGACY_V1) {
      if (String(confirmed.signature || '').trim() !== sourceCategorySignature(item)) {
        throw sourcePublishCategoryGateError(
          'source_ozon_category_confirmation_stale',
          409,
          item,
          '来源商品分类已变化，请重新确认 Ozon 类目',
        );
      }
      continue;
    }
    if (version !== SOURCE_OZON_CATEGORY_CONFIRMATION_V2) {
      throw sourcePublishCategoryGateError(
        'source_ozon_category_confirmation_required',
        409,
        item,
        '类目确认版本无效，请重新确认 Ozon 类目',
      );
    }
    if (!input.mappingService || !input.loadCanonicalContext) {
      throw sourcePublishCategoryGateError(
        'source_ozon_category_confirmation_stale',
        409,
        item,
        '无法验证当前类目确认，请刷新后重试',
      );
    }

    let canonicalContext: SourceOzonCategoryCanonicalContext | null;
    try {
      canonicalContext = await input.loadCanonicalContext({
        ownerUserId: input.ownerUserId,
        supplyGoodsId: item.id,
      });
    } catch {
      canonicalContext = null;
    }
    if (!canonicalContext) {
      throw sourcePublishCategoryGateError(
        'source_ozon_category_confirmation_stale',
        409,
        item,
        '来源采集快照已失效，请重新采集并确认类目',
      );
    }

    const identity = deriveSourceOzonCategoryIdentity(canonicalContext.source);
    const confirmedTransitionVersion = Number(confirmed.transitionVersion);
    const canonicalProjectionMatches = String(confirmed.signature || '').trim() === identity.sourceSignature
      && String(confirmed.sourceSnapshotId || '').trim() === identity.snapshotId
      && String(confirmed.sourceProfileHash || '').trim() === identity.profileHash
      && Number.isSafeInteger(confirmedTransitionVersion)
      && confirmedTransitionVersion > 0;
    if (!canonicalProjectionMatches) {
      throw sourcePublishCategoryGateError(
        'source_ozon_category_confirmation_stale',
        409,
        item,
        '来源商品证据已变化，请重新确认 Ozon 类目',
      );
    }

    let visibleMappings: SourceOzonCategoryMappingRecord[];
    try {
      visibleMappings = await input.mappingService.listVisibleMappings({
        ownerUserId: input.ownerUserId,
        source: canonicalContext.source,
      });
    } catch {
      visibleMappings = [];
    }
    const mappingId = String(confirmed.mappingId || '').trim();
    const currentMapping = visibleMappings.find((mapping) => mapping.id === mappingId);
    const mappingMatches = !!currentMapping
      && currentMapping.status === 'ACTIVE'
      && currentMapping.sourceSignature === identity.sourceSignature
      && currentMapping.sourceSnapshotId === identity.snapshotId
      && currentMapping.sourceProfileHash === identity.profileHash
      && currentMapping.targetCategoryId === effective.categoryId
      && currentMapping.targetTypeId === effective.typeId
      && currentMapping.catalogRevision === input.catalogSnapshot.catalogRevision
      && currentMapping.transitionVersion === confirmedTransitionVersion
      && (
        (currentMapping.scope === 'TENANT'
          && currentMapping.scopeKey === `tenant:${input.ownerUserId}`
          && currentMapping.ownerUserId === input.ownerUserId)
        || (currentMapping.scope === 'GLOBAL'
          && currentMapping.scopeKey === 'global'
          && currentMapping.ownerUserId === null
          && !!currentMapping.reviewedByUserId
          && !!currentMapping.reviewedAt)
      );
    if (!mappingMatches) {
      throw sourcePublishCategoryGateError(
        'source_ozon_category_confirmation_stale',
        409,
        item,
        '类目映射已变化，请刷新候选并重新确认',
      );
    }
  }
}

function mappingRouteError(reply: FastifyReply, caught: unknown) {
  const credentialError = findSourceWorkflowOzonCredentialsUnavailableError(caught);
  if (credentialError) {
    return reply.status(credentialError.statusCode).send({
      code: 0,
      errorCode: credentialError.code,
      msg: credentialError.message,
    });
  }
  if (caught instanceof SourceOzonCategoryRouteError) {
    return reply.status(caught.statusCode).send({
      code: 0,
      errorCode: caught.errorCode,
      msg: caught.message,
    });
  }
  if (caught instanceof SourceOzonCategoryContextError) {
    return reply.status(caught.statusCode).send({
      code: 0,
      errorCode: 'source_capture_v2_required',
      msg: caught.message,
    });
  }
  if (caught instanceof SourceOzonCategoryMappingError) {
    return reply.status(caught.statusCode).send({
      code: 0,
      errorCode: caught.code,
      msg: caught.message,
    });
  }
  if (caught instanceof OzonAttributeDefinitionsRequiredError) {
    return reply.status(caught.statusCode).send({
      code: 0,
      errorCode: caught.code,
      msg: caught.message,
    });
  }
  throw caught;
}

function toOzonCategoryAttributeDefinition(definition: OzonAttributeDefinition) {
  return {
    id: definition.id,
    name: definition.name,
    description: definition.description,
    type: definition.type,
    is_collection: definition.isCollection,
    is_required: definition.isRequired,
    ...(definition.dictionaryId ? { dictionary_id: definition.dictionaryId } : {}),
  };
}

async function mergeSourceOzonCategoryMetadata(input: {
  ownerUserId: string;
  supplyGoodsId: string;
  metadataPatch: Record<string, unknown>;
}): Promise<Record<string, unknown>> {
  const rows = await prisma.$queryRaw<Array<{ metadata: unknown }>>(Prisma.sql`
    UPDATE "supply_goods"
    SET "metadata" = COALESCE("metadata", '{}'::jsonb)
          || CAST(${JSON.stringify(input.metadataPatch)} AS jsonb),
        "updated_at" = CURRENT_TIMESTAMP
    WHERE "id" = ${input.supplyGoodsId}
      AND "user_id" = ${input.ownerUserId}
    RETURNING "metadata"
  `);
  const metadata = rows[0]?.metadata;
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) {
    throw new SourceOzonCategoryRouteError(
      'source_ozon_category_projection_failed',
      500,
      'Ozon 类目确认已记录，但兼容投影失败，请重试',
    );
  }
  return metadata as Record<string, unknown>;
}

function sendSourceWorkflowLegacyPublishError(reply: FastifyReply, caught: unknown) {
  if (!(caught instanceof SourceWorkflowLegacyPublishError)) throw caught;
  return reply.status(caught.statusCode).send({
    code: 0,
    errorCode: caught.code,
    msg: caught.message,
    rolloutRevision: caught.decision.revision,
  });
}

export async function collectRoutes(app: FastifyInstance, options: CollectRoutesOptions = {}) {
  const featureFlags = options.featureFlags || sourceWorkflowFeatureFlags;
  const sourceListingWorkflowAdapter = options.sourceListingWorkflowAdapter
    || getDefaultLegacySourceListingWorkflowAdapter();
  const findBrowserOneClickReviewProtectedGoods = options.findBrowserOneClickReviewProtectedGoods
    || ((input) => findBrowserOneClickReviewProtectedSupplyGoodsIds(prisma, input));
  const publisherParityObserver = options.publisherParityObserver;
  const publisherParityTimeoutMs = Number.isFinite(options.publisherParityTimeoutMs)
    ? Math.max(10, Math.min(5_000, Number(options.publisherParityTimeoutMs)))
    : 2_000;
  const sourceCaptureService = options.sourceCaptureService;
  const sourceOzonCategoryMappingService = options.sourceOzonCategoryMappingService;
  const loadCanonicalSourceOzonCategoryContext = options.loadCanonicalSourceOzonCategoryContext;
  const loadAuthoritativeOzonCategoryCatalog = options.loadAuthoritativeOzonCategoryCatalog
    || loadLiveAuthoritativeOzonCategoryCatalog;
  app.addHook('preHandler', authenticate);

  // 扩展查询：某 SKU 是否已被当前用户采集（用于 ozon.ru 列表页 overlay）
  app.get('/status', async (request, reply) => {
    const { userId } = (request as any).user;
    const query = request.query as { sku?: string };
    const sku = String(query.sku || '').trim();
    if (!sku) {
      return reply.status(400).send({ code: 0, msg: '缺少 sku 参数' });
    }
    const ids = await findVisibleSupplyGoodsIdsBySku(userId, [sku], 1);
    const goods = ids[0]
      ? await prisma.supplyGoods.findFirst({
        where: { id: ids[0], userId },
        select: { id: true, title: true, status: true },
      })
      : null;
    return reply.send({
      code: 1,
      data: {
        collected: !!goods,
        shopName: goods?.title?.slice(0, 30) || null,
        status: goods?.status || null,
      },
    });
  });

  // 批量快照：扩展列表页用，返回多个 SKU 的采集状态
  app.post('/batch-snapshot', async (request, reply) => {
    const { userId } = (request as any).user;
    const body = request.body as { skus: string[] };

    if (!body?.skus?.length) {
      return reply.status(400).send({ code: 0, msg: '缺少 skus 参数' });
    }

    const skus = Array.from(new Set(body.skus.map((sku) => String(sku || '').trim()).filter(Boolean))).slice(0, 100); // 限制最多 100 个
    if (!skus.length) {
      return reply.status(400).send({ code: 0, msg: '缺少 skus 参数' });
    }

    const ids = await findVisibleSupplyGoodsIdsBySku(userId, skus);
    const rawRecords = ids.length
      ? await prisma.supplyGoods.findMany({
        where: {
          userId,
          id: { in: ids },
        },
        select: {
          id: true,
          sourceProductId: true,
          sku: true,
          title: true,
          sourceUrl: true,
          status: true,
          createdAt: true,
          updatedAt: true,
          purchasePrice: true,
          images: true,
          metadata: true,
        },
      })
      : [];
    const byId = new Map(rawRecords.map((record) => [record.id, record]));
    const records = ids
      .map((id) => byId.get(id))
      .filter((record): record is (typeof rawRecords)[number] => Boolean(record));

    const result: Record<string, any> = {};
    for (const r of records) {
      const key = getSupplyGoodsLookupId(r);
      if (!key || result[key]) continue;
      result[key] = buildCollectSnapshot(r);
    }

    return reply.send({ code: 1, data: result });
  });

  app.get('/randomize-config', async () => {
    const cfg = await getRandomizeConfig();
    return {
      code: 1,
      msg: 'ok',
      data: {
        enabled: cfg.enabled,
        randomOfferId: cfg.randomOfferId,
        dimensionJitterMm: cfg.dimensionJitterMm,
        dimensionMinMm: cfg.dimensionMinMm,
        weightBuckets: cfg.weightBuckets.map(([min, max]) => `${min}-${max}`).join(','),
      },
    };
  });

  app.get('/', async (request) => {
    const { userId } = (request as any).user;
    const query = request.query as { status?: string; search?: string; offset?: string; limit?: string; sourceGroup?: string; includeEphemeral?: string };
    void purgeExpiredEphemeralListingRecords(userId);

    const where: Record<string, unknown> = { userId };
    if (query.status) where.status = query.status;
    const sourceGroup = String(query.sourceGroup || '').trim().toLowerCase();
    if (sourceGroup === 'source') {
      where.sourcePlatform = { in: ['1688', 'pdd', 'taobao', 'tmall', 'xianyu', 'goofish'] };
    } else if (sourceGroup === 'ozon') {
      where.sourcePlatform = 'ozon';
    }
    if (query.search) {
      where.OR = [
        { title: { contains: query.search, mode: 'insensitive' } },
        { sku: { contains: query.search, mode: 'insensitive' } },
        { sourceProductId: { contains: query.search, mode: 'insensitive' } },
      ];
    }

    const offset = Math.max(0, Number(query.offset) || 0);
    const limit = Math.min(50, Math.max(1, Number(query.limit) || 20));
    const { total, rows } = query.includeEphemeral === '1'
      ? {
        total: await prisma.supplyGoods.count({ where: where as any }),
        rows: await prisma.supplyGoods.findMany({
          where: where as any,
          skip: offset,
          take: limit,
          orderBy: { updatedAt: 'desc' },
        }),
      }
      : await findVisibleSupplyGoodsPage({
        userId,
        status: query.status,
        sourceGroup,
        search: query.search,
        offset,
        limit,
      });

    const hydratedRows = await Promise.all(rows.map((row) => ensureSourceProductProfileForListRow(row)));

    return {
      code: 1,
      msg: 'ok',
      data: {
        total,
        rows: hydratedRows.map((r) => ({
          ...r,
          purchasePrice: r.purchasePrice?.toString() ?? null,
          originalPrice: r.originalPrice?.toString() ?? null,
          exchangeRateUsed: r.exchangeRateUsed?.toString() ?? null,
          titleSuggestion: suggestNeutralOzonPublishTitle(r),
        })),
      },
    };
  });

  app.post('/', async (request, reply) => {
    const { userId } = (request as any).user;
    const parsed = collectSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ code: 0, msg: parsed.error.issues[0]?.message ?? '参数错误' });
    }

    const d = parsed.data;
    const validationError = validateDomesticCollectPayload(d as Record<string, unknown>);
    if (validationError) {
      return reply.status(400).send({ code: 0, msg: validationError });
    }
    const sourceProductId = normalizeProductId(d.sourceProductId || d.sku);
    const weightNote = d.weightG ? `重量: ${d.weightG}g` : (d.weight ? `重量: ${d.weight}g` : '');
    const sourceDescription = sanitizePublishDescription(d.description);
    const notes = [weightNote, sourceDescription.slice(0, 500)].filter(Boolean).join('\n') || null;
    const imageState = await prepareCollectedSourceImageMetadata(d, userId);
    const metadata: Record<string, unknown> = {
      ...buildCollectedGoodsMetadata({ ...d, ...imageState.metadataPatch }),
      ...imageState.metadataPatch,
    };
    const collectedVariants = Array.isArray(d.variants) && d.variants.length
      ? d.variants
      : (Array.isArray(d.skuItems) && d.skuItems.length ? d.skuItems : undefined);
    const displayTitle = resolveCollectedDisplayTitle({
      title: d.title,
      publishTitle: d.publishTitle,
      sourceTitleRaw: d.sourceTitleRaw,
      sourceUrl: d.sourceUrl,
      sourceProductId,
      sku: d.sku,
      sourcePlatform: d.sourcePlatform,
    });

    const priceInfo = await resolveCollectedPrice(d.priceText || (d.price != null ? String(d.price) : undefined), d.currency, d.sourceUrl);
    const item = await prisma.supplyGoods.create({
      data: {
        user: { connect: { id: userId } },
        title: displayTitle,
        sourceUrl: d.sourceUrl || null,
        sourcePlatform: d.sourcePlatform || 'ozon',
        sourceProductId,
        sku: d.sku || sourceProductId,
        images: imageState.images.length ? imageState.images : undefined,
        purchasePrice: priceInfo.purchasePriceCny,
        currency: 'CNY',
        originalPrice: priceInfo.originalPrice,
        originalCurrency: priceInfo.originalCurrency,
        exchangeRateUsed: priceInfo.exchangeRateUsed,
        priceNeedsReview: priceInfo.needsReview,
        notes,
        metadata: Object.keys(metadata).length ? (metadata as any) : undefined,
        variants: collectedVariants as any,
        modelId: d.modelId || null,
        status: 'collected',
      },
    });

    return reply.send({ code: 1, msg: '采集成功', data: { id: item.id } });
  });

  app.post('/batch', { bodyLimit: 10 * 1024 * 1024 }, async (request, reply) => {
    const { userId } = (request as any).user;
    const body = request.body as {
      items: any[];
      collectPhase?: string;
      ephemeralListing?: boolean;
      ephemeralListingSource?: string;
    };

    const result = await collectBatchForOwner({
      ownerUserId: userId,
      body,
      dependencies: {
        featureFlags,
        sourceCaptureService,
      },
      log: request.log,
    });
    return reply.status(result.statusCode).send(result.body);

  });

  app.post('/:id/videos/retransfer', async (request, reply) => {
    const { userId } = (request as any).user;
    const { id } = request.params as { id: string };
    const body = (request.body || {}) as { shopId?: string };
    const shopId = String(body.shopId || '').trim();
    const item = await prisma.supplyGoods.findFirst({ where: { id, userId } });
    if (!item) return reply.status(404).send({ code: 0, msg: '商品不存在' });
    if (shopId) {
      const shop = await prisma.shop.findFirst({ where: { id: shopId, userId, platform: 'OZON' } });
      if (!shop) return reply.status(400).send({ code: 0, msg: '请选择有效的 OZON 店铺' });
    }
    const meta = metadataRecord(item.metadata);
    const sourcePlatform = item.sourcePlatform || meta.sourcePlatform;
    if (!isDomesticCollectedSource(sourcePlatform)) {
      return reply.status(400).send({ code: 0, msg: '只有 1688/PDD/淘宝/闲鱼货源商品支持视频重新转存' });
    }
    const sourceVideos = getCollectedSourceVideos(item);
    const retryVideos = sourceVideosNeedingRetransfer(sourceVideos);
    if (!retryVideos.length) {
      return reply.send({
        code: 1,
        msg: '没有需要重新转存的视频',
        data: { item: collectItemResponse(item) },
      });
    }

    const videoTransfer = await transferSourceProductVideos({
      sourceVideos: retryVideos,
      sourcePlatform,
      userId,
      ...(shopId ? { shopId } : {}),
    });
    meta.sourceVideos = mergeRetransferredSourceVideos(sourceVideos, retryVideos, videoTransfer.videos);
    if (videoTransfer.diagnostic) {
      meta.sourceVideoTransfer = {
        ...videoTransfer.diagnostic,
        manualRetry: true,
        retriedAt: new Date().toISOString(),
      };
    }
    const updated = await prisma.supplyGoods.update({
      where: { id },
      data: { metadata: meta as any },
    });
    const diagnostic = videoTransfer.diagnostic;
    const attempted = Number(diagnostic?.attempted || 0);
    const transferred = Number(diagnostic?.transferred || 0);
    const failed = Array.isArray(diagnostic?.errors) ? diagnostic.errors.length : 0;
    if (attempted > 0 && transferred === 0 && failed > 0) {
      const firstError = String(diagnostic?.errors?.[0]?.error || '').trim();
      return reply.send({
        code: 0,
        msg: firstError ? `视频重新转存失败: ${firstError}` : '视频重新转存失败',
        data: { item: collectItemResponse(updated) },
      });
    }
    return reply.send({
      code: 1,
      msg: failed > 0 ? `视频重新转存部分完成，失败 ${failed} 个` : '视频重新转存完成',
      data: { item: collectItemResponse(updated) },
    });
  });

  app.post('/:id/list', async (request, reply) => {
    const { userId } = (request as any).user;
    const { id } = request.params as { id: string };

    const item = await prisma.supplyGoods.findFirst({ where: { id, userId } });
    if (!item) return reply.status(404).send({ code: 0, msg: '商品不存在' });

    await prisma.supplyGoods.update({ where: { id }, data: { status: 'listed' } });
    return reply.send({ code: 1, msg: '已标记为上架', data: { id } });
  });

  app.put('/:id', async (request, reply) => {
    const { userId } = (request as any).user;
    const { id } = request.params as { id: string };
    const body = request.body as Record<string, unknown>;

    const item = await prisma.supplyGoods.findFirst({ where: { id, userId } });
    if (!item) return reply.status(404).send({ code: 0, msg: '商品不存在' });

    const data: Record<string, unknown> = {};
    if (body.title !== undefined) data.title = String(body.title);
    if (body.purchasePrice !== undefined) data.purchasePrice = body.purchasePrice ? parseFloat(String(body.purchasePrice)) : null;
    if (body.currency !== undefined) data.currency = String(body.currency);
    if (body.sku !== undefined) data.sku = String(body.sku);
    if (body.notes !== undefined) data.notes = body.notes ? String(body.notes).slice(0, 2000) : null;
    if (body.status !== undefined) data.status = String(body.status);
    if (body.images !== undefined) data.images = Array.isArray(body.images) ? body.images : null;
    if (body.sourceUrl !== undefined) data.sourceUrl = body.sourceUrl ? String(body.sourceUrl) : null;
    if (body.publishTitle !== undefined || body.publishOfferId !== undefined) {
      const meta: Record<string, unknown> = item.metadata && typeof item.metadata === 'object' ? { ...(item.metadata as any) } : {};
      if (body.publishTitle !== undefined) {
        const publishTitle = String(body.publishTitle || '').trim();
        if (publishTitle) {
          meta.publishTitleRu = publishTitle;
          if (containsRussianText(publishTitle)) delete meta.titleNeedsReview;
        } else delete meta.publishTitleRu;
      }
      if (body.publishOfferId !== undefined) {
        const publishOfferId = String(body.publishOfferId || '').trim();
        if (publishOfferId) meta.publishOfferId = publishOfferId;
        else delete meta.publishOfferId;
      }
      data.metadata = meta as any;
    }

    await prisma.supplyGoods.update({ where: { id }, data: data as any });
    return reply.send({ code: 1, msg: '已更新' });
  });

  app.post('/:id/ai-content-draft', async (request, reply) => {
    const { userId, actorUserId } = (request as any).user;
    const { id } = request.params as { id: string };
    const parsed = productContentDraftSchema.safeParse(request.body || {});
    if (!parsed.success) return reply.status(400).send({ code: 0, msg: parsed.error.errors[0]?.message || '参数错误' });

    const item = await prisma.supplyGoods.findFirst({ where: { id, userId } });
    if (!item) return reply.status(404).send({ code: 0, msg: '商品不存在' });

    const enabled = await getConfig('ai_product_generation_enabled');
    const provider = await getConfig('ai_provider');
    const baseUrl = String(await getConfig('ai_base_url') || '').trim();
    const apiKey = String(await getConfig('ai_api_key') || '').trim();
    const model = String(await getConfig('ai_model') || '').trim();
    const titleModel = String(await getConfig('ai_product_title_model') || '').trim();
    const descriptionModel = String(await getConfig('ai_product_description_model') || '').trim();
    const providerLabel = String(await getConfig('ai_provider_label') || '').trim();
    const timeoutMs = Number(await getConfig('ai_timeout_ms')) || 30000;
    const titlePrompt = String(await getConfig('ai_product_title_prompt') || '').trim();
    const descriptionPrompt = String(await getConfig('ai_product_description_prompt') || '').trim();
    const userDailyProductGenerationLimit = Number(await getConfig('ai_user_daily_product_generation_limit')) || 0;

    const result = await generateProductContentDraft({
      item,
      actorUserId: String(actorUserId || userId),
      fields: parsed.data.fields as ProductContentField[],
      config: {
        enabled,
        provider,
        baseUrl,
        apiKey,
        model,
        titleModel,
        descriptionModel,
        providerLabel,
        timeoutMs,
        titlePrompt,
        descriptionPrompt,
        userDailyProductGenerationLimit,
      },
      cacheStore: createPrismaAiTranslationCacheStore(prisma),
      usageStore: createPrismaAiUsageStore(prisma),
      generateText: generateAiText,
    });

    if (!result.ok) {
      return reply.status(400).send({ code: 0, msg: result.error, data: { drafts: result.drafts, limit: result.limit } });
    }

    const meta = metadataRecord(item.metadata);
    const aiContentDrafts = metadataRecord(meta.aiContentDrafts);
    for (const [field, draft] of Object.entries(result.drafts)) {
      aiContentDrafts[field] = draft;
    }
    meta.aiContentDrafts = aiContentDrafts;
    const applyResult = parsed.data.applyToPublish
      ? applyAiContentDraftsToPublishMetadata(meta)
      : { metadata: meta, applied: [] };
    const updated = await prisma.supplyGoods.update({
      where: { id },
      data: { metadata: applyResult.metadata as any },
    });

    return reply.send({
      code: 1,
      msg: 'AI 商品内容草稿已生成',
      data: {
        item: {
          ...updated,
          purchasePrice: updated.purchasePrice?.toString() ?? null,
          originalPrice: updated.originalPrice?.toString() ?? null,
          exchangeRateUsed: updated.exchangeRateUsed?.toString() ?? null,
        },
        drafts: result.drafts,
        applied: applyResult.applied,
        limit: result.limit,
      },
    });
  });

  app.post('/:id/variants/batch-delete', async (request, reply) => {
    const { userId } = (request as any).user;
    const { id } = request.params as { id: string };
    const parsed = batchDeleteVariantsSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ code: 0, msg: parsed.error.issues[0]?.message ?? '参数错误' });
    }

    const item = await prisma.supplyGoods.findFirst({ where: { id, userId } });
    if (!item) return reply.status(404).send({ code: 0, msg: '商品不存在' });

    const result = removeVariantsBySkus(item.variants, parsed.data.skus);
    if (!result.removed) {
      return reply.status(404).send({ code: 0, msg: '未找到要删除的变体 SKU', data: { missingSkus: result.missingSkus } });
    }

    await prisma.supplyGoods.update({
      where: { id },
      data: { variants: result.variants.length ? (result.variants as any) : null as any },
    });

    return reply.send({
      code: 1,
      msg: `已删除 ${result.removed} 个变体`,
      data: { count: result.variants.length, removed: result.removed, missingSkus: result.missingSkus },
    });
  });

  app.delete('/:id/variants/:sku', async (request, reply) => {
    const { userId } = (request as any).user;
    const { id, sku } = request.params as { id: string; sku: string };

    const item = await prisma.supplyGoods.findFirst({ where: { id, userId } });
    if (!item) return reply.status(404).send({ code: 0, msg: '商品不存在' });

    const result = removeVariantsBySkus(item.variants, [sku]);
    if (!result.removed) {
      return reply.status(404).send({ code: 0, msg: '未找到该变体 SKU' });
    }

    await prisma.supplyGoods.update({
      where: { id },
      data: { variants: result.variants.length ? (result.variants as any) : null as any },
    });

    return reply.send({ code: 1, msg: '已删除变体', data: { count: result.variants.length } });
  });

  app.post('/batch-price', async (request, reply) => {
    const { userId } = (request as any).user;
    const body = request.body as { items: { id: string; price: number }[]; markupPct?: number };

    if (!body?.items?.length && !body?.markupPct) {
      return reply.status(400).send({ code: 0, msg: '请提供价格数据' });
    }

    if (body.markupPct && body.items?.length) {
      let updated = 0;
      for (const { id, price } of body.items) {
        const item = await prisma.supplyGoods.findFirst({ where: { id, userId } });
        if (!item) continue;
        const newPrice = Math.round(price * (1 + body.markupPct / 100) * 100) / 100;
        await prisma.supplyGoods.update({ where: { id }, data: { purchasePrice: newPrice } });
        updated++;
      }
      return reply.send({ code: 1, msg: `已更新 ${updated} 件商品价格（加价 ${body.markupPct}%）` });
    }

    if (body.items?.length) {
      let updated = 0;
      for (const { id, price } of body.items) {
        const item = await prisma.supplyGoods.findFirst({ where: { id, userId } });
        if (!item) continue;
        await prisma.supplyGoods.update({ where: { id }, data: { purchasePrice: price } });
        updated++;
      }
      return reply.send({ code: 1, msg: `已更新 ${updated} 件商品价格` });
    }

    return reply.send({ code: 0, msg: '无有效数据' });
  });

  app.post('/batch-import', async (request, reply) => {
    const { userId } = (request as any).user;
    const body = request.body as { skuData: string; markupPct?: number };

    if (!body?.skuData?.trim()) {
      return reply.status(400).send({ code: 0, msg: '请输入SKU数据（每行格式: SKU,价格）' });
    }

    const lines = body.skuData.trim().split('\n').filter(Boolean);
    let saved = 0;
    for (const line of lines.slice(0, 200)) {
      const parts = line.split(',').map((s) => s.trim());
      const sku = parts[0];
      let price = parseFloat(parts[1] || '0');
      if (!sku) continue;
      if (body.markupPct && price > 0) {
        price = Math.round(price * (1 + body.markupPct / 100) * 100) / 100;
      }
      const existing = await prisma.supplyGoods.findFirst({ where: { userId, sku } });
      if (existing) {
        await prisma.supplyGoods.update({
          where: { id: existing.id },
          data: { purchasePrice: price > 0 ? price : undefined },
        });
      } else {
        await prisma.supplyGoods.create({
          data: {
            user: { connect: { id: userId } },
            title: `SKU: ${sku}`,
            sku,
            purchasePrice: price > 0 ? price : null,
            currency: 'CNY',
            sourcePlatform: 'ozon',
            status: 'collected',
          },
        });
      }
      saved++;
    }

    return reply.send({ code: 1, msg: `已导入 ${saved} 条SKU数据`, data: { saved } });
  });

  // 改款表单预填：按 supplyGoods ids 拉源数据 + 推断分类/类型/属性
  app.post('/clone-prefill', async (request, reply) => {
    const { userId } = (request as any).user;
    const body = request.body as { ids: string[] };
    if (!body?.ids?.length) return reply.status(400).send({ code: 0, msg: '缺少 ids' });

    const items = await prisma.supplyGoods.findMany({
      where: { id: { in: body.ids }, userId },
    });

    const data = items.map((it) => {
      const meta = (it.metadata as any) || {};
      const variants = enrichOzonVariantSpecs(Array.isArray(it.variants) ? (it.variants as any[]) : []);
      const sourceImages = meta.watermarkedImages?.length
        ? meta.watermarkedImages
        : Array.isArray(it.images) ? (it.images as string[]) : [];
      return {
        id: it.id,
        updatedAt: it.updatedAt,
        title: it.title,
        description: resolvePublishDescription(it),
        sku: it.sku,
        sourceUrl: it.sourceUrl,
        purchasePrice: it.purchasePrice ? String(it.purchasePrice) : null,
        currency: it.currency,
        images: sourceImages,
        variants: variants.map((v) => ({
          sku: v.sku,
          attrs: v.attrs || {},
          price: v.price || null,
          stock: v.stock || 0,
          images: v.images || [],
        })),
        publishTitle: meta.publishTitleRu || null,
        titleNeedsReview: containsRussianText(meta.publishTitleRu) ? false : (!!meta.titleNeedsReview || containsCjkText(resolvePublishName(it))),
        modelId: it.modelId,
        categoryId: meta.descriptionCategoryId || null,
        typeId: meta.typeId || null,
        weightG: meta.weightG || 500,
        lengthMm: meta.lengthMm || 100,
        widthMm: meta.widthMm || 100,
        heightMm: meta.heightMm || 100,
        publishOfferId: meta.publishOfferId || null,
        hasOzonAttributes: Array.isArray(meta.ozonAttributes) && meta.ozonAttributes.length > 0,
      };
    });

    return reply.send({ code: 1, msg: 'ok', data });
  });

  // 保存用户在改款表单里改的字段（标题/描述/图片/尺寸/分类），写回 supplyGoods，让后续 publish-ozon 能读到
  app.post('/save-customization', async (request, reply) => {
    const { userId } = (request as any).user;
    const body = request.body as {
      id: string;
      expectedUpdatedAt?: string;
      title?: string;
      description?: string;
      images?: string[];
      sourceMainImages?: string[];
      sourceDetailImages?: string[];
      weightG?: number;
      lengthMm?: number;
      widthMm?: number;
      heightMm?: number;
      categoryId?: number;
      typeId?: number;
      publishTitle?: string;
      publishOfferId?: string;
      variants?: Array<{
        sku: string;
        price?: string;
        stock?: number;
        publishOfferId?: string;
        weightG?: number;
        lengthMm?: number;
        widthMm?: number;
        heightMm?: number;
      }>;
    };
    if (!body?.id) return reply.status(400).send({ code: 0, msg: '缺少 id' });
    if (Array.isArray(body.images) && body.images.length === 0) {
      return reply.status(400).send({ code: 'EMPTY_PUBLISH_IMAGES', msg: '至少保留一张发布图片' });
    }
    const expectedUpdatedAt = body.expectedUpdatedAt ? new Date(body.expectedUpdatedAt) : null;
    if (body.expectedUpdatedAt && Number.isNaN(expectedUpdatedAt?.getTime())) {
      return reply.status(400).send({ code: 'INVALID_TARGET_VERSION', msg: '商品版本时间无效' });
    }
    if (!expectedUpdatedAt) {
      return reply.status(400).send({ code: 'TARGET_VERSION_REQUIRED', msg: '保存商品时必须携带当前版本' });
    }

    const it = await prisma.supplyGoods.findFirst({ where: { id: body.id, userId } });
    if (!it) return reply.status(404).send({ code: 0, msg: '商品不存在或无权限' });

    const meta: any = it.metadata && typeof it.metadata === 'object' && !Array.isArray(it.metadata)
      ? { ...(it.metadata as Record<string, unknown>) }
      : {};
    if (body.weightG !== undefined) meta.weightG = body.weightG;
    if (body.lengthMm !== undefined) meta.lengthMm = body.lengthMm;
    if (body.widthMm !== undefined) meta.widthMm = body.widthMm;
    if (body.heightMm !== undefined) meta.heightMm = body.heightMm;
    if (body.categoryId !== undefined && body.categoryId > 0) meta.descriptionCategoryId = body.categoryId;
    if (body.typeId !== undefined && body.typeId > 0) meta.typeId = body.typeId;
    if (body.publishTitle !== undefined) {
      const publishTitle = String(body.publishTitle || '').trim();
      if (publishTitle) {
        meta.publishTitleRu = publishTitle;
        if (containsRussianText(publishTitle)) delete meta.titleNeedsReview;
      } else delete meta.publishTitleRu;
    }
    if (body.publishOfferId !== undefined) {
      const publishOfferId = String(body.publishOfferId || '').trim();
      if (publishOfferId) meta.publishOfferId = publishOfferId;
      else delete meta.publishOfferId;
    }
    if (body.description !== undefined) {
      const publishDescription = sanitizePublishDescription(body.description);
      if (publishDescription) meta.publishDescriptionRu = publishDescription;
      else delete meta.publishDescriptionRu;
    }
    // 历史字段名叫 watermarkedImages；这里实际表示改款表单确认后的商品级发布图片。
    // publish-ozon 会把变体封面排在它前面，避免多 SKU 主图被商品级图片覆盖。
    if (Array.isArray(body.images)) meta.watermarkedImages = body.images;
    if (Array.isArray(body.sourceMainImages)) meta.sourceMainImages = body.sourceMainImages;
    if (Array.isArray(body.sourceDetailImages)) meta.sourceDetailImages = body.sourceDetailImages;

    const updateData: any = { metadata: meta };
    if (body.title) updateData.title = body.title;
    if (body.description !== undefined) updateData.notes = sanitizePublishDescription(body.description);

    // 变体价格/库存覆盖（保留原 attrs/sku）
    if (body.variants?.length) {
      const oldVariants = Array.isArray(it.variants) ? (it.variants as any[]) : [];
      const overrideMap = new Map<string, NonNullable<typeof body.variants>[number]>();
      for (const variantOverride of body.variants) {
        const key = String(variantOverride.sku || '').trim();
        if (key) overrideMap.set(key, variantOverride);
      }
      updateData.variants = oldVariants.map((v) => {
        const variantKey = String(v.sku || v.skuId || v.id || '').trim();
        const o = overrideMap.get(variantKey);
        if (!o) return v;
        const next = { ...v };
        if (o.price !== undefined) next.price = o.price;
        if (o.stock !== undefined) next.stock = o.stock;
        if (typeof o.weightG === 'number' && Number.isFinite(o.weightG) && o.weightG > 0) next.weight = Math.round(o.weightG);
        if (typeof o.lengthMm === 'number' && Number.isFinite(o.lengthMm) && o.lengthMm > 0) next.depth = Math.round(o.lengthMm);
        if (typeof o.widthMm === 'number' && Number.isFinite(o.widthMm) && o.widthMm > 0) next.width = Math.round(o.widthMm);
        if (typeof o.heightMm === 'number' && Number.isFinite(o.heightMm) && o.heightMm > 0) next.height = Math.round(o.heightMm);
        if (o.publishOfferId !== undefined) {
          const publishOfferId = String(o.publishOfferId || '').trim();
          if (publishOfferId) next.publishOfferId = publishOfferId;
          else delete next.publishOfferId;
        }
        return next;
      });
    }

    const updatedAt = new Date();
    updateData.updatedAt = updatedAt;
    const updated = await prisma.supplyGoods.updateMany({
      where: {
        id: body.id,
        userId,
        updatedAt: expectedUpdatedAt,
      },
      data: updateData,
    });
    if (updated.count !== 1) {
      const current = await prisma.supplyGoods.findFirst({
        where: { id: body.id, userId },
        select: { updatedAt: true, images: true, metadata: true },
      });
      return reply.status(409).send({
        code: 'TARGET_CONFLICT',
        msg: '商品图片已被其他操作更新',
        data: current,
      });
    }
    return reply.send({
      code: 1,
      msg: '已保存',
      data: {
        updatedAt,
        images: Array.isArray(body.images) ? body.images : (it.images || []),
        metadata: updateData.metadata,
      },
    });
  });

  app.post('/publish-ozon', { bodyLimit: 10 * 1024 * 1024 }, async (request, reply) => {
    const { userId } = (request as any).user;
    const body = request.body as {
      ids: string[];
      shopId: string;
      categoryId?: number;
      typeId?: number;
      price?: string;
      stock?: number;
      weight?: number;
      height?: number;
      depth?: number;
      width?: number;
      markupPct?: number;
      markupAmount?: number;
      currencyRate?: number;
      mode?: 'follow' | 'clone';
      followBrand?: boolean;
      brandMode?: 'none' | 'own' | 'source';
      customBrand?: string;
      copySourceRichMedia?: boolean;
      randomOfferId?: boolean;
      useItemCategory?: boolean;
      warehouseId?: number;
      priceOverrides?: Record<string, Record<string | number, number>>;
      offerIds?: Record<string, string>;
      variantOfferIds?: Record<string, Record<string | number, string>>;
      source?: 'collect-page' | 'listing-page' | 'batch-collect-page' | 'source-publish-page' | 'ozon-product-detail-workbench';
      forceRecreate?: boolean;
      jobId?: string;
      legacyWorkflowFallback?: boolean;
      draftRefs?: unknown;
    };

    if (!body?.ids?.length || !body.shopId) {
      return reply.status(400).send({ code: 0, msg: '请选择商品和目标店铺' });
    }

    const shop = await prisma.shop.findFirst({ where: { id: body.shopId, userId } });
    if (!shop || !shop.clientId || !shop.apiKeyEncrypted) {
      return reply.status(400).send({ code: 0, msg: '店铺配置不完整' });
    }
    const publishActor = (request as any).user || {};
    const actorUserId = String(publishActor.actorUserId || publishActor.userId || '');
    if (!publishActor.userId
      || actorUserId !== String(publishActor.userId)
      || publishActor.isSubAccount === true
      || publishActor.role === 'STAFF') {
      return reply.status(403).send({
        code: 0,
        errorCode: 'source_publish_owner_required',
        msg: '仅店铺所有者可提交 Ozon 发布任务',
      });
    }
    const assertCurrentLegacyPublish = () => assertLegacySourceOzonPublishAllowed(featureFlags, {
      ownerUserId: userId,
      shopId: shop.id,
      platform: String(shop.platform || ''),
    });
    try {
      await assertCurrentLegacyPublish();
    } catch (caught) {
      return sendSourceWorkflowLegacyPublishError(reply, caught);
    }

    const existingPublishJob = body.jobId ? await prisma.syncJob.findFirst({
      where: { id: body.jobId, type: 'PRODUCT_PUSH', shopId: body.shopId },
      include: { shop: { select: { userId: true } } },
    }) : null;
    if (body.jobId && (!existingPublishJob || existingPublishJob.shop.userId !== userId)) {
      return reply.status(404).send({ code: 0, msg: '上架任务不存在' });
    }
    const existingPublishPayload = metadataRecord(existingPublishJob?.payload);
    const isBrowserOneClickPublishJob = existingPublishPayload.source === 'browser-one-click-listing'
      || existingPublishPayload.browserOneClickJob === true;
    if (isBrowserOneClickPublishJob) {
      return reply.status(409).send({
        code: 0,
        errorCode: 'browser_one_click_review_required',
        terminal: true,
        msg: '浏览器一键上架必须先在 ERP 草稿工作台完成审核，兼容发布入口不会直接发布该任务',
      });
    }

    let items = await prisma.supplyGoods.findMany({
      where: { id: { in: body.ids }, userId },
    });

    if (!items.length) {
      return reply.send({ code: 0, msg: '未找到有效商品' });
    }

    let reviewProtectedGoods: string[];
    try {
      reviewProtectedGoods = await findBrowserOneClickReviewProtectedGoods({
        ownerUserId: userId,
        shopId: shop.id,
        supplyGoodsIds: items.map((item) => item.id),
      });
    } catch (error) {
      app.log.error({ err: error }, 'Failed to verify browser one-click review authority');
      return reply.status(503).send({
        code: 0,
        errorCode: 'source_listing_review_authority_unavailable',
        terminal: false,
        msg: '无法确认来源草稿发布权限，旧发布入口已失败关闭',
      });
    }
    if (reviewProtectedGoods.length) {
      return reply.status(409).send({
        code: 0,
        errorCode: 'source_listing_v2_publisher_required',
        terminal: true,
        msg: '浏览器一键上架草稿已进入 ERP 审核流程，只能通过不可变 V2 发布器提交',
      });
    }

    const sourceListingCompatibility = await resolveLegacySourceListingCompatibility({
      featureFlags,
      adapter: sourceListingWorkflowAdapter,
      ownerUserId: userId,
      actorUserId,
      shopId: shop.id,
      platform: String(shop.platform || ''),
      supplyGoodsIds: items.map((item) => item.id),
      legacyFallback: body.legacyWorkflowFallback,
    });
    if (['dual_read', 'v2_only'].includes(sourceListingCompatibility.stage)
      || body.draftRefs !== undefined) {
      try {
        const draftRefs = normalizeSourceListingDraftIdentityRefs(body.draftRefs);
        assertSourceListingDraftIdentity({
          refs: draftRefs,
          prepared: sourceListingCompatibility.drafts.map((draft) => ({
            supplyGoodsId: draft.supplyGoodsId,
            draftId: draft.draftId,
            draftVersion: draft.draftVersion,
            revision: draft.revision,
            selectedSkuKeys: draft.selectedSkuKeys || [],
          })),
        });
      } catch (caught) {
        if (caught instanceof SourceListingDraftIdentityError) {
          return reply.status(caught.statusCode).send({
            code: 0,
            errorCode: caught.code,
            msg: caught.message,
            rolloutRevision: sourceListingCompatibility.rolloutRevision,
          });
        }
        throw caught;
      }
      return reply.status(409).send({
        code: 0,
        errorCode: 'source_listing_v2_publisher_required',
        terminal: true,
        msg: '已审核来源草稿只能通过不可变 V2 发布器提交；当前兼容入口不会从可变商品投影发布',
        rolloutRevision: sourceListingCompatibility.rolloutRevision,
      });
    }
    if (existingPublishJob) {
      await prisma.syncJob.update({
        where: { id: existingPublishJob.id },
        data: {
          payload: {
            ...existingPublishPayload,
            sourceListingWorkflow: sourceListingCompatibilityMetadata(sourceListingCompatibility),
          } as unknown as Prisma.InputJsonValue,
        },
      });
    }

    const { OzonClient } = await import('../services/ozon-client.js');
    const { decrypt } = await import('../lib/crypto.js');
    const client = new OzonClient({ clientId: shop.clientId, apiKey: decrypt(shop.apiKeyEncrypted) });

    const observePublisherParity = async (input: {
      endpoint: '/v3/product/import' | '/v1/product/import-by-sku';
      items: unknown[];
      supplyGoodsIds: string[];
      itemTrace: Array<{
        ordinal: number;
        supplyGoodsId: string;
        sourceSkuAlias?: string | null;
      }>;
    }): Promise<Record<string, unknown> | null> => {
      if (!publisherParityObserver || sourceListingCompatibility.stage === 'off') return null;
      try {
        const branchSupplyGoodsIds = new Set(input.supplyGoodsIds);
        const branchDrafts = sourceListingCompatibility.drafts.filter((draft) => (
          branchSupplyGoodsIds.has(draft.supplyGoodsId)
        ));
        const preparedSupplyGoodsIds = new Set(branchDrafts.map((draft) => draft.supplyGoodsId));
        const branchPreparationFailed = sourceListingCompatibility.failures.some((failure) => (
          branchSupplyGoodsIds.has(failure.supplyGoodsId)
        ));
        const branchCoverageComplete = branchSupplyGoodsIds.size > 0
          && preparedSupplyGoodsIds.size === branchSupplyGoodsIds.size
          && branchDrafts.length === branchSupplyGoodsIds.size
          && !branchPreparationFailed;
        const observation = publisherParityObserver.observe({
          ownerUserId: userId,
          shopId: shop.id,
          rolloutRevision: sourceListingCompatibility.rolloutRevision,
          entrypoint: isBrowserOneClickPublishJob
            ? 'BROWSER_ONE_CLICK'
            : 'COLLECT_PUBLISH_OZON',
          legacy: {
            endpoint: input.endpoint,
            payload: { items: input.items },
            itemTrace: input.itemTrace,
          },
          drafts: branchCoverageComplete ? branchDrafts : [],
        });
        let timeout: ReturnType<typeof setTimeout> | null = null;
        const report = await Promise.race([
          observation,
          new Promise<null>((resolve) => {
            timeout = setTimeout(() => resolve(null), publisherParityTimeoutMs);
            timeout.unref?.();
          }),
        ]).finally(() => {
          if (timeout) clearTimeout(timeout);
        });
        if (!report) {
          app.log.warn('Ozon publisher parity shadow observation timed out; legacy publish remains authoritative');
          return null;
        }
        return report && typeof report === 'object' && !Array.isArray(report) ? report : null;
      } catch {
        app.log.warn('Ozon publisher parity shadow observation failed; legacy publish remains authoritative');
        return null;
      }
    };
    const assertObservedLegacyPublish = async () => {
      const decision = await assertCurrentLegacyPublish();
      if (decision.revision !== sourceListingCompatibility.rolloutRevision) {
        throw new SourceWorkflowLegacyPublishError({
          ...decision,
          enabled: false,
          legacyAllowed: false,
          reason: 'policy_revision_changed',
        });
      }
      return decision;
    };

    // 货币校验：上架价格统一按 CNY 处理（店铺合同货币 CNY；后端不做汇率换算）
    // 防御历史 bug：曾出现 RUB 价被当 CNY 直接 markup，OZON 后台再按汇率显示成 ¥2612 的错位
    const wrongCurrency = items.filter((it) => it.currency && it.currency !== 'CNY' && it.purchasePrice != null);
    if (wrongCurrency.length) {
      const sample = wrongCurrency.slice(0, 3).map((it) => `${it.sku || it.id}(${it.currency} ${it.purchasePrice})`).join('、');
      return reply.status(400).send({
        code: 0,
        msg: `${wrongCurrency.length} 件商品采购价货币不是 CNY（${sample}），请先在采集列表把价格改成人民币再上架。当前不支持自动汇率换算，避免按汇率上架价格错位。`,
      });
    }

    try {
      assertPublishNamesAreSafe(items);
    } catch (e: any) {
      return reply.status(400).send({ code: 0, msg: e?.message || '上架标题校验失败' });
    }

    // 分流：Ozon SKU 跟卖 fallback 只适用于真实 Ozon product_id；源商品上架走 product/import 创建新卡片。
    const withAttrs = items.filter((it) => shouldUseProductImportForPublishItem(it, body.source));
    const noAttrs = items.filter((it) => !shouldUseProductImportForPublishItem(it, body.source));

    const markupPct = Number.isFinite(body.markupPct) ? body.markupPct : 0;
    const markupAmount = Number(body.markupAmount) || 0;
    const mode = body.mode === 'clone' ? 'clone' : 'follow';
    const brandPolicy = resolveBrandPublishPolicy({
      brandMode: body.brandMode,
      customBrand: body.customBrand,
      followBrand: body.followBrand,
    });
    const followBrand = brandPolicy.followBrand;
    const preferItemCategory = body.useItemCategory === true || body.source === 'listing-page';
    if (withAttrs.length) {
      const missingCategoryItems = withAttrs.filter((item) => {
        if (preferItemCategory) return !hasOwnPublishCategory(item);
        const category = resolveItemPublishCategory(item, body.categoryId, body.typeId, preferItemCategory);
        return !category.categoryId || !category.typeId;
      });
      if (missingCategoryItems.length) {
        const sample = missingCategoryItems.slice(0, 3).map((item) => item.sku || item.title || item.id).join('、');
        return reply.status(400).send({
          code: 0,
          msg: `${missingCategoryItems.length} 件商品缺少独立 OZON 分类/类型 ID（${sample}）。请先点击“从源商品继承分类/重量/尺寸”，或手动补齐后再上架。`,
        });
      }
    }
    let publishCatalogSnapshot: AuthoritativeOzonCategoryCatalogSnapshot | null = null;
    if (body.source === 'source-publish-page') {
      try {
        publishCatalogSnapshot = await loadAuthoritativeOzonCategoryCatalog({
          shopId: body.shopId,
          fetchTree: async (language) => client.getDescriptionCategoryTree({ language }),
        });
      } catch {
        return reply.status(503).send({
          code: 0,
          errorCode: 'ozon_category_catalog_unavailable',
          msg: '当前 Ozon 官方类目目录不可用，请稍后重试',
        });
      }
      if (!publishCatalogSnapshot.catalogRevision || !Array.isArray(publishCatalogSnapshot.entries)) {
        return reply.status(503).send({
          code: 0,
          errorCode: 'ozon_category_catalog_invalid',
          msg: '当前 Ozon 官方类目目录无效，请稍后重试',
        });
      }
      try {
        await assertSourcePublishCategoryConfirmations({
          ownerUserId: userId,
          items,
          fallbackCategoryId: body.categoryId,
          fallbackTypeId: body.typeId,
          preferItemCategory,
          catalogSnapshot: publishCatalogSnapshot,
          mappingService: sourceOzonCategoryMappingService,
          loadCanonicalContext: loadCanonicalSourceOzonCategoryContext,
        });
      } catch (caught) {
        return mappingRouteError(reply, caught);
      }
    }
    if (noAttrs.length && body.forceRecreate !== true) {
      const recentFallbackJobs = await prisma.syncJob.findMany({
        where: {
          ...(body.jobId ? { id: { not: body.jobId } } : {}),
          shopId: body.shopId,
          type: 'PRODUCT_PUSH',
          status: { in: ['RUNNING', 'SUCCESS'] },
        },
        select: { id: true, status: true, payload: true },
        orderBy: { createdAt: 'desc' },
        take: 100,
      });
      const recreateConflicts = findFallbackRecreateConflicts(noAttrs, recentFallbackJobs);
      if (recreateConflicts.length) {
        const sample = recreateConflicts
          .slice(0, 5)
          .map((conflict) => conflict.taskId ? `${conflict.sku}(任务 ${conflict.taskId})` : conflict.sku)
          .join('、');
        return reply.status(409).send({
          code: 0,
          msg: `${recreateConflicts.length} 件跟卖商品已上架/已提交过（${sample}）。Ozon 会拒绝同一源 SKU 再用新货号重复创建，这不是图片采集问题；如果只是图片没补完，请到“上架日志”打开上一次成功任务并刷新补传图片。`,
          data: {
            code: 'FALLBACK_RECREATE_BLOCKED',
            conflicts: recreateConflicts,
          },
        });
      }
    }
    const randomizeCfg = await getRandomizeConfig();
    const userPrefersRandomOfferId = body.randomOfferId !== false;

    function getItemCustomOfferId(item: any): unknown {
      const meta = item.metadata as any;
      return body.offerIds?.[item.id] ?? meta?.publishOfferId;
    }

    function getVariantCustomOfferId(item: any, variant: any, index: number): unknown {
      const variantMap = body.variantOfferIds?.[item.id] || {};
      const sku = variant?.sku != null ? String(variant.sku) : '';
      return (sku ? variantMap[sku] : undefined)
        ?? variantMap[index]
        ?? variantMap[String(index)]
        ?? variant?.publishOfferId;
    }

    function buildOfferId(sourceSku: string | null | undefined, fallback: string, customOfferId?: unknown): string {
      return resolvePublishOfferId({
        sourceSku,
        fallback,
        customOfferId,
        randomizeEnabled: randomizeCfg.enabled,
        randomOfferIdEnabled: randomizeCfg.randomOfferId,
        userRandomOfferId: userPrefersRandomOfferId,
      });
    }

    // ====== Fallback: 没属性的商品走 import-by-sku（继承源卡片）======
    let fallbackTaskId: number | null = null;
    let fallbackCount = 0;
    let fallbackError: string | null = null;
    let fallbackJobId: string | null = null;
    let fallbackPublisherParityForSharedJob: Record<string, unknown> | null = null;
    let mainPublisherParityReport: Record<string, unknown> | null = null;
    if (noAttrs.length > 0) {
      // 收集 fallback：每个 SupplyGoods 如果有 variants[]，展开为 N 个跟卖 item；否则保持单 SKU
      const fallbackTrace: { offerId: string; sourceItemId: string; sourceVariantSku: string; variantAttrs: any }[] = [];
      const fallbackOfferImages: Record<string, string> = {};
      const fallbackOfferImageLists: Record<string, string[]> = {};
      const fallbackPictureUploads: any[] = [];
      const fallbackEmittedSourceItemIds = new Set<string>();
      const fallbackParityIdentityByOfferId = new Map<string, {
        supplyGoodsId: string;
        sourceSkuAlias: string;
      }>();
      let fallbackPictureUploadError: string | null = null;
      const fallbackSourceItemIds = noAttrs.map((item) => item.id);
      const fallbackSourceSkus = noAttrs.map((item) => item.sku).filter(Boolean);
      const previousFallbackStatuses = new Map(noAttrs.map((item) => [item.id, item.status || 'collected']));
      const fallbackItems = noAttrs
        .flatMap((item) => {
          const basePriceCny = parseFloat(body.price || item.purchasePrice?.toString() || '100');
          const priceWithMarkup = calcPublishPrice(basePriceCny, markupPct, markupAmount);
          const variants = enrichOzonVariantSpecs(Array.isArray(item.variants) ? (item.variants as any[]) : []);
          const itemOverrides = body.priceOverrides?.[item.id] || {};
          // variants[].price 是采集时的原币价（如 RUB），需要按采集时存的汇率换算 CNY
          const fxRate = item.originalCurrency && item.originalCurrency !== 'CNY' && item.exchangeRateUsed
            ? Number(item.exchangeRateUsed)
            : null;

          // 无 variants：保持原行为（1 条）
          if (!variants.length) {
            const sourceSku = item.sku && /^\d+$/.test(item.sku) ? Number(item.sku) : null;
            if (!sourceSku) return [];
            fallbackEmittedSourceItemIds.add(item.id);
            const offerId = buildOfferId(item.sku, `f${Date.now().toString(36)}${randomSuffix(4)}`, getItemCustomOfferId(item));
            fallbackParityIdentityByOfferId.set(offerId, {
              supplyGoodsId: item.id,
              sourceSkuAlias: String(item.sku),
            });
            const rawImages = resolveBasePublishImages(item);
            recordOfferPublishImages(fallbackOfferImageLists, fallbackOfferImages, offerId, rawImages);
            return [{
              sku: sourceSku,
              name: resolvePublishName(item),
              offer_id: offerId,
              price: String(priceWithMarkup),
              old_price: String(Math.ceil(priceWithMarkup * 1.2)),
              currency_code: 'CNY',
              vat: '0',
            }];
          }

          // 有 variants：每个 sub-SKU 一条跟卖（每个变体本身就是独立的 OZON product_id）
          const baseRawImages = resolveBasePublishImages(item);
          return variants
            .map((v, idx) => {
              const subSourceSku = v.sku && /^\d+$/.test(String(v.sku)) ? Number(v.sku) : null;
              if (!subSourceSku) return null;
              fallbackEmittedSourceItemIds.add(item.id);
              const subPrice = resolveVariantPublishPriceCny({
                itemOverrides,
                variant: v,
                index: idx,
                groupBasePriceCny: basePriceCny,
                markupPct,
                markupAmount,
                fxRate,
              });
              const offerId = buildOfferId(String(v.sku), `f${Date.now().toString(36)}${randomSuffix(4)}`, getVariantCustomOfferId(item, v, idx));
              fallbackParityIdentityByOfferId.set(offerId, {
                supplyGoodsId: item.id,
                sourceSkuAlias: String(v.sku),
              });
              fallbackTrace.push({
                offerId,
                sourceItemId: item.id,
                sourceVariantSku: String(v.sku),
                variantAttrs: v.attrs || null,
              });
              const rawImages = resolveVariantPublishImages(item, v, baseRawImages);
              recordOfferPublishImages(fallbackOfferImageLists, fallbackOfferImages, offerId, rawImages);
              const subAttrs = sanitizeVariantAttrsForPublish(v.attrs && typeof v.attrs === 'object' ? v.attrs as Record<string, string> : undefined);
              const subTitle = resolvePublishName(item, subAttrs);
              return {
                sku: subSourceSku,
                name: subTitle,
                offer_id: offerId,
                price: String(subPrice),
                old_price: String(Math.ceil(subPrice * 1.2)),
                currency_code: 'CNY',
                vat: '0',
              };
            })
            .filter((x): x is NonNullable<typeof x> => x !== null);
        });

      console.log(`[publish-ozon fallback] expanded ${noAttrs.length} SupplyGoods to ${fallbackItems.length} fallback items (variants展开)`);
      if (fallbackItems.length) {
        const fallbackPublisherParity = await observePublisherParity({
          endpoint: '/v1/product/import-by-sku',
          items: fallbackItems,
          supplyGoodsIds: [...fallbackEmittedSourceItemIds],
          itemTrace: fallbackItems.flatMap((item, ordinal) => {
            const identity = fallbackParityIdentityByOfferId.get(item.offer_id);
            return identity ? [{ ordinal, ...identity }] : [];
          }),
        });
        fallbackPublisherParityForSharedJob = fallbackPublisherParity;
        const fallbackBasePayload = {
          itemCount: fallbackItems.length,
          sourceItemCount: noAttrs.length,
          source: isBrowserOneClickPublishJob ? 'browser-one-click-listing' : 'collect-publish-fallback',
          ...(isBrowserOneClickPublishJob ? {
            browserOneClickJob: true,
            publishSource: 'collect-publish-fallback',
            stage: 'publishing',
            submittedAt: existingPublishPayload.submittedAt || null,
            publish: existingPublishPayload.publish || null,
          } : {}),
          entry: body.source || 'collect-page',
          sourceListingWorkflow: sourceListingCompatibilityMetadata(sourceListingCompatibility),
          ...(fallbackPublisherParity ? { publisherEntrypointParity: fallbackPublisherParity } : {}),
          mode: 'follow-by-sku',
          followBrand,
          warehouseId: body.warehouseId ?? null,
          offerIds: fallbackItems.map((i) => i.offer_id),
          sourceItemIds: fallbackSourceItemIds,
          sourceSkus: fallbackSourceSkus,
          offerImages: Object.keys(fallbackOfferImages).length ? fallbackOfferImages : null,
          offerImageLists: Object.keys(fallbackOfferImageLists).length ? fallbackOfferImageLists : null,
          pictureUploads: null,
          pictureUploadFailedCount: 0,
          pictureUploadSkippedCount: 0,
          pictureUploadPendingCount: fallbackItems.length,
          pictureUploadStatus: 'pending',
          pictureUploadError: null,
          variantTrace: fallbackTrace.length ? fallbackTrace : null,
        };
        try {
          await assertObservedLegacyPublish();
        } catch (caught) {
          return sendSourceWorkflowLegacyPublishError(reply, caught);
        }
        const locked = await prisma.supplyGoods.updateMany({
          where: {
            id: { in: fallbackSourceItemIds },
            userId,
            status: { notIn: ['listed', 'listing_pending'] },
          },
          data: { status: 'listing_pending' },
        });
        if (locked.count !== fallbackSourceItemIds.length) {
          return reply.status(409).send({
            code: 0,
            msg: '这些商品正在上架中或已经提交过，请到“上架日志”查看上一条任务并刷新状态，不要重复点击上架。',
            data: { code: 'FALLBACK_RECREATE_BLOCKED' },
          });
        }
        const fallbackJob = await upsertPublishOzonSyncJob({
          jobId: body.jobId,
          shopId: body.shopId,
          status: 'RUNNING',
          payload: fallbackBasePayload,
        });
        fallbackJobId = fallbackJob.id;

        try {
          try {
            await assertObservedLegacyPublish();
          } catch (caught) {
            if (!(caught instanceof SourceWorkflowLegacyPublishError)) throw caught;
            await Promise.all(noAttrs.map((item) => prisma.supplyGoods.update({
              where: { id: item.id },
              data: { status: previousFallbackStatuses.get(item.id) || 'collected' },
            }).catch(() => null)));
            await upsertPublishOzonSyncJob({
              jobId: fallbackJobId,
              shopId: body.shopId,
              status: 'FAILED',
              finishedAt: new Date(),
              payload: {
                ...fallbackBasePayload,
                stage: 'rollout_blocked',
              },
              errorMessage: caught.message,
            }).catch(() => null);
            return sendSourceWorkflowLegacyPublishError(reply, caught);
          }
          const fbResult = await client.importBySku(fallbackItems);
          fallbackTaskId = fbResult.result.task_id;
          fallbackCount = fallbackItems.length;
          const unmatched = fbResult.result.unmatched_sku_list || [];
          console.log(`[publish-ozon fallback] import-by-sku task_id=${fallbackTaskId}, count=${fallbackItems.length}, unmatched=${unmatched.length}`);
          if (unmatched.length) {
            fallbackError = `${unmatched.length} 件商品被源卖家禁止跟卖`;
          }

          let fallbackImportItems: any[] = [];
          // 轮询拿 product_id，然后上传采集的图片
          if (!unmatched.length) {
            await new Promise((r) => setTimeout(r, 3000));
            try {
              const info = await client.getImportInfo(fallbackTaskId);
              fallbackImportItems = Array.isArray(info.items) ? info.items : [];
              for (const it of info.items || []) {
                if (it.product_id && it.status === 'imported') {
                  const offerId = String(it.offer_id || '');
                  const rawImages = offerId ? fallbackOfferImageLists[offerId] || [] : [];
                  if (!rawImages.length) {
                    recordPictureUploadDiagnostic(fallbackPictureUploads, {
                      offerId,
                      productId: it.product_id,
                      status: 'skipped',
                      rawImages,
                      message: '该 offer 没有可上传图片，可能采集阶段没有拿到图片',
                    });
                    continue;
                  }
                  try {
                    const resolvedImages = await resolveImageUrls(rawImages, body.shopId, userId);
                    if (!offerId) throw new Error('导入结果缺少 offer_id，无法补传图片');
                    const pictureTask = await client.importProductPictures({ offer_id: offerId, images: resolvedImages });
                    await client.waitForImportTask(pictureTask.task_id);
                    recordPictureUploadDiagnostic(fallbackPictureUploads, {
                      offerId,
                      productId: it.product_id,
                      status: 'uploaded',
                      rawImages,
                      resolvedImages,
                    });
                    console.log(`[publish-ozon fallback] uploaded ${resolvedImages.length} images for product_id=${it.product_id}`);
                  } catch (e: any) {
                    recordPictureUploadDiagnostic(fallbackPictureUploads, {
                      offerId,
                      productId: it.product_id,
                      status: 'failed',
                      rawImages,
                      error: e,
                    });
                    console.warn(`[publish-ozon fallback] pictures upload failed for offer=${offerId}:`, e.message?.slice(0, 150));
                  }
                }
              }
            } catch (e: any) {
              fallbackPictureUploadError = e.message?.slice(0, 300) || '图片补传状态读取失败';
              console.warn(`[publish-ozon fallback] pictures upload status failed:`, fallbackPictureUploadError);
            }
          }

          for (const item of noAttrs) {
            await prisma.supplyGoods.update({ where: { id: item.id }, data: { status: 'listed' } });
          }
          scheduleEphemeralListingCleanup(noAttrs, userId, 5 * 60 * 1000);

          const uploadedOfferIds = new Set(
            fallbackPictureUploads
              .filter((it) => it.status === 'uploaded')
              .map((it) => String(it.offerId || '').trim())
              .filter(Boolean),
          );
          const blockedOfferIds = new Set(
            fallbackPictureUploads
              .filter((it) => it.status === 'failed' || it.status === 'skipped')
              .map((it) => String(it.offerId || '').trim())
              .filter(Boolean),
          );
          const fallbackPendingCount = fallbackImportItems.filter((it: any) => {
            const offerId = String(it?.offer_id || '').trim();
            if (!offerId || uploadedOfferIds.has(offerId) || blockedOfferIds.has(offerId)) return false;
            const productId = positiveInt(it?.product_id);
            const status = String(it?.status || '').toLowerCase();
            return !productId || status === 'pending';
          }).length;
          const blockedCount = fallbackPictureUploads.filter((it) => it.status === 'failed' || it.status === 'skipped').length;
          const pictureUploadStatus = fallbackPictureUploadError
            ? 'failed'
            : fallbackPendingCount > 0
              ? (blockedCount > 0 ? 'partial_pending' : 'pending')
              : fallbackPictureUploads.length
                ? (blockedCount > 0 ? 'partial_failed' : 'success')
                : 'pending';
          await upsertPublishOzonSyncJob({
            jobId: fallbackJobId,
            shopId: body.shopId,
            status: fallbackError ? 'FAILED' : 'RUNNING',
            finishedAt: fallbackError ? new Date() : null,
            payload: {
              ...fallbackBasePayload,
              taskId: fallbackTaskId,
              pictureUploads: fallbackPictureUploads.length ? fallbackPictureUploads : null,
              pictureUploadFailedCount: fallbackPictureUploads.filter((it) => it.status === 'failed').length,
              pictureUploadSkippedCount: fallbackPictureUploads.filter((it) => it.status === 'skipped').length,
              pictureUploadPendingCount: fallbackPendingCount,
              pictureUploadStatus,
              pictureUploadError: fallbackPictureUploadError,
            },
            errorMessage: fallbackError,
          });
          if (!fallbackError) void enqueueProductSyncAfterPublish(body.shopId, 'collect-publish-fallback');
        } catch (e: any) {
          const detailMsg = getOzonPublishErrorMessage(e);
          fallbackError = detailMsg;
          await Promise.all(noAttrs.map((item) => prisma.supplyGoods.update({
            where: { id: item.id },
            data: { status: previousFallbackStatuses.get(item.id) || 'collected' },
          }).catch(() => null)));
          if (fallbackJobId) {
            await upsertPublishOzonSyncJob({
              jobId: fallbackJobId,
              shopId: body.shopId,
              status: 'FAILED',
              finishedAt: new Date(),
              payload: {
                ...fallbackBasePayload,
                taskId: fallbackTaskId,
                pictureUploads: fallbackPictureUploads.length ? fallbackPictureUploads : null,
                pictureUploadFailedCount: fallbackPictureUploads.filter((it) => it.status === 'failed').length,
                pictureUploadSkippedCount: fallbackPictureUploads.filter((it) => it.status === 'skipped').length,
                pictureUploadStatus: fallbackPictureUploadError ? 'failed' : 'pending',
                pictureUploadError: fallbackPictureUploadError,
              },
              errorMessage: detailMsg,
            }).catch(() => null);
          }
          console.error(`[publish-ozon fallback] import-by-sku failed:`, getOzonPublishErrorLogContext(e));
        }
      }
    }

    // 如果全部商品都没属性，直接返回 fallback 结果
    if (!withAttrs.length) {
      if (fallbackTaskId) {
        const sourceCount = noAttrs.length;
        const expandedNote = fallbackCount > sourceCount ? `（${sourceCount} 件源商品展开为 ${fallbackCount} 个变体 SKU）` : '';
        return reply.send({
          code: fallbackError ? 0 : 1,
          msg: fallbackError
            ? `import-by-sku 上架失败：${fallbackError}`
            : `已通过 import-by-sku 提交 ${fallbackCount} 件商品${expandedNote}（继承源卡片），任务ID: ${fallbackTaskId}`,
          data: { taskId: fallbackTaskId, jobId: fallbackJobId, count: fallbackCount, sourceCount, mode: 'follow-by-sku' },
        });
      }
      return reply.send({ code: 0, msg: '所有商品均缺少属性且无有效 SKU' });
    }

    // ====== 主路径：有属性的商品走 /v3/product/import ======
    items = withAttrs;

    // 跟卖和复制都走 /v3/product/import：创建新卡片但属性/图片继承源商品
    // 区别仅在 offer_id 命名策略，避免不同发布任务之间互相覆盖。
    function getItemDimensions(item: any) {
      const meta = item.metadata as any;
      const baseWeight = meta?.weightG || body.weight || 500;
      const baseHeight = meta?.heightMm || body.height || 100;
      const baseDepth = meta?.lengthMm || body.depth || 100;
      const baseWidth = meta?.widthMm || body.width || 100;
      if (!randomizeCfg.enabled) {
        return { weight: baseWeight, height: baseHeight, depth: baseDepth, width: baseWidth };
      }
      return {
        weight: bucketWeightG(baseWeight, randomizeCfg.weightBuckets) ?? baseWeight,
        height: jitterDimensionMm(baseHeight, randomizeCfg.dimensionJitterMm, randomizeCfg.dimensionMinMm) ?? baseHeight,
        depth: jitterDimensionMm(baseDepth, randomizeCfg.dimensionJitterMm, randomizeCfg.dimensionMinMm) ?? baseDepth,
        width: jitterDimensionMm(baseWidth, randomizeCfg.dimensionJitterMm, randomizeCfg.dimensionMinMm) ?? baseWidth,
      };
    }
    const cloneAttrsByProductId = new Map<number, { description: string; attributes: { id: number; complex_id?: number; values: { value: string; dictionary_value_id?: number }[] }[]; images: string[] }>();
    {
      // 优先从本地 metadata 读取 ozonAttributes（扩展采集时已存储）
      for (const item of items) {
        const pid = item.sku && /^\d+$/.test(item.sku) ? Number(item.sku) : null;
        if (!pid) continue;
        const meta = item.metadata as any;
        if (meta?.ozonAttributes?.length) {
          const attributes = convertOzonRawAttrs(meta.ozonAttributes, followBrand);
          if (attributes.length > 0) {
            cloneAttrsByProductId.set(pid, {
              description: resolvePublishDescription(item),
              attributes,
              images: Array.isArray(item.images) ? (item.images as string[]) : [],
            });
          }
        }
      }

      // 本地没有的，回退 Seller API（仅自家商品能查到）
      const missingIds = items
        .map((it) => it.sku)
        .filter((s): s is string => !!s && /^\d+$/.test(s))
        .map(Number)
        .filter((id) => !cloneAttrsByProductId.has(id));

      if (missingIds.length) {
        try {
          const chunks: number[][] = [];
          for (let i = 0; i < missingIds.length; i += 100) chunks.push(missingIds.slice(i, i + 100));

          const descriptionMap = new Map<number, string>();
          for (const chunk of chunks) {
            const infos = await client.getProductInfoList(chunk);
            for (const info of infos) {
              if (info.description) descriptionMap.set(info.id, info.description);
            }
          }

          for (const chunk of chunks) {
            const attrs = await client.getProductInfoAttributes({
              product_id: chunk.map(String),
              limit: chunk.length,
            });
            for (const a of attrs) {
              const description = descriptionMap.get(a.id) || (a.attributes?.find((x) => x.id === 4191)?.values?.[0]?.value) || '';
              const attributes = (a.attributes || [])
                .filter((x) => !shouldSkipOzonPublishAttr(x))
                .filter((x) => followBrand || (x.id !== 85 && x.id !== 31))
                .map((x) => ({
                  id: x.id,
                  values: x.values.map((v: any) => ({
                    value: v.value,
                    // 保留字典 ID，否则 OZON 会报"请检查数值，从列表选择"
                    ...(v.dictionary_value_id != null ? { dictionary_value_id: v.dictionary_value_id } : {}),
                  })),
                }));
              cloneAttrsByProductId.set(a.id, { description, attributes, images: a.images || [] });
            }
          }
        } catch (e: any) {
          console.warn(`[publish-ozon clone] seller API fallback failed: ${e.message?.slice(0, 200)}`);
        }
      }
    }

    let importItems: any[];
    try {
      const nested = await Promise.all(items.map(async (item) => {
      const basePriceCny = parseFloat(body.price || item.purchasePrice?.toString() || '100');
      const priceWithMarkup = calcPublishPrice(basePriceCny, markupPct, markupAmount);
      const sourceProductId = item.sku && /^\d+$/.test(item.sku) ? Number(item.sku) : null;
      const cloned = sourceProductId ? cloneAttrsByProductId.get(sourceProductId) : undefined;
      const { categoryId, typeId } = resolveItemPublishCategory(item, body.categoryId, body.typeId, preferItemCategory);
      const dims = getItemDimensions(item);
      const baseRawImages = resolveBasePublishImages(item, cloned?.images);
      const baseOriginalRawImages = resolveOriginalBasePublishImages(item, cloned?.images);
      const baseImages = await resolvePublishImageUrls(baseRawImages, baseOriginalRawImages, body.shopId, userId);
      const sourceBrands = followBrand ? [] : extractSourceBrandNames(item);
      const rawItemDescription = resolvePublishDescription(item, cloned?.description);
      const itemDescription = followBrand ? rawItemDescription : stripSourceBrandFromText(rawItemDescription, sourceBrands);
      const sourcePlatform = item.sourcePlatform || metadataRecord(item.metadata).sourcePlatform;
      const copyRichMedia = shouldCopySourceRichMedia({ sourcePlatform, copySourceRichMedia: body.copySourceRichMedia });
      const sourceRichDescriptionJson = copyRichMedia ? getCollectedRichDescriptionJson(item) : '';
      let sourceVideos = copyRichMedia ? getCollectedSourceVideos(item) : [];
      let sourceVideoTransferDiagnostic: any = null;
      if (sourceVideos.length && isDomesticCollectedSource(sourcePlatform)) {
        const videoTransfer = await transferSourceProductVideos({
          sourceVideos,
          sourcePlatform,
          userId,
          shopId: body.shopId,
        });
        sourceVideos = videoTransfer.videos;
        sourceVideoTransferDiagnostic = videoTransfer.diagnostic;
      }
      const sourceStandardAttributes = getCollectedSourceStandardAttributes(item);

      const variants = enrichOzonVariantSpecs(Array.isArray(item.variants) ? (item.variants as any[]) : []);
      // 无 variants：保持原行为（1 个 item）
      if (!variants.length) {
        const rawItemName = resolvePublishName(item);
        const itemName = followBrand ? rawItemName : stripSourceBrandFromText(rawItemName, sourceBrands);
        const itemAttrs = cloned?.attributes?.length
          ? sanitizeOzonVariantPublishAttributes(syncOzonCoreTextAttributes(cloned.attributes, itemName, itemDescription))
          : [];
        return [{
          name: itemName,
          offer_id: buildOfferId(item.sku, `import-${item.id}`, getItemCustomOfferId(item)),
          description_category_id: categoryId,
          type_id: typeId,
          price: String(priceWithMarkup),
          old_price: String(Math.ceil(priceWithMarkup * 1.2)),
          vat: '0',
          currency_code: 'CNY',
          dimension_unit: 'mm',
          weight_unit: 'g',
          weight: dims.weight,
          height: dims.height,
          depth: dims.depth,
          width: dims.width,
          images: baseImages,
          ...(itemDescription ? { description: itemDescription } : {}),
          ...(itemAttrs.length ? { attributes: itemAttrs } : {}),
          _sourceItemId: item.id,
          _sourceVariantSku: item.sku || null,
          _sourceModelId: item.modelId || null,
          _sourceRichDescriptionJson: sourceRichDescriptionJson || null,
          _sourceVideos: sourceVideos,
          _sourceVideoTransferDiagnostic: sourceVideoTransferDiagnostic,
          _sourceStandardAttributes: sourceStandardAttributes,
        }];
      }

      // 有 variants：每个 sub-SKU 展开为一条 import item
      // model_id 字段不主动声明，依赖 OZON 后端按源 model 自动归组（待实测验证）
      console.log(`[publish-ozon variants] item=${item.id} model=${item.modelId || 'none'} expand to ${variants.length} sub-SKUs`);
      const itemOverrides = body.priceOverrides?.[item.id] || {};
      const rawVariantAttrsList = variants.map((variant) => (
        variant?.attrs && typeof variant.attrs === 'object'
          ? variant.attrs as Record<string, string>
          : undefined
      ));
      const publishVariantAttrsList = sanitizeVariantAttrSetsForOzonPublish(rawVariantAttrsList);
      const rawVariantOzonAttrSets = variants.map((variant) => (
        Array.isArray(variant?.ozonAttributes) && variant.ozonAttributes.length
          ? convertOzonRawAttrs(variant.ozonAttributes, followBrand)
          : null
      ));
      const publishVariantOzonAttrSets = sanitizeOzonVariantPublishAttributeSets(rawVariantOzonAttrSets);
      const subItems = await Promise.all(variants.map(async (v: any, idx: number) => {
        // 价格优先级：前端单独覆盖（CNY 最终价） > 变体自身价格按汇率转 CNY 后加价 > 整组价格。
        const fxRate = item.originalCurrency && item.originalCurrency !== 'CNY' && item.exchangeRateUsed
          ? Number(item.exchangeRateUsed)
          : null;
        const subPrice = resolveVariantPublishPriceCny({
          itemOverrides,
          variant: v,
          index: idx,
          groupBasePriceCny: basePriceCny,
          markupPct,
          markupAmount,
          fxRate,
        });
        const subSku = v.sku ? String(v.sku) : `${item.sku || item.id}-v${idx}`;
        const subImagesRaw = resolveVariantPublishImages(item, v, baseRawImages);
        const subFallbackRawImages = resolveOriginalVariantPublishImages(item, v, baseOriginalRawImages);
        const subImages = sameStringList(subImagesRaw, baseRawImages)
          ? baseImages
          : await resolvePublishImageUrls(subImagesRaw, subFallbackRawImages, body.shopId, userId);
        const subAttrs = publishVariantAttrsList[idx] || {};
        const rawSubName = resolvePublishName(item, subAttrs);
        const subName = followBrand ? rawSubName : stripSourceBrandFromText(rawSubName, sourceBrands);

        // === 优先用每个变体自己的 ozonAttributes（扩展端 Step 2 抓的）===
        // 没有时退化用 cloned（来自源 SKU 的共用属性）
        const variantAttrs = publishVariantOzonAttrSets[idx]?.length
          ? publishVariantOzonAttrSets[idx]
          : null;
        const finalAttrs = variantAttrs && variantAttrs.length
          ? variantAttrs
          : (cloned?.attributes || []);
        const publishAttrs = finalAttrs.length
          ? sanitizeOzonVariantPublishAttributes(syncOzonCoreTextAttributes(finalAttrs, subName, itemDescription), { variantIndex: idx })
          : [];

        // 维度：每个变体自己的 > 整组 dims
        const subWeight = (typeof v.weight === 'number' && v.weight > 0) ? v.weight : dims.weight;
        const subHeight = (typeof v.height === 'number' && v.height > 0) ? v.height : dims.height;
        const subDepth = (typeof v.depth === 'number' && v.depth > 0) ? v.depth : dims.depth;
        const subWidth = (typeof v.width === 'number' && v.width > 0) ? v.width : dims.width;

        return {
          name: subName,
          offer_id: buildOfferId(subSku, `${subSku}-${randomSuffix(4)}`, getVariantCustomOfferId(item, v, idx)),
          description_category_id: categoryId,
          type_id: typeId,
          price: String(subPrice),
          old_price: String(Math.ceil(subPrice * 1.2)),
          vat: '0',
          currency_code: 'CNY',
          dimension_unit: 'mm',
          weight_unit: 'g',
          weight: subWeight,
          height: subHeight,
          depth: subDepth,
          width: subWidth,
          images: subImages,
          ...(itemDescription ? { description: itemDescription } : {}),
          ...(publishAttrs.length ? { attributes: publishAttrs } : {}),
          // 自定义字段：变体属性（颜色/尺码等），等真实数据回流后映射成 OZON 真实 attribute_id
          _variantAttrs: subAttrs,
          _sourceVariantSku: subSku,
          _sourceItemId: item.id,
          _sourceModelId: item.modelId || null,
          _hasOwnAttrs: !!variantAttrs,
          _sourceRichDescriptionJson: sourceRichDescriptionJson || null,
          _sourceVideos: sourceVideos,
          _sourceVideoTransferDiagnostic: sourceVideoTransferDiagnostic,
          _sourceStandardAttributes: sourceStandardAttributes,
          _isVariantItem: true,
        };
      }));
      return subItems;
    }));
    importItems = nested.flat();
    } catch (e: any) {
      return reply.send({ code: 0, msg: `图片处理失败: ${e.message?.slice(0, 400) || '未知错误'}` });
    }

    if (!publishCatalogSnapshot) {
      try {
        publishCatalogSnapshot = await loadAuthoritativeOzonCategoryCatalog({
          shopId: body.shopId,
          fetchTree: async (language) => client.getDescriptionCategoryTree({ language }),
        });
      } catch {
        return reply.status(503).send({
          code: 0,
          errorCode: 'ozon_category_catalog_unavailable',
          msg: '当前 Ozon 官方类目目录不可用，请稍后重试',
        });
      }
    }
    if (!publishCatalogSnapshot.catalogRevision || !Array.isArray(publishCatalogSnapshot.entries)) {
      return reply.status(503).send({
        code: 0,
        errorCode: 'ozon_category_catalog_invalid',
        msg: '当前 Ozon 官方类目目录无效，请稍后重试',
      });
    }
    for (const group of groupPublishItemsByCategory(importItems)) {
      if (!selectableOfficialOzonCategoryTarget(publishCatalogSnapshot, group.categoryId, group.typeId)) {
        return reply.status(422).send({
          code: 0,
          errorCode: 'ozon_category_target_invalid',
          msg: `Ozon 类目/type ${group.categoryId}/${group.typeId} 不在当前可用官方目录中`,
        });
      }
    }

    // 按每个 payload item 自己的类目补属性，避免批量多类目上架时第一类目污染整批。
    const attrDictCache = new Map<string, { id: number; value?: string | null }[]>();
    const persistentAttrDictStore = createPrismaOzonAttributeDictionaryCacheStore(prisma as any);
    const persistentAttrDefinitionStore = createPrismaOzonAttributeDefinitionCacheStore(prisma as any);
    const getAttributeDictValues = async (categoryId: number, typeId: number, attributeId: number, language = 'DEFAULT') => {
      const dictKey = `${categoryId}:${typeId}:${attributeId}:${language}:${publishCatalogSnapshot.catalogRevision}`;
      if (attrDictCache.has(dictKey)) return attrDictCache.get(dictKey)!;
      const result = await getCachedOzonAttributeValues({
        description_category_id: categoryId,
        type_id: typeId,
        attribute_id: attributeId,
        language,
        catalogRevision: publishCatalogSnapshot.catalogRevision,
      }, {
        store: persistentAttrDictStore,
        fetchPage: (params) => client.getAttributeValuesPage({
          description_category_id: params.description_category_id,
          type_id: params.type_id,
          attribute_id: params.attribute_id,
          language: params.language,
          last_value_id: params.last_value_id,
          limit: params.limit,
        }),
      });
      attrDictCache.set(dictKey, result.values);
      if (result.source !== 'ozon_api') {
        console.log(`[publish-ozon dict-cache] ${result.source}: attr#${attributeId} category=${categoryId}/${typeId} values=${result.values.length}${result.warning ? ` warning=${result.warning.slice(0, 150)}` : ''}`);
      }
      return result.values;
    };
    const richContentTrace: any[] = [];
    const richContentTraceSeen = new Set<string>();
    const richContentAttrCache = new Map<string, Promise<{ status: string; attribute: any | null; error?: string }>>();
    const sizeChartTrace: any[] = [];
    const sizeChartTraceSeen = new Set<string>();
    const sizeChartAttrCache = new Map<string, Promise<{ status: string; attribute: any | null; error?: string }>>();
    const videoTrace: any[] = [];
    const videoTraceSeen = new Set<string>();
    const sourceStandardAttributeTrace: any[] = [];
    const sourceStandardAttributeTraceSeen = new Set<string>();
    const MANUFACTURER_NAMES = /производитель|manufacturer/i;
    const BRAND_NAMES = /бренд|brand/i;
    for (const group of groupPublishItemsByCategory(importItems)) {
      try {
        const categoryDefinitionResult = await getCachedOzonAttributeDefinitions({
          shopId: body.shopId,
          descriptionCategoryId: group.categoryId,
          typeId: group.typeId,
          language: 'DEFAULT',
          catalogRevision: publishCatalogSnapshot.catalogRevision,
        }, {
          store: persistentAttrDefinitionStore,
          fetchDefinitions: () => client.getDescriptionCategoryAttributes({
            description_category_id: group.categoryId,
            type_id: group.typeId,
            language: 'DEFAULT',
          }),
        });
        const allAttrs = categoryDefinitionResult.definitions.map(toOzonCategoryAttributeDefinition);
        const requiredAttrs = allAttrs.filter((a) => a.is_required);

        const brandAttrDef = allAttrs.find((a) => BRAND_NAMES.test(a.name)) || allAttrs.find((a) => a.id === 85);
        const mfrAttrDef = requiredAttrs.find((a) => MANUFACTURER_NAMES.test(a.name));
        const originCountryAttrDef = allAttrs.find((a) => a.id === OZON_ORIGIN_COUNTRY_ATTR_ID);
        const markingCodeAttrDef = allAttrs.find((a) => a.id === OZON_MARKING_CODE_REQUIRED_ATTR_ID);
        const richContentAttrDef = resolveOzonRichContentAttributeDef(allAttrs);
        const sizeChartAttrDef = resolveOzonSizeChartAttributeDef(allAttrs);

        console.log(`[publish-ozon] category attrs ${group.categoryId}/${group.typeId}: total=${allAttrs.length}, required=${requiredAttrs.length}, brand=${brandAttrDef?.id || 'NOT_FOUND'}, manufacturer=${mfrAttrDef?.id || 'NOT_FOUND'}, rich=${richContentAttrDef?.id || 'NOT_FOUND'}, sizeChart=${sizeChartAttrDef?.id || 'NOT_FOUND'}`);

        let targetBrandEntry: { id: number; value: string } | null = null;
        if (brandAttrDef) {
          try {
            const brandValues = await getAttributeDictValues(group.categoryId, group.typeId, brandAttrDef.id);
            const ownHit = brandPolicy.mode === 'own'
              ? findBrandDictionaryEntry(brandValues, brandPolicy.ownBrand)
              : null;
            const noBrand = findNoBrandDictionaryEntry(brandValues);
            if (ownHit) {
              targetBrandEntry = { id: ownHit.id, value: String(ownHit.value || brandPolicy.ownBrand) };
              console.log(`[publish-ozon] matched own brand "${targetBrandEntry.value}" dict_id=${ownHit.id} for attr ${brandAttrDef.id}`);
            } else if (noBrand) {
              targetBrandEntry = { id: noBrand.id, value: String(noBrand.value || 'Нет бренда') };
              console.log(`[publish-ozon] found "${targetBrandEntry.value}" dict_id=${noBrand.id} for attr ${brandAttrDef.id} category=${group.categoryId}/${group.typeId}`);
            } else {
              console.warn(`[publish-ozon] no "Нет бренда / Без бренда" found in brand dictionary (${brandValues.length} values) category=${group.categoryId}/${group.typeId}`);
            }
          } catch (e: any) {
            console.warn(`[publish-ozon] failed to query brand dictionary category=${group.categoryId}/${group.typeId}:`, e.message?.slice(0, 150));
          }
        }

        let originCountryValues: { id: number; value: string; info: string; picture: string }[] = [];
        if (originCountryAttrDef) {
          try {
            originCountryValues = await getAttributeDictValues(group.categoryId, group.typeId, OZON_ORIGIN_COUNTRY_ATTR_ID) as any;
          } catch (e: any) {
            console.warn(`[publish-ozon] failed to query origin country dictionary category=${group.categoryId}/${group.typeId}:`, e.message?.slice(0, 150));
          }
        }

        for (const importItem of group.items) {
          if (!importItem.attributes) importItem.attributes = [];
          // 深拷贝 cloned.attributes，避免多个 sub-SKU 共用同一个数组引用导致互相污染
          importItem.attributes = importItem.attributes.map((a: any) => ({
            ...a,
            values: Array.isArray(a.values) ? a.values.map((v: any) => ({ ...v })) : a.values,
          }));
          importItem.attributes = normalizeOzonOriginCountryForChinaSeller(importItem.attributes, originCountryValues);
          if (markingCodeAttrDef || importItem.attributes.some((attr: any) => Number(attr.id) === OZON_MARKING_CODE_REQUIRED_ATTR_ID)) {
            importItem.attributes = normalizeOzonMarkingCodeRequirementForChinaSeller(importItem.attributes, allAttrs);
          }

          importItem.attributes = syncOzonVariantGroupingAttributes(importItem.attributes, importItem);

          const richSource = String(importItem._sourceRichDescriptionJson || '').trim();
          if (richSource) {
            const sourceKey = String(importItem._sourceItemId || importItem.offer_id || 'unknown');
            const traceKey = `${group.categoryId}:${group.typeId}:${sourceKey}`;
            let hasDedicatedSizeChartAttribute = false;
            if (sizeChartAttrDef) {
              if (!sizeChartAttrCache.has(traceKey)) {
                sizeChartAttrCache.set(traceKey, Promise.resolve().then(() => {
                  try {
                    const attribute = buildOzonSizeChartAttribute(richSource, {
                      attributeId: Number(sizeChartAttrDef.id),
                    });
                    return { status: attribute ? 'generated' : 'empty', attribute };
                  } catch (e: any) {
                    return { status: 'failed', attribute: null, error: e?.message ? String(e.message).slice(0, 300) : 'unknown error' };
                  }
                }));
              }
              const sizeChartResult = await sizeChartAttrCache.get(traceKey)!;
              if (!sizeChartTraceSeen.has(traceKey)) {
                sizeChartTraceSeen.add(traceKey);
                sizeChartTrace.push({
                  sourceItemId: importItem._sourceItemId || null,
                  offerId: importItem.offer_id,
                  categoryId: group.categoryId,
                  typeId: group.typeId,
                  status: sizeChartResult.status,
                  attributeId: sizeChartResult.attribute?.id || null,
                  error: sizeChartResult.error || null,
                });
              }
              if (sizeChartResult.attribute) {
                hasDedicatedSizeChartAttribute = true;
                importItem.attributes = appendOzonSizeChartAttribute(importItem.attributes, sizeChartResult.attribute);
              }
            }
            if (!richContentAttrDef) {
              if (!richContentTraceSeen.has(traceKey)) {
                richContentTraceSeen.add(traceKey);
                richContentTrace.push({
                  sourceItemId: importItem._sourceItemId || null,
                  offerId: importItem.offer_id,
                  categoryId: group.categoryId,
                  typeId: group.typeId,
                  status: 'skipped',
                  reason: 'category_missing_rich_content_attr',
                });
              }
            } else {
              if (!richContentAttrCache.has(traceKey)) {
                richContentAttrCache.set(traceKey, (async () => {
                  try {
                    const attribute = await buildOzonRichContentAttribute(richSource, {
                      attributeId: Number(richContentAttrDef.id),
                      imageMapper: (url) => transferRichContentImage(url, body.shopId, userId),
                      sizeChartImageMapper: (chart) => uploadGeneratedSizeChartImage(chart, body.shopId, userId),
                      includeNativeSizeChart: !hasDedicatedSizeChartAttribute,
                    });
                    return { status: attribute ? 'generated' : 'empty', attribute };
                  } catch (e: any) {
                    return { status: 'failed', attribute: null, error: e?.message ? String(e.message).slice(0, 300) : 'unknown error' };
                  }
                })());
              }
              const result = await richContentAttrCache.get(traceKey)!;
              if (!richContentTraceSeen.has(traceKey)) {
                richContentTraceSeen.add(traceKey);
                richContentTrace.push({
                  sourceItemId: importItem._sourceItemId || null,
                  offerId: importItem.offer_id,
                  categoryId: group.categoryId,
                  typeId: group.typeId,
                  status: result.status,
                  attributeId: result.attribute?.id || null,
                  error: result.error || null,
                });
              }
              if (result.attribute) {
                importItem.attributes = appendOzonRichContentAttribute(importItem.attributes, result.attribute);
              }
            }
          }

          const videoTransferDiagnostic = metadataRecord(importItem._sourceVideoTransferDiagnostic);
          const videoTransferErrors = Array.isArray(videoTransferDiagnostic.errors) ? videoTransferDiagnostic.errors : [];
          const videoTransferAttempted = Number(videoTransferDiagnostic.attempted || 0);
          const videoTransferTransferred = Number(videoTransferDiagnostic.transferred || 0);
          const videoAttrsResult = appendCollectedOzonVideoMediaAttributes(importItem.attributes, importItem._sourceVideos);
          if (videoAttrsResult.generatedCount > 0) {
            importItem.attributes = videoAttrsResult.attributes;
            if (!videoTraceSeen.has(importItem.offer_id)) {
              videoTraceSeen.add(importItem.offer_id);
              videoTrace.push({
                offerId: importItem.offer_id,
                status: 'pending',
                reason: 'ozon_video_media_attributes_generated',
                message: 'Generated Ozon video media attributes from collected Ozon CDN sourceVideos; Ozon will process them with the product import task.',
                sourceVideos: Array.isArray(importItem._sourceVideos) ? importItem._sourceVideos : [],
              });
            }
          } else if (videoTransferAttempted > 0 && videoTransferTransferred === 0 && videoTransferErrors.length > 0) {
            const message = String(videoTransferErrors[0]?.error || 'Ozon CDN video upload failed');
            const traceKey = sourceVideoTransferFailureTraceKey(importItem, message);
            if (!videoTraceSeen.has(traceKey)) {
              videoTraceSeen.add(traceKey);
              videoTrace.push({
                offerId: importItem.offer_id,
                status: 'failed',
                reason: 'ozon_cdn_upload_failed',
                message: sourceVideoTransferFailureMessage(message),
                sourceVideos: Array.isArray(importItem._sourceVideos) ? importItem._sourceVideos : [],
              });
            }
          } else {
            const videoPlan = hasOzonVideoMediaAttributes(importItem.attributes)
              ? null
              : planCollectedVideoPublish(importItem._sourceVideos, importItem.offer_id);
            if (videoPlan && !videoTraceSeen.has(videoPlan.offerId)) {
              videoTraceSeen.add(videoPlan.offerId);
              videoTrace.push(videoPlan);
            }
          }

          const existingIds = new Set(importItem.attributes.map((a: any) => a.id));

          if (brandAttrDef && !existingIds.has(brandAttrDef.id) && targetBrandEntry) {
            importItem.attributes.push({ id: brandAttrDef.id, complex_id: 0, values: [{ value: targetBrandEntry.value, dictionary_value_id: targetBrandEntry.id }] });
            console.log(`[publish-ozon] injected "${targetBrandEntry.value}" (dict_id=${targetBrandEntry.id}) for attr ${brandAttrDef.id} category=${group.categoryId}/${group.typeId}`);
          }

          if (mfrAttrDef && !existingIds.has(mfrAttrDef.id)) {
            const placeholder = `manufacturer-${Math.random().toString(16).slice(2, 14).padEnd(12, '0')}`;
            importItem.attributes.push({ id: mfrAttrDef.id, complex_id: 0, values: [{ value: placeholder, dictionary_value_id: 0 }] });
            console.log(`[publish-ozon] injected manufacturer placeholder for attr ${mfrAttrDef.id} (${mfrAttrDef.name}) category=${group.categoryId}/${group.typeId}`);
          }

          if (importItem._sourceStandardAttributes) {
            const traceKey = String(group.categoryId) + ':' + String(group.typeId) + ':' + String(importItem.offer_id || '');
            const plan = buildSourceStandardOzonAttributePlan(importItem._sourceStandardAttributes, allAttrs, importItem.attributes);
            if (!sourceStandardAttributeTraceSeen.has(traceKey)) {
              sourceStandardAttributeTraceSeen.add(traceKey);
              if (plan.candidates.length || plan.missingRequired.length) {
                sourceStandardAttributeTrace.push({
                  offerId: importItem.offer_id,
                  sourceItemId: importItem._sourceItemId || null,
                  sourceVariantSku: importItem._sourceVariantSku || null,
                  categoryId: group.categoryId,
                  typeId: group.typeId,
                  status: 'source_standard_ozon_attribute_plan',
                  candidates: plan.candidates,
                  missingRequired: plan.missingRequired,
                });
              }
            }
            const standardAttrs = await buildSourceStandardOzonPublishAttributes({
              standard: importItem._sourceStandardAttributes,
              categoryAttrs: allAttrs,
              existingAttributes: importItem.attributes,
              getAttributeDictValues: (attributeId) => getAttributeDictValues(group.categoryId, group.typeId, attributeId),
            });
            if (standardAttrs.attributes.length) {
              importItem.attributes.push(...standardAttrs.attributes);
              console.log(`[publish-ozon source-standard] offer=${importItem.offer_id} injected attrs=${standardAttrs.applied.map((entry) => `${entry.attributeId}:${entry.standardKey}:${entry.matchType}`).join(',')} category=${group.categoryId}/${group.typeId}`);
            }
          }

          const variantAttrs: Record<string, string> = importItem._variantAttrs || {};
          if (importItem._hasOwnAttrs && Object.keys(variantAttrs).length) {
            console.log(`[publish-ozon variant] offer=${importItem.offer_id} has own ozonAttributes; override variable aspects from collected webAspects`);
          }
          for (const [aspectName, aspectValue] of Object.entries(variantAttrs)) {
            if (!aspectValue) continue;
            const aspectLower = aspectName.toLowerCase();
            const attrDef = allAttrs.find((a) => a.name && a.name.toLowerCase() === aspectLower)
              || allAttrs.find((a) => a.name && a.name.toLowerCase().includes(aspectLower))
              || allAttrs.find((a) => a.name && aspectLower.includes(a.name.toLowerCase()));
            if (!attrDef) {
              console.warn(`[publish-ozon variant] aspect "${aspectName}" not found in category attrs ${group.categoryId}/${group.typeId} (offer ${importItem.offer_id})`);
              continue;
            }
            if (importItem._hasOwnAttrs && !shouldApplyCollectedVariantAttrOverride(importItem.attributes, attrDef.id)) {
              console.log(`[publish-ozon variant] keep official attr#${attrDef.id}(${attrDef.name}) for offer=${importItem.offer_id}; skip collected web aspect "${aspectName}"`);
              continue;
            }

            const strictColorDictionaryAttr = Boolean(attrDef.dictionary_id && attrDef.dictionary_id > 0 && isStrictColorVariantName(aspectName));
            let resolvedValues: { value: string; dictionary_value_id: number }[] = strictColorDictionaryAttr
              ? []
              : [{
                value: String(aspectValue),
                dictionary_value_id: 0,
              }];
            let matchLabel = 'text';
            if (attrDef.dictionary_id && attrDef.dictionary_id > 0) {
              try {
                const dict = await getAttributeDictValues(group.categoryId, group.typeId, attrDef.id);
                const resolved = resolveOzonDictionaryAttributeValues(aspectValue, dict, {
                  allowTextFallback: !strictColorDictionaryAttr,
                  allowPartialDictionaryValues: strictColorDictionaryAttr,
                });
                if (resolved.values.length) resolvedValues = resolved.values;
                matchLabel = resolved.matchType;
                if (resolved.matched) {
                  console.log(`[publish-ozon variant] dict ${resolved.matchType}: attr#${attrDef.id} "${aspectValue}" -> ${resolvedValues.map((value) => `${value.dictionary_value_id}:${value.value}`).join(', ')} category=${group.categoryId}/${group.typeId}`);
                } else if (strictColorDictionaryAttr) {
                  console.warn(`[publish-ozon variant] strict color dict miss: attr#${attrDef.id}(${attrDef.name}) value="${aspectValue}" not matched in ${dict.length} entries; omit invalid text fallback`);
                } else {
                  console.warn(`[publish-ozon variant] dict miss: attr#${attrDef.id}(${attrDef.name}) value="${aspectValue}" not fully matched in ${dict.length} entries; send collected text instead of cloned value`);
                }
              } catch (e: any) {
                console.warn(`[publish-ozon variant] failed to query dict for attr#${attrDef.id} category=${group.categoryId}/${group.typeId}:`, e.message?.slice(0, 150));
              }
            }

            importItem.attributes = importItem.attributes.filter((a: any) => a.id !== attrDef.id);
            if (!resolvedValues.length) {
              console.warn(`[publish-ozon variant] offer=${importItem.offer_id} attr#${attrDef.id}(${attrDef.name})="${aspectValue}" skipped because no valid dictionary value was resolved`);
              continue;
            }
            importItem.attributes.push({
              id: attrDef.id,
              complex_id: 0,
              values: resolvedValues,
            });
            console.log(`[publish-ozon variant] offer=${importItem.offer_id} attr#${attrDef.id}(${attrDef.name})="${aspectValue}" dict=${attrDef.dictionary_id} match=${matchLabel} values=${resolvedValues.length} category=${group.categoryId}/${group.typeId}`);
          }
        }
      } catch (e: any) {
        if (e instanceof OzonAttributeDefinitionsRequiredError) {
          return reply.status(e.statusCode).send({
            code: 0,
            errorCode: e.code,
            msg: e.message,
          });
        }
        return reply.status(503).send({
          code: 0,
          errorCode: 'ozon_attribute_definitions_unavailable',
          msg: `无法取得 Ozon 类目属性定义 ${group.categoryId}/${group.typeId}，请稍后重试`,
        });
      }
    }

    const firstItem = importItems[0];
    console.log('=== [publish-ozon] DIAGNOSTIC ===');
    console.log('description_category_id:', firstItem?.description_category_id);
    console.log('type_id:', firstItem?.type_id);
    console.log('dimensions:', { weight: firstItem?.weight, height: firstItem?.height, depth: firstItem?.depth, width: firstItem?.width });
    console.log('attributes count:', firstItem?.attributes?.length || 0);
    const brandAttr = firstItem?.attributes?.find((a: any) => a.id === 85);
    console.log('brand(85):', brandAttr ? JSON.stringify(brandAttr) : 'MISSING (followBrand=' + followBrand + ')');
    if (firstItem?.attributes?.length) {
      console.log('first 3 attributes:', JSON.stringify(firstItem.attributes.slice(0, 3), null, 2));
    } else {
      console.log('WARNING: NO ATTRIBUTES! metadata was:', JSON.stringify(items[0]?.metadata));
    }
    console.log('=================================');

    try {
      await assertObservedLegacyPublish();
    } catch (caught) {
      return sendSourceWorkflowLegacyPublishError(reply, caught);
    }

    try {
      // 把诊断字段（_variantAttrs/_sourceItemId/_sourceModelId）抽出来留给 SyncJob，发给 OZON 的 payload 必须干净
      const variantTrace = importItems
        .filter((i) => i._isVariantItem || i._variantAttrs)
        .map((i) => ({
          offerId: i.offer_id,
          sourceItemId: i._sourceItemId || null,
          sourceVariantSku: i._sourceVariantSku || null,
          sourceModelId: i._sourceModelId || null,
          variantAttrs: i._variantAttrs || null,
        }));
      const mainPublisherParityItemTrace = importItems.flatMap((item, ordinal) => {
        const supplyGoodsId = String(item._sourceItemId || '').trim();
        if (!supplyGoodsId) return [];
        const sourceSkuAlias = String(item._sourceVariantSku || '').trim();
        return [{
          ordinal,
          supplyGoodsId,
          ...(sourceSkuAlias ? { sourceSkuAlias } : {}),
        }];
      });
      const cleanItems = importItems.map((i) => {
        const {
          _variantAttrs,
          _sourceVariantSku,
          _sourceItemId,
          _sourceModelId,
          _hasOwnAttrs,
          _sourceRichDescriptionJson,
          _sourceVideos,
          _sourceVideoTransferDiagnostic,
          _sourceStandardAttributes,
          _isVariantItem,
          ...rest
        } = i;
        return rest;
      });

      mainPublisherParityReport = await observePublisherParity({
        endpoint: '/v3/product/import',
        items: cleanItems,
        supplyGoodsIds: items.map((item) => item.id),
        itemTrace: mainPublisherParityItemTrace,
      });
      try {
        await assertObservedLegacyPublish();
      } catch (caught) {
        if (body.jobId && caught instanceof SourceWorkflowLegacyPublishError) {
          await upsertPublishOzonSyncJob({
            jobId: body.jobId,
            shopId: body.shopId,
            status: 'FAILED',
            finishedAt: new Date(),
            payload: {
              ...metadataRecord(existingPublishJob?.payload),
              source: 'browser-one-click-listing',
              stage: 'rollout_blocked',
              sourceListingWorkflow: sourceListingCompatibilityMetadata(sourceListingCompatibility),
              ...(mainPublisherParityReport
                ? { publisherEntrypointParity: mainPublisherParityReport }
                : {}),
              ...(fallbackPublisherParityForSharedJob
                ? { fallbackPublisherEntrypointParity: fallbackPublisherParityForSharedJob }
                : {}),
              ...(fallbackTaskId !== null
                ? {
                    fallbackPublish: {
                      taskId: fallbackTaskId,
                      itemCount: fallbackCount,
                      error: fallbackError,
                    },
                  }
                : {}),
              entry: body.source || 'collect-page',
              mode,
              sourceSkus: items.map((item) => item.sku).filter(Boolean),
            },
            errorMessage: caught.message,
          }).catch(() => null);
        }
        return sendSourceWorkflowLegacyPublishError(reply, caught);
      }
      const result = await client.importProducts(cleanItems);
      const taskId = result.result.task_id;

      let finalVideoTrace = videoTrace;
      let videoPublishStatus: 'not_applicable' | 'success' | 'partial_failed' | 'failed' | 'pending' | 'partial_pending' | 'manual_required' | 'partial_manual_required' = videoTrace.length ? 'manual_required' : 'not_applicable';
      if (videoTrace.length) {
        finalVideoTrace = [];
        for (const plan of videoTrace) {
          if (plan.status === 'pending') {
            recordVideoPublishDiagnostic(finalVideoTrace, {
              offerId: plan.offerId,
              status: 'pending',
              sourceVideos: plan.sourceVideos,
              reason: plan.reason,
              message: plan.message,
            });
          } else if (plan.status === 'failed') {
            recordVideoPublishDiagnostic(finalVideoTrace, {
              offerId: plan.offerId,
              status: 'failed',
              sourceVideos: plan.sourceVideos,
              reason: plan.reason,
              message: plan.message,
            });
          } else {
            recordVideoPublishDiagnostic(finalVideoTrace, {
              offerId: plan.offerId,
              status: 'skipped',
              sourceVideos: plan.sourceVideos,
              reason: plan.reason,
              message: plan.message,
            });
          }
        }
        if (finalVideoTrace.some((entry) => entry.status === 'skipped')) {
          console.warn('[publish-ozon video] skipped collected videos: Ozon documents only describe Seller media tab, XLS template, or Ozon Seller app upload; no documented Seller API endpoint is configured');
        }
        const videoFailedCount = finalVideoTrace.filter((entry) => entry.status === 'failed').length;
        const videoSkippedCount = finalVideoTrace.filter((entry) => entry.status === 'skipped').length;
        const videoPendingCount = finalVideoTrace.filter((entry) => entry.status === 'pending').length;
        const videoUploadedCount = finalVideoTrace.filter((entry) => entry.status === 'uploaded').length;
        const videoBlockedCount = videoFailedCount + videoSkippedCount;
        videoPublishStatus = videoPendingCount > 0
          ? (videoUploadedCount > 0 || videoBlockedCount > 0 ? 'partial_pending' : 'pending')
          : videoFailedCount > 0
            ? (videoUploadedCount > 0 || videoSkippedCount > 0 ? 'partial_failed' : 'failed')
            : videoSkippedCount > 0
              ? (videoUploadedCount > 0 ? 'partial_manual_required' : 'manual_required')
              : 'success';
      }

      const mainOfferImages: Record<string, string> = {};
      const mainOfferImageLists: Record<string, string[]> = {};
      for (const it of cleanItems) {
        recordOfferPublishImages(mainOfferImageLists, mainOfferImages, it.offer_id, it.images);
      }

      const mainJobPayload = {
        taskId,
        itemCount: cleanItems.length,
        sourceItemCount: items.length,
        source: isBrowserOneClickPublishJob ? 'browser-one-click-listing' : 'collect-publish',
        ...(isBrowserOneClickPublishJob ? {
          browserOneClickJob: true,
          publishSource: 'collect-publish',
          stage: 'publishing',
          submittedAt: existingPublishPayload.submittedAt || null,
          publish: existingPublishPayload.publish || null,
        } : {}),
        entry: body.source || 'collect-page',
        sourceListingWorkflow: sourceListingCompatibilityMetadata(sourceListingCompatibility),
        ...(mainPublisherParityReport
          ? { publisherEntrypointParity: mainPublisherParityReport }
          : {}),
        ...(body.jobId && fallbackPublisherParityForSharedJob
          ? { fallbackPublisherEntrypointParity: fallbackPublisherParityForSharedJob }
          : {}),
        ...(body.jobId && fallbackTaskId !== null
          ? {
              fallbackPublish: {
                taskId: fallbackTaskId,
                itemCount: fallbackCount,
                error: fallbackError,
              },
            }
          : {}),
        mode,
        followBrand,
        warehouseId: body.warehouseId ?? null,
        offerIds: cleanItems.map((i) => i.offer_id),
        sourceSkus: items.map((i) => i.sku).filter(Boolean),
        offerImages: Object.keys(mainOfferImages).length ? mainOfferImages : null,
        offerImageLists: Object.keys(mainOfferImageLists).length ? mainOfferImageLists : null,
        variantTrace: variantTrace.length ? variantTrace : null,
        richContentTrace: richContentTrace.length ? richContentTrace : null,
        sizeChartTrace: sizeChartTrace.length ? sizeChartTrace : null,
        videoTrace: finalVideoTrace.length ? finalVideoTrace : null,
        sourceStandardAttributeTrace: sourceStandardAttributeTrace.length ? sourceStandardAttributeTrace : null,
        videoPublishStatus,
        videoPublishedCount: finalVideoTrace.filter((entry) => entry.status === 'uploaded').length,
        videoPublishFailedCount: finalVideoTrace.filter((entry) => entry.status === 'failed').length,
        videoPublishSkippedCount: finalVideoTrace.filter((entry) => entry.status === 'skipped').length,
        videoPublishPendingCount: finalVideoTrace.filter((entry) => entry.status === 'pending').length,
      };
      const mainJob = await upsertPublishOzonSyncJob({
        jobId: body.jobId,
        shopId: body.shopId,
        status: 'RUNNING',
        payload: mainJobPayload,
      });
      void enqueueProductSyncAfterPublish(body.shopId, 'collect-publish');

      for (const item of items) {
        await prisma.supplyGoods.update({ where: { id: item.id }, data: { status: 'listed' } });
      }
      scheduleEphemeralListingCleanup(items, userId, 5 * 60 * 1000);

      const variantNote = variantTrace.length ? `（含 ${variantTrace.length} 个子 SKU 展开）` : '';
      return reply.send({
        code: 1,
        msg: `已提交 ${cleanItems.length} 件商品${variantNote}（${mode === 'clone' ? '复制' : '跟卖'}）到 OZON，任务ID: ${taskId}`,
        data: { taskId, jobId: mainJob.id, count: cleanItems.length, sourceCount: items.length, mode, followBrand, variantCount: variantTrace.length },
      });
    } catch (e: any) {
      const detailMsg = getOzonPublishErrorMessage(e);
      console.error(`[publish-ozon] /v3/product/import failed:`, getOzonPublishErrorLogContext(e));
      if (body.jobId) {
        await upsertPublishOzonSyncJob({
          jobId: body.jobId,
          shopId: body.shopId,
          status: 'FAILED',
          finishedAt: new Date(),
          payload: {
            ...metadataRecord(existingPublishJob?.payload),
            source: 'browser-one-click-listing',
            stage: 'publish_failed',
            sourceListingWorkflow: sourceListingCompatibilityMetadata(sourceListingCompatibility),
            ...(mainPublisherParityReport
              ? { publisherEntrypointParity: mainPublisherParityReport }
              : {}),
            ...(fallbackPublisherParityForSharedJob
              ? { fallbackPublisherEntrypointParity: fallbackPublisherParityForSharedJob }
              : {}),
            ...(fallbackTaskId !== null
              ? {
                  fallbackPublish: {
                    taskId: fallbackTaskId,
                    itemCount: fallbackCount,
                    error: fallbackError,
                  },
                }
              : {}),
            entry: body.source || 'collect-page',
            mode,
            sourceSkus: items.map((i) => i.sku).filter(Boolean),
          },
          errorMessage: detailMsg,
        }).catch(() => null);
      }
      return reply.send({ code: 0, msg: `上架失败: ${detailMsg}` });
    }
  });

  registerCollectOzonAndCategoryRoutes(app, {
    featureFlags,
    sourceOzonCategoryMappingService,
    loadCanonicalSourceOzonCategoryContext,
    loadAuthoritativeOzonCategoryCatalog,
    selectableOfficialOzonCategoryTarget,
    sourceOzonCategoryKey,
    sourceCategorySignature,
    sourceOzonLegacyConfirmedMappingWhere,
    metadataRecord,
    buildSourceOzonCategoryCandidates,
    toOzonCategoryAttributeDefinition,
    createAiOzonCategoryTranslationEnricher,
    mergeSourceOzonCategoryMetadata,
    mappingRouteError,
    SourceOzonCategoryRouteError,
    sourceOzonCategoryConfirmationSchema,
    processWatermarkItemsWithConcurrency,
  });
}
