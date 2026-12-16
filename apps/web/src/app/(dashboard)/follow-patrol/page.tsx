'use client';

import { useEffect, useState } from 'react';
import { ExternalLink, Loader2, Plus, Radar, RefreshCw, ShieldAlert, Trash2 } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { toast } from '@/components/ui/use-toast';
import { api } from '@/lib/api';

interface PatrolRow {
  sku: string;
  offerId?: string;
  title?: string;
  shopName?: string;
  myPrice?: string;
  sellerCount: number;
  hasFollowSales: boolean;
  minFollowPriceRub: number | null;
  maxFollowPriceRub: number | null;
  sellerListText: string;
  actionNote?: string;
  lastCheckedAt: string | null;
}

export default function FollowPatrolPage() {
  const [rows, setRows] = useState<PatrolRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [sku, setSku] = useState('');
  const [title, setTitle] = useState('');
  const [saving, setSaving] = useState(false);
  const [scanning, setScanning] = useState(false);

  async function scanWithExtension() {
    if (!rows.length) {
      toast({ title: '请先添加待巡查 SKU' });
      return;
    }
    setScanning(true);
    const requestId = `patrol-${Date.now()}`;
    const skus = rows.map((r) => r.sku).slice(0, 20);
    const extRes = await new Promise<any>((resolve) => {
      const timer = window.setTimeout(() => { window.removeEventListener('message', onMsg); resolve({ ok: false, error: '未检测到 SS ERP 浏览器扩展响应（请确认已安装最新扩展并刷新页面）' }); }, 60000);
      function onMsg(event: MessageEvent) {
        if (event.origin !== window.location.origin || !event.data || event.data.direction !== 'ss-erp:from-extension' || event.data.requestId !== requestId) return;
        window.clearTimeout(timer);
        window.removeEventListener('message', onMsg);
        resolve(event.data.response || { ok: false, error: '扩展未返回数据' });
      }
      window.addEventListener('message', onMsg);
      window.postMessage({ direction: 'ss-erp:to-extension', requestId, message: { type: 'ss-erp:batch-follow-patrol', skus } }, window.location.origin);
    });
    if (!extRes?.ok || !Array.isArray(extRes.items)) {
      setScanning(false);
      toast({ title: extRes?.error || '扩展批量巡查失败', variant: 'destructive' });
      return;
    }
    const updates = extRes.items.filter((i: any) => i && i.ok).map((i: any) => ({
      sku: String(i.sku),
      sellerCount: Number(i.sellerCount || 1),
      minFollowPriceRub: i.minFollowPriceRub ?? null,
      maxFollowPriceRub: i.maxFollowPriceRub ?? null,
      sellerListText: String(i.sellerListText || ''),
    }));
    if (updates.length) {
      await api.post('/api/business-insights/follow-patrol', { items: updates });
      toast({ title: `扩展已实时巡查 ${updates.length}/${skus.length} 个 SKU 并更新跟卖记录` });
      await load();
    } else {
      toast({ title: '扩展未从 Ozon 获取到有效跟卖记录（可能触发风控或页面为空）', variant: 'destructive' });
    }
    setScanning(false);
  }

  async function load() {
    setLoading(true);
    const res = await api.get<{ rows: PatrolRow[] }>('/api/business-insights/follow-patrol', { noCache: true });
    if (res.code === 1 && res.data) setRows(res.data.rows || []);
    setLoading(false);
  }

  useEffect(() => { void load(); }, []);

  async function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    const cleanSku = sku.trim().replace(/[^\d]/g, '');
    if (!cleanSku) {
      toast({ title: '请输入有效的 Ozon 数字 SKU', variant: 'destructive' });
      return;
    }
    setSaving(true);
    const res = await api.post('/api/business-insights/follow-patrol', {
      items: [{ sku: cleanSku, title: title.trim() || `Ozon SKU ${cleanSku}` }],
    });
    setSaving(false);
    if (res.code === 1) {
      toast({ title: '已加入跟卖巡查列表' });
      setSku('');
      setTitle('');
      void load();
    } else {
      toast({ title: res.msg || '加入失败', variant: 'destructive' });
    }
  }

  async function handleRemove(targetSku: string) {
    const res = await api.delete('/api/business-insights/follow-patrol', { body: JSON.stringify({ skus: [targetSku] }) });
    if (res.code === 1) {
      toast({ title: '已移出巡查' });
      void load();
    }
  }

  const followedCount = rows.filter((r) => r.hasFollowSales || r.sellerCount > 1).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight flex items-center gap-2">
            <Radar className="h-6 w-6 text-primary" /> Ozon 跟卖巡查
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            结合 SS ERP 扩展跟卖采集与 24 小时共享市场缓存，实时监控核心 SKU 的跟卖商家数量、最低跟卖价与应对台账
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" onClick={() => void scanWithExtension()} disabled={scanning || rows.length === 0}>
            {scanning ? <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" /> : <Radar className="h-3.5 w-3.5 mr-1.5" />}
            扩展一键实时巡查
          </Button>
          <Button size="sm" variant="outline" onClick={() => void load()} disabled={loading}>
            <RefreshCw className={`h-3.5 w-3.5 mr-1.5 ${loading ? 'animate-spin' : ''}`} /> 刷新缓存结果
          </Button>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <Card><CardContent className="p-4"><div className="text-xs text-muted-foreground">巡查中 SKU</div><div className="mt-1 text-2xl font-bold tabular-nums">{rows.length}</div></CardContent></Card>
        <Card><CardContent className="p-4"><div className="text-xs text-muted-foreground">发现被跟卖</div><div className="mt-1 text-2xl font-bold tabular-nums text-rose-600">{followedCount}</div></CardContent></Card>
        <Card><CardContent className="p-4"><div className="text-xs text-muted-foreground">独家在售</div><div className="mt-1 text-2xl font-bold tabular-nums text-emerald-600">{Math.max(0, rows.length - followedCount)}</div></CardContent></Card>
      </div>

      <Card className="border-border/60">
        <CardHeader className="pb-3"><CardTitle className="text-base">添加 SKU 到跟卖巡查</CardTitle></CardHeader>
        <CardContent>
          <form onSubmit={(e) => void handleAdd(e)} className="flex flex-wrap gap-3 items-end">
            <div className="w-56">
              <label className="text-xs text-muted-foreground">Ozon SKU *</label>
              <Input value={sku} onChange={(e) => setSku(e.target.value)} placeholder="例如 6696545723" className="mt-1 h-9 text-xs" required />
            </div>
            <div className="flex-1 min-w-[220px]">
              <label className="text-xs text-muted-foreground">商品备注名称（选填）</label>
              <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="例如 无痕文胸主力款" className="mt-1 h-9 text-xs" />
            </div>
            <Button type="submit" disabled={saving || !sku.trim()} className="h-9 gap-1.5">
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
              加入巡查
            </Button>
          </form>
        </CardContent>
      </Card>

      <Card className="border-border/60">
        <CardHeader className="pb-3"><CardTitle className="text-base">跟卖巡查台账</CardTitle></CardHeader>
        <CardContent>
          {loading ? (
            <div className="py-10 flex justify-center"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>
          ) : rows.length === 0 ? (
            <div className="py-10 text-center text-sm text-muted-foreground">暂无巡查商品。添加 Ozon SKU 后，打开商品页或点击刷新即可自动同步跟卖商家与价格带。</div>
          ) : (
            <div className="space-y-2.5">
              {rows.map((row) => (
                <div key={row.sku} className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 rounded-xl border p-3.5 text-sm">
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant={row.hasFollowSales || row.sellerCount > 1 ? 'destructive' : 'secondary'} className="text-[11px]">
                        {row.sellerCount > 1 ? <><ShieldAlert className="h-3 w-3 mr-1" />发现 {row.sellerCount} 家跟卖</> : row.lastCheckedAt ? '独家在售' : '待扩展巡查'}
                      </Badge>
                      <span className="font-mono text-xs text-muted-foreground">SKU {row.sku}</span>
                      {row.minFollowPriceRub ? (
                        <span className="text-xs font-medium text-amber-600">
                          跟卖价带：{row.minFollowPriceRub} ₽{row.maxFollowPriceRub ? ` ~ ${row.maxFollowPriceRub} ₽` : ''}
                        </span>
                      ) : null}
                    </div>
                    <div className="font-medium truncate">{row.title || row.sku}</div>
                    {row.sellerListText ? <div className="text-xs text-muted-foreground truncate">卖家清单：{row.sellerListText}</div> : null}
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <Button asChild size="sm" variant="outline" className="h-8 text-xs gap-1">
                      <a href={`https://www.ozon.ru/product/${row.sku}/`} target="_blank" rel="noopener noreferrer">
                        <ExternalLink className="h-3.5 w-3.5" /> 去 Ozon 巡查
                      </a>
                    </Button>
                    <Button size="sm" variant="ghost" className="h-8 text-destructive" onClick={() => void handleRemove(row.sku)}>
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
