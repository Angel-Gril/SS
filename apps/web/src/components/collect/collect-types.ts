import { formatVariantAttrs } from '@/lib/ozon-attr-names';
import {
  calcPublishPreviewPrice,
  parsePositiveNumber,
  resolveVariantPublishPreviewPrice,
} from '@/lib/collect-publish-pricing';

export interface TitleSuggestion {
  suggestedTitle: string;
  reasons: string[];
}

export interface VariantSku {
  sku?: string;
  attrs?: Record<string, string>;
  price?: number | string | null;
  images?: string[];
  stock?: number | null;
  publishOfferId?: string | null;
}

export interface CollectedItem {
  id: string;
  updatedAt: string;
  title: string;
  sourceUrl: string | null;
  sourcePlatform: string | null;
  sku: string | null;
  sourceProductId: string | null;
  images: string[] | null;
  purchasePrice: string | null;
  currency: string;
  originalPrice: string | null;
  originalCurrency: string | null;
  exchangeRateUsed: string | null;
  priceNeedsReview: boolean;
  notes: string | null;
  status: string;
  createdAt: string;
  metadata?: { watermarkApplied?: boolean; ozonAttributes?: any[]; [key: string]: any } | null;
  titleSuggestion?: TitleSuggestion | null;
  variants?: VariantSku[] | null;
  modelId?: string | null;
}

export interface ExtensionPingStatus {
  ok?: boolean;
  version?: string;
  endpoint?: string;
  hasEndpoint?: boolean;
  hasToken?: boolean;
  hasCollectModule?: boolean;
  deviceState?: 'paired' | 'authorization_required' | 'invalid' | 'unreachable' | 'unconfigured';
  deviceScopes?: string[];
  deviceCollectState?: 'paired' | 'unpaired' | 'blocked' | 'unreachable';
  deviceLegacyFallbackAllowed?: boolean;
  error?: string;
}

export interface ErpCollectConnectionContext {
  baseUrl?: string;
  user?: {
    id?: string;
    phone?: string;
    nickname?: string;
    accountCode?: string;
    role?: string;
  } | null;
}

export interface Shop {
  id: string;
  name: string;
  platform: string;
}

export interface OzonCategoryCatalogEntry {
  descriptionCategoryId: number;
  typeId: number;
  displayPathRu: string;
  displayPathZh: string;
  categoryNameRu: string;
  categoryNameZh: string;
  typeNameRu: string;
  typeNameZh: string;
  keywords?: string[];
}

export interface RandomizeConfig {
  enabled: boolean;
  randomOfferId: boolean;
  dimensionJitterMm?: number;
  dimensionMinMm?: number;
  weightBuckets?: string;
}

export interface EditItemFormData {
  title: string;
  publishTitle: string;
  publishOfferId: string;
  sku: string;
  purchasePrice: string;
  currency: string;
  sourceUrl: string;
  notes: string;
}

export interface PublishPreviewRow {
  key: string;
  itemId: string;
  variantKey: string;
  isVariant: boolean;
  title: string;
  publishName: string;
  titleOptimized: boolean;
  sku: string;
  savedOfferId: string;
  offerOverride: string;
  basePrice: number | null;
  finalPrice: number | null;
  manual: boolean;
  priceSource: string;
  categoryId: number | null;
  typeId: number | null;
  imageCount: number;
  mainImage: string;
}

export function formatErpCollectTargetLabel(connection?: ErpCollectConnectionContext | null) {
  if (!connection) return '';
  const user = connection.user || {};
  const account = user.accountCode || user.phone || user.nickname || (user.id ? `ID ${user.id.slice(0, 8)}` : '');
  const baseUrl = String(connection.baseUrl || '').trim().replace(/\/api\/.*$/, '').replace(/\/+$/, '');
  let host = '';
  try {
    host = baseUrl ? new URL(baseUrl).host : '';
  } catch {
    host = baseUrl.replace(/^https?:\/\//, '');
  }
  return [account, host].filter(Boolean).join(' · ');
}

export function hasCjkText(value?: string | null) {
  return /[㐀-鿿]/.test(String(value || ''));
}

export function hasRussianText(value: unknown) {
  const text = String(value || '').trim();
  return Boolean(text && /[А-Яа-яЁё]/.test(text) && !hasCjkText(text));
}

function cleanPublishPreviewName(value: unknown): string {
  const text = String(value || '')
    .normalize('NFKC')
    .replace(/[\s,;:|/]+/g, ' ')
    .trim();
  if (!text) return '';

  const words: string[] = [];
  let previousKey = '';
  for (const rawWord of text.split(/\s+/)) {
    const word = rawWord.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
    if (!word) continue;
    const key = word.toLocaleLowerCase('ru-RU').replace(/[^\p{L}\p{N}]+/gu, '');
    if (key && key === previousKey) continue;
    words.push(word);
    previousKey = key || '';
  }
  return words.join(' ').trim();
}

function previewTitleHasVolume(value: string): boolean {
  return /(^|[^\p{L}\p{N}])\d{1,5}(?:[,.]\d+)?\s*(?:мл|ml)($|[^\p{L}])/iu.test(value);
}

function isRedundantPreviewVolumeVariant(base: string, name: string, value: string): boolean {
  if (!/(об[ъь]?е?м|volume|мл|ml)/iu.test(name)) return false;
  if (!previewTitleHasVolume(base)) return false;
  return /^\s*\d{1,5}(?:[,.]\d+)?\s*$/u.test(String(value || ''));
}

export function resolvePublishPreviewName(item: CollectedItem, variantAttrs?: Record<string, string>) {
  const meta = item.metadata || {};
  const base = String(meta.publishTitleRu || meta.sourceTitleRu || item.title || '').trim();
  const attrText = variantAttrs && Object.keys(variantAttrs).length
    ? Object.entries(variantAttrs)
      .filter(([name, value]) => value && !isRedundantPreviewVolumeVariant(base, name, String(value)))
      .map(([, value]) => value)
      .join(' ')
    : '';
  const raw = (attrText ? `${base} ${attrText}` : base).replace(/\s+/g, ' ').trim();
  const name = cleanPublishPreviewName(raw).slice(0, 200);
  return { name, optimized: !!raw && name !== raw.slice(0, 200) };
}

function normalizePreviewImages(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const images: string[] = [];
  const seen = new Set<string>();
  for (const raw of value) {
    const image = String(raw || '').trim();
    if (!image || seen.has(image)) continue;
    seen.add(image);
    images.push(image);
  }
  return images;
}

export function hasCollectedDescription(item: { notes?: string | null; metadata?: Record<string, any> | null }) {
  const meta = item.metadata || {};
  return hasRussianText(meta.sourceDescriptionRu) || Boolean(String(item.notes || '').trim());
}

export function hasCollectedRichContent(item: { metadata?: Record<string, any> | null }) {
  return Boolean(String(item.metadata?.sourceRichDescriptionJson || '').trim());
}

export function collectedVideoCount(item: { metadata?: Record<string, any> | null }) {
  return Array.isArray(item.metadata?.sourceVideos) ? item.metadata.sourceVideos.length : 0;
}

function mergePreviewImages(...lists: unknown[]): string[] {
  const images: string[] = [];
  const seen = new Set<string>();
  for (const list of lists) {
    for (const image of normalizePreviewImages(list)) {
      if (seen.has(image)) continue;
      seen.add(image);
      images.push(image);
    }
  }
  return images;
}

export function resolvePublishPreviewImages(item: CollectedItem, variant?: VariantSku): string[] {
  const meta = item.metadata || {};
  const baseImages = normalizePreviewImages(meta.watermarkedImages?.length ? meta.watermarkedImages : item.images);
  const images = meta.watermarkApplied
    ? baseImages
    : variant?.images?.length ? mergePreviewImages(variant.images, baseImages) : baseImages;
  return images.slice(0, 30);
}

export function buildPublishPreviewRows(params: {
  selectedPublishItems: CollectedItem[];
  resolvePreviewCategory: (item: CollectedItem) => { categoryId: number | null; typeId: number | null };
  variantPriceOverrides: Record<string, Record<string, string>>;
  offerIdOverrides: Record<string, string>;
  variantOfferIdOverrides: Record<string, Record<string, string>>;
  publishMarkup: string;
  publishMarkupAmount: string;
}): PublishPreviewRow[] {
  const {
    selectedPublishItems,
    resolvePreviewCategory,
    variantPriceOverrides,
    offerIdOverrides,
    variantOfferIdOverrides,
    publishMarkup,
    publishMarkupAmount,
  } = params;

  return selectedPublishItems.flatMap<PublishPreviewRow>((item) => {
    const basePrice = parsePositiveNumber(item.purchasePrice);
    const category = resolvePreviewCategory(item);
    if (item.variants?.length) {
      return item.variants.map((variant, idx) => {
        const variantKey = variant.sku || String(idx);
        const pricePreview = resolveVariantPublishPreviewPrice({
          manualPrice: variantPriceOverrides[item.id]?.[variantKey],
          variantPrice: variant.price,
          groupBasePrice: item.purchasePrice,
          markupPct: publishMarkup,
          markupAmount: publishMarkupAmount,
        });
        const offerOverride = variantOfferIdOverrides[item.id]?.[variantKey] || '';
        const previewName = resolvePublishPreviewName(item, variant.attrs);
        const previewImages = resolvePublishPreviewImages(item, variant);
        return {
          key: `${item.id}-${variantKey}`,
          itemId: item.id,
          variantKey,
          isVariant: true,
          title: (variant.attrs && Object.keys(variant.attrs).length ? formatVariantAttrs(variant.attrs) : '') || item.title,
          publishName: previewName.name,
          titleOptimized: previewName.optimized,
          sku: variant.sku || item.sku || '',
          savedOfferId: variant.publishOfferId || '',
          offerOverride,
          basePrice,
          finalPrice: pricePreview.finalPrice,
          manual: pricePreview.manual,
          priceSource: pricePreview.source,
          categoryId: category.categoryId,
          typeId: category.typeId,
          imageCount: previewImages.length,
          mainImage: previewImages[0] || '',
        };
      });
    }
    const previewName = resolvePublishPreviewName(item);
    const previewImages = resolvePublishPreviewImages(item);
    return [{
      key: item.id,
      itemId: item.id,
      variantKey: '',
      isVariant: false,
      title: item.title,
      publishName: previewName.name,
      titleOptimized: previewName.optimized,
      sku: item.sku || '',
      savedOfferId: item.metadata?.publishOfferId || '',
      offerOverride: offerIdOverrides[item.id] || '',
      basePrice,
      finalPrice: calcPublishPreviewPrice(item.purchasePrice, publishMarkup, publishMarkupAmount),
      manual: false,
      priceSource: 'group',
      categoryId: category.categoryId,
      typeId: category.typeId,
      imageCount: previewImages.length,
      mainImage: previewImages[0] || '',
    }];
  });
}
