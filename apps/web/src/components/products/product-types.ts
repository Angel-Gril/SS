export interface OzonProductErrorItem {
  code: string;
  level?: string;
  field?: string;
  attributeId?: number;
  label: string;
  description: string;
}

export interface Product {
  id: string;
  platformProductId: string | null;
  sku: string | null;
  offerId: string | null;
  title: string;
  price: string | null;
  oldPrice: string | null;
  currency: string;
  stock: number;
  weight: number | null;
  images: string[] | null;
  status: string | null;
  visibility: string | null;
  ozonStatusName?: string | null;
  ozonStatusDescription?: string | null;
  ozonModerateStatus?: string | null;
  ozonStatusTone?: OzonStatusTone | null;
  ozonErrors?: OzonProductErrorItem[];
  ozonModelCount?: number | null;
  hasOzonIssues?: boolean;
  warehouseStock?: number | null;
  syncStatus: string | null;
  categoryId: string | null;
  categoryTypeId?: string | null;
  categoryLabel?: string | null;
  commissionRate: string | null;
  minPrice: string | null;
  buyerPriceCny?: string | null;
  buyerSourcePlatform?: string | null;
  profitCny?: string | null;
  profitMarginPct?: string | null;
  profitTier?: ProductProfitFilter | null;
  ozonPriceIndexTier?: ProductProfitFilter | null;
  ozonPriceIndexColor?: 'red' | 'yellow' | 'green' | 'unknown' | null;
  marketingPrice?: string | null;
  competitorMinPrice?: string | null;
  competitorCurrency?: string | null;
  ozonCreatedAt: string | null;
  ozonUpdatedAt: string | null;
  lastOzonSyncAt: string | null;
  createdAt: string;
  updatedAt: string;
  platformSyncedAt?: string | null;
  platformStockKnown?: boolean;
  platformStatusName?: string | null;
}

export interface ProductListResponse {
  total: number;
  rows: Product[];
  lastSyncAt: string | null;
  statusFilter: ProductStatusFilter;
  statusCounts?: ProductStatusCounts;
}

export interface Shop {
  id: string;
  name: string;
  platform: string;
  status?: string;
}

export interface OzonWarehouse {
  warehouse_id: number;
  name: string;
}

export type BatchPriceMode = 'set' | 'multiply' | 'discount' | 'increase';
export type BatchPriceField = 'price' | 'oldPrice' | 'minPrice';
export type BatchAction = 'price' | 'stock' | 'archive' | 'restore';
export type ProductStatusFilter = 'current' | 'archived' | 'missing' | 'all';
export type ProductProfitFilter =
  | 'all'
  | 'unprofitable'
  | 'medium'
  | 'profitable'
  | 'very_profitable'
  | 'unknown';
export type OzonStatusTone = 'success' | 'warning' | 'danger' | 'muted' | 'info';
export type WarehouseStockMode = 'all' | 'in_stock' | 'out_of_stock';

export interface ProductStatusCounts {
  current: number;
  archived: number;
  missing: number;
  all: number;
}

export interface InlinePriceForm {
  price: string;
  oldPrice: string;
  minPrice: string;
}

export const PRODUCT_FILTERS_STORAGE_KEY = 'ss-erp:products:filters';

export const EMPTY_STATUS_COUNTS: ProductStatusCounts = {
  current: 0,
  archived: 0,
  missing: 0,
  all: 0,
};

export const PRODUCT_STATUS_TABS: Array<{ value: ProductStatusFilter; label: string }> = [
  { value: 'current', label: '当前商品' },
  { value: 'archived', label: '已归档' },
  { value: 'missing', label: '同步缺失' },
  { value: 'all', label: '全部记录' },
];

export const BATCH_PRICE_MODES: {
  value: BatchPriceMode;
  label: string;
  inputLabel: string;
  placeholder: string;
}[] = [
  { value: 'set', label: '统一价', inputLabel: '新价格 (RUB)', placeholder: '输入统一价格' },
  { value: 'multiply', label: '倍率', inputLabel: '价格倍率', placeholder: '例如 2 表示翻倍' },
  { value: 'discount', label: '折扣', inputLabel: '折扣比例 %', placeholder: '例如 30 表示降价30%' },
  { value: 'increase', label: '加价%', inputLabel: '加价比例 %', placeholder: '例如 20 表示涨价20%' },
];

export const PROFIT_FILTER_OPTIONS: Array<{ value: ProductProfitFilter; label: string }> = [
  { value: 'all', label: '收益：全部' },
  { value: 'unprofitable', label: '不利' },
  { value: 'medium', label: '中等' },
  { value: 'profitable', label: '有利' },
  { value: 'very_profitable', label: '超级有利' },
  { value: 'unknown', label: '未计算' },
];

export const OZON_PRICE_INDEX_FILTER_OPTIONS: Array<{ value: ProductProfitFilter; label: string }> = [
  { value: 'all', label: 'Ozon价格：全部' },
  { value: 'unprofitable', label: 'Ozon价格：不利' },
  { value: 'profitable', label: 'Ozon价格：有利' },
  { value: 'medium', label: 'Ozon价格：中等' },
  { value: 'very_profitable', label: 'Ozon价格：超级有利' },
  { value: 'unknown', label: 'Ozon价格：未检测' },
];

export function getOzonPriceIndexFilterLabel(value: ProductProfitFilter): string {
  return (
    OZON_PRICE_INDEX_FILTER_OPTIONS.find((option) => option.value === value)?.label.replace(
      'Ozon价格：',
      '',
    ) ?? '全部'
  );
}

export const BATCH_PRICE_FIELDS: Record<BatchPriceField, { label: string; shortLabel: string }> = {
  price: { label: '销售价', shortLabel: '售价' },
  oldPrice: { label: '划线价', shortLabel: '划线' },
  minPrice: { label: '最低价', shortLabel: '最低' },
};

export const PAGE_SIZE_OPTIONS = [10, 20, 50, 100];

export function readStoredProductFilters(): {
  shopId?: string;
  warehouseId?: number | null;
  warehouseStockMode?: WarehouseStockMode;
  statusFilter?: ProductStatusFilter;
  profitFilter?: ProductProfitFilter;
  ozonPriceIndexFilter?: ProductProfitFilter;
  pageSize?: number;
  priceMin?: string;
  priceMax?: string;
  weightMin?: string;
  weightMax?: string;
  stockMin?: string;
  stockMax?: string;
} {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(PRODUCT_FILTERS_STORAGE_KEY);
    if (!raw) return {};
    const data = JSON.parse(raw) as Record<string, unknown>;
    const statusFilter = ['current', 'archived', 'missing', 'all'].includes(
      String(data.statusFilter || ''),
    )
      ? (data.statusFilter as ProductStatusFilter)
      : undefined;
    const warehouseStockMode = ['all', 'in_stock', 'out_of_stock'].includes(
      String(data.warehouseStockMode || ''),
    )
      ? (data.warehouseStockMode as WarehouseStockMode)
      : data.warehouseInStockOnly === true
        ? 'in_stock'
        : undefined;
    const profitFilter = [
      'all',
      'unprofitable',
      'medium',
      'profitable',
      'very_profitable',
      'unknown',
    ].includes(String(data.profitFilter || ''))
      ? (data.profitFilter as ProductProfitFilter)
      : undefined;
    const ozonPriceIndexFilter = [
      'all',
      'unprofitable',
      'medium',
      'profitable',
      'very_profitable',
      'unknown',
    ].includes(String(data.ozonPriceIndexFilter || ''))
      ? (data.ozonPriceIndexFilter as ProductProfitFilter)
      : undefined;
    const pageSize = Number(data.pageSize);
    const warehouseId = Number(data.warehouseId);
    return {
      shopId: typeof data.shopId === 'string' ? data.shopId : undefined,
      warehouseId: Number.isFinite(warehouseId) && warehouseId > 0 ? warehouseId : null,
      warehouseStockMode,
      statusFilter,
      profitFilter,
      ozonPriceIndexFilter,
      pageSize: PAGE_SIZE_OPTIONS.includes(pageSize) ? pageSize : undefined,
      priceMin: typeof data.priceMin === 'string' ? data.priceMin : undefined,
      priceMax: typeof data.priceMax === 'string' ? data.priceMax : undefined,
      weightMin: typeof data.weightMin === 'string' ? data.weightMin : undefined,
      weightMax: typeof data.weightMax === 'string' ? data.weightMax : undefined,
      stockMin: typeof data.stockMin === 'string' ? data.stockMin : undefined,
      stockMax: typeof data.stockMax === 'string' ? data.stockMax : undefined,
    };
  } catch {
    return {};
  }
}

export function calculateProductBatchPreview(
  price: unknown,
  mode: BatchPriceMode,
  rawValue: string,
): number | null {
  const value = Number(rawValue);
  if (!Number.isFinite(value) || value <= 0) return null;
  if (mode === 'set') return Math.round(value * 100) / 100;
  const base = Number(price);
  if (!Number.isFinite(base) || base <= 0) return null;
  if (mode === 'multiply') return Math.round(base * value * 100) / 100;
  if (mode === 'discount') return value >= 100 ? null : Math.round(base * (1 - value / 100) * 100) / 100;
  return Math.round(base * (1 + value / 100) * 100) / 100;
}

const PRODUCT_DATE_FORMATTER = new Intl.DateTimeFormat('zh-CN', {
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
});

export function formatDateTime(value?: string | null): string {
  if (!value) return '-';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '-';
  return PRODUCT_DATE_FORMATTER.format(date);
}

export function toFiniteNumber(value: unknown): number | null {
  if (value == null || value === '') return null;
  const num = Number(value);
  return Number.isFinite(num) ? num : null;
}

export function compactCurrencySymbol(currency?: string | null): string {
  const code = String(currency || '').trim().toUpperCase();
  if (code === 'RUB') return '₽';
  if (code === 'USD') return '$';
  if (code === 'EUR') return '€';
  if (code === 'KZT') return '₸';
  return '¥';
}

export function formatCompactMoney(
  value: unknown,
  currency?: string | null,
  options: { minimumFractionDigits?: number; maximumFractionDigits?: number } = {},
): string | null {
  const num = toFiniteNumber(value);
  if (num == null) return null;
  return `${compactCurrencySymbol(currency)} ${num.toLocaleString('en-US', {
    minimumFractionDigits: options.minimumFractionDigits ?? 2,
    maximumFractionDigits: options.maximumFractionDigits ?? 2,
  })}`;
}

export function isProductMutable(product: Product): boolean {
  const visibility = String(product.visibility || '').toUpperCase();
  const syncStatus = String(product.syncStatus || '').toUpperCase();
  return (
    !!product.platformProductId &&
    visibility !== 'ARCHIVED' &&
    visibility !== 'MISSING' &&
    syncStatus !== 'MISSING'
  );
}

export function getDisplaySku(product: { sku?: string | null }): string | null {
  const sku = String(product.sku || '').trim();
  return sku && sku !== '0' ? sku : null;
}

export function getOzonProductUrl(product: Product): string | null {
  const id = String(product.platformProductId || '').trim();
  if (!/^\d+$/.test(id)) return null;
  return `https://www.ozon.ru/product/${id}`;
}
