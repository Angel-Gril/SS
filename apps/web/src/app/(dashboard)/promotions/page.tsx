'use client';

import { useEffect, useState } from 'react';
import { AlertTriangle, Clock, Loader2, RefreshCw, ShieldAlert, ShieldCheck, Trash2 } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { toast } from '@/components/ui/use-toast';
import { api } from '@/lib/api';
import { PlatformShopFilter, type PlatformShopOption, type ShopPlatformFilter } from '@/components/shops/platform-shop-filter';

interface PromoAction {
  id: number;
  title: string;
  dateStart?: string | null;
  dateEnd?: string | null;
  participatingProductsCount?: number;
  participating_products_count?: number;
  potentialProductsCount?: number;
}

interface GuardRow {
  productId: number;
  sku: string;
  offerId?: string | null;
  title: string;
  image?: string | null;
  originalPrice?: number;
  actionPrice: number;
  maxActionPrice?: number | null;
  currency?: string;
  actionPriceCny?: number;
  stock?: number | null;
  costCny: number;
  estimatedProfitCny: number;
  estimatedMarginPct: number;
  unprofitable: boolean;
  verdict?: 'UNPROFITABLE' | 'MISSING_COST' | 'SAFE';
}

interface AutoGuardSettings {
  enabled: boolean;
  minMarginPct: number;
  minProfitCny: number;
  commissionPct: number;
  shippingCny: number;
  lastRunAt: string | null;
  lastDeactivatedCount: number;
  lastError: string | null;
}

export default function PromotionsDefensePage() {
  const [shops, setShops] = useState<PlatformShopOption[]>([]);
  const [platform, setPlatform] = useState<ShopPlatformFilter>('OZON');
  const [shopId, setShopId] = useState('');
  const [actions, setActions] = useState<PromoAction[]>([]);
  const [loadingActions, setLoadingActions] = useState(false);
  const [selectedActionId, setSelectedActionId] = useState<number | null>(null);
  const [minMarginPct, setMinMarginPct] = useState('10');
  const [minProfitCny, setMinProfitCny] = useState('5');
  const [commissionPct, setCommissionPct] = useState('18');
  const [shippingCny, setShippingCny] = useState('18');
  const [autoGuardEnabled, setAutoGuardEnabled] = useState(false);
  const [autoGuardMeta, setAutoGuardMeta] = useState<Pick<AutoGuardSettings, 'lastRunAt' | 'lastDeactivatedCount' | 'lastError'>>({
    lastRunAt: null,
    lastDeactivatedCount: 0,
    lastError: null,
  });
  const [savingAutoGuard, setSavingAutoGuard] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [removingOneId, setRemovingOneId] = useState<number | null>(null);
  const [rows, setRows] = useState<GuardRow[]>([]);

  useEffect(() => {
    api.get<PlatformShopOption[]>('/api/shops').then((res) => {
      if (res.code === 1 && Array.isArray(res.data)) {
        const activeOzon = res.data.filter((s) => s.platform === 'OZON' && s.status !== 'DISABLED');
        setShops(activeOzon);
        const preferred = activeOzon.find((s) => s.status === 'ACTIVE') || activeOzon[0];
        if (preferred) setShopId(preferred.id);
      }
    });
  }, []);

  async function loadActionsAndSettings(targetShopId: string) {
    if (!targetShopId) return;
    setLoadingActions(true);
    setActions([]);
    setSelectedActionId(null);
    setRows([]);
    const [actRes, cfgRes] = await Promise.all([
      api.get<{ items?: PromoAction[]; actions?: PromoAction[] }>(`/api/shops/${targetShopId}/promotions/actions`),
      api.get<AutoGuardSettings>(`/api/business-insights/promotions/auto-guard/settings?shopId=${encodeURIComponent(targetShopId)}`),
    ]);
    setLoadingActions(false);
    if (actRes.code === 1 && actRes.data) {
      const list = Array.isArray(actRes.data)
        ? (actRes.data as unknown as PromoAction[])
        : (actRes.data.items || actRes.data.actions || []);
      setActions(list);
      const firstWithProducts = list.find((a) => (a.participatingProductsCount ?? a.participating_products_count ?? 0) > 0) || list[0];
      if (firstWithProducts) setSelectedActionId(firstWithProducts.id);
    } else {
      toast({ title: actRes.msg || '拉取促销活动失败', variant: 'destructive' });
    }
    if (cfgRes.code === 1 && cfgRes.data) {
      setAutoGuardEnabled(Boolean(cfgRes.data.enabled));
      setMinMarginPct(String(cfgRes.data.minMarginPct ?? 10));
      setMinProfitCny(String(cfgRes.data.minProfitCny ?? 5));
      setCommissionPct(String(cfgRes.data.commissionPct ?? 18));
      setShippingCny(String(cfgRes.data.shippingCny ?? 18));
      setAutoGuardMeta({
        lastRunAt: cfgRes.data.lastRunAt,
        lastDeactivatedCount: cfgRes.data.lastDeactivatedCount,
        lastError: cfgRes.data.lastError,
      });
    }
  }

  useEffect(() => { if (shopId) void loadActionsAndSettings(shopId); }, [shopId]);

  async function saveAutoGuardSettings(nextEnabled: boolean) {
    if (!shopId) return;
    setSavingAutoGuard(true);
    const res = await api.put('/api/business-insights/promotions/auto-guard/settings', {
      shopId,
      enabled: nextEnabled,
      minMarginPct: Number(minMarginPct) || 0,
      minProfitCny: Number(minProfitCny) || 0,
      commissionPct: Number(commissionPct) || 18,
      shippingCny: Number(shippingCny) || 18,
    });
    setSavingAutoGuard(false);
    if (res.code === 1) {
      setAutoGuardEnabled(nextEnabled);
      toast({ title: res.msg });
    } else {
      toast({ title: res.msg || '保存定时防守设置失败', variant: 'destructive' });
    }
  }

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

  async function removeSingleProduct(productId: number) {
    if (!shopId || !selectedActionId || !productId) return;
    setRemovingOneId(productId);
    const res = await api.post(`/api/shops/${shopId}/promotions/actions/${selectedActionId}/deactivate-products`, {
      productIds: [productId],
    });
    setRemovingOneId(null);
    if (res.code === 1) {
      setRows((prev) => prev.filter((r) => r.productId !== productId));
      toast({ title: `已将商品 ${productId} 移出当前促销活动` });
    } else {
      toast({ title: res.msg || '移出活动失败', variant: 'destructive' });
    }
  }

  const losingCount = rows.filter((r) => r.unprofitable).length;
  const missingCostCount = rows.filter((r) => r.verdict === 'MISSING_COST').length;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-primary" /> OZON 促销防守与活动管理
          </h1>
          <p className="text-xs text-muted-foreground mt-1">
            统一管理进行中促销活动与毛利红线检测，支持按单品或批量一键踢出亏本品，并可开启每小时后台定时自动防守
          </p>
        </div>
        <div className="flex items-center gap-2 rounded-lg border bg-card px-3 py-2 text-xs">
          <Clock className="h-3.5 w-3.5 text-primary shrink-0" />
          <div className="mr-2">
            <div className="font-medium text-foreground">定时自动防守（每小时巡检）</div>
            <div className="text-[11px] text-muted-foreground">
              {autoGuardMeta.lastRunAt
                ? `上次巡检 ${new Date(autoGuardMeta.lastRunAt).toLocaleString('zh-CN', { hour12: false })} · 踢出 ${autoGuardMeta.lastDeactivatedCount} 件`
                : '开启后按当前红线参数每小时自动移出亏本品'}
            </div>
          </div>
          <Button
            size="sm"
            variant={autoGuardEnabled ? 'default' : 'outline'}
            className="h-7 px-2.5 text-xs"
            disabled={!shopId || savingAutoGuard}
            onClick={() => void saveAutoGuardSettings(!autoGuardEnabled)}
          >
            {savingAutoGuard ? <Loader2 className="h-3 w-3 animate-spin" /> : autoGuardEnabled ? '已开启' : '未开启'}
          </Button>
        </div>
      </div>

      <Card className="border-border/60">
        <CardContent className="p-4 space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-6 gap-3 items-end text-xs">
            <div className="md:col-span-2">
              <label className="text-muted-foreground block mb-1">选择 Ozon 店铺（支持按分组筛选）</label>
              <PlatformShopFilter
                shops={shops}
                platform={platform}
                shopId={shopId}
                allowAllShops={false}
                onPlatformChange={setPlatform}
                onShopChange={setShopId}
              />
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

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t">
            <div className="flex flex-wrap items-center gap-1.5">
              {loadingActions ? (
                <span className="text-xs text-muted-foreground inline-flex items-center gap-1">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" /> 拉取进行中促销活动...
                </span>
              ) : actions.length === 0 ? (
                <span className="text-xs text-muted-foreground">当前店铺暂无进行中的 Ozon 促销活动</span>
              ) : (
                actions.map((act) => {
                  const count = act.participatingProductsCount ?? act.participating_products_count ?? 0;
                  return (
                    <button
                      key={act.id}
                      type="button"
                      onClick={() => setSelectedActionId(act.id)}
                      className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors ${
                        selectedActionId === act.id
                          ? 'border-primary bg-primary/10 text-primary'
                          : 'border-border text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      {act.title} ({count})
                    </button>
                  );
                })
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
        <CardHeader className="pb-2 flex flex-row items-center justify-between">
          <CardTitle className="text-base">促销参与商品毛利红线检测</CardTitle>
          {rows.length > 0 && (
            <div className="flex items-center gap-2 text-xs">
              <Badge variant="outline">共 {rows.length} 件</Badge>
              {losingCount > 0 && <Badge variant="destructive">亏本必踢 {losingCount}</Badge>}
              {missingCostCount > 0 && <Badge variant="secondary">待录采购价 {missingCostCount}</Badge>}
            </div>
          )}
        </CardHeader>
        <CardContent>
          {rows.length === 0 ? (
            <div className="py-10 text-center text-xs text-muted-foreground">选择促销活动并点击「扫描亏本品」查看结果</div>
          ) : (
            <div className="overflow-x-auto rounded-lg border">
              <table className="w-full text-xs">
                <thead className="bg-muted/50 text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2 text-left">商品 / SKU / PID</th>
                    <th className="px-3 py-2 text-right whitespace-nowrap">原价 / 活动价</th>
                    <th className="px-3 py-2 text-right whitespace-nowrap">库存</th>
                    <th className="px-3 py-2 text-right whitespace-nowrap">采购价 (¥)</th>
                    <th className="px-3 py-2 text-right whitespace-nowrap">预估毛利 (¥)</th>
                    <th className="px-3 py-2 text-right whitespace-nowrap">毛利率</th>
                    <th className="px-3 py-2 text-right whitespace-nowrap">判定</th>
                    <th className="px-3 py-2 text-right whitespace-nowrap">操作</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {rows.map((r) => {
                    const verdict = r.verdict || (r.unprofitable ? 'UNPROFITABLE' : r.costCny <= 0 ? 'MISSING_COST' : 'SAFE');
                    const actionCny = r.actionPriceCny ?? r.actionPrice;
                    return (
                      <tr key={`${r.productId}-${r.sku}`} className={r.unprofitable ? 'bg-rose-50/40 dark:bg-rose-950/20' : ''}>
                        <td className="px-3 py-2">
                          <div className="flex items-center gap-2.5 min-w-0">
                            {r.image ? (
                              <img src={r.image} alt="" className="h-9 w-9 shrink-0 rounded border object-cover" />
                            ) : (
                              <div className="h-9 w-9 shrink-0 rounded border bg-muted/40" />
                            )}
                            <div className="min-w-0">
                              <div className="font-medium truncate max-w-sm" title={r.title}>{r.title}</div>
                              <div className="font-mono text-[11px] text-muted-foreground">
                                {r.sku} · PID {r.productId}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums whitespace-nowrap">
                          <div className="font-medium">
                            {r.currency === 'RUB' ? `₽${r.actionPrice.toFixed(2)}` : `¥${r.actionPrice.toFixed(2)}`}
                          </div>
                          {r.currency === 'RUB' && (
                            <div className="text-[10px] text-muted-foreground">≈ ¥{actionCny.toFixed(2)}</div>
                          )}
                          {r.originalPrice != null && r.originalPrice > 0 && r.originalPrice !== r.actionPrice && (
                            <div className="text-[10px] text-muted-foreground line-through">
                              {r.currency === 'RUB' ? `₽${r.originalPrice.toFixed(2)}` : `¥${r.originalPrice.toFixed(2)}`}
                            </div>
                          )}
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums whitespace-nowrap">{r.stock ?? '-'}</td>
                        <td className="px-3 py-2 text-right tabular-nums whitespace-nowrap">
                          {r.costCny > 0 ? `¥${r.costCny.toFixed(2)}` : <span className="text-amber-600">未录</span>}
                        </td>
                        <td className={`px-3 py-2 text-right font-semibold tabular-nums whitespace-nowrap ${r.estimatedProfitCny < 0 ? 'text-rose-600' : 'text-emerald-600'}`}>
                          ¥{r.estimatedProfitCny.toFixed(2)}
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums whitespace-nowrap">{r.estimatedMarginPct.toFixed(1)}%</td>
                        <td className="px-3 py-2 text-right whitespace-nowrap">
                          {verdict === 'UNPROFITABLE' ? (
                            <Badge variant="destructive" className="text-[10px] gap-0.5 whitespace-nowrap">
                              <ShieldAlert className="h-3 w-3" /> 亏本必踢
                            </Badge>
                          ) : verdict === 'MISSING_COST' ? (
                            <Badge variant="outline" className="text-[10px] gap-0.5 border-amber-300 text-amber-700 whitespace-nowrap">
                              <AlertTriangle className="h-3 w-3" /> 待录采购价
                            </Badge>
                          ) : (
                            <Badge variant="outline" className="text-[10px] border-emerald-200 text-emerald-700 whitespace-nowrap">
                              安全
                            </Badge>
                          )}
                        </td>
                        <td className="px-3 py-2 text-right whitespace-nowrap">
                          <Button
                            size="sm"
                            variant="ghost"
                            className="h-7 px-2 text-xs text-destructive hover:text-destructive"
                            disabled={removingOneId === r.productId}
                            onClick={() => void removeSingleProduct(r.productId)}
                          >
                            {removingOneId === r.productId ? <Loader2 className="h-3 w-3 animate-spin" /> : '移出'}
                          </Button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
