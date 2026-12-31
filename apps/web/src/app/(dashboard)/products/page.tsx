'use client';

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { usePathname, useSearchParams } from 'next/navigation';
import { Check, Loader2, Package, SlidersHorizontal } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { toast } from '@/components/ui/use-toast';
import { api } from '@/lib/api';
import { SeoOptimizeDialog } from '@/components/business-insights/seo-optimize-dialog';
import { OzonSyncActionDialog } from '@/components/ozon/sync-action-dialog';
import {
  shopPlatformLabel,
  type ShopPlatformFilter,
} from '@/components/shops/platform-shop-filter';
import {
  BatchPriceDialog,
  BatchStockDialog,
  StockSyncDialog,
} from '@/components/products/product-batch-dialogs';
import {
  ProductDetailDialog,
  ProductPreviewDialog,
} from '@/components/products/product-detail-dialogs';
import {
  ProductFilterCard,
  ProductPaginationBar,
} from '@/components/products/product-filter-bar';
import { ProductTableRow } from '@/components/products/product-row';
import {
  EMPTY_STATUS_COUNTS,
  OZON_PRICE_INDEX_FILTER_OPTIONS,
  PRODUCT_FILTERS_STORAGE_KEY,
  getOzonPriceIndexFilterLabel,
  readStoredProductFilters,
  type BatchAction,
  type InlinePriceForm,
  type OzonWarehouse,
  type Product,
  type ProductListResponse,
  type ProductProfitFilter,
  type ProductStatusCounts,
  type ProductStatusFilter,
  type Shop,
  type WarehouseStockMode,
} from '@/components/products/product-types';

function ProductsPageInner() {
  const searchParams = useSearchParams();
  const yandexWorkspace = usePathname() === '/yandex/products';
  const initialShopId = searchParams.get('shopId') || '';

  const [shops, setShops] = useState<Shop[]>([]);
  const [platform, setPlatform] = useState<ShopPlatformFilter>(yandexWorkspace ? 'YANDEX' : '');
  const [shopId, setShopId] = useState(initialShopId);
  const selectedShop = useMemo(() => shops.find((shop) => shop.id === shopId), [shops, shopId]);
  const selectedPlatform = selectedShop?.platform;
  const isOzon = selectedPlatform === 'OZON';
  const isYandex = selectedPlatform === 'YANDEX';
  const productRead = useRef(0);
  const currentShopScope = useRef(shopId);
  currentShopScope.current = shopId;

  const [yandexEditingId, setYandexEditingId] = useState<string | null>(null);
  const [products, setProducts] = useState<Product[]>([]);
  const [total, setTotal] = useState(0);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(0);
  const [loading, setLoading] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [batchPriceOpen, setBatchPriceOpen] = useState(false);
  const [batchStockOpen, setBatchStockOpen] = useState(false);
  const [detailProductId, setDetailProductId] = useState<string | null>(null);
  const [previewProductId, setPreviewProductId] = useState<string | null>(null);
  const [seoOptimizeProductId, setSeoOptimizeProductId] = useState<string | null>(null);
  const [stockSyncOpen, setStockSyncOpen] = useState(false);
  const [warehouses, setWarehouses] = useState<OzonWarehouse[]>([]);
  const [selectedWarehouseId, setSelectedWarehouseId] = useState<number | null>(null);
  const [warehouseStockMode, setWarehouseStockMode] = useState<WarehouseStockMode>('all');
  const [statusFilter, setStatusFilter] = useState<ProductStatusFilter>('current');
  const [anomalyOnly, setAnomalyOnly] = useState(false);
  const [profitFilter, setProfitFilter] = useState<ProductProfitFilter>('all');
  const [ozonPriceIndexFilter, setOzonPriceIndexFilter] = useState<ProductProfitFilter>('all');
  const [statusCounts, setStatusCounts] = useState<ProductStatusCounts>(EMPTY_STATUS_COUNTS);
  const [priceFilterMenuOpen, setPriceFilterMenuOpen] = useState(false);
  const [batchAction, setBatchAction] = useState<BatchAction>('price');
  const [priceMin, setPriceMin] = useState('');
  const [priceMax, setPriceMax] = useState('');
  const [weightMin, setWeightMin] = useState('');
  const [weightMax, setWeightMax] = useState('');
  const [stockMin, setStockMin] = useState('');
  const [stockMax, setStockMax] = useState('');
  const [filtersRestored, setFiltersRestored] = useState(false);
  const [syncingCommissions, setSyncingCommissions] = useState(false);
  const [syncDialogOpen, setSyncDialogOpen] = useState(false);
  const [lastProductSyncAt, setLastProductSyncAt] = useState<string | null>(null);
  const [pageSize, setPageSize] = useState(20);
  const priceFilterMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (yandexWorkspace) { setFiltersRestored(true); return; }
    const stored = readStoredProductFilters();
    if (!initialShopId && stored.shopId) setShopId(stored.shopId);
    if (stored.warehouseId) setSelectedWarehouseId(stored.warehouseId);
    if (stored.warehouseStockMode) setWarehouseStockMode(stored.warehouseStockMode);
    if (stored.statusFilter) setStatusFilter(stored.statusFilter);
    if (stored.profitFilter) setProfitFilter(stored.profitFilter);
    if (stored.ozonPriceIndexFilter) setOzonPriceIndexFilter(stored.ozonPriceIndexFilter);
    if (stored.pageSize) setPageSize(stored.pageSize);
    setPriceMin(stored.priceMin || '');
    setPriceMax(stored.priceMax || '');
    setWeightMin(stored.weightMin || '');
    setWeightMax(stored.weightMax || '');
    setStockMin(stored.stockMin || '');
    setStockMax(stored.stockMax || '');
    setFiltersRestored(true);
  }, []);

  useEffect(() => {
    api.get<Shop[]>('/api/shops').then((res) => {
      if (res.code === 1 && res.data) {
        const scopedShops = yandexWorkspace ? res.data.filter(shop => shop.platform === 'YANDEX') : res.data;
        setShops(scopedShops);
        const requestedShopId = initialShopId || (yandexWorkspace ? '' : readStoredProductFilters().shopId) || '';
        const currentShop = scopedShops.find((shop) => shop.id === requestedShopId);
        if (currentShop) {
          setShopId(currentShop.id);
          setPlatform(currentShop.platform as ShopPlatformFilter);
        } else if (!requestedShopId && scopedShops.length > 0) {
          setShopId(scopedShops[0]!.id);
          setPlatform(scopedShops[0]!.platform as ShopPlatformFilter);
        } else {
          setShopId('');
        }
      }
    });
  }, []);

  useEffect(() => {
    let cancelled = false;
    setWarehouses([]);
    setSelectedWarehouseId(null);
    setWarehouseStockMode('all');
    setSelected(new Set());
    setYandexEditingId(null);
    setProducts([]);
    setTotal(0);
    setLastProductSyncAt(null);
    setStatusCounts(EMPTY_STATUS_COUNTS);
    setBatchPriceOpen(false);
    setBatchStockOpen(false);
    setStockSyncOpen(false);
    setDetailProductId(null);
    setPreviewProductId(null);
    setSyncDialogOpen(false);
    if (isYandex) {
      setProfitFilter('all');
      setOzonPriceIndexFilter('all');
    }
    if (shopId && isOzon) {
      api.get<OzonWarehouse[]>(`/api/products/warehouses/${shopId}`).then((res) => {
        if (cancelled) return;
        if (res.code === 1 && res.data) {
          setWarehouses(res.data);
          setSelectedWarehouseId((current) => {
            if (!current || res.data!.some((warehouse) => warehouse.warehouse_id === current)) {
              return current;
            }
            setWarehouseStockMode('all');
            return null;
          });
        }
      });
    }
    return () => {
      cancelled = true;
    };
  }, [shopId, isYandex, isOzon]);

  useEffect(() => {
    if (yandexWorkspace || !filtersRestored || typeof window === 'undefined') return;
    window.localStorage.setItem(
      PRODUCT_FILTERS_STORAGE_KEY,
      JSON.stringify({
        shopId,
        warehouseId: selectedWarehouseId,
        warehouseStockMode,
        statusFilter,
        profitFilter,
        ozonPriceIndexFilter,
        pageSize,
        priceMin,
        priceMax,
        weightMin,
        weightMax,
        stockMin,
        stockMax,
      }),
    );
  }, [
    yandexWorkspace,
    filtersRestored,
    shopId,
    selectedWarehouseId,
    warehouseStockMode,
    statusFilter,
    profitFilter,
    ozonPriceIndexFilter,
    pageSize,
    priceMin,
    priceMax,
    weightMin,
    weightMax,
    stockMin,
    stockMax,
  ]);

  useEffect(() => {
    if (!priceFilterMenuOpen) return;
    function handlePointerDown(event: MouseEvent) {
      if (priceFilterMenuRef.current?.contains(event.target as Node)) return;
      setPriceFilterMenuOpen(false);
    }
    document.addEventListener('mousedown', handlePointerDown);
    return () => document.removeEventListener('mousedown', handlePointerDown);
  }, [priceFilterMenuOpen]);

  const loadProducts = useCallback(async () => {
    const requestId = ++productRead.current;
    if (!filtersRestored || !shopId || !selectedPlatform) {
      setProducts([]);
      setTotal(0);
      setStatusCounts(EMPTY_STATUS_COUNTS);
      setLastProductSyncAt(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    const params = new URLSearchParams({
      offset: String(page * pageSize),
      limit: String(pageSize),
      statusFilter,
    });
    if (search) params.set('search', search);
    if (selectedWarehouseId) params.set('warehouseId', String(selectedWarehouseId));
    if (priceMin.trim()) params.set('priceMin', priceMin.trim());
    if (priceMax.trim()) params.set('priceMax', priceMax.trim());
    if (weightMin.trim()) params.set('weightMin', weightMin.trim());
    if (weightMax.trim()) params.set('weightMax', weightMax.trim());
    if (stockMin.trim()) params.set('stockMin', stockMin.trim());
    if (stockMax.trim()) params.set('stockMax', stockMax.trim());
    if (warehouseStockMode !== 'all') params.set('warehouseStockMode', warehouseStockMode);
    if (profitFilter !== 'all') params.set('profitFilter', profitFilter);
    if (ozonPriceIndexFilter !== 'all') params.set('ozonPriceIndexFilter', ozonPriceIndexFilter);
    if (anomalyOnly) params.set('anomalyOnly', '1');

    const res = await api.get<ProductListResponse>(`/api/shops/${shopId}/products?${params}`);
    if (requestId !== productRead.current || currentShopScope.current !== shopId) return;
    if (res.code === 1 && res.data) {
      setProducts(res.data.rows);
      setTotal(res.data.total);
      setLastProductSyncAt(res.data.lastSyncAt);
      setStatusCounts(res.data.statusCounts || EMPTY_STATUS_COUNTS);
    }
    setLoading(false);
  }, [
    yandexWorkspace,
    filtersRestored,
    shopId,
    selectedPlatform,
    page,
    pageSize,
    search,
    selectedWarehouseId,
    warehouseStockMode,
    statusFilter,
    anomalyOnly,
    profitFilter,
    ozonPriceIndexFilter,
    priceMin,
    priceMax,
    weightMin,
    weightMax,
    stockMin,
    stockMax,
  ]);

  useEffect(() => {
    loadProducts();
  }, [loadProducts]);

  const handleSearchSubmit = useCallback((value: string) => {
    setPage(0);
    setSearch(value);
  }, []);

  const toggleSelect = useCallback((id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const toggleSelectAll = useCallback(() => {
    setSelected((prev) =>
      prev.size === products.length ? new Set() : new Set(products.map((p) => p.id)),
    );
  }, [products]);

  const handleSavePrice = useCallback(
    async (productId: string, form: InlinePriceForm): Promise<boolean> => {
      if (!form.price.trim()) return false;
      const res = await api.put(`/api/products/${productId}/price`, {
        price: form.price,
        oldPrice: form.oldPrice.trim() || undefined,
        minPrice: form.minPrice.trim() || undefined,
      });
      if (res.code === 1) {
        toast({ title: '价格已更新' });
        loadProducts();
        return true;
      }
      toast({ title: res.msg, variant: 'destructive' });
      return false;
    },
    [loadProducts],
  );

  const handleSaveStock = useCallback(
    async (productId: string, stockValue: string): Promise<boolean> => {
      const val = parseInt(stockValue);
      if (isNaN(val) || val < 0) return false;
      const whId = selectedWarehouseId || warehouses[0]?.warehouse_id;
      const body: { stock: number; warehouseId?: number } = { stock: val };
      if (whId) body.warehouseId = whId;
      const res = await api.put(`/api/products/${productId}/stock`, body);
      if (res.code === 1) {
        toast({ title: '库存已更新' });
        loadProducts();
        return true;
      }
      toast({ title: res.msg, variant: 'destructive' });
      return false;
    },
    [selectedWarehouseId, warehouses, loadProducts],
  );

  const handleArchive = useCallback(
    async (archive: boolean) => {
      if (selected.size === 0) return;
      const res = await api.post('/api/products/archive', {
        productIds: Array.from(selected),
        archive,
      });
      if (res.code === 1) {
        toast({ title: res.msg });
        setSelected(new Set());
        loadProducts();
      } else {
        toast({ title: res.msg, variant: 'destructive' });
      }
    },
    [selected, loadProducts],
  );

  const handleSyncCommissions = useCallback(async () => {
    setSyncingCommissions(true);
    const res = await api.post('/api/products/sync-commissions', {});
    setSyncingCommissions(false);
    if (res.code === 1) {
      toast({ title: res.msg });
      loadProducts();
    } else {
      toast({ title: res.msg, variant: 'destructive' });
    }
  }, [loadProducts]);

  const handleArchiveProduct = useCallback(
    async (productId: string, archive: boolean) => {
      const res = await api.post('/api/products/archive', {
        productIds: [productId],
        archive,
      });
      if (res.code === 1) {
        toast({ title: res.msg });
        setSelected((prev) => {
          const next = new Set(prev);
          next.delete(productId);
          return next;
        });
        loadProducts();
      } else {
        toast({ title: res.msg, variant: 'destructive' });
      }
    },
    [loadProducts],
  );

  const handleSyncProducts = useCallback(() => setSyncDialogOpen(true), []);
  const handleOpenStockSync = useCallback(() => setStockSyncOpen(true), []);
  const handleYandexEditingClose = useCallback(() => setYandexEditingId(null), []);
  const handleClearSelection = useCallback(() => setSelected(new Set()), []);

  const handleStatusTab = useCallback(
    (nextStatus: ProductStatusFilter) => {
      if (nextStatus === statusFilter) return;
      setStatusFilter(nextStatus);
      setPage(0);
      setSelected(new Set());
    },
    [statusFilter],
  );

  const runBatchAction = useCallback(() => {
    if (batchAction === 'price') {
      setBatchPriceOpen(true);
      return;
    }
    if (batchAction === 'stock') {
      setBatchStockOpen(true);
      return;
    }
    void handleArchive(batchAction === 'archive');
  }, [batchAction, handleArchive]);

  const handlePlatformChange = useCallback((next: ShopPlatformFilter) => {
    setPlatform(next);
    setShopId('');
    setPage(0);
    setSelected(new Set());
  }, []);

  const handleShopChange = useCallback((next: string) => {
    setShopId(next);
    setPage(0);
    setSelected(new Set());
    setSelectedWarehouseId(null);
    setWarehouseStockMode('all');
  }, []);

  const handleWarehouseChange = useCallback((nextWarehouseId: number | null) => {
    setSelectedWarehouseId(nextWarehouseId);
    if (!nextWarehouseId) setWarehouseStockMode('all');
    setPage(0);
    setSelected(new Set());
  }, []);

  const handleProfitFilterChange = useCallback((next: ProductProfitFilter) => {
    setProfitFilter(next);
    setPage(0);
    setSelected(new Set());
  }, []);

  const handlePriceIndexFilterChange = useCallback((next: ProductProfitFilter) => {
    setOzonPriceIndexFilter(next);
    setPage(0);
    setSelected(new Set());
  }, []);

  const handleWarehouseStockModeChange = useCallback((next: WarehouseStockMode) => {
    setWarehouseStockMode(next);
    setPage(0);
    setSelected(new Set());
  }, []);

  const handleClearAdvancedFilters = useCallback(() => {
    setWarehouseStockMode('all');
    setProfitFilter('all');
    setOzonPriceIndexFilter('all');
    setPriceMin('');
    setPriceMax('');
    setWeightMin('');
    setWeightMax('');
    setStockMin('');
    setStockMax('');
    setPage(0);
    setSelected(new Set());
  }, []);

  const handleRangeChange = useCallback(
    (
      field: 'priceMin' | 'priceMax' | 'weightMin' | 'weightMax' | 'stockMin' | 'stockMax',
      value: string,
    ) => {
      if (field === 'priceMin') setPriceMin(value);
      else if (field === 'priceMax') setPriceMax(value);
      else if (field === 'weightMin') setWeightMin(value);
      else if (field === 'weightMax') setWeightMax(value);
      else if (field === 'stockMin') setStockMin(value);
      else setStockMax(value);
      setPage(0);
    },
    [],
  );

  const handlePageSizeChange = useCallback((nextSize: number) => {
    setPageSize(nextSize);
    setPage(0);
    setSelected(new Set());
  }, []);

  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const selectedIds = useMemo(() => Array.from(selected), [selected]);
  const selectedProducts = useMemo(
    () => (batchPriceOpen ? products.filter((product) => selected.has(product.id)) : []),
    [batchPriceOpen, products, selected],
  );
  const hasAdvancedFilters =
    warehouseStockMode !== 'all' ||
    profitFilter !== 'all' ||
    ozonPriceIndexFilter !== 'all' ||
    Boolean(priceMin || priceMax || weightMin || weightMax || stockMin || stockMax);
  const selectedShopLabel = selectedShop
    ? `${shopPlatformLabel(selectedShop.platform)} · ${selectedShop.name}`
    : '未选择店铺';
  const priceFilterLabel = getOzonPriceIndexFilterLabel(ozonPriceIndexFilter);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-baseline gap-2.5">
          <h1 className="text-xl font-semibold tracking-tight">商品管理</h1>
          <span className="text-xs text-muted-foreground">查看、编辑价格/库存与批量同步</span>
        </div>
        {selected.size > 0 && isOzon && (
          <Button
            size="sm"
            variant="outline"
            className="h-8 text-xs"
            onClick={async () => {
              const items = selectedProducts
                .map((p) => ({
                  sku: String(p.sku || p.platformProductId || '').replace(/[^\d]/g, ''),
                  offerId: String(p.offerId || ''),
                  title: p.title,
                  shopName: selectedShop?.name || '',
                }))
                .filter((x) => x.sku);
              if (!items.length) { toast({ title: '所选商品缺少数字 Ozon SKU', variant: 'destructive' }); return; }
              const res = await api.post('/api/business-insights/follow-patrol', { items });
              toast({ title: res.code === 1 ? `已将 ${items.length} 个商品加入跟卖巡查` : (res.msg || '加入失败'), variant: res.code === 1 ? 'default' : 'destructive' });
            }}
          >
            加入跟卖巡查（已选 {selected.size}）
          </Button>
        )}
      </div>

      <ProductFilterCard
        shops={shops}
        platform={platform}
        lockedPlatform={yandexWorkspace}
        shopId={shopId}
        isOzon={isOzon}
        isYandex={isYandex}
        warehouses={warehouses}
        selectedWarehouseId={selectedWarehouseId}
        warehouseStockMode={warehouseStockMode}
        search={search}
        products={products}
        selectedIds={selectedIds}
        yandexEditingId={yandexEditingId}
        loading={loading}
        syncingCommissions={syncingCommissions}
        statusFilter={statusFilter}
        statusCounts={statusCounts}
        anomalyOnly={anomalyOnly}
        hasAdvancedFilters={hasAdvancedFilters}
        selectedShopLabel={selectedShopLabel}
        lastProductSyncAt={lastProductSyncAt}
        total={total}
        profitFilter={profitFilter}
        ozonPriceIndexFilter={ozonPriceIndexFilter}
        priceMin={priceMin}
        priceMax={priceMax}
        weightMin={weightMin}
        weightMax={weightMax}
        stockMin={stockMin}
        stockMax={stockMax}
        selectedCount={selected.size}
        batchAction={batchAction}
        onPlatformChange={handlePlatformChange}
        onShopChange={handleShopChange}
        onWarehouseChange={handleWarehouseChange}
        onSearchSubmit={handleSearchSubmit}
        onYandexEditingClose={handleYandexEditingClose}
        onSyncProducts={handleSyncProducts}
        onSyncCommissions={handleSyncCommissions}
        onOpenStockSync={handleOpenStockSync}
        onReload={loadProducts}
        onStatusTab={handleStatusTab}
        onAnomalyOnlyChange={(next) => {
          setAnomalyOnly(next);
          setPage(0);
          setSelected(new Set());
        }}
        onProfitFilterChange={handleProfitFilterChange}
        onPriceIndexFilterChange={handlePriceIndexFilterChange}
        onWarehouseStockModeChange={handleWarehouseStockModeChange}
        onClearAdvancedFilters={handleClearAdvancedFilters}
        onRangeChange={handleRangeChange}
        onBatchActionChange={setBatchAction}
        onRunBatchAction={runBatchAction}
        onClearSelection={handleClearSelection}
      />

      <Card>
        <CardContent className="p-0">
          <Table className="min-w-[1460px] table-fixed text-xs">
            <colgroup>
              <col className="w-[40px]" />
              <col className="w-[375px]" />
              <col className="w-[150px]" />
              <col className="w-[110px]" />
              <col className="w-[160px]" />
              <col className="w-[90px]" />
              <col className="w-[85px]" />
              <col className="w-[180px]" />
              <col className="w-[150px]" />
              <col className="w-[120px]" />
            </colgroup>
            <TableHeader>
              <TableRow>
                <TableHead className="w-10 whitespace-nowrap">
                  <input
                    type="checkbox"
                    checked={selected.size === products.length && products.length > 0}
                    onChange={toggleSelectAll}
                    className="rounded border-gray-300"
                  />
                </TableHead>
                <TableHead className="whitespace-nowrap">商品信息</TableHead>
                <TableHead className="whitespace-nowrap">{isYandex ? '类目' : '类目 / 佣金'}</TableHead>
                <TableHead className="whitespace-nowrap">状态</TableHead>
                <TableHead className="whitespace-nowrap">
                  <div ref={priceFilterMenuRef} className="relative flex items-center justify-center">
                    <Button
                      type="button"
                      size="sm"
                      variant={ozonPriceIndexFilter === 'all' ? 'ghost' : 'secondary'}
                      className="h-7 gap-1 px-2 text-xs font-medium"
                      aria-label="按 Ozon 价格指数筛选"
                      aria-expanded={priceFilterMenuOpen}
                      onClick={() => !isYandex && setPriceFilterMenuOpen((open) => !open)}
                    >
                      价格
                      {ozonPriceIndexFilter !== 'all' && (
                        <span className="max-w-[64px] truncate text-[11px] text-primary">
                          {priceFilterLabel}
                        </span>
                      )}
                      <SlidersHorizontal className="h-3.5 w-3.5 text-muted-foreground" />
                    </Button>
                    {priceFilterMenuOpen && !isYandex && (
                      <div className="absolute left-1/2 top-full z-50 mt-2 w-40 -translate-x-1/2 rounded-lg border border-border bg-white p-1 text-slate-900 shadow-xl ring-1 ring-black/5 dark:bg-slate-950 dark:text-slate-100 dark:ring-white/10">
                        {OZON_PRICE_INDEX_FILTER_OPTIONS.map((option) => {
                          const selectedOption = option.value === ozonPriceIndexFilter;
                          return (
                            <button
                              key={option.value}
                              type="button"
                              className={`flex h-8 w-full items-center justify-between gap-2 rounded-md px-2.5 text-left text-xs hover:bg-muted ${
                                selectedOption ? 'bg-primary/10 text-primary' : 'text-slate-700 dark:text-slate-200'
                              }`}
                              onClick={() => {
                                setOzonPriceIndexFilter(option.value);
                                setPriceFilterMenuOpen(false);
                                setPage(0);
                                setSelected(new Set());
                              }}
                            >
                              <span className="min-w-0 flex-1 truncate">
                                {getOzonPriceIndexFilterLabel(option.value)}
                              </span>
                              {selectedOption && <Check className="h-3.5 w-3.5" />}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </TableHead>
                <TableHead className="whitespace-nowrap text-right">库存</TableHead>
                <TableHead className="whitespace-nowrap text-right">重量</TableHead>
                <TableHead className="whitespace-nowrap">{isYandex ? 'Yandex / 同步' : 'Ozon / 同步'}</TableHead>
                <TableHead className="whitespace-nowrap">时间</TableHead>
                <TableHead className="whitespace-nowrap text-right">操作</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {loading && products.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={10} className="h-48 text-center">
                    <Loader2 className="mx-auto h-6 w-6 animate-spin text-muted-foreground" />
                  </TableCell>
                </TableRow>
              ) : products.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={10} className="h-48 text-center text-muted-foreground">
                    <div className="flex flex-col items-center justify-center gap-2">
                      <Package className="h-10 w-10 opacity-50" />
                      <div>
                        {hasAdvancedFilters || search.trim()
                          ? '没有符合当前筛选条件的商品。请清空筛选后重试。'
                          : !shopId
                            ? '请选择店铺查看商品。'
                            : '暂无商品。请先在店铺管理中执行同步。'}
                      </div>
                    </div>
                  </TableCell>
                </TableRow>
              ) : (
                products.map((p) => (
                  <ProductTableRow
                    key={p.id}
                    product={p}
                    selected={selected.has(p.id)}
                    isYandex={isYandex}
                    hasSelectedWarehouse={Boolean(selectedWarehouseId)}
                    onToggleSelect={toggleSelect}
                    onPreview={setPreviewProductId}
                    onEditDetail={setDetailProductId}
                    onEditYandex={setYandexEditingId}
                    onSavePrice={handleSavePrice}
                    onSaveStock={handleSaveStock}
                    onArchiveProduct={handleArchiveProduct}
                    onSeoOptimize={setSeoOptimizeProductId}
                  />
                ))
              )}
            </TableBody>
          </Table>

          <ProductPaginationBar
            total={total}
            page={page}
            pageSize={pageSize}
            totalPages={totalPages}
            onPageChange={setPage}
            onPageSizeChange={handlePageSizeChange}
          />
        </CardContent>
      </Card>

      {batchPriceOpen && (
        <BatchPriceDialog
          open={batchPriceOpen}
          onOpenChange={setBatchPriceOpen}
          productIds={selectedIds}
          products={selectedProducts}
          onSuccess={() => {
            setSelected(new Set());
            loadProducts();
          }}
        />
      )}
      {batchStockOpen && (
        <BatchStockDialog
          open={batchStockOpen}
          onOpenChange={setBatchStockOpen}
          productIds={selectedIds}
          warehouses={warehouses}
          defaultWarehouseId={selectedWarehouseId}
          onSuccess={() => {
            setSelected(new Set());
            loadProducts();
          }}
        />
      )}
      {detailProductId && (
        <ProductDetailDialog
          productId={detailProductId}
          onClose={() => setDetailProductId(null)}
          onUpdated={loadProducts}
          warehouses={warehouses}
        />
      )}
      <SeoOptimizeDialog
        productId={seoOptimizeProductId}
        onClose={() => setSeoOptimizeProductId(null)}
        onApplied={loadProducts}
      />
      {previewProductId && (
        <ProductPreviewDialog
          productId={previewProductId}
          onClose={() => setPreviewProductId(null)}
          onEdit={(id) => {
            setPreviewProductId(null);
            if (isYandex) setYandexEditingId(id);
            else setDetailProductId(id);
          }}
        />
      )}
      {stockSyncOpen && (
        <StockSyncDialog
          open={stockSyncOpen}
          shopId={shopId}
          warehouses={warehouses}
          onClose={() => setStockSyncOpen(false)}
          onSynced={loadProducts}
        />
      )}
      <OzonSyncActionDialog
        open={syncDialogOpen}
        onOpenChange={setSyncDialogOpen}
        defaultShopId={shopId}
        defaultTypes={['PRODUCT_PULL']}
        title="同步 Ozon 在线商品"
        onQueued={() => {
          loadProducts();
          window.setTimeout(loadProducts, 8000);
        }}
      />
    </div>
  );
}

export default function ProductsPage() {
  return (
    <Suspense
      fallback={
        <div className="p-8 flex justify-center">
          <Loader2 className="h-6 w-6 animate-spin" />
        </div>
      }
    >
      <ProductsPageInner />
    </Suspense>
  );
}
