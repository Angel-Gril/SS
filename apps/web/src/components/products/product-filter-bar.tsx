'use client';

import { memo, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Boxes,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Clock,
  DollarSign,
  Loader2,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Upload,
  X,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { SelectMenu } from '@/components/ui/select-menu';
import { YandexProductManager } from '@/components/yandex/product-manager';
import {
  PlatformShopFilter,
  type ShopPlatformFilter,
} from '@/components/shops/platform-shop-filter';
import {
  OZON_PRICE_INDEX_FILTER_OPTIONS,
  PAGE_SIZE_OPTIONS,
  PRODUCT_STATUS_TABS,
  PROFIT_FILTER_OPTIONS,
  formatDateTime,
  type BatchAction,
  type OzonWarehouse,
  type Product,
  type ProductProfitFilter,
  type ProductStatusCounts,
  type ProductStatusFilter,
  type Shop,
  type WarehouseStockMode,
} from './product-types';

export const ProductSearchForm = memo(function ProductSearchForm({
  search,
  onSearchSubmit,
}: {
  search: string;
  onSearchSubmit: (value: string) => void;
}) {
  const [searchInput, setSearchInput] = useState(search);

  useEffect(() => {
    setSearchInput(search);
  }, [search]);

  function handleSearch(e: React.FormEvent) {
    e.preventDefault();
    onSearchSubmit(searchInput);
  }

  return (
    <form onSubmit={handleSearch} className="flex min-w-[280px] flex-1 items-center gap-2 md:max-w-xl">
      <div className="relative flex-1">
        <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
        <Input
          placeholder="搜索 SKU / Offer ID / 标题"
          className="h-8 pl-8 text-xs"
          value={searchInput}
          onChange={(e) => setSearchInput(e.target.value)}
        />
      </div>
      <Button type="submit" size="sm" variant="outline" className="h-8">
        查询
      </Button>
    </form>
  );
});

export interface ProductFilterCardProps {
  shops: Shop[];
  platform: ShopPlatformFilter;
  lockedPlatform?: boolean;
  shopId: string;
  isOzon: boolean;
  isYandex: boolean;
  warehouses: OzonWarehouse[];
  selectedWarehouseId: number | null;
  warehouseStockMode: WarehouseStockMode;
  search: string;
  products: Product[];
  selectedIds: string[];
  yandexEditingId: string | null;
  loading: boolean;
  syncingCommissions: boolean;
  statusFilter: ProductStatusFilter;
  statusCounts: ProductStatusCounts;
  anomalyOnly?: boolean;
  hasAdvancedFilters: boolean;
  selectedShopLabel: string;
  lastProductSyncAt: string | null;
  total: number;
  profitFilter: ProductProfitFilter;
  ozonPriceIndexFilter: ProductProfitFilter;
  priceMin: string;
  priceMax: string;
  weightMin: string;
  weightMax: string;
  stockMin: string;
  stockMax: string;
  selectedCount: number;
  batchAction: BatchAction;
  onPlatformChange: (next: ShopPlatformFilter) => void;
  onShopChange: (next: string) => void;
  onWarehouseChange: (next: number | null) => void;
  onSearchSubmit: (value: string) => void;
  onYandexEditingClose: () => void;
  onSyncProducts: () => void;
  onSyncCommissions: () => void;
  onOpenStockSync: () => void;
  onReload: () => void;
  onStatusTab: (next: ProductStatusFilter) => void;
  onAnomalyOnlyChange?: (next: boolean) => void;
  onProfitFilterChange: (next: ProductProfitFilter) => void;
  onPriceIndexFilterChange: (next: ProductProfitFilter) => void;
  onWarehouseStockModeChange: (next: WarehouseStockMode) => void;
  onClearAdvancedFilters: () => void;
  onRangeChange: (
    field: 'priceMin' | 'priceMax' | 'weightMin' | 'weightMax' | 'stockMin' | 'stockMax',
    value: string,
  ) => void;
  onBatchActionChange: (next: BatchAction) => void;
  onRunBatchAction: () => void;
  onClearSelection: () => void;
}

export const ProductFilterCard = memo(function ProductFilterCard({
  shops,
  platform,
  lockedPlatform,
  shopId,
  isOzon,
  isYandex,
  warehouses,
  selectedWarehouseId,
  warehouseStockMode,
  search,
  products,
  selectedIds,
  yandexEditingId,
  loading,
  syncingCommissions,
  statusFilter,
  statusCounts,
  anomalyOnly = false,
  hasAdvancedFilters,
  selectedShopLabel,
  lastProductSyncAt,
  total,
  profitFilter,
  ozonPriceIndexFilter,
  priceMin,
  priceMax,
  weightMin,
  weightMax,
  stockMin,
  stockMax,
  selectedCount,
  batchAction,
  onPlatformChange,
  onShopChange,
  onWarehouseChange,
  onSearchSubmit,
  onYandexEditingClose,
  onSyncProducts,
  onSyncCommissions,
  onOpenStockSync,
  onReload,
  onStatusTab,
  onAnomalyOnlyChange,
  onProfitFilterChange,
  onPriceIndexFilterChange,
  onWarehouseStockModeChange,
  onClearAdvancedFilters,
  onRangeChange,
  onBatchActionChange,
  onRunBatchAction,
  onClearSelection,
}: ProductFilterCardProps) {
  const [advancedFiltersOpen, setAdvancedFiltersOpen] = useState(false);

  return (
    <Card>
      <CardContent className="space-y-3 p-3">
        <div className="flex flex-wrap items-center gap-2">
          <PlatformShopFilter
            shops={shops}
            platform={platform}
            lockedPlatform={lockedPlatform}
            shopId={shopId}
            compact
            allowAllShops={false}
            onPlatformChange={onPlatformChange}
            onShopChange={onShopChange}
          />

          {warehouses.length > 0 && (
            <SelectMenu
              compact
              ariaLabel="库存视图仓库筛选"
              className="min-w-[210px]"
              value={selectedWarehouseId ? String(selectedWarehouseId) : ''}
              onChange={(val) => onWarehouseChange(val ? Number(val) : null)}
              options={[
                { value: '', label: '库存视图：全部仓库（总库存）' },
                ...warehouses.map((w) => ({ value: String(w.warehouse_id), label: w.name })),
              ]}
            />
          )}

          <ProductSearchForm search={search} onSearchSubmit={onSearchSubmit} />

          <div className="ml-auto flex flex-wrap items-center gap-1.5">
            {isYandex ? (
              <YandexProductManager
                key={shopId}
                shopId={shopId}
                products={products}
                selectedIds={selectedIds}
                editingId={yandexEditingId}
                onEditingClose={onYandexEditingClose}
                onUpdated={onReload}
              />
            ) : isOzon ? (
              <>
                <Button
                  size="sm"
                  variant="default"
                  className="h-8"
                  onClick={onSyncProducts}
                  disabled={!shops.length}
                  title="选择店铺后从 OZON 同步商品、状态、库存和上架时间"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  同步在线商品
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  className="h-8"
                  onClick={onSyncCommissions}
                  disabled={syncingCommissions}
                  title="读取当前账号全部可用 Ozon 店铺的商品佣金率"
                >
                  {syncingCommissions ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <DollarSign className="h-3.5 w-3.5" />
                  )}
                  同步全部 Ozon 佣金
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  className="h-8"
                  onClick={onOpenStockSync}
                  disabled={!shopId}
                  title="检查并推送本地库存到 OZON"
                >
                  <Upload className="h-3.5 w-3.5" />
                  库存推送
                </Button>
              </>
            ) : (
              <span className="text-xs text-muted-foreground">请选择店铺后操作</span>
            )}
            <Button size="sm" variant="ghost" className="h-8 px-2" onClick={onReload} disabled={loading}>
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            </Button>
          </div>
        </div>

        <div className="flex flex-wrap items-end justify-between gap-2 border-t pt-2">
          <div className="flex flex-wrap items-center gap-5" role="tablist" aria-label="商品状态筛选">
            {PRODUCT_STATUS_TABS.map((tab) => {
              const active = statusFilter === tab.value;
              return (
                <button
                  key={tab.value}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => onStatusTab(tab.value)}
                  className={`border-b-2 pb-1 text-sm font-medium transition-colors ${
                    active
                      ? 'border-primary text-primary'
                      : 'border-transparent text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {tab.label}
                  <span
                    className={`ml-1.5 rounded-full px-1.5 py-0.5 text-[11px] tabular-nums ${
                      active ? 'bg-primary/10 text-primary' : 'bg-muted text-muted-foreground'
                    }`}
                  >
                    {statusCounts[tab.value]}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {isOzon && onAnomalyOnlyChange && (
              <Button
                size="sm"
                variant={anomalyOnly ? 'destructive' : 'outline'}
                className="h-8"
                onClick={() => onAnomalyOnlyChange(!anomalyOnly)}
                title="仅查看 Ozon 审核拒审、违规删图或重复 SPU 异常商品"
              >
                <AlertTriangle className="h-3.5 w-3.5" />
                异常/拒审
              </Button>
            )}
            <Button
              size="sm"
              variant={advancedFiltersOpen || hasAdvancedFilters ? 'secondary' : 'outline'}
              className="h-8"
              onClick={() => setAdvancedFiltersOpen((open) => !open)}
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              高级筛选
              {hasAdvancedFilters && (
                <Badge variant="outline" className="ml-1 h-5 px-1.5 text-[10px]">
                  已启用
                </Badge>
              )}
            </Button>
            <div className="flex items-center gap-2 whitespace-nowrap text-xs text-muted-foreground">
              <Clock className="h-3.5 w-3.5" />
              <span title={selectedShopLabel}>{selectedShopLabel}</span>
              <span className="hidden sm:inline">·</span>
              <span>同步 {lastProductSyncAt ? formatDateTime(lastProductSyncAt) : '从未同步'}</span>
              <span className="hidden sm:inline">·</span>
              <span>当前 {total} 件</span>
            </div>
          </div>
        </div>

        {advancedFiltersOpen && (
          <div className="rounded-md border bg-muted/30 p-3 space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              {!isYandex && (
                <SelectMenu
                  ariaLabel="毛利筛选"
                  className="min-w-[150px]"
                  value={profitFilter}
                  onChange={(val) => onProfitFilterChange(val as ProductProfitFilter)}
                  options={PROFIT_FILTER_OPTIONS.map((o) => ({ value: o.value, label: o.label }))}
                />
              )}
              {!isYandex && (
                <SelectMenu
                  ariaLabel="Ozon 价格指数筛选"
                  className="min-w-[170px]"
                  value={ozonPriceIndexFilter}
                  onChange={(val) => onPriceIndexFilterChange(val as ProductProfitFilter)}
                  options={OZON_PRICE_INDEX_FILTER_OPTIONS.map((o) => ({ value: o.value, label: o.label }))}
                />
              )}
              {!isYandex && (
                <SelectMenu
                  ariaLabel="仓库库存筛选"
                  className="min-w-[150px]"
                  value={warehouseStockMode}
                  disabled={!selectedWarehouseId}
                  onChange={(val) => onWarehouseStockModeChange(val as WarehouseStockMode)}
                  options={[
                    { value: 'all', label: '仓库库存：全部' },
                    { value: 'in_stock', label: '该仓有库存' },
                    { value: 'out_of_stock', label: '该仓无库存' },
                  ]}
                />
              )}
              {!isYandex && !selectedWarehouseId && (
                <span className="text-xs text-muted-foreground">选择具体仓库后可按该仓库存筛选</span>
              )}
              {hasAdvancedFilters && (
                <Button size="sm" variant="ghost" onClick={onClearAdvancedFilters}>
                  清空筛选
                </Button>
              )}
            </div>

            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
              <Input
                type="number"
                min="0"
                step="0.01"
                value={priceMin}
                onChange={(e) => onRangeChange('priceMin', e.target.value)}
                placeholder="最低售价"
                className="h-9"
              />
              <Input
                type="number"
                min="0"
                step="0.01"
                value={priceMax}
                onChange={(e) => onRangeChange('priceMax', e.target.value)}
                placeholder="最高售价"
                className="h-9"
              />
              <Input
                type="number"
                min="0"
                step="1"
                value={weightMin}
                onChange={(e) => onRangeChange('weightMin', e.target.value)}
                placeholder="最低重量(g)"
                className="h-9"
              />
              <Input
                type="number"
                min="0"
                step="1"
                value={weightMax}
                onChange={(e) => onRangeChange('weightMax', e.target.value)}
                placeholder="最高重量(g)"
                className="h-9"
              />
              <Input
                type="number"
                min="0"
                step="1"
                value={stockMin}
                onChange={(e) => onRangeChange('stockMin', e.target.value)}
                placeholder="最低库存"
                className="h-9"
              />
              <Input
                type="number"
                min="0"
                step="1"
                value={stockMax}
                onChange={(e) => onRangeChange('stockMax', e.target.value)}
                placeholder="最高库存"
                className="h-9"
              />
            </div>
          </div>
        )}

        {selectedCount > 0 && !isYandex && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-primary/20 bg-primary/5 px-3 py-2">
            <span className="text-sm font-medium">已选 {selectedCount} 件</span>
            <div className="flex flex-wrap items-center gap-2">
              <SelectMenu
                compact
                ariaLabel="批量操作类型"
                className="min-w-[130px]"
                value={batchAction}
                onChange={(val) => onBatchActionChange(val as BatchAction)}
                options={[
                  { value: 'price', label: '批量改价' },
                  { value: 'stock', label: '批量改库存' },
                  { value: 'archive', label: '下架/归档' },
                  { value: 'restore', label: '上架恢复' },
                ]}
              />
              <Button size="sm" onClick={onRunBatchAction}>
                {batchAction === 'price' && <DollarSign className="h-3.5 w-3.5" />}
                {batchAction === 'stock' && <Boxes className="h-3.5 w-3.5" />}
                执行
              </Button>
              <Button size="sm" variant="ghost" onClick={onClearSelection}>
                <X className="h-3.5 w-3.5" /> 取消选择
              </Button>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
});

export const ProductPaginationBar = memo(function ProductPaginationBar({
  total,
  page,
  pageSize,
  totalPages,
  onPageChange,
  onPageSizeChange,
}: {
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  onPageChange: (nextPage: number) => void;
  onPageSizeChange: (nextSize: number) => void;
}) {
  const [pageJumpInput, setPageJumpInput] = useState('');

  function jumpToPage(rawValue: string) {
    const target = Number(rawValue);
    if (!Number.isFinite(target)) return;
    const nextPage = Math.min(totalPages - 1, Math.max(0, Math.trunc(target) - 1));
    onPageChange(nextPage);
    setPageJumpInput('');
  }

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-t px-4 py-3">
      <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
        <span>
          共 {total} 件
          {total > 0 && (
            <>，显示 {page * pageSize + 1}-{Math.min(total, (page + 1) * pageSize)}</>
          )}
        </span>
        <label className="flex items-center gap-1.5">
          <span>每页</span>
          <SelectMenu
            compact
            ariaLabel="每页显示条数"
            className="w-[86px]"
            menuClassName="w-[100px] min-w-[100px]"
            value={String(pageSize)}
            onChange={(val) => onPageSizeChange(Number(val))}
            options={PAGE_SIZE_OPTIONS.map((size) => ({ value: String(size), label: `${size} 条` }))}
          />
        </label>
      </div>

      <div className="flex flex-wrap items-center justify-end gap-1.5">
        <Button size="sm" variant="outline" className="h-8 w-8 p-0" onClick={() => onPageChange(0)} disabled={page === 0}>
          <ChevronsLeft className="h-3.5 w-3.5" />
        </Button>
        <Button size="sm" variant="outline" className="h-8 w-8 p-0" onClick={() => onPageChange(Math.max(0, page - 1))} disabled={page === 0}>
          <ChevronLeft className="h-3.5 w-3.5" />
        </Button>
        {Array.from({ length: Math.min(5, totalPages) }, (_, index) => {
          const start = Math.min(Math.max(page - 2, 0), Math.max(totalPages - 5, 0));
          const pageNumber = start + index;
          return (
            <Button
              key={pageNumber}
              size="sm"
              variant={page === pageNumber ? 'default' : 'outline'}
              className="h-8 min-w-8 px-2 text-xs tabular-nums"
              onClick={() => onPageChange(pageNumber)}
            >
              {pageNumber + 1}
            </Button>
          );
        })}
        <Button size="sm" variant="outline" className="h-8 w-8 p-0" onClick={() => onPageChange(Math.min(totalPages - 1, page + 1))} disabled={page >= totalPages - 1}>
          <ChevronRight className="h-3.5 w-3.5" />
        </Button>
        <Button size="sm" variant="outline" className="h-8 w-8 p-0" onClick={() => onPageChange(totalPages - 1)} disabled={page >= totalPages - 1}>
          <ChevronsRight className="h-3.5 w-3.5" />
        </Button>
        <form
          className="ml-1 flex items-center gap-1"
          onSubmit={(event) => {
            event.preventDefault();
            jumpToPage(pageJumpInput);
          }}
        >
          <Input
            value={pageJumpInput}
            onChange={(e) => setPageJumpInput(e.target.value)}
            className="h-8 w-16 text-xs"
            inputMode="numeric"
            placeholder={`${page + 1}/${totalPages}`}
          />
          <Button size="sm" variant="outline" className="h-8 px-2 text-xs" type="submit">
            跳转
          </Button>
        </form>
      </div>
    </div>
  );
});
