'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ExternalLink,
  Image as ImageIcon,
  Languages,
  Loader2,
  Save,
  Trash2,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { OzonAttributeEditor } from '@/components/source-listing/ozon-attribute-editor';
import { SourceProductImage } from '@/components/source-listing/source-product-image';
import { useScopedSystemConfirmation } from '@/components/system-dialog-provider';
import { toast } from '@/components/ui/use-toast';
import { api } from '@/lib/api';
import { SourceAiMediaPanel } from '@/components/ai-media/source-ai-media-panel';
import {
  buildSaveSourceImagesRequest,
  confirmAiMediaInteractiveDraftDiscard,
  createMediaMutationLock,
  executeLockedMediaMutation,
  executeWithBusyState,
  isMediaMutationConflict,
  type RefreshAiMediaTarget,
  type RunMediaMutation,
  type SaveSourceImagesResult,
} from '@/components/ai-media/source-ai-media-state';
import { formatDate } from '@/lib/utils';
import {
  aiDraftConfidenceText,
  aiDraftListText,
  detailPriceText,
  extractionDiagnosticText,
  metadataArray,
  platformLabel,
  readinessBadgeClass,
  sameSourceImageSelection,
  selectedSkuText,
  sourceAiContentDrafts,
  sourceAttributes,
  sourceCategoryText,
  sourceDetailImageCount,
  sourceDetailPreviewImages,
  sourceDisplayTitle,
  sourceDisplayVariants,
  sourceFieldQualityClass,
  sourceFieldQualityLabel,
  sourceFieldQualityRows,
  sourceHasTranslation,
  sourceImageCount,
  sourceMainPreviewImage,
  sourcePackagingEvidence,
  sourcePackagingProfile,
  sourcePackagingReasonText,
  sourcePackagingRows,
  sourcePreviewImages,
  sourcePriceModelText,
  sourcePublishPreviewImages,
  sourceReadinessBadges,
  sourceRejectedAssetCount,
  sourceRichContentDraftSummary,
  sourceStandardAttributeModel,
  sourceStandardBrandText,
  sourceStandardGenderSeasonText,
  sourceStandardListText,
  sourceStandardPackageText,
  sourceTranslatedDescriptionText,
  sourceTranslatedTitleText,
  sourceVariantKey,
  sourceVariantLabel,
  sourceVariants,
  sourceVideoEffectiveStatus,
  sourceVideoMaterialRows,
  sourceVideoStatusClass,
  sourceVideoStatusLabel,
  sourceVideoTransferEntryFor,
  sourceVideoTransferSummary,
  sourceWorkflowVariantKey,
  variantCount,
} from './source-collect-helpers';
import {
  detailSections,
  SOURCE_PUBLISH_SHOP_STORAGE_KEY,
  type DetailSection,
  type SourceCollectItem,
} from './source-collect-types';
import { SourceListingCheckSection } from './source-listing-check-section';
import {
  ImageStatusList,
  InfoPanel,
  KeyValue,
  MetricBlock,
  SourceImageGrid,
} from './source-ui-primitives';

export function SourceDetailContent({
  item,
  activeSection,
  onSectionChange,
  onItemUpdate,
  onRefreshItem,
  aiMediaInteractiveDraftDirty,
  onAiMediaInteractiveDraftDirtyChange,
  onDiscardAiMediaInteractiveDraft,
}: {
  item: SourceCollectItem;
  activeSection: DetailSection;
  onSectionChange: (section: DetailSection) => void;
  onItemUpdate: (item: SourceCollectItem) => void;
  onRefreshItem: RefreshAiMediaTarget;
  aiMediaInteractiveDraftDirty: boolean;
  onAiMediaInteractiveDraftDirtyChange: (dirty: boolean, discard?: () => void) => void;
  onDiscardAiMediaInteractiveDraft: () => void;
}) {
  const confirmSectionDiscard = useScopedSystemConfirmation(JSON.stringify([item.id, item.updatedAt, activeSection]));
  async function selectSection(section: DetailSection) {
    if (section === activeSection) return;
    if (!await confirmAiMediaInteractiveDraftDiscard(aiMediaInteractiveDraftDirty, (message) => confirmSectionDiscard({
      message, confirmText: '放弃修改', tone: 'destructive',
    }))) return;
    onDiscardAiMediaInteractiveDraft();
    onSectionChange(section);
  }

  return (
    <div className="space-y-4 text-sm">
      <div className="flex gap-4">
        <div className="h-24 w-24 shrink-0 overflow-hidden rounded-md border bg-muted">
          {sourceMainPreviewImage(item) ? (
            <SourceProductImage src={sourceMainPreviewImage(item)} alt="" className="h-full w-full object-cover" />
          ) : (
            <div className="flex h-full w-full items-center justify-center text-muted-foreground">
              <ImageIcon className="h-7 w-7" />
            </div>
          )}
        </div>
        <div className="min-w-0 flex-1">
          <div className="text-base font-medium leading-snug">{sourceDisplayTitle(item)}</div>
          <div className="mt-1 text-xs text-muted-foreground">{item.sourceProductId || item.sku || item.id}</div>
          <div className="mt-3 flex flex-wrap gap-1.5">
            {sourceReadinessBadges(item).map((badge) => (
              <Badge
                key={badge.label}
                variant="outline"
                title={badge.title}
                className={`h-6 rounded-full px-2 text-[11px] font-medium ${readinessBadgeClass(badge.tone)}`}
              >
                {badge.label}
              </Badge>
            ))}
          </div>
        </div>
      </div>

      <div className="flex flex-wrap gap-2 border-b pb-2">
        {detailSections.map((section) => (
          <Button
            key={section.key}
            type="button"
            variant={activeSection === section.key ? 'default' : 'ghost'}
            size="sm"
            onClick={() => selectSection(section.key)}
          >
            {section.label}
          </Button>
        ))}
      </div>

      {activeSection === 'overview' ? <SourceOverviewSection item={item} /> : null}
      {activeSection === 'sku' ? <SourceSkuSection item={item} onItemUpdate={onItemUpdate} /> : null}
      {activeSection === 'attributes' ? <SourceAttributesSection item={item} /> : null}
      {activeSection === 'images' ? (
        <SourceImagesSection
          item={item}
          onItemUpdate={onItemUpdate}
          onRefreshItem={onRefreshItem}
          onAiMediaInteractiveDraftDirtyChange={onAiMediaInteractiveDraftDirtyChange}
        />
      ) : null}
      {activeSection === 'translation' ? <SourceTranslationSection item={item} onItemUpdate={onItemUpdate} /> : null}
      {activeSection === 'listing' ? <SourceListingCheckSection item={item} onItemUpdate={onItemUpdate} /> : null}
    </div>
  );
}

function SourceOverviewSection({ item }: { item: SourceCollectItem }) {
  const packagingEvidence = sourcePackagingEvidence(item);
  return (
    <div className="space-y-4">
      <div className="grid gap-3 md:grid-cols-4 xl:grid-cols-8">
        <MetricBlock label="平台" value={platformLabel(item.sourcePlatform)} />
        <MetricBlock label="采购价" value={detailPriceText(item)} />
        <MetricBlock label="价格来源" value={sourcePriceModelText(item)} />
        <MetricBlock label="SKU" value={String(variantCount(item))} />
        <MetricBlock label="主图" value={`${sourcePreviewImages(item).length}/${sourceImageCount(item)}`} />
        <MetricBlock label="详情图" value={`${sourceDetailPreviewImages(item).length}/${sourceDetailImageCount(item)}`} />
        <MetricBlock label="包装" value={packagingEvidence.metric} />
        <MetricBlock label="过滤图片" value={String(sourceRejectedAssetCount(item))} />
      </div>
      <InfoPanel title="采集诊断" count={null}>
        <div className="space-y-1 text-muted-foreground">
          <div>{extractionDiagnosticText(item) || '暂无诊断信息'}</div>
          <div>视频转存 {sourceVideoTransferSummary(item)}</div>
        </div>
      </InfoPanel>
      <InfoPanel title="字段级采集质量" count={null}>
        <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-3">
          {sourceFieldQualityRows(item).map((row) => (
            <div key={row.label} className="rounded border bg-muted/30 px-3 py-2 text-xs">
              <div className="mb-1 flex items-center justify-between gap-2">
                <span className="font-medium">{row.label}</span>
                <Badge variant="outline" className={sourceFieldQualityClass(row.status)}>{sourceFieldQualityLabel(row.status)}</Badge>
              </div>
              <div className="break-words text-muted-foreground">{row.evidence}</div>
            </div>
          ))}
        </div>
      </InfoPanel>
      <InfoPanel title="来源信息" count={null}>
        <div className="grid gap-2 md:grid-cols-2">
          <KeyValue label="商品ID" value={item.sourceProductId || item.sku || item.id} />
          <KeyValue label="采集时间" value={formatDate(item.createdAt)} />
          <KeyValue label="类目" value={sourceCategoryText(item) || '-'} />
          <KeyValue label="已选 SKU" value={selectedSkuText(item) || '-'} />
          <KeyValue label="原始富内容" value={sourceRichContentDraftSummary(item) || '-'} />
        </div>
      </InfoPanel>
    </div>
  );
}

function packagingRowTitle(row: Record<string, unknown>, index: number): string {
  return [row.color, row.size].map((value) => String(value || '').trim()).filter(Boolean).join(' / ') || `包装 ${index + 1}`;
}

function packagingRowMeta(row: Record<string, unknown>): string {
  const length = Number(row.lengthMm);
  const width = Number(row.widthMm);
  const height = Number(row.heightMm);
  const volume = Number(row.volumeCm3);
  const weight = Number(row.weightG);
  return [
    Number.isFinite(length) && Number.isFinite(width) && Number.isFinite(height) && length > 0 && width > 0 && height > 0
      ? `${length} x ${width} x ${height} mm`
      : '',
    Number.isFinite(volume) && volume > 0 ? `${volume} cm3` : '',
    Number.isFinite(weight) && weight > 0 ? `${weight} g` : '',
  ].filter(Boolean).join(' · ');
}

function SourceSkuSection({ item, onItemUpdate }: { item: SourceCollectItem; onItemUpdate: (item: SourceCollectItem) => void }) {
  const variants = sourceDisplayVariants(item);
  const packagingRows = sourcePackagingRows(item);
  const packagingProfile = sourcePackagingProfile(item);
  const packagingReason = sourcePackagingReasonText(item);
  const standard = sourceStandardAttributeModel(item);
  const packageSummary = sourceStandardPackageText(standard);
  const packagingCount = packagingRows.length || (packageSummary !== '-' ? 1 : 0);
  const [deletingVariantSku, setDeletingVariantSku] = useState('');
  const [pendingDeleteVariant, setPendingDeleteVariant] = useState<{
    variant: Record<string, unknown>;
    index: number;
    sku: string;
    label: string;
  } | null>(null);

  function handleDeleteSourceVariant(variant: Record<string, unknown>, index: number) {
    const sku = sourceVariantKey(variant, index);
    if (!sku || sku === String(index)) {
      toast({ title: '该 SKU 缺少可删除标识', variant: 'destructive' });
      return;
    }
    setPendingDeleteVariant({ variant, index, sku, label: sourceVariantLabel(variant, index) });
  }

  async function confirmDeleteSourceVariant() {
    if (!pendingDeleteVariant) return;
    const { sku } = pendingDeleteVariant;
    setDeletingVariantSku(sku);
    try {
      const res = await api.delete<{ count: number }>(`/api/collect/${item.id}/variants/${encodeURIComponent(sku)}`);
      if (res.code !== 1) throw new Error(res.msg || '删除SKU失败');
      const nextVariants = sourceVariants(item).filter((entry, entryIndex) => sourceVariantKey(entry, entryIndex) !== sku);
      onItemUpdate({ ...item, variants: nextVariants.length ? nextVariants : null });
      setPendingDeleteVariant(null);
      toast({ title: res.msg || '已删除SKU' });
    } catch (error) {
      toast({ title: error instanceof Error ? error.message : '删除SKU失败', variant: 'destructive' });
    } finally {
      setDeletingVariantSku('');
    }
  }

  return (
    <div className="space-y-3">
      <InfoPanel title="SKU / 变体" count={variants.length}>
        {variants.length ? (
          <div className="grid gap-2 md:grid-cols-2">
            {variants.slice(0, 80).map((variant, index) => (
              <div key={index} className="rounded border bg-muted/30 px-3 py-2 text-xs">
                <div className="flex items-start gap-2">
                  <div className="min-w-0 flex-1 break-words">{sourceVariantLabel(variant, index)}</div>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="h-7 w-7 shrink-0 p-0 text-muted-foreground hover:text-destructive"
                    onClick={() => handleDeleteSourceVariant(variant, index)}
                    disabled={deletingVariantSku === sourceVariantKey(variant, index)}
                    title="删除SKU"
                    aria-label="删除SKU"
                  >
                    {deletingVariantSku === sourceVariantKey(variant, index)
                      ? <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      : <Trash2 className="h-3.5 w-3.5" />}
                  </Button>
                </div>
                <div className="mt-1 flex gap-3 text-muted-foreground">
                  {variant.price != null ? <span>¥{String(variant.price)}</span> : null}
                  {variant.stock != null ? <span>库存 {String(variant.stock)}</span> : null}
                  {variant.skuId ? <span>{String(variant.skuId)}</span> : null}
                </div>
              </div>
            ))}
          </div>
        ) : <div className="text-muted-foreground">未采集到 SKU 变体</div>}
      </InfoPanel>

      <InfoPanel title="包装信息" count={packagingCount}>
        {packagingReason ? (
          <div className="mb-2 rounded border bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
            <span className="text-foreground">{packagingReason}</span>
            {packagingProfile.reasonCode || packagingProfile.reason ? (
              <span> · {String(packagingProfile.reasonCode || packagingProfile.reason)}</span>
            ) : null}
          </div>
        ) : null}
        {packagingRows.length ? (
          <div className="grid gap-2 md:grid-cols-2">
            {packagingRows.slice(0, 80).map((row, index) => (
              <div key={index} className="rounded border bg-muted/30 px-3 py-2 text-xs">
                <div className="break-words">{packagingRowTitle(row, index)}</div>
                <div className="mt-1 text-muted-foreground">{packagingRowMeta(row) || '未采集到件重尺'}</div>
              </div>
            ))}
          </div>
        ) : packageSummary !== '-' ? (
          <div className="grid gap-2 md:grid-cols-2">
            <div className="rounded border bg-muted/30 px-3 py-2 text-xs">
              <div className="break-words">通用件重尺</div>
              <div className="mt-1 text-muted-foreground">{packageSummary}</div>
            </div>
          </div>
        ) : <div className="text-muted-foreground">未采集到包装信息</div>}
      </InfoPanel>

      <Dialog
        open={!!pendingDeleteVariant}
        onOpenChange={(open) => {
          if (!open && !deletingVariantSku) setPendingDeleteVariant(null);
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>删除SKU</DialogTitle>
            <DialogDescription className="sr-only">
              确认从当前来源商品草稿中删除所选 SKU。
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2 text-sm">
            <p>确认删除「{pendingDeleteVariant?.label || '该 SKU'}」？</p>
            <p className="text-muted-foreground">删除后发布到 Ozon 时不会包含这个 SKU。</p>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setPendingDeleteVariant(null)} disabled={!!deletingVariantSku}>
              取消
            </Button>
            <Button type="button" variant="destructive" onClick={confirmDeleteSourceVariant} disabled={!!deletingVariantSku}>
              {deletingVariantSku ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
              删除SKU
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function SourceAttributesSection({ item }: { item: SourceCollectItem }) {
  const attrs = sourceAttributes(item);
  const standard = sourceStandardAttributeModel(item);
  const selectedSkuKeys = sourceDisplayVariants(item).map((variant, index) => sourceWorkflowVariantKey(variant, index));
  const workflowSkuKeys = selectedSkuKeys.length
    ? [...new Set(selectedSkuKeys)].sort()
    : [item.sku || item.sourceProductId || item.id];
  return (
    <div className="space-y-3">
      <OzonAttributeEditor
        itemId={item.id}
        selectedSkuKeys={workflowSkuKeys}
        shopStorageKey={SOURCE_PUBLISH_SHOP_STORAGE_KEY}
      />
      <InfoPanel title="来源标准属性" count={standard.missingForOzon.length ? `缺口 ${standard.missingForOzon.length}` : '已归一'}>
        <div className="grid gap-2 md:grid-cols-2">
          <KeyValue label="品牌/无品牌" value={sourceStandardBrandText(standard)} />
          <KeyValue label="颜色" value={sourceStandardListText(standard.colors)} />
          <KeyValue label="尺码" value={sourceStandardListText(standard.sizes)} />
          <KeyValue label="材质/成分" value={sourceStandardListText(standard.materials)} />
          <KeyValue label="性别/季节" value={sourceStandardGenderSeasonText(standard)} />
          <KeyValue label="重量/尺寸" value={sourceStandardPackageText(standard)} />
          <KeyValue label="类目提示" value={sourceStandardListText(standard.categoryHints)} />
          <KeyValue label="Ozon缺口" value={sourceStandardListText(standard.missingForOzon)} />
        </div>
      </InfoPanel>
      <InfoPanel title="来源原始属性" count={attrs.length}>
        {attrs.length ? (
          <div className="grid gap-2 md:grid-cols-2">
            {attrs.map((attr, index) => (
              <div key={index} className="rounded border bg-muted/30 px-3 py-2 text-xs">
                <span className="text-muted-foreground">{String(attr.name || attr.key || '-')}：</span>
                {String(attr.value || attr.attrValue || attr.text || '-')}
              </div>
            ))}
          </div>
        ) : <div className="text-muted-foreground">未采集到商品属性</div>}
      </InfoPanel>
    </div>
  );
}

function SourceImagesSection({
  item,
  onItemUpdate,
  onRefreshItem,
  onAiMediaInteractiveDraftDirtyChange,
}: {
  item: SourceCollectItem;
  onItemUpdate: (item: SourceCollectItem) => void;
  onRefreshItem: RefreshAiMediaTarget;
  onAiMediaInteractiveDraftDirtyChange: (dirty: boolean, discard?: () => void) => void;
}) {
  const sourceImages = sourcePreviewImages(item);
  const [images, setImages] = useState<string[]>(() => sourcePublishPreviewImages(item));
  const [detailImages, setDetailImages] = useState<string[]>(() => sourceDetailPreviewImages(item));
  const [saving, setSaving] = useState(false);
  const [mediaMutationBusy, setMediaMutationBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const mediaMutationLockRef = useRef(createMediaMutationLock());
  const runMediaMutation = useCallback<RunMediaMutation>(
    (action) => executeLockedMediaMutation(mediaMutationLockRef.current, setMediaMutationBusy, action),
    [],
  );
  const edited = metadataArray(item, 'editedImages').concat(metadataArray(item, 'processedImages'));
  const videos = sourceVideoMaterialRows(item);
  const mediaDraftDirty = !sameSourceImageSelection(images, sourcePublishPreviewImages(item))
    || !sameSourceImageSelection(detailImages, sourceDetailPreviewImages(item));
  const selectedSkuKeys = sourceDisplayVariants(item).map((variant, index) => sourceWorkflowVariantKey(variant, index));
  const planningSkuKeys = [...new Set(selectedSkuKeys.filter(Boolean))].sort();

  useEffect(() => {
    setImages(sourcePublishPreviewImages(item));
    setDetailImages(sourceDetailPreviewImages(item));
    setMessage('');
    setError('');
  }, [item.id, item.images, item.metadata]);

  async function saveFilteredImages() {
    if (saving || mediaMutationBusy) return;
    setMessage('');
    setError('');
    let request;
    try {
      request = buildSaveSourceImagesRequest({
        id: item.id,
        images,
        sourceDetailImages: detailImages,
        expectedUpdatedAt: item.updatedAt,
      });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : '图片筛选参数无效');
      return;
    }
    await executeWithBusyState(setSaving, async () => {
      try {
        const execution = await runMediaMutation(() => api.post<SaveSourceImagesResult>('/api/collect/save-customization', request));
        if (!execution.started) {
          setError('图片正在处理中，请等待当前操作完成后重试');
          return;
        }
        const res = execution.value!;
        if (res.code === 1 && res.data) {
          onItemUpdate({
            ...item,
            updatedAt: res.data.updatedAt,
            images: res.data.images,
            metadata: res.data.metadata,
          });
          setMessage('已保存图片筛选，发布时会使用保留的图片');
        } else if (isMediaMutationConflict(res)) {
          setError('商品图片已被其他操作更新，已刷新最新内容，请重新确认');
          await onRefreshItem();
        } else {
          setError(res.msg || '保存图片筛选失败');
        }
      } catch (caught) {
        setError(caught instanceof Error ? caught.message : '保存图片筛选失败');
      }
    });
  }

  return (
    <div className="space-y-3">
      <InfoPanel title="采集主图（来源证据）" count={`${sourceImages.length} / ${sourceImageCount(item)}`}>
        <SourceImageGrid images={sourceImages} empty="未采集到可预览商品图片" limit={32} />
      </InfoPanel>
      <InfoPanel title="发布图片" count={images.length}>
        <SourceImageGrid
          images={images}
          empty="暂无可发布商品图片"
          limit={32}
          onRemove={saving || mediaMutationBusy ? undefined : (image) => setImages((current) => {
            const next = current.filter((entry) => entry !== image);
            setError(next.length ? '' : '至少保留一张发布图片');
            return next;
          })}
        />
      </InfoPanel>
      <InfoPanel title="详情图原始素材" count={`${detailImages.length} / ${sourceDetailImageCount(item)}`}>
        <SourceImageGrid
          images={detailImages}
          empty="未采集到详情图原始素材"
          limit={50}
          onRemove={saving || mediaMutationBusy
            ? undefined
            : (image) => setDetailImages((current) => current.filter((entry) => entry !== image))}
        />
      </InfoPanel>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" size="sm" variant="outline" onClick={saveFilteredImages} disabled={saving || mediaMutationBusy || images.length === 0}>
          {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}
          保存图片筛选
        </Button>
        {message ? <span className="text-xs text-emerald-700">{message}</span> : null}
        {error ? <span className="text-xs text-destructive">{error}</span> : null}
      </div>
      <InfoPanel title="改图结果" count={edited.length}>
        <ImageStatusList images={edited} empty="暂无改图结果" />
      </InfoPanel>
      <InfoPanel title="视频素材" count={videos.length ? `已采集源视频 ${videos.length}` : '无视频'}>
        <div className="space-y-3">
          <div className="text-xs text-muted-foreground">发布时上传Ozon视频：在上架检查选择目标店铺后，系统会用该店铺登录态上传到 Ozon CDN 并生成视频属性。</div>
          <SourceVideoList videos={videos} transferEntries={[]} empty="未采集到视频素材" />
        </div>
      </InfoPanel>
      <SourceAiMediaPanel
        target={{ type: 'collect', id: item.id, label: item.title, updatedAt: item.updatedAt }}
        selectedSkuKeys={planningSkuKeys}
        mediaDraftDirty={mediaDraftDirty}
        mediaMutationBusy={mediaMutationBusy}
        runMediaMutation={runMediaMutation}
        onConflictRefresh={onRefreshItem}
        onMaskDraftDirtyChange={onAiMediaInteractiveDraftDirtyChange}
        onApplied={({ images: nextImages, editedImages, targetUpdatedAt }) => onItemUpdate({
          ...item,
          updatedAt: targetUpdatedAt,
          images: nextImages,
          metadata: {
            ...(item.metadata || {}),
            watermarkedImages: nextImages,
            editedImages,
          },
        })}
      />
    </div>
  );
}

function SourceVideoList({
  videos,
  transferEntries,
  empty,
}: {
  videos: Array<Record<string, unknown>>;
  transferEntries: Array<Record<string, unknown>>;
  empty: string;
}) {
  if (!videos.length) return <div className="text-muted-foreground">{empty}</div>;
  return (
    <div className="space-y-2">
      {videos.map((video, index) => {
        const url = String(video.url || '').trim();
        const originalUrl = String(video.originalUrl || '').trim();
        const transferEntry = sourceVideoTransferEntryFor(video, transferEntries);
        const entryStatus = String(transferEntry?.status || '').trim();
        const entryReason = String(transferEntry?.reason || '').trim();
        const entryMessage = String(transferEntry?.message || '').trim();
        const status = String(video.transferStatus || video.status || entryStatus || '').trim();
        const reason = String(video.transferReason || video.reason || entryReason || '').trim();
        const effectiveStatus = sourceVideoEffectiveStatus(status, reason, entryMessage);
        const reasonLabel = effectiveStatus !== status ? effectiveStatus : reason;
        return (
          <div key={`${url || originalUrl || index}`} className="rounded border bg-muted/30 px-3 py-2 text-xs">
            <div className="mb-1 flex flex-wrap items-center gap-2">
              <Badge variant="outline" className={sourceVideoStatusClass(effectiveStatus)}>
                {sourceVideoStatusLabel(effectiveStatus)}
              </Badge>
              {video.title ? <span className="font-medium">{String(video.title)}</span> : null}
            </div>
            <div className="space-y-1 text-muted-foreground">
              {url ? (
                <button
                  type="button"
                  className="flex max-w-full items-center gap-1 break-all text-left text-primary hover:underline"
                  onClick={() => window.open(url, '_blank')}
                >
                  <ExternalLink className="h-3 w-3 shrink-0" />
                  {url}
                </button>
              ) : null}
              {originalUrl && originalUrl !== url ? <div className="break-all">原始视频 {originalUrl}</div> : null}
              {reasonLabel && reasonLabel !== status ? <div>原因 {sourceVideoStatusLabel(reasonLabel)}</div> : null}
              {entryMessage ? <div>诊断 {entryMessage}</div> : null}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function SourceTranslationSection({ item, onItemUpdate }: { item: SourceCollectItem; onItemUpdate: (item: SourceCollectItem) => void }) {
  const richDraftSummary = sourceRichContentDraftSummary(item);
  const drafts = sourceAiContentDrafts(item);
  const [generating, setGenerating] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  async function generateDrafts() {
    if (generating) return;
    setGenerating(true);
    setMessage('');
    setError('');
    const res = await api.post<{ item: SourceCollectItem; limit?: { used: number; remaining: number; limit: number } }>(`/api/collect/${item.id}/ai-content-draft`, {
      fields: ['title', 'description'],
    });
    if (res.code === 1 && res.data?.item) {
      onItemUpdate(res.data.item);
      const limit = res.data.limit;
      setMessage(limit ? `已生成草稿，今日剩余额度 ${limit.remaining}/${limit.limit}` : '已生成草稿');
    } else {
      setError(res.msg || 'AI 商品内容草稿生成失败');
    }
    setGenerating(false);
  }

  return (
    <div className="space-y-3">
      <InfoPanel title="俄语本地化" count={sourceHasTranslation(item) ? '已生成' : '待生成'}>
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" size="sm" onClick={generateDrafts} disabled={generating}>
              {generating ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Languages className="mr-2 h-4 w-4" />}
              生成Ozon文案草稿
            </Button>
            {message ? <span className="text-xs text-emerald-700">{message}</span> : null}
            {error ? <span className="text-xs text-destructive">{error}</span> : null}
          </div>
          <div className="grid gap-2">
            <KeyValue label="中文标题" value={sourceDisplayTitle(item)} />
            <KeyValue label="俄文标题" value={sourceTranslatedTitleText(item) || '-'} />
            <KeyValue label="俄文描述" value={sourceTranslatedDescriptionText(item) || '-'} />
            <KeyValue label="AI 标题草稿" value={drafts.title?.text || '-'} />
            <KeyValue label="AI 描述草稿" value={drafts.description?.text || '-'} />
            <KeyValue label="AI 卖点" value={aiDraftListText(drafts, 'bulletPoints') || '-'} />
            <KeyValue label="AI 搜索标签" value={aiDraftListText(drafts, 'searchTags') || '-'} />
            <KeyValue label="AI 风险提示" value={aiDraftListText(drafts, 'warnings') || '-'} />
            <KeyValue label="AI 置信度" value={aiDraftConfidenceText(drafts) || '-'} />
            <KeyValue label="AI 草稿来源" value={[drafts.title?.source, drafts.title?.model].filter(Boolean).join(' / ') || '-'} />
          </div>
        </div>
      </InfoPanel>
      <InfoPanel title="原始富内容待处理" count={richDraftSummary || '未采集'}>
        <div className="grid gap-2">
          <KeyValue label="原始富内容" value={richDraftSummary || '-'} />
          <KeyValue label="详情图原始素材" value={`${sourceDetailPreviewImages(item).length} / ${sourceDetailImageCount(item)}`} />
        </div>
      </InfoPanel>
    </div>
  );
}
