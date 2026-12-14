'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ExternalLink, Loader2, Megaphone, Package, RefreshCw, ShieldCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { SelectMenu } from '@/components/ui/select-menu';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { api } from '@/lib/api';
import { toast } from '@/components/ui/use-toast';
import type { PromotionAction, PromotionProductsData } from './analytics-types';

function formatPromotionDate(value: string | null): string {
  if (!value) return '-';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '-';
  return new Intl.DateTimeFormat('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

function PromotionStatusBadge({ status }: { status: PromotionAction['status'] }) {
  if (status === 'active') return <Badge variant="success">进行中</Badge>;
  if (status === 'upcoming') return <Badge variant="warning">即将开始</Badge>;
  if (status === 'finished') return <Badge variant="secondary">已结束</Badge>;
  return <Badge variant="outline">未知</Badge>;
}

function parseActionIdInput(value: string): number | null {
  const matches = value.match(/\d+/g);
  const raw = matches?.[matches.length - 1];
  const id = Number(raw);
  return Number.isInteger(id) && id > 0 ? id : null;
}

export function PromotionsTab({ shopId }: { shopId: string }) {
  const [actions, setActions] = useState<PromotionAction[]>([]);
  const [selectedActionId, setSelectedActionId] = useState<number | null>(null);
  const [actionInput, setActionInput] = useState('');
  const [productsData, setProductsData] = useState<PromotionProductsData | null>(null);
  const [selectedProductIds, setSelectedProductIds] = useState<Set<number>>(new Set());
  const [loadingActions, setLoadingActions] = useState(false);
  const [loadingProducts, setLoadingProducts] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  async function loadActions() {
    if (!shopId) return;
    setLoadingActions(true);
    const res = await api.get<{ actions: PromotionAction[] }>(`/api/shops/${shopId}/promotions/actions`);
    setLoadingActions(false);
    if (res.code !== 1) {
      setActions([]);
      toast({ title: res.msg || '促销活动读取失败', variant: 'destructive' });
      return;
    }
    const nextActions = res.data?.actions || [];
    setActions(nextActions);
    const preferred = nextActions.find((action) => action.participatingProductsCount > 0) || nextActions[0];
    if (preferred) {
      setSelectedActionId(preferred.id);
      setActionInput(String(preferred.id));
    } else {
      setSelectedActionId(null);
      setProductsData(null);
      setSelectedProductIds(new Set());
    }
  }

  async function loadProducts(actionId = selectedActionId) {
    if (!shopId || !actionId) return;
    setLoadingProducts(true);
    setSelectedProductIds(new Set());
    const res = await api.get<PromotionProductsData>(`/api/shops/${shopId}/promotions/actions/${actionId}/products?limit=100&offset=0`);
    setLoadingProducts(false);
    if (res.code !== 1) {
      setProductsData(null);
      toast({ title: res.msg || '活动商品读取失败', variant: 'destructive' });
      return;
    }
    setProductsData(res.data || { products: [], total: 0 });
  }

  useEffect(() => {
    setActions([]);
    setSelectedActionId(null);
    setActionInput('');
    setProductsData(null);
    setSelectedProductIds(new Set());
    loadActions();
  }, [shopId]);

  useEffect(() => {
    if (selectedActionId) loadProducts(selectedActionId);
  }, [selectedActionId]);

  function toggleProduct(productId: number) {
    setSelectedProductIds((prev) => {
      const next = new Set(prev);
      if (next.has(productId)) next.delete(productId);
      else next.add(productId);
      return next;
    });
  }

  function toggleAll() {
    const products = productsData?.products || [];
    if (!products.length) return;
    setSelectedProductIds((prev) => (
      prev.size === products.length ? new Set() : new Set(products.map((product) => product.productId))
    ));
  }

  async function deactivateSelected() {
    if (!shopId || !selectedActionId || !selectedProductIds.size) return;
    setSubmitting(true);
    const res = await api.post<{
      successCount: number;
      failureCount: number;
      failures: Array<{ productId: number; message: string }>;
    }>(`/api/shops/${shopId}/promotions/actions/${selectedActionId}/deactivate-products`, {
      productIds: Array.from(selectedProductIds),
    });
    setSubmitting(false);
    if (res.code !== 1) {
      toast({ title: res.msg || '移出活动失败', variant: 'destructive' });
      return;
    }
    toast({ title: res.msg || '已提交' });
    setSelectedProductIds(new Set());
    await loadProducts(selectedActionId);
  }

  const selectedAction = actions.find((action) => action.id === selectedActionId) || null;
  const products = productsData?.products || [];

  return (
    <div className="space-y-4">
      <Card>
        <CardContent className="pt-4">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
            <div className="grid gap-3 sm:grid-cols-[minmax(220px,360px)_minmax(180px,260px)]">
              <label className="space-y-1">
                <span className="text-xs text-muted-foreground">Ozon 活动列表</span>
                <SelectMenu
                  ariaLabel="选择 Ozon 活动"
                  className="w-full"
                  searchable
                  disabled={loadingActions}
                  value={selectedActionId ? String(selectedActionId) : ''}
                  placeholder="自动同步后选择活动"
                  onChange={(val) => {
                    const nextId = Number(val);
                    setSelectedActionId(nextId || null);
                    if (nextId) setActionInput(String(nextId));
                  }}
                  options={actions.map((action) => ({
                    value: String(action.id),
                    label: `${action.title} (${action.id})`,
                    badge: `${action.participatingProductsCount} 件`,
                  }))}
                />
              </label>
              <label className="space-y-1">
                <span className="text-xs text-muted-foreground">备用 ID / Ozon 链接</span>
                <input
                  className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                  value={actionInput}
                  onChange={(e) => setActionInput(e.target.value)}
                  placeholder="粘贴 seller.ozon.ru 活动链接或活动 ID"
                />
              </label>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" size="sm" onClick={loadActions} disabled={loadingActions} className="gap-1">
                {loadingActions ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
                刷新活动
              </Button>
              <Button
                size="sm"
                onClick={() => {
                  const actionId = parseActionIdInput(actionInput);
                  if (!actionId) {
                    toast({ title: '活动 ID 无效', variant: 'destructive' });
                    return;
                  }
                  setSelectedActionId(actionId);
                  loadProducts(actionId);
                }}
                className="gap-1"
              >
                <Megaphone className="h-4 w-4" />
                定位活动
              </Button>
              <Button asChild size="sm" variant="secondary" className="gap-1">
                <Link href="/promotions">
                  <ShieldCheck className="h-4 w-4 text-primary" />
                  毛利红线自动防守
                </Link>
              </Button>
              {selectedActionId && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => window.open(`https://seller.ozon.ru/app/highlights/${selectedActionId}`, '_blank')}
                  className="gap-1"
                >
                  <ExternalLink className="h-4 w-4" />
                  Ozon
                </Button>
              )}
            </div>
          </div>
          {selectedAction && (
            <div className="mt-4 flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
              <PromotionStatusBadge status={selectedAction.status} />
              <span>{formatPromotionDate(selectedAction.dateStart)} - {formatPromotionDate(selectedAction.dateEnd)}</span>
              <span>已参与 {selectedAction.participatingProductsCount}</span>
              <span>可加入 {selectedAction.potentialProductsCount}</span>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <div>
            <CardTitle className="text-base">活动商品</CardTitle>
            <p className="text-xs text-muted-foreground mt-1">共 {productsData?.total ?? products.length} 件</p>
          </div>
          <Button variant="destructive" size="sm" disabled={!selectedProductIds.size || submitting} onClick={deactivateSelected}>
            {submitting ? <Loader2 className="h-4 w-4 mr-1 animate-spin" /> : null}
            移出活动 ({selectedProductIds.size})
          </Button>
        </CardHeader>
        <CardContent className="p-0">
          {loadingProducts ? (
            <div className="flex justify-center py-12"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>
          ) : !selectedActionId ? (
            <div className="py-12 text-center">
              <Megaphone className="h-12 w-12 mx-auto text-muted-foreground/40 mb-4" />
              <p className="text-muted-foreground">请选择促销活动</p>
            </div>
          ) : !products.length ? (
            <div className="py-12 text-center">
              <Megaphone className="h-12 w-12 mx-auto text-muted-foreground/40 mb-4" />
              <p className="text-muted-foreground">暂无已参与商品</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-10">
                      <input
                        type="checkbox"
                        className="rounded border-gray-300"
                        checked={products.length > 0 && selectedProductIds.size === products.length}
                        onChange={toggleAll}
                      />
                    </TableHead>
                    <TableHead className="w-[64px]">图片</TableHead>
                    <TableHead className="min-w-[260px]">商品</TableHead>
                    <TableHead>Product ID</TableHead>
                    <TableHead className="text-right">原价</TableHead>
                    <TableHead className="text-right">活动价</TableHead>
                    <TableHead className="text-right">最高活动价</TableHead>
                    <TableHead className="text-right">库存</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {products.map((product) => (
                    <TableRow key={product.productId} className={selectedProductIds.has(product.productId) ? 'bg-muted/30' : ''}>
                      <TableCell>
                        <input
                          type="checkbox"
                          className="rounded border-gray-300"
                          checked={selectedProductIds.has(product.productId)}
                          onChange={() => toggleProduct(product.productId)}
                        />
                      </TableCell>
                      <TableCell>
                        {product.image ? (
                          <img src={product.image} alt="" className="h-10 w-10 rounded object-cover border" />
                        ) : (
                          <div className="h-10 w-10 rounded border bg-muted flex items-center justify-center">
                            <Package className="h-4 w-4 text-muted-foreground" />
                          </div>
                        )}
                      </TableCell>
                      <TableCell className="max-w-[360px]">
                        <div className="line-clamp-2 text-sm font-medium" title={product.title}>{product.title}</div>
                        {product.offerId && <div className="text-xs text-muted-foreground font-mono">{product.offerId}</div>}
                      </TableCell>
                      <TableCell className="font-mono text-xs">{product.productId}</TableCell>
                      <TableCell className="text-right tabular-nums">{product.price || '-'}</TableCell>
                      <TableCell className="text-right tabular-nums">{product.actionPrice || '-'}</TableCell>
                      <TableCell className="text-right tabular-nums">{product.maxActionPrice || '-'}</TableCell>
                      <TableCell className="text-right tabular-nums">{product.stock ?? '-'}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
