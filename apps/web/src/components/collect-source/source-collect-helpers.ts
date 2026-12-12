import { evaluateSourceListingReadiness, sourceListingStatusLabel } from '@/lib/source-listing-readiness';
import { normalizeSourceStandardAttributes } from 'shared/source-standard-attributes';
import {
  SOURCE_CJK_TEXT_RE,
  SOURCE_CYRILLIC_TEXT_RE,
  sourceListingStatusLegend,
  type AiContentDraft,
  type BadgeTone,
  type PackageFormState,
  type PlatformFilter,
  type ReadinessBadge,
  type SourceCollectItem,
  type SourceOzonCategoryCandidate,
  type SourceStandardModel,
} from './source-collect-types';

export function listingWorkflowIdentityKey(itemId: string, shopId: string, skuIdentity: string): string {
  return JSON.stringify([itemId, shopId, skuIdentity]);
}

export function listingWorkflowStageLabel(value: string): string {
  return ({
    CATEGORY_REVIEW: '类目复核',
    ATTRIBUTE_REVIEW: '属性复核',
    CONTENT_REVIEW: '文案复核',
    MEDIA_REVIEW: '图片复核',
    PRICING_REVIEW: '定价复核',
    VALIDATION: '发布校验',
    READY_TO_PUBLISH: '可发布',
    PUBLISH_INTENT_RECORDED: '已冻结发布意图',
    PUBLISHED: '已发布',
  } as Record<string, string>)[value] || value;
}

export function listingWorkflowRunStateLabel(value: string): string {
  return ({
    ACTIVE: '进行中',
    PAUSED: '已暂停',
    CANCELLED: '已取消',
    RETRYABLE_FAILURE: '可重试失败',
    PERMANENT_FAILURE: '永久失败',
    MANUAL_REVIEW: '人工复核',
  } as Record<string, string>)[value] || value;
}

export function listingWorkflowValidationLabel(value: string): string {
  return ({ NOT_RUN: '未校验', STALE: '校验已过期', VALID: '校验通过', INVALID: '校验未通过' } as Record<string, string>)[value] || value;
}

export function normalizePlatform(value: unknown): PlatformFilter | 'other' {
  const text = String(value || '').trim().toLowerCase();
  if (text.includes('1688')) return '1688';
  if (text.includes('pdd') || text.includes('pinduoduo') || text.includes('yangkeduo')) return 'pdd';
  if (text.includes('tmall') || text.includes('天猫')) return 'tmall';
  if (text.includes('xianyu') || text.includes('goofish') || text.includes('闲鱼')) return 'xianyu';
  if (text.includes('taobao') || text.includes('淘宝')) return 'taobao';
  return 'other';
}

export function platformLabel(value: unknown): string {
  const platform = normalizePlatform(value);
  if (platform === 'pdd') return 'PDD';
  if (platform === 'taobao') return '淘宝';
  if (platform === 'tmall') return '天猫';
  if (platform === 'xianyu') return '闲鱼';
  if (platform === '1688') return '1688';
  return String(value || '货源');
}

export function sourceVideoCount(item: SourceCollectItem): number {
  const videos = item.metadata?.sourceVideos;
  return Array.isArray(videos) ? videos.length : 0;
}

export function sourceVideoRows(item: SourceCollectItem): Array<Record<string, unknown>> {
  return sourceMetadataArray(item, 'sourceVideos')
    .filter((entry): entry is Record<string, unknown> => !!entry && typeof entry === 'object' && !Array.isArray(entry));
}

export function sourceVideoMaterialRows(item: SourceCollectItem): Array<Record<string, unknown>> {
  return sourceVideoRows(item).map((row) => {
    const url = String(row.originalUrl || row.url || '').trim();
    const coverUrl = String(row.coverUrl || row.cover || row.poster || row.preview || row.thumbnail || '').trim();
    const title = String(row.title || row.name || row.caption || '').trim();
    return {
      ...(url ? { url } : {}),
      ...(coverUrl ? { coverUrl } : {}),
      ...(title ? { title } : {}),
      transferStatus: 'collected',
      transferReason: 'publish_time_ozon_upload',
    };
  }).filter((row) => String(row.url || '').trim());
}

export function sourceVideoTransferEntries(item: SourceCollectItem): Array<Record<string, unknown>> {
  const transfer = sourceRecord(item.metadata?.sourceVideoTransfer);
  const entries = transfer.entries;
  return Array.isArray(entries)
    ? entries.filter((entry): entry is Record<string, unknown> => !!entry && typeof entry === 'object' && !Array.isArray(entry))
    : [];
}

export function sourceVideoStatusLabel(value: unknown): string {
  const status = String(value || '').trim();
  if (status === 'collected') return '已采集源视频';
  if (status === 'publish_time_ozon_upload') return '发布时上传Ozon视频';
  if (status === 'uploaded') return '已转存';
  if (status === 'ozon_cdn_ready') return 'Ozon视频可自动绑定';
  if (status === 'playlist_unsupported') return 'm3u8暂不支持';
  if (status === 'blocked') return '防盗链/不可直连';
  if (status === 'not_video') return '非视频响应';
  if (status === 'too_large') return '视频过大';
  if (status === 'download_timeout') return '源站下载超时';
  if (status === 'failed' || status === 'transfer_failed') return '转存失败';
  if (status === 'skipped') return '未转存';
  return status || '待诊断';
}

export function sourceVideoEffectiveStatus(statusValue: unknown, reasonValue: unknown, messageValue: unknown): string {
  const status = String(statusValue || '').trim();
  const reason = String(reasonValue || '').trim();
  const message = String(messageValue || '').trim();
  if (status === 'download_timeout' || reason === 'download_timeout' || /timeout|timed out|aborted|超时/i.test(message)) {
    return 'download_timeout';
  }
  return status || reason;
}

export function sourceVideoStatusClass(value: unknown): string {
  const status = String(value || '').trim();
  if (status === 'collected' || status === 'publish_time_ozon_upload') return 'border-blue-200 bg-blue-50 text-blue-700';
  if (status === 'uploaded' || status === 'ozon_cdn_ready') return 'border-emerald-200 bg-emerald-50 text-emerald-700';
  if (status === 'blocked' || status === 'playlist_unsupported' || status === 'failed' || status === 'transfer_failed' || status === 'download_timeout') return 'border-amber-200 bg-amber-50 text-amber-700';
  return 'border-slate-200 bg-slate-50 text-slate-600';
}

export function sourceVideoTransferSummary(item: SourceCollectItem): string {
  const transfer = sourceRecord(item.metadata?.sourceVideoTransfer);
  const entries = sourceVideoTransferEntries(item);
  if (!Object.keys(transfer).length && !entries.length) return sourceVideoCount(item) ? '待诊断' : '无视频';
  const transferred = Number(transfer.transferred || 0);
  const skipped = Number(transfer.skipped || 0);
  const failed = Array.isArray(transfer.errors) ? transfer.errors.length : 0;
  const ozonReady = entries.filter((entry) => String(entry.status || '') === 'ozon_cdn_ready').length;
  return [
    transferred ? `已转存 ${transferred}` : '',
    ozonReady ? `Ozon视频可自动绑定 ${ozonReady}` : '',
    skipped ? `未转存 ${skipped}` : '',
    failed ? `失败 ${failed}` : '',
  ].filter(Boolean).join(' / ') || '待诊断';
}

export function sourceVideoTransferEntryFor(video: Record<string, unknown>, entries: Array<Record<string, unknown>>): Record<string, unknown> | null {
  const keys = new Set([
    String(video.url || '').trim(),
    String(video.originalUrl || '').trim(),
  ].filter(Boolean));
  return entries.find((entry) => {
    const url = String(entry.url || '').trim();
    const originalUrl = String(entry.originalUrl || '').trim();
    return (url && keys.has(url)) || (originalUrl && keys.has(originalUrl));
  }) || null;
}

export function sourceMetadataArray(item: SourceCollectItem, key: string): unknown[] {
  const value = item.metadata?.[key];
  return Array.isArray(value) ? value : [];
}

export function sourceImageCount(item: SourceCollectItem): number {
  const sourceMainImages = sourceMetadataArray(item, 'sourceMainImages');
  return sourceMainImages.length || (Array.isArray(item.images) ? item.images.length : 0);
}

export function isPreviewableSourceImage(value: unknown): boolean {
  const url = String(value || '').trim();
  if (!/^https?:\/\//i.test(url)) return false;
  const lower = url.toLowerCase();
  if (/\.(svg)(?:[?#]|$)/i.test(lower)) return false;
  if (/(logo|icon|avatar|badge|coupon|qrcode|qr-code|play_btn|playbtn|operate|operation|\/cms\/|55-tps|-tps-|2-tps|gg_dtc|160-160|44-45|24-24|16-16)/i.test(lower)) return false;
  if (/[-_/]rate(?:[._/-]|$)/i.test(lower)) return false;
  if (/imgextra\/i\d\/600000\d+\/.*(?:-tps-|gg_dtc|160-160|44-45|24-24|16-16)/i.test(lower)) return false;
  const sizeMatch = lower.match(/(?:[-_/])(\d{1,4})[-x](\d{1,4})(?:[._/-]|$)/);
  if (sizeMatch && (Number(sizeMatch[1]) < 220 || Number(sizeMatch[2]) < 220)) return false;
  return true;
}

export function sourcePreviewImages(item: SourceCollectItem): string[] {
  const sourceMainImages = sourcePreviewableImageList(sourceMetadataArray(item, 'sourceMainImages'));
  if (sourceMainImages.length) return sourceMainImages;
  return sourcePreviewableImageList(Array.isArray(item.images) ? item.images : []);
}

export function sourceManagedImageList(values: unknown[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  values.forEach((value) => {
    const url = String(value || '').trim();
    if (!url || seen.has(url)) return;
    if (!/^\/(?:uploads|watermarked)\//i.test(url) && !isPreviewableSourceImage(url)) return;
    seen.add(url);
    out.push(url);
  });
  return out;
}

export function sameSourceImageSelection(left: string[], right: string[]) {
  return left.length === right.length && left.every((value, index) => value === right[index]);
}

export function sourcePublishPreviewImages(item: SourceCollectItem): string[] {
  const publishImages = sourceManagedImageList(sourceMetadataArray(item, 'watermarkedImages'));
  if (publishImages.length) return publishImages;
  return sourceManagedImageList(Array.isArray(item.images) ? item.images : []);
}

export function sourceMainPreviewImage(item: SourceCollectItem): string {
  return sourcePreviewImages(item)[0] || '';
}

export function sourcePreviewableImageList(values: unknown[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  values.forEach((value) => {
    const url = String(value || '').trim();
    if (!url || seen.has(url) || !isPreviewableSourceImage(url)) return;
    seen.add(url);
    out.push(url);
  });
  return out;
}

export function sourceDetailImageCount(item: SourceCollectItem): number {
  return sourceMetadataArray(item, 'sourceDetailImages').length;
}

export function sourceDetailPreviewImages(item: SourceCollectItem): string[] {
  return sourcePreviewableImageList(sourceMetadataArray(item, 'sourceDetailImages'));
}

export function sourcePackagingRows(item: SourceCollectItem): Array<Record<string, unknown>> {
  return sourceMetadataArray(item, 'sourcePackagingRows')
    .filter((entry): entry is Record<string, unknown> => !!entry && typeof entry === 'object' && !Array.isArray(entry));
}

export function sourceRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

export function sourceProductProfile(item: SourceCollectItem): Record<string, unknown> {
  return sourceRecord(item.metadata?.sourceProductProfile);
}

export function sourcePackagingProfile(item: SourceCollectItem): Record<string, unknown> {
  const profilePackaging = sourceRecord(sourceProductProfile(item).packaging);
  if (Object.keys(profilePackaging).length) return profilePackaging;
  const diagnostics = sourceRecord(item.metadata?.extractionDiagnostics);
  const diagnosticPackaging = sourceRecord(diagnostics.packaging);
  if (Object.keys(diagnosticPackaging).length) return diagnosticPackaging;
  return {};
}

export function sourcePackagingReasonText(item: SourceCollectItem): string {
  const packaging = sourcePackagingProfile(item);
  const explicit = String(packaging.reasonLabel || packaging.message || '').trim();
  if (explicit) return explicit;
  const reasonCode = String(packaging.reasonCode || packaging.reason || '').trim();
  const labels: Record<string, string> = {
    complete_rows: '已采到包装重量和尺寸',
    parsed_rows: '已采到包装重量和尺寸',
    weight_only: '只采到重量，缺包装尺寸',
    dimensions_only: '只采到包装尺寸，缺重量',
    no_packaging_table: '页面没有包装表',
    page_no_packaging_table: '页面没有包装表',
    packaging_table_parse_failed: '有包装表但未解析出件重尺',
    table_parse_failed: '有包装表但未解析出件重尺',
  };
  if (labels[reasonCode]) return labels[reasonCode];
  const rows = sourcePackagingRows(item);
  const standard = sourceStandardAttributeModel(item);
  if (rows.length || (standard.packageWeightG && standard.packageDimensionsMm)) return '已采到包装重量和尺寸';
  if (standard.packageWeightG) return '只采到重量，缺包装尺寸';
  if (standard.packageDimensionsMm) return '只采到包装尺寸，缺重量';
  return '';
}

export function sourcePackagingRowsHaveCompletePackage(rows: unknown[]): boolean {
  return rows.some((row) => {
    const record = sourceRecord(row);
    return Boolean(record.weightG && record.lengthMm && record.widthMm && record.heightMm);
  });
}

export function sourcePackagingEvidence(item: SourceCollectItem): { metric: string; checklistLabel: string; done: boolean; reasonLabel: string } {
  const rows = sourcePackagingRows(item);
  const packaging = sourcePackagingProfile(item);
  const reasonLabel = sourcePackagingReasonText(item);
  const marker = String(packaging.status || packaging.reasonCode || packaging.reason || '').trim();
  const hasCompleteRows = sourcePackagingRowsHaveCompletePackage(rows);
  if (hasCompleteRows || marker === 'complete' || marker === 'complete_rows' || marker === 'parsed_rows') {
    return { metric: String(rows.length || 1), checklistLabel: `包装信息 ${rows.length || 1}`, done: true, reasonLabel };
  }

  const standard = sourceStandardAttributeModel(item);
  const parts = [
    standard.packageWeightG ? '重量' : '',
    standard.packageDimensionsMm ? '尺寸' : '',
  ].filter(Boolean);
  if (!parts.length) {
    const status = String(packaging.status || '');
    const metric = status === 'parse_failed' ? '解析失败' : status === 'no_section' ? '无包装表' : '0';
    return { metric, checklistLabel: `包装信息 ${reasonLabel || metric}`, done: false, reasonLabel };
  }
  return { metric: parts.join('/'), checklistLabel: `包装信息 ${parts.join('/')}`, done: true, reasonLabel };
}

export function sourcePackagingBadge(item: SourceCollectItem): ReadinessBadge {
  const rows = sourcePackagingRows(item);
  const standard = sourceStandardAttributeModel(item);
  const packaging = sourcePackagingProfile(item);
  const status = String(packaging.status || '').trim();
  const reasonCode = String(packaging.reasonCode || packaging.reason || '').trim();
  const reasonLabel = sourcePackagingReasonText(item);
  const marker = status || reasonCode;
  const hasCompleteRows = sourcePackagingRowsHaveCompletePackage(rows);

  if (hasCompleteRows || marker === 'complete' || marker === 'complete_rows' || marker === 'parsed_rows') {
    return { label: '包装完整', tone: 'ok', title: reasonLabel || `包装行 ${rows.length || 1}` };
  }
  if (marker === 'weight_only') {
    return { label: '缺包装尺寸', tone: 'warn', title: reasonLabel || '只采到重量，缺包装尺寸' };
  }
  if (marker === 'dimensions_only') {
    return { label: '缺包装重量', tone: 'warn', title: reasonLabel || '只采到包装尺寸，缺重量' };
  }
  if (marker === 'no_section' || marker === 'no_packaging_table' || marker === 'page_no_packaging_table') {
    return { label: '无包装表', tone: 'warn', title: reasonLabel || '页面没有包装表' };
  }
  if (marker === 'parse_failed' || marker === 'packaging_table_parse_failed' || marker === 'table_parse_failed') {
    return { label: '包装解析失败', tone: 'warn', title: reasonLabel || '有包装表但未解析出件重尺' };
  }
  if (standard.packageWeightG && standard.packageDimensionsMm) {
    return { label: '包装完整', tone: 'ok', title: reasonLabel || '已采到包装重量和尺寸' };
  }
  if (standard.packageWeightG) {
    return { label: '缺包装尺寸', tone: 'warn', title: reasonLabel || '只采到重量，缺包装尺寸' };
  }
  if (standard.packageDimensionsMm) {
    return { label: '缺包装重量', tone: 'warn', title: reasonLabel || '只采到包装尺寸，缺重量' };
  }
  return { label: '包装待采', tone: 'muted', title: reasonLabel || '待采集包装重量和尺寸' };
}

export function sourceRichContentDraft(item: SourceCollectItem): Record<string, unknown> | null {
  const draft = item.metadata?.sourceRichContentDraft;
  return draft && typeof draft === 'object' && !Array.isArray(draft) ? draft as Record<string, unknown> : null;
}

export function sourceRichContentDraftStatus(item: SourceCollectItem): string {
  const draft = sourceRichContentDraft(item);
  if (!draft) return '';
  const status = String(draft.status || '');
  if (status === 'raw_source_requires_processing') return '原始富内容待处理';
  return status || '原始富内容';
}

export function sourceRichContentDraftSummary(item: SourceCollectItem): string {
  const draft = sourceRichContentDraft(item);
  if (!draft) return '';
  const blocks = Array.isArray(draft.blocks) ? draft.blocks : [];
  const textCount = blocks.filter((block) => !!block && typeof block === 'object' && String((block as Record<string, unknown>).type || '') === 'text').length;
  const imageCount = blocks.filter((block) => {
    if (!block || typeof block !== 'object') return false;
    const data = block as Record<string, unknown>;
    return String(data.type || '') === 'image' || !!data.url;
  }).length;
  return [sourceRichContentDraftStatus(item), textCount ? `文本 ${textCount}` : '', imageCount ? `图片 ${imageCount}` : '']
    .filter(Boolean)
    .join(' / ');
}

export function sourceRejectedAssetCount(item: SourceCollectItem): number {
  return sourceMetadataArray(item, 'rejectedAssets').length;
}

export function sourcePriceModelText(item: SourceCollectItem): string {
  const sourceType = String(item.metadata?.priceSourceType || '').trim();
  const confidence = String(item.metadata?.priceConfidence || '').trim();
  const ladderPrices = sourceMetadataArray(item, 'ladderPrices');
  const displayPrice = String(item.metadata?.displayPrice || '').trim();
  const sourceLabel: Record<string, string> = {
    sku: 'SKU价格',
    selectedSku: '已选SKU价',
    selectedOrderSummary: '订单价',
    ladder: '阶梯价',
    display: '展示价',
    rangeHigh: '区间高价',
    visibleRangeHigh: '可见高价',
    dom: '页面价格',
    text: '文本价格',
    skuMinFallback: 'SKU最低价',
  };
  const confidenceLabel: Record<string, string> = {
    high: '高',
    medium: '中',
    low: '低',
  };
  return [
    sourceLabel[sourceType] || sourceType || '未识别',
    confidence ? `置信度 ${confidenceLabel[confidence] || confidence}` : '',
    ladderPrices.length ? `阶梯 ${ladderPrices.length}` : '',
    displayPrice ? `展示 ${displayPrice}` : '',
  ].filter(Boolean).join(' / ');
}

export function variantCount(item: SourceCollectItem): number {
  return sourceDisplayVariants(item).length;
}

export function sourceAttributeCount(item: SourceCollectItem): number {
  const attrs = item.metadata?.sourceAttributes;
  return Array.isArray(attrs) ? attrs.length : 0;
}

export function sourceAttributes(item: SourceCollectItem): Array<Record<string, unknown>> {
  const attrs = item.metadata?.sourceAttributes;
  return Array.isArray(attrs) ? attrs.filter((entry): entry is Record<string, unknown> => !!entry && typeof entry === 'object') : [];
}

export function sourceVariants(item: SourceCollectItem): Array<Record<string, unknown>> {
  const variants = Array.isArray(item.variants) ? item.variants : item.metadata?.skuItems;
  return Array.isArray(variants) ? variants.filter((entry): entry is Record<string, unknown> => !!entry && typeof entry === 'object') : [];
}

export function sourceStandardAttributeModel(item: SourceCollectItem): SourceStandardModel {
  return normalizeSourceStandardAttributes(item);
}

export function sourceStandardListText(values: string[]): string {
  return values.length ? values.join('、') : '-';
}

export function sourceStandardGenderText(value: string): string {
  if (value === 'female') return '女';
  if (value === 'male') return '男';
  if (value === 'unisex') return '中性';
  return value || '-';
}

export function sourceStandardSeasonText(values: string[]): string {
  return sourceStandardListText(values.map((value) => {
    if (value === 'all-season') return '四季';
    if (value === 'spring') return '春';
    if (value === 'summer') return '夏';
    if (value === 'autumn') return '秋';
    if (value === 'winter') return '冬';
    return value;
  }));
}

export function sourceStandardBrandText(standard: SourceStandardModel): string {
  if (standard.brand.value) return standard.brand.isBrandless ? `${standard.brand.value}（无品牌）` : standard.brand.value;
  return standard.brand.isBrandless ? '无品牌' : '-';
}

export function sourceStandardGenderSeasonText(standard: SourceStandardModel): string {
  const parts = [sourceStandardGenderText(standard.gender.value), sourceStandardSeasonText(standard.seasons)]
    .filter((value) => value && value !== '-');
  return parts.length ? parts.join(' / ') : '-';
}

export function sourceStandardPackageText(standard: SourceStandardModel): string {
  const dims = standard.packageDimensionsMm;
  const weight = standard.packageWeightG ? `${standard.packageWeightG}g` : '';
  const size = dims ? `${dims.length}×${dims.width}×${dims.height}mm` : '';
  return [weight, size].filter(Boolean).join(' / ') || '-';
}

export function sourceVariantLabel(variant: Record<string, unknown>, index: number): string {
  const attrs = variant.attrs && typeof variant.attrs === 'object'
    ? Object.entries(variant.attrs as Record<string, unknown>).map(([key, value]) => `${key}: ${String(value)}`).join(' / ')
    : '';
  return String(variant.name || variant.specText || attrs || variant.skuId || `SKU ${index + 1}`).replace(/\s+/g, ' ').trim();
}

export function sourceVariantKey(variant: Record<string, unknown>, index: number): string {
  return String(variant.sku || variant.skuId || variant.id || index).trim();
}

export function sourceWorkflowVariantKey(variant: Record<string, unknown>, index: number): string {
  return String(variant.key || sourceVariantKey(variant, index)).normalize('NFKC').trim();
}

export function positiveVariantNumber(value: unknown): string {
  const number = Math.round(Number(value));
  return Number.isFinite(number) && number > 0 ? String(number) : '';
}

export function buildVariantPackageForms(item: SourceCollectItem, fallback: PackageFormState): Record<string, PackageFormState> {
  return sourceDisplayVariants(item).reduce<Record<string, PackageFormState>>((acc, variant, index) => {
    acc[sourceVariantKey(variant, index)] = {
      weightG: positiveVariantNumber(variant.weight) || fallback.weightG,
      lengthMm: positiveVariantNumber(variant.depth) || positiveVariantNumber(variant.lengthMm) || fallback.lengthMm,
      widthMm: positiveVariantNumber(variant.width) || positiveVariantNumber(variant.widthMm) || fallback.widthMm,
      heightMm: positiveVariantNumber(variant.height) || positiveVariantNumber(variant.heightMm) || fallback.heightMm,
    };
    return acc;
  }, {});
}

export function sanitizeStableOfferPart(value: unknown): string {
  return String(value || '')
    .normalize('NFKC')
    .trim()
    .replace(/[^A-Za-z0-9_-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 48);
}

export function sourceOfferPlatformCode(value: unknown): string {
  const platform = normalizePlatform(value);
  if (platform === '1688') return '1688';
  if (platform === 'pdd') return 'PDD';
  if (platform === 'taobao') return 'TB';
  if (platform === 'tmall') return 'TM';
  if (platform === 'xianyu') return 'XY';
  return 'SRC';
}

export function buildStableSourceOfferId(item: SourceCollectItem): string {
  const platform = sourceOfferPlatformCode(item.sourcePlatform || item.metadata?.sourcePlatform);
  const identity = sanitizeStableOfferPart(item.sourceProductId)
    || sanitizeStableOfferPart(item.metadata?.sourceProductId)
    || sanitizeStableOfferPart(item.sku)
    || sanitizeStableOfferPart(item.id)
    || 'ITEM';
  return `SRC-${platform}-${identity}`.slice(0, 80);
}

export function buildStableSourceVariantOfferIds(item: SourceCollectItem): Record<string, string> {
  const base = buildStableSourceOfferId(item);
  return sourceVariants(item).reduce<Record<string, string>>((acc, variant, index) => {
    const key = String(variant.sku || index).trim();
    if (key) acc[key] = `${base}-V${index + 1}`.slice(0, 80);
    return acc;
  }, {});
}

export function parseSourcePublishNumber(value: unknown, fallback = 0): number {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : fallback;
}

export function sourcePublishPricePreview(item: SourceCollectItem, markupPct: string, markupAmount: string): string {
  const base = Number(item.purchasePrice);
  if (!Number.isFinite(base) || base <= 0) return '-';
  const pct = parseSourcePublishNumber(markupPct, 0);
  const fixed = parseSourcePublishNumber(markupAmount, 0);
  return `¥${Math.ceil(base * (1 + pct / 100) + fixed)}`;
}

const SOURCE_VARIANT_STOP_LABEL_RE = /^(里料成分|产地|货号|颜色|尺码|规格|型号|容量|尺寸|套餐|版本|口味|是否进口|上市时间|罩杯型|排扣类型|肩带类型|主面料成分含量|风格|里料成分含量|品牌|材质|成分|面料|货源类别|货源类型|淘货类别|裤型|裤长|腰型|是否有腰带|裤门襟|图案|误差范围|适合季节|是否库存|库存类型|适合人群|上市年份\/季节|上市年份季节|适用场景|裤脚口款式|款式细节|弹力|类别|原创设计货源|有无质检报告|质检报告编号|是否加绒|领标|吊牌|适用体型|适用对象|款式|厚薄|工艺)$/;

export function isLikelySourceVariantTextBlob(label: string): boolean {
  if (/斤\s*(?:条|件|个).+斤\s*(?:条|件|个)/.test(label)) return true;
  const colorSeasonCount = (label.match(/-色\s*(?:春款|夏款|秋款|冬款|四季款)?/g) || []).length;
  const weightSizeStubCount = (label.match(/(?:^|\s)(?:\d+XL|XXXXL|XXXL|XXL|XL|XS|L|M|S)\s*斤/g) || []).length;
  if (colorSeasonCount >= 3 && weightSizeStubCount >= 1) return true;
  const fullWeightSizeCount = (label.match(/(?:^|\s)(?:\d+XL|XXXXL|XXXL|XXL|XL|XS|L|M|S)\s*\d{2,3}\s*(?:-|~|—|–|至|到)\s*\d{2,3}\s*斤/g) || []).length;
  if (fullWeightSizeCount >= 3 && (colorSeasonCount >= 2 || label.length > 60)) return true;
  return false;
}

export function isDisplayableSourceVariant(variant: Record<string, unknown>, index: number): boolean {
  const label = sourceVariantLabel(variant, index);
  if (!label || label.length > 96) return false;
  const attrs = variant.attrs && typeof variant.attrs === 'object' ? variant.attrs as Record<string, unknown> : {};
  const attrKeys = Object.keys(attrs);
  const onlySpecAttr = attrKeys.length === 1 && attrKeys[0] === 'spec';
  const hasSkuSignal = !!String(variant.skuId || variant.sku || variant.id || '').trim()
    || Number.isFinite(Number(variant.price))
    || Number.isFinite(Number(variant.stock ?? variant.stockNum ?? variant.quantity))
    || attrKeys.some((key) => !/^spec$/i.test(key));
  if (!hasSkuSignal && SOURCE_VARIANT_STOP_LABEL_RE.test(label)) return false;
  if (onlySpecAttr && SOURCE_VARIANT_STOP_LABEL_RE.test(String(attrs.spec || '').trim())) return false;
  const sizeTokenCount = (label.match(/(?:XXXXL|XXXL|XXL|XL|XS|L|M|S|均码)\s*适合/g) || []).length;
  const colorMarkerCount = (label.match(/【/g) || []).length;
  if (onlySpecAttr && sizeTokenCount >= 3 && colorMarkerCount >= 2) return false;
  if (isLikelySourceVariantTextBlob(label)) return false;
  if (/(退货|退款|跨境|贴标|箱唛|复购率|已加购|先采后付|立即下单|加采购车|收藏|商品评价|商品属性|包装信息|商品详情|热门推荐|全部好评|差评|问大家|保障|发货率|运费\s*起)/.test(label)) return false;
  if (label.split(/\s+/).length > 10 && !/[/:：]/.test(label)) return false;
  return true;
}

export function sourceDisplayVariants(item: SourceCollectItem): Array<Record<string, unknown>> {
  return sourceVariants(item).filter(isDisplayableSourceVariant);
}

export function selectedSkuText(item: SourceCollectItem): string {
  const selected = item.metadata?.selectedSku;
  if (!selected || typeof selected !== 'object') return '';
  const sku = selected as Record<string, unknown>;
  const attrs = sku.attrs && typeof sku.attrs === 'object'
    ? Object.entries(sku.attrs as Record<string, unknown>).map(([key, value]) => `${key}: ${String(value)}`).join(' / ')
    : '';
  return [
    sku.skuId,
    sku.name,
    sku.specText,
    attrs,
    sku.priceText,
  ].map((part) => String(part || '').trim()).filter(Boolean).join(' · ');
}

export function sourceMissingFields(item: SourceCollectItem): string[] {
  return evaluateSourceListingReadiness(item).missingFields;
}

export function metadataArray(item: SourceCollectItem, key: string): unknown[] {
  return sourceMetadataArray(item, key);
}

export function sourcePlainText(value: unknown): string {
  return String(value || '')
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<(br|\/p|\/div|\/li|\/h[1-6])\b[^>]*>/gi, ' ')
    .replace(/<li\b[^>]*>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

export function sourceRussianText(value: unknown): string {
  const text = sourcePlainText(value);
  return text && SOURCE_CYRILLIC_TEXT_RE.test(text) && !SOURCE_CJK_TEXT_RE.test(text) ? text : '';
}

export function sourceTranslatedTitleText(item: SourceCollectItem): string {
  return sourceRussianText(item.metadata?.publishTitleRu) || sourceRussianText(item.metadata?.titleRu);
}

export function sourceTranslatedDescriptionText(item: SourceCollectItem): string {
  return sourceRussianText(item.metadata?.sourceDescriptionRu) || sourceRussianText(item.metadata?.descriptionRu);
}

export function hasMetadataValue(item: SourceCollectItem, keys: string[]): boolean {
  return keys.some((key) => {
    const value = item.metadata?.[key];
    if (Array.isArray(value)) return value.length > 0;
    if (typeof value === 'string') return value.trim().length > 0;
    return Boolean(value);
  });
}

export function sourceAiContentDrafts(item: SourceCollectItem): Partial<Record<'title' | 'description', AiContentDraft>> {
  const drafts = item.metadata?.aiContentDrafts;
  return drafts && typeof drafts === 'object' && !Array.isArray(drafts)
    ? drafts as Partial<Record<'title' | 'description', AiContentDraft>>
    : {};
}

export function sourceHasTranslation(item: SourceCollectItem): boolean {
  const drafts = sourceAiContentDrafts(item);
  return Boolean(sourceTranslatedTitleText(item) || sourceTranslatedDescriptionText(item) || drafts.title?.text || drafts.description?.text);
}

export function aiDraftListText(drafts: Partial<Record<'title' | 'description', AiContentDraft>>, key: 'bulletPoints' | 'searchTags' | 'warnings'): string {
  const seen = new Set<string>();
  const values: string[] = [];
  for (const draft of [drafts.title, drafts.description]) {
    const list = draft?.structured?.[key];
    if (!Array.isArray(list)) continue;
    for (const item of list) {
      const text = String(item || '').trim();
      if (!text || seen.has(text)) continue;
      seen.add(text);
      values.push(text);
    }
  }
  return values.join(' / ');
}

export function aiDraftConfidenceText(drafts: Partial<Record<'title' | 'description', AiContentDraft>>): string {
  const values = [drafts.title?.structured?.confidence, drafts.description?.structured?.confidence]
    .map((value) => Number(value))
    .filter((value) => Number.isFinite(value));
  if (!values.length) return '';
  const average = values.reduce((sum, value) => sum + value, 0) / values.length;
  return `${Math.round(average * 100)}%`;
}

export function sourceHasWatermark(item: SourceCollectItem): boolean {
  return hasMetadataValue(item, ['watermarkedImages', 'sourceWatermarkedImages', 'watermarkImages']);
}

export function sourceHasEditedImages(item: SourceCollectItem): boolean {
  return hasMetadataValue(item, ['editedImages', 'processedImages', 'sourceEditedImages', 'imageProcessingResult']);
}

export interface SourceDirectListingInfo {
  listed: boolean;
  itemCount: number;
  shopId: string;
  syncedAt: string;
  firstOfferId: string;
  firstPrice: string;
  firstCurrency: string;
}

export function sourceDirectListingInfo(item: SourceCollectItem): SourceDirectListingInfo {
  const dl = sourceRecord(item.metadata?.directListing);
  const rawItems = Array.isArray(dl.items)
    ? dl.items.filter((entry): entry is Record<string, unknown> => !!entry && typeof entry === 'object')
    : [];
  const itemCount = Math.max(Number(dl.itemCount) || 0, rawItems.length);
  const first = rawItems[0];
  const listed = itemCount > 0;
  return {
    listed,
    itemCount,
    shopId: String(dl.shopId || '').trim(),
    syncedAt: String(dl.syncedAt || '').trim(),
    firstOfferId: String(first?.offerId || '').trim(),
    firstPrice: String(first?.price || '').trim(),
    firstCurrency: String(first?.currency || 'CNY').trim(),
  };
}

export function sourceReadinessBadges(item: SourceCollectItem): ReadinessBadge[] {
  const direct = sourceDirectListingInfo(item);
  const skuCount = variantCount(item);
  const previewCount = sourcePreviewImages(item).length;
  if (direct.listed) {
    const offerHint = direct.firstOfferId
      ? `首货号 ${direct.firstOfferId}${direct.firstPrice ? ` · ${direct.firstPrice} ${direct.firstCurrency}` : ''}`
      : '已通过精铺扩展直连同步上架至 Ozon';
    const badges: ReadinessBadge[] = [
      { label: `精铺已上架 ${direct.itemCount} 货号`, tone: 'ok' as const, title: offerHint },
    ];
    if (previewCount > 0) badges.push({ label: `图 ${previewCount}`, tone: 'info' as const });
    if (skuCount > 0) badges.push({ label: `SKU ${skuCount}`, tone: 'ok' as const });
    return badges;
  }

  const readiness = evaluateSourceListingReadiness(item);
  const attrs = sourceAttributeCount(item);
  const detailImageCount = sourceDetailPreviewImages(item).length;
  const richDraft = sourceRichContentDraft(item);
  return [
    skuCount > 0 ? { label: `SKU ${skuCount}`, tone: 'ok' as const } : { label: 'SKU异常', tone: 'warn' as const },
    attrs > 0 ? { label: '属性完整', tone: 'ok' as const } : { label: '属性待补', tone: 'warn' as const },
    sourceHasTranslation(item) ? { label: '已翻译', tone: 'ok' as const } : { label: '待翻译', tone: 'muted' as const },
    previewCount > 0 ? { label: `图 ${previewCount}`, tone: 'info' as const } : { label: '图片待处理', tone: 'warn' as const },
    detailImageCount > 0 ? { label: `详情图 ${detailImageCount}`, tone: 'info' as const } : { label: '详情图待采', tone: 'muted' as const },
    sourcePackagingBadge(item),
    richDraft
      ? { label: '富内容待处理', tone: 'warn' as const, title: sourceRichContentDraftSummary(item) }
      : { label: '富内容待采', tone: 'muted' as const },
    sourceHasWatermark(item) ? { label: '已水印', tone: 'ok' as const } : { label: '待水印', tone: 'muted' as const },
    sourceHasEditedImages(item) ? { label: '已改图', tone: 'ok' as const } : { label: '待改图', tone: 'muted' as const },
    {
      label: sourceListingStatusLabel(readiness.status),
      tone: readiness.status === 'ready' ? 'ok' as const : 'warn' as const,
      title: readiness.blockers.concat(readiness.warnings).join(' / ') || sourceListingStatusLegend,
    },
  ];
}

export function readinessBadgeClass(tone: BadgeTone): string {
  if (tone === 'ok') return 'border-emerald-200 bg-emerald-50 text-emerald-700';
  if (tone === 'warn') return 'border-amber-200 bg-amber-50 text-amber-700';
  if (tone === 'info') return 'border-blue-200 bg-blue-50 text-blue-700';
  return 'border-slate-200 bg-slate-50 text-slate-600';
}

export function ozonCategoryCandidateKey(candidate: SourceOzonCategoryCandidate): string {
  return `${candidate.categoryId}:${candidate.typeId}`;
}

export function sourceOzonCategoryResponseErrorCode(response: unknown): string {
  return String(sourceRecord(response).errorCode || '').trim();
}

export function sourceOzonCategoryConflictRequiresRefresh(errorCode: string): boolean {
  return [
    'SOURCE_OZON_CATEGORY_MAPPING_VERSION_CONFLICT',
    'SOURCE_OZON_CATEGORY_MAPPING_IDEMPOTENCY_CONFLICT',
    'ozon_category_catalog_stale',
    'ozon_category_target_invalid',
  ].includes(errorCode);
}

export function ozonCandidateLabelText(label: SourceOzonCategoryCandidate['label']): string {
  if (label === 'recommended') return '推荐';
  if (label === 'optional') return '可选';
  return '谨慎';
}

export function ozonCandidateLabelClass(label: SourceOzonCategoryCandidate['label']): string {
  if (label === 'recommended') return 'border-emerald-200 bg-emerald-50 text-emerald-700';
  if (label === 'optional') return 'border-blue-200 bg-blue-50 text-blue-700';
  return 'border-amber-200 bg-amber-50 text-amber-700';
}

export function ozonCandidateTranslationLabel(status: SourceOzonCategoryCandidate['translationStatus']): string {
  if (status === 'partial') return '部分翻译';
  if (status === 'missing') return '翻译缺失';
  return '';
}

export function ozonCandidateTranslationClass(status: SourceOzonCategoryCandidate['translationStatus']): string {
  if (status === 'partial') return 'border-amber-200 bg-amber-50 text-amber-700';
  if (status === 'missing') return 'border-red-200 bg-red-50 text-red-700';
  return 'border-slate-200 bg-slate-50 text-slate-600';
}

export function workflowActionClass(enabled: boolean): string {
  return enabled ? 'text-foreground hover:text-primary' : 'text-muted-foreground/70 hover:text-foreground';
}

export function extractionDiagnosticText(item: SourceCollectItem): string {
  const diagnostics = item.metadata?.extractionDiagnostics;
  if (!diagnostics || typeof diagnostics !== 'object') return '';
  const data = diagnostics as Record<string, unknown>;
  const packagingReason = sourcePackagingReasonText(item);
  return [
    `图 ${String(data.imageCount ?? sourceImageCount(item))}`,
    `过滤图片 ${String(data.rejectedImageCount ?? sourceRejectedAssetCount(item))}`,
    `SKU ${String(data.skuCount ?? sourceVariants(item).length)}`,
    `属性 ${String(data.attributeCount ?? sourceAttributeCount(item))}`,
    packagingReason ? `包装 ${packagingReason}` : '',
    `价格来源 ${sourcePriceModelText(item)}`,
    `描述 ${data.descriptionFound ? '有' : '无'}`,
    `视频 ${String(data.videoCount ?? sourceVideoCount(item))}`,
  ].join(' / ');
}

export function sourceFieldQualityRows(item: SourceCollectItem): Array<{ label: string; status: string; evidence: string }> {
  const diagnostics = item.metadata?.extractionDiagnostics;
  const data = diagnostics && typeof diagnostics === 'object' ? diagnostics as Record<string, unknown> : {};
  const confidence = data.fieldConfidence && typeof data.fieldConfidence === 'object' ? data.fieldConfidence as Record<string, unknown> : {};
  const standard = sourceStandardAttributeModel(item);
  const fallback: Record<string, string> = {
    title: sourceDisplayTitle(item) ? 'strong' : 'missing',
    price: item.purchasePrice ? (String(item.metadata?.priceConfidence || '') === 'low' ? 'weak' : 'strong') : 'missing',
    sku: sourceVariants(item).length ? 'strong' : 'missing',
    images: sourcePreviewImages(item).length ? 'strong' : 'missing',
    description: sourceTranslatedDescriptionText(item) || sourceRichContentDraft(item) ? 'strong' : 'missing',
    package: standard.packageWeightG && standard.packageDimensionsMm ? 'strong' : (standard.packageWeightG || standard.packageDimensionsMm ? 'weak' : 'missing'),
  };
  const labels: Record<string, string> = {
    title: '标题',
    price: '价格',
    sku: 'SKU',
    images: '图片',
    description: '详情/描述',
    package: '件重尺',
  };
  const evidence: Record<string, string> = {
    title: sourceDisplayTitle(item) || '-',
    price: sourcePriceModelText(item) || '-',
    sku: sourceVariants(item).length ? `${sourceVariants(item).length} 个变体` : '-',
    images: `${sourcePreviewImages(item).length}/${sourceImageCount(item)}`,
    description: sourceRichContentDraftSummary(item) || sourceTranslatedDescriptionText(item) || '-',
    package: sourceStandardPackageText(standard),
  };
  return Object.keys(labels).map((key) => ({
    label: labels[key] || key,
    status: String(confidence[key] || fallback[key] || 'missing'),
    evidence: evidence[key] || '-',
  }));
}

export function sourceFieldQualityLabel(status: string): string {
  if (status === 'strong') return '强命中';
  if (status === 'weak') return '弱猜测';
  return '缺失';
}

export function sourceFieldQualityClass(status: string): string {
  if (status === 'strong') return 'border-emerald-200 bg-emerald-50 text-emerald-700';
  if (status === 'weak') return 'border-amber-200 bg-amber-50 text-amber-700';
  return 'border-red-200 bg-red-50 text-red-700';
}

export function sourceDisplayTitle(item: SourceCollectItem): string {
  const metaTitle = item.metadata?.sourceTitleRaw;
  return String(metaTitle || item.title || '未命名货源商品');
}

export function sourceCategoryText(item: SourceCollectItem): string {
  const categoryPath = item.metadata?.categoryPath;
  if (Array.isArray(categoryPath) && categoryPath.length) {
    return categoryPath.map((part) => String(part)).filter(Boolean).join(' / ');
  }
  return String(item.metadata?.categoryName || '');
}

export function isSourceCollectItem(item: SourceCollectItem): boolean {
  return ['1688', 'pdd', 'taobao', 'tmall', 'xianyu'].includes(normalizePlatform(item.sourcePlatform));
}

export function detailPriceText(item: SourceCollectItem): string {
  return item.purchasePrice ? `¥${item.purchasePrice}` : '-';
}
