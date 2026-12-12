import type { FastifyRequest } from 'fastify';
import { z } from 'zod';
import { AI_IMAGE_EDIT_MASK_SEMANTICS } from '../../services/ai-image-compositor.js';
import type {
  AiImageProviderCredentialRevision,
  AiImageProviderCurrency,
} from '../../services/ai-image-provider-runtime-contract.js';
import type { AiImageJobRepository } from '../../services/ai-image-jobs.js';
import type { AiMediaWorkflowService } from '../../services/ai-media-workflows.js';
import type { AiMediaContextService } from '../../services/ai-media-context.js';
import type { ApplyAiImageAssetsInput, ApplyAiImageAssetsResult } from '../../services/ai-image-application.js';
import type { AiMediaRolloutDecision } from '../../services/ai-media-rollout.js';
import type { SourceWorkflowFeatureFlagEvaluator } from '../../services/source-workflow-feature-flags.js';
import type { AiImageTranslationStorageReadiness } from '../../services/ai-image-translation-storage.js';
import type { AiImageEditStorageReadiness } from '../../services/ai-image-edit-storage.js';
import type { resolveAiImageProviderCapability } from '../../services/ai-image-provider-capabilities.js';
import type { resolveActiveAiTemplate } from '../../services/ai-prompt-template-registry.js';
import type { createAiImageEditMask } from '../../services/ai-image-edit.js';
import type {
  ApplyAiMediaWorkflowApplicationInput,
  ListAiMediaTargetApplicationsInput,
  ListAiMediaWorkflowApplicationsInput,
  RollbackAiMediaWorkflowApplicationInput,
} from '../../services/ai-media-application-mutations.js';
import type {
  ApplyAiMediaListingDraftApplicationInput,
  ListAiMediaListingDraftApplicationsInput,
  RollbackAiMediaListingDraftApplicationInput,
} from '../../services/ai-media-listing-draft-application-mutations.js';

export const createSchema = z.object({
  prompt: z.string().trim().min(1).max(8000),
  negativePrompt: z.string().trim().max(4000).nullable().optional(),
  count: z.number().int().min(1).max(4).default(1),
  width: z.number().int().min(256).max(4096).default(1024),
  height: z.number().int().min(256).max(4096).default(1024),
  idempotencyKey: z.string().trim().min(8).max(128).nullable().optional(),
  quoteFingerprint: z.string().regex(/^[a-f0-9]{64}$/u).optional(),
});

export const generationQuoteSchema = z.object({
  count: z.coerce.number().int().min(1).max(4).default(1),
  width: z.coerce.number().int().min(256).max(4096).default(1024),
  height: z.coerce.number().int().min(256).max(4096).default(1024),
}).strict();

export const applySchema = z.object({
  mode: z.enum(['append', 'replace']),
  targetType: z.enum(['collect', 'product']),
  targetId: z.string().trim().min(1).max(128),
  expectedTargetUpdatedAt: z.string().datetime().nullable().optional(),
});

export const workflowApplicationSchema = z.object({
  mode: z.enum(['append', 'replace']),
  operationKey: z.string().trim().min(8).max(128),
  expectedWorkflowRevision: z.number().int().min(1),
  expectedTargetUpdatedAt: z.string().datetime(),
  replaceConfirmed: z.literal(true).optional(),
}).strict().superRefine((value, context) => {
  if (value.mode === 'replace' && value.replaceConfirmed !== true) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['replaceConfirmed'],
      message: 'Replacing all publish images requires explicit confirmation',
    });
  }
});

export const workflowApplicationListSchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).optional(),
  beforeSequence: z.coerce.number().int().min(1).optional(),
  operationKey: z.string().trim().min(8).max(128).optional(),
}).strict();

export const targetApplicationListSchema = workflowApplicationListSchema.extend({
  targetType: z.literal('collect'),
  targetId: z.string().trim().min(1).max(200),
});

export const workflowApplicationRollbackSchema = z.object({
  operationKey: z.string().trim().min(8).max(128),
  expectedApplicationRevision: z.number().int().min(1),
  expectedWorkflowRevision: z.number().int().min(1),
  expectedTargetUpdatedAt: z.string().datetime(),
}).strict();

export const listingDraftApplicationSchema = z.object({
  mode: z.enum(['append', 'replace']),
  operationKey: z.string().trim().min(8).max(128),
  expectedWorkflowRevision: z.number().int().min(1),
  expectedTargetRevision: z.number().int().min(1),
  expectedTargetDraftVersion: z.number().int().min(1),
  replaceConfirmed: z.literal(true).optional(),
}).strict().superRefine((value, context) => {
  if (value.mode === 'replace' && value.replaceConfirmed !== true) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['replaceConfirmed'],
      message: 'Replacing a listing draft slot requires explicit confirmation',
    });
  }
});

export const listingDraftApplicationRollbackSchema = z.object({
  operationKey: z.string().trim().min(8).max(128),
  expectedApplicationRevision: z.number().int().min(1),
  expectedWorkflowRevision: z.number().int().min(1),
  expectedTargetRevision: z.number().int().min(1),
  expectedTargetDraftVersion: z.number().int().min(1),
}).strict();

export const listingDraftApplicationListSchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).optional(),
  beforeSequence: z.coerce.number().int().min(1).optional(),
  operationKey: z.string().trim().min(8).max(128).optional(),
}).strict();

export const collectWorkflowContextSchema = z.object({
  type: z.literal('collect'),
  id: z.string().trim().min(1).max(200),
  skuKey: z.string().trim().min(1).max(500).nullable().optional(),
  slotKey: z.string().trim().min(1).max(200).nullable().optional(),
});

export const listingDraftWorkflowContextSchema = z.object({
  type: z.literal('listing-draft'),
  id: z.string().trim().min(1).max(200),
  revision: z.number().int().min(1),
  draftVersion: z.number().int().min(1),
  skuKey: z.string().trim().min(1).max(500).nullable().optional(),
  slotKey: z.string().trim().min(1).max(1024).nullable().optional(),
});

export const workflowContextSchema = z.discriminatedUnion('type', [
  collectWorkflowContextSchema,
  listingDraftWorkflowContextSchema,
]);

export const imageToImageWorkflowSchema = z.object({
  operation: z.literal('IMAGE_TO_IMAGE'),
  sourceAssetId: z.string().trim().min(1).max(128).optional(),
  references: z.array(z.object({
    assetId: z.string().trim().min(1).max(128),
  }).strict()).min(1).max(20).optional(),
  prompt: z.string().trim().min(1).max(8000),
  negativePrompt: z.string().trim().max(4000).nullable().optional(),
  count: z.literal(1).default(1),
  width: z.number().int().min(256).max(4096).default(1024),
  height: z.number().int().min(256).max(4096).default(1024),
  idempotencyKey: z.string().trim().min(8).max(128),
  context: workflowContextSchema,
});

export const imageTranslationWorkflowSchema = z.object({
  operation: z.literal('IMAGE_TRANSLATE'),
  sourceAssetId: z.string().trim().min(1).max(128),
  sourceLanguage: z.string().trim().regex(/^[a-z]{2,12}(?:[-_][a-z0-9]{2,12})?$/iu).default('zh'),
  targetLanguage: z.string().trim().regex(/^[a-z]{2,12}(?:[-_][a-z0-9]{2,12})?$/iu).default('ru'),
  domainHint: z.string().trim().max(2_000).refine(
    (value) => Buffer.byteLength(value, 'utf8') <= 2_000,
    'Image translation domain hint exceeds 2000 bytes',
  ).optional().default(''),
  terminologies: z.array(z.object({
    src: z.string().trim().min(1).max(120),
    tgt: z.string().trim().min(1).max(120),
  }).strict()).max(50).default([]),
  idempotencyKey: z.string().trim().min(8).max(128),
  context: workflowContextSchema,
});

export const fullEditWorkflowSchema = z.object({
  operation: z.literal('FULL_EDIT'),
  sourceAssetId: z.string().trim().min(1).max(128),
  userPrompt: z.string().trim().min(1).max(8000),
  userNegativePrompt: z.string().trim().max(4000).optional().default(''),
  idempotencyKey: z.string().trim().min(8).max(128),
  context: workflowContextSchema,
});

export const inpaintWorkflowSchema = z.object({
  operation: z.literal('INPAINT'),
  sourceAssetId: z.string().trim().min(1).max(128),
  maskAssetId: z.string().trim().min(1).max(128),
  maskSemantics: z.literal(AI_IMAGE_EDIT_MASK_SEMANTICS),
  userPrompt: z.string().trim().min(1).max(8000),
  userNegativePrompt: z.string().trim().max(4000).optional().default(''),
  idempotencyKey: z.string().trim().min(8).max(128),
  context: workflowContextSchema,
});

export const createWorkflowSchema = z.discriminatedUnion('operation', [
  imageToImageWorkflowSchema,
  imageTranslationWorkflowSchema,
  fullEditWorkflowSchema,
  inpaintWorkflowSchema,
]).superRefine((value, context) => {
  if (value.operation === 'IMAGE_TO_IMAGE') {
    if (Boolean(value.sourceAssetId) === Boolean(value.references)) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['references'],
        message: 'Use either sourceAssetId or references',
      });
    }
    return;
  }
  if (value.operation === 'FULL_EDIT' || value.operation === 'INPAINT') return;
  if (value.sourceLanguage.toLowerCase() === value.targetLanguage.toLowerCase()) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['targetLanguage'],
      message: 'Source and target languages must differ',
    });
  }
  const sources = new Set<string>();
  const targetsBySource = new Map<string, string>();
  for (const [index, term] of value.terminologies.entries()) {
    const key = term.src.toLocaleLowerCase();
    const target = term.tgt.toLocaleLowerCase();
    if (sources.has(key) && targetsBySource.get(key) !== target) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['terminologies', index, 'src'],
        message: 'Terminology source terms must not map to conflicting targets',
      });
    }
    sources.add(key);
    targetsBySource.set(key, target);
  }
});

export const revisionSchema = z.object({ expectedRevision: z.number().int().min(1) });
export const retrySchema = revisionSchema.extend({ idempotencyKey: z.string().trim().min(8).max(128) });
export const reviewSchema = revisionSchema.extend({
  outputAssetId: z.string().trim().min(1).max(128),
  decision: z.enum(['APPROVE', 'REJECT']),
  note: z.string().trim().max(1000).nullable().optional(),
});

export const editMaskSchema = z.object({
  sourceAssetId: z.string().trim().min(1).max(128),
  skuKey: z.string().trim().min(1).max(500).nullable().optional(),
  slotKey: z.string().trim().min(1).max(200).nullable().optional(),
  maskSemantics: z.literal(AI_IMAGE_EDIT_MASK_SEMANTICS),
  maskDataUrl: z.string().min(32).max(28 * 1024 * 1024),
});

export const listingDraftEditMaskSchema = editMaskSchema.extend({
  revision: z.number().int().min(1),
  draftVersion: z.number().int().min(1),
});

export interface AiImageRouteSettings {
  enabled: boolean;
  provider: string;
  model: string;
  baseUrl?: string;
  dailyLimit: number;
  estimatedCostCents: number;
  currency?: AiImageProviderCurrency;
  credentialRevision?: AiImageProviderCredentialRevision;
  globalDailyBudgetCents?: number;
}

export interface AiImageTranslationRouteSettings {
  enabled: boolean;
  provider: string;
  model: string;
  dailyLimit: number;
  estimatedCostCents: number;
  globalDailyBudgetCents: number;
  categoryGlossaryJson: string;
}

export interface AiImageEditRouteSettings {
  generationEnabled: boolean;
  imageToImageEnabled: boolean;
  fullEditEnabled: boolean;
  inpaintEnabled: boolean;
  dailyLimit: number;
  provider: string;
  model: string;
  baseUrl: string;
  estimatedCostCents: number;
  currency?: AiImageProviderCurrency;
  globalDailyBudgetCents: number;
  credentialRevision?: AiImageProviderCredentialRevision;
}

export type EditMaskUploadLimitCheck =
  | { allowed: true }
  | { allowed: false; reason: string; statusCode?: 429 | 503 };

export interface AiImageOperationReadiness {
  enabled: boolean;
  ready: boolean;
  reasonCode: 'READY' | 'AI_MEDIA_WORKFLOW_DISABLED' | 'AI_MEDIA_OPERATION_DISABLED'
    | 'SOURCE_LISTING_WEB_MEDIA_DISABLED' | 'PROVIDER_NOT_READY' | 'STORAGE_NOT_READY'
    | 'WEB_TRANSLATION_PRICE_CONFIRMATION_UNAVAILABLE';
  reason: string;
  testOnly?: boolean;
}

export interface AiImageRouteOptions {
  repository?: AiImageJobRepository;
  enqueue?: (jobId: string) => Promise<void>;
  enqueueTranslation?: (jobId: string) => Promise<void>;
  enqueueEdit?: (jobId: string) => Promise<void>;
  authenticate?: (request: FastifyRequest, reply: any) => Promise<unknown>;
  getSettings?: (operation?: 'TEXT_TO_IMAGE' | 'IMAGE_TO_IMAGE') => Promise<AiImageRouteSettings>;
  resolveProviderCapability?: typeof resolveAiImageProviderCapability;
  getTranslationSettings?: () => Promise<AiImageTranslationRouteSettings>;
  getTranslationCategory?: (input: {
    ownerUserId: string;
    context: z.infer<typeof workflowContextSchema>;
  }) => Promise<{ categoryId: number; typeId: number } | null>;
  getTranslationStorageReadiness?: () => Promise<AiImageTranslationStorageReadiness>;
  getEditSettings?: () => Promise<AiImageEditRouteSettings>;
  getGlobalDailyBudgetCents?: () => Promise<number>;
  getEditStorageReadiness?: () => Promise<AiImageEditStorageReadiness>;
  getOwnedAssetDimensions?: (
    ownerUserId: string,
    assetId: string,
  ) => Promise<{ width: number; height: number } | null>;
  getSourceListingWebMediaEnabled?: () => Promise<boolean>;
  sourceWorkflowFeatureFlags?: SourceWorkflowFeatureFlagEvaluator;
  production?: boolean;
  resolvePrompt?: (input: {
    templateKey: string;
    userPrompt: string;
    userNegativePrompt: string;
  }) => Promise<{
    templateKey: string;
    release: { id: string; revisionId: string; sequence: number };
    checksum: string;
    snapshot: Record<string, unknown>;
    resolvedPrompt: string;
    resolvedNegativePrompt: string;
  }>;
  resolveTranslationPrompt?: typeof resolveActiveAiTemplate;
  resolveEditPrompt?: typeof resolveActiveAiTemplate;
  mediaWorkflowService?: AiMediaWorkflowService;
  mediaContextService?: AiMediaContextService;
  getMediaWorkflowDecision?: (ownerUserId: string) => Promise<AiMediaRolloutDecision>;
  getMediaWorkflowEnabled?: (ownerUserId: string) => Promise<boolean>;
  applyAssets?: (input: ApplyAiImageAssetsInput) => Promise<ApplyAiImageAssetsResult>;
  applyWorkflowApplication?: (input: ApplyAiMediaWorkflowApplicationInput) => Promise<any>;
  listTargetApplications?: (input: ListAiMediaTargetApplicationsInput) => Promise<any>;
  listWorkflowApplications?: (input: ListAiMediaWorkflowApplicationsInput) => Promise<any>;
  rollbackWorkflowApplication?: (input: RollbackAiMediaWorkflowApplicationInput) => Promise<any>;
  applyListingDraftApplication?: (input: ApplyAiMediaListingDraftApplicationInput) => Promise<any>;
  listListingDraftApplications?: (input: ListAiMediaListingDraftApplicationsInput) => Promise<any>;
  rollbackListingDraftApplication?: (input: RollbackAiMediaListingDraftApplicationInput) => Promise<any>;
  createEditMask?: typeof createAiImageEditMask;
  checkEditMaskRequestRate?: (ownerUserId: string) => Promise<EditMaskUploadLimitCheck>;
  checkEditMaskUploadQuota?: (ownerUserId: string, bytes: number) => Promise<EditMaskUploadLimitCheck>;
}
