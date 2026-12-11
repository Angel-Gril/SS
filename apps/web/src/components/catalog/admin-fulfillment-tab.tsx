'use client';

import { useEffect, useState } from 'react';
import { Loader2, Truck, RefreshCw } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { toast } from '@/components/ui/use-toast';
import { api } from '@/lib/api';

interface FulfillmentOrder {
  id: string;
  postingNumber: string;
  status: string;
  domesticStatus: string | null;
  domesticCarrier: string | null;
  domesticTrackingNumber: string | null;
  catalogSkuCodes: string | null;
  supplyCostCny: number;
  totalAmount: number;
  currency: string;
  shopName: string;
  sellerId: string;
  sellerName: string;
  createdAt: string;
}

interface SellerSettlement {
  sellerId: string;
  sellerName: string;
  sellerEmail: string;
  orderCount: number;
  validOrderCount: number;
  shippedCount: number;
  pendingShipCount: number;
  totalSupplyCostCny: number;
}

interface FulfillmentResponse {
  summary: {
    totalOrders: number;
    validOrders: number;
    pendingShipOrders: number;
    shippedOrders: number;
    totalSupplyCostCny: number;
  };
  settlementBySeller: SellerSettlement[];
  orders: FulfillmentOrder[];
}

export function AdminCatalogFulfillmentTab() {
  const [month, setMonth] = useState(() => new Date().toISOString().slice(0, 7));
  const [statusFilter, setStatusFilter] = useState('all');
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<FulfillmentResponse | null>(null);

  const [shipOrder, setShipOrder] = useState<FulfillmentOrder | null>(null);
  const [carrier, setCarrier] = useState('中通快递');
  const [trackingNumber, setTrackingNumber] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    void loadOrders();
  }, [month, statusFilter]);

  async function loadOrders() {
    setLoading(true);
    const params = new URLSearchParams();
    if (month) params.set('month', month);
    if (statusFilter !== 'all') params.set('domesticStatus', statusFilter);
    const res = await api.get<FulfillmentResponse>(`/api/catalog/admin/fulfillment-orders?${params}`);
    if (res.code === 1 && res.data) setData(res.data);
    setLoading(false);
  }

  function openShipDialog(ord: FulfillmentOrder) {
    setShipOrder(ord);
    setCarrier(ord.domesticCarrier || '中通快递');
    setTrackingNumber(ord.domesticTrackingNumber || '');
  }

  async function handleShip() {
    if (!shipOrder) return;
    if (!carrier.trim() || !trackingNumber.trim()) {
      toast({ title: '请填写快递公司与快递单号', variant: 'destructive' });
      return;
    }
    setSubmitting(true);
    const res = await api.post(`/api/catalog/admin/fulfillment-orders/${shipOrder.id}/ship`, {
      domesticCarrier: carrier.trim(),
      domesticTrackingNumber: trackingNumber.trim(),
    });
    setSubmitting(false);
    if (res.code === 1) {
      toast({ title: '官方代发单号已回传卖家订单' });
      setShipOrder(null);
      void loadOrders();
    } else {
      toast({ title: '回填失败', description: res.msg, variant: 'destructive' });
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-2">
          <Label className="text-xs whitespace-nowrap">结算月份</Label>
          <Input type="month" value={month} onChange={(e) => setMonth(e.target.value)} className="w-40 h-9" />
        </div>
        <select
          className="h-9 rounded-md border bg-background px-3 text-sm"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
        >
          <option value="all">全部代发状态</option>
          <option value="pending">待发货</option>
          <option value="shipped">已发货</option>
          <option value="in_transit">运输中</option>
          <option value="received">已入仓</option>
        </select>
        <Button size="sm" variant="outline" onClick={() => loadOrders()} disabled={loading}>
          <RefreshCw className={`h-3.5 w-3.5 mr-1 ${loading ? 'animate-spin' : ''}`} /> 刷新
        </Button>
      </div>

      {data && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <Card><CardContent className="p-4"><div className="text-xs text-muted-foreground">代发有效订单</div><div className="text-xl font-bold mt-1 tabular-nums">{data.summary.validOrders}</div></CardContent></Card>
          <Card><CardContent className="p-4"><div className="text-xs text-muted-foreground">待代发发货</div><div className="text-xl font-bold mt-1 text-amber-600 tabular-nums">{data.summary.pendingShipOrders}</div></CardContent></Card>
          <Card><CardContent className="p-4"><div className="text-xs text-muted-foreground">已发/已入仓</div><div className="text-xl font-bold mt-1 text-green-600 tabular-nums">{data.summary.shippedOrders}</div></CardContent></Card>
          <Card><CardContent className="p-4"><div className="text-xs text-muted-foreground">应结供货成本 (CNY)</div><div className="text-xl font-bold mt-1 tabular-nums">¥{data.summary.totalSupplyCostCny.toFixed(2)}</div></CardContent></Card>
        </div>
      )}

      {data && data.settlementBySeller.length > 0 && (
        <Card>
          <CardHeader className="py-3 px-4"><CardTitle className="text-sm">按卖家代发结算汇总</CardTitle></CardHeader>
          <CardContent className="p-0 overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>卖家</TableHead>
                  <TableHead className="text-right">有效单数</TableHead>
                  <TableHead className="text-right">待发货</TableHead>
                  <TableHead className="text-right">已发货</TableHead>
                  <TableHead className="text-right">应结供货款 (CNY)</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.settlementBySeller.map((s) => (
                  <TableRow key={s.sellerId}>
                    <TableCell className="text-sm font-medium">{s.sellerName}</TableCell>
                    <TableCell className="text-right tabular-nums">{s.validOrderCount}</TableCell>
                    <TableCell className="text-right tabular-nums text-amber-600">{s.pendingShipCount}</TableCell>
                    <TableCell className="text-right tabular-nums text-green-600">{s.shippedCount}</TableCell>
                    <TableCell className="text-right tabular-nums font-semibold">¥{s.totalSupplyCostCny.toFixed(2)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardContent className="p-0 overflow-x-auto">
          {loading ? (
            <div className="py-12 flex justify-center"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Ozon 发货号</TableHead>
                  <TableHead>卖家 / 店铺</TableHead>
                  <TableHead>货盘编号</TableHead>
                  <TableHead className="text-right">供货成本</TableHead>
                  <TableHead>国内代发物流</TableHead>
                  <TableHead>下单时间</TableHead>
                  <TableHead className="text-right">操作</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {!data || data.orders.length === 0 ? (
                  <TableRow><TableCell colSpan={7} className="text-center py-10 text-muted-foreground">当前筛选条件下暂无平台货盘代发订单</TableCell></TableRow>
                ) : data.orders.map((ord) => (
                  <TableRow key={ord.id}>
                    <TableCell className="font-mono text-xs">{ord.postingNumber}</TableCell>
                    <TableCell className="text-xs">
                      <div className="font-medium">{ord.sellerName}</div>
                      <div className="text-muted-foreground">{ord.shopName}</div>
                    </TableCell>
                    <TableCell className="font-mono text-xs">{ord.catalogSkuCodes || '-'}</TableCell>
                    <TableCell className="text-right tabular-nums font-medium">¥{ord.supplyCostCny.toFixed(2)}</TableCell>
                    <TableCell className="text-xs">
                      {ord.domesticTrackingNumber ? (
                        <div>
                          <Badge variant="success" className="text-[10px] mr-1">{ord.domesticStatus || 'shipped'}</Badge>
                          <span className="font-mono">{ord.domesticCarrier} {ord.domesticTrackingNumber}</span>
                        </div>
                      ) : (
                        <Badge variant="outline" className="text-[10px]">待代发</Badge>
                      )}
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">{new Date(ord.createdAt).toLocaleString('zh-CN')}</TableCell>
                    <TableCell className="text-right">
                      <Button size="sm" variant="outline" onClick={() => openShipDialog(ord)}>
                        <Truck className="h-3.5 w-3.5 mr-1" /> {ord.domesticTrackingNumber ? '修改单号' : '录入发货'}
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <Dialog open={!!shipOrder} onOpenChange={(open) => { if (!open) setShipOrder(null); }}>
        <DialogContent className="max-w-md">
          <DialogHeader><DialogTitle>官方货盘代发录入国内物流</DialogTitle></DialogHeader>
          {shipOrder && (
            <div className="space-y-3 text-sm">
              <div className="p-2.5 rounded bg-muted/40 text-xs space-y-0.5">
                <div>Ozon 发货号：<span className="font-mono font-medium">{shipOrder.postingNumber}</span></div>
                <div>卖家/店铺：{shipOrder.sellerName} / {shipOrder.shopName} · 供货款：¥{shipOrder.supplyCostCny.toFixed(2)}</div>
              </div>
              <div>
                <Label className="text-xs">快递公司 *</Label>
                <Input value={carrier} onChange={(e) => setCarrier(e.target.value)} placeholder="中通快递 / 圆通速递 / 顺丰速运" />
              </div>
              <div>
                <Label className="text-xs">国内快递单号 *</Label>
                <Input value={trackingNumber} onChange={(e) => setTrackingNumber(e.target.value)} placeholder="请输入真实国内物流单号" />
              </div>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setShipOrder(null)}>取消</Button>
            <Button onClick={handleShip} disabled={submitting}>
              {submitting ? <Loader2 className="h-4 w-4 mr-1 animate-spin" /> : null} 确认回传卖家
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
