'use client';

import { useEffect, useState } from 'react';
import { AlertTriangle, Ban, Clock, ExternalLink, Loader2, Send } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { toast } from '@/components/ui/use-toast';
import { api } from '@/lib/api';
import { formatCurrency, formatDate, formatOrderAmount } from '@/lib/utils';
import { describeSubstatus, PHASE_COLORS } from '@/lib/ozon-substatus';
import { isOrderAwaitingSellerShipment } from 'shared/order-fulfillment-stage';
import { OrderFulfillmentProgress } from '@/components/orders/fulfillment-progress';
import { OrderStatusBadge } from './order-row';
import {
  formatInternationalDisplayStatus,
  getCnyOrderItemTotal,
  type Order,
  type ShipmentCountdownOrder,
} from './order-types';

function ShipmentCountdown({ order }: { order: ShipmentCountdownOrder }) {
  const [now, setNow] = useState(Date.now());
  const shipmentDate = order.shipmentDate;

  useEffect(() => {
    if (!shipmentDate) return;
    const timer = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, [shipmentDate]);

  if (!shipmentDate) return null;
  if (!isOrderAwaitingSellerShipment(order)) return null;

  const deadline = new Date(shipmentDate).getTime();
  const diff = deadline - now;
  if (diff <= 0) {
    return (
      <div className="flex items-center gap-2 px-3 py-2 rounded-md bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800">
        <AlertTriangle className="h-4 w-4 text-red-600" />
        <span className="text-sm font-medium text-red-700 dark:text-red-300">已超时！请立即发货</span>
      </div>
    );
  }

  const days = Math.floor(diff / (1000 * 60 * 60 * 24));
  const hours = Math.floor((diff % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));
  const minutes = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));

  const isUrgent = diff < 24 * 60 * 60 * 1000;
  const bgClass = isUrgent
    ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800'
    : 'bg-blue-50 dark:bg-blue-950/30 border-blue-200 dark:border-blue-800';
  const textClass = isUrgent
    ? 'text-amber-700 dark:text-amber-300'
    : 'text-blue-700 dark:text-blue-300';

  return (
    <div className={`flex items-center gap-2 px-3 py-2 rounded-md border ${bgClass}`}>
      <Clock className="h-4 w-4 shrink-0" />
      <span className={`text-sm font-medium ${textClass}`}>
        发货剩余 {days > 0 ? `${days}天` : ''}{hours}小时{minutes}分钟
      </span>
      <span className="text-xs text-muted-foreground ml-auto">
        截止 {new Date(shipmentDate).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })}
      </span>
    </div>
  );
}

function TrackingTimeline({
  orderId,
  postingNumber,
  trackingNumber,
}: {
  orderId: string;
  postingNumber: string | null;
  trackingNumber: string | null;
}) {
  const [events, setEvents] = useState<
    { id: string; substatus: string; statusText: string; occurredAt: string }[]
  >([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    api.get(`/api/orders/${orderId}/tracking`).then((res: any) => {
      if (res.code === 1 && res.data?.events) setEvents(res.data.events);
      setLoading(false);
    });
  }, [orderId]);

  if (loading) {
    return (
      <div className="p-3 flex justify-center">
        <Loader2 className="h-4 w-4 animate-spin" />
      </div>
    );
  }

  return (
    <div className="p-3 space-y-2">
      {trackingNumber && (
        <div className="flex items-center gap-2 text-xs pb-2 border-b">
          <span className="text-muted-foreground">运单号：</span>
          <span className="font-mono">{trackingNumber}</span>
          {postingNumber && (
            <a
              href={`https://tracking.ozon.ru/?track=${encodeURIComponent(postingNumber)}&local=zh-Hans`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-0.5 text-[10px] px-1.5 py-0.5 rounded border hover:bg-primary/5 hover:border-primary/40 hover:text-primary transition-colors"
            >
              OZON Track <ExternalLink className="h-2.5 w-2.5" />
            </a>
          )}
        </div>
      )}
      {events.length === 0 ? (
        <div className="text-xs text-muted-foreground text-center py-2">暂无物流事件</div>
      ) : (
        <div className="relative pl-4 space-y-2">
          <div className="absolute left-[5px] top-1 bottom-1 w-px bg-border" />
          {events.map((ev, i) => {
            const meta = describeSubstatus(ev.substatus);
            return (
              <div key={ev.id} className="relative flex items-start gap-2">
                <div
                  className={`absolute left-[-13px] top-1 w-2.5 h-2.5 rounded-full border-2 ${
                    i === 0 ? 'bg-primary border-primary' : 'bg-background border-muted-foreground/40'
                  }`}
                />
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <span className={`text-xs font-medium ${i === 0 ? 'text-foreground' : 'text-muted-foreground'}`}>
                      {ev.statusText}
                    </span>
                    <span className={`text-[10px] px-1.5 py-0.5 rounded ${PHASE_COLORS[meta.phase]}`}>
                      {meta.phase === 'in_transit' ? '运输中' : meta.phase === 'delivered' ? '已完成' : ''}
                    </span>
                  </div>
                  <div className="text-[10px] text-muted-foreground">{formatDate(ev.occurredAt)}</div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function OrderDetailDialog({
  orderId,
  onClose,
}: {
  orderId: string | null;
  onClose: () => void;
}) {
  const [detail, setDetail] = useState<any>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!orderId) {
      setDetail(null);
      return;
    }
    setLoading(true);
    api.get(`/api/orders/${orderId}`).then((res: any) => {
      if (res.code === 1 && res.data) setDetail(res.data);
      setLoading(false);
    });
  }, [orderId]);

  const items: any[] = detail?.items || [];
  const buyer = detail?.buyerInfo as any;
  const shipping = detail?.shippingInfo as any;

  return (
    <Dialog open={!!orderId} onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-w-3xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>订单详情</DialogTitle>
        </DialogHeader>
        {loading ? (
          <div className="py-12 flex justify-center">
            <Loader2 className="h-6 w-6 animate-spin" />
          </div>
        ) : detail ? (
          <div className="space-y-5">
            <div className="grid grid-cols-2 gap-3 text-sm">
              <div>
                <span className="text-muted-foreground">订单号：</span>
                <span className="font-mono">{detail.postingNumber || detail.platformOrderId}</span>
              </div>
              <div>
                <span className="text-muted-foreground">状态：</span>
                <OrderStatusBadge status={detail.status} />
                {detail.subStatus && (
                  <span className="ml-2 text-xs text-muted-foreground">({detail.subStatus})</span>
                )}
              </div>
              <div>
                <span className="text-muted-foreground">店铺：</span>
                <Badge variant="outline">{detail.shop?.platform}</Badge>
                <span className="ml-1.5">{detail.shop?.name}</span>
              </div>
              <div>
                <span className="text-muted-foreground">订单成交额：</span>
                {(() => {
                  const f = formatOrderAmount(detail.totalAmount, detail.currency, detail.totalAmountCny);
                  const itemTotalCny = getCnyOrderItemTotal(detail.items);
                  return (
                    <span className="font-medium" title={`原币 ${f.original}${f.isApprox ? '（估算汇率）' : ''}`}>
                      <span>{f.display}</span>
                      {itemTotalCny != null && detail.currency !== 'CNY' ? (
                        <span className="ml-2 text-xs text-muted-foreground font-normal">
                          下单商品价 {formatCurrency(itemTotalCny, 'CNY')}
                        </span>
                      ) : null}
                      {detail.currency !== 'CNY' ? (
                        <span className="ml-1 text-xs text-muted-foreground font-normal">
                          ({f.isApprox ? '≈ ' : ''}
                          {f.original})
                        </span>
                      ) : null}
                    </span>
                  );
                })()}
              </div>
              <div>
                <span className="text-muted-foreground">物流单号：</span>
                <span className="font-mono">{detail.trackingNumber || '-'}</span>
              </div>
              <div>
                <span className="text-muted-foreground">物流方式：</span>
                <span>{detail.shippingMethod || '-'}</span>
              </div>
            </div>

            <ShipmentCountdown order={detail} />

            <div className="border rounded-md">
              <div className="px-3 py-2 text-xs font-medium border-b bg-muted/40">履约流程</div>
              <div className="px-4 py-2">
                <OrderFulfillmentProgress order={detail} />
              </div>
            </div>

            <div className="border rounded-md">
              <div className="px-3 py-2 text-xs font-medium border-b bg-muted/40">物流追踪</div>
              <TrackingTimeline
                orderId={detail.id}
                postingNumber={detail.postingNumber}
                trackingNumber={detail.trackingNumber}
              />
            </div>

            <div className="border rounded-md">
              <div className="px-3 py-2 text-xs font-medium border-b bg-muted/40">时间线</div>
              <div className="p-3 grid grid-cols-2 gap-2 text-xs">
                <div><span className="text-muted-foreground">创建：</span>{formatDate(detail.createdAt)}</div>
                <div><span className="text-muted-foreground">受理：</span>{detail.inProcessAt ? formatDate(detail.inProcessAt) : '-'}</div>
                <div><span className="text-muted-foreground">发货截止：</span>{detail.shipmentDate ? formatDate(detail.shipmentDate) : '-'}</div>
                <div><span className="text-muted-foreground">面单打印：</span>{detail.labelPrintedAt ? formatDate(detail.labelPrintedAt) : '-'}</div>
                <div><span className="text-muted-foreground">配送：</span>{detail.deliveringDate ? formatDate(detail.deliveringDate) : '-'}</div>
                <div><span className="text-muted-foreground">送达：</span>{detail.deliveredAt ? formatDate(detail.deliveredAt) : '-'}</div>
                <div><span className="text-muted-foreground">更新：</span>{detail.updatedAt ? formatDate(detail.updatedAt) : '-'}</div>
              </div>
            </div>

            {(detail.domesticTrackingNumber || detail.internationalTrackingNumber || detail.purchaseOrderId) && (
              <div className="border rounded-md">
                <div className="px-3 py-2 text-xs font-medium border-b bg-muted/40">物流绑定</div>
                <div className="p-3 grid grid-cols-2 gap-2 text-xs">
                  <div>
                    <span className="text-muted-foreground">国内快递：</span>
                    {detail.domesticCarrier ? `${detail.domesticCarrier} ${detail.domesticTrackingNumber}` : '-'}
                  </div>
                  <div>
                    <span className="text-muted-foreground">国内状态：</span>
                    {detail.domesticStatus === 'shipped' ? '已发出' : detail.domesticStatus === 'received' ? '已签收' : '待发货'}
                  </div>
                  <div>
                    <span className="text-muted-foreground">国际物流：</span>
                    {detail.internationalCarrier ? `${detail.internationalCarrier} ${detail.internationalTrackingNumber}` : '-'}
                  </div>
                  <div>
                    <span className="text-muted-foreground">国际状态：</span>
                    {formatInternationalDisplayStatus(detail)}
                  </div>
                  {detail.purchaseOrderId && (
                    <div><span className="text-muted-foreground">采购单号：</span>{detail.purchaseOrderId}</div>
                  )}
                  {detail.purchasePlatform && (
                    <div><span className="text-muted-foreground">采购平台：</span>{detail.purchasePlatform}</div>
                  )}
                </div>
              </div>
            )}

            {items.length > 0 && (
              <div className="border rounded-md">
                <div className="px-3 py-2 text-xs font-medium border-b bg-muted/40">商品明细 ({items.length})</div>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>商品名</TableHead>
                      <TableHead>SKU / Offer</TableHead>
                      <TableHead className="text-right">数量</TableHead>
                      <TableHead className="text-right">单价</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {items.map((it: any, i: number) => (
                      <TableRow key={i}>
                        <TableCell className="text-sm max-w-md truncate">{it.name || '-'}</TableCell>
                        <TableCell className="font-mono text-xs">
                          <div>{it.sku || '-'}</div>
                          {it.offer_id && <div className="text-muted-foreground">{it.offer_id}</div>}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">{it.quantity ?? 1}</TableCell>
                        <TableCell className="text-right tabular-nums">
                          {it.price ? `${it.price} ${it.currency_code || it.currency || detail.currency}` : '-'}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}

            {(buyer || shipping) && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {buyer && (
                  <div className="border rounded-md p-3 text-sm space-y-1.5">
                    <div className="text-xs font-medium mb-1">买家信息</div>
                    <div className="text-xs"><span className="text-muted-foreground">姓名：</span><span>{buyer.name || '匿名买家'}</span></div>
                    {buyer.phone && (
                      <div className="text-xs"><span className="text-muted-foreground">电话：</span><span className="font-mono">{buyer.phone}</span></div>
                    )}
                    <div className="text-[10px] text-muted-foreground pt-1 border-t mt-1.5">
                      OZON 出于隐私保护，可能仅返回首字母或脱敏号码
                    </div>
                  </div>
                )}
                {shipping && (
                  <div className="border rounded-md p-3 text-sm space-y-1.5">
                    <div className="text-xs font-medium mb-1">收货信息</div>
                    {(shipping.region || shipping.city || shipping.district) && (
                      <div className="text-xs">
                        <span className="text-muted-foreground">地区：</span>
                        <span>{[shipping.region, shipping.city, shipping.district].filter(Boolean).join(' / ')}</span>
                      </div>
                    )}
                    {shipping.address_tail && (
                      <div className="text-xs"><span className="text-muted-foreground">详细：</span><span>{shipping.address_tail}</span></div>
                    )}
                    {shipping.zip_code && (
                      <div className="text-xs"><span className="text-muted-foreground">邮编：</span><span className="font-mono">{shipping.zip_code}</span></div>
                    )}
                    {shipping.deliveryMethod && (
                      <div className="text-xs"><span className="text-muted-foreground">配送：</span><span>{shipping.deliveryMethod}</span></div>
                    )}
                    {shipping.warehouse && (
                      <div className="text-xs"><span className="text-muted-foreground">仓库：</span><span>{shipping.warehouse}</span></div>
                    )}
                    {shipping.tplProvider && (
                      <div className="text-xs"><span className="text-muted-foreground">承运商：</span><span>{shipping.tplProvider}</span></div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

export function ShipOrderDialog({
  order,
  onClose,
  onSuccess,
}: {
  order: Order | null;
  onClose: () => void;
  onSuccess: () => void;
}) {
  const [trackingNumber, setTrackingNumber] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    setTrackingNumber(order?.trackingNumber || '');
  }, [order?.id]);

  async function handleSubmit() {
    if (!order) return;
    setSubmitting(true);
    const res = await api.post(`/api/orders/${order.id}/ship`, {
      trackingNumber: trackingNumber || undefined,
    });
    setSubmitting(false);
    if (res.code === 1) {
      toast({ title: res.msg || '处理完成' });
      onSuccess();
    } else {
      toast({ title: res.msg || '发货失败', variant: 'destructive' });
    }
  }

  return (
    <Dialog open={!!order} onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>订单发货</DialogTitle>
        </DialogHeader>
        {order && (
          <div className="space-y-4">
            <div className="text-sm space-y-1">
              <div>
                <span className="text-muted-foreground">订单号：</span>
                <span className="font-mono">{order.postingNumber || order.platformOrderId}</span>
              </div>
              <div><span className="text-muted-foreground">店铺：</span>{order.shop.name}</div>
              <div>
                <span className="text-muted-foreground">订单成交额：</span>
                {(() => {
                  const f = formatOrderAmount(order.totalAmount, order.currency, order.totalAmountCny);
                  const itemTotalCny = getCnyOrderItemTotal(order.items);
                  return (
                    <span title={`原币 ${f.original}${f.isApprox ? '（估算汇率）' : ''}`}>
                      {f.display}
                      {itemTotalCny != null && order.currency !== 'CNY' ? (
                        <span className="ml-2 text-xs text-muted-foreground">
                          下单商品价 {formatCurrency(itemTotalCny, 'CNY')}
                        </span>
                      ) : null}
                      {order.currency !== 'CNY' ? (
                        <span className="ml-1 text-xs text-muted-foreground">
                          ({f.isApprox ? '≈ ' : ''}
                          {f.original})
                        </span>
                      ) : null}
                    </span>
                  );
                })()}
              </div>
            </div>
            <div className="space-y-1">
              <Label className="text-xs">物流单号 (可选)</Label>
              <Input
                value={trackingNumber}
                onChange={(e) => setTrackingNumber(e.target.value)}
                placeholder="留空则使用现有单号"
              />
            </div>
            <p className="text-xs text-muted-foreground">
              系统将根据订单中的商品自动生成 OZON FBS 发货包裹。
            </p>
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>取消</Button>
          <Button onClick={handleSubmit} disabled={submitting}>
            {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
            确认发货
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function CancelOrderDialog({
  order,
  onClose,
  onSuccess,
}: {
  order: Order | null;
  onClose: () => void;
  onSuccess: () => void;
}) {
  const [reasons, setReasons] = useState<{ id: number; title: string }[]>([]);
  const [reasonId, setReasonId] = useState<string>('');
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [loadingReasons, setLoadingReasons] = useState(false);

  useEffect(() => {
    if (!order) {
      setReasons([]);
      setReasonId('');
      setMessage('');
      return;
    }
    setLoadingReasons(true);
    api.get(`/api/orders/cancel-reasons?shopId=${order.shopId}`).then((res: any) => {
      if (res.code === 1 && res.data) {
        setReasons(res.data);
        if (res.data.length > 0) setReasonId(String(res.data[0].id));
      }
      setLoadingReasons(false);
    });
  }, [order?.id]);

  async function handleSubmit() {
    if (!order || !reasonId) return;
    setSubmitting(true);
    const res = await api.post(`/api/orders/${order.id}/cancel`, {
      reasonId: Number(reasonId),
      message: message || undefined,
    });
    setSubmitting(false);
    if (res.code === 1) {
      toast({ title: '订单已取消' });
      onSuccess();
    } else {
      toast({ title: res.msg || '取消失败', variant: 'destructive' });
    }
  }

  return (
    <Dialog open={!!order} onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>取消订单</DialogTitle>
        </DialogHeader>
        {order && (
          <div className="space-y-4">
            <div className="text-sm">
              <span className="text-muted-foreground">订单号：</span>
              <span className="font-mono">{order.postingNumber || order.platformOrderId}</span>
            </div>
            <div className="space-y-1">
              <Label className="text-xs">取消原因 *</Label>
              {loadingReasons ? (
                <div className="h-9 flex items-center text-xs text-muted-foreground">
                  <Loader2 className="h-3.5 w-3.5 animate-spin mr-2" /> 加载原因列表...
                </div>
              ) : (
                <select
                  value={reasonId}
                  onChange={(e) => setReasonId(e.target.value)}
                  className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                >
                  {reasons.length === 0 && <option value="">未获取到取消原因</option>}
                  {reasons.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.title}
                    </option>
                  ))}
                </select>
              )}
            </div>
            <div className="space-y-1">
              <Label className="text-xs">备注 (可选)</Label>
              <Input value={message} onChange={(e) => setMessage(e.target.value)} placeholder="额外说明" />
            </div>
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>关闭</Button>
          <Button variant="destructive" onClick={handleSubmit} disabled={submitting || !reasonId}>
            {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Ban className="h-4 w-4" />}
            确认取消
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
