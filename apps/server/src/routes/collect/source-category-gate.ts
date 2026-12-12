import type { FastifyReply } from 'fastify';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../lib/prisma.js';
import { SourceWorkflowLegacyPublishError } from '../../services/source-workflow-feature-flags.js';
import {
  OzonAttributeDefinitionsRequiredError,
  type OzonAttributeDefinition,
} from '../../services/ozon-attribute-definition-cache.js';
import {
  buildMergedOzonCategoryCatalog,
  deriveOzonCategoryCatalogRevision,
  type OzonCategoryCatalogEntry,
} from '../../services/ozon-category-catalog.js';
import {
  deriveSourceOzonCategoryIdentity,
  SourceOzonCategoryMappingError,
  type CanonicalSourceOzonCategoryInput,
  type OfficialOzonCategoryTarget,
  type SourceOzonCategoryMappingRecord,
} from '../../services/source-ozon-category-mapping.js';
import { SourceOzonCategoryContextError } from '../../services/source-ozon-category-context.js';
import { findSourceWorkflowOzonCredentialsUnavailableError } from '../../services/source-workflow-ozon-client.js';
import type { SourceProductProfile } from '../../services/source-product-profile.js';
import {
  metadataRecord,
  sourceCategorySignature,
  type SourceOzonCategoryTreeNode,
} from './category-helpers.js';
import { positiveInt, resolveItemPublishCategory } from './publish-media-helpers.js';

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

export type LoadAuthoritativeOzonCategoryCatalog = (input: {
  shopId: string;
  fetchTree(language: 'DEFAULT' | 'ZH_HANS'): Promise<SourceOzonCategoryTreeNode[]>;
}) => Promise<AuthoritativeOzonCategoryCatalogSnapshot>;

export class SourceOzonCategoryRouteError extends Error {
  constructor(
    readonly errorCode: string,
    readonly statusCode: number,
    message: string,
  ) {
    super(message);
    this.name = 'SourceOzonCategoryRouteError';
  }
}

export const sourceOzonCategoryConfirmationSchema = z.object({
  shopId: z.string().trim().min(1).max(200),
  categoryId: z.number().int().positive(),
  typeId: z.number().int().positive(),
  expectedCatalogRevision: z.string().trim().min(1).max(200),
  expectedTransitionVersion: z.number().int().nonnegative(),
});

export async function loadLiveAuthoritativeOzonCategoryCatalog(input: {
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

export function selectableOfficialOzonCategoryTarget(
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

export const SOURCE_OZON_CATEGORY_CONFIRMATION_V2 = 'source-ozon-category-confirmed/v2';
export const SOURCE_OZON_CATEGORY_CONFIRMATION_LEGACY_V1 = 'source-ozon-category-confirmed/legacy-v1';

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

export async function assertSourcePublishCategoryConfirmations(input: {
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

export function mappingRouteError(reply: FastifyReply, caught: unknown) {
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

export function toOzonCategoryAttributeDefinition(definition: OzonAttributeDefinition) {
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

export async function mergeSourceOzonCategoryMetadata(input: {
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

export function sendSourceWorkflowLegacyPublishError(reply: FastifyReply, caught: unknown) {
  if (!(caught instanceof SourceWorkflowLegacyPublishError)) throw caught;
  return reply.status(caught.statusCode).send({
    code: 0,
    errorCode: caught.code,
    msg: caught.message,
    rolloutRevision: caught.decision.revision,
  });
}
