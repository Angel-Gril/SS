'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FileDown, Loader2, RefreshCw } from 'lucide-react';
import { usePathname } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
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
import { sendToExtension } from '@/lib/extension-device-bridge';
import { downloadMergedOrderLabelsPdf, runBatchShipOrders } from '@/components/orders/order-batch-actions';
import { convertToCny, formatCurrency } from '@/lib/utils';
import { OzonSyncActionDialog } from '@/components/ozon/sync-action-dialog';
import { YandexOrderSyncActionDialog } from '@/components/yandex/order-sync-action-dialog';
import { YandexOrderWorkbench } from '@/components/yandex/order-workbench';
import { LabelPreviewDialog } from '@/components/orders/label-preview-dialog';
import {
  shopPlatformLabel,
  type ShopPlatformFilter,
} from '@/components/shops/platform-shop-filter';
import {
  CancelOrderDialog,
  OrderDetailDialog,
  ShipOrderDialog,
} from '@/components/orders/order-dialogs';
import { OrderFilterBar } from '@/components/orders/order-filter-bar';
import { OrderPipelineBar } from '@/components/orders/order-pipeline-bar';
import { InvalidShopKeyBanner } from '@/components/shops/invalid-shop-key-banner';
import { OrderTableRow } from '@/components/orders/order-row';
import {
  BatchServiceTagDialog,
  BatchUserColorTagDialog,
  ServiceTagDialog,
  UserColorTagDialog,
} from '@/components/orders/order-tag-dialogs';
import {
  SAVED_ORDER_FILTERS_KEY,
  defaultOrderEndDate,
  defaultOrderStartDate,
  type HasTrackingFilter,
  type Order,
  type OrderSearchField,
  type OrderSortOption,
  type OrderStats,
  type PipelineStage,
  type PurchaseStateFilter,
  type SavedOrderFilter,
  type ServiceTag,
  type ShipmentUrgencyFilter,
  type Shop,
  type UserColorTag,
} from '@/components/orders/order-types';

function formatCompactDate(value: string | Date): string {
  const d = typeof value === 'string' ? new Date(value) : value;
  return new Intl.DateTimeFormat('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(d);
}

function StatMini({ label, value, highlight }: { label: string; value: string; highlight?: boolean }) {
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-xs font-medium text-muted-foreground">{label}</CardTitle>
      </CardHeader>
      <CardContent>
        <div className={`text-xl font-bold ${highlight ? 'text-amber-600 dark:text-amber-400' : ''}`}>
          {value}
        </div>
      </CardContent>
    </Card>
  );
}

export default function OrdersPage() {
  const yandexWorkspace = usePathname() === '/yandex/orders';
  const [orders, setOrders] = useState<Order[]>([]);
  const [stats, setStats] = useState<OrderStats | null>(null);
  const [shops, setShops] = useState<Shop[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [syncDialogOpen, setSyncDialogOpen] = useState(false);
  const [yandexSyncDialogOpen, setYandexSyncDialogOpen] = useState(false);
  const [yandexOrder, setYandexOrder] = useState<{ id: string; shopId: string } | null>(null);
  const [syncSinceDays, setSyncSinceDays] = useState(90);
  const [pipeline, setPipeline] = useState<PipelineStage[]>([]);
  const [pipelineActive, setPipelineActive] = useState<string | null>(null);
  const [pipelineStatus, setPipelineStatus] = useState<string | null>(null);
  const [serviceTags, setServiceTags] = useState<ServiceTag[]>([]);
  const [userColorTags, setUserColorTags] = useState<UserColorTag[]>([]);
  const [tagDialogOrder, setTagDialogOrder] = useState<Order | null>(null);
  const [userTagDialogOrder, setUserTagDialogOrder] = useState<Order | null>(null);
  const [batchTagDialogOpen, setBatchTagDialogOpen] = useState(false);
  const [batchUserTagDialogOpen, setBatchUserTagDialogOpen] = useState(false);
  const [selectedOrders, setSelectedOrders] = useState<Set<string>>(new Set());
  const [batchShipping, setBatchShipping] = useState(false);
  const [batchDownloadingLabels, setBatchDownloadingLabels] = useState(false);
  const [stockReadyBusy, setStockReadyBusy] = useState<Set<string>>(new Set());
  const [stockReadyPending, setStockReadyPending] = useState<Set<string>>(new Set());
  const [syncingPddOrders, setSyncingPddOrders] = useState(false);

  async function handleSyncPddOrders() {
    if (syncingPddOrders) return;
    setSyncingPddOrders(true);
    try {
      const res = await sendToExtension<{ syncedCount?: number; matched?: number; opened?: boolean; msg?: string }>(
        { type: 'ss-erp:pdd-orders-fetch' },
        20000,
      );
      if (res.ok && res.data) {
        toast({
          title: res.data.syncedCount
            ? `已回填 ${res.data.matched ?? res.data.syncedCount} 笔拼多多采购单`
            : (res.data.msg || '已打开拼多多订单页，请登录后翻阅订单再点击同步'),
        });
        if (res.data.syncedCount) void loadOrders();
      } else {
        toast({ title: res.error || '未检测到浏览器扩展，请先安装并连接 SS ERP 扩展', variant: 'destructive' });
      }
    } finally {
      setSyncingPddOrders(false);
    }
  }
  const [blacklistedKeys, setBlacklistedKeys] = useState<Set<string>>(new Set());

  useEffect(() => {
    const mergeInto = (items: unknown[]) => {
      const next = new Set<string>();
      for (const item of items) {
        if (typeof item === 'string' && item.trim()) next.add(item.trim().toLowerCase());
        else if (item && typeof item === 'object') {
          const rec = item as Record<string, unknown>;
          for (const k of ['buyerId', 'orderNumber', 'postingNumber', 'chatId', 'buyer']) {
            const v = String(rec[k] || '').trim().toLowerCase();
            if (v) next.add(v);
          }
        }
      }
      setBlacklistedKeys(next);
    };
    try {
      const raw = window.localStorage.getItem('ss-erp:chat:blacklist:v1');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) mergeInto(parsed);
      }
    } catch { /* ignore */ }
    void api.get<{ rows: Array<{ buyerId: string; orderNumber?: string }> }>('/api/business-insights/blacklist').then((res) => {
      if (res.code === 1 && Array.isArray(res.data?.rows)) {
        mergeInto(res.data.rows);
        try {
          window.localStorage.setItem('ss-erp:chat:blacklist:v1', JSON.stringify(res.data.rows.map((r) => r.buyerId)));
        } catch { /* ignore */ }
      }
    });
  }, []);

  const [status, setStatus] = useState('');
  const [platform, setPlatform] = useState<ShopPlatformFilter>(yandexWorkspace ? 'YANDEX' : '');
  const [shopId, setShopId] = useState('');
  const [search, setSearch] = useState('');
  const [searchField, setSearchField] = useState<OrderSearchField>('all');
  const [serviceTagId, setServiceTagId] = useState('');
  const [userColorTagId, setUserColorTagId] = useState('');
  const [shipmentUrgency, setShipmentUrgency] = useState<ShipmentUrgencyFilter>('');
  const [hasTracking, setHasTracking] = useState<HasTrackingFilter>('');
  const [subStatus, setSubStatus] = useState('');
  const [purchaseState, setPurchaseState] = useState<PurchaseStateFilter>('');
  const [shippingMethod, setShippingMethod] = useState('');
  const [sort, setSort] = useState<OrderSortOption>('created_desc');
  const [savedOrderFilters, setSavedOrderFilters] = useState<SavedOrderFilter[]>([]);
  const [startDate, setStartDate] = useState(defaultOrderStartDate);
  const [endDate, setEndDate] = useState(defaultOrderEndDate);
  const [page, setPage] = useState(0);

  const selectedShopPlatform = useMemo(
    () => shops.find((shop) => shop.id === shopId)?.platform,
    [shops, shopId],
  );
  const userColorTagMap = useMemo(
    () => new Map(userColorTags.map((tag) => [tag.id, tag])),
    [userColorTags],
  );
  const serviceTagMap = useMemo(
    () => new Map(serviceTags.map((tag) => [tag.id, tag])),
    [serviceTags],
  );

  const orderRead = useRef(0);
  const pipelineRead = useRef(0);
  const statsRead = useRef(0);
  const [shipOrder, setShipOrder] = useState<Order | null>(null);
  const [cancelOrder, setCancelOrder] = useState<Order | null>(null);
  const [detailOrderId, setDetailOrderId] = useState<string | null>(null);
  const [labelOrder, setLabelOrder] = useState<Order | null>(null);
  const limit = 20;

  const loadPipeline = useCallback(async () => {
    const requestId = ++pipelineRead.current;
    const params = new URLSearchParams();
    if (platform) params.set('platform', platform);
    if (shopId) params.set('shopId', shopId);
    if (search) params.set('search', search);
    if (search && searchField !== 'all') params.set('searchField', searchField);
    if (serviceTagId) params.set('serviceTagId', serviceTagId);
    if (userColorTagId) params.set('userColorTagId', userColorTagId);
    if (purchaseState) params.set('purchaseState', purchaseState);
    if (shippingMethod) params.set('shippingMethod', shippingMethod);
    if (hasTracking) params.set('hasTracking', hasTracking);
    if (startDate) params.set('startDate', startDate);
    if (endDate) params.set('endDate', endDate);
    const res = await api.get<{ stages: PipelineStage[] }>(`/api/orders/pipeline?${params}`);
    if (requestId === pipelineRead.current && res.code === 1 && res.data) setPipeline(res.data.stages);
  }, [
    platform,
    shopId,
    search,
    searchField,
    serviceTagId,
    userColorTagId,
    purchaseState,
    shippingMethod,
    hasTracking,
    startDate,
    endDate,
  ]);

  useEffect(() => {
    api.get<Shop[]>('/api/shops').then((res) => {
      if (res.code === 1 && res.data) setShops(yandexWorkspace ? res.data.filter(shop => shop.platform === 'YANDEX') : res.data);
    });
    api.get<ServiceTag[]>('/api/orders/service-tags').then((res) => {
      if (res.code === 1 && res.data) setServiceTags(res.data);
    });
    api.get<UserColorTag[]>('/api/user-service-tags').then((res) => {
      if (res.code === 1 && res.data) setUserColorTags(res.data);
    });
    try {
      const parsed = JSON.parse(localStorage.getItem(SAVED_ORDER_FILTERS_KEY) || '[]');
      if (Array.isArray(parsed)) setSavedOrderFilters(parsed.slice(0, 20));
    } catch {}
  }, []);

  useEffect(() => {
    loadPipeline();
  }, [loadPipeline]);

  const loadStats = useCallback(async () => {
    const requestId = ++statsRead.current;
    const params = new URLSearchParams();
    if (platform) params.set('platform', platform);
    if (shopId) params.set('shopId', shopId);
    const response = await api.get<OrderStats>(`/api/orders/stats?${params}`);
    if (requestId === statsRead.current && response.code === 1 && response.data) setStats(response.data);
  }, [platform, shopId]);

  useEffect(() => {
    loadStats();
  }, [loadStats]);

  const loadOrders = useCallback(async () => {
    const requestId = ++orderRead.current;
    setLoading(true);
    const params = new URLSearchParams({
      offset: String(page * limit),
      limit: String(limit),
    });
    if (platform) params.set('platform', platform);
    if (status) params.set('status', status);
    if (shopId) params.set('shopId', shopId);
    if (search) params.set('search', search);
    if (search && searchField !== 'all') params.set('searchField', searchField);
    if (serviceTagId) params.set('serviceTagId', serviceTagId);
    if (userColorTagId) params.set('userColorTagId', userColorTagId);
    if (shipmentUrgency) params.set('shipmentUrgency', shipmentUrgency);
    if (hasTracking) params.set('hasTracking', hasTracking);
    if (subStatus) params.set('subStatus', subStatus);
    if (purchaseState) params.set('purchaseState', purchaseState);
    if (shippingMethod) params.set('shippingMethod', shippingMethod);
    params.set('sort', sort);
    if (startDate) params.set('startDate', startDate);
    if (endDate) params.set('endDate', endDate);
    if (pipelineActive) params.set('fulfillmentStage', pipelineActive);
    if (pipelineStatus) params.set('fulfillmentStatus', pipelineStatus);

    const res = await api.get<{ total: number; rows: Order[] }>(`/api/orders?${params}`);
    if (requestId !== orderRead.current) return;
    if (res.code === 1 && res.data) {
      setOrders(res.data.rows);
      setTotal(res.data.total);
    }
    setLoading(false);
  }, [
    status,
    platform,
    shopId,
    search,
    searchField,
    serviceTagId,
    userColorTagId,
    shipmentUrgency,
    hasTracking,
    subStatus,
    purchaseState,
    shippingMethod,
    sort,
    page,
    startDate,
    endDate,
    pipelineActive,
    pipelineStatus,
  ]);

  useEffect(() => {
    loadOrders();
  }, [loadOrders]);

  function handleSync(fullSync = false) {
    if (platform && !shopId) {
      toast({
        title: '请先选择具体店铺',
        description: `同步${shopPlatformLabel(platform)}需要明确目标店铺`,
        variant: 'destructive',
      });
      return;
    }
    if (!shopId && shops.length === 0) {
      toast({ title: '请先添加店铺', variant: 'destructive' });
      return;
    }
    setSyncSinceDays(fullSync ? 365 : 90);
    if (selectedShopPlatform === 'YANDEX') setYandexSyncDialogOpen(true);
    else setSyncDialogOpen(true);
  }

  const markStockReady = useCallback(
    async (order: Order) => {
      let alreadyBusy = false;
      setStockReadyBusy((current) => {
        if (current.has(order.id)) {
          alreadyBusy = true;
          return current;
        }
        return new Set(current).add(order.id);
      });
      if (alreadyBusy) return;
      try {
        const response = await api.put<{ pending?: boolean }>(`/api/orders/${order.id}/stock-ready`, {
          prepared: true,
        });
        if (response.code !== 1) throw new Error(response.msg || '确认备货失败');
        setStockReadyPending((current) => {
          const next = new Set(current);
          if (response.data?.pending) next.add(order.id);
          else next.delete(order.id);
          return next;
        });
        toast(
          response.data?.pending
            ? { title: '备货结果待确认', description: response.msg }
            : { title: '已确认备货', description: '订单已进入国内在途' },
        );
        await Promise.all([loadOrders(), loadPipeline()]);
      } catch (error) {
        toast({
          title: error instanceof Error ? error.message : '确认备货失败',
          variant: 'destructive',
        });
      } finally {
        setStockReadyBusy((current) => {
          const next = new Set(current);
          next.delete(order.id);
          return next;
        });
      }
    },
    [loadOrders, loadPipeline],
  );

  const handlePipelineClick = useCallback(
    (stageKey: string) => {
      const stage = pipeline.find((item) => item.key === stageKey);
      if (pipelineActive === stageKey) {
        setPipelineActive(null);
        setPipelineStatus(null);
      } else {
        setPipelineActive(stageKey);
        setPipelineStatus(null);
        if (!stage?.children?.length) setPipelineStatus(null);
        setStatus('');
      }
      setPage(0);
    },
    [pipeline, pipelineActive],
  );

  const handlePipelineStatusClick = useCallback(
    (stageKey: string, childKey: string) => {
      setPipelineActive(stageKey);
      setPipelineStatus(pipelineStatus === childKey ? null : childKey);
      setStatus('');
      setPage(0);
    },
    [pipelineStatus],
  );

  const toggleOrderSelection = useCallback((orderId: string) => {
    setSelectedOrders((prev) => {
      const next = new Set(prev);
      if (next.has(orderId)) next.delete(orderId);
      else next.add(orderId);
      return next;
    });
  }, []);

  const toggleAllOrders = useCallback(() => {
    setSelectedOrders((prev) =>
      prev.size === orders.length ? new Set() : new Set(orders.map((o) => o.id)),
    );
  }, [orders]);

  const handlePlatformChange = useCallback((next: ShopPlatformFilter) => {
    setPlatform(next);
    setShopId('');
    setSubStatus('');
    setShippingMethod('');
    setSelectedOrders(new Set());
    setPage(0);
  }, []);

  const handleShopChange = useCallback((next: string) => {
    setShopId(next);
    setSelectedOrders(new Set());
    setPage(0);
  }, []);

  const handleStartDateChange = useCallback((next: string) => {
    setStartDate(next);
    setPage(0);
  }, []);

  const handleEndDateChange = useCallback((next: string) => {
    setEndDate(next);
    setPage(0);
  }, []);

  const handleSearchSubmit = useCallback((value: string) => {
    setPage(0);
    setSearch(value);
  }, []);

  const handleUserColorTagChange = useCallback((next: string) => {
    setUserColorTagId(next);
    setPage(0);
  }, []);

  const handleServiceTagChange = useCallback((next: string) => {
    setServiceTagId(next);
    setPage(0);
  }, []);

  const handleShipmentUrgencyChange = useCallback((next: ShipmentUrgencyFilter) => {
    setShipmentUrgency(next);
    setPage(0);
  }, []);

  const handleHasTrackingChange = useCallback((next: HasTrackingFilter) => {
    setHasTracking(next);
    setPage(0);
  }, []);

  const handleSubStatusChange = useCallback((next: string) => {
    setSubStatus(next);
    setPage(0);
  }, []);

  const handlePurchaseStateChange = useCallback((next: PurchaseStateFilter) => {
    setPurchaseState(next);
    setPage(0);
  }, []);

  const handleShippingMethodChange = useCallback((next: string) => {
    setShippingMethod(next);
    setPage(0);
  }, []);

  const handleSortChange = useCallback((next: OrderSortOption) => {
    setSort(next);
    setPage(0);
  }, []);

  const saveCurrentFilter = useCallback(
    (rawName: string) => {
      const name = rawName.trim() || `筛选方案 ${new Date().toLocaleDateString('zh-CN')}`;
      const filter: SavedOrderFilter = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        name,
        platform,
        status,
        shopId,
        search,
        searchField,
        serviceTagId,
        userColorTagId,
        shipmentUrgency,
        hasTracking,
        subStatus,
        purchaseState,
        shippingMethod,
        sort,
        startDate,
        endDate,
      };
      const next = [filter, ...savedOrderFilters.filter((item) => item.name !== name)].slice(0, 20);
      setSavedOrderFilters(next);
      localStorage.setItem(SAVED_ORDER_FILTERS_KEY, JSON.stringify(next));
      toast({ title: `已保存筛选：${name}` });
    },
    [
      platform,
      status,
      shopId,
      search,
      searchField,
      serviceTagId,
      userColorTagId,
      shipmentUrgency,
      hasTracking,
      subStatus,
      purchaseState,
      shippingMethod,
      sort,
      startDate,
      endDate,
      savedOrderFilters,
    ],
  );

  const applySavedFilter = useCallback((filter: SavedOrderFilter) => {
    setPlatform(yandexWorkspace ? 'YANDEX' : filter.platform || '');
    setStatus(filter.status || '');
    setShopId(!yandexWorkspace || shops.some(shop => shop.id === filter.shopId) ? filter.shopId || '' : '');
    setSearch(filter.search || '');
    setSearchField(filter.searchField || 'all');
    setServiceTagId(filter.serviceTagId || '');
    setUserColorTagId(filter.userColorTagId || '');
    setShipmentUrgency(filter.shipmentUrgency || '');
    setHasTracking(filter.hasTracking || '');
    setSubStatus(filter.subStatus || '');
    setPurchaseState(filter.purchaseState || '');
    setShippingMethod(filter.shippingMethod || '');
    setSort(filter.sort || 'created_desc');
    setStartDate(filter.startDate || defaultOrderStartDate());
    setEndDate(filter.endDate || defaultOrderEndDate());
    setPipelineActive(null);
    setPage(0);
  }, [yandexWorkspace, shops]);

  const resetOrderFilters = useCallback(() => {
    setPlatform(yandexWorkspace ? 'YANDEX' : '');
    setStatus('');
    setShopId('');
    setSearch('');
    setSearchField('all');
    setServiceTagId('');
    setUserColorTagId('');
    setShipmentUrgency('');
    setHasTracking('');
    setSubStatus('');
    setPurchaseState('');
    setShippingMethod('');
    setSort('created_desc');
    setStartDate(defaultOrderStartDate());
    setEndDate(defaultOrderEndDate());
    setPipelineActive(null);
    setPage(0);
  }, [yandexWorkspace]);

  const handleOpenBatchUserTag = useCallback(() => setBatchUserTagDialogOpen(true), []);
  const handleOpenBatchServiceTag = useCallback(() => setBatchTagDialogOpen(true), []);
  const handleClearSelection = useCallback(() => setSelectedOrders(new Set()), []);

  const selectedOrderIds = useMemo(() => Array.from(selectedOrders), [selectedOrders]);

  const handleBatchShip = useCallback(async () => {
    if (!selectedOrderIds.length || batchShipping) return;
    setBatchShipping(true);
    try {
      const { ok, total } = await runBatchShipOrders(selectedOrderIds);
      toast({ title: '批量备货完成', description: `${ok}/${total} 单成功` });
      setSelectedOrders(new Set());
      await Promise.all([loadOrders(), loadPipeline()]);
    } catch (error) {
      toast({ title: error instanceof Error ? error.message : '批量备货失败', variant: 'destructive' });
    } finally {
      setBatchShipping(false);
    }
  }, [selectedOrderIds, batchShipping, loadOrders, loadPipeline]);

  const handleBatchDownloadLabels = useCallback(async () => {
    if (!selectedOrderIds.length || batchDownloadingLabels) return;
    setBatchDownloadingLabels(true);
    try {
      await downloadMergedOrderLabelsPdf(selectedOrderIds);
      toast({ title: '合并面单已下载', description: `共 ${selectedOrderIds.length} 单（支持多店铺自动合并 PDF）` });
    } catch (error) {
      toast({ title: '批量面单下载失败', description: error instanceof Error ? error.message : '未知错误', variant: 'destructive' });
    } finally {
      setBatchDownloadingLabels(false);
    }
  }, [selectedOrderIds, batchDownloadingLabels]);
  const totalPages = Math.ceil(total / limit);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">订单管理</h1>
          <p className="text-muted-foreground mt-1">{yandexWorkspace ? '仅查看和处理 Yandex Market 店铺订单' : '查看和处理所有平台订单'}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => handleSync(false)} disabled={!shops.length}>
            <RefreshCw className="h-4 w-4" />
            {selectedShopPlatform === 'YANDEX' ? '同步 Yandex 订单' : '同步订单'}
          </Button>
          {!yandexWorkspace && <Button
            variant="outline"
            onClick={() => void handleSyncPddOrders()}
            disabled={syncingPddOrders}
            title="调用浏览器扩展一键拉取拼多多采购单并自动回填采购金额与国内快递单号"
          >
            {syncingPddOrders ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
            同步拼多多采购单
          </Button>}
          <Button
            variant="outline"
            onClick={() => handleSync(true)}
            disabled={!shops.length}
            title="拉取最近一年所有订单"
          >
            {selectedShopPlatform === 'YANDEX' ? 'Yandex 全量同步' : '全量同步'}
          </Button>
          <Button
            variant="outline"
            onClick={() => {
              const params = new URLSearchParams();
              if (platform) params.set('platform', platform);
              if (shopId) params.set('shopId', shopId);
              if (startDate) params.set('startDate', startDate);
              if (endDate) params.set('endDate', endDate);
              api.download(`/api/export/orders?${params}`, `orders_${new Date().toISOString().slice(0, 10)}.csv`);
            }}
          >
            <FileDown className="h-4 w-4" /> 导出
          </Button>
        </div>
      </div>

      <InvalidShopKeyBanner shops={shops} />

      {stats && (
        <div className="grid gap-4 md:grid-cols-4">
          <StatMini label="总订单" value={String(stats.total)} />
          <StatMini label="待打包" value={String(stats.byStatus['awaiting_packaging'] || 0)} highlight />
          <StatMini label="今日订单" value={String(stats.todayOrders ?? 0)} />
          <StatMini
            label="今日销售额"
            value={formatCurrency(convertToCny(stats.todayRevenue ?? '0', 'RUB'), 'CNY')}
          />
        </div>
      )}

      <OrderPipelineBar
        pipeline={pipeline}
        status={status}
        pipelineActive={pipelineActive}
        pipelineStatus={pipelineStatus}
        onSelectAll={() => {
          setStatus('');
          setPipelineActive(null);
          setPipelineStatus(null);
          setPage(0);
        }}
        onStageClick={handlePipelineClick}
        onStageStatusClick={handlePipelineStatusClick}
      />

      <OrderFilterBar
        shops={shops}
        serviceTags={serviceTags}
        userColorTags={userColorTags}
        savedOrderFilters={savedOrderFilters}
        platform={platform}
        lockedPlatform={yandexWorkspace}
        shopId={shopId}
        startDate={startDate}
        endDate={endDate}
        search={search}
        searchField={searchField}
        userColorTagId={userColorTagId}
        serviceTagId={serviceTagId}
        shipmentUrgency={shipmentUrgency}
        hasTracking={hasTracking}
        subStatus={subStatus}
        purchaseState={purchaseState}
        shippingMethod={shippingMethod}
        sort={sort}
        total={total}
        selectedCount={selectedOrders.size}
        onPlatformChange={handlePlatformChange}
        onShopChange={handleShopChange}
        onStartDateChange={handleStartDateChange}
        onEndDateChange={handleEndDateChange}
        onSearchFieldChange={setSearchField}
        onSearchSubmit={handleSearchSubmit}
        onUserColorTagChange={handleUserColorTagChange}
        onServiceTagChange={handleServiceTagChange}
        onShipmentUrgencyChange={handleShipmentUrgencyChange}
        onHasTrackingChange={handleHasTrackingChange}
        onSubStatusChange={handleSubStatusChange}
        onPurchaseStateChange={handlePurchaseStateChange}
        onShippingMethodChange={handleShippingMethodChange}
        onSortChange={handleSortChange}
        onSaveFilter={saveCurrentFilter}
        onApplySavedFilter={applySavedFilter}
        onResetFilters={resetOrderFilters}
        onOpenBatchUserTag={handleOpenBatchUserTag}
        onOpenBatchServiceTag={handleOpenBatchServiceTag}
        onBatchShip={yandexWorkspace ? undefined : handleBatchShip}
        onBatchDownloadLabels={yandexWorkspace ? undefined : handleBatchDownloadLabels}
        batchShipping={batchShipping}
        batchDownloadingLabels={batchDownloadingLabels}
        onClearSelection={handleClearSelection}
      />

      <Card>
        <CardContent className="p-0">
          <Table className="min-w-[1280px] table-fixed text-xs">
            <colgroup>
              <col className="w-[38px]" />
              <col className="w-[135px]" />
              <col className="w-[330px]" />
              <col className="w-[104px]" />
              <col className="w-[86px]" />
              <col className="w-[100px]" />
              <col className="w-[104px]" />
              <col className="w-[165px]" />
              <col className="w-[115px]" />
              <col className="w-[103px]" />
            </colgroup>
            <TableHeader>
              <TableRow>
                <TableHead className="w-10 whitespace-nowrap">
                  <input
                    type="checkbox"
                    checked={selectedOrders.size === orders.length && orders.length > 0}
                    onChange={toggleAllOrders}
                    className="rounded border-input"
                  />
                </TableHead>
                <TableHead className="whitespace-nowrap">订单 / 店铺</TableHead>
                <TableHead className="whitespace-nowrap">商品信息</TableHead>
                <TableHead
                  className="whitespace-nowrap text-right"
                  title="订单同步时的成交总额；商品栏中的单价保留商品自身币种"
                >
                  订单成交额
                </TableHead>
                <TableHead className="whitespace-nowrap">状态</TableHead>
                <TableHead className="whitespace-nowrap">个人标记</TableHead>
                <TableHead className="whitespace-nowrap">服务标签</TableHead>
                <TableHead className="whitespace-nowrap">物流</TableHead>
                <TableHead className="whitespace-nowrap">时间</TableHead>
                <TableHead className="whitespace-nowrap text-right">操作</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {loading && orders.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={10} className="h-48 text-center">
                    <Loader2 className="mx-auto h-6 w-6 animate-spin text-muted-foreground" />
                  </TableCell>
                </TableRow>
              ) : orders.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={10} className="h-48 text-center text-muted-foreground">
                    没有符合当前筛选条件的订单。请清空筛选后重试。
                  </TableCell>
                </TableRow>
              ) : (
                orders.map((order) => {
                  const isBlacklisted =
                    blacklistedKeys.size > 0 &&
                    [order.postingNumber, order.platformOrderId, order.trackingNumber]
                      .filter(Boolean)
                      .some((v) => blacklistedKeys.has(String(v).trim().toLowerCase()));
                  return (
                  <OrderTableRow
                    key={order.id}
                    order={order}
                    selected={selectedOrders.has(order.id)}
                    isBlacklisted={isBlacklisted}
                    stockBusy={stockReadyBusy.has(order.id)}
                    stockPending={stockReadyPending.has(order.id)}
                    userColorTagMap={userColorTagMap}
                    serviceTagMap={serviceTagMap}
                    formatCompactDate={formatCompactDate}
                    onToggleSelect={toggleOrderSelection}
                    onOpenDetail={setDetailOrderId}
                    onOpenUserTag={setUserTagDialogOrder}
                    onOpenServiceTag={setTagDialogOrder}
                    onMarkStockReady={markStockReady}
                    onOpenShip={setShipOrder}
                    onOpenLabel={setLabelOrder}
                    onOpenCancel={setCancelOrder}
                    onOpenYandex={setYandexOrder}
                  />
                  );
                })
              )}
            </TableBody>
          </Table>

          {totalPages > 1 && (
            <div className="flex items-center justify-between p-4 border-t">
              <span className="text-sm text-muted-foreground">
                第 {page + 1} / {totalPages} 页
              </span>
              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setPage(Math.max(0, page - 1))}
                  disabled={page === 0}
                >
                  上一页
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setPage(Math.min(totalPages - 1, page + 1))}
                  disabled={page >= totalPages - 1}
                >
                  下一页
                </Button>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {shipOrder && (
        <ShipOrderDialog
          order={shipOrder}
          onClose={() => setShipOrder(null)}
          onSuccess={() => {
            setShipOrder(null);
            loadOrders();
          }}
        />
      )}
      {cancelOrder && (
        <CancelOrderDialog
          order={cancelOrder}
          onClose={() => setCancelOrder(null)}
          onSuccess={() => {
            setCancelOrder(null);
            loadOrders();
          }}
        />
      )}
      {detailOrderId && (
        <OrderDetailDialog orderId={detailOrderId} onClose={() => setDetailOrderId(null)} />
      )}
      <YandexOrderWorkbench
        selection={yandexOrder}
        onClose={() => setYandexOrder(null)}
        onUpdated={() => {
          loadOrders();
          loadPipeline();
        }}
      />
      <LabelPreviewDialog order={labelOrder} onClose={() => setLabelOrder(null)} onOrderUpdated={() => { loadOrders(); loadPipeline(); }} />
      {tagDialogOrder && (
        <ServiceTagDialog
          order={tagDialogOrder}
          tags={serviceTags}
          onClose={() => setTagDialogOrder(null)}
          onSuccess={() => {
            setTagDialogOrder(null);
            loadOrders();
          }}
        />
      )}
      {userTagDialogOrder && (
        <UserColorTagDialog
          order={userTagDialogOrder}
          tags={userColorTags}
          onClose={() => setUserTagDialogOrder(null)}
          onSuccess={() => {
            setUserTagDialogOrder(null);
            loadOrders();
          }}
        />
      )}
      {batchTagDialogOpen && (
        <BatchServiceTagDialog
          open={batchTagDialogOpen}
          orderIds={selectedOrderIds}
          tags={serviceTags}
          onClose={() => setBatchTagDialogOpen(false)}
          onSuccess={() => {
            setBatchTagDialogOpen(false);
            setSelectedOrders(new Set());
            loadOrders();
          }}
        />
      )}
      {batchUserTagDialogOpen && (
        <BatchUserColorTagDialog
          open={batchUserTagDialogOpen}
          orderIds={selectedOrderIds}
          tags={userColorTags}
          onClose={() => setBatchUserTagDialogOpen(false)}
          onSuccess={() => {
            setBatchUserTagDialogOpen(false);
            setSelectedOrders(new Set());
            loadOrders();
          }}
        />
      )}
      {!yandexWorkspace && <OzonSyncActionDialog
        open={syncDialogOpen}
        onOpenChange={setSyncDialogOpen}
        defaultShopId={shopId}
        defaultTypes={['ORDER_PULL']}
        defaultSinceDays={syncSinceDays}
        title={syncSinceDays >= 365 ? '全量同步 Ozon 订单' : '同步 Ozon 订单'}
        onQueued={() => {
          loadOrders();
          loadPipeline();
          loadStats();
        }}
      />}
      {selectedShopPlatform === 'YANDEX' && (
        <YandexOrderSyncActionDialog
          shopId={shopId}
          open={yandexSyncDialogOpen}
          onOpenChange={setYandexSyncDialogOpen}
          sinceDays={syncSinceDays}
          onQueued={() => {
            loadOrders();
            loadPipeline();
          }}
        />
      )}
    </div>
  );
}
