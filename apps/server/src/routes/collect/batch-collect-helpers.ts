import { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma.js';
import { resolveCollectedPrice } from '../../services/collect-pricing.js';
import { buildSourceProductProfile } from '../../services/source-product-profile.js';
import {
  sourceWorkflowFeatureFlags,
  type SourceCaptureRolloutStage,
  type SourceWorkflowFeatureDecision,
  type SourceWorkflowFeatureFlagEvaluator,
} from '../../services/source-workflow-feature-flags.js';
import { normalizeSourceStandardAttributes } from 'shared/source-standard-attributes';
import {
  normalizeProductId,
  resolveCollectedDisplayTitle,
} from '../../services/collect-title-normalizer.js';
import { metadataRecord } from './category-helpers.js';
import { sanitizePublishDescription } from './variant-sanitize.js';
import {
  buildCollectedGoodsMetadata,
  cloneMetadataJson,
  finiteMetadataNumber,
  isDomesticCollectedSource,
  isPublishableSourceRichContentDraft,
  prepareCollectedSourceImageMetadata,
  publishableSourceRichContentPayload,
  validateDomesticCollectPayload,
} from './metadata-and-draft-helpers.js';

export const EPHEMERAL_LISTING_TTL_MS = 5 * 60 * 1000;
export const DOMESTIC_SOURCE_PLATFORMS = ['1688', 'pdd', 'taobao', 'tmall', 'xianyu', 'goofish'];

export interface CollectSourceCaptureService {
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
}

export interface CollectBatchRequestBody {
  items: any[];
  collectPhase?: string;
  ephemeralListing?: boolean;
  ephemeralListingSource?: string;
}

export interface CollectBatchDependencies {
  featureFlags?: SourceWorkflowFeatureFlagEvaluator;
  sourceCaptureService?: CollectSourceCaptureService;
}

export interface CollectBatchResult {
  statusCode: number;
  body: Record<string, unknown>;
}

export async function upsertPublishOzonSyncJob(input: {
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

export function isEphemeralListingMetadata(value: unknown): boolean {
  return metadataRecord(value).ephemeralListing === true;
}

export function ephemeralListingMetadataWhere(): Record<string, unknown> {
  return {
    metadata: { path: ['ephemeralListing'], equals: true } as any,
  };
}

function escapePostgresLike(value: string): string {
  return value.replace(/[\\%_]/g, '\\$&');
}

export function visibleSupplyGoodsWhereSql(input: {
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

export async function findVisibleSupplyGoodsPage(input: {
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

export async function findVisibleSupplyGoodsIdsBySku(userId: string, skus: string[], limit?: number): Promise<string[]> {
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

export function scheduleEphemeralListingCleanup(items: Array<{ id: string; metadata?: unknown }>, userId: string, delayMs = EPHEMERAL_LISTING_TTL_MS): void {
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

export function purgeExpiredEphemeralListingRecords(userId: string): Promise<unknown> {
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

export function getCollectedSourceVideos(item: { metadata?: unknown }): unknown[] {
  const meta = metadataRecord(item.metadata);
  return Array.isArray(meta.sourceVideos) ? meta.sourceVideos : [];
}

export function collectItemResponse(row: any): any {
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

export function sourceVideosNeedingRetransfer(value: unknown[]): Array<Record<string, unknown>> {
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

export function mergeRetransferredSourceVideos(original: unknown[], retryVideos: Array<Record<string, unknown>>, transferredVideos: unknown[]): unknown[] {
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

export function isNonEmptyObject(value: unknown): value is Record<string, any> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

export function mergeCollectedMetadata(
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

export async function ensureSourceProductProfileForListRow<T extends {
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

export async function findExistingCollectedOzonGoods(userId: string, item: {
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

/** 批量按父 SKU / sourceProductId / 子变体 SKU 一次查回完整可见的已采集商品。 */
export async function findCollectedGoodsBySkus(userId: string, rawSkus: unknown[]) {
  const skus = Array.from(new Set(rawSkus.map((s) => String(s || '').trim()).filter(Boolean))).slice(0, 200);
  if (!skus.length) return { skus: [] as string[], rows: [] as any[], matchedBySku: {} as Record<string, string> };

  const skuSet = new Set(skus);
  const directCandidates = await prisma.supplyGoods.findMany({
    where: {
      userId,
      OR: [{ sku: { in: skus } }, { sourceProductId: { in: skus } }],
    },
    orderBy: { updatedAt: 'desc' },
    take: Math.min(skus.length * 3, 600),
  });

  const matchedBySku: Record<string, string> = {};
  const orderedRows: any[] = [];
  const seenIds = new Set<string>();

  const registerRow = (row: any) => {
    if (isEphemeralListingMetadata(row.metadata)) return;
    let hit = false;
    const parentKeys = [String(row.sku || '').trim(), String(row.sourceProductId || '').trim()].filter(Boolean);
    for (const key of parentKeys) {
      if (skuSet.has(key) && !matchedBySku[key]) {
        matchedBySku[key] = row.id;
        hit = true;
      }
    }
    if (Array.isArray(row.variants)) {
      for (const variant of row.variants) {
        const vSku = String((variant as any)?.sku || (variant as any)?.productId || '').trim();
        if (vSku && skuSet.has(vSku) && !matchedBySku[vSku]) {
          matchedBySku[vSku] = row.id;
          hit = true;
        }
      }
    }
    if (hit && !seenIds.has(row.id)) {
      seenIds.add(row.id);
      orderedRows.push(collectItemResponse(row));
    }
  };

  for (const row of directCandidates) registerRow(row);

  if (Object.keys(matchedBySku).length < skus.length) {
    const recentOzon = await prisma.supplyGoods.findMany({
      where: { userId, sourcePlatform: 'ozon' },
      orderBy: { updatedAt: 'desc' },
      take: 250,
    });
    for (const row of recentOzon) {
      registerRow(row);
      if (Object.keys(matchedBySku).length >= skus.length) break;
    }
  }

  return { skus, rows: orderedRows, matchedBySku };
}
