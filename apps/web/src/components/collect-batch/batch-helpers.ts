export interface BatchShop {
  id: string;
  name: string;
  platform: string;
}

export interface BatchVariant {
  sku?: string;
  productId?: string;
  title?: string;
  name?: string;
  price?: number | string | null;
  image?: string;
  images?: string[];
  attrs?: Record<string, string>;
  color?: string;
  size?: string;
  [key: string]: any;
}

export interface BatchItem {
  id: string;
  updatedAt: string;
  sku: string | null;
  sourceProductId?: string | null;
  title: string;
  images: string[] | null;
  variants?: BatchVariant[] | null;
  purchasePrice: string | null;
  status: string;
  metadata?: {
    watermarkApplied?: boolean;
    watermarkedImages?: string[];
    ozonAttributes?: any[];
    descriptionCategoryId?: number;
    typeId?: number;
    sourceDescriptionRu?: string;
    sourceRichDescriptionJson?: string;
    sourceVideos?: any[];
    ozonInsights?: Record<string, any>;
    [key: string]: any;
  } | null;
}

export interface ParsedSkuLine {
  sku: string;
  targetPrice: number | null;
  sourceUrl?: string;
  raw: string;
}

export type BatchPricingMode = 'direct' | 'markup';
export type BatchBrandMode = 'none' | 'own' | 'source';

export interface BatchPreferences {
  shopId: string;
  enableWatermark: boolean;
  wmTemplateId: string;
  pricingMode: BatchPricingMode;
  markupPct: string;
  markupAmount: string;
  oldPriceMultiplier: string;
  publishMode: 'follow' | 'clone';
  brandMode: BatchBrandMode;
  customBrand: string;
  copySourceRichMedia: boolean;
  autoInheritAfterCollect: boolean;
  autoPublishAfterCollect: boolean;
}

export interface BatchProgressState {
  current: number;
  total: number;
  sku: string;
  phase: 'fetching' | 'variants' | 'done' | 'error';
  variantCount?: number;
  succeeded: number;
  failed: number;
  error?: string;
}

const PREFS_STORAGE_KEY = 'ss-erp:collect-batch:prefs:v1';

export const DEFAULT_BATCH_PREFERENCES: BatchPreferences = {
  shopId: '',
  enableWatermark: false,
  wmTemplateId: '',
  pricingMode: 'direct',
  markupPct: '20',
  markupAmount: '0',
  oldPriceMultiplier: '1.35',
  publishMode: 'clone',
  brandMode: 'none',
  customBrand: '',
  copySourceRichMedia: true,
  autoInheritAfterCollect: true,
  autoPublishAfterCollect: false,
};

export function loadBatchPreferences(): BatchPreferences {
  if (typeof window === 'undefined') return { ...DEFAULT_BATCH_PREFERENCES };
  try {
    const raw = window.localStorage.getItem(PREFS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_BATCH_PREFERENCES };
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return { ...DEFAULT_BATCH_PREFERENCES };
    return {
      ...DEFAULT_BATCH_PREFERENCES,
      shopId: typeof parsed.shopId === 'string' ? parsed.shopId : '',
      enableWatermark: parsed.enableWatermark === true,
      wmTemplateId: typeof parsed.wmTemplateId === 'string' ? parsed.wmTemplateId : '',
      pricingMode: parsed.pricingMode === 'markup' ? 'markup' : 'direct',
      markupPct: typeof parsed.markupPct === 'string' ? parsed.markupPct : DEFAULT_BATCH_PREFERENCES.markupPct,
      markupAmount: typeof parsed.markupAmount === 'string' ? parsed.markupAmount : DEFAULT_BATCH_PREFERENCES.markupAmount,
      oldPriceMultiplier: typeof parsed.oldPriceMultiplier === 'string' ? parsed.oldPriceMultiplier : DEFAULT_BATCH_PREFERENCES.oldPriceMultiplier,
      publishMode: parsed.publishMode === 'follow' ? 'follow' : 'clone',
      brandMode: parsed.brandMode === 'own' || parsed.brandMode === 'source' ? parsed.brandMode : 'none',
      customBrand: typeof parsed.customBrand === 'string' ? parsed.customBrand : '',
      copySourceRichMedia: parsed.copySourceRichMedia !== false,
      autoInheritAfterCollect: parsed.autoInheritAfterCollect !== false,
      autoPublishAfterCollect: parsed.autoPublishAfterCollect === true,
    };
  } catch {
    return { ...DEFAULT_BATCH_PREFERENCES };
  }
}

export function saveBatchPreferences(prefs: BatchPreferences): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // 忽略浏览器隐私模式存储限制
  }
}

export function parseSkuLines(text: string): { ok: ParsedSkuLine[]; bad: string[] } {
  const ok: ParsedSkuLine[] = [];
  const bad: string[] = [];
  const seen = new Set<string>();
  for (const raw of text.split('\n').map((s) => s.trim()).filter(Boolean)) {
    const parts = raw.split(/[,\t，]+|\s+/).map((p) => p.trim()).filter(Boolean);
    const first = parts[0] || '';
    let sku = '';
    let sourceUrl: string | undefined;
    if (/^\d{6,}$/.test(first)) {
      sku = first;
    } else if (/^https?:\/\/(?:www\.)?ozon\.(?:ru|kz|by)\/product\//i.test(first)) {
      const m = first.match(/-(\d{6,})(?:\/|\?|$)/) || first.match(/\/product\/(\d{6,})(?:\/|\?|$)/);
      if (m?.[1]) {
        sku = m[1];
        sourceUrl = first;
      }
    }
    if (!sku) {
      bad.push(raw);
      continue;
    }
    const priceNum = parts[1] ? parseFloat(parts[1]) : NaN;
    const targetPrice = Number.isFinite(priceNum) && priceNum > 0 ? Math.round(priceNum * 100) / 100 : null;
    if (seen.has(sku)) continue;
    seen.add(sku);
    ok.push({ sku, targetPrice, ...(sourceUrl ? { sourceUrl } : {}), raw });
  }
  return { ok, bad };
}

export function computeBatchPricePreview(input: {
  basePrice: number;
  pricingMode: BatchPricingMode;
  markupPct?: number;
  markupAmount?: number;
  oldPriceMultiplier?: number;
}): { sellPrice: number; oldPrice: number } {
  const base = Number.isFinite(input.basePrice) && input.basePrice > 0 ? input.basePrice : 0;
  if (base <= 0) return { sellPrice: 0, oldPrice: 0 };

  const pct = Number.isFinite(Number(input.markupPct)) ? Number(input.markupPct) : 0;
  const amt = Number.isFinite(Number(input.markupAmount)) ? Number(input.markupAmount) : 0;
  const mult = Number.isFinite(Number(input.oldPriceMultiplier)) && Number(input.oldPriceMultiplier) > 1.05
    ? Number(input.oldPriceMultiplier)
    : 1.35;

  const rawSell = input.pricingMode === 'direct'
    ? base
    : Math.max(0.01, base * (1 + pct / 100) + amt);
  const sellPrice = Math.round(rawSell * 100) / 100;

  // Ozon <= 25 CNY 低价最小折扣差 > 2.00 CNY，默认上浮至少 2.50
  const rawOld = Math.ceil(sellPrice * mult);
  const minOld = sellPrice <= 25 ? Math.round((sellPrice + 2.5) * 100) / 100 : Math.ceil(sellPrice + 1);
  const oldPrice = Math.max(minOld, rawOld);

  return { sellPrice, oldPrice };
}

/**
 * 与扩展通信并支持实时进度事件（ss-erp:extension-progress）：
 * 每次收到扩展进度推送时重置空闲超时，避免多变体/大批量采集在 180 秒处被强行截断。
 */
export function sendToExtensionWithProgress(
  message: any,
  onProgress?: (progress: BatchProgressState) => void,
  idleTimeoutMs = 120000,
): Promise<any> {
  return new Promise((resolve) => {
    const requestId = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let settled = false;

    const cleanup = () => {
      if (timer) clearTimeout(timer);
      window.removeEventListener('message', onMessage);
    };

    const resetTimer = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve({ ok: false, error: '扩展长时间无进度响应（请确认已安装并启用 SS ERP 扩展）' });
      }, idleTimeoutMs);
    };

    function onMessage(event: MessageEvent) {
      if (event.source !== window) return;
      if (!event.data || event.data.direction !== 'ss-erp:from-extension') return;
      if (event.data.requestId !== requestId) return;
      if (event.data.progress && !('response' in event.data)) {
        resetTimer();
        onProgress?.(event.data.progress as BatchProgressState);
        return;
      }
      if (settled) return;
      settled = true;
      cleanup();
      resolve(event.data.response);
    }

    window.addEventListener('message', onMessage);
    resetTimer();
    window.postMessage({ direction: 'ss-erp:to-extension', requestId, message }, '*');
  });
}

export function hasRussianText(value: unknown) {
  const text = String(value || '').trim();
  return Boolean(text && /[А-Яа-яЁё]/.test(text) && !/[㐀-鿿]/.test(text));
}

export function hasCollectedDescription(item: BatchItem) {
  return hasRussianText(item.metadata?.sourceDescriptionRu);
}

export function hasCollectedRichContent(item: BatchItem) {
  return Boolean(String(item.metadata?.sourceRichDescriptionJson || '').trim());
}

export function collectedVideoCount(item: BatchItem) {
  return Array.isArray(item.metadata?.sourceVideos) ? item.metadata.sourceVideos.length : 0;
}

export function hasSourceCategory(item: BatchItem) {
  return Boolean(item.metadata?.descriptionCategoryId && item.metadata?.typeId);
}

export function toFiniteNumber(value: unknown): number | null {
  if (value == null || value === '') return null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string') {
    const normalized = value
      .replace(/[₽¥￥$€₸]|руб\.?|RUB|CNY|RMB|KZT|BYN|USD|EUR|%/gi, '')
      .replace(/\s+/g, '')
      .replace(',', '.')
      .trim();
    if (!normalized) return null;
    const num = Number(normalized);
    return Number.isFinite(num) ? num : null;
  }
  const num = Number(value);
  return Number.isFinite(num) ? num : null;
}

export function formatNumberMetric(value: unknown, suffix = '') {
  const num = toFiniteNumber(value);
  if (num == null) return '-';
  return `${num.toLocaleString('ru-RU', { maximumFractionDigits: 0 })}${suffix}`;
}

export function formatRubMetric(value: unknown) {
  const num = toFiniteNumber(value);
  if (num == null) return '-';
  return `₽${num.toLocaleString('ru-RU', { maximumFractionDigits: 0 })}`;
}

export function formatPercentMetric(value: unknown) {
  const num = toFiniteNumber(value);
  if (num == null) return '-';
  return `${num.toLocaleString('ru-RU', { maximumFractionDigits: 2 })}%`;
}

function asRecord(value: unknown): Record<string, any> {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, any>) : {};
}

export function getOzonInsights(item: BatchItem): Record<string, any> {
  return asRecord(item.metadata?.ozonInsights);
}

export function firstInsightValue(insights: Record<string, any>, keys: string[]) {
  const root = asRecord(insights);
  const nested = [root, asRecord(root.metrics), asRecord(root.item), asRecord(root.offers), asRecord(root.specs)];
  for (const source of nested) {
    for (const key of keys) {
      const value = source[key];
      if (value != null && value !== '') return value;
    }
  }
  return null;
}

export function deriveReturnCancelRate(insights: Record<string, any>) {
  const rawVal = firstInsightValue(insights, ['returnCancelRate', 'cancelReturnRate', 'returnRate', 'cancelRate']);
  const normalize = (v: unknown) => {
    const raw = String(v ?? '');
    const num = toFiniteNumber(v);
    if (num == null) return null;
    if (!raw.includes('%') && num > 0 && num <= 1) return Math.round(num * 10000) / 100;
    return Math.round(num * 100) / 100;
  };
  const direct = normalize(rawVal);
  if (direct != null) return direct;
  const redemption = normalize(firstInsightValue(insights, ['nullableRedemptionRate', 'redemptionRate', 'redemption_rate']));
  return redemption == null ? null : Math.max(0, Math.round((100 - redemption) * 100) / 100);
}

export function formatDimensions(insights: Record<string, any>) {
  const root = asRecord(insights);
  const dims = { ...asRecord(root.dimensionsMm), ...asRecord(asRecord(root.specs).dimensionsMm) };
  const length = firstInsightValue({ ...root, ...dims }, ['lengthMm', 'length', 'depth']);
  const width = firstInsightValue({ ...root, ...dims }, ['widthMm', 'width']);
  const height = firstInsightValue({ ...root, ...dims }, ['heightMm', 'height']);
  if (length == null && width == null && height == null) return '-';
  return `${length || '?'} x ${width || '?'} x ${height || '?'} mm`;
}

export function getDisplayImages(item: BatchItem): string[] {
  const wm = item.metadata?.watermarkedImages;
  if (Array.isArray(wm) && wm.length) return wm;
  return Array.isArray(item.images) ? item.images : [];
}
