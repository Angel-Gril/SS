import { createHash } from 'node:crypto';
import type { FastifyRequest } from 'fastify';
import { UploadLimiterUnavailableError } from '../../lib/upload-limiter.js';
import { AiImageJobError } from '../../services/ai-image-jobs.js';
import { AiMediaWorkflowError } from '../../services/ai-media-workflows.js';
import { AiMediaContextError } from '../../services/ai-media-context.js';
import { AiImageApplicationError } from '../../services/ai-image-application.js';
import type { AiImageTranslationStorageReadiness } from '../../services/ai-image-translation-storage.js';
import type { AiImageEditStorageReadiness } from '../../services/ai-image-edit-storage.js';
import { resolveAiImageProviderCapability } from '../../services/ai-image-provider-capabilities.js';
import { canRunAiImageProviderOperation } from '../../services/ai-image-provider-admission.js';
import { isOpenAiCompatibleImageEditSizeSupported } from '../../services/ai-image-providers.js';
import {
  isAiImageEditProviderCanvasSupported,
  isWanxHostedEdit,
  resolveAiImageEditProviderContract,
} from '../../services/ai-image-edit-provider-contract.js';
import { assertAiImageProviderRuntimeContract } from '../../services/ai-image-provider-runtime-contract.js';
import { AiPromptTemplateError } from '../../services/ai-prompt-templates.js';
import { AiMediaApplicationMutationError } from '../../services/ai-media-application-mutations.js';
import type {
  AiImageEditRouteSettings,
  AiImageOperationReadiness,
  AiImageTranslationRouteSettings,
} from './schemas.js';

export function isPaidAiImageEditCanvasSupported(provider: string, width: number, height: number, model = ''): boolean {
  return isAiImageEditProviderCanvasSupported(provider, model, width, height);
}

export function unsupportedPaidEditCanvas(reply: any, width: number, height: number, provider = '', model = '') {
  return reply.status(422).send({
    code: 'UNSUPPORTED_PROVIDER_EDIT_DIMENSIONS',
    msg: isWanxHostedEdit(provider, model)
      ? `Wanx hosted edits require a 1024x1024 source and mask canvas; received ${width}x${height}. No automatic resize or crop was applied; no paid quota was reserved.`
      : `Paid image edits require a supported Provider canvas (1024x1024, 1024x1536, or 1536x1024); received ${width}x${height}. Resize or pad the source and mask before submitting; no paid quota was reserved.`,
  });
}

export function actor(request: FastifyRequest) {
  const auth = (request as any).user || {};
  return {
    ownerUserId: auth.effectiveUserId || auth.userId,
    actorUserId: auth.actorUserId || auth.userId,
  };
}

export function sendError(reply: any, error: unknown) {
  if (error instanceof UploadLimiterUnavailableError) {
    return reply.status(503).send({
      code: error.code,
      msg: 'Upload rate limiting is temporarily unavailable',
    });
  }
  if (error instanceof AiMediaWorkflowError) {
    const status = error.code === 'NOT_FOUND'
      ? 404
      : error.code === 'IDEMPOTENCY_KEY_CONFLICT'
        || error.code === 'WORKFLOW_CONFLICT'
        || error.code === 'RECOVERY_REQUIRED'
        || error.code === 'PROVIDER_CONFIG_CHANGED'
        || error.code === 'STALE_MEDIA_WORKFLOW'
        ? 409
        : error.code === 'IMAGE_TRANSLATION_QUOTA_EXCEEDED'
          || error.code === 'AI_IMAGE_EDIT_QUOTA_EXCEEDED'
          || error.code === 'AI_IMAGE_GENERATION_QUOTA_EXCEEDED'
          || error.code === 'BUDGET_EXCEEDED'
          ? 429
        : error.code === 'AI_MEDIA_OPERATION_DISABLED'
          || error.code === 'AI_MEDIA_WORKFLOW_DISABLED'
          || error.code === 'SOURCE_LISTING_WEB_MEDIA_DISABLED'
          || error.code === 'PROVIDER_NOT_READY'
          || error.code === 'STORAGE_NOT_READY'
          ? 503
          : 400;
    return reply.status(status).send({ code: error.code, msg: error.message });
  }
  if (error instanceof AiMediaContextError) {
    return reply.status(error.statusCode).send({ code: error.code, msg: error.message });
  }
  if (error instanceof AiImageApplicationError) {
    const status = error.code === 'NOT_FOUND' || error.code === 'TARGET_NOT_FOUND'
      ? 404
      : error.code === 'PROVIDER_NOT_READY'
        ? 503
      : error.code === 'ALREADY_APPLIED'
        || error.code === 'TARGET_CONFLICT'
        || error.code === 'STALE_MEDIA_WORKFLOW'
        ? 409
        : 400;
    return reply.status(status).send({ code: error.code, msg: error.message, data: error.data });
  }
  if (error instanceof AiMediaApplicationMutationError) {
    const status = error.code === 'NOT_FOUND' || error.code === 'TARGET_NOT_FOUND'
      ? 404
      : error.code === 'PROVIDER_NOT_READY'
        ? 503
      : [
        'IDEMPOTENCY_KEY_CONFLICT',
        'WORKFLOW_CONFLICT',
        'TARGET_CONFLICT',
        'APPLICATION_CONFLICT',
        'APPLICATION_NO_CHANGE',
        'LEGACY_APPLICATION',
        'ALREADY_ROLLED_BACK',
        'ROLLBACK_ORDER_CONFLICT',
        'ROLLBACK_TARGET_CHANGED',
        'STALE_MEDIA_WORKFLOW',
      ].includes(error.code)
        ? 409
        : 400;
    return reply.status(status).send({ code: error.code, msg: error.message, data: error.data });
  }
  if (error instanceof AiImageJobError) {
    const status = error.code === 'NOT_FOUND' || error.code === 'SOURCE_ASSET_NOT_FOUND'
      ? 404
      : error.code === 'IDEMPOTENCY_KEY_CONFLICT'
        || error.code === 'QUOTE_CHANGED'
        || error.code === 'STALE_MEDIA_WORKFLOW'
        || error.code === 'APPLICATION_MUTATION_REQUIRED'
        ? 409
      : error.code === 'QUOTA_EXCEEDED'
          || error.code === 'BUDGET_EXCEEDED'
          || error.code === 'EDIT_RESOURCE_QUOTA_EXCEEDED'
          ? 429
          : error.code === 'PROVIDER_DISABLED'
            || error.code === 'PROVIDER_NOT_READY'
            || error.code === 'EDIT_STORAGE_NOT_READY'
            || error.code === 'EDIT_PERSISTENCE_NOT_READY'
            ? 503
            : 400;
    return reply.status(status).send({ code: error.code, msg: error.message });
  }
  if (error instanceof AiPromptTemplateError) {
    if (error.code === 'PROMPT_PROFILE_LIMIT_EXCEEDED' || error.code === 'INVALID_PROMPT_PROFILE_INPUT') {
      return reply.status(400).send({ code: error.code, msg: error.message });
    }
    return reply.status(503).send({
      code: 'PROMPT_TEMPLATE_UNAVAILABLE',
      msg: 'AI image prompt template is temporarily unavailable',
    });
  }
  throw error;
}

export function decodePngDataUrl(value: string) {
  const matched = /^data:image\/png;base64,([A-Za-z0-9+/]+={0,2})$/u.exec(value);
  if (!matched) throw new AiImageJobError('INVALID_MEDIA_INPUT', 'Edit mask must be a canonical PNG data URL');
  const buffer = Buffer.from(matched[1]!, 'base64');
  if (!buffer.length || buffer.toString('base64') !== matched[1]) {
    throw new AiImageJobError('INVALID_MEDIA_INPUT', 'Edit mask base64 payload is invalid');
  }
  return buffer;
}

export function resolveAiImageTranslationReadiness(
  settings: AiImageTranslationRouteSettings,
  options: {
    workflowEnabled?: boolean;
    production?: boolean;
    storageReadiness?: AiImageTranslationStorageReadiness;
    resolveCapability?: typeof resolveAiImageProviderCapability;
  } = {},
): AiImageOperationReadiness {
  if (options.workflowEnabled === false) {
    return {
      enabled: false,
      ready: false,
      reasonCode: 'AI_MEDIA_WORKFLOW_DISABLED',
      reason: 'AI media workflow is not enabled for this account',
    };
  }
  if (!settings.enabled || settings.provider === 'disabled') {
    return {
      enabled: false,
      ready: false,
      reasonCode: 'AI_MEDIA_OPERATION_DISABLED',
      reason: 'AI image translation is disabled',
    };
  }
  if (!['fake', 'dashscope-qwen-mt-image'].includes(settings.provider)) {
    return {
      enabled: true,
      ready: false,
      reasonCode: 'PROVIDER_NOT_READY',
      reason: 'AI image translation provider adapter is not enabled yet',
    };
  }
  if (settings.provider === 'fake' && (options.production ?? process.env.NODE_ENV === 'production')) {
    return {
      enabled: true,
      ready: false,
      reasonCode: 'PROVIDER_NOT_READY',
      reason: 'The fake image translation provider is test-only',
      testOnly: true,
    };
  }
  const storage = options.storageReadiness;
  if (settings.provider !== 'fake' && (
    !storage
    || !storage.ready
    || storage.backend !== 'oss'
    || storage.publicHttps !== true
  )) {
    return {
      enabled: true,
      ready: false,
      reasonCode: 'STORAGE_NOT_READY',
      reason: storage?.reason || 'Paid image translation requires an owned OSS/CDN URL reachable over public HTTPS',
    };
  }
  const capability = (options.resolveCapability || resolveAiImageProviderCapability)(settings.provider, settings.model);
  if (settings.provider !== 'fake' && capability?.evidenceLevel !== 'sandbox-verified') {
    return {
      enabled: true,
      ready: false,
      reasonCode: 'PROVIDER_NOT_READY',
      reason: 'AI image translation provider has not passed its sandbox capability gate',
    };
  }
  if (settings.provider !== 'fake' && settings.estimatedCostCents <= 0) {
    return {
      enabled: true,
      ready: false,
      reasonCode: 'PROVIDER_NOT_READY',
      reason: 'A verified positive image translation cost is required before paid dispatch',
    };
  }
  if (options.storageReadiness && !options.storageReadiness.ready) {
    return {
      enabled: true,
      ready: false,
      reasonCode: 'STORAGE_NOT_READY',
      reason: options.storageReadiness.reason,
      ...(settings.provider === 'fake' ? { testOnly: true } : {}),
    };
  }
  // The Web caller currently has no price-confirmation contract. Promoting a
  // Provider for the extension must not advertise a Web path that cannot freeze
  // the same confirmed credential and per-image quote before reserving costs.
  if (settings.provider !== 'fake') return {
    enabled: true,
    ready: false,
    reasonCode: 'WEB_TRANSLATION_PRICE_CONFIRMATION_UNAVAILABLE',
    reason: 'Web image translation requires an explicit frozen-price confirmation; use the extension workbench',
  };
  return {
    enabled: true,
    ready: true,
    reasonCode: 'READY',
    reason: 'AI image translation is ready',
    ...(settings.provider === 'fake' ? { testOnly: true } : {}),
  };
}

export function resolveAiImageToImageReadiness(
  options: {
    enabled?: boolean;
    workflowEnabled?: boolean;
    production?: boolean;
    provider?: string;
    model?: string;
    baseUrl?: string;
    estimatedCostCents?: number;
    storageReadiness?: AiImageEditStorageReadiness;
    resolveCapability?: typeof resolveAiImageProviderCapability;
  } = {},
): AiImageOperationReadiness {
  if (options.workflowEnabled === false) {
    return {
      enabled: false,
      ready: false,
      reasonCode: 'AI_MEDIA_WORKFLOW_DISABLED',
      reason: 'AI media workflow is not enabled for this account',
    };
  }
  if (options.enabled !== true) {
    return {
      enabled: false,
      ready: false,
      reasonCode: 'AI_MEDIA_OPERATION_DISABLED',
      reason: 'AI image-to-image is disabled',
    };
  }
  const provider = options.provider || 'fake';
  const model = provider === 'fake'
    ? 'fake-image-to-image-v1'
    : options.model || '';
  const capability = (options.resolveCapability || resolveAiImageProviderCapability)(
    provider,
    model,
  );
  if (!capability?.operations.includes('IMAGE_TO_IMAGE')) {
    return {
      enabled: true,
      ready: false,
      reasonCode: 'PROVIDER_NOT_READY',
      reason: 'AI image-to-image Provider/model is not supported',
    };
  }
  if (provider === 'fake') {
    if (options.production ?? process.env.NODE_ENV === 'production') {
      return {
        enabled: true,
        ready: false,
        reasonCode: 'PROVIDER_NOT_READY',
        reason: 'The fake image-to-image Provider is test-only',
        testOnly: true,
      };
    }
    if (options.storageReadiness && !options.storageReadiness.ready) {
      return {
        enabled: true,
        ready: false,
        reasonCode: 'STORAGE_NOT_READY',
        reason: options.storageReadiness.reason,
        testOnly: true,
      };
    }
    return {
      enabled: true,
      ready: true,
      reasonCode: 'READY',
      reason: 'AI image-to-image workflow is ready',
      testOnly: true,
    };
  }
  const referenceContract = resolveAiImageEditProviderContract(provider, model, options.baseUrl || '');
  if (!referenceContract || !canRunAiImageProviderOperation({
    capability,
    provider,
    model,
    baseUrl: options.baseUrl || '',
    operation: 'IMAGE_TO_IMAGE',
    inputTransport: referenceContract.inputTransport,
    resultMode: referenceContract.resultMode,
  })) {
    return {
      enabled: true,
      ready: false,
      reasonCode: 'PROVIDER_NOT_READY',
      reason: 'AI image-to-image Provider endpoint or request protocol is not supported',
    };
  }
  if (!Number.isSafeInteger(options.estimatedCostCents) || Number(options.estimatedCostCents) < 1) {
    return {
      enabled: true,
      ready: false,
      reasonCode: 'PROVIDER_NOT_READY',
      reason: 'A verified positive image-to-image cost is required before paid dispatch',
    };
  }
  if (!options.storageReadiness?.ready) {
    return {
      enabled: true,
      ready: false,
      reasonCode: 'STORAGE_NOT_READY',
      reason: options.storageReadiness?.reason || 'AI image-to-image requires owned local or OSS storage',
    };
  }
  return {
    enabled: true,
    ready: true,
    reasonCode: 'READY',
    reason: 'AI image-to-image workflow is ready',
  };
}

export function resolveAiImageEditReadiness(
  operation: 'FULL_EDIT' | 'INPAINT',
  settings: {
    generationEnabled?: boolean;
    fullEditEnabled: boolean;
    inpaintEnabled: boolean;
    provider?: string;
    model?: string;
    baseUrl?: string;
    estimatedCostCents?: number;
  },
  options: {
    workflowEnabled?: boolean;
    production?: boolean;
    storageReadiness?: AiImageEditStorageReadiness;
    resolveCapability?: typeof resolveAiImageProviderCapability;
  } = {},
): AiImageOperationReadiness {
  if (options.workflowEnabled === false) {
    return {
      enabled: false,
      ready: false,
      reasonCode: 'AI_MEDIA_WORKFLOW_DISABLED',
      reason: 'AI media workflow is not enabled for this account',
    };
  }
  if (settings.generationEnabled !== true) {
    return {
      enabled: false,
      ready: false,
      reasonCode: 'AI_MEDIA_OPERATION_DISABLED',
      reason: 'AI image generation is disabled',
    };
  }
  const enabled = operation === 'FULL_EDIT'
    ? settings.fullEditEnabled
    : settings.inpaintEnabled;
  if (!enabled) {
    return {
      enabled: false,
      ready: false,
      reasonCode: 'AI_MEDIA_OPERATION_DISABLED',
      reason: operation === 'FULL_EDIT' ? 'Full-image edit is disabled' : 'Masked inpaint is disabled',
      testOnly: true,
    };
  }
  const provider = settings.provider || 'fake';
  const model = provider === 'fake'
    ? 'fake-image-edit-v1'
    : settings.model || '';
  const editContract = resolveAiImageEditProviderContract(provider, model, settings.baseUrl || '');
  const capability = (options.resolveCapability || resolveAiImageProviderCapability)(
    provider,
    model,
  );
  if (!capability?.operations.includes(operation)) {
    return {
      enabled: true,
      ready: false,
      reasonCode: 'PROVIDER_NOT_READY',
      reason: 'AI image edit Provider/model is not supported',
    };
  }
  if (provider === 'fake' && (options.production ?? process.env.NODE_ENV === 'production')) {
    return {
      enabled: true,
      ready: false,
      reasonCode: 'PROVIDER_NOT_READY',
      reason: 'The fake image edit Provider is test-only',
      testOnly: true,
    };
  }
  if (provider !== 'fake' && (!editContract || !canRunAiImageProviderOperation({
    capability,
    provider,
    model,
    baseUrl: settings.baseUrl || '',
    operation,
    inputTransport: editContract.inputTransport,
    resultMode: editContract.resultMode,
  }))) {
    return {
      enabled: true,
      ready: false,
      reasonCode: 'PROVIDER_NOT_READY',
      reason: 'AI image edit Provider endpoint or request protocol is not supported',
    };
  }
  if (provider !== 'fake' && (
    !Number.isSafeInteger(settings.estimatedCostCents)
    || Number(settings.estimatedCostCents) < 1
  )) {
    return {
      enabled: true,
      ready: false,
      reasonCode: 'PROVIDER_NOT_READY',
      reason: 'A verified positive image edit cost is required before paid dispatch',
    };
  }
  if (options.storageReadiness && !options.storageReadiness.ready) {
    return {
      enabled: true,
      ready: false,
      reasonCode: 'STORAGE_NOT_READY',
      reason: options.storageReadiness.reason,
      ...(provider === 'fake' ? { testOnly: true } : {}),
    };
  }
  return {
    enabled: true,
    ready: true,
    reasonCode: 'READY',
    reason: operation === 'FULL_EDIT' ? 'Full-image edit is ready' : 'Masked inpaint is ready',
    ...(provider === 'fake' ? { testOnly: true } : {}),
  };
}

export function gateReadinessByWebMedia(
  readiness: AiImageOperationReadiness,
  webMediaEnabled: boolean,
): AiImageOperationReadiness {
  if (webMediaEnabled) return readiness;
  return {
    enabled: false,
    ready: false,
    reasonCode: 'SOURCE_LISTING_WEB_MEDIA_DISABLED',
    reason: 'Web AI media tools are not enabled for this account',
    ...(readiness.testOnly ? { testOnly: readiness.testOnly } : {}),
  };
}

export function compileTranslationProviderPolicy(resolvedPrompt: string, resolvedNegativePrompt: string) {
  return [
    resolvedPrompt.trim(),
    resolvedNegativePrompt.trim()
      ? `Frozen terminology and platform constraints:\n${resolvedNegativePrompt.trim()}`
      : '',
  ].filter(Boolean).join('\n\n');
}

export function publicWorkflowApplication(workflow: any) {
  const listingDraftMutation = Array.isArray(workflow.listingDraftApplicationMutations)
    ? workflow.listingDraftApplicationMutations[0]
    : null;
  if (listingDraftMutation?.id) {
    const rollback = listingDraftMutation.rolledBackBy || null;
    return {
      id: String(listingDraftMutation.id),
      revision: rollback ? 2 : 1,
      state: rollback ? 'ROLLED_BACK' : 'APPLIED',
      mode: listingDraftMutation.mode === 'REPLACE' ? 'replace' : 'append',
      workflowId: String(listingDraftMutation.workflowId),
      jobId: String(listingDraftMutation.jobId),
      outputAssetId: String(listingDraftMutation.assetId),
      targetType: 'listing-draft',
      targetId: String(listingDraftMutation.targetId),
      contextSkuKey: listingDraftMutation.contextSkuKey || null,
      contextSlotKey: listingDraftMutation.contextSlotKey || null,
      appliedAt: listingDraftMutation.createdAt,
      rolledBackAt: rollback?.createdAt || null,
      targetUpdatedAt: rollback?.createdAt || listingDraftMutation.createdAt,
      legacy: false,
    };
  }
  const mutation = Array.isArray(workflow.applicationMutations)
    ? workflow.applicationMutations[0]
    : null;
  if (mutation?.id) {
    const rollback = mutation.rolledBackBy || null;
    return {
      id: String(mutation.id),
      revision: rollback ? 2 : 1,
      state: rollback ? 'ROLLED_BACK' : 'APPLIED',
      mode: mutation.mode === 'REPLACE' ? 'replace' : 'append',
      workflowId: String(mutation.workflowId),
      jobId: String(mutation.jobId),
      outputAssetId: String(mutation.assetId),
      targetType: 'collect',
      targetId: String(mutation.targetId),
      contextSkuKey: mutation.contextSkuKey || null,
      contextSlotKey: mutation.contextSlotKey || null,
      appliedAt: mutation.createdAt,
      rolledBackAt: rollback?.createdAt || null,
      targetUpdatedAt: rollback?.targetVersionAfter || mutation.targetVersionAfter,
      legacy: false,
    };
  }
  const currentJob = Array.isArray(workflow.jobs) ? workflow.jobs.at(-1) : null;
  if (!currentJob?.appliedAt || !currentJob.applyTargetId || !currentJob.appliedMode) return null;
  return {
    id: null,
    revision: 1,
    state: 'APPLIED',
    mode: currentJob.appliedMode === 'replace' ? 'replace' : 'append',
    workflowId: String(workflow.id),
    jobId: String(currentJob.id),
    outputAssetId: workflow.selectedOutputAssetId || '',
    targetType: currentJob.applyTargetType === 'collect' ? 'collect' : currentJob.applyTargetType,
    targetId: String(currentJob.applyTargetId),
    contextSkuKey: workflow.contextSkuKey || null,
    contextSlotKey: workflow.contextSlotKey || null,
    appliedAt: currentJob.appliedAt,
    rolledBackAt: null,
    targetUpdatedAt: currentJob.appliedAt,
    legacy: true,
    rollbackEligible: false,
    rollbackIneligibilityReason: 'LEGACY_NO_LEDGER',
  };
}

export function buildPublicWorkflow(
  workflow: any,
  formatJob: (job: Record<string, unknown>, workflow?: Record<string, unknown>) => unknown,
) {
  return {
    id: workflow.id,
    operation: workflow.operation,
    status: workflow.status,
    reviewStatus: workflow.reviewStatus,
    revision: workflow.revision,
    currentAttempt: workflow.currentAttempt,
    contextType: workflow.contextType,
    contextId: workflow.contextId,
    contextSkuKey: workflow.contextSkuKey,
    contextSlotKey: workflow.contextSlotKey,
    contextDraftRevision: workflow.contextDraftRevision ?? null,
    contextDraftVersion: workflow.contextDraftVersion ?? null,
    selectedOutputAssetId: workflow.selectedOutputAssetId,
    reviewedAt: workflow.reviewedAt,
    completedAt: workflow.completedAt,
    createdAt: workflow.createdAt,
    updatedAt: workflow.updatedAt,
    application: publicWorkflowApplication(workflow),
    inputs: Array.isArray(workflow.inputs) ? workflow.inputs.map((input: any) => ({
      id: input.id,
      assetId: input.assetId,
      role: input.role,
      ordinal: input.ordinal,
      url: input.assetUrl || input.asset?.url,
      mimeType: input.mimeType || input.asset?.mimeType,
      width: input.width ?? input.asset?.width,
      height: input.height ?? input.asset?.height,
      kind: input.kind || input.asset?.kind,
      sourceCaptureSnapshotId: input.sourceCaptureSnapshotId || input.asset?.sourceCaptureSnapshotId,
    })) : [],
    jobs: Array.isArray(workflow.jobs) ? workflow.jobs.map((job: any) => formatJob(job, workflow)) : [],
    events: Array.isArray(workflow.events) ? workflow.events.map((event: any) => ({
      id: event.id,
      eventType: event.eventType,
      jobId: event.jobId,
      assetId: event.assetId,
      createdAt: event.createdAt,
    })) : [],
  };
}

export function assertStandaloneWorkflow(workflow: { suiteId?: string | null }): void {
  if (workflow.suiteId) {
    throw new AiMediaWorkflowError(
      'WORKFLOW_CONFLICT',
      'Suite child workflows are controlled by the suite operation',
    );
  }
}

export function retryProviderConfigMatches(
  job: Record<string, unknown> | undefined,
  operation: 'IMAGE_TO_IMAGE' | 'FULL_EDIT' | 'INPAINT',
  settings: AiImageEditRouteSettings,
): boolean {
  if (!job) return false;
  const provider = String(job.provider || '');
  const model = String(job.model || '');
  const count = Number(job.requestedImageCount || 0);
  const width = Number(job.width || 0);
  const height = Number(job.height || 0);
  const estimatedCostCents = Number(job.estimatedCostCents || 0);
  const activeModel = settings.provider === 'fake'
    ? operation === 'IMAGE_TO_IMAGE' ? 'fake-image-to-image-v1' : 'fake-image-edit-v1'
    : settings.model;
  if (provider !== settings.provider || model !== activeModel) return false;
  if (provider === 'fake') {
    return estimatedCostCents === 0 && count === 1 && width > 0 && height > 0;
  }
  // A paid edit must be rejected before retry reserves quota or budget when
  // its historical canvas could never be accepted by the Provider adapter.
  // This protects legacy jobs created before the create-time canvas guard.
  if (!isOpenAiCompatibleImageEditSizeSupported(width, height)) return false;
  const operationConfig = job.operationConfig;
  const runtime = operation === 'IMAGE_TO_IMAGE'
    ? operationConfig
    : operationConfig && typeof operationConfig === 'object' && !Array.isArray(operationConfig)
      ? (operationConfig as Record<string, unknown>).providerRuntime
      : null;
  try {
    assertAiImageProviderRuntimeContract(runtime, {
      provider: settings.provider,
      model: settings.model,
      baseUrl: settings.baseUrl,
      costPerImageCents: settings.estimatedCostCents,
      currency: settings.currency,
      credentialRevision: settings.credentialRevision,
    }, {
      count,
      width,
      height,
      estimatedCostCents,
    });
    return true;
  } catch {
    return false;
  }
}

export function createAiImageRequestFingerprint(input: {
  prompt: string;
  negativePrompt: string;
  count: number;
  width: number;
  height: number;
  templateKey: string;
}) {
  return createHash('sha256').update(JSON.stringify(input)).digest('hex');
}
