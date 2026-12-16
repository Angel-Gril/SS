'use client';

import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  AlertTriangle,
  Download,
  FolderKanban,
  Loader2,
  RefreshCw,
  RotateCcw,
  Sparkles,
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { toast } from '@/components/ui/use-toast';
import { api } from '@/lib/api';
import { formatCurrency } from '@/lib/utils';
import { SeoAuditPanel } from '@/components/business-insights/seo-audit-panel';

interface DiagnosisItem {
  id: string;
  shopId: string;
  shopName: string;
  productId: string;
  sku: string;
  title: string;
  anomalyType: 'NEGATIVE_MARGIN' | 'LOW_MARGIN' | 'HIGH_RETURN_RATE' | 'ZERO_SALES_30D' | 'HIGH_IMPRESSION_LOW_CTR' | 'HIGH_VIEW_LOW_CART';
  anomalyLabel: string;
  severity: 'critical' | 'high' | 'medium';
  priority: 'P0' | 'P1' | 'P2';
  confidence: 'high' | 'medium';
  factors: string[];
  suggestion: string;
  metrics: {
    units30d: number;
    returns30d: number;
    returnRatePct: number;
    revenueCny: number;
    costCny: number;
    profitCny: number;
    marginPct: number;
    stock: number;
  };
}

interface DiagnosisSummary {
  totalDiagnoses: number;
  criticalCount: number;
  negativeMarginCount: number;
  highReturnCount: number;
  stagnantCount: number;
}

interface ShopGroupRow {
  shopId: string;
  shopName: string;
  platform: string;
  groupName: string;
}

export default function BusinessInsightsPage() {
  const router = useRouter();
  const [summary, setSummary] = useState<DiagnosisSummary>({
    totalDiagnoses: 0, criticalCount: 0, negativeMarginCount: 0, highReturnCount: 0, stagnantCount: 0,
  });
  const [diagnoses, setDiagnoses] = useState<DiagnosisItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [typeFilter, setTypeFilter] = useState<string>('ALL');
  const [search, setSearch] = useState('');
  const [relistingId, setRelistingId] = useState<string | null>(null);
  const [groupRows, setGroupRows] = useState<ShopGroupRow[]>([]);
  const [savingGroups, setSavingGroups] = useState(false);

  async function loadData() {
    setLoading(true);
    const [diagRes, grpRes] = await Promise.all([
      api.get<{ summary: DiagnosisSummary; diagnoses: DiagnosisItem[] }>('/api/business-insights/diagnoses'),
      api.get<{ rows: ShopGroupRow[] }>('/api/business-insights/shop-groups'),
    ]);
    if (diagRes.code === 1 && diagRes.data) {
      setSummary(diagRes.data.summary);
      setDiagnoses(diagRes.data.diagnoses || []);
    }
    if (grpRes.code === 1 && grpRes.data) {
      setGroupRows(grpRes.data.rows || []);
    }
    setLoading(false);
  }

  useEffect(() => { void loadData(); }, []);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return diagnoses.filter((d) => {
      if (typeFilter !== 'ALL' && d.anomalyType !== typeFilter) return false;
      if (q && !d.sku.toLowerCase().includes(q) && !d.title.toLowerCase().includes(q) && !d.shopName.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [diagnoses, search, typeFilter]);

  async function handleRelist(item: DiagnosisItem) {
    setRelistingId(item.productId);
    const res = await api.post<{ createdIds: string[] }>('/api/business-insights/relist', {
      productIds: [item.productId],
      archiveOldOnOzon: false,
    });
    setRelistingId(null);
    if (res.code === 1) {
      toast({ title: res.msg || '已送入待上架库（首图已轮换）' });
      router.push('/collect');
    } else {
      toast({ title: res.msg || '下架重上准备失败', variant: 'destructive' });
    }
  }

  async function saveShopGroups() {
    if (!groupRows.length) return;
    setSavingGroups(true);
    const res = await api.put('/api/business-insights/shop-groups', {
      assignments: groupRows.map((r) => ({ shopId: r.shopId, groupName: r.groupName })),
    });
    setSavingGroups(false);
    if (res.code === 1) toast({ title: res.msg || '店铺分组已保存' });
    else toast({ title: res.msg || '保存失败', variant: 'destructive' });
  }

  function exportCsv() {
    const header = ['优先级', '店铺', 'SKU', '商品标题', '异常类型', '30天销量', '30天退货', '营收CNY', '预估毛利CNY', '毛利率%', '建议'];
    const lines = filtered.map((d) => [
      d.priority, d.shopName, d.sku, `"${d.title.replace(/"/g, '""')}"`, d.anomalyLabel,
      d.metrics.units30d, d.metrics.returns30d, d.metrics.revenueCny, d.metrics.profitCny, d.metrics.marginPct,
      `"${d.suggestion.replace(/"/g, '""')}"`,
    ].join(','));
    const blob = new Blob(['﻿' + [header.join(','), ...lines].join('\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ss-erp-diagnoses-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight flex items-center gap-2">
            <Sparkles className="h-6 w-6 text-primary" /> 智能经营诊断
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            自动识别负毛利、低毛利、高退货率与 30 天零出单滞销商品，一键调价或下架重上
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={exportCsv} disabled={filtered.length === 0}>
            <Download className="h-3.5 w-3.5 mr-1.5" /> 导出诊断报告
          </Button>
          <Button size="sm" onClick={() => void loadData()} disabled={loading}>
            <RefreshCw className={`h-3.5 w-3.5 mr-1.5 ${loading ? 'animate-spin' : ''}`} /> 重新诊断
          </Button>
        </div>
      </div>

      {/* 4 指标概览 */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          { label: '待处理异常总数', value: summary.totalDiagnoses, sub: `P0 严重 ${summary.criticalCount} 项`, tone: 'text-foreground' },
          { label: '负毛利亏损品', value: summary.negativeMarginCount, sub: '优先排查促销与调价', tone: 'text-rose-600' },
          { label: '高退货率商品', value: summary.highReturnCount, sub: '30 天退货率 ≥ 15%', tone: 'text-amber-600' },
          { label: '30 天 0 出单滞销', value: summary.stagnantCount, sub: '支持一键轮换首图下架重上', tone: 'text-blue-600' },
        ].map((k) => (
          <Card key={k.label} className="border-border/60">
            <CardContent className="p-4">
              <div className="text-xs text-muted-foreground">{k.label}</div>
              <div className={`mt-1 text-2xl font-bold tabular-nums ${k.tone}`}>{k.value}</div>
              <div className="mt-1 text-[11px] text-muted-foreground">{k.sub}</div>
            </CardContent>
          </Card>
        ))}
      </div>

      {/* 诊断清单 */}
      <Card className="border-border/60">
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              {([
                ['ALL', '全部'],
                ['NEGATIVE_MARGIN', '负毛利'],
                ['LOW_MARGIN', '低毛利'],
                ['HIGH_RETURN_RATE', '高退货'],
                ['ZERO_SALES_30D', '30天滞销'],
                ['HIGH_IMPRESSION_LOW_CTR', '高曝光低点击'],
                ['HIGH_VIEW_LOW_CART', '高浏览低加购'],
              ] as const).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setTypeFilter(key)}
                  className={`rounded-lg px-2.5 py-1 font-medium border transition-colors ${
                    typeFilter === key ? 'border-primary bg-primary/10 text-primary' : 'border-border text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="搜索 SKU / 商品名 / 店铺..."
              className="h-8 w-full sm:w-64 text-xs"
            />
          </div>
        </CardHeader>
        <CardContent>
          {loading ? (
            <div className="py-12 flex justify-center"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>
          ) : filtered.length === 0 ? (
            <div className="py-12 text-center text-sm text-muted-foreground">当前筛选条件下暂无经营异常</div>
          ) : (
            <div className="space-y-2.5">
              {filtered.map((item) => (
                <div key={item.id} className="rounded-xl border p-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                  <div className="space-y-1 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant={item.severity === 'critical' ? 'destructive' : 'secondary'} className="text-[11px]">
                        {item.priority} · {item.anomalyLabel}
                      </Badge>
                      <Badge variant="outline" className="text-[11px]">{item.shopName}</Badge>
                      <span className="font-mono text-xs text-muted-foreground">{item.sku}</span>
                      <span className="text-[11px] text-muted-foreground">置信度：{item.confidence === 'high' ? '高' : '中'}</span>
                    </div>
                    <div className="text-sm font-medium truncate">{item.title}</div>
                    <div className="text-xs text-muted-foreground flex items-start gap-1.5">
                      <AlertTriangle className="h-3.5 w-3.5 text-amber-500 shrink-0 mt-0.5" />
                      <span>{item.factors.join('；')} · 建议：{item.suggestion}</span>
                    </div>
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    <div className="text-right text-xs tabular-nums">
                      <div>30天售 {item.metrics.units30d} 件 · 库存 {item.metrics.stock}</div>
                      <div className={item.metrics.profitCny < 0 ? 'text-rose-600 font-semibold' : 'text-muted-foreground'}>
                        毛利 {formatCurrency(item.metrics.profitCny, 'CNY')} ({item.metrics.marginPct}%)
                      </div>
                    </div>
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-8 text-xs gap-1"
                      onClick={() => void handleRelist(item)}
                      disabled={relistingId === item.productId}
                    >
                      {relistingId === item.productId ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RotateCcw className="h-3.5 w-3.5" />}
                      下架重上
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* M13-3: SEO 词根覆盖体检 & 老品一键真词优化 */}
      <SeoAuditPanel />

      {/* 店铺分组管理 */}
      <Card className="border-border/60">
        <CardHeader className="pb-3 flex flex-row items-center justify-between">
          <div>
            <CardTitle className="text-base flex items-center gap-2">
              <FolderKanban className="h-4 w-4 text-primary" /> 店铺分组管理
            </CardTitle>
            <p className="text-xs text-muted-foreground mt-0.5">按类目、运营负责人或店群给多店分组，便于批量铺货与经营复盘</p>
          </div>
          <Button size="sm" variant="outline" onClick={() => void saveShopGroups()} disabled={savingGroups || groupRows.length === 0}>
            {savingGroups ? <Loader2 className="h-3.5 w-3.5 animate-spin mr-1" /> : null}
            保存分组
          </Button>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {groupRows.map((row, idx) => (
              <div key={row.shopId} className="flex items-center gap-2 rounded-lg border px-3 py-2 text-xs">
                <span className="font-medium truncate flex-1">{row.shopName}</span>
                <Input
                  value={row.groupName}
                  onChange={(e) => {
                    const next = [...groupRows];
                    next[idx] = { ...row, groupName: e.target.value };
                    setGroupRows(next);
                  }}
                  placeholder="输入分组名"
                  className="h-7 w-32 text-xs"
                />
              </div>
            ))}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
