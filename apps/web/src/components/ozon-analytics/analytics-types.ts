export interface Shop {
  id: string;
  platform: string;
  name: string;
}

export interface AnalyticsItem {
  sku: number;
  name: string;
  image?: string;
  article?: string;
  soldCount: number;
  soldSum: number;
  salesDynamics: number;
  avgPrice: number;
  minSellerPrice: number;
  convToCartPdp: number;
  views: number;
  searchViews?: number;
  searchPosition?: number;
  stock: number;
  brand: string;
  category1: string;
  category3: string;
  sellerName: string;
  salesSchema: string;
  avgDeliveryDays: number;
  nullableCreateDate: string;
  variantId: number;
  cancellations?: number;
  returns?: number;
}

export interface SnapshotHistory {
  id: string;
  period: string;
  productCount: number;
  totalSales: string | null;
  totalOrders: number | null;
  syncedAt: string;
}

export interface AnalyticsData {
  latest: {
    id: string;
    shopId: string;
    period: string;
    data: AnalyticsItem[] | { type: string; items: AnalyticsItem[] };
    productCount: number;
    totalSales: string | null;
    totalOrders: number | null;
    syncedAt: string;
  } | null;
  history: SnapshotHistory[];
}

export type SortKey = 'soldCount' | 'soldSum' | 'convToCartPdp' | 'views' | 'stock' | 'avgPrice';
export type ActiveTab = 'what_to_sell' | 'graphs' | 'promotions';
export type V3SortKey = 'searchPosition' | 'searchViews' | 'orderedUnits' | 'revenue' | 'pdpViews' | 'convPdpViewsToCart' | 'cancelledUnits' | 'returnedUnits';
export type SortDir = 'asc' | 'desc';

export interface GraphsSnapshotData {
  type: 'graphs';
  version?: 'legacy' | 'v3';
  dateFrom: string;
  dateTo: string;
  prevFrom?: string;
  prevTo?: string;
  graph?: Array<{ dimensions: string[]; metrics: number[] }>;
  table?: Array<{ dimensions: string[]; metrics: number[] }>;
  metrics?: string[];
  graphData?: {
    items?: Array<{ points?: Array<{ metrics?: { revenue?: number; revenueV2?: any }; date?: string }>; prevPoints?: any[] }>;
    skuItems?: any[];
  };
  tableData?: {
    items?: Array<{
      productInfo?: { sku?: string; name?: string; article?: string; image?: string };
      metrics?: Record<string, number>;
    }>;
    nextOffset?: string;
  };
  totals?: { metrics?: Record<string, number> };
  recommendations?: { items?: Array<{ sku: string; recommendation: string }> } | null;
  salesFunnel?: { metricsData?: Array<{ dayMetrics?: { value?: number; difference?: number; compareValue?: number }; date?: string }> } | null;
}

export interface GraphsSnapshot {
  id: string;
  shopId: string;
  period: string;
  data: GraphsSnapshotData;
  productCount: number;
  totalSales: string | null;
  totalOrders: number | null;
  syncedAt: string;
}

export interface PromotionAction {
  id: number;
  title: string;
  dateStart: string | null;
  dateEnd: string | null;
  participatingProductsCount: number;
  potentialProductsCount: number;
  status: 'active' | 'upcoming' | 'finished' | 'unknown';
}

export interface PromotionProduct {
  productId: number;
  title: string;
  offerId: string | null;
  image: string | null;
  price: string | null;
  actionPrice: string | null;
  maxActionPrice: string | null;
  stock: number | null;
}

export interface PromotionProductsData {
  products: PromotionProduct[];
  total: number;
}

export function toFiniteNumber(value: unknown): number | null {
  if (value == null || value === '') return null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string') {
    const text = value.trim();
    if (!text || /^(-|—|не число|nan|not a number)$/i.test(text)) return null;
    const normalized = text.replace(/\s+/g, '').replace(/%/g, '').replace(',', '.');
    const num = Number(normalized);
    return Number.isFinite(num) ? num : null;
  }
  const num = Number(value);
  return Number.isFinite(num) ? num : null;
}

export function numericOrZero(value: unknown): number {
  return toFiniteNumber(value) ?? 0;
}

export function formatMetric(value: unknown, options?: Intl.NumberFormatOptions): string {
  const num = toFiniteNumber(value);
  return num == null ? '-' : num.toLocaleString('ru-RU', options);
}

export function formatPercentMetric(value: unknown): string {
  const num = toFiniteNumber(value);
  return num == null ? '-' : `${num.toLocaleString('ru-RU', { maximumFractionDigits: 2 })}%`;
}
