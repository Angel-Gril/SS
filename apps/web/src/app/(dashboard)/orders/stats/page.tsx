'use client';

import { Fragment, useEffect, useMemo, useState } from 'react';
import { RefreshCw, Loader2, ChevronDown, ChevronRight, Download, TrendingUp } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { api } from '@/lib/api';
import { formatCurrency } from '@/lib/utils';
import { toast } from '@/components/ui/use-toast';

interface Metrics {
  allOrderCount: number;
  allOrderAmount: number;
  cancelledCount: number;
  cancelledAmount: number;
  returnedCount: number;
  returnedAmount: number;
  normalCount: number;
  deliveredCount: number;
  inTransitCount: number;
  cancelRate: number;
  returnRate: number;
  saleAmountCny: number;
  commissionCny: number;
  purchaseCostCny: number;
  packageFeeCny: number;
  shippingDomesticCny: number;
  shippingLastMileCny: number;
  shippingIntlCny: number;
  shippingPostCny: number;
  totalShippingCny: number;
  adClickCny: number;
  adCpaCny: number;
  adReviewCny: number;
  adQuickCny: number;
  adPremiumCny: number;
  adBrandCny: number;
  totalAdCny: number;
  penaltyIndexCny: number;
  penaltyPickfailCny: number;
  refundPartialCny: number;
  disputeCny: number;
  serviceOtherCny: number;
  totalPenaltyCny: number;
  otherFeeCny: number;
  profitCny: number;
  totalInvestment: number;
  roiPct: number;
  marginPct: number;
}

interface ShopRow {
  shopId: string;
  shopName: string;
  platform: string;
  metrics: Metrics;
  computedAt: string;
}

interface AccountStatsResponse {
  yearMonth: string;
  accountSummary: { metrics: Metrics; computedAt: string } | null;
  shops: ShopRow[];
}

interface MonthlySummaryRow {
  yearMonth: string;
  totalOrders: number;
  validOrders: number;
  deliveredOrders: number;
  cancelledOrders: number;
  validRevenue: number;
  cancelledRevenue: number;
  cancelRate: number;
  purchaseCostCny?: number;
  estimatedGrossProfitCny?: number | null;
  saleAmountCny: number | null;
  profitCny: number | null;
  marginPct: number | null;
}

interface MonthlySummaryResponse {
  months: MonthlySummaryRow[];
  shops: { id: string; name: string; platform: string }[];
}

const N = (v: unknown) => Number(v ?? 0);
const fmt = (v: number) => formatCurrency(Math.round(v * 100) / 100, 'CNY');

function csvCell(value: unknown): string {
  const raw = String(value ?? '');
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
}

function downloadMonthlyCsv(months: MonthlySummaryRow[], shopLabel: string) {
  const headers = ['月份', '总订单数', '有效订单数', '已送达数', '取消单数', '取消率(%)', '有效销售额', '财务核算销售额(CNY)', '财务核算净利(CNY)', '利润率(%)'];
  const lines = [
    headers.map(csvCell).join(','),
    ...months.map((row) => [
      row.yearMonth,
      row.totalOrders,
      row.validOrders,
      row.deliveredOrders,
      row.cancelledOrders,
      row.cancelRate.toFixed(2),
      row.validRevenue.toFixed(2),
      row.saleAmountCny != null ? row.saleAmountCny.toFixed(2) : '',
      row.profitCny != null ? row.profitCny.toFixed(2) : '',
      row.marginPct != null ? row.marginPct.toFixed(2) : '',
    ].map(csvCell).join(',')),
  ];
  const bom = String.fromCharCode(0xfeff);
  const blob = new Blob([`${bom}${lines.join('\r\n')}`], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `monthly-order-stats-${shopLabel}-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

function getRecentMonths(count = 12): string[] {
  const result: string[] = [];
  const now = new Date();
  for (let i = 0; i < count; i++) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    result.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
  }
  return result;
}

function HoverDetail({ label, value, items }: { label: string; value: number; items: { name: string; amount: number }[] }) {
  return (
    <div className="group relative">
      <span className="cursor-help underline decoration-dotted">{fmt(value)}</span>
      <div className="invisible group-hover:visible absolute z-50 right-0 top-full mt-1 bg-white dark:bg-zinc-900 text-foreground border border-border rounded-md shadow-xl p-3 min-w-[220px] text-xs">
        <div className="font-medium mb-1.5">{label} 明细</div>
        {items.map((it) => (
          <div key={it.name} className="flex justify-between gap-3 py-0.5">
            <span className="text-muted-foreground">{it.name}</span>
            <span className="tabular-nums">{fmt(it.amount)}</span>
          </div>
        ))}
        <div className="border-t mt-1.5 pt-1.5 flex justify-between font-medium">
          <span>合计</span>
          <span className="tabular-nums">{fmt(value)}</span>
        </div>
      </div>
    </div>
  );
}

export default function OrderStatsPage() {
  const [yearMonth, setYearMonth] = useState(getRecentMonths(1)[0]);
  const [rangeMonths, setRangeMonths] = useState(12);
  const [selectedShopId, setSelectedShopId] = useState('');
  const [monthlySummary, setMonthlySummary] = useState<MonthlySummaryResponse | null>(null);
  const [monthlyLoading, setMonthlyLoading] = useState(true);
  const [data, setData] = useState<AccountStatsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [recomputing, setRecomputing] = useState(false);
  const [batchRecomputing, setBatchRecomputing] = useState(false);
  const [recomputingMonth, setRecomputingMonth] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [expandedShops, setExpandedShops] = useState<Set<string>>(new Set());

  useEffect(() => { fetchData(); }, [yearMonth]);
  useEffect(() => { fetchMonthlySummary(); }, [rangeMonths, selectedShopId]);

  async function fetchMonthlySummary() {
    setMonthlyLoading(true);
    const params = new URLSearchParams({ months: String(rangeMonths) });
    if (selectedShopId) params.set('shopId', selectedShopId);
    const res = await api.get<MonthlySummaryResponse>(`/api/orders/analytics/monthly-summary?${params}`);
    if (res.code === 1 && res.data) setMonthlySummary(res.data);
    setMonthlyLoading(false);
  }

  async function fetchData() {
    setLoading(true);
    const res = await api.get<AccountStatsResponse>(`/api/orders/analytics/account-stats?yearMonth=${yearMonth}`);
    if (res.code === 1 && res.data) setData(res.data);
    setLoading(false);
  }

  async function handleRecompute(targetMonth = yearMonth) {
    if (!targetMonth) return;
    setRecomputing(true);
    setRecomputingMonth(targetMonth);
    const res = await api.post<{ shopCount: number }>('/api/orders/analytics/recompute', { yearMonth: targetMonth });
    if (res.code === 1) {
      toast({ title: `${targetMonth} 核算任务已提交`, description: `${res.data?.shopCount} 个店铺，预计 1-3 分钟后刷新查看结果` });
    } else {
      toast({ title: '提交失败', description: res.msg, variant: 'destructive' });
    }
    setRecomputing(false);
    setRecomputingMonth(null);
  }

  async function handleBatchRecompute() {
    const targets = monthsRows
      .filter((row) => row.profitCny == null && row.validOrders > 0)
      .map((row) => row.yearMonth);
    const queue = targets.length ? targets : [yearMonth];
    setBatchRecomputing(true);
    let okCount = 0;
    let lastError = '';
    for (const ym of queue) {
      const res = await api.post<{ shopCount: number }>('/api/orders/analytics/recompute', { yearMonth: ym });
      if (res.code === 1) okCount += 1;
      else lastError = res.msg || '提交失败';
    }
    setBatchRecomputing(false);
    if (okCount > 0) {
      toast({
        title: `已提交 ${okCount}/${queue.length} 个月的核算任务`,
        description: '后台正在拉取财务并汇总利润，预计 1-3 分钟后刷新生效',
      });
    } else {
      toast({ title: '批量核算提交失败', description: lastError, variant: 'destructive' });
    }
  }

  async function handleFinanceSync() {
    setSyncing(true);
    const res = await api.post<{ shops: string[] }>('/api/orders/analytics/finance-sync', { days: 30 });
    if (res.code === 1) {
      toast({ title: '同步任务已提交', description: `正在同步 ${res.data?.shops.length} 个店铺的 OZON 财务流水并自动刷新月报` });
    } else {
      toast({ title: '提交失败', description: res.msg, variant: 'destructive' });
    }
    setSyncing(false);
  }

  function toggleExpand(shopId: string) {
    const next = new Set(expandedShops);
    if (next.has(shopId)) next.delete(shopId); else next.add(shopId);
    setExpandedShops(next);
  }

  const monthsRows = monthlySummary?.months ?? [];
  const monthlyTotals = useMemo(() => {
    const totalOrders = monthsRows.reduce((s, r) => s + r.totalOrders, 0);
    const validOrders = monthsRows.reduce((s, r) => s + r.validOrders, 0);
    const cancelledOrders = monthsRows.reduce((s, r) => s + r.cancelledOrders, 0);
    const validRevenue = monthsRows.reduce((s, r) => s + r.validRevenue, 0);
    const profitRows = monthsRows.filter((r) => r.profitCny != null);
    const totalProfit = profitRows.reduce((s, r) => s + Number(r.profitCny ?? 0), 0);
    const maxRevenue = Math.max(1, ...monthsRows.map((r) => r.validRevenue));
    const avgCancelRate = totalOrders > 0 ? (cancelledOrders / totalOrders) * 100 : 0;
    return { totalOrders, validOrders, cancelledOrders, validRevenue, totalProfit, hasProfit: profitRows.length > 0, maxRevenue, avgCancelRate };
  }, [monthsRows]);

  const summary = data?.accountSummary?.metrics;
  const shops = data?.shops ?? [];
  const activeShopName = selectedShopId
    ? (monthlySummary?.shops.find((s) => s.id === selectedShopId)?.name || 'shop')
    : 'all-shops';

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-2xl font-bold">按月订单与财务统计</h1>
          <p className="text-muted-foreground text-sm mt-1">近 12 个月有效订单/销售额趋势对比，以及单月按账户/店铺精细财务报表（已排除取消单重复干扰）</p>
        </div>
        <div className="flex gap-2 items-center flex-wrap">
          <select
            value={selectedShopId}
            onChange={(e) => setSelectedShopId(e.target.value)}
            className="h-9 rounded-md border bg-background px-3 text-sm"
            aria-label="筛选店铺"
          >
            <option value="">全部活跃店铺</option>
            {(monthlySummary?.shops ?? []).map((s) => (
              <option key={s.id} value={s.id}>{s.name} ({s.platform})</option>
            ))}
          </select>
          <select
            value={String(rangeMonths)}
            onChange={(e) => setRangeMonths(Number(e.target.value))}
            className="h-9 rounded-md border bg-background px-3 text-sm"
            aria-label="月度范围"
          >
            <option value="6">近 6 个月</option>
            <option value="12">近 12 个月</option>
          </select>
          <Button
            size="sm"
            variant="outline"
            disabled={!monthsRows.length}
            onClick={() => downloadMonthlyCsv(monthsRows, activeShopName)}
          >
            <Download className="h-4 w-4 mr-1" />
            导出月报 CSV
          </Button>
          <select
            value={yearMonth}
            onChange={(e) => setYearMonth(e.target.value)}
            className="h-9 rounded-md border bg-background px-3 text-sm"
            aria-label="选择明细月份"
          >
            {getRecentMonths(12).map((m) => (
              <option key={m} value={m}>{m}</option>
            ))}
          </select>
          <Button size="sm" variant="outline" onClick={handleFinanceSync} disabled={syncing}>
            {syncing ? <Loader2 className="h-4 w-4 mr-1 animate-spin" /> : <RefreshCw className="h-4 w-4 mr-1" />}
            同步财务流水
          </Button>
          <Button size="sm" variant="outline" onClick={() => void handleRecompute(yearMonth)} disabled={recomputing || batchRecomputing}>
            {recomputing ? <Loader2 className="h-4 w-4 mr-1 animate-spin" /> : <RefreshCw className="h-4 w-4 mr-1" />}
            重算 {yearMonth}
          </Button>
          <Button size="sm" onClick={handleBatchRecompute} disabled={batchRecomputing || recomputing}>
            {batchRecomputing ? <Loader2 className="h-4 w-4 mr-1 animate-spin" /> : <RefreshCw className="h-4 w-4 mr-1" />}
            一键核算全部未算月份
          </Button>
        </div>
      </div>

      {/* 近 N 个月按月趋势对比 */}
      <Card>
        <CardHeader className="pb-3 flex flex-row items-center justify-between flex-wrap gap-2">
          <div className="flex items-center gap-2">
            <TrendingUp className="h-4 w-4 text-primary" />
            <CardTitle className="text-base">近 {rangeMonths} 个月订单与有效销售额趋势</CardTitle>
          </div>
          <div className="flex flex-wrap gap-4 text-xs text-muted-foreground">
            <span>有效订单 <strong className="text-foreground tabular-nums">{monthlyTotals.validOrders}</strong> / {monthlyTotals.totalOrders}</span>
            <span>有效销售额 <strong className="text-foreground tabular-nums">{fmt(monthlyTotals.validRevenue)}</strong></span>
            <span>平均取消率 <strong className="text-foreground tabular-nums">{monthlyTotals.avgCancelRate.toFixed(2)}%</strong></span>
            {monthlyTotals.hasProfit && (
              <span>已核算净利 <strong className={`tabular-nums ${monthlyTotals.totalProfit >= 0 ? 'text-green-600' : 'text-red-600'}`}>{fmt(monthlyTotals.totalProfit)}</strong></span>
            )}
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          {monthlyLoading ? (
            <div className="py-10 text-center text-sm text-muted-foreground">正在汇总月度数据...</div>
          ) : (
            <>
              <div className="grid grid-cols-6 md:grid-cols-12 gap-2 items-end h-36 pt-2">
                {monthsRows.map((row) => {
                  const pct = Math.max(4, Math.round((row.validRevenue / monthlyTotals.maxRevenue) * 100));
                  const active = row.yearMonth === yearMonth;
                  return (
                    <button
                      key={row.yearMonth}
                      type="button"
                      onClick={() => setYearMonth(row.yearMonth)}
                      className={`group flex flex-col items-center gap-1 h-full justify-end rounded px-1 py-1 transition ${active ? 'bg-primary/10 ring-1 ring-primary/40' : 'hover:bg-muted/50'}`}
                      title={`${row.yearMonth} · 有效单 ${row.validOrders} · 有效销售额 ${fmt(row.validRevenue)} · 取消率 ${row.cancelRate.toFixed(1)}%`}
                    >
                      <span className="text-[10px] text-muted-foreground tabular-nums">{row.validOrders}</span>
                      <div className="w-full flex-1 flex items-end">
                        <div
                          className={`w-full rounded-t transition-all ${active ? 'bg-primary' : 'bg-primary/60 group-hover:bg-primary/85'}`}
                          style={{ height: `${row.validRevenue > 0 ? pct : 3}%` }}
                        />
                      </div>
                      <span className="text-[10px] tabular-nums text-muted-foreground">{row.yearMonth.slice(5)}月</span>
                    </button>
                  );
                })}
              </div>

              <div className="overflow-x-auto border rounded-md">
                <table className="w-full text-xs">
                  <thead className="bg-muted/50">
                    <tr>
                      <th className="text-left px-3 py-2">月份</th>
                      <th className="text-right px-3 py-2">总订单</th>
                      <th className="text-right px-3 py-2">有效订单</th>
                      <th className="text-right px-3 py-2">已送达</th>
                      <th className="text-right px-3 py-2">取消单</th>
                      <th className="text-right px-3 py-2">取消率</th>
                      <th className="text-right px-3 py-2">有效销售额</th>
                      <th className="text-right px-3 py-2">财务核算净利</th>
                      <th className="text-right px-3 py-2">利润率</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[...monthsRows].reverse().map((row) => {
                      const active = row.yearMonth === yearMonth;
                      return (
                        <tr
                          key={row.yearMonth}
                          onClick={() => setYearMonth(row.yearMonth)}
                          className={`border-t cursor-pointer transition ${active ? 'bg-primary/5 font-medium' : 'hover:bg-muted/30'}`}
                        >
                          <td className="px-3 py-2 tabular-nums">
                            {row.yearMonth}
                            {active && <Badge variant="secondary" className="ml-1.5 text-[10px]">当前明细</Badge>}
                          </td>
                          <td className="text-right px-3 py-2 tabular-nums">{row.totalOrders}</td>
                          <td className="text-right px-3 py-2 tabular-nums">{row.validOrders}</td>
                          <td className="text-right px-3 py-2 tabular-nums">{row.deliveredOrders}</td>
                          <td className="text-right px-3 py-2 tabular-nums text-muted-foreground">{row.cancelledOrders}</td>
                          <td className="text-right px-3 py-2 tabular-nums">{row.cancelRate.toFixed(2)}%</td>
                          <td className="text-right px-3 py-2 tabular-nums">{fmt(row.validRevenue)}</td>
                          <td className={`text-right px-3 py-2 tabular-nums ${row.profitCny == null ? 'text-muted-foreground' : row.profitCny >= 0 ? 'text-green-600' : 'text-red-600'}`}>
                            {row.profitCny != null ? (
                              fmt(row.profitCny)
                            ) : row.validOrders > 0 ? (
                              <div className="inline-flex items-center justify-end gap-1.5">
                                {row.estimatedGrossProfitCny != null && (
                                  <span className="text-foreground" title={`实时订单预估毛利（有效销售额 - 已录采购成本 ${fmt(row.purchaseCostCny ?? 0)}，未扣平台佣金物流）`}>
                                    预估毛利 {fmt(row.estimatedGrossProfitCny)}
                                  </span>
                                )}
                                <button
                                  type="button"
                                  disabled={recomputing || batchRecomputing}
                                  onClick={(event) => {
                                    event.stopPropagation();
                                    void handleRecompute(row.yearMonth);
                                  }}
                                  className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-primary hover:bg-primary/10 disabled:opacity-50"
                                  title={`提交 ${row.yearMonth} 财务利润核算`}
                                >
                                  {recomputingMonth === row.yearMonth
                                    ? '核算中...'
                                    : row.estimatedGrossProfitCny != null
                                      ? '精算'
                                      : '未核算 · 点击核算'}
                                </button>
                              </div>
                            ) : (
                              '无有效单'
                            )}
                          </td>
                          <td className="text-right px-3 py-2 tabular-nums text-muted-foreground">
                            {row.marginPct != null ? `${row.marginPct.toFixed(2)}%` : '—'}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </CardContent>
      </Card>

      {loading ? (
        <Card><CardContent className="py-16 text-center text-muted-foreground">加载 {yearMonth} 财务明细中...</CardContent></Card>
      ) : !summary ? (
        <Card>
          <CardContent className="py-14 text-center space-y-3">
            <p className="text-muted-foreground">{yearMonth} 暂无已核算的精细财务快照</p>
            <p className="text-xs text-muted-foreground">上方月度趋势已展示实时订单与有效销售额；如需查看佣金/广告/罚款/净利明细，可点「同步财务流水」或「重算 {yearMonth}」（每日凌晨也会自动刷新）</p>
          </CardContent>
        </Card>
      ) : (
        <>
          <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
            <SummaryCard label={`${yearMonth} 核算销售额`} value={fmt(N(summary.saleAmountCny))} />
            <SummaryCard label="销售单数" value={String(summary.allOrderCount)} sub={`正常 ${summary.normalCount} · 完成 ${summary.deliveredCount}`} />
            <SummaryCard label="退货率" value={`${N(summary.returnRate).toFixed(2)}%`} sub={`${summary.returnedCount} 单（已去重）`} />
            <SummaryCard label="利润" value={fmt(N(summary.profitCny))} highlight={N(summary.profitCny) >= 0 ? 'positive' : 'negative'} />
            <SummaryCard label="利润率" value={`${N(summary.marginPct).toFixed(2)}%`} sub={`ROI ${N(summary.roiPct).toFixed(2)}%`} />
          </div>

          <Card>
            <CardHeader><CardTitle className="text-base">{yearMonth} 店铺财务明细</CardTitle></CardHeader>
            <CardContent className="p-0 overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-muted/50 text-xs">
                  <tr>
                    <th className="text-left px-3 py-2.5 sticky left-0 bg-muted/50 z-10 min-w-[160px]">店铺</th>
                    <th className="text-right px-3 py-2.5">销售额</th>
                    <th className="text-right px-3 py-2.5">单数</th>
                    <th className="text-right px-3 py-2.5">退货率</th>
                    <th className="text-right px-3 py-2.5">销售佣金</th>
                    <th className="text-right px-3 py-2.5">进货</th>
                    <th className="text-right px-3 py-2.5">打包</th>
                    <th className="text-right px-3 py-2.5">总物流费</th>
                    <th className="text-right px-3 py-2.5">广告费</th>
                    <th className="text-right px-3 py-2.5">罚款</th>
                    <th className="text-right px-3 py-2.5 font-semibold">利润</th>
                    <th className="text-right px-3 py-2.5">利润率</th>
                  </tr>
                </thead>
                <tbody>
                  {shops.length === 0 ? (
                    <tr><td colSpan={12} className="text-center py-8 text-muted-foreground">暂无店铺数据</td></tr>
                  ) : shops.map((shop) => {
                    const m = shop.metrics;
                    const expanded = expandedShops.has(shop.shopId);
                    return (
                      <Fragment key={shop.shopId}>
                        <tr className="border-t hover:bg-muted/30">
                          <td className="px-3 py-2.5 sticky left-0 bg-background hover:bg-muted/30 z-10">
                            <button onClick={() => toggleExpand(shop.shopId)} className="flex items-center gap-1.5 font-medium">
                              {expanded ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
                              {shop.shopName}
                              <Badge variant="outline" className="text-[10px] ml-1">{shop.platform}</Badge>
                            </button>
                          </td>
                          <td className="text-right px-3 py-2.5 tabular-nums">{fmt(N(m.saleAmountCny))}</td>
                          <td className="text-right px-3 py-2.5 tabular-nums">{m.allOrderCount}</td>
                          <td className="text-right px-3 py-2.5 tabular-nums">{N(m.returnRate).toFixed(2)}%</td>
                          <td className="text-right px-3 py-2.5 tabular-nums">{fmt(N(m.commissionCny))}</td>
                          <td className="text-right px-3 py-2.5 tabular-nums">{fmt(N(m.purchaseCostCny))}</td>
                          <td className="text-right px-3 py-2.5 tabular-nums">{fmt(N(m.packageFeeCny))}</td>
                          <td className="text-right px-3 py-2.5 tabular-nums">
                            <HoverDetail
                              label="物流费"
                              value={N(m.totalShippingCny)}
                              items={[
                                { name: '线下物流', amount: N(m.shippingDomesticCny) },
                                { name: '尾程配送 (66)', amount: N(m.shippingLastMileCny) },
                                { name: '国际配送 (67)', amount: N(m.shippingIntlCny) },
                                { name: '邮政配送 (30)', amount: N(m.shippingPostCny) },
                              ]}
                            />
                          </td>
                          <td className="text-right px-3 py-2.5 tabular-nums">
                            <HoverDetail
                              label="广告费"
                              value={N(m.totalAdCny)}
                              items={[
                                { name: '点击付费 (41)', amount: N(m.adClickCny) },
                                { name: '按订单付费 (54)', amount: N(m.adCpaCny) },
                                { name: '评论积分 (47)', amount: N(m.adReviewCny) },
                                { name: '快速评价 (96)', amount: N(m.adQuickCny) },
                                { name: 'Premium 订阅 (52)', amount: N(m.adPremiumCny) },
                                { name: '品牌推广 (3)', amount: N(m.adBrandCny) },
                              ]}
                            />
                          </td>
                          <td className="text-right px-3 py-2.5 tabular-nums">
                            <HoverDetail
                              label="罚款"
                              value={N(m.totalPenaltyCny)}
                              items={[
                                { name: '错误指数超标 (93)', amount: N(m.penaltyIndexCny) },
                                { name: '配货不全 (77)', amount: N(m.penaltyPickfailCny) },
                                { name: '部分赔偿 (10)', amount: N(m.refundPartialCny) },
                                { name: '赔偿争议 (25)', amount: N(m.disputeCny) },
                                { name: '其他服务 (14)', amount: N(m.serviceOtherCny) },
                              ]}
                            />
                          </td>
                          <td className={`text-right px-3 py-2.5 tabular-nums font-semibold ${N(m.profitCny) >= 0 ? 'text-green-600' : 'text-red-600'}`}>
                            {fmt(N(m.profitCny))}
                          </td>
                          <td className={`text-right px-3 py-2.5 tabular-nums ${N(m.marginPct) >= 0 ? 'text-green-600' : 'text-red-600'}`}>
                            {N(m.marginPct).toFixed(2)}%
                          </td>
                        </tr>
                        {expanded && (
                          <tr className="border-t bg-muted/20">
                            <td colSpan={12} className="px-3 py-3">
                              <div className="grid grid-cols-2 md:grid-cols-4 gap-x-6 gap-y-2 text-xs">
                                <DetailItem label="所有订单" value={`${m.allOrderCount} 单 / ${fmt(N(m.allOrderAmount))}`} />
                                <DetailItem label="取消" value={`${m.cancelledCount} 单 / ${fmt(N(m.cancelledAmount))}`} />
                                <DetailItem label="退货" value={`${m.returnedCount} 单 / ${fmt(N(m.returnedAmount))}`} />
                                <DetailItem label="正常" value={`${m.normalCount} 单`} />
                                <DetailItem label="完成" value={`${m.deliveredCount} 单`} />
                                <DetailItem label="在途" value={`${m.inTransitCount} 单`} />
                                <DetailItem label="取消率" value={`${N(m.cancelRate).toFixed(2)}%`} />
                                <DetailItem label="退货率" value={`${N(m.returnRate).toFixed(2)}%`} />
                                <DetailItem label="总投入" value={fmt(N(m.totalInvestment))} />
                                <DetailItem label="投产比 (ROI)" value={`${N(m.roiPct).toFixed(2)}%`} />
                                <DetailItem label="其它费用" value={fmt(N(m.otherFeeCny))} />
                                <DetailItem label="计算时间" value={new Date(shop.computedAt).toLocaleString('zh-CN')} />
                              </div>
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    );
                  })}
                </tbody>
                {shops.length > 0 && summary && (
                  <tfoot className="bg-muted/50 font-medium border-t-2">
                    <tr>
                      <td className="px-3 py-2.5 sticky left-0 bg-muted/50">账户汇总</td>
                      <td className="text-right px-3 py-2.5 tabular-nums">{fmt(N(summary.saleAmountCny))}</td>
                      <td className="text-right px-3 py-2.5 tabular-nums">{summary.allOrderCount}</td>
                      <td className="text-right px-3 py-2.5 tabular-nums">{N(summary.returnRate).toFixed(2)}%</td>
                      <td className="text-right px-3 py-2.5 tabular-nums">{fmt(N(summary.commissionCny))}</td>
                      <td className="text-right px-3 py-2.5 tabular-nums">{fmt(N(summary.purchaseCostCny))}</td>
                      <td className="text-right px-3 py-2.5 tabular-nums">{fmt(N(summary.packageFeeCny))}</td>
                      <td className="text-right px-3 py-2.5 tabular-nums">{fmt(N(summary.totalShippingCny))}</td>
                      <td className="text-right px-3 py-2.5 tabular-nums">{fmt(N(summary.totalAdCny))}</td>
                      <td className="text-right px-3 py-2.5 tabular-nums">{fmt(N(summary.totalPenaltyCny))}</td>
                      <td className={`text-right px-3 py-2.5 tabular-nums font-bold ${N(summary.profitCny) >= 0 ? 'text-green-600' : 'text-red-600'}`}>
                        {fmt(N(summary.profitCny))}
                      </td>
                      <td className={`text-right px-3 py-2.5 tabular-nums ${N(summary.marginPct) >= 0 ? 'text-green-600' : 'text-red-600'}`}>
                        {N(summary.marginPct).toFixed(2)}%
                      </td>
                    </tr>
                  </tfoot>
                )}
              </table>
            </CardContent>
          </Card>

          {data?.accountSummary?.computedAt && (
            <p className="text-xs text-muted-foreground text-right">
              数据更新于 {new Date(data.accountSummary.computedAt).toLocaleString('zh-CN')}
              · 利润 = 销售额 - 佣金 - 进货 - 打包 - 总物流费 - 广告费 - 罚款 - 其它
            </p>
          )}
        </>
      )}
    </div>
  );
}

function SummaryCard({ label, value, sub, highlight }: { label: string; value: string; sub?: string; highlight?: 'positive' | 'negative' }) {
  const valueColor = highlight === 'positive' ? 'text-green-600' : highlight === 'negative' ? 'text-red-600' : '';
  return (
    <Card>
      <CardContent className="pt-5">
        <p className="text-xs text-muted-foreground mb-1">{label}</p>
        <p className={`text-xl font-bold tabular-nums ${valueColor}`}>{value}</p>
        {sub && <p className="text-xs text-muted-foreground mt-0.5">{sub}</p>}
      </CardContent>
    </Card>
  );
}

function DetailItem({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-2">
      <span className="text-muted-foreground">{label}:</span>
      <span className="tabular-nums">{value}</span>
    </div>
  );
}
