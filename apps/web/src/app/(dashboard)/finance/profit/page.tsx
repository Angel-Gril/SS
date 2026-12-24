'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { Loader2, TrendingUp, TrendingDown, DollarSign, Percent, Calculator, Download, Upload } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { toast } from '@/components/ui/use-toast';
import { api } from '@/lib/api';
import { formatDate } from '@/lib/utils';
import { PlatformShopFilter, type ShopPlatformFilter, shopPlatformLabel } from '@/components/shops/platform-shop-filter';
import { ProfitRankingBoard } from '@/components/finance/profit-ranking-board';
import { VatProfitEstimator } from '@/components/finance/vat-profit-estimator';

interface Shop { id: string; name: string; platform: string; }

interface ProfitRow {
  id: string;
  postingNumber: string | null;
  shopName: string;
  platform?: string;
  revenue: string;
  purchaseCost: string;
  commission: string;
  shipping: string;
  vat?: string;
  profit: string;
  margin: string;
  createdAt: string;
}

interface ProfitSummary {
  totalRevenue: string;
  totalCost: string;
  totalCommission: string;
  totalShipping: string;
  totalVat?: string;
  vatRate?: string;
  totalAdSpend?: string;
  totalProfit: string;
  netProfit?: string;
  avgMargin: string;
  orderCount: number;
}

export default function ProfitPage() {
  const [shops, setShops] = useState<Shop[]>([]);
  const [platform, setPlatform] = useState<ShopPlatformFilter>('');
  const [shopId, setShopId] = useState('');
  const [rows, setRows] = useState<ProfitRow[]>([]);
  const [summary, setSummary] = useState<ProfitSummary | null>(null);
  const [loading, setLoading] = useState(false);
  const requestSeqRef = useRef(0);
  const [reloadTick, setReloadTick] = useState(0);
  const [importingCost, setImportingCost] = useState(false);
  const costFileInputRef = useRef<HTMLInputElement>(null);

  function downloadCostTemplate() {
    const csv = '﻿sku,purchasePrice,postingNumber\nEXAMPLE-SKU-01,28.50,\n,45.00,12345678-0001-1\n';
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'ss-erp-purchase-costs-template.csv';
    a.click();
    URL.revokeObjectURL(url);
  }

  async function handleCostCsvUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setImportingCost(true);
    try {
      const csv = await file.text();
      const res = await api.post('/api/finance/purchase-costs/import', { csv });
      if (res.code === 1) {
        toast({ title: res.msg || '批量导入采购成本成功' });
        setReloadTick((tick) => tick + 1);
      } else {
        toast({ title: res.msg || '导入失败', variant: 'destructive' });
      }
    } catch {
      toast({ title: '未能确认采购成本导入结果，请刷新核对', variant: 'destructive' });
    } finally {
      setImportingCost(false);
    }
  }

  const [commissionRate, setCommissionRate] = useState('15');
  const [vatRate, setVatRate] = useState('0');
  const [exchangeRate, setExchangeRate] = useState('0.078');
  const [shippingCost, setShippingCost] = useState('0');
  const [startDate, setStartDate] = useState(() => {
    const d = new Date(); d.setDate(d.getDate() - 30);
    return d.toISOString().slice(0, 10);
  });
  const [endDate, setEndDate] = useState(() => new Date().toISOString().slice(0, 10));

  useEffect(() => {
    api.get<Shop[]>('/api/shops').then((res) => {
      if (res.code === 1 && res.data) setShops(res.data);
    }).catch(() => toast({ title: '店铺加载失败，请刷新重试', variant: 'destructive' }));
  }, []);

  async function calculate() {
    const seq = ++requestSeqRef.current;
    setLoading(true);
    setSummary(null);
    setRows([]);
    try {
      const params = new URLSearchParams({
        commissionRate: String(Number(commissionRate) / 100),
        vatRate: String((Number(vatRate) || 0) / 100),
        exchangeRate,
        shippingCost,
        startDate,
        endDate,
      });
      if (platform) params.set('platform', platform);
      if (shopId) params.set('shopId', shopId);
      const res = await api.get<{ summary: ProfitSummary; rows: ProfitRow[] }>(`/api/finance/profit?${params}`);
      if (seq !== requestSeqRef.current) return;
      if (res.code !== 1 || !res.data) {
        toast({ title: res.msg || '利润计算失败，请重试', variant: 'destructive' });
        return;
      }
      setSummary(res.data.summary);
      setRows(res.data.rows);
    } catch {
      if (seq === requestSeqRef.current) {
        toast({ title: '利润计算失败，请重试', variant: 'destructive' });
      }
    } finally {
      if (seq === requestSeqRef.current) setLoading(false);
    }
  }

  // Rates and dates apply on explicit calculation or the next shop/import refresh.
  useEffect(() => {
    void calculate();
    return () => { requestSeqRef.current += 1; };
  }, [platform, shopId, reloadTick]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">利润分析</h1>
          <p className="text-muted-foreground text-sm mt-1">按订单计算利润，支持自定义佣金率、汇率、物流费用与采购成本 CSV 批量导入</p>
        </div>
        <div className="flex items-center gap-2">
          <input ref={costFileInputRef} type="file" accept=".csv,.txt" className="hidden" onChange={handleCostCsvUpload} />
          <Button size="sm" variant="outline" onClick={downloadCostTemplate}>
            <Download className="h-3.5 w-3.5 mr-1.5" /> 下载成本模板
          </Button>
          <Button size="sm" variant="outline" onClick={() => costFileInputRef.current?.click()} disabled={importingCost}>
            {importingCost ? <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" /> : <Upload className="h-3.5 w-3.5 mr-1.5" />}
            批量导入采购成本
          </Button>
        </div>
      </div>

      <Card>
        <CardContent className="pt-4">
          <div className="grid grid-cols-2 md:grid-cols-7 gap-3 items-end">
            <div className="space-y-1 col-span-2">
              <Label className="text-xs">平台 / 店铺</Label>
              <PlatformShopFilter
                shops={shops}
                platform={platform}
                shopId={shopId}
                compact
                onPlatformChange={(next) => { setPlatform(next); setShopId(''); }}
                onShopChange={setShopId}
                className="items-stretch"
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">开始日期</Label>
              <Input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className="h-9" />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">结束日期</Label>
              <Input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className="h-9" />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">佣金率 (%)</Label>
              <Input type="number" step="0.1" value={commissionRate} onChange={(e) => setCommissionRate(e.target.value)} className="h-9" />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">汇率 (RUB→CNY)</Label>
              <Input type="number" step="0.001" value={exchangeRate} onChange={(e) => setExchangeRate(e.target.value)} className="h-9" />
            </div>
            <Button onClick={calculate} disabled={loading} className="h-9">
              {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Calculator className="h-4 w-4" />}
              计算
            </Button>
          </div>
          <div className="mt-3 flex flex-wrap items-end gap-4">
            <div className="space-y-1">
              <Label className="text-xs">默认物流费 (CNY/单)</Label>
              <Input type="number" step="0.1" value={shippingCost} onChange={(e) => setShippingCost(e.target.value)} className="h-9 w-36" />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">跨境增值税 VAT (%)</Label>
              <div className="flex items-center gap-1.5">
                <Input type="number" step="1" min="0" max="50" value={vatRate} onChange={(e) => setVatRate(e.target.value)} className="h-9 w-24" />
                {[
                  { label: '0%', val: '0' },
                  { label: '10%', val: '10' },
                  { label: '22% 俄VAT', val: '22' },
                ].map((preset) => (
                  <Button
                    key={preset.val}
                    type="button"
                    size="sm"
                    variant={vatRate === preset.val ? 'default' : 'outline'}
                    className="h-9 px-2.5 text-xs"
                    onClick={() => setVatRate(preset.val)}
                  >
                    {preset.label}
                  </Button>
                ))}
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      <VatProfitEstimator />

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-muted/30 px-4 py-2.5 text-xs">
        <span className="text-muted-foreground">
          需要批量核对几十至上千条 Ozon 商品清单（支持直接导入 .xlsx / .csv、去极值采购价池、多件装风控与 22% VAT 批量核算）？
        </span>
        <Button asChild size="sm" variant="outline" className="h-7 text-xs">
          <Link href="/collect/costing">进入批量核价工作台 (.xlsx)</Link>
        </Button>
      </div>

      {summary && (
        <div className="grid gap-4 md:grid-cols-4">
          <StatCard icon={DollarSign} label="总营收 (CNY)" value={`¥ ${summary.totalRevenue}`} />
          <StatCard
            icon={TrendingDown}
            label="总成本 (CNY)"
            value={`¥ ${summary.totalCost}`}
            sub={`佣金 ¥${summary.totalCommission} + 物流 ¥${summary.totalShipping}${Number(summary.totalVat || 0) > 0 ? ` + VAT ¥${summary.totalVat}` : ''}`}
          />
          <StatCard
            icon={TrendingUp}
            label={Number(summary.totalAdSpend || 0) > 0 ? '扣广告净利 (CNY)' : '总利润 (CNY)'}
            value={`¥ ${summary.netProfit ?? summary.totalProfit}`}
            sub={Number(summary.totalAdSpend || 0) > 0 ? `订单毛利 ¥${summary.totalProfit} - 广告 ¥${summary.totalAdSpend}` : '已联动 Ozon 广告花费'}
            highlight={Number(summary.netProfit ?? summary.totalProfit) > 0 ? 'green' : 'red'}
          />
          <StatCard icon={Percent} label="平均利润率" value={`${summary.avgMargin}%`} sub={`${summary.orderCount} 笔订单`} />
        </div>
      )}

      <ProfitRankingBoard rows={rows} />

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">订单利润明细</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>订单号</TableHead>
                <TableHead>店铺</TableHead>
                <TableHead className="text-right">营收(CNY)</TableHead>
                <TableHead className="text-right">采购成本</TableHead>
                <TableHead className="text-right">佣金</TableHead>
                <TableHead className="text-right">物流</TableHead>
                <TableHead className="text-right">增值税(VAT)</TableHead>
                <TableHead className="text-right">利润</TableHead>
                <TableHead className="text-right">利润率</TableHead>
                <TableHead>日期</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {loading ? (
                <TableRow>
                  <TableCell colSpan={10} className="h-48 text-center">
                    <Loader2 className="mx-auto h-6 w-6 animate-spin text-muted-foreground" />
                  </TableCell>
                </TableRow>
              ) : rows.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={10} className="h-48 text-center text-muted-foreground">
                    暂无数据，请调整筛选条件后点击"计算"
                  </TableCell>
                </TableRow>
              ) : (
                rows.map((r) => {
                  const profitNum = Number(r.profit);
                  return (
                    <TableRow key={r.id}>
                      <TableCell className="font-mono text-xs">{r.postingNumber || '-'}</TableCell>
                      <TableCell className="text-sm"><div>{r.shopName}</div><div className="text-[10px] text-muted-foreground">{shopPlatformLabel(r.platform)}</div></TableCell>
                      <TableCell className="text-right tabular-nums">{r.revenue}</TableCell>
                      <TableCell className="text-right tabular-nums">{r.purchaseCost}</TableCell>
                      <TableCell className="text-right tabular-nums">{r.commission}</TableCell>
                      <TableCell className="text-right tabular-nums">{r.shipping}</TableCell>
                      <TableCell className="text-right tabular-nums text-muted-foreground">{r.vat ?? '0.00'}</TableCell>
                      <TableCell className={`text-right tabular-nums font-medium ${profitNum >= 0 ? 'text-green-600' : 'text-red-600'}`}>
                        {r.profit}
                      </TableCell>
                      <TableCell className="text-right">
                        <Badge variant={Number(r.margin) >= 20 ? 'success' : Number(r.margin) >= 0 ? 'warning' : 'destructive'}>
                          {r.margin}%
                        </Badge>
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">{formatDate(r.createdAt)}</TableCell>
                    </TableRow>
                  );
                })
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}

function StatCard({ icon: Icon, label, value, sub, highlight }: {
  icon: any;
  label: string;
  value: string;
  sub?: string;
  highlight?: 'green' | 'red';
}) {
  return (
    <Card>
      <CardContent className="pt-4 pb-4">
        <div className="flex items-center gap-2 mb-1">
          <Icon className="h-4 w-4 text-muted-foreground" />
          <span className="text-xs text-muted-foreground">{label}</span>
        </div>
        <div className={`text-xl font-bold ${highlight === 'green' ? 'text-green-600' : highlight === 'red' ? 'text-red-600' : ''}`}>
          {value}
        </div>
        {sub && <div className="text-xs text-muted-foreground mt-0.5">{sub}</div>}
      </CardContent>
    </Card>
  );
}
