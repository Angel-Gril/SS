'use client';

import { useEffect, useState } from 'react';
import { Loader2, RefreshCw, ShieldAlert, ShieldCheck, Trash2 } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { toast } from '@/components/ui/use-toast';
import { api } from '@/lib/api';

interface ShopOption { id: string; name: string; platform: string; status: string; }
interface PromoAction { id: number; title: string; date_start?: string; date_end?: string; participating_products_count?: number; }
interface GuardRow {
  productId: number;
  sku: string;
  title: string;
  actionPrice: number;
  costCny: number;
  estimatedProfitCny: number;
  estimatedMarginPct: number;
  unprofitable: boolean;
}

export default function PromotionsDefensePage() {
  const [shops, setShops] = useState<ShopOption[]>([]);
  const [shopId, setShopId] = useState('');
  const [actions, setActions] = useState<PromoAction[]>([]);
  const [loadingActions, setLoadingActions] = useState(false);
  const [selectedActionId, setSelectedActionId] = useState<number | null>(null);
  const [minMarginPct, setMinMarginPct] = useState('10');
  const [minProfitCny, setMinProfitCny] = useState('5');
  const [commissionPct, setCommissionPct] = useState('18');
  const [shippingCny, setShippingCny] = useState('18');
  const [scanning, setScanning] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [rows, setRows] = useState<GuardRow[]>([]);

  useEffect(() => {
    api.get<ShopOption[]>('/api/shops').then((res) => {
      if (res.code === 1 && Array.isArray(res.data)) {
        const activeOzon = res.data.filter((s) => s.platform === 'OZON' && s.status !== 'DISABLED');
        setShops(activeOzon);
        if (activeOzon.length) setShopId(activeOzon[0]!.id);
      }
    });
  }, []);

  async function loadActions(targetShopId: string) {
    if (!targetShopId) return;
    setLoadingActions(true);
    setActions([]);
    setSelectedActionId(null);
    setRows([]);
    const res = await api.get<{ items?: PromoAction[]; actions?: PromoAction[] }>(`/api/shops/${targetShopId}/promotions/actions`);
    setLoadingActions(false);
    if (res.code === 1 && res.data) {
      const list = Array.isArray(res.data) ? (res.data as unknown as PromoAction[]) : (res.data.items || res.data.actions || []);
      setActions(list);
      if (list.length) setSelectedActionId(list[0]!.id);
    } else {
      toast({ title: res.msg || '拉取促销活动失败', variant: 'destructive' });
    }
  }

  useEffect(() => { if (shopId) void loadActions(shopId); }, [shopId]);

  async function runGuard(dryRun: boolean) {
    if (!shopId || !selectedActionId) return;
    if (dryRun) setScanning(true); else setRemoving(true);
    const res = await api.post<{ items: GuardRow[]; losingCount: number; deactivatedCount: number }>('/api/business-insights/promotions/auto-guard', {
      shopId,
      actionId: selectedActionId,
      minMarginPct: Number(minMarginPct) || 0,
      minProfitCny: Number(minProfitCny) || 0,
      commissionPct: Number(commissionPct) || 18,
      shippingCny: Number(shippingCny) || 18,
      dryRun,
    });
    if (dryRun) setScanning(false); else setRemoving(false);
    if (res.code === 1 && res.data) {
      setRows(res.data.items || []);
      toast({ title: res.msg });
    } else {
      toast({ title: res.msg || '操作失败', variant: 'destructive' });
    }
  }

  const losingCount = rows.filter((r) => r.unprofitable).length;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight flex items-center gap-2">
          <ShieldCheck className="h-6 w-6 text-primary" /> OZON 促销防守（自动踢亏本促销）
        </h1>
        <p className="text-sm text-muted-foreground mt-1">
          扫描被平台自动拉入促销的商品，按最低毛利率与最低毛利额红线一键移出亏本促销
        </p>
      </div>

      <Card className="border-border/60">
        <CardContent className="p-4 space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-6 gap-3 items-end text-xs">
            <div className="md:col-span-2">
              <label className="text-muted-foreground">选择 Ozon 店铺</label>
              <select
                value={shopId}
                onChange={(e) => setShopId(e.target.value)}
                className="mt-1 h-9 w-full rounded-md border border-input bg-background px-2.5 text-xs"
              >
                <option value="">请选择店铺</option>
                {shops.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </div>
            <div>
              <label className="text-muted-foreground">最低毛利率 (%)</label>
              <Input type="number" value={minMarginPct} onChange={(e) => setMinMarginPct(e.target.value)} className="mt-1 h-9 text-xs" />
            </div>
            <div>
              <label className="text-muted-foreground">最低毛利额 (¥)</label>
              <Input type="number" value={minProfitCny} onChange={(e) => setMinProfitCny(e.target.value)} className="mt-1 h-9 text-xs" />
            </div>
            <div>
              <label className="text-muted-foreground">预估佣金 (%)</label>
              <Input type="number" value={commissionPct} onChange={(e) => setCommissionPct(e.target.value)} className="mt-1 h-9 text-xs" />
            </div>
            <div>
              <label className="text-muted-foreground">预估运费 (¥)</label>
              <Input type="number" value={shippingCny} onChange={(e) => setShippingCny(e.target.value)} className="mt-1 h-9 text-xs" />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t">
            <div className="flex flex-wrap items-center gap-1.5">
              {loadingActions ? (
                <span className="text-xs text-muted-foreground inline-flex items-center gap-1">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" /> 拉取进行中促销活动...
                </span>
              ) : actions.length === 0 ? (
                <span className="text-xs text-muted-foreground">当前店铺暂无进行中的 Ozon 促销活动</span>
              ) : (
                actions.map((act) => (
                  <button
                    key={act.id}
                    type="button"
                    onClick={() => setSelectedActionId(act.id)}
                    className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors ${
                      selectedActionId === act.id ? 'border-primary bg-primary/10 text-primary' : 'border-border text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    {act.title} ({act.participating_products_count ?? 0})
                  </button>
                ))
              )}
            </div>
            <div className="flex items-center gap-2">
              <Button size="sm" variant="outline" onClick={() => void runGuard(true)} disabled={scanning || !selectedActionId}>
                {scanning ? <Loader2 className="h-3.5 w-3.5 animate-spin mr-1" /> : <RefreshCw className="h-3.5 w-3.5 mr-1" />}
                扫描亏本品
              </Button>
              <Button size="sm" variant="destructive" onClick={() => void runGuard(false)} disabled={removing || losingCount === 0}>
                {removing ? <Loader2 className="h-3.5 w-3.5 animate-spin mr-1" /> : <Trash2 className="h-3.5 w-3.5 mr-1" />}
                自动踢出亏本促销 ({losingCount})
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      <Card className="border-border/60">
        <CardHeader className="pb-2">
          <CardTitle className="text-base">促销参与商品毛利红线检测</CardTitle>
        </CardHeader>
        <CardContent>
          {rows.length === 0 ? (
            <div className="py-10 text-center text-xs text-muted-foreground">选择促销活动并点击「扫描亏本品」查看结果</div>
          ) : (
            <div className="overflow-x-auto rounded-lg border">
              <table className="w-full text-xs">
                <thead className="bg-muted/50 text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2 text-left">SKU / 商品</th>
                    <th className="px-3 py-2 text-right">活动价</th>
                    <th className="px-3 py-2 text-right">采购价</th>
                    <th className="px-3 py-2 text-right">预估毛利</th>
                    <th className="px-3 py-2 text-right">毛利率</th>
                    <th className="px-3 py-2 text-right">判定</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {rows.map((r) => (
                    <tr key={r.productId} className={r.unprofitable ? 'bg-rose-50/40 dark:bg-rose-950/20' : ''}>
                      <td className="px-3 py-2">
                        <div className="font-medium truncate max-w-xs">{r.title}</div>
                        <div className="font-mono text-[11px] text-muted-foreground">{r.sku}</div>
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums">¥{r.actionPrice.toFixed(2)}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{r.costCny > 0 ? `¥${r.costCny.toFixed(2)}` : '未录'}</td>
                      <td className={`px-3 py-2 text-right font-semibold tabular-nums ${r.estimatedProfitCny < 0 ? 'text-rose-600' : 'text-emerald-600'}`}>
                        ¥{r.estimatedProfitCny.toFixed(2)}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums">{r.estimatedMarginPct.toFixed(1)}%</td>
                      <td className="px-3 py-2 text-right">
                        {r.unprofitable ? (
                          <Badge variant="destructive" className="text-[10px] gap-0.5"><ShieldAlert className="h-3 w-3" /> 亏本待踢</Badge>
                        ) : (
                          <Badge variant="outline" className="text-[10px] text-emerald-700 border-emerald-200">安全</Badge>
                        )}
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
