'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  Loader2,
  Save,
  Store,
  Upload,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { toast } from '@/components/ui/use-toast';
import { api } from '@/lib/api';
import {
  evaluateSourceListingFieldDiagnostics,
  evaluateSourceListingReadiness,
  sourceListingStatusLabel,
} from '@/lib/source-listing-readiness';
import {
  sourceListingWorkflowClient,
  type SourceListingPublisherCapability,
} from '@/lib/source-listing-workflow';
import type { OzonListingDraftView as OzonListingDraft } from 'shared';
import {
  buildStableSourceOfferId,
  buildStableSourceVariantOfferIds,
  buildVariantPackageForms,
  listingWorkflowIdentityKey,
  listingWorkflowRunStateLabel,
  listingWorkflowStageLabel,
  listingWorkflowValidationLabel,
  ozonCandidateLabelClass,
  ozonCandidateLabelText,
  ozonCandidateTranslationClass,
  ozonCandidateTranslationLabel,
  ozonCategoryCandidateKey,
  parseSourcePublishNumber,
  sourceDetailImageCount,
  sourceDetailPreviewImages,
  sourceDirectListingInfo,
  sourceDisplayVariants,
  sourceImageCount,
  sourceOzonCategoryConflictRequiresRefresh,
  sourceOzonCategoryResponseErrorCode,
  sourcePackagingEvidence,
  sourcePreviewImages,
  sourcePublishPricePreview,
  sourceRecord,
  sourceRichContentDraft,
  sourceRichContentDraftStatus,
  sourceStandardAttributeModel,
  sourceStandardPackageText,
  sourceVariantKey,
  sourceVariantLabel,
  sourceVariants,
  sourceWorkflowVariantKey,
} from './source-collect-helpers';
import {
  SOURCE_PUBLISH_SHOP_STORAGE_KEY,
  sourceListingStatusLegend,
  type ListingWorkflowContextSnapshot,
  type ListingWorkflowIdentityTarget,
  type OzonShopOption,
  type PackageFormState,
  type SourceCollectItem,
  type SourceOzonCategoryCandidate,
  type SourceOzonCategoryCandidateResponse,
  type SourceOzonCategoryConfirmationResponse,
  type SourcePublishContextSnapshot,
} from './source-collect-types';
import {
  InfoPanel,
  KeyValue,
  ReadinessIssueList,
  SourcePublishFieldDiagnostics,
} from './source-ui-primitives';

export function SourceListingCheckSection({
  item,
  onItemUpdate,
}: {
  item: SourceCollectItem;
  onItemUpdate: (item: SourceCollectItem) => void;
}) {
  const directListing = sourceDirectListingInfo(item);
  const directListingItems = useMemo(() => {
    const dl = sourceRecord(item.metadata?.directListing);
    return Array.isArray(dl.items)
      ? dl.items.filter((entry): entry is Record<string, unknown> => !!entry && typeof entry === 'object')
      : [];
  }, [item.metadata]);
  const readiness = evaluateSourceListingReadiness(item);
  const fieldDiagnostics = evaluateSourceListingFieldDiagnostics(item);
  const missing = readiness.missingFields;
  const standard = sourceStandardAttributeModel(item);
  const standardDims = standard.packageDimensionsMm;
  const [shops, setShops] = useState<OzonShopOption[]>([]);
  const [shopId, setShopId] = useState('');
  const [shopsLoading, setShopsLoading] = useState(false);
  const [categoryData, setCategoryData] = useState<SourceOzonCategoryCandidateResponse | null>(null);
  const [candidateLoading, setCandidateLoading] = useState(false);
  const [candidateError, setCandidateError] = useState('');
  const [shopSelectionMessage, setShopSelectionMessage] = useState('');
  const [confirmMessage, setConfirmMessage] = useState('');
  const [selectedCandidateKey, setSelectedCandidateKey] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [listingWorkflow, setListingWorkflow] = useState<OzonListingDraft | null>(null);
  const [listingWorkflowLoading, setListingWorkflowLoading] = useState(false);
  const [listingWorkflowError, setListingWorkflowError] = useState('');
  const candidateRequestIdRef = useRef(0);
  const confirmationRequestIdRef = useRef(0);
  const listingWorkflowRequestIdRef = useRef(0);
  const listingWorkflowServerRef = useRef<OzonListingDraft | null>(null);
  const listingWorkflowIdentityQueueRef = useRef<Promise<void>>(Promise.resolve());
  const desiredListingWorkflowIdentityRef = useRef<ListingWorkflowIdentityTarget | null>(null);
  const latestItemRef = useRef(item);
  latestItemRef.current = item;
  const categoryContextKey = `${item.id}:${shopId}`;
  const categoryContextKeyRef = useRef(categoryContextKey);
  categoryContextKeyRef.current = categoryContextKey;
  const [packageForm, setPackageForm] = useState({
    weightG: standard.packageWeightG ? String(standard.packageWeightG) : '',
    lengthMm: standardDims ? String(standardDims.length) : '',
    widthMm: standardDims ? String(standardDims.width) : '',
    heightMm: standardDims ? String(standardDims.height) : '',
  });
  const [packageMode, setPackageMode] = useState<'group' | 'variant'>('group');
  const [variantPackageForms, setVariantPackageForms] = useState<Record<string, PackageFormState>>({});
  const [packageSaving, setPackageSaving] = useState(false);
  const [packageMessage, setPackageMessage] = useState('');
  const [packageError, setPackageError] = useState('');
  const [publishMarkupPct, setPublishMarkupPct] = useState('');
  const [publishMarkupAmount, setPublishMarkupAmount] = useState('0');
  const [publishing, setPublishing] = useState(false);
  const [publishMessage, setPublishMessage] = useState('');
  const [publishError, setPublishError] = useState('');
  const [publisherCapability, setPublisherCapability] = useState<SourceListingPublisherCapability | null>(null);
  const [publisherCapabilityLoading, setPublisherCapabilityLoading] = useState(false);
  const [publisherCapabilityError, setPublisherCapabilityError] = useState('');
  const [hasV2PublishAttempt, setHasV2PublishAttempt] = useState(false);
  const publisherCapabilityRequestIdRef = useRef(0);
  const candidates = categoryData?.candidates || [];
  const selectedCandidate = candidates.find((candidate) => ozonCategoryCandidateKey(candidate) === selectedCandidateKey) || candidates[0];
  const persistedCategoryConfirmation = sourceRecord(item.metadata?.sourceOzonCategoryConfirmed);
  const persistedCategoryConfirmationVersion = String(persistedCategoryConfirmation.version || '');
  const selectedCandidateConfirmed = Boolean(
    selectedCandidate
      && categoryData
      && Object.keys(persistedCategoryConfirmation).length
      && [
        'source-ozon-category-confirmed/v2',
        'source-ozon-category-confirmed/legacy-v1',
      ].includes(persistedCategoryConfirmationVersion)
      && Number(persistedCategoryConfirmation.categoryId) === Number(selectedCandidate.categoryId)
      && Number(persistedCategoryConfirmation.typeId) === Number(selectedCandidate.typeId)
      && String(persistedCategoryConfirmation.catalogRevision || '') === categoryData.catalogRevision
      && Number(persistedCategoryConfirmation.transitionVersion) === Number(selectedCandidate.transitionVersion),
  );
  const stableOfferId = buildStableSourceOfferId(item);
  const stableVariantOfferIds = buildStableSourceVariantOfferIds(item);
  const stableVariantOfferCount = Object.keys(stableVariantOfferIds).length;
  const displayVariants = sourceDisplayVariants(item);
  const listingWorkflowSkuKeys = useMemo(() => {
    const keys = displayVariants.map((variant, index) => sourceWorkflowVariantKey(variant, index));
    return keys.length ? [...new Set(keys)].sort() : [item.sku || item.sourceProductId || item.id];
  }, [displayVariants, item.id, item.sku, item.sourceProductId]);
  const listingWorkflowSkuIdentity = listingWorkflowSkuKeys.join('\u0000');
  const applyListingWorkflowDraft = useCallback((draft: OzonListingDraft) => {
    listingWorkflowServerRef.current = draft;
    setListingWorkflow(draft);
  }, []);
  const listingWorkflowId = listingWorkflow?.id || '';
  const legacyPublisherAllowed = Boolean(
    publisherCapability?.legacyAllowed
      && !publisherCapability.enabled
      && !hasV2PublishAttempt,
  );

  function captureListingWorkflowContext(itemId: string, selectedShopId: string): ListingWorkflowContextSnapshot | null {
    const desired = desiredListingWorkflowIdentityRef.current;
    const workflow = listingWorkflowServerRef.current;
    if (!desired || !workflow
      || desired.itemId !== itemId
      || desired.shopId !== selectedShopId
      || workflow.supplyGoodsId !== itemId
      || workflow.shopId !== selectedShopId) return null;
    return {
      categoryContextKey: `${itemId}:${selectedShopId}`,
      identityKey: desired.identityKey,
      workflow,
    };
  }

  function workflowContextIsCurrent(context: ListingWorkflowContextSnapshot): boolean {
    const desired = desiredListingWorkflowIdentityRef.current;
    const workflow = listingWorkflowServerRef.current;
    return categoryContextKeyRef.current === context.categoryContextKey
      && desired?.identityKey === context.identityKey
      && workflow?.id === context.workflow.id
      && workflow.revision === context.workflow.revision;
  }

  function publishContextIsCurrent(context: SourcePublishContextSnapshot): boolean {
    const desired = desiredListingWorkflowIdentityRef.current;
    const workflow = listingWorkflowServerRef.current;
    return categoryContextKeyRef.current === context.categoryContextKey
      && desired?.identityKey === context.identityKey
      && (!context.workflowId || workflow?.id === context.workflowId);
  }
  const packagingEvidence = sourcePackagingEvidence(item);
  const sourceAssets = [
    { label: `主图 ${sourcePreviewImages(item).length}/${sourceImageCount(item)}`, done: sourcePreviewImages(item).length > 0 },
    { label: `详情图 ${sourceDetailPreviewImages(item).length}/${sourceDetailImageCount(item)}`, done: sourceDetailPreviewImages(item).length > 0 },
    { label: sourceRichContentDraft(item) ? '原始富内容待处理' : '富内容待采', done: !!sourceRichContentDraft(item) },
    { label: packagingEvidence.checklistLabel, done: packagingEvidence.done },
  ];

  useEffect(() => {
    candidateRequestIdRef.current += 1;
    confirmationRequestIdRef.current += 1;
    setConfirming(false);
    return () => {
      candidateRequestIdRef.current += 1;
      confirmationRequestIdRef.current += 1;
    };
  }, [categoryContextKey]);

  useEffect(() => {
    let active = true;
    setShopsLoading(true);
    void (async () => {
      try {
        const res = await api.get<OzonShopOption[]>('/api/shops');
        if (!active) return;
        if (res.code === 1 && res.data) {
          const ozonShops = res.data.filter((shop) => shop.platform === 'OZON');
          setShops(ozonShops);
          let rememberedShopId = '';
          try {
            rememberedShopId = localStorage.getItem(SOURCE_PUBLISH_SHOP_STORAGE_KEY) || '';
          } catch {
            rememberedShopId = '';
          }
          const rememberedShop = ozonShops.find((shop) => shop.id === rememberedShopId);
          const fallbackShop = ozonShops[0];
          setShopId((current) => {
            if (current && ozonShops.some((shop) => shop.id === current)) return current;
            return rememberedShop?.id || fallbackShop?.id || '';
          });
          if (rememberedShop) {
            setShopSelectionMessage(`已选择上次使用的店铺：${rememberedShop.name}`);
          } else if (rememberedShopId && fallbackShop) {
            setShopSelectionMessage(`上次使用的店铺不可用，已切换到：${fallbackShop.name}`);
          } else {
            setShopSelectionMessage('');
          }
        } else {
          setCandidateError(res.msg || '读取 Ozon 店铺失败');
        }
      } catch (error) {
        if (active) setCandidateError(error instanceof Error ? error.message : '读取 Ozon 店铺失败');
      } finally {
        if (active) setShopsLoading(false);
      }
    })();
    return () => { active = false; };
  }, []);

  useEffect(() => {
    const requestId = ++listingWorkflowRequestIdRef.current;
    setListingWorkflowError('');
    if (!shopId || directListing.listed) {
      desiredListingWorkflowIdentityRef.current = null;
      setListingWorkflow(null);
      setListingWorkflowLoading(false);
      return;
    }
    const previousTarget = desiredListingWorkflowIdentityRef.current;
    const target: ListingWorkflowIdentityTarget = {
      identityKey: listingWorkflowIdentityKey(item.id, shopId, listingWorkflowSkuIdentity),
      itemId: item.id,
      shopId,
      selectedSkuKeys: listingWorkflowSkuIdentity.split('\u0000'),
      skuIdentity: listingWorkflowSkuIdentity,
    };
    desiredListingWorkflowIdentityRef.current = target;
    if (listingWorkflowServerRef.current?.supplyGoodsId !== item.id) setListingWorkflow(null);
    setListingWorkflowLoading(true);
    const syncIdentity = async () => {
      try {
        if (desiredListingWorkflowIdentityRef.current?.identityKey !== target.identityKey) return;
        const sameRequestedSkuKeys = (draft: OzonListingDraft) => (
          [...draft.selectedSkuKeys].sort().join('\u0000') === target.skuIdentity
        );
        const rememberServerDraft = (draft: OzonListingDraft) => {
          listingWorkflowServerRef.current = draft;
          return draft;
        };
        const patchIdentity = async (
          draft: OzonListingDraft,
          body: { shopId: string } | { selectedSkuKeys: string[] },
          applied: (candidate: OzonListingDraft) => boolean,
        ): Promise<OzonListingDraft> => {
          let candidate = draft;
          for (let attempt = 0; attempt < 2; attempt += 1) {
            const res = await api.patch<OzonListingDraft>(
              `/api/source-listing-workflows/${encodeURIComponent(candidate.id)}`,
              { expectedRevision: candidate.revision, ...body },
            );
            if (res.code === 1 && res.data) return rememberServerDraft(res.data);
            const conflict = (res as typeof res & { current?: OzonListingDraft }).current;
            if (conflict) {
              candidate = rememberServerDraft(conflict);
              if (applied(candidate)) return candidate;
              if (attempt === 0) continue;
            }
            throw new Error(res.msg || '更新来源商品草稿身份失败');
          }
          return candidate;
        };

        let current = listingWorkflowServerRef.current;
        const resumedFromServer = !current || current.supplyGoodsId !== target.itemId;
        if (!current || current.supplyGoodsId !== target.itemId) {
          const res = await api.post<OzonListingDraft>('/api/source-listing-workflows', {
            supplyGoodsId: target.itemId,
            shopId: target.shopId,
            selectedSkuKeys: target.selectedSkuKeys,
          });
          if (res.code === 1 && res.data) {
            current = rememberServerDraft(res.data);
          } else {
            const errorCode = String((res as typeof res & { errorCode?: string }).errorCode || '');
            if (errorCode !== 'source_listing_workflow_disabled') {
              throw new Error(res.msg || '恢复来源商品草稿失败');
            }
            return;
          }
        }

        if (desiredListingWorkflowIdentityRef.current?.identityKey !== target.identityKey) return;
        if (current.shopId !== target.shopId) {
          current = await patchIdentity(
            current,
            { shopId: target.shopId },
            (candidate) => candidate.shopId === target.shopId,
          );
        }
        if (desiredListingWorkflowIdentityRef.current?.identityKey !== target.identityKey) return;
        const requestedSkuSelectionChanged = !previousTarget
          || previousTarget.itemId !== target.itemId
          || previousTarget.skuIdentity !== target.skuIdentity;
        if (!resumedFromServer && requestedSkuSelectionChanged && !sameRequestedSkuKeys(current)) {
          current = await patchIdentity(
            current,
            { selectedSkuKeys: target.selectedSkuKeys },
            sameRequestedSkuKeys,
          );
        }
        if (desiredListingWorkflowIdentityRef.current?.identityKey === target.identityKey
          && current.shopId === target.shopId) {
          applyListingWorkflowDraft(current);
        }
      } catch (error) {
        if (desiredListingWorkflowIdentityRef.current?.identityKey === target.identityKey
          && listingWorkflowRequestIdRef.current === requestId) {
          setListingWorkflowError(error instanceof Error ? error.message : '恢复来源商品草稿失败');
        }
      } finally {
        if (desiredListingWorkflowIdentityRef.current?.identityKey === target.identityKey
          && listingWorkflowRequestIdRef.current === requestId) {
          setListingWorkflowLoading(false);
        }
      }
    };
    const queued = listingWorkflowIdentityQueueRef.current
      .catch(() => undefined)
      .then(syncIdentity);
    listingWorkflowIdentityQueueRef.current = queued;
    return () => {
      listingWorkflowRequestIdRef.current += 1;
    };
  }, [applyListingWorkflowDraft, directListing.listed, item.id, listingWorkflowSkuIdentity, shopId]);

  useEffect(() => {
    const requestId = ++publisherCapabilityRequestIdRef.current;
    setPublisherCapability(null);
    setPublisherCapabilityError('');
    setHasV2PublishAttempt(false);
    if (!shopId || directListing.listed) {
      setPublisherCapabilityLoading(false);
      return;
    }
    setPublisherCapabilityLoading(true);
    void (async () => {
      try {
        const capability = await sourceListingWorkflowClient.getPublisherCapability(shopId);
        let attemptExists = false;
        if (listingWorkflowId) {
          const attempts = await sourceListingWorkflowClient.listPublishAttempts(listingWorkflowId, { limit: 1 });
          attemptExists = attempts.items.length > 0;
        }
        if (publisherCapabilityRequestIdRef.current !== requestId) return;
        setPublisherCapability(capability);
        setHasV2PublishAttempt(attemptExists);
      } catch (error) {
        if (publisherCapabilityRequestIdRef.current !== requestId) return;
        setPublisherCapabilityError(error instanceof Error ? error.message : '读取发布能力失败');
      } finally {
        if (publisherCapabilityRequestIdRef.current === requestId) setPublisherCapabilityLoading(false);
      }
    })();
    return () => {
      if (publisherCapabilityRequestIdRef.current === requestId) {
        publisherCapabilityRequestIdRef.current += 1;
      }
    };
  }, [directListing.listed, listingWorkflowId, shopId]);

  useEffect(() => {
    const nextStandard = sourceStandardAttributeModel(item);
    const nextDims = nextStandard.packageDimensionsMm;
    setPackageForm({
      weightG: nextStandard.packageWeightG ? String(nextStandard.packageWeightG) : '',
      lengthMm: nextDims ? String(nextDims.length) : '',
      widthMm: nextDims ? String(nextDims.width) : '',
      heightMm: nextDims ? String(nextDims.height) : '',
    });
    setVariantPackageForms(buildVariantPackageForms(item, {
      weightG: nextStandard.packageWeightG ? String(nextStandard.packageWeightG) : '',
      lengthMm: nextDims ? String(nextDims.length) : '',
      widthMm: nextDims ? String(nextDims.width) : '',
      heightMm: nextDims ? String(nextDims.height) : '',
    }));
    setPackageMessage('');
    setPackageError('');
    setPublishMessage('');
    setPublishError('');
  }, [item.id, item.metadata, item.variants]);

  const refreshCategoryCandidates = useCallback(async (): Promise<boolean> => {
    const requestId = ++candidateRequestIdRef.current;
    const requestContextKey = `${item.id}:${shopId}`;
    setCategoryData(null);
    setCandidateError('');
    setConfirmMessage('');
    setSelectedCandidateKey('');
    if (!shopId || directListing.listed) {
      setCandidateLoading(false);
      return false;
    }
    setCandidateLoading(true);
    try {
      const res = await api.get<SourceOzonCategoryCandidateResponse>(`/api/collect/${item.id}/ozon-category-candidates?shopId=${encodeURIComponent(shopId)}`);
      if (candidateRequestIdRef.current !== requestId || categoryContextKeyRef.current !== requestContextKey) return false;
      if (res.code === 1 && res.data) {
        setCategoryData(res.data);
        const selected = res.data.candidates.find((candidate) => candidate.selected) || res.data.candidates[0];
        setSelectedCandidateKey(selected ? ozonCategoryCandidateKey(selected) : '');
        return true;
      } else {
        setCandidateError(res.msg || '生成 Ozon 类目候选失败');
        return false;
      }
    } catch (error) {
      if (candidateRequestIdRef.current === requestId && categoryContextKeyRef.current === requestContextKey) {
        setCandidateError(error instanceof Error ? error.message : '生成 Ozon 类目候选失败');
      }
      return false;
    } finally {
      if (candidateRequestIdRef.current === requestId && categoryContextKeyRef.current === requestContextKey) {
        setCandidateLoading(false);
      }
    }
  }, [directListing.listed, item.id, shopId]);

  useEffect(() => {
    void refreshCategoryCandidates();
  }, [refreshCategoryCandidates]);

  async function syncConfirmedCategoryToWorkflow(
    candidate: SourceOzonCategoryCandidate,
    catalogRevision: string,
    workflowContext: ListingWorkflowContextSnapshot | null,
  ): Promise<boolean> {
    if (!workflowContext) return true;
    if (!workflowContextIsCurrent(workflowContext)) return false;
    const current = workflowContext.workflow;
    if (current.category?.categoryId === candidate.categoryId
      && current.category.typeId === candidate.typeId
      && current.category.catalogRevision === catalogRevision) return true;
    const res = await api.patch<OzonListingDraft>(`/api/source-listing-workflows/${encodeURIComponent(current.id)}`, {
      expectedRevision: current.revision,
      category: {
        categoryId: candidate.categoryId,
        typeId: candidate.typeId,
        catalogRevision,
      },
    });
    if (!workflowContextIsCurrent(workflowContext)) return false;
    if (res.code === 1 && res.data) {
      applyListingWorkflowDraft(res.data);
      setListingWorkflowError('');
      return true;
    }
    const conflict = (res as typeof res & { current?: OzonListingDraft }).current;
    if (conflict) applyListingWorkflowDraft(conflict);
    setListingWorkflowError(res.msg || '同步来源商品草稿类目失败');
    return false;
  }

  async function confirmSelectedCandidate() {
    if (!selectedCandidate || !categoryData || confirming || publishing || listingWorkflowLoading) return;
    const requestId = ++confirmationRequestIdRef.current;
    const confirmationItemId = item.id;
    const confirmationShopId = shopId;
    const confirmationCandidate = selectedCandidate;
    const confirmationCatalogRevision = categoryData.catalogRevision;
    const workflowContext = captureListingWorkflowContext(confirmationItemId, confirmationShopId);
    const requestContextKey = `${confirmationItemId}:${confirmationShopId}`;
    setConfirming(true);
    setCandidateError('');
    setConfirmMessage('');
    try {
      const res = await api.post<SourceOzonCategoryConfirmationResponse>(`/api/collect/${confirmationItemId}/ozon-category-confirm`, {
        shopId: confirmationShopId,
        categoryId: confirmationCandidate.categoryId,
        typeId: confirmationCandidate.typeId,
        expectedCatalogRevision: confirmationCatalogRevision,
        expectedTransitionVersion: confirmationCandidate.transitionVersion,
      });
      if (confirmationRequestIdRef.current !== requestId || categoryContextKeyRef.current !== requestContextKey) return;
      if (res.code === 1 && res.data?.metadataPatch) {
        const latestItem = latestItemRef.current;
        if (latestItem.id !== confirmationItemId) return;
        const metadata = { ...(latestItem.metadata || {}), ...res.data.metadataPatch };
        onItemUpdate({ ...latestItem, metadata });
        setCategoryData((current) => current?.catalogRevision === confirmationCatalogRevision ? {
          ...current,
          candidates: current.candidates.map((candidate) => (
            ozonCategoryCandidateKey(candidate) === ozonCategoryCandidateKey(confirmationCandidate)
              ? { ...candidate, transitionVersion: res.data!.transitionVersion }
              : candidate
          )),
        } : current);
        const workflowSynced = await syncConfirmedCategoryToWorkflow(
          confirmationCandidate,
          confirmationCatalogRevision,
          workflowContext,
        );
        if (confirmationRequestIdRef.current !== requestId || categoryContextKeyRef.current !== requestContextKey) return;
        setConfirmMessage(workflowSynced
          ? '已确认，后续同类货源会优先推荐该 Ozon 类目'
          : '类目已确认，服务端草稿同步失败');
        return;
      }

      const errorCode = sourceOzonCategoryResponseErrorCode(res);
      if (sourceOzonCategoryConflictRequiresRefresh(errorCode)) {
        const conflictMessage = res.msg || 'Ozon 类目候选已发生变化';
        const refreshed = await refreshCategoryCandidates();
        if (confirmationRequestIdRef.current !== requestId || categoryContextKeyRef.current !== requestContextKey) return;
        setCandidateError(refreshed
          ? `${conflictMessage}，候选已自动刷新，请重新确认`
          : `${conflictMessage}，自动刷新失败，请稍后重试`);
      } else {
        setCandidateError(res.msg || '确认 Ozon 类目失败');
      }
    } catch (error) {
      if (confirmationRequestIdRef.current === requestId && categoryContextKeyRef.current === requestContextKey) {
        setCandidateError(error instanceof Error ? error.message : '确认 Ozon 类目失败');
      }
    } finally {
      if (confirmationRequestIdRef.current === requestId && categoryContextKeyRef.current === requestContextKey) {
        setConfirming(false);
      }
    }
  }

  function setPackageField(key: keyof typeof packageForm, value: string) {
    setPackageForm((current) => ({ ...current, [key]: value }));
    setPackageMessage('');
    setPackageError('');
  }

  function setVariantPackageField(variantKey: string, key: keyof PackageFormState, value: string) {
    setVariantPackageForms((current) => ({
      ...current,
      [variantKey]: {
        ...(current[variantKey] || { weightG: '', lengthMm: '', widthMm: '', heightMm: '' }),
        [key]: value,
      },
    }));
    setPackageMessage('');
    setPackageError('');
  }

  function applyGroupPackageToVariants() {
    setVariantPackageForms((current) => {
      const next = { ...current };
      displayVariants.forEach((variant, index) => {
        next[sourceVariantKey(variant, index)] = { ...packageForm };
      });
      return next;
    });
    setPackageMode('variant');
    setPackageMessage('已应用到全部SKU，保存后发布会按 SKU 使用');
    setPackageError('');
  }

  function packageNumber(value: string): number | null {
    const number = Math.round(Number(value));
    return Number.isFinite(number) && number > 0 ? number : null;
  }

  async function saveManualPackage() {
    if (packageSaving) return;
    const weightG = packageNumber(packageForm.weightG);
    const lengthMm = packageNumber(packageForm.lengthMm);
    const widthMm = packageNumber(packageForm.widthMm);
    const heightMm = packageNumber(packageForm.heightMm);
    if (!weightG && !lengthMm && !widthMm && !heightMm) {
      setPackageError('请至少填写一个有效的重量或尺寸');
      return;
    }

    setPackageSaving(true);
    setPackageMessage('');
    setPackageError('');
    const body: Record<string, unknown> = { id: item.id, expectedUpdatedAt: item.updatedAt };
    if (weightG) body.weightG = weightG;
    if (lengthMm) body.lengthMm = lengthMm;
    if (widthMm) body.widthMm = widthMm;
    if (heightMm) body.heightMm = heightMm;
    const res = await api.post<{ updatedAt: string }>('/api/collect/save-customization', body);
    setPackageSaving(false);
    if (res.code === 1) {
      const metadata = { ...(item.metadata || {}) };
      if (weightG) metadata.weightG = weightG;
      if (lengthMm) metadata.lengthMm = lengthMm;
      if (widthMm) metadata.widthMm = widthMm;
      if (heightMm) metadata.heightMm = heightMm;
      onItemUpdate({ ...item, updatedAt: res.data?.updatedAt || item.updatedAt, metadata });
      setPackageMessage('已保存件重尺，发布时会优先使用这组数据');
    } else {
      setPackageError(res.msg || '保存件重尺失败');
    }
  }

  async function saveVariantPackages() {
    if (packageSaving) return;
    const variants = displayVariants.map((variant, index) => {
      const key = sourceVariantKey(variant, index);
      const form = variantPackageForms[key] || { weightG: '', lengthMm: '', widthMm: '', heightMm: '' };
      return {
        sku: key,
        weightG: packageNumber(form.weightG) || undefined,
        lengthMm: packageNumber(form.lengthMm) || undefined,
        widthMm: packageNumber(form.widthMm) || undefined,
        heightMm: packageNumber(form.heightMm) || undefined,
      };
    }).filter((variant) => variant.weightG || variant.lengthMm || variant.widthMm || variant.heightMm);
    if (!variants.length) {
      setPackageError('请至少给一个 SKU 填写有效的重量或尺寸');
      return;
    }

    setPackageSaving(true);
    setPackageMessage('');
    setPackageError('');
    const res = await api.post<{ updatedAt: string }>('/api/collect/save-customization', {
      id: item.id,
      expectedUpdatedAt: item.updatedAt,
      variants,
    });
    setPackageSaving(false);
    if (res.code === 1) {
      const overrideMap = new Map(variants.map((variant) => [variant.sku, variant]));
      const nextVariants = sourceVariants(item).map((variant, index) => {
        const key = sourceVariantKey(variant, index);
        const override = overrideMap.get(key);
        if (!override) return variant;
        return {
          ...variant,
          ...(override.weightG ? { weight: override.weightG } : {}),
          ...(override.lengthMm ? { depth: override.lengthMm } : {}),
          ...(override.widthMm ? { width: override.widthMm } : {}),
          ...(override.heightMm ? { height: override.heightMm } : {}),
        };
      });
      onItemUpdate({
        ...item,
        updatedAt: res.data?.updatedAt || item.updatedAt,
        variants: nextVariants,
      });
      setPackageMessage('已保存SKU件重尺，发布时会优先使用各 SKU 数据');
    } else {
      setPackageError(res.msg || '保存SKU件重尺失败');
    }
  }

  async function saveSourcePublishInputs(
    publishItem: SourceCollectItem,
    weightG: number,
    lengthMm: number,
    widthMm: number,
    heightMm: number,
  ) {
    const res = await api.post('/api/collect/save-customization', {
      id: publishItem.id,
      expectedUpdatedAt: publishItem.updatedAt,
      weightG,
      lengthMm,
      widthMm,
      heightMm,
    });
    if (res.code !== 1) throw new Error(res.msg || '保存源商品发布参数失败');
    const metadata = {
      ...(publishItem.metadata || {}),
      weightG,
      lengthMm,
      widthMm,
      heightMm,
    };
    return metadata;
  }

  function handleSourcePublishShopChange(nextShopId: string) {
    if (confirming || publishing || listingWorkflowLoading) return;
    setShopId(nextShopId);
    const shop = shops.find((entry) => entry.id === nextShopId);
    try {
      if (nextShopId) localStorage.setItem(SOURCE_PUBLISH_SHOP_STORAGE_KEY, nextShopId);
      else localStorage.removeItem(SOURCE_PUBLISH_SHOP_STORAGE_KEY);
    } catch {
      // localStorage can be unavailable in strict browser privacy modes.
    }
    setShopSelectionMessage(shop ? `已记住上次使用的店铺：${shop.name}` : '');
  }

  async function handleSourcePublish() {
    if (publishing || confirming || listingWorkflowLoading) return;
    setPublishMessage('');
    setPublishError('');
    setPackageError('');
    if (!shopId) { setPublishError('请选择目标 Ozon 店铺'); return; }
    if (publisherCapabilityLoading) { setPublishError('正在确认当前店铺的发布能力，请稍后重试'); return; }
    if (!publisherCapability) { setPublishError(publisherCapabilityError || '无法确认当前店铺的发布能力，旧入口已失败关闭'); return; }
    if (publisherCapability.enabled) { setPublishError('当前店铺已进入 V2 pilot，请通过快照 handoff 工作台提交不可变发布任务'); return; }
    if (hasV2PublishAttempt) { setPublishError('当前草稿已存在 V2 发布任务，不能回退旧发布入口'); return; }
    if (!publisherCapability.legacyAllowed) { setPublishError(`旧发布入口未开放：${publisherCapability.reason}`); return; }
    if (!selectedCandidate) { setPublishError('请选择 Ozon 类目候选'); return; }
    if (!selectedCandidateConfirmed) { setPublishError('当前 Ozon 类目候选尚未完成权威确认'); return; }
    const weightG = packageNumber(packageForm.weightG);
    const lengthMm = packageNumber(packageForm.lengthMm);
    const widthMm = packageNumber(packageForm.widthMm);
    const heightMm = packageNumber(packageForm.heightMm);
    if (!weightG || !lengthMm || !widthMm || !heightMm) {
      setPackageError('发布前需要完整填写重量、长、宽、高');
      return;
    }
    const publishItem = item;
    const publishShopId = shopId;
    const publishCandidate = selectedCandidate;
    const desiredIdentity = desiredListingWorkflowIdentityRef.current;
    if (!desiredIdentity
      || desiredIdentity.itemId !== publishItem.id
      || desiredIdentity.shopId !== publishShopId
      || desiredIdentity.skuIdentity !== listingWorkflowSkuIdentity) {
      setPublishError('来源商品草稿身份尚未同步，请稍后重试');
      return;
    }
    const publishWorkflowContext = captureListingWorkflowContext(publishItem.id, publishShopId);
    const currentWorkflow = publishWorkflowContext?.workflow || null;
    const publishContext: SourcePublishContextSnapshot = {
      categoryContextKey: `${publishItem.id}:${publishShopId}`,
      identityKey: desiredIdentity.identityKey,
      workflowId: currentWorkflow?.id || null,
    };
    const publishMarkupPercentage = parseSourcePublishNumber(publishMarkupPct, 0);
    const publishMarkupCny = parseSourcePublishNumber(publishMarkupAmount, 0);
    const publishOfferId = buildStableSourceOfferId(publishItem);
    const variantOfferIds = buildStableSourceVariantOfferIds(publishItem);

    setPublishing(true);
    try {
      const freshCapability = await sourceListingWorkflowClient.getPublisherCapability(publishShopId);
      setPublisherCapability(freshCapability);
      if (freshCapability.enabled) throw new Error('当前店铺已进入 V2 pilot，禁止回退旧发布入口');
      if (!freshCapability.legacyAllowed) throw new Error(`旧发布入口未开放：${freshCapability.reason}`);
      if (currentWorkflow) {
        const attempts = await sourceListingWorkflowClient.listPublishAttempts(currentWorkflow.id, { limit: 1 });
        if (attempts.items.length) {
          setHasV2PublishAttempt(true);
          throw new Error('当前草稿已存在 V2 发布任务，禁止回退旧发布入口');
        }
      }
      const savedMetadata = await saveSourcePublishInputs(publishItem, weightG, lengthMm, widthMm, heightMm);
      if (!publishContextIsCurrent(publishContext)) throw new Error('发布上下文已变化，请重新提交');
      onItemUpdate({ ...publishItem, metadata: savedMetadata });
      if (!publishContextIsCurrent(publishContext)) throw new Error('发布上下文已变化，请重新提交');
      const res = await api.post('/api/collect/publish-ozon', {
        ids: [publishItem.id],
        shopId: publishShopId,
        categoryId: publishCandidate.categoryId,
        typeId: publishCandidate.typeId,
        weight: weightG,
        depth: lengthMm,
        width: widthMm,
        height: heightMm,
        markupPct: publishMarkupPercentage,
        markupAmount: publishMarkupCny,
        mode: 'clone',
        followBrand: false,
        randomOfferId: false,
        useItemCategory: true,
        source: 'source-publish-page',
        offerIds: { [publishItem.id]: publishOfferId },
        ...(Object.keys(variantOfferIds).length ? { variantOfferIds: { [publishItem.id]: variantOfferIds } } : {}),
      });
      if (!publishContextIsCurrent(publishContext)) throw new Error('发布上下文已变化，请重新提交');
      if (res.code === 1) {
        const message = res.msg || '已提交源商品上架任务';
        setPublishMessage(message);
        toast({ title: message });
        onItemUpdate({ ...publishItem, metadata: savedMetadata, status: 'listed' });
      } else {
        throw new Error(res.msg || '源商品上架失败');
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : '源商品上架失败';
      setPublishError(message);
      toast({ title: '上架失败', description: message, variant: 'destructive', duration: 8000 });
    } finally {
      setPublishing(false);
    }
  }

  if (directListing.listed) {
    const matchedShop = shops.find((s) => s.id === directListing.shopId);
    const syncedTimeText = directListing.syncedAt
      ? new Date(directListing.syncedAt).toLocaleString('zh-CN', { hour12: false })
      : '—';
    return (
      <div className="space-y-3">
        <InfoPanel title="精铺扩展直连上架状态" count={`已上架 ${directListing.itemCount} 货号`}>
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-sm text-emerald-800">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                <span>该商品已通过精铺扩展直连通道上架并同步回写 ERP，无需进入旧 V2 发布工作台。</span>
              </div>
              <Button asChild size="sm" variant="outline" className="border-emerald-300 bg-white text-emerald-800 hover:bg-emerald-100">
                <Link href="/products">
                  前往商品中心查看
                  <ExternalLink className="ml-1.5 h-3.5 w-3.5" />
                </Link>
              </Button>
            </div>
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
              <KeyValue label="已同步货号数" value={`${directListing.itemCount} 个`} />
              <KeyValue label="首货号" value={directListing.firstOfferId || '—'} />
              <KeyValue
                label="同步售价"
                value={directListing.firstPrice ? `${directListing.firstPrice} ${directListing.firstCurrency}` : '—'}
              />
              <KeyValue label="目标店铺 / 同步时间" value={`${matchedShop?.name || directListing.shopId || '已绑定店铺'} · ${syncedTimeText}`} />
            </div>
            {directListingItems.length > 0 ? (
              <div className="overflow-x-auto rounded-md border">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b bg-muted/40 text-left text-muted-foreground">
                      <th className="px-3 py-2 font-medium">货号（offer_id）</th>
                      <th className="px-3 py-2 font-medium">规格 / 标题</th>
                      <th className="px-3 py-2 font-medium text-right">售价</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {directListingItems.slice(0, 30).map((entry, idx) => (
                      <tr key={String(entry.offerId || idx)}>
                        <td className="px-3 py-1.5 font-mono">{String(entry.offerId || '—')}</td>
                        <td className="px-3 py-1.5 text-muted-foreground">
                          {String(entry.variantLabel || entry.title || entry.skuKey || '默认规格')}
                        </td>
                        <td className="px-3 py-1.5 text-right tabular-nums">
                          {entry.price ? `${String(entry.price)} ${String(entry.currency || directListing.firstCurrency)}` : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null}
          </div>
        </InfoPanel>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <InfoPanel title="源商品上架" count={readiness.status === 'ready' ? '可发布' : '需补齐'}>
        <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_280px]">
          <div className="space-y-3">
            <div className="grid gap-2 sm:grid-cols-2">
              <KeyValue
                label="Ozon 类目"
                value={selectedCandidate ? `${selectedCandidate.categoryNameZh || selectedCandidate.categoryName} / ${selectedCandidate.typeNameZh || selectedCandidate.typeName}` : '先选择候选'}
              />
              <KeyValue label="稳定货号" value={stableVariantOfferCount ? `${stableOfferId} / 变体 ${stableVariantOfferCount}` : stableOfferId} />
              <KeyValue label="件重尺" value={sourceStandardPackageText(sourceStandardAttributeModel({ ...item, metadata: { ...(item.metadata || {}), ...packageForm } }))} />
              <KeyValue label="预计售价" value={sourcePublishPricePreview(item, publishMarkupPct, publishMarkupAmount)} />
            </div>
            <div className="flex flex-wrap gap-2">
              {listingWorkflowLoading ? (
                <Badge variant="outline"><Loader2 className="mr-1 h-3 w-3 animate-spin" />草稿同步中</Badge>
              ) : null}
              {listingWorkflow ? (
                <>
                  <Badge variant="outline" className="border-sky-200 bg-sky-50 text-sky-700">
                    草稿 v{listingWorkflow.draftVersion} / r{listingWorkflow.revision}
                  </Badge>
                  <Badge variant="outline">阶段 {listingWorkflowStageLabel(listingWorkflow.stage)}</Badge>
                  <Badge variant="outline">状态 {listingWorkflowRunStateLabel(listingWorkflow.runState)}</Badge>
                  <Badge
                    variant="outline"
                    className={listingWorkflow.validation.status === 'VALID'
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                      : 'border-amber-200 bg-amber-50 text-amber-700'}
                  >
                    {listingWorkflowValidationLabel(listingWorkflow.validation.status)}
                  </Badge>
                  <Badge
                    variant="outline"
                    className={listingWorkflow.blockers.length
                      ? 'border-red-200 bg-red-50 text-red-700'
                      : 'border-emerald-200 bg-emerald-50 text-emerald-700'}
                    title={listingWorkflow.blockers.map((row) => row.message).join('\n')}
                  >
                    阻断 {listingWorkflow.blockers.length}
                  </Badge>
                  <Badge
                    variant="outline"
                    className="border-amber-200 bg-amber-50 text-amber-700"
                    title={listingWorkflow.warnings.map((row) => row.message).join('\n')}
                  >
                    警告 {listingWorkflow.warnings.length}
                  </Badge>
                  <Badge variant="outline">AI 候选 {listingWorkflow.copy.candidates.length}</Badge>
                </>
              ) : null}
              {sourceAssets.map((asset) => (
                <Badge
                  key={asset.label}
                  variant="outline"
                  className={asset.done ? 'border-emerald-200 bg-emerald-50 text-emerald-700' : 'border-amber-200 bg-amber-50 text-amber-700'}
                >
                  {asset.done ? <CheckCircle2 className="mr-1 h-3 w-3" /> : <AlertTriangle className="mr-1 h-3 w-3" />}
                  {asset.label}
                </Badge>
              ))}
            </div>
            {publisherCapabilityLoading ? (
              <div className="rounded-md border bg-muted/30 px-3 py-2 text-sm text-muted-foreground">
                <Loader2 className="mr-2 inline h-4 w-4 animate-spin" />
                正在确认店铺发布能力
              </div>
            ) : null}
            {publisherCapability ? (
              <div className={`rounded-md border px-3 py-2 text-sm ${publisherCapability.enabled
                ? 'border-blue-200 bg-blue-50 text-blue-700'
                : legacyPublisherAllowed
                  ? 'border-amber-200 bg-amber-50 text-amber-700'
                  : 'border-red-200 bg-red-50 text-red-700'}`}>
                {publisherCapability.enabled
                  ? `V2 pilot 已开放，请从精确采集快照进入不可变发布工作台。${publisherCapability.reason}`
                  : hasV2PublishAttempt
                    ? '此草稿已有 V2 发布任务，旧入口已锁定。'
                    : publisherCapability.legacyAllowed
                      ? `Unit 6C 前兼容旧发布入口。${publisherCapability.reason}`
                      : `发布入口未开放。${publisherCapability.reason}`}
              </div>
            ) : null}
            {publisherCapabilityError ? (
              <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
                {publisherCapabilityError}；为避免错误回退，旧入口已禁用。
              </div>
            ) : null}
            {publishMessage ? <div className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-700">{publishMessage}</div> : null}
            {publishError ? <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{publishError}</div> : null}
            {listingWorkflowError ? <div className="text-sm text-destructive">{listingWorkflowError}</div> : null}
          </div>
          <div className="space-y-3 rounded-md border bg-muted/20 p-3">
            <label className="space-y-1 text-xs">
              <span className="text-muted-foreground">加价%</span>
              <Input value={publishMarkupPct} onChange={(event) => setPublishMarkupPct(event.target.value)} type="number" className="h-8" />
            </label>
            <label className="space-y-1 text-xs">
              <span className="text-muted-foreground">固定加价(CNY)</span>
              <Input value={publishMarkupAmount} onChange={(event) => setPublishMarkupAmount(event.target.value)} type="number" className="h-8" />
            </label>
            <Button
              type="button"
              size="sm"
              className="w-full"
              onClick={handleSourcePublish}
              disabled={publishing
                || confirming
                || listingWorkflowLoading
                || publisherCapabilityLoading
                || !legacyPublisherAllowed
                || !shopId
                || !selectedCandidateConfirmed}
            >
              {publishing ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Upload className="mr-2 h-4 w-4" />}
              {publisherCapability?.enabled
                ? '请使用 V2 发布工作台'
                : hasV2PublishAttempt
                  ? '已锁定 V2 发布'
                  : legacyPublisherAllowed
                    ? '兼容旧版发布到 Ozon'
                    : '发布未开放'}
            </Button>
          </div>
        </div>
      </InfoPanel>

      <InfoPanel title="发布字段诊断" count={fieldDiagnostics.filter((row) => row.status === 'blocked').length ? `阻断 ${fieldDiagnostics.filter((row) => row.status === 'blocked').length}` : '自动检查'}>
        <SourcePublishFieldDiagnostics rows={fieldDiagnostics} />
      </InfoPanel>

      <InfoPanel title="上架检查" count={sourceListingStatusLabel(readiness.status)}>
        <div className="mb-2 flex flex-wrap gap-2">
          <Badge
            variant="outline"
            className={readiness.status === 'ready' ? 'border-emerald-200 bg-emerald-50 text-emerald-700' : 'border-amber-200 bg-amber-50 text-amber-700'}
            title={sourceListingStatusLegend}
          >
            {sourceListingStatusLabel(readiness.status)}
          </Badge>
          {readiness.status === 'blocked' ? <Badge variant="outline" className="border-red-200 bg-red-50 text-red-700">阻断</Badge> : null}
          {readiness.status === 'needs_review' ? <Badge variant="outline" className="border-amber-200 bg-amber-50 text-amber-700">待复核</Badge> : null}
        </div>
        {missing.length ? (
          <div className="flex flex-wrap gap-2">
            {missing.map((field) => (
              <Badge key={field} variant="outline" className="border-amber-200 bg-amber-50 text-amber-700">{field}</Badge>
            ))}
          </div>
        ) : <div className="text-emerald-700">关键上架字段已采集或已补全</div>}
      </InfoPanel>

      <InfoPanel title="手动补录件重尺" count={sourceStandardPackageText(sourceStandardAttributeModel({ ...item, metadata: { ...(item.metadata || {}), ...packageForm } })) || null}>
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" size="sm" variant={packageMode === 'group' ? 'default' : 'outline'} onClick={() => setPackageMode('group')}>
              通用件重尺
            </Button>
            {displayVariants.length ? (
              <Button type="button" size="sm" variant={packageMode === 'variant' ? 'default' : 'outline'} onClick={() => setPackageMode('variant')}>
                按 SKU 补录
              </Button>
            ) : null}
            {displayVariants.length ? (
              <Button type="button" size="sm" variant="outline" onClick={applyGroupPackageToVariants}>
                应用到全部SKU
              </Button>
            ) : null}
          </div>
          {packageMode === 'group' ? (
            <>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                <label className="space-y-1 text-xs">
                  <span className="text-muted-foreground">重量(g)</span>
                  <Input value={packageForm.weightG} onChange={(event) => setPackageField('weightG', event.target.value)} type="number" min="1" className="h-8" />
                </label>
                <label className="space-y-1 text-xs">
                  <span className="text-muted-foreground">长(mm)</span>
                  <Input value={packageForm.lengthMm} onChange={(event) => setPackageField('lengthMm', event.target.value)} type="number" min="1" className="h-8" />
                </label>
                <label className="space-y-1 text-xs">
                  <span className="text-muted-foreground">宽(mm)</span>
                  <Input value={packageForm.widthMm} onChange={(event) => setPackageField('widthMm', event.target.value)} type="number" min="1" className="h-8" />
                </label>
                <label className="space-y-1 text-xs">
                  <span className="text-muted-foreground">高(mm)</span>
                  <Input value={packageForm.heightMm} onChange={(event) => setPackageField('heightMm', event.target.value)} type="number" min="1" className="h-8" />
                </label>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button type="button" size="sm" variant="outline" onClick={saveManualPackage} disabled={packageSaving}>
                  {packageSaving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}
                  保存件重尺
                </Button>
                {packageMessage ? <span className="text-xs text-emerald-700">{packageMessage}</span> : null}
                {packageError ? <span className="text-xs text-destructive">{packageError}</span> : null}
              </div>
            </>
          ) : (
            <div className="space-y-2">
              <div className="max-h-80 overflow-auto rounded-md border">
                <div className="grid min-w-[760px] grid-cols-[minmax(180px,1fr)_110px_110px_110px_110px] bg-muted/50 px-3 py-2 text-xs font-medium">
                  <div>SKU</div>
                  <div>重量(g)</div>
                  <div>长(mm)</div>
                  <div>宽(mm)</div>
                  <div>高(mm)</div>
                </div>
                {displayVariants.map((variant, index) => {
                  const key = sourceVariantKey(variant, index);
                  const form = variantPackageForms[key] || { weightG: '', lengthMm: '', widthMm: '', heightMm: '' };
                  return (
                    <div key={key} className="grid min-w-[760px] grid-cols-[minmax(180px,1fr)_110px_110px_110px_110px] gap-2 border-t px-3 py-2 text-xs">
                      <div className="break-words">{sourceVariantLabel(variant, index)}</div>
                      <Input value={form.weightG} onChange={(event) => setVariantPackageField(key, 'weightG', event.target.value)} type="number" min="1" className="h-8" />
                      <Input value={form.lengthMm} onChange={(event) => setVariantPackageField(key, 'lengthMm', event.target.value)} type="number" min="1" className="h-8" />
                      <Input value={form.widthMm} onChange={(event) => setVariantPackageField(key, 'widthMm', event.target.value)} type="number" min="1" className="h-8" />
                      <Input value={form.heightMm} onChange={(event) => setVariantPackageField(key, 'heightMm', event.target.value)} type="number" min="1" className="h-8" />
                    </div>
                  );
                })}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button type="button" size="sm" variant="outline" onClick={saveVariantPackages} disabled={packageSaving}>
                  {packageSaving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}
                  保存SKU件重尺
                </Button>
                {packageMessage ? <span className="text-xs text-emerald-700">{packageMessage}</span> : null}
                {packageError ? <span className="text-xs text-destructive">{packageError}</span> : null}
              </div>
            </div>
          )}
        </div>
      </InfoPanel>

      <InfoPanel title="Ozon 类目候选" count={selectedCandidate ? ozonCandidateLabelText(selectedCandidate.label) : null}>
        <div className="space-y-3">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex min-w-0 items-center gap-2 text-sm text-muted-foreground">
              <Store className="h-4 w-4 shrink-0" />
              <span className="shrink-0">店铺</span>
              <select
                value={shopId}
                onChange={(event) => handleSourcePublishShopChange(event.target.value)}
                disabled={shopsLoading || candidateLoading || confirming || publishing || listingWorkflowLoading}
                className="h-8 min-w-0 rounded-md border bg-background px-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
              >
                {shops.length === 0 ? <option value="">请先添加 OZON 店铺</option> : null}
                {shops.map((shop) => <option key={shop.id} value={shop.id}>{shop.name}</option>)}
              </select>
            </div>
            {selectedCandidate ? (
              <Button type="button" size="sm" onClick={confirmSelectedCandidate} disabled={confirming || candidateLoading || publishing || listingWorkflowLoading}>
                {confirming ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <CheckCircle2 className="mr-2 h-4 w-4" />}
                确认类目
              </Button>
            ) : null}
          </div>

          {candidateLoading ? (
            <div className="rounded-md border bg-muted/30 px-3 py-3 text-sm text-muted-foreground">
              <Loader2 className="mr-2 inline h-4 w-4 animate-spin" />
              正在生成候选
            </div>
          ) : null}
          {candidateError ? <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{candidateError}</div> : null}
          {shopSelectionMessage && !candidateError ? <div className="rounded-md border border-blue-200 bg-blue-50 px-3 py-2 text-sm text-blue-700">{shopSelectionMessage}</div> : null}
          {confirmMessage ? <div className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-700">{confirmMessage}</div> : null}
          {selectedCandidate ? (
            <div className={`flex flex-wrap items-center gap-2 rounded-md border px-3 py-2 text-xs ${selectedCandidateConfirmed ? 'border-emerald-200 bg-emerald-50 text-emerald-700' : 'border-amber-200 bg-amber-50 text-amber-700'}`}>
              <Badge variant="outline" className={selectedCandidateConfirmed ? 'border-emerald-200 bg-white text-emerald-700' : 'border-amber-200 bg-white text-amber-700'}>
                {selectedCandidateConfirmed ? '已确认类目' : '候选待确认'}
              </Badge>
              <span>{selectedCandidateConfirmed ? '已持久化当前目录版本与决策版本。' : '当前候选尚未完成权威确认，发布已阻断。'}</span>
            </div>
          ) : null}

          {!candidateLoading && !candidateError && candidates.length === 0 ? (
            <div className="text-sm text-muted-foreground">暂无可用候选</div>
          ) : null}

          {candidates.length ? (
            <div className="space-y-2">
              {candidates.map((candidate) => {
                const candidateKey = ozonCategoryCandidateKey(candidate);
                const isSelected = candidateKey === selectedCandidateKey;
                const translationLabel = ozonCandidateTranslationLabel(candidate.translationStatus);
                const untranslatedTerms = Array.isArray(candidate.untranslatedTerms) ? candidate.untranslatedTerms : [];
                return (
                  <button
                    key={candidateKey}
                    type="button"
                    onClick={() => setSelectedCandidateKey(candidateKey)}
                    disabled={confirming || publishing || listingWorkflowLoading}
                    className={`w-full rounded-md border px-3 py-2 text-left transition-colors focus:outline-none focus:ring-2 focus:ring-ring disabled:cursor-not-allowed disabled:opacity-60 ${isSelected ? 'border-primary bg-primary/5' : 'bg-background hover:bg-muted/40'}`}
                  >
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                      <div className="min-w-0">
                        <div className="break-words text-sm font-medium leading-snug">
                          {candidate.displayPathZh || `${candidate.categoryNameZh || candidate.categoryName || '-'} / ${candidate.typeNameZh || candidate.typeName || '-'}`}
                        </div>
                        <div className="mt-1 break-words text-xs text-muted-foreground">
                          {candidate.displayPathRu || `${candidate.categoryName || '-'} / ${candidate.typeName || '-'}`}
                        </div>
                        <div className="mt-1 text-xs text-muted-foreground">
                          category {candidate.categoryId} · type {candidate.typeId} · 分数 {candidate.score}
                        </div>
                      </div>
                      <div className="flex shrink-0 flex-wrap gap-1">
                        <Badge variant="outline" className={ozonCandidateLabelClass(candidate.label)}>{ozonCandidateLabelText(candidate.label)}</Badge>
                        {translationLabel ? <Badge variant="outline" className={ozonCandidateTranslationClass(candidate.translationStatus)}>{translationLabel}</Badge> : null}
                        {candidate.confirmationCount ? <Badge variant="outline">历史 {candidate.confirmationCount}</Badge> : null}
                      </div>
                    </div>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {candidate.reasons.map((reason) => <Badge key={reason} variant="outline" className="border-slate-200 bg-slate-50 text-slate-600">{reason}</Badge>)}
                      <Badge variant="outline" className="border-blue-200 bg-blue-50 text-blue-700">可映射属性 {candidate.attributePlan.candidates.length}</Badge>
                      {candidate.attributePlan.missingRequired.length ? (
                        <Badge variant="outline" className="border-amber-200 bg-amber-50 text-amber-700">缺必填 {candidate.attributePlan.missingRequired.length}</Badge>
                      ) : null}
                    </div>
                    {untranslatedTerms.length ? (
                      <div className="mt-2 text-xs text-muted-foreground">待翻译：{untranslatedTerms.slice(0, 3).join('、')}</div>
                    ) : null}
                    {candidate.attributePlan.missingRequired.length ? (
                      <div className="mt-2 text-xs text-muted-foreground">
                        缺口：{candidate.attributePlan.missingRequired.slice(0, 3).map((gap) => gap.attributeName || gap.standardKey).join('、')}
                      </div>
                    ) : null}
                  </button>
                );
              })}
            </div>
          ) : null}
        </div>
      </InfoPanel>

      {readiness.blockers.length ? (
        <InfoPanel title="阻断项" count={readiness.blockers.length}>
          <ReadinessIssueList issues={readiness.blockers} tone="blocked" />
        </InfoPanel>
      ) : null}
      {readiness.warnings.length ? (
        <InfoPanel title="待复核项" count={readiness.warnings.length}>
          <ReadinessIssueList issues={readiness.warnings} tone="warning" />
        </InfoPanel>
      ) : null}
      {readiness.restrictionRisks.length ? (
        <InfoPanel title="销售受限/出口限制" count={readiness.restrictionRisks.length}>
          <ReadinessIssueList issues={readiness.restrictionRisks} tone="blocked" />
        </InfoPanel>
      ) : null}
      <InfoPanel title="素材处理" count={sourceRichContentDraftStatus(item) || null}>
        <div className="flex flex-wrap gap-2">
          {sourceAssets.map((asset) => (
            <Badge
              key={asset.label}
              variant="outline"
              className={asset.done ? 'border-blue-200 bg-blue-50 text-blue-700' : 'border-slate-200 bg-slate-50 text-slate-600'}
            >
              {asset.label}
            </Badge>
          ))}
        </div>
      </InfoPanel>
    </div>
  );
}
