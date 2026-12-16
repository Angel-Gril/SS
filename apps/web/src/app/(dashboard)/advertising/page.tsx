'use client';

import { useEffect, useMemo, useState } from 'react';
import { Clock, Download, Key, Loader2, Megaphone, RefreshCw } from 'lucide-react';
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { toast } from '@/components/ui/use-toast';
import { api } from '@/lib/api';
import { SelectMenu } from '@/components/ui/select-menu';

interface ShopAdState {
  shopId: string;
  shopName: string;
  configured: boolean;
  performanceClientId: string | null;
  syncedAt: string | null;
}

interface AdTotals {
  impressions: number;
  clicks: number;
  spend: number;
  orders: number;
  revenue: number;
  ctrPct: number;
  cpc: number;
  roi: number;
  acosPct: number;
}

interface CampaignRow extends AdTotals {
  id: string;
  shopId: string;
  shopName: string;
  title: string;
  state: string;
  advObjectType: string;
  dailyBudget: number;
}

interface SkuAdRow extends AdTotals {
  sku: string;
  title: string;
  campaignId: string;
  shopId: string;
  shopName: string;
}

export default function AdvertisingPage() {
  const [shops, setShops] = useState<ShopAdState[]>([]);
  const [totals, setTotals] = useState<AdTotals>({
    impressions: 0, clicks: 0, spend: 0, orders: 0, revenue: 0, ctrPct: 0, cpc: 0, roi: 0, acosPct: 0,
  });
  const [campaigns, setCampaigns] = useState<CampaignRow[]>([]);
  const [skuMetrics, setSkuMetrics] = useState<SkuAdRow[]>([]);
  const [activeTab, setActiveTab] = useState<'campaigns' | 'skus'>('campaigns');
  const [chartMetric, setChartMetric] = useState<'spend' | 'revenue' | 'impressions' | 'clicks' | 'ctrPct' | 'acosPct' | 'roi'>('spend');
  const [moscowTime, setMoscowTime] = useState('');
  const [selectedShopId, setSelectedShopId] = useState('');
  const [clientId, setClientId] = useState('');
  const [clientSecret, setClientSecret] = useState('');
  const [saving, setSaving] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [loading, setLoading] = useState(true);

  async function loadSummary() {
    setLoading(true);
    const res = await api.get<{ shops: ShopAdState[]; totals: AdTotals; campaigns: CampaignRow[]; skuMetrics?: SkuAdRow[] }>('/api/advertising/summary');
    if (res.code === 1 && res.data) {
      setShops(res.data.shops || []);
      setTotals(res.data.totals);
      setCampaigns(res.data.campaigns || []);
      setSkuMetrics(res.data.skuMetrics || []);
      if (!selectedShopId && res.data.shops?.length) {
        setSelectedShopId(res.data.shops[0]!.shopId);
      }
    }
    setLoading(false);
  }

  useEffect(() => {
    void loadSummary();
    try {
      setMoscowTime(new Intl.DateTimeFormat('zh-CN', {
        timeZone: 'Europe/Moscow',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
      }).format(new Date()));
    } catch { /* ignore */ }
  }, []);

  const AD_METRICS = [
    { key: 'spend', label: '广告消耗' },
    { key: 'revenue', label: '归因销售额' },
    { key: 'impressions', label: '曝光量' },
    { key: 'clicks', label: '点击量' },
    { key: 'ctrPct', label: '点击率 CTR (%)' },
    { key: 'acosPct', label: 'ACOS (%)' },
    { key: 'roi', label: 'ROI (x)' },
  ] as const;

  const chartData = useMemo(() => {
    const src = activeTab === 'campaigns' ? campaigns : skuMetrics;
    return src.slice(0, 12).map((row) => ({
      name: (row.title || ('sku' in row ? row.sku : row.id)).slice(0, 16),
      value: Number(row[chartMetric]) || 0,
    }));
  }, [activeTab, campaigns, skuMetrics, chartMetric]);

  async function saveCredentials() {
    if (!selectedShopId || !clientId.trim() || !clientSecret.trim()) return;
    setSaving(true);
    const res = await api.put('/api/advertising/credentials', {
      shopId: selectedShopId,
      performanceClientId: clientId.trim(),
      performanceClientSecret: clientSecret.trim(),
    });
    setSaving(false);
    if (res.code === 1) {
      setClientSecret('');
      toast({ title: res.msg || '广告 API 授权已保存' });
      void loadSummary();
    } else {
      toast({ title: res.msg || '保存失败', variant: 'destructive' });
    }
  }

  async function syncShopAds(shopId: string) {
    setSyncing(true);
    const res = await api.post('/api/advertising/sync', { shopId });
    setSyncing(false);
    if (res.code === 1) {
      toast({ title: res.msg || '广告同步完成' });
      void loadSummary();
    } else {
      toast({ title: res.msg || '同步失败', variant: 'destructive' });
    }
  }

  function exportCsv() {
    if (activeTab === 'skus') {
      const header = ['店铺', 'SKU', '商品标题', '计划ID', '曝光', '点击', 'CTR%', '消耗', 'CPC', '归因单量', '归因销售额', 'ROI', 'ACOS%'];
      const lines = skuMetrics.map((r) => [
        r.shopName, r.sku, `"${r.title.replace(/"/g, '""')}"`, r.campaignId,
        r.impressions, r.clicks, r.ctrPct, r.spend, r.cpc, r.orders, r.revenue, r.roi, r.acosPct,
      ].join(','));
      const blob = new Blob(['﻿' + [header.join(','), ...lines].join('\n')], { type: 'text/csv;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `ozon-advertising-skus-${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      URL.revokeObjectURL(url);
      return;
    }
    const header = ['店铺', '计划ID', '计划名称', '状态', '曝光', '点击', 'CTR%', '消耗', 'CPC', '归因单量', '归因销售额', 'ROI', 'ACOS%'];
    const lines = campaigns.map((c) => [
      c.shopName, c.id, `"${c.title.replace(/"/g, '""')}"`, c.state,
      c.impressions, c.clicks, c.ctrPct, c.spend, c.cpc, c.orders, c.revenue, c.roi, c.acosPct,
    ].join(','));
    const blob = new Blob(['﻿' + [header.join(','), ...lines].join('\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ozon-ads-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight flex items-center gap-2">
            <Megaphone className="h-6 w-6 text-primary" /> Ozon Performance 广告分析
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            独立绑定 Ozon Performance 广告 API，追踪各计划曝光、点击、CTR、CPC、ROI 与 ACOS（广告费占比）
          </p>
        </div>
        <div className="flex items-center gap-2">
          {moscowTime ? (
            <Badge variant="outline" className="gap-1 text-xs font-normal">
              <Clock className="h-3.5 w-3.5 text-primary" /> 莫斯科时间 (MSK) {moscowTime}
            </Badge>
          ) : null}
          <Button size="sm" variant="outline" onClick={exportCsv} disabled={campaigns.length === 0}>
            <Download className="h-3.5 w-3.5 mr-1.5" /> 导出 CSV
          </Button>
        </div>
      </div>

      {/* 5 项汇总指标 */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3.5">
        {[
          { k: '总曝光量', v: totals.impressions.toLocaleString(), sub: `点击 ${totals.clicks.toLocaleString()}` },
          { k: '点击率 CTR', v: `${totals.ctrPct.toFixed(2)}%`, sub: `CPC ${totals.cpc.toFixed(2)}` },
          { k: '广告总消耗', v: totals.spend.toLocaleString(), sub: '归因订单 ' + totals.orders },
          { k: '归因销售额', v: totals.revenue.toLocaleString(), sub: '广告转化营收' },
          { k: '综合 ROI / ACOS', v: `${totals.roi.toFixed(2)}x`, sub: `ACOS ${totals.acosPct.toFixed(1)}%` },
        ].map((item) => (
          <Card key={item.k} className="border-border/60">
            <CardContent className="p-4">
              <div className="text-xs text-muted-foreground">{item.k}</div>
              <div className="mt-1 text-xl font-bold tabular-nums">{item.v}</div>
              <div className="mt-0.5 text-[11px] text-muted-foreground">{item.sub}</div>
            </CardContent>
          </Card>
        ))}
      </div>

      {/* M15-P1: 左侧指标单选切换多维图表 */}
      <Card className="border-border/60">
        <CardHeader className="pb-2">
          <CardTitle className="text-base">多维指标分布对比（按当前维度 Top 12）</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 lg:grid-cols-[200px_minmax(0,1fr)]">
          <div className="flex flex-wrap lg:flex-col gap-1.5">
            {AD_METRICS.map((m) => (
              <button
                key={m.key}
                type="button"
                onClick={() => setChartMetric(m.key)}
                className={`rounded-lg border px-3 py-1.5 text-left text-xs font-medium transition-colors ${
                  chartMetric === m.key
                    ? 'border-primary bg-primary/10 text-primary'
                    : 'border-border text-muted-foreground hover:text-foreground'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>
          <div className="h-[240px]">
            {chartData.length === 0 ? (
              <div className="flex h-full items-center justify-center text-xs text-muted-foreground">
                暂无已同步广告指标（配置广告 API Key 并同步后自动渲染）
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                  <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Bar dataKey="value" name={AD_METRICS.find((m) => m.key === chartMetric)?.label || '数值'} fill="#6654f5" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </CardContent>
      </Card>

      {/* 独立广告 API 授权 */}
      <Card className="border-border/60">
        <CardHeader className="pb-3">
          <CardTitle className="text-base flex items-center gap-2">
            <Key className="h-4 w-4 text-primary" /> 店铺 Ozon Performance 广告 API 授权（加密存储）
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="grid grid-cols-1 md:grid-cols-4 gap-3 items-end text-xs">
            <div>
              <label className="text-muted-foreground block mb-1">目标店铺</label>
              <SelectMenu
                ariaLabel="选择广告目标店铺"
                className="w-full"
                searchable
                value={selectedShopId}
                onChange={setSelectedShopId}
                placeholder="选择店铺"
                options={shops.map((s) => ({
                  value: s.shopId,
                  label: s.shopName,
                  badge: s.configured ? '已授权' : '未配置',
                }))}
              />
            </div>
            <div>
              <label className="text-muted-foreground">Performance Client ID</label>
              <Input value={clientId} onChange={(e) => setClientId(e.target.value)} autoComplete="off" name="ozon-perf-client-id" placeholder="xxxx@advertising.performance.ozon.ru" className="mt-1 h-9 text-xs" />
            </div>
            <div>
              <label className="text-muted-foreground">Performance Client Secret</label>
              <Input type="password" value={clientSecret} onChange={(e) => setClientSecret(e.target.value)} autoComplete="new-password" name="ozon-perf-client-secret" placeholder="粘贴广告 API Secret" className="mt-1 h-9 text-xs" />
            </div>
            <div className="flex gap-2">
              <Button size="sm" className="h-9 flex-1" onClick={() => void saveCredentials()} disabled={saving || !selectedShopId || !clientId.trim() || !clientSecret.trim()}>
                {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin mr-1" /> : null}
                保存授权
              </Button>
              <Button size="sm" variant="outline" className="h-9" onClick={() => void syncShopAds(selectedShopId)} disabled={syncing || !selectedShopId}>
                {syncing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* 广告计划 / 广告 SKU 双维分析 */}
      <Card className="border-border/60">
        <CardHeader className="pb-3 flex flex-row flex-wrap items-center justify-between gap-2">
          <div className="inline-flex rounded-lg border bg-muted/40 p-1 text-xs">
            <button
              type="button"
              onClick={() => setActiveTab('campaigns')}
              className={`rounded-md px-3 py-1 font-medium transition-colors ${activeTab === 'campaigns' ? 'bg-card text-primary shadow-xs' : 'text-muted-foreground hover:text-foreground'}`}
            >
              广告计划分析 ({campaigns.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('skus')}
              className={`rounded-md px-3 py-1 font-medium transition-colors ${activeTab === 'skus' ? 'bg-card text-primary shadow-xs' : 'text-muted-foreground hover:text-foreground'}`}
            >
              广告 SKU 分析 ({skuMetrics.length})
            </button>
          </div>
        </CardHeader>
        <CardContent>
          {loading ? (
            <div className="py-10 flex justify-center"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>
          ) : activeTab === 'skus' ? (
            skuMetrics.length === 0 ? (
              <div className="py-10 text-center text-xs text-muted-foreground">
                暂无 SKU 维度广告统计行（需广告计划存在真实曝光或消耗报表）
              </div>
            ) : (
              <div className="overflow-x-auto rounded-lg border">
                <table className="w-full text-xs">
                  <thead className="bg-muted/50 text-muted-foreground">
                    <tr>
                      <th className="px-3 py-2 text-left">SKU / 商品</th>
                      <th className="px-3 py-2 text-left">店铺 / 计划</th>
                      <th className="px-3 py-2 text-right">曝光</th>
                      <th className="px-3 py-2 text-right">点击 (CTR)</th>
                      <th className="px-3 py-2 text-right">消耗 (CPC)</th>
                      <th className="px-3 py-2 text-right">归因单量 / 营收</th>
                      <th className="px-3 py-2 text-right">ROI / ACOS</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {skuMetrics.map((r) => (
                      <tr key={`${r.shopId}-${r.campaignId}-${r.sku}`} className={r.acosPct > 25 ? 'bg-rose-50/40 dark:bg-rose-950/20' : ''}>
                        <td className="px-3 py-2">
                          <div className="font-medium truncate max-w-xs">{r.title}</div>
                          <div className="font-mono text-[11px] text-muted-foreground">{r.sku}</div>
                        </td>
                        <td className="px-3 py-2 text-muted-foreground">{r.shopName} · #{r.campaignId}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{r.impressions.toLocaleString()}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{r.clicks} ({r.ctrPct}%)</td>
                        <td className="px-3 py-2 text-right tabular-nums">{r.spend} ({r.cpc})</td>
                        <td className="px-3 py-2 text-right tabular-nums">{r.orders} 单 · {r.revenue}</td>
                        <td className="px-3 py-2 text-right tabular-nums">
                          <span className="font-semibold">{r.roi}x</span>
                          <span className={`ml-1.5 ${r.acosPct > 25 ? 'text-rose-600 font-semibold' : 'text-muted-foreground'}`}>
                            ACOS {r.acosPct}%
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
          ) : campaigns.length === 0 ? (
            <div className="py-10 text-center text-xs text-muted-foreground">
              绑定店铺 Performance API 凭证并点击同步后，此处将展示各广告计划的 ROI 与 ACOS 数据
            </div>
          ) : (
            <div className="overflow-x-auto rounded-lg border">
              <table className="w-full text-xs">
                <thead className="bg-muted/50 text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2 text-left">店铺 / 计划</th>
                    <th className="px-3 py-2 text-left">状态</th>
                    <th className="px-3 py-2 text-right">曝光</th>
                    <th className="px-3 py-2 text-right">点击 (CTR)</th>
                    <th className="px-3 py-2 text-right">消耗 (CPC)</th>
                    <th className="px-3 py-2 text-right">归因销售额</th>
                    <th className="px-3 py-2 text-right">ROI / ACOS</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {campaigns.map((c) => (
                    <tr key={`${c.shopId}-${c.id}`} className={c.acosPct > 25 ? 'bg-rose-50/40 dark:bg-rose-950/20' : ''}>
                      <td className="px-3 py-2">
                        <div className="font-medium">{c.title}</div>
                        <div className="text-[11px] text-muted-foreground">{c.shopName} · #{c.id}</div>
                      </td>
                      <td className="px-3 py-2"><Badge variant="outline" className="text-[10px]">{c.state || '-'}</Badge></td>
                      <td className="px-3 py-2 text-right tabular-nums">{c.impressions.toLocaleString()}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{c.clicks} ({c.ctrPct}%)</td>
                      <td className="px-3 py-2 text-right tabular-nums">{c.spend} ({c.cpc})</td>
                      <td className="px-3 py-2 text-right tabular-nums font-medium">{c.revenue}</td>
                      <td className="px-3 py-2 text-right tabular-nums">
                        <span className="font-semibold">{c.roi}x</span>
                        <span className={`ml-1.5 ${c.acosPct > 25 ? 'text-rose-600 font-semibold' : 'text-muted-foreground'}`}>
                          ACOS {c.acosPct}%
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
