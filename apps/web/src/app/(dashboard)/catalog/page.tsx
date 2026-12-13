'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { CheckCircle2, Loader2, Package, RefreshCw, Rocket, Search, Store } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { toast } from '@/components/ui/use-toast';
import { api } from '@/lib/api';

interface CatalogItem {
  id: string;
  skuCode: string;
  titleZh: string;
  titleRu: string;
  descriptionRu: string | null;
  categoryLabel: string;
  images: string[];
  supplyPriceCny: number;
  suggestedPriceCny: number;
  estimatedProfitCny: number;
  marginPct: number;
  stockAvailable: number;
  dispatchWarehouse: string | null;
  ozonCategoryId: number;
  ozonTypeId: number;
  weightG: number;
  widthMm: number;
  heightMm: number;
  depthMm: number;
  tags: string[];
  publishedCount: number;
  myListings: Array<{ shopId: string; offerId: string; status: string }>;
}

interface MyDistributionRow {
  id: string;
  skuCode: string;
  titleZh: string;
  titleRu: string;
  image: string | null;
  shopName: string;
  offerId: string;
  ozonTaskId: string | null;
  lockedSupplyPriceCny: number;
  sellPriceCny: number;
  markupPct: number;
  status: string;
  errorMessage: string | null;
  createdAt: string;
}

interface Shop {
  id: string;
  name: string;
  platform: string;
  status?: string;
}

export default function PlatformCatalogPlazaPage() {
  const [tab, setTab] = useState<'plaza' | 'my'>('plaza');
  const [items, setItems] = useState<CatalogItem[]>([]);
  const [categories, setCategories] = useState<string[]>([]);
  const [selectedCategory, setSelectedCategory] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [myRows, setMyRows] = useState<MyDistributionRow[]>([]);
  const [shops, setShops] = useState<Shop[]>([]);

  // 一键上架弹窗
  const [publishItem, setPublishItem] = useState<CatalogItem | null>(null);
  const [selectedShopIds, setSelectedShopIds] = useState<Set<string>>(new Set());
  const [pricingMode, setPricingMode] = useState<'suggested' | 'markup' | 'custom'>('suggested');
  const [markupPct, setMarkupPct] = useState('150');
  const [customPrice, setCustomPrice] = useState('');
  const [offerPrefix, setOfferPrefix] = useState('');
  const [publishing, setPublishing] = useState(false);
  const [refreshingMy, setRefreshingMy] = useState(false);

  useEffect(() => {
    api.get<Shop[]>('/api/shops').then((res) => {
      if (res.code === 1 && res.data) {
        const ozon = res.data.filter((s) => s.platform === 'OZON' && s.status !== 'DISABLED');
        setShops(ozon);
        if (ozon.length === 1 && ozon[0]) setSelectedShopIds(new Set([ozon[0].id]));
      }
    });
  }, []);

  useEffect(() => {
    if (tab === 'plaza') loadPlaza();
    else loadMyListings();
  }, [tab, selectedCategory, search]);

  async function loadPlaza() {
    setLoading(true);
    const params = new URLSearchParams({ limit: '48' });
    if (selectedCategory) params.set('category', selectedCategory);
    if (search) params.set('search', search);
    const res = await api.get<{ total: number; categories: string[]; rows: CatalogItem[] }>(`/api/catalog?${params}`);
    if (res.code === 1 && res.data) {
      setItems(res.data.rows);
      setCategories(res.data.categories || []);
    }
    setLoading(false);
  }

  async function loadMyListings() {
    setLoading(true);
    const res = await api.get<MyDistributionRow[]>('/api/catalog/my-listings');
    if (res.code === 1 && res.data) setMyRows(res.data);
    setLoading(false);
  }

  async function handleRefreshMyListings() {
    setRefreshingMy(true);
    const res = await api.post('/api/catalog/my-listings/refresh', {});
    setRefreshingMy(false);
    if (res.code === 1) {
      toast({ title: res.msg || '状态已刷新' });
      void loadMyListings();
    } else {
      toast({ title: '刷新失败', description: res.msg, variant: 'destructive' });
    }
  }

  function openPublishDialog(item: CatalogItem) {
    setPublishItem(item);
    setPricingMode('suggested');
    setCustomPrice(String(item.suggestedPriceCny));
    if (shops.length > 0 && selectedShopIds.size === 0) {
      setSelectedShopIds(new Set([shops[0]!.id]));
    }
  }

  function toggleShop(id: string) {
    setSelectedShopIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  const previewSellPrice = useMemo(() => {
    if (!publishItem) return 0;
    if (pricingMode === 'custom') return Math.max(0, Number(customPrice) || 0);
    if (pricingMode === 'markup') return Math.round(publishItem.supplyPriceCny * (1 + (Number(markupPct) || 0) / 100) * 100) / 100;
    return publishItem.suggestedPriceCny;
  }, [publishItem, pricingMode, markupPct, customPrice]);

  async function handlePublish() {
    if (!publishItem || selectedShopIds.size === 0) {
      toast({ title: '请至少选择一家 Ozon 店铺', variant: 'destructive' });
      return;
    }
    setPublishing(true);
    const body: Record<string, unknown> = {
      shopIds: Array.from(selectedShopIds),
      ...(offerPrefix.trim() ? { offerPrefix: offerPrefix.trim() } : {}),
    };
    if (pricingMode === 'markup') body.markupPct = Number(markupPct) || 0;
    else if (pricingMode === 'custom') body.customSellPriceCny = Number(customPrice) || publishItem.suggestedPriceCny;

    const res = await api.post<{ succeeded: number; total: number; results: Array<{ shopName: string; success: boolean; msg: string }> }>(
      `/api/catalog/${publishItem.id}/publish-ozon`,
      body,
    );
    setPublishing(false);
    if (res.code === 1) {
      toast({ title: res.msg || '一键上架已提交', description: '出单后系统将自动识别平台货盘代发并带出供货成本' });
      setPublishItem(null);
      loadPlaza();
    } else {
      toast({ title: '上架失败', description: res.msg, variant: 'destructive' });
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">精选货盘广场</h1>
          <p className="text-muted-foreground text-sm mt-1">
            官方预验证俄文爆品，零生图等待一键上架到您的 Ozon 店铺；出单后自动识别平台代发与供货成本
          </p>
        </div>
        <div className="flex gap-2 shrink-0">
          <Button variant={tab === 'plaza' ? 'default' : 'outline'} size="sm" onClick={() => setTab('plaza')}>
            货盘广场
          </Button>
          <Button variant={tab === 'my' ? 'default' : 'outline'} size="sm" onClick={() => setTab('my')}>
            我的分销铺货{myRows.length > 0 ? ` (${myRows.length})` : ''}
          </Button>
        </div>
      </div>

      {tab === 'plaza' ? (
        <>
          <Card>
            <CardContent className="p-3.5 flex flex-wrap items-center gap-2.5">
              <form
                className="flex gap-2 flex-1 min-w-[240px] max-w-md"
                onSubmit={(e) => { e.preventDefault(); setSearch(searchInput.trim()); }}
              >
                <Input
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  placeholder="搜索中文/俄文标题、货盘编号..."
                  className="h-9"
                />
                <Button type="submit" variant="outline" size="sm" className="h-9 shrink-0">
                  <Search className="h-4 w-4" />
                </Button>
              </form>
              <div className="flex flex-wrap gap-1.5">
                <Button
                  size="sm"
                  variant={selectedCategory === '' ? 'secondary' : 'ghost'}
                  onClick={() => setSelectedCategory('')}
                >
                  全部类目
                </Button>
                {categories.map((cat) => (
                  <Button
                    key={cat}
                    size="sm"
                    variant={selectedCategory === cat ? 'secondary' : 'ghost'}
                    onClick={() => setSelectedCategory(cat)}
                  >
                    {cat}
                  </Button>
                ))}
              </div>
            </CardContent>
          </Card>

          {loading ? (
            <div className="py-20 flex justify-center"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>
          ) : items.length === 0 ? (
            <Card>
              <CardContent className="py-16 text-center text-muted-foreground space-y-4">
                <Package className="h-10 w-10 mx-auto opacity-40" />
                <div className="space-y-1">
                  <p className="text-sm font-medium text-foreground">暂无在架的平台精选货盘</p>
                  <p className="text-xs">可直接前往「SKU 批量采集」采集 Ozon 竞品上架，或由管理员在「平台货盘管理」上架官方爆品</p>
                </div>
                <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                  <Button asChild size="sm">
                    <Link href="/collect/batch">前往 SKU 批量采集</Link>
                  </Button>
                  <Button asChild size="sm" variant="outline">
                    <Link href="/admin/catalog">管理官方货盘</Link>
                  </Button>
                </div>
              </CardContent>
            </Card>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {items.map((item) => {
                const cover = item.images[0];
                return (
                  <Card key={item.id} className="overflow-hidden flex flex-col">
                    <div className="aspect-[4/3] bg-muted relative overflow-hidden">
                      {cover ? (
                        <img src={cover} alt={item.titleZh} className="w-full h-full object-cover" />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center"><Package className="h-8 w-8 text-muted-foreground/40" /></div>
                      )}
                      <Badge className="absolute top-2 left-2 text-[10px]" variant="secondary">{item.categoryLabel}</Badge>
                      {item.myListings.length > 0 && (
                        <Badge className="absolute top-2 right-2 text-[10px]" variant="success">
                          <CheckCircle2 className="h-3 w-3 mr-0.5" /> 已铺 {item.myListings.length} 店
                        </Badge>
                      )}
                    </div>
                    <CardContent className="p-4 flex-1 flex flex-col justify-between space-y-3">
                      <div className="space-y-1">
                        <div className="text-xs font-mono text-muted-foreground">{item.skuCode} · {item.dispatchWarehouse || '平台直发'}</div>
                        <div className="font-medium text-sm line-clamp-2" title={item.titleZh}>{item.titleZh}</div>
                        <div className="text-xs text-muted-foreground line-clamp-1" title={item.titleRu}>{item.titleRu}</div>
                      </div>
                      <div className="space-y-2 pt-2 border-t">
                        <div className="grid grid-cols-3 gap-1 text-center bg-muted/40 rounded p-2">
                          <div>
                            <div className="text-[10px] text-muted-foreground">供货价</div>
                            <div className="text-xs font-semibold tabular-nums">¥{item.supplyPriceCny.toFixed(2)}</div>
                          </div>
                          <div>
                            <div className="text-[10px] text-muted-foreground">建议售价</div>
                            <div className="text-xs font-semibold tabular-nums">¥{item.suggestedPriceCny.toFixed(2)}</div>
                          </div>
                          <div>
                            <div className="text-[10px] text-muted-foreground">预估毛利</div>
                            <div className="text-xs font-bold text-green-600 tabular-nums">¥{item.estimatedProfitCny.toFixed(0)} ({item.marginPct.toFixed(0)}%)</div>
                          </div>
                        </div>
                        <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                          <span>实测 {item.weightG}g · 已铺 {item.publishedCount} 次</span>
                          <span>库存 {item.stockAvailable}</span>
                        </div>
                        <Button className="w-full" size="sm" onClick={() => openPublishDialog(item)}>
                          <Rocket className="h-3.5 w-3.5 mr-1" /> 一键上架到 Ozon
                        </Button>
                      </div>
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          )}
        </>
      ) : (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <p className="text-xs text-muted-foreground">系统后台会自动回查 Ozon 审核并写入初始库存；也可手动一键刷新</p>
            <Button size="sm" variant="outline" onClick={handleRefreshMyListings} disabled={refreshingMy}>
              <RefreshCw className={`h-3.5 w-3.5 mr-1 ${refreshingMy ? 'animate-spin' : ''}`} /> 刷新状态并自动开售
            </Button>
          </div>
          <Card>
          <CardContent className="p-0 overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>货盘商品</TableHead>
                  <TableHead>目标店铺</TableHead>
                  <TableHead>Ozon Offer ID</TableHead>
                  <TableHead className="text-right">锁定供货价</TableHead>
                  <TableHead className="text-right">上架售价</TableHead>
                  <TableHead>状态</TableHead>
                  <TableHead>铺货时间</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {myRows.length === 0 ? (
                  <TableRow><TableCell colSpan={7} className="text-center py-12 text-muted-foreground">还没有从精选货盘一键上架过商品</TableCell></TableRow>
                ) : myRows.map((row) => (
                  <TableRow key={row.id}>
                    <TableCell className="max-w-[260px]">
                      <div className="font-medium text-sm truncate">{row.titleZh}</div>
                      <div className="text-xs font-mono text-muted-foreground">{row.skuCode}</div>
                    </TableCell>
                    <TableCell>{row.shopName}</TableCell>
                    <TableCell className="font-mono text-xs">{row.offerId}</TableCell>
                    <TableCell className="text-right tabular-nums">¥{row.lockedSupplyPriceCny.toFixed(2)}</TableCell>
                    <TableCell className="text-right tabular-nums font-medium">¥{row.sellPriceCny.toFixed(2)}</TableCell>
                    <TableCell>
                      <Badge variant={row.status === 'failed' ? 'destructive' : row.status === 'active' ? 'success' : 'secondary'}>
                        {row.status === 'active' ? '已在售' : row.status === 'imported_no_warehouse' ? '待配仓开售' : row.status === 'failed' ? '失败' : '已提交审核'}
                      </Badge>
                      {row.errorMessage && <div className="text-[11px] text-destructive mt-0.5 max-w-[220px] truncate" title={row.errorMessage}>{row.errorMessage}</div>}
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">{new Date(row.createdAt).toLocaleString('zh-CN')}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
          </Card>
        </div>
      )}

      <Dialog open={!!publishItem} onOpenChange={(open) => { if (!open) setPublishItem(null); }}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>一键上架到 Ozon</DialogTitle>
          </DialogHeader>
          {publishItem && (
            <div className="space-y-4 text-sm">
              <div className="p-3 bg-muted/40 rounded-md">
                <div className="font-medium">{publishItem.titleZh}</div>
                <div className="text-xs text-muted-foreground mt-0.5">{publishItem.titleRu}</div>
                <div className="text-xs mt-1.5">平台供货价：<strong>¥{publishItem.supplyPriceCny.toFixed(2)}</strong> · 建议价：<strong>¥{publishItem.suggestedPriceCny.toFixed(2)}</strong></div>
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs flex items-center gap-1"><Store className="h-3.5 w-3.5" /> 选择目标 Ozon 店铺（支持多店一键铺货）</Label>
                {shops.length === 0 ? (
                  <p className="text-xs text-destructive">您尚未配置活跃的 Ozon 店铺，请先前往「店铺管理 → OZON 店铺」绑定。</p>
                ) : (
                  <div className="grid grid-cols-2 gap-2 max-h-36 overflow-y-auto">
                    {shops.map((shop) => (
                      <label key={shop.id} className="flex items-center gap-2 border rounded px-2.5 py-2 cursor-pointer text-xs">
                        <input
                          type="checkbox"
                          checked={selectedShopIds.has(shop.id)}
                          onChange={() => toggleShop(shop.id)}
                        />
                        <span className="truncate">{shop.name}</span>
                      </label>
                    ))}
                  </div>
                )}
              </div>

              <div className="space-y-2">
                <Label className="text-xs">定价方式（CNY）</Label>
                <div className="flex gap-2">
                  <Button type="button" size="sm" variant={pricingMode === 'suggested' ? 'default' : 'outline'} onClick={() => setPricingMode('suggested')}>沿用建议价</Button>
                  <Button type="button" size="sm" variant={pricingMode === 'markup' ? 'default' : 'outline'} onClick={() => setPricingMode('markup')}>按供货价加价%</Button>
                  <Button type="button" size="sm" variant={pricingMode === 'custom' ? 'default' : 'outline'} onClick={() => setPricingMode('custom')}>自定义售价</Button>
                </div>
                {pricingMode === 'markup' && (
                  <div className="flex items-center gap-2">
                    <Input type="number" min="0" value={markupPct} onChange={(e) => setMarkupPct(e.target.value)} className="w-32" />
                    <span className="text-xs text-muted-foreground">%（例：150% = 供货价 × 2.5）</span>
                  </div>
                )}
                {pricingMode === 'custom' && (
                  <Input type="number" min="1" step="0.01" value={customPrice} onChange={(e) => setCustomPrice(e.target.value)} className="w-40" placeholder="售价 CNY" />
                )}
                <div className="text-xs text-muted-foreground">
                  预计 Ozon 售价：<strong className="text-foreground">¥{previewSellPrice.toFixed(2)}</strong> · 预计毛利：<strong className="text-green-600">¥{(previewSellPrice - publishItem.supplyPriceCny).toFixed(2)}</strong>
                </div>
              </div>

              <div className="space-y-1">
                <Label className="text-xs">可选货号前缀（留空默认 {publishItem.skuCode}-店铺尾号）</Label>
                <Input value={offerPrefix} onChange={(e) => setOfferPrefix(e.target.value)} placeholder="如 MY" maxLength={24} />
              </div>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setPublishItem(null)}>取消</Button>
            <Button onClick={handlePublish} disabled={publishing || selectedShopIds.size === 0}>
              {publishing ? <Loader2 className="h-4 w-4 mr-1 animate-spin" /> : <Rocket className="h-4 w-4 mr-1" />}
              立即上架到所选店铺 ({selectedShopIds.size})
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
