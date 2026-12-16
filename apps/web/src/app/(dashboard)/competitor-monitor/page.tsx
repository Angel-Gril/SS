'use client';

import { useEffect, useState } from 'react';
import { ExternalLink, Eye, Loader2, Plus, Store, Trash2 } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { toast } from '@/components/ui/use-toast';
import { api } from '@/lib/api';

interface CompetitorShopRow {
  id: string;
  ozonSellerId?: string;
  shopName: string;
  shopUrl: string;
  note: string;
  productCount: number | null;
  avgPriceRub: number | null;
  lastCheckedAt: string | null;
  updatedAt: string;
}

export default function CompetitorMonitorPage() {
  const [rows, setRows] = useState<CompetitorShopRow[]>([]);
  const [limit, setLimit] = useState(30);
  const [loading, setLoading] = useState(true);
  const [shopName, setShopName] = useState('');
  const [shopUrl, setShopUrl] = useState('');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [scanningId, setScanningId] = useState<string | null>(null);

  async function scanShopWithExtension(row: CompetitorShopRow) {
    setScanningId(row.id);
    const requestId = `comp-${Date.now()}`;
    const extRes = await new Promise<any>((resolve) => {
      const timer = window.setTimeout(() => { window.removeEventListener('message', onMsg); resolve({ ok: false, error: '未检测到 SS ERP 扩展响应（请确认已安装扩展并刷新页面）' }); }, 30000);
      function onMsg(event: MessageEvent) {
        if (event.origin !== window.location.origin || !event.data || event.data.direction !== 'ss-erp:from-extension' || event.data.requestId !== requestId) return;
        window.clearTimeout(timer);
        window.removeEventListener('message', onMsg);
        resolve(event.data.response || { ok: false, error: '扩展未返回数据' });
      }
      window.addEventListener('message', onMsg);
      window.postMessage({ direction: 'ss-erp:to-extension', requestId, message: { type: 'ss-erp:scan-competitor-shop', shopUrl: row.shopUrl } }, window.location.origin);
    });
    if (extRes?.ok) {
      await api.post('/api/business-insights/competitor-shops', {
        shopName: row.shopName,
        shopUrl: row.shopUrl,
        note: row.note,
        productCount: Number(extRes.productCount || 0),
        avgPriceRub: Number(extRes.avgPriceRub || 0),
      });
      toast({ title: `已更新「${row.shopName}」：在售 ${extRes.productCount || 0} 款，均价 ${extRes.avgPriceRub || 0} ₽` });
      await load();
    } else {
      toast({ title: extRes?.error || '扩展抓数失败', variant: 'destructive' });
    }
    setScanningId(null);
  }

  async function load() {
    setLoading(true);
    const res = await api.get<{ rows: CompetitorShopRow[]; limit: number }>('/api/business-insights/competitor-shops', { noCache: true });
    if (res.code === 1 && res.data) {
      setRows(res.data.rows || []);
      setLimit(res.data.limit || 30);
    }
    setLoading(false);
  }

  useEffect(() => { void load(); }, []);

  async function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    if (!shopName.trim() || !shopUrl.trim()) return;
    setSaving(true);
    const res = await api.post('/api/business-insights/competitor-shops', {
      shopName: shopName.trim(),
      shopUrl: shopUrl.trim(),
      note: note.trim(),
    });
    setSaving(false);
    if (res.code === 1) {
      toast({ title: '已加入竞品店铺监控' });
      setShopName('');
      setShopUrl('');
      setNote('');
      void load();
    } else {
      toast({ title: res.msg || '添加失败', variant: 'destructive' });
    }
  }

  async function handleRemove(id: string) {
    const res = await api.delete('/api/business-insights/competitor-shops', { body: JSON.stringify({ ids: [id] }) });
    if (res.code === 1) {
      toast({ title: '已移出竞品监控' });
      void load();
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight flex items-center gap-2">
          <Eye className="h-6 w-6 text-primary" /> 竞品店铺监控（最多 {limit} 家）
        </h1>
        <p className="text-sm text-muted-foreground mt-1">
          零第三方数据采购费：集中登记最多 30 家同行 Ozon 店铺链接，配合 SS ERP 浏览器扩展巡查上新、价格带与爆款变动
        </p>
      </div>

      <Card className="border-border/60">
        <CardHeader className="pb-3"><CardTitle className="text-base">添加监控竞品店铺</CardTitle></CardHeader>
        <CardContent>
          <form onSubmit={(e) => void handleAdd(e)} className="grid gap-3 md:grid-cols-4 items-end">
            <div>
              <label className="text-xs text-muted-foreground">竞品店铺名称 *</label>
              <Input value={shopName} onChange={(e) => setShopName(e.target.value)} placeholder="例如 Top Lingerie RU" className="mt-1 h-9 text-xs" required />
            </div>
            <div className="md:col-span-2">
              <label className="text-xs text-muted-foreground">Ozon 店铺主页链接 *</label>
              <Input value={shopUrl} onChange={(e) => setShopUrl(e.target.value)} placeholder="https://www.ozon.ru/seller/xxx-123456/" className="mt-1 h-9 text-xs" required />
            </div>
            <div className="flex gap-2">
              <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="主营类目/备注" className="h-9 text-xs" />
              <Button type="submit" disabled={saving || rows.length >= limit} className="h-9 shrink-0 gap-1">
                {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
                添加
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      <Card className="border-border/60">
        <CardHeader className="pb-3"><CardTitle className="text-base">监控中的同行店铺（{rows.length} / {limit}）</CardTitle></CardHeader>
        <CardContent>
          {loading ? (
            <div className="py-10 flex justify-center"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>
          ) : rows.length === 0 ? (
            <div className="py-10 text-center text-sm text-muted-foreground">暂未添加竞品店铺</div>
          ) : (
            <div className="grid gap-3 md:grid-cols-2">
              {rows.map((row) => (
                <div key={row.id} className="flex items-start justify-between gap-3 rounded-xl border p-4">
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <Store className="h-4 w-4 text-primary shrink-0" />
                      <span className="font-semibold truncate">{row.shopName}</span>
                      {row.ozonSellerId ? <Badge variant="outline" className="text-[11px] font-mono">ID {row.ozonSellerId}</Badge> : null}
                    </div>
                    <div className="text-xs text-muted-foreground truncate">{row.shopUrl}</div>
                    <div className="text-xs text-muted-foreground">
                      在售：<strong className="text-foreground">{row.productCount != null ? `${row.productCount} 款` : '待抓数'}</strong>
                      {' · '}均价：<strong className="text-foreground">{row.avgPriceRub ? `${row.avgPriceRub} ₽` : '—'}</strong>
                      {row.lastCheckedAt ? ` · 更新于 ${new Date(row.lastCheckedAt).toLocaleString('zh-CN')}` : ''}
                    </div>
                    {row.note ? <div className="text-xs text-muted-foreground">备注：{row.note}</div> : null}
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <Button size="sm" variant="default" className="h-8 text-xs gap-1" disabled={scanningId === row.id} onClick={() => void scanShopWithExtension(row)}>
                      {scanningId === row.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                      扩展抓数
                    </Button>
                    <Button asChild size="sm" variant="outline" className="h-8 text-xs gap-1">
                      <a href={row.shopUrl} target="_blank" rel="noopener noreferrer">
                        <ExternalLink className="h-3.5 w-3.5" /> 巡查店铺
                      </a>
                    </Button>
                    <Button size="sm" variant="ghost" className="h-8 text-destructive" onClick={() => void handleRemove(row.id)}>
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
