'use client';

import { useEffect, useState } from 'react';
import { CheckCircle2, Loader2, RefreshCw, Search, Sparkles, Wand2 } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { toast } from '@/components/ui/use-toast';
import { api } from '@/lib/api';

interface SeoAuditItem {
  productId: string;
  shopId: string;
  shopName: string;
  sku: string;
  offerId: string;
  title: string;
  ageDays: number;
  views30d: number;
  lowExposure14d: boolean;
  keywordSource: string;
  coveragePct: number;
  lowCoverage: boolean;
  matchedKeywords: string[];
  missingKeywords: string[];
}

interface SeoAuditSummary {
  totalChecked: number;
  lowCoverageCount: number;
  lowExposure14dCount: number;
  cachedCategoryCount: number;
}

interface SeoOptimizePreview {
  productId: string;
  shopName: string;
  sku: string;
  oldTitle: string;
  newTitle: string;
  oldHashtags: string;
  newHashtags: string;
  adoptedKeywords: string[];
  missingKeywords: string[];
  keywordSource: string;
}

export function SeoAuditPanel() {
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [summary, setSummary] = useState<SeoAuditSummary>({
    totalChecked: 0, lowCoverageCount: 0, lowExposure14dCount: 0, cachedCategoryCount: 0,
  });
  const [items, setItems] = useState<SeoAuditItem[]>([]);
  const [onlyNeedsWork, setOnlyNeedsWork] = useState(true);

  const [previewLoadingId, setPreviewLoadingId] = useState<string | null>(null);
  const [preview, setPreview] = useState<SeoOptimizePreview | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editHashtags, setEditHashtags] = useState('');
  const [applying, setApplying] = useState(false);

  async function loadAudit() {
    setLoading(true);
    const res = await api.get<{ summary: SeoAuditSummary; items: SeoAuditItem[] }>('/api/business-insights/seo-audit');
    if (res.code === 1 && res.data) {
      setSummary(res.data.summary);
      setItems(res.data.items || []);
    }
    setLoading(false);
  }

  useEffect(() => { void loadAudit(); }, []);

  async function handleSyncQueries() {
    setSyncing(true);
    const res = await api.post<{ shopsSynced: number; queriesImported: number; categoriesUpdated: number }>(
      '/api/business-insights/seo-audit/sync-queries',
      {},
    );
    setSyncing(false);
    if (res.code === 1) {
      toast({ title: res.msg || '已同步官方搜索词并更新类目真词库' });
      void loadAudit();
    } else {
      toast({ title: res.msg || '同步失败', variant: 'destructive' });
    }
  }

  async function handleOpenPreview(item: SeoAuditItem) {
    setPreviewLoadingId(item.productId);
    const res = await api.post<SeoOptimizePreview>('/api/business-insights/seo-optimize/preview', {
      productId: item.productId,
    });
    setPreviewLoadingId(null);
    if (res.code === 1 && res.data) {
      setPreview(res.data);
      setEditTitle(res.data.newTitle);
      setEditHashtags(res.data.newHashtags);
    } else {
      toast({ title: res.msg || '生成优化预览失败', variant: 'destructive' });
    }
  }

  async function handleApplyOptimize() {
    if (!preview) return;
    setApplying(true);
    const res = await api.post<{ taskId: number | null }>('/api/business-insights/seo-optimize/apply', {
      productId: preview.productId,
      title: editTitle.trim(),
      hashtags: editHashtags.trim(),
    });
    setApplying(false);
    if (res.code === 1) {
      toast({ title: res.msg || '已回写 Ozon 更新标题与 23171 标签' });
      setPreview(null);
      void loadAudit();
    } else {
      toast({ title: res.msg || '回写 Ozon 失败', variant: 'destructive' });
    }
  }

  const visibleItems = onlyNeedsWork
    ? items.filter((i) => i.lowCoverage || i.lowExposure14d)
    : items;

  return (
    <>
      <Card className="border-border/60">
        <CardHeader className="pb-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <CardTitle className="text-base flex items-center gap-2">
              <Search className="h-4 w-4 text-primary" /> Ozon 真实热词覆盖体检 &amp; 老品一键真词优化
            </CardTitle>
            <p className="text-xs text-muted-foreground mt-0.5">
              对照 7 天类目共享真词池与官方 OpenAPI 真实出词（/v1/analytics/product-queries），定位低曝光缺词商品并一键预览回写标题与 23171 #Хештеги
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              variant="outline"
              onClick={() => setOnlyNeedsWork((v) => !v)}
              className="h-8 text-xs"
            >
              {onlyNeedsWork ? '查看全部商品' : '仅看缺词 / 低曝光'}
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => void handleSyncQueries()}
              disabled={syncing}
              className="h-8 text-xs gap-1"
            >
              {syncing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
              同步官方真实出词
            </Button>
          </div>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
            <span>已体检 <strong className="text-foreground">{summary.totalChecked}</strong> 款在售品</span>
            <span>· 词根覆盖偏低 <strong className="text-amber-600">{summary.lowCoverageCount}</strong> 款</span>
            <span>· 上线≥14天低曝光 <strong className="text-rose-600">{summary.lowExposure14dCount}</strong> 款</span>
            <span>· 已命中 7 天真词库类目 <strong className="text-primary">{summary.cachedCategoryCount}</strong> 个</span>
          </div>

          {loading ? (
            <div className="py-8 flex justify-center"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>
          ) : visibleItems.length === 0 ? (
            <div className="py-8 text-center text-sm text-muted-foreground flex items-center justify-center gap-1.5">
              <CheckCircle2 className="h-4 w-4 text-emerald-500" />
              当前在售商品词根覆盖良好（可先点右上角「同步官方真实出词」充实本店真词池）
            </div>
          ) : (
            <div className="space-y-2.5">
              {visibleItems.slice(0, 20).map((item) => (
                <div key={item.productId} className="rounded-xl border p-3 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                  <div className="space-y-1.5 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant={item.coveragePct < 30 ? 'destructive' : item.lowCoverage ? 'secondary' : 'outline'} className="text-[11px] whitespace-nowrap">
                        词根覆盖 {item.coveragePct}%
                      </Badge>
                      {item.lowExposure14d ? (
                        <Badge variant="destructive" className="text-[11px] whitespace-nowrap">上线 {item.ageDays} 天低曝光</Badge>
                      ) : null}
                      <Badge variant="outline" className="text-[11px]">{item.shopName}</Badge>
                      <span className="font-mono text-xs text-muted-foreground">{item.offerId || item.sku}</span>
                    </div>
                    <div className="text-sm font-medium truncate">{item.title}</div>
                    {item.missingKeywords.length > 0 ? (
                      <div className="flex flex-wrap items-center gap-1 text-[11px]">
                        <span className="text-muted-foreground">缺失高频词：</span>
                        {item.missingKeywords.slice(0, 6).map((kw) => (
                          <span key={kw} className="rounded bg-amber-500/10 text-amber-700 dark:text-amber-300 px-1.5 py-0.5">
                            {kw}
                          </span>
                        ))}
                      </div>
                    ) : null}
                  </div>
                  <div className="shrink-0">
                    <Button
                      size="sm"
                      variant="default"
                      className="h-8 text-xs gap-1.5"
                      onClick={() => void handleOpenPreview(item)}
                      disabled={previewLoadingId === item.productId}
                    >
                      {previewLoadingId === item.productId
                        ? <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        : <Wand2 className="h-3.5 w-3.5" />}
                      一键真词优化
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <Dialog open={Boolean(preview)} onOpenChange={(open) => { if (!open) setPreview(null); }}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-primary" /> 真词优化对比预览（确认后回写 Ozon）
            </DialogTitle>
            <DialogDescription>
              {preview ? `${preview.shopName} · 货号 ${preview.sku} · 词库来源：${preview.keywordSource}` : ''}
            </DialogDescription>
          </DialogHeader>
          {preview ? (
            <div className="space-y-4 text-sm">
              <div className="space-y-1.5">
                <div className="text-xs text-muted-foreground">原标题</div>
                <div className="rounded-lg bg-muted/60 px-3 py-2 text-xs text-muted-foreground">{preview.oldTitle}</div>
                <label className="block text-xs font-medium mt-2">优化后新标题（可手动微调，≤140 字符）</label>
                <Input value={editTitle} onChange={(e) => setEditTitle(e.target.value)} maxLength={200} className="text-xs" />
              </div>
              <div className="space-y-1.5">
                <div className="text-xs text-muted-foreground">原 23171 #Хештеги</div>
                <div className="rounded-lg bg-muted/60 px-3 py-2 text-xs text-muted-foreground break-words">
                  {preview.oldHashtags || '（当前未填写）'}
                </div>
                <label className="block text-xs font-medium mt-2">优化后 23171 #Хештеги（最多 20 个真实俄文长尾词）</label>
                <textarea
                  value={editHashtags}
                  onChange={(e) => setEditHashtags(e.target.value)}
                  rows={3}
                  className="w-full rounded-md border border-input bg-background px-3 py-2 text-xs font-mono focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                />
              </div>
              {preview.adoptedKeywords.length > 0 ? (
                <div className="flex flex-wrap items-center gap-1 text-[11px]">
                  <span className="text-muted-foreground">本次采纳的真实热搜词：</span>
                  {preview.adoptedKeywords.slice(0, 12).map((kw) => (
                    <Badge key={kw} variant="secondary" className="text-[11px] font-normal">{kw}</Badge>
                  ))}
                </div>
              ) : null}
            </div>
          ) : null}
          <DialogFooter>
            <Button variant="outline" onClick={() => setPreview(null)} disabled={applying}>取消</Button>
            <Button onClick={() => void handleApplyOptimize()} disabled={applying || !editTitle.trim()}>
              {applying ? <Loader2 className="h-4 w-4 animate-spin mr-1.5" /> : null}
              确认回写 Ozon
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
