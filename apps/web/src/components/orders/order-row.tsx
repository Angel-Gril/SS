'use client';

import { memo, useState } from 'react';
import { Ban, ExternalLink, Palette, Printer, Send, Tag } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { TableCell, TableRow } from '@/components/ui/table';
import { cn, formatCurrency, formatOrderAmount } from '@/lib/utils';
import { describeSubstatus } from '@/lib/ozon-substatus';
import { defaultTrackUrl } from '@/lib/tracking';
import { trackFeatureUse } from '@/lib/telemetry';
import {
  isOrderAwaitingSellerShipment,
  isOrderStockPrepared,
  resolveOrderFulfillmentStage,
} from 'shared/order-fulfillment-stage';
import {
  formatLogisticsTimestamp,
  getCnyOrderItemTotal,
  getOzonProductUrl,
  type Order,
  type ServiceTag,
  type ShipmentCountdownOrder,
  type UserColorTag,
} from './order-types';

export const OrderStatusBadge = memo(function OrderStatusBadge({
  status,
  platform,
  subStatus,
  className,
}: {
  status: string;
  platform?: string;
  subStatus?: string | null;
  className?: string;
}) {
  const map: Record<
    string,
    { label: string; variant: 'success' | 'warning' | 'secondary' | 'destructive' | 'default' }
  > = {
    awaiting_packaging: { label: '待打包', variant: 'warning' },
    awaiting_deliver: { label: '待发货', variant: 'warning' },
    delivering: { label: '配送中', variant: 'default' },
    delivered: { label: '已送达', variant: 'success' },
    cancelled: { label: '已取消', variant: 'destructive' },
  };
  const yandexMap: Record<
    string,
    { label: string; variant: 'success' | 'warning' | 'secondary' | 'destructive' | 'default' }
  > = {
    PROCESSING: { label: '处理中', variant: 'warning' },
    DELIVERY: { label: '配送中', variant: 'default' },
    PICKUP: { label: '待取货', variant: 'default' },
    DELIVERED: { label: '已送达', variant: 'success' },
    CANCELLED: { label: '已取消', variant: 'destructive' },
    RETURNED: { label: '已退回', variant: 'destructive' },
    PARTIALLY_RETURNED: { label: '部分退回', variant: 'destructive' },
    PENDING: { label: '待处理', variant: 'warning' },
  };
  const nativeStatus = subStatus?.startsWith('yandex:') ? subStatus.split(':')[1] : status;
  const info =
    platform === 'YANDEX'
      ? yandexMap[nativeStatus || status] || map[status] || { label: status, variant: 'secondary' as const }
      : map[status] || { label: status, variant: 'secondary' as const };
  return (
    <Badge variant={info.variant} className={cn('whitespace-nowrap', className)}>
      {info.label}
    </Badge>
  );
});

const ShipmentCountdownMini = memo(function ShipmentCountdownMini({
  order,
}: {
  order: ShipmentCountdownOrder;
}) {
  const shipmentDate = order.shipmentDate;
  if (!shipmentDate) return null;
  if (!isOrderAwaitingSellerShipment(order)) return null;

  const diff = new Date(shipmentDate).getTime() - Date.now();
  if (diff <= 0) {
    return <span className="whitespace-nowrap text-[10px] text-red-600 font-medium">已超时</span>;
  }
  const days = Math.floor(diff / (1000 * 60 * 60 * 24));
  const hours = Math.floor((diff % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));
  const isUrgent = diff < 24 * 60 * 60 * 1000;
  const text = days > 0 ? `剩${days}天${hours}时` : `剩${hours}小时`;
  return (
    <span className={`whitespace-nowrap text-[10px] font-medium ${isUrgent ? 'text-amber-600' : 'text-muted-foreground'}`}>
      {text}
    </span>
  );
});

const ProductImagePreview = memo(function ProductImagePreview({ items }: { items: any[] }) {
  const [hover, setHover] = useState(false);
  if (!items || items.length === 0) return <span className="text-muted-foreground">-</span>;

  const firstItem = items[0];
  const imageUrl =
    firstItem?.image || firstItem?.primary_image || firstItem?.picture || firstItem?.images?.[0];

  return (
    <div className="flex w-full min-w-0 items-start gap-2">
      {imageUrl ? (
        <div className="relative" onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)}>
          <img
            src={imageUrl}
            alt=""
            className="w-11 h-11 rounded border object-cover shrink-0"
            onError={(e) => {
              (e.target as HTMLImageElement).style.display = 'none';
            }}
          />
          {hover && (
            <div className="absolute z-50 left-12 top-0 p-1 bg-background border rounded-lg shadow-xl">
              <img src={imageUrl} alt="" className="w-[180px] h-[180px] rounded object-contain" />
              <div className="text-xs text-muted-foreground mt-1 px-1 truncate max-w-[180px]">
                {firstItem?.name}
              </div>
            </div>
          )}
        </div>
      ) : null}
      <div className="min-w-0 flex-1 overflow-hidden space-y-1">
        {items.slice(0, 2).map((item: any, i: number) => (
          <div key={i} className="min-w-0">
            <div className="flex min-w-0 items-start gap-1.5">
              {getOzonProductUrl(item) ? (
                <a
                  href={getOzonProductUrl(item)!}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={(e) => e.stopPropagation()}
                  className="block min-w-0 flex-1 truncate text-xs font-medium leading-5 hover:text-primary hover:underline"
                  title={item.name}
                >
                  {item.name || '-'}
                </a>
              ) : (
                <div className="min-w-0 flex-1 truncate text-xs font-medium leading-5" title={item.name}>
                  {item.name || '-'}
                </div>
              )}
              <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">
                x{item.quantity || 1}
              </span>
            </div>
            <div className="flex min-w-0 items-center gap-x-2 overflow-hidden text-[10px] text-muted-foreground">
              {(item.offer_id || item.offerId) && (
                <span className="shrink-0">Offer {item.offer_id || item.offerId}</span>
              )}
              {item.sku && <span className="min-w-0 truncate">SKU {item.sku}</span>}
              {item.price && (
                <span className="shrink-0">
                  {item.price} {item.currency_code || item.currency || 'RUB'}
                </span>
              )}
              {item.sourcePurchaseUrl && (
                <a
                  href={item.sourcePurchaseUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={(e) => {
                    e.stopPropagation();
                    trackFeatureUse('order_one_click_purchase', '/orders');
                  }}
                  className="shrink-0 rounded border border-amber-300 bg-amber-50 px-1.5 py-0 text-[10px] font-medium text-amber-800 hover:bg-amber-100"
                  title={`跳转原货源一键采购${item.sourceCostCny ? `（参考进价 ¥${item.sourceCostCny}）` : ''}`}
                >
                  采购{item.sourcePlatform ? ` ${String(item.sourcePlatform).toUpperCase()}` : ''}
                </a>
              )}
            </div>
          </div>
        ))}
        {items.length > 2 && <div className="text-xs text-muted-foreground">+{items.length - 2} 件</div>}
      </div>
    </div>
  );
});

export interface OrderTableRowProps {
  order: Order;
  selected: boolean;
  isBlacklisted?: boolean;
  stockBusy: boolean;
  stockPending: boolean;
  userColorTagMap: Map<string, UserColorTag>;
  serviceTagMap: Map<string, ServiceTag>;
  formatCompactDate: (value: string | Date) => string;
  onToggleSelect: (orderId: string) => void;
  onOpenDetail: (orderId: string) => void;
  onOpenUserTag: (order: Order) => void;
  onOpenServiceTag: (order: Order) => void;
  onMarkStockReady: (order: Order) => void;
  onOpenShip: (order: Order) => void;
  onOpenLabel: (order: Order) => void;
  onOpenCancel: (order: Order) => void;
  onOpenYandex: (selection: { id: string; shopId: string }) => void;
}

export const OrderTableRow = memo(function OrderTableRow({
  order,
  selected,
  isBlacklisted,
  stockBusy,
  stockPending,
  userColorTagMap,
  serviceTagMap,
  formatCompactDate,
  onToggleSelect,
  onOpenDetail,
  onOpenUserTag,
  onOpenServiceTag,
  onMarkStockReady,
  onOpenShip,
  onOpenLabel,
  onOpenCancel,
  onOpenYandex,
}: OrderTableRowProps) {
  const canShip = order.status === 'awaiting_packaging' || order.status === 'awaiting_deliver';
  const canCancel = order.status !== 'delivered' && order.status !== 'cancelled';

  const resolvedUserTags = (order.userColorTags || [])
    .map((tagId) => userColorTagMap.get(tagId))
    .filter((tag): tag is UserColorTag => Boolean(tag));
  const visibleUserTags = resolvedUserTags.slice(0, 1);
  const hiddenUserTagCount = resolvedUserTags.length - visibleUserTags.length;

  const resolvedServiceTags = (order.serviceTags || [])
    .map((tagId) => serviceTagMap.get(tagId))
    .filter((tag): tag is ServiceTag => Boolean(tag));
  const visibleServiceTags = resolvedServiceTags.slice(0, 1);
  const hiddenServiceTagCount = resolvedServiceTags.length - visibleServiceTags.length;

  const primaryTracking = order.trackingNumber || order.internationalTrackingNumber || order.postingNumber;
  const externalTrackNumber = order.trackingNumber || order.internationalTrackingNumber;
  const amount = formatOrderAmount(order.totalAmount, order.currency, order.totalAmountCny);
  const itemTotalCny = getCnyOrderItemTotal(order.items);

  const meta = describeSubstatus(order.subStatus);
  const fulfillmentStage = resolveOrderFulfillmentStage(order);
  const showStatus = Boolean(order.subStatus && meta.phase !== 'unknown');
  const latestTime =
    order.warehouseScanOutAt
    || order.deliveringDate
    || order.warehouseScanInAt
    || order.stockPreparedAt
    || order.inProcessAt;
  const formattedTime = latestTime ? formatLogisticsTimestamp(latestTime) : null;
  const hasDomesticTracking = Boolean(order.domesticTrackingNumber);
  const hasInternationalTracking = Boolean(externalTrackNumber);
  const stockPrepared =
    order.shop.platform === 'OZON' ? isOrderStockPrepared(order) : Boolean(order.stockPreparedAt);

  return (
    <TableRow className={cn('align-top', selected && 'bg-muted/30')}>
      <TableCell className="px-2.5 py-2">
        <input
          type="checkbox"
          checked={selected}
          onChange={() => onToggleSelect(order.id)}
          className="rounded border-input"
        />
      </TableCell>
      <TableCell className="px-2.5 py-2 text-xs">
        <div className="flex items-center gap-1.5 min-w-0">
          <button
            type="button"
            className="block max-w-full truncate font-mono text-left text-[12px] font-medium hover:text-primary hover:underline"
            onClick={() => onOpenDetail(order.id)}
            title={order.postingNumber || order.platformOrderId}
          >
            {order.postingNumber || order.platformOrderId}
          </button>
          {isBlacklisted && (
            <Badge variant="destructive" className="h-4 shrink-0 whitespace-nowrap px-1 text-[10px]">
              黑名单
            </Badge>
          )}
        </div>
        <div className="mt-1 flex min-w-0 items-center gap-1.5 overflow-hidden whitespace-nowrap">
          <Badge variant="outline" className="h-5 shrink-0 px-1.5 text-[10px]">
            {order.shop.platform}
          </Badge>
          <span className="min-w-0 truncate text-muted-foreground" title={order.shop.name}>
            {order.shop.name}
          </span>
        </div>
      </TableCell>
      <TableCell className="min-w-0 px-2.5 py-2">
        {order.items && Array.isArray(order.items) ? <ProductImagePreview items={order.items} /> : '-'}
      </TableCell>
      <TableCell className="whitespace-nowrap px-2.5 py-2 text-right tabular-nums font-medium">
        <div
          className="space-y-0.5 leading-5"
          title={amount.isApprox ? `原币 ${amount.original}（估算汇率）` : `原币 ${amount.original}`}
        >
          <div>{amount.display}</div>
          {itemTotalCny != null && order.currency !== 'CNY' ? (
            <div className="text-[11px] text-muted-foreground font-normal">
              下单商品价 {formatCurrency(itemTotalCny, 'CNY')}
            </div>
          ) : null}
          {order.currency !== 'CNY' ? (
            <div className="text-[11px] text-muted-foreground font-normal">
              {amount.isApprox ? '≈ ' : ''}
              {amount.original}
            </div>
          ) : null}
        </div>
      </TableCell>
      <TableCell className="px-2.5 py-2">
        <div className="flex flex-col items-start gap-1 whitespace-nowrap">
          <span className="text-[9px] font-medium uppercase text-muted-foreground">
            {order.shop.platform === 'YANDEX' ? 'Yandex 状态' : 'Ozon 状态'}
          </span>
          <OrderStatusBadge
            status={order.status}
            platform={order.shop.platform}
            subStatus={order.subStatus}
            className="h-5 px-1.5 text-[10px]"
          />
          <ShipmentCountdownMini order={order} />
        </div>
      </TableCell>
      <TableCell className="px-2.5 py-2">
        <div className="flex min-w-0 items-center gap-1 whitespace-nowrap">
          {visibleUserTags.length > 0 ? (
            <>
              {visibleUserTags.map((tag) => (
                <span
                  key={tag.id}
                  className="inline-flex min-w-0 max-w-[76px] items-center gap-1 rounded-full px-1.5 py-0.5 text-[10px] font-medium"
                  style={{ backgroundColor: `${tag.color}1F`, color: tag.color }}
                  title={tag.name}
                >
                  <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ backgroundColor: tag.color }} />
                  <span className="truncate">{tag.name}</span>
                </span>
              ))}
              {hiddenUserTagCount > 0 && (
                <span className="shrink-0 rounded-full bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">
                  +{hiddenUserTagCount}
                </span>
              )}
            </>
          ) : (
            <span className="text-[11px] text-muted-foreground">未标记</span>
          )}
          <button
            type="button"
            onClick={() => onOpenUserTag(order)}
            className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            title="设置个人标记"
          >
            <Palette className="h-3 w-3" />
          </button>
        </div>
      </TableCell>
      <TableCell className="px-2.5 py-2">
        <div className="flex min-w-0 items-center gap-1 whitespace-nowrap">
          {visibleServiceTags.length > 0 ? (
            <>
              {visibleServiceTags.map((tag) => (
                <span
                  key={tag.id}
                  className="inline-flex min-w-0 max-w-[76px] items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[10px] font-medium"
                  style={{ backgroundColor: tag.color + '20', color: tag.color }}
                  title={tag.name}
                >
                  <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ backgroundColor: tag.color }} />
                  <span className="truncate">{tag.name}</span>
                </span>
              ))}
              {hiddenServiceTagCount > 0 && (
                <span className="shrink-0 rounded-full bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">
                  +{hiddenServiceTagCount}
                </span>
              )}
            </>
          ) : (
            <span className="text-[11px] text-muted-foreground">未设置</span>
          )}
          <button
            type="button"
            onClick={() => onOpenServiceTag(order)}
            className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            title="设置服务标签"
          >
            <Tag className="h-3 w-3" />
          </button>
        </div>
      </TableCell>
      <TableCell className="px-2.5 py-2 text-xs">
        <div className="min-w-0 space-y-1">
          <div className="text-[9px] font-medium uppercase text-muted-foreground">ERP 履约</div>
          <div className="flex min-w-0 items-center gap-1.5 whitespace-nowrap">
            <Badge variant={fulfillmentStage.variant} className="h-5 shrink-0 px-1.5 text-[10px]">
              {fulfillmentStage.label}
            </Badge>
            {showStatus && formattedTime && (
              <span className="truncate text-[10px] text-muted-foreground">{formattedTime}</span>
            )}
          </div>
          {showStatus && (
            <div className="min-w-0 truncate text-[11px] font-medium" title={meta.text}>
              {meta.text}
            </div>
          )}
          {primaryTracking && (
            <a
              href={defaultTrackUrl(primaryTracking)}
              target="_blank"
              rel="noopener noreferrer"
              onClick={(e) => e.stopPropagation()}
              className="inline-flex max-w-full items-center gap-1 rounded border bg-background px-1.5 py-0.5 font-mono text-[11px] hover:border-primary/40 hover:bg-primary/5 hover:text-primary"
              title="打开 Ozon 物流追踪"
            >
              <span className="truncate">{primaryTracking}</span>
              <ExternalLink className="h-2.5 w-2.5 shrink-0" />
            </a>
          )}
          {order.shippingMethod && (
            <div className="truncate text-[10px] text-muted-foreground" title={order.shippingMethod}>
              {order.shippingMethod}
            </div>
          )}
          <div className="flex items-center gap-1.5 overflow-hidden whitespace-nowrap text-[10px]">
            {hasDomesticTracking && (
              <a
                href={`https://global.cainiao.com/detail.htm?mailNoList=${encodeURIComponent(order.domesticTrackingNumber!)}`}
                target="_blank"
                rel="noopener noreferrer"
                onClick={(e) => e.stopPropagation()}
                className="inline-flex shrink-0 items-center gap-0.5 rounded border bg-background px-1 py-0.5 normal-case transition-colors hover:border-primary/40 hover:bg-primary/5 hover:text-primary"
                title="在菜鸟国际查询国内物流"
              >
                菜鸟国际
                <ExternalLink className="h-2.5 w-2.5" />
              </a>
            )}
            {hasInternationalTracking && (
              <a
                href={`https://t.17track.net/zh-cn#nums=${encodeURIComponent(externalTrackNumber!)}`}
                target="_blank"
                rel="noopener noreferrer"
                onClick={(e) => e.stopPropagation()}
                className="inline-flex shrink-0 items-center gap-0.5 rounded border bg-background px-1 py-0.5 normal-case transition-colors hover:border-primary/40 hover:bg-primary/5 hover:text-primary"
                title="在 17TRACK 查询国际物流"
              >
                17TRACK
                <ExternalLink className="h-2.5 w-2.5" />
              </a>
            )}
          </div>
        </div>
      </TableCell>
      <TableCell className="whitespace-nowrap px-2.5 py-2 text-xs text-muted-foreground">
        <div className="space-y-0.5 leading-5">
          <div>
            <span className="text-muted-foreground/80">创建</span> {formatCompactDate(order.createdAt)}
          </div>
          {order.labelPrintedAt && (
            <div>
              <span className="text-muted-foreground/80">面单</span> {formatCompactDate(order.labelPrintedAt)}
            </div>
          )}
          {order.shipmentDate && (
            <div>
              <span className="text-muted-foreground/80">截止</span> {formatCompactDate(order.shipmentDate)}
            </div>
          )}
        </div>
      </TableCell>
      <TableCell className="whitespace-nowrap px-2.5 py-2 text-right">
        <div className="flex items-center justify-end gap-1">
          {order.shop.platform !== 'OZON' && order.shop.platform !== 'YANDEX' && (
            <Button
              size="icon"
              variant="ghost"
              className="h-7 w-7"
              disabled={!canShip}
              title={canShip ? '发货' : '当前状态不可发货'}
              onClick={() => onOpenShip(order)}
            >
              <Send className="h-3.5 w-3.5" />
            </Button>
          )}
          {order.shop.platform === 'YANDEX' ? (
            <Button
              size="sm"
              variant="outline"
              className="h-7 px-2 text-[10px]"
              onClick={() => onOpenYandex({ id: order.id, shopId: order.shopId })}
            >
              处理订单
            </Button>
          ) : (
            <>
              <Button
                size="sm"
                variant="outline"
                className="h-7 px-2 text-[10px]"
                disabled={
                  stockBusy
                  || stockPrepared
                  || order.status === 'cancelled'
                  || order.status === 'delivered'
                  || order.fulfillmentStage === 'warehouse_processing'
                  || order.fulfillmentStage === 'delivering'
                }
                title={
                  isOrderStockPrepared(order)
                    ? 'Ozon 已确认备货'
                    : stockPending
                      ? '只查询上次备货结果，不重复提交'
                      : '确认备货后进入国内在途'
                }
                onClick={() => onMarkStockReady(order)}
              >
                {stockBusy
                  ? '确认中…'
                  : stockPrepared
                    ? '已备货'
                    : stockPending
                      ? '核对备货'
                      : '确认备货'}
              </Button>
              <Button
                size="icon"
                variant="ghost"
                className="h-7 w-7"
                disabled={!order.postingNumber || order.shop.platform !== 'OZON'}
                title="面单预览/打印"
                onClick={() => onOpenLabel(order)}
              >
                <Printer className="h-3.5 w-3.5" />
              </Button>
              <Button
                size="icon"
                variant="ghost"
                className="h-7 w-7"
                disabled={!canCancel}
                title={canCancel ? '取消订单' : '当前状态不可取消'}
                onClick={() => onOpenCancel(order)}
              >
                <Ban className="h-3.5 w-3.5 text-destructive" />
              </Button>
            </>
          )}
        </div>
      </TableCell>
    </TableRow>
  );
});
