'use client';

import { useEffect, useMemo, useState } from 'react';
import { ArrowUpDown, BarChart3, Loader2, Package, ShoppingCart, TrendingUp } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { api } from '@/lib/api';
import { formatDate } from '@/lib/utils';
import {
  formatMetric,
  formatPercentMetric,
  numericOrZero,
  toFiniteNumber,
  type ActiveTab,
  type AnalyticsData,
  type AnalyticsItem,
  type Shop,
  type SortKey,
} from '@/components/ozon-analytics/analytics-types';
import { GraphsTab } from '@/components/ozon-analytics/graphs-tab';
import { PromotionsTab } from '@/components/ozon-analytics/promotions-tab';

function ShopAnalyticsContent() {
  const [shops, setShops] = useState<Shop[]>([]);
  const [selectedShopId, setSelectedShopId] = useState<string>('');
  const [analytics, setAnalytics] = useState<AnalyticsData | null>(null);
  const [loading, setLoading] = useState(false);
  const [sortKey, setSortKey] = useState<SortKey>('soldCount');
  const [sortAsc, setSortAsc] = useState(false);
  const [activeTab, setActiveTab] = useState<ActiveTab>('what_to_sell');

  useEffect(() => {
    api.get<Shop[]>('/api/shops').then((res) => {
      if (res.code === 1 && res.data) {
        const ozonShops = res.data.filter((s) => s.platform === 'OZON');
        setShops(ozonShops);
        if (ozonShops.length > 0 && ozonShops[0]) {
          setSelectedShopId(ozonShops[0].id);
        }
      }
    });
  }, []);

  useEffect(() => {
    if (!selectedShopId) return;
    setLoading(true);
    api.get<AnalyticsData>(`/api/shops/${selectedShopId}/analytics`).then((res) => {
      if (res.code === 1 && res.data) {
        setAnalytics(res.data);
      } else {
        setAnalytics(null);
      }
      setLoading(false);
    });
  }, [selectedShopId]);

  const rawData = analytics?.latest?.data;
  const items: AnalyticsItem[] = Array.isArray(rawData)
    ? rawData
    : (rawData && typeof rawData === 'object' && Array.isArray((rawData as any).items))
      ? (rawData as any).items
      : [];

  const sortedItems = useMemo(() => {
    if (!items.length) return [];
    return [...items].sort((a, b) => {
      const aVal = numericOrZero(a[sortKey]);
      const bVal = numericOrZero(b[sortKey]);
      return sortAsc ? aVal - bVal : bVal - aVal;
    });
  }, [items, sortKey, sortAsc]);

  function handleSort(key: SortKey) {
    if (sortKey === key) {
      setSortAsc(!sortAsc);
    } else {
      setSortKey(key);
      setSortAsc(false);
    }
  }

  const totalSales = numericOrZero(analytics?.latest?.totalSales);
  const totalOrders = analytics?.latest?.totalOrders || 0;
  const productCount = analytics?.latest?.productCount || 0;
  const validCartRates = items
    .map((item) => toFiniteNumber(item.convToCartPdp))
    .filter((value): value is number => value != null);
  const avgCartRate = validCartRates.length
    ? (validCartRates.reduce((sum, value) => sum + value, 0) / validCartRates.length).toLocaleString('ru-RU', { maximumFractionDigits: 2 })
    : '-';

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">店铺分析</h1>
          <p className="text-muted-foreground mt-1">
            查看 OZON 店铺商品销售分析数据（30天）
          </p>
        </div>
        <div className="flex items-center gap-3">
          <select
            className="h-9 rounded-md border border-input bg-background px-3 text-sm ring-offset-background focus:outline-none focus:ring-2 focus:ring-ring"
            value={selectedShopId}
            onChange={(e) => setSelectedShopId(e.target.value)}
          >
            <option value="" disabled>选择店铺</option>
            {shops.map((shop) => (
              <option key={shop.id} value={shop.id}>
                {shop.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="flex gap-1 border-b">
        <button
          className={`px-4 py-2 text-sm font-medium border-b-2 transition-colors ${
            activeTab === 'what_to_sell'
              ? 'border-primary text-foreground'
              : 'border-transparent text-muted-foreground hover:text-foreground'
          }`}
          onClick={() => setActiveTab('what_to_sell')}
        >
          商品分析 (What to Sell)
        </button>
        <button
          className={`px-4 py-2 text-sm font-medium border-b-2 transition-colors ${
            activeTab === 'graphs'
              ? 'border-primary text-foreground'
              : 'border-transparent text-muted-foreground hover:text-foreground'
          }`}
          onClick={() => setActiveTab('graphs')}
        >
          经营图表 (Graphs)
        </button>
        <button
          className={`px-4 py-2 text-sm font-medium border-b-2 transition-colors ${
            activeTab === 'promotions'
              ? 'border-primary text-foreground'
              : 'border-transparent text-muted-foreground hover:text-foreground'
          }`}
          onClick={() => setActiveTab('promotions')}
        >
          促销活动
        </button>
      </div>

      {activeTab === 'graphs' && selectedShopId ? (
        <GraphsTab shopId={selectedShopId} />
      ) : activeTab === 'promotions' && selectedShopId ? (
        <PromotionsTab shopId={selectedShopId} />
      ) : (
        <>
          {analytics?.latest && (
            <p className="text-sm text-muted-foreground">
              最后同步: {formatDate(analytics.latest.syncedAt)}
            </p>
          )}

          {loading ? (
            <div className="flex justify-center py-12">
              <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
            </div>
          ) : !analytics?.latest ? (
            <Card>
              <CardContent className="py-12 text-center">
                <BarChart3 className="h-12 w-12 mx-auto text-muted-foreground/40 mb-4" />
                <p className="text-muted-foreground">暂无分析数据</p>
                <p className="text-sm text-muted-foreground mt-1">
                  请在浏览器扩展中点击&quot;同步店铺分析&quot;将数据推送到 ERP
                </p>
              </CardContent>
            </Card>
          ) : (
            <>
              <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                <Card>
                  <CardHeader className="flex flex-row items-center justify-between pb-2">
                    <CardTitle className="text-sm font-medium">总销售额</CardTitle>
                    <TrendingUp className="h-4 w-4 text-muted-foreground" />
                  </CardHeader>
                  <CardContent>
                    <div className="text-2xl font-bold tabular-nums">
                      {totalSales.toLocaleString('ru-RU', { maximumFractionDigits: 0 })} RUB
                    </div>
                  </CardContent>
                </Card>
                <Card>
                  <CardHeader className="flex flex-row items-center justify-between pb-2">
                    <CardTitle className="text-sm font-medium">总订单数</CardTitle>
                    <ShoppingCart className="h-4 w-4 text-muted-foreground" />
                  </CardHeader>
                  <CardContent>
                    <div className="text-2xl font-bold tabular-nums">{totalOrders.toLocaleString()}</div>
                  </CardContent>
                </Card>
                <Card>
                  <CardHeader className="flex flex-row items-center justify-between pb-2">
                    <CardTitle className="text-sm font-medium">商品数</CardTitle>
                    <Package className="h-4 w-4 text-muted-foreground" />
                  </CardHeader>
                  <CardContent>
                    <div className="text-2xl font-bold tabular-nums">{productCount}</div>
                  </CardContent>
                </Card>
                <Card>
                  <CardHeader className="flex flex-row items-center justify-between pb-2">
                    <CardTitle className="text-sm font-medium">平均加购率</CardTitle>
                    <BarChart3 className="h-4 w-4 text-muted-foreground" />
                  </CardHeader>
                  <CardContent>
                    <div className="text-2xl font-bold tabular-nums">{avgCartRate === '-' ? '-' : `${avgCartRate}%`}</div>
                  </CardContent>
                </Card>
              </div>

              <Card>
                <CardContent className="p-0">
                  <div className="overflow-x-auto">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead className="w-[80px]">SKU</TableHead>
                          <TableHead className="min-w-[200px]">商品名称</TableHead>
                          <TableHead><SortButton label="30天销量" sortKey="soldCount" current={sortKey} onClick={handleSort} /></TableHead>
                          <TableHead><SortButton label="销售额" sortKey="soldSum" current={sortKey} onClick={handleSort} /></TableHead>
                          <TableHead><SortButton label="均价" sortKey="avgPrice" current={sortKey} onClick={handleSort} /></TableHead>
                          <TableHead><SortButton label="加购率" sortKey="convToCartPdp" current={sortKey} onClick={handleSort} /></TableHead>
                          <TableHead><SortButton label="曝光量" sortKey="views" current={sortKey} onClick={handleSort} /></TableHead>
                          <TableHead><SortButton label="库存" sortKey="stock" current={sortKey} onClick={handleSort} /></TableHead>
                          <TableHead>类目</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {sortedItems.map((item) => (
                          <TableRow key={item.sku || item.variantId}>
                            <TableCell className="font-mono text-xs">{item.sku}</TableCell>
                            <TableCell className="max-w-[300px]">
                              <div className="flex items-center gap-2">
                                {item.image ? (
                                  <img src={item.image} alt="" className="w-8 h-8 rounded object-cover shrink-0" />
                                ) : null}
                                <span className="truncate" title={item.name}>{item.name}</span>
                              </div>
                            </TableCell>
                            <TableCell className="tabular-nums">{formatMetric(item.soldCount, { maximumFractionDigits: 0 })}</TableCell>
                            <TableCell className="tabular-nums">{formatMetric(item.soldSum, { maximumFractionDigits: 0 })}</TableCell>
                            <TableCell className="tabular-nums">{formatMetric(item.avgPrice, { maximumFractionDigits: 0 })}</TableCell>
                            <TableCell className="tabular-nums">{formatPercentMetric(item.convToCartPdp)}</TableCell>
                            <TableCell className="tabular-nums">{formatMetric(item.views, { maximumFractionDigits: 0 })}</TableCell>
                            <TableCell className="tabular-nums">{formatMetric(item.stock, { maximumFractionDigits: 0 })}</TableCell>
                            <TableCell className="text-xs text-muted-foreground max-w-[120px] truncate" title={`${item.category1} > ${item.category3}`}>
                              {item.category3 || item.category1}
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                </CardContent>
              </Card>

              {analytics.history.length > 1 && (
                <Card>
                  <CardHeader>
                    <CardTitle className="text-base">历史快照</CardTitle>
                  </CardHeader>
                  <CardContent className="p-0">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>同步时间</TableHead>
                          <TableHead>周期</TableHead>
                          <TableHead className="text-right">商品数</TableHead>
                          <TableHead className="text-right">总销售额</TableHead>
                          <TableHead className="text-right">总订单数</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {analytics.history.map((h) => (
                          <TableRow key={h.id}>
                            <TableCell>{formatDate(h.syncedAt)}</TableCell>
                            <TableCell>{h.period}</TableCell>
                            <TableCell className="text-right tabular-nums">{h.productCount}</TableCell>
                            <TableCell className="text-right tabular-nums">{formatMetric(h.totalSales, { maximumFractionDigits: 0 })}</TableCell>
                            <TableCell className="text-right tabular-nums">{h.totalOrders ?? '-'}</TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </CardContent>
                </Card>
              )}
            </>
          )}
        </>
      )}
    </div>
  );
}

function SortButton({
  label,
  sortKey,
  current,
  onClick,
}: {
  label: string;
  sortKey: SortKey;
  current: SortKey;
  onClick: (key: SortKey) => void;
}) {
  return (
    <button
      className="flex items-center gap-1 hover:text-foreground transition-colors"
      onClick={() => onClick(sortKey)}
    >
      {label}
      <ArrowUpDown className={`h-3 w-3 ${current === sortKey ? 'text-foreground' : 'text-muted-foreground/50'}`} />
    </button>
  );
}

export default function ShopAnalyticsPage() {
  return <ShopAnalyticsContent />;
}
