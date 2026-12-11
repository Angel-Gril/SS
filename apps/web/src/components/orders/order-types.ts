import {
  AlertTriangle,
  Plane,
  ShoppingCart,
  Truck,
  Warehouse,
} from 'lucide-react';
import { resolveOrderFulfillmentStage } from 'shared/order-fulfillment-stage';
import type { ShopPlatformFilter } from '@/components/shops/platform-shop-filter';

export interface Order {
  id: string;
  shopId: string;
  platformOrderId: string;
  postingNumber: string | null;
  status: string;
  subStatus: string | null;
  totalAmount: string;
  totalAmountCny: string | null;
  currency: string;
  items: any[] | null;
  trackingNumber: string | null;
  shippingMethod: string | null;
  inProcessAt: string | null;
  shipmentDate: string | null;
  deliveringDate: string | null;
  deliveredAt: string | null;
  createdAt: string;
  domesticTrackingNumber: string | null;
  domesticCarrier: string | null;
  domesticStatus: string | null;
  internationalTrackingNumber: string | null;
  internationalCarrier: string | null;
  internationalStatus: string | null;
  purchaseOrderId: string | null;
  purchasePlatform: string | null;
  serviceTags: string[] | null;
  userColorTags: string[] | null;
  serviceFee: number | null;
  inspectionStatus: string | null;
  warehouseScanInAt: string | null;
  warehouseScanOutAt: string | null;
  labelPrintedAt: string | null;
  stockPreparedAt: string | null;
  fulfillmentStage: string | null;
  fulfillmentStatus: string | null;
  shop: { name: string; platform: string };
}

export interface ServiceTag {
  id: string;
  name: string;
  color: string;
  description: string | null;
  fee: string;
  needInspection: boolean;
}

export interface UserColorTag {
  id: string;
  name: string;
  color: string;
  description: string | null;
  sortOrder: number;
}

export interface PipelineStage {
  key: string;
  label: string;
  count: number;
  children?: Array<{ key: string; label: string; count: number }>;
}

export interface OrderStats {
  total: number;
  byStatus: Record<string, number>;
  todayOrders: number;
  todayRevenue: string;
}

export interface Shop {
  id: string;
  name: string;
  platform: string;
  status?: string;
  errorMessage?: string | null;
}

export type OrderSearchField = 'all' | 'posting' | 'tracking' | 'sku' | 'product' | 'purchase';
export type ShipmentUrgencyFilter = '' | 'overdue' | 'today' | 'tomorrow' | 'within3d';
export type HasTrackingFilter = '' | 'yes' | 'no';
export type PurchaseStateFilter = '' | 'linked' | 'unlinked';
export type OrderSortOption =
  | 'created_desc'
  | 'created_asc'
  | 'shipment_asc'
  | 'shipment_desc'
  | 'amount_desc'
  | 'amount_asc';

export interface SavedOrderFilter {
  id: string;
  name: string;
  platform?: ShopPlatformFilter;
  status: string;
  shopId: string;
  search: string;
  searchField: OrderSearchField;
  serviceTagId: string;
  userColorTagId: string;
  shipmentUrgency: ShipmentUrgencyFilter;
  hasTracking: HasTrackingFilter;
  subStatus: string;
  purchaseState: PurchaseStateFilter;
  shippingMethod: string;
  sort: OrderSortOption;
  startDate: string;
  endDate: string;
}

export type ShipmentCountdownOrder = Pick<
  Order,
  'status' | 'subStatus' | 'shipmentDate' | 'deliveringDate' | 'deliveredAt'
>;

export const SAVED_ORDER_FILTERS_KEY = 'savedOrderFilters';

export function defaultOrderStartDate() {
  const d = new Date();
  d.setDate(d.getDate() - 14);
  return d.toISOString().slice(0, 10);
}

export function defaultOrderEndDate() {
  return new Date().toISOString().slice(0, 10);
}

export const PIPELINE_ICONS: Record<string, any> = {
  purchased: ShoppingCart,
  domestic_transit: Truck,
  received: Warehouse,
  warehouse_processing: Warehouse,
  delivering: Plane,
  abnormal: AlertTriangle,
};

export const PIPELINE_LABELS: Record<string, string> = {
  purchased: '采购备货',
  domestic_transit: '国内在途',
  received: '到仓入库',
  warehouse_processing: '仓库处理',
  delivering: '出库发运',
  abnormal: '异常',
};

const COMPACT_DATE_FORMATTER = new Intl.DateTimeFormat('zh-CN', {
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
});

const LOGISTICS_DATE_FORMATTER = new Intl.DateTimeFormat('zh-CN', {
  year: '2-digit',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
});

export function formatOrderCompactDate(value: string | Date): string {
  const d = typeof value === 'string' ? new Date(value) : value;
  return COMPACT_DATE_FORMATTER.format(d);
}

export function formatLogisticsTimestamp(value: string | Date): string {
  const d = typeof value === 'string' ? new Date(value) : value;
  return LOGISTICS_DATE_FORMATTER.format(d).replace(/\//g, '.');
}

export function getOzonProductUrl(item: any): string | null {
  if (item?.platform === 'YANDEX') return null;
  const rawId = item?.sku ?? item?.product_id ?? item?.productId;
  const id = rawId == null ? '' : String(rawId).trim();
  if (!/^\d+$/.test(id)) return null;
  return `https://www.ozon.ru/product/${id}`;
}

/**
 * Sum the CNY item prices captured with the order. This is the historical
 * product-price view, not a replacement for the order's financial total.
 */
export function getCnyOrderItemTotal(items: unknown): number | null {
  if (!Array.isArray(items)) return null;
  let total = 0;
  let found = false;
  for (const item of items) {
    if (!item || typeof item !== 'object') continue;
    const row = item as Record<string, unknown>;
    const currency = String(row.currency_code ?? row.currency ?? '').trim().toUpperCase();
    const price = Number(row.price);
    const quantity = Number(row.quantity ?? 1);
    if (currency !== 'CNY' || !Number.isFinite(price) || !Number.isFinite(quantity)) continue;
    total += price * quantity;
    found = true;
  }
  return found ? Math.round(total * 100) / 100 : null;
}

export function formatInternationalDisplayStatus(order: any): string {
  const stage = resolveOrderFulfillmentStage(order);
  if (order.fulfillmentStatus === 'delivered') return '已送达';
  if (stage.key === 'delivering') return '出库发运';
  if (stage.key === 'warehouse_processing') return '仓库处理';
  if (order.internationalTrackingNumber || order.trackingNumber) return '国际单已生成';
  return '待发出';
}
