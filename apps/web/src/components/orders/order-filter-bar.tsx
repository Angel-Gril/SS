'use client';

import { memo, useEffect, useState } from 'react';
import {
  Bookmark,
  ChevronDown,
  Loader2,
  PackageCheck,
  Palette,
  Printer,
  RotateCcw,
  Save,
  SlidersHorizontal,
  Tag,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { SelectMenu } from '@/components/ui/select-menu';
import { cn } from '@/lib/utils';
import {
  PlatformShopFilter,
  type ShopPlatformFilter,
} from '@/components/shops/platform-shop-filter';
import type {
  HasTrackingFilter,
  OrderSearchField,
  OrderSortOption,
  PurchaseStateFilter,
  SavedOrderFilter,
  ServiceTag,
  ShipmentUrgencyFilter,
  Shop,
  UserColorTag,
} from './order-types';

export interface OrderFilterBarProps {
  shops: Shop[];
  serviceTags: ServiceTag[];
  userColorTags: UserColorTag[];
  savedOrderFilters: SavedOrderFilter[];
  platform: ShopPlatformFilter;
  lockedPlatform?: boolean;
  shopId: string;
  startDate: string;
  endDate: string;
  search: string;
  searchField: OrderSearchField;
  userColorTagId: string;
  serviceTagId: string;
  shipmentUrgency: ShipmentUrgencyFilter;
  hasTracking: HasTrackingFilter;
  subStatus: string;
  purchaseState: PurchaseStateFilter;
  shippingMethod: string;
  sort: OrderSortOption;
  total: number;
  selectedCount: number;
  onPlatformChange: (next: ShopPlatformFilter) => void;
  onShopChange: (next: string) => void;
  onStartDateChange: (next: string) => void;
  onEndDateChange: (next: string) => void;
  onSearchFieldChange: (next: OrderSearchField) => void;
  onSearchSubmit: (value: string) => void;
  onUserColorTagChange: (next: string) => void;
  onServiceTagChange: (next: string) => void;
  onShipmentUrgencyChange: (next: ShipmentUrgencyFilter) => void;
  onHasTrackingChange: (next: HasTrackingFilter) => void;
  onSubStatusChange: (next: string) => void;
  onPurchaseStateChange: (next: PurchaseStateFilter) => void;
  onShippingMethodChange: (next: string) => void;
  onSortChange: (next: OrderSortOption) => void;
  onSaveFilter: (name: string) => void;
  onApplySavedFilter: (filter: SavedOrderFilter) => void;
  onResetFilters: () => void;
  onOpenBatchUserTag: () => void;
  onOpenBatchServiceTag: () => void;
  onBatchShip?: () => void;
  onBatchDownloadLabels?: () => void;
  batchShipping?: boolean;
  batchDownloadingLabels?: boolean;
  onClearSelection: () => void;
}

export const OrderFilterBar = memo(function OrderFilterBar({
  shops,
  serviceTags,
  userColorTags,
  savedOrderFilters,
  platform,
  lockedPlatform,
  shopId,
  startDate,
  endDate,
  search,
  searchField,
  userColorTagId,
  serviceTagId,
  shipmentUrgency,
  hasTracking,
  subStatus,
  purchaseState,
  shippingMethod,
  sort,
  total,
  selectedCount,
  onPlatformChange,
  onShopChange,
  onStartDateChange,
  onEndDateChange,
  onSearchFieldChange,
  onSearchSubmit,
  onUserColorTagChange,
  onServiceTagChange,
  onShipmentUrgencyChange,
  onHasTrackingChange,
  onSubStatusChange,
  onPurchaseStateChange,
  onShippingMethodChange,
  onSortChange,
  onSaveFilter,
  onApplySavedFilter,
  onResetFilters,
  onOpenBatchUserTag,
  onOpenBatchServiceTag,
  onBatchShip,
  onBatchDownloadLabels,
  batchShipping = false,
  batchDownloadingLabels = false,
  onClearSelection,
}: OrderFilterBarProps) {
  // 将高频输入的 draft 状态隔离在筛选条内部，避免敲字触发整张订单表重渲染
  const [searchInput, setSearchInput] = useState(search);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [savedFilterName, setSavedFilterName] = useState('');

  useEffect(() => {
    setSearchInput(search);
  }, [search]);

  function handleSearch(e: React.FormEvent) {
    e.preventDefault();
    onSearchSubmit(searchInput);
  }

  function handleSaveCurrentFilter() {
    onSaveFilter(savedFilterName);
    setSavedFilterName('');
  }

  return (
    <Card>
      <CardContent className="p-4 space-y-3">
        <div className="flex items-center gap-2.5 flex-wrap">
          <PlatformShopFilter
            shops={shops}
            platform={platform}
            lockedPlatform={lockedPlatform}
            shopId={shopId}
            onPlatformChange={onPlatformChange}
            onShopChange={onShopChange}
          />

          <div className="flex items-center gap-1.5">
            <Input
              type="date"
              value={startDate}
              onChange={(e) => onStartDateChange(e.target.value)}
              className="h-9 w-[138px]"
              title="开始日期"
            />
            <span className="text-muted-foreground text-xs">至</span>
            <Input
              type="date"
              value={endDate}
              onChange={(e) => onEndDateChange(e.target.value)}
              className="h-9 w-[138px]"
              title="结束日期"
            />
          </div>

          <form onSubmit={handleSearch} className="flex items-center gap-1.5 flex-1 min-w-[260px] max-w-lg">
            <SelectMenu
              value={searchField}
              onChange={(val) => onSearchFieldChange(val as OrderSearchField)}
              className="w-[104px] shrink-0"
              ariaLabel="搜索范围"
              options={[
                { value: 'all', label: '全字段' },
                { value: 'posting', label: '订单号' },
                { value: 'tracking', label: '物流单号' },
                { value: 'sku', label: 'SKU' },
                { value: 'product', label: '产品名' },
                { value: 'purchase', label: '采购单号' },
              ]}
            />
            <Input
              placeholder={
                searchField === 'sku'
                  ? '输入 SKU'
                  : searchField === 'product'
                    ? '输入产品名关键词'
                    : searchField === 'tracking'
                      ? '输入物流单号'
                      : searchField === 'purchase'
                        ? '输入采购单号'
                        : searchField === 'posting'
                          ? '输入订单号'
                          : '搜索订单号 / 物流单号 / SKU / 产品 / 采购单号'
              }
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              className="h-9"
            />
            <Button type="submit" size="sm" variant="outline" className="shrink-0">
              搜索
            </Button>
          </form>
        </div>

        <div className="flex items-center gap-2 flex-wrap border-t border-border/60 pt-2.5">
          <SelectMenu
            value={userColorTagId}
            onChange={onUserColorTagChange}
            compact
            className="min-w-[108px]"
            ariaLabel="按个人标记筛选"
            options={[
              { value: '', label: '个人标记' },
              ...userColorTags.map((t) => ({ value: t.id, label: t.name })),
            ]}
          />

          <SelectMenu
            value={serviceTagId}
            onChange={onServiceTagChange}
            compact
            className="min-w-[108px]"
            ariaLabel="按服务标签筛选"
            options={[
              { value: '', label: '服务标签' },
              ...serviceTags.map((t) => ({ value: t.id, label: t.name })),
            ]}
          />

          <SelectMenu
            value={shipmentUrgency}
            onChange={(val) => onShipmentUrgencyChange(val as ShipmentUrgencyFilter)}
            compact
            className="min-w-[108px]"
            ariaLabel="发货截止"
            options={[
              { value: '', label: '发货截止' },
              { value: 'overdue', label: '已超时' },
              { value: 'today', label: '今日截止' },
              { value: 'tomorrow', label: '明日截止' },
              { value: 'within3d', label: '3 日内' },
            ]}
          />

          <SelectMenu
            value={hasTracking}
            onChange={(val) => onHasTrackingChange(val as HasTrackingFilter)}
            compact
            className="min-w-[108px]"
            ariaLabel="物流单号"
            options={[
              { value: '', label: '物流单号' },
              { value: 'yes', label: '已有单号' },
              { value: 'no', label: '未填单号' },
            ]}
          />

          <Button
            type="button"
            size="sm"
            variant={advancedOpen ? 'secondary' : 'outline'}
            onClick={() => setAdvancedOpen((value) => !value)}
            aria-expanded={advancedOpen}
            className="h-8 text-xs"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            高级筛选
            <ChevronDown className={cn('h-3.5 w-3.5 transition-transform', advancedOpen && 'rotate-180')} />
          </Button>

          <span className="ml-auto text-xs text-muted-foreground tabular-nums">共 {total} 条</span>
        </div>

        {advancedOpen && (
          <div className="border-t pt-3 space-y-3">
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
              <SelectMenu
                value={subStatus}
                onChange={onSubStatusChange}
                className="w-full"
                ariaLabel="Ozon 子状态"
                options={[
                  { value: '', label: '全部 Ozon 子状态' },
                  { value: 'posting_created', label: '订单已创建' },
                  { value: 'posting_awaiting_passport_data', label: '待护照信息' },
                  { value: 'posting_sent_by_seller', label: '卖家已发货' },
                  { value: 'posting_canceled_by_client', label: '买家已取消' },
                ]}
              />
              <SelectMenu
                value={purchaseState}
                onChange={(val) => onPurchaseStateChange(val as PurchaseStateFilter)}
                className="w-full"
                ariaLabel="采购单关联状态"
                options={[
                  { value: '', label: '采购关联' },
                  { value: 'unlinked', label: '未关联采购单' },
                  { value: 'linked', label: '已关联采购单' },
                ]}
              />
              <Input
                value={shippingMethod}
                onChange={(e) => onShippingMethodChange(e.target.value)}
                className="h-9"
                placeholder="物流方式，如 FBS"
              />
              <SelectMenu
                value={sort}
                onChange={(val) => onSortChange(val as OrderSortOption)}
                className="w-full"
                ariaLabel="排序"
                options={[
                  { value: 'created_desc', label: '下单时间：最新' },
                  { value: 'created_asc', label: '下单时间：最早' },
                  { value: 'shipment_asc', label: '发货截止：最近' },
                  { value: 'shipment_desc', label: '发货截止：最晚' },
                  { value: 'amount_desc', label: '订单金额：从高到低' },
                  { value: 'amount_asc', label: '订单金额：从低到高' },
                ]}
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Bookmark className="h-4 w-4 text-muted-foreground" />
              <SelectMenu
                value=""
                onChange={(val) => {
                  const filter = savedOrderFilters.find((item) => item.id === val);
                  if (filter) onApplySavedFilter(filter);
                }}
                className="min-w-[160px]"
                ariaLabel="已保存筛选"
                placeholder="已保存筛选"
                options={[
                  { value: '', label: '已保存筛选' },
                  ...savedOrderFilters.map((filter) => ({ value: filter.id, label: filter.name })),
                ]}
              />
              <Input
                value={savedFilterName}
                onChange={(e) => setSavedFilterName(e.target.value)}
                className="h-9 w-[180px]"
                placeholder="筛选方案名称"
                maxLength={40}
              />
              <Button type="button" size="sm" variant="outline" onClick={handleSaveCurrentFilter}>
                <Save className="h-3.5 w-3.5" />
                保存筛选
              </Button>
              <Button type="button" size="sm" variant="ghost" onClick={onResetFilters}>
                <RotateCcw className="h-3.5 w-3.5" />
                重置
              </Button>
              <span className="text-xs text-muted-foreground">
                平台订单状态与 ERP 履约阶段分开筛选；未接入仓储时不会推断入库或出库。
              </span>
            </div>
          </div>
        )}

        {selectedCount > 0 && (
          <div className="flex flex-wrap items-center gap-2 p-2 bg-muted/50 rounded-md">
            <span className="text-sm text-muted-foreground mr-1">已选 {selectedCount} 项</span>
            {onBatchShip && (
              <Button size="sm" variant="default" onClick={onBatchShip} disabled={batchShipping}>
                {batchShipping ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <PackageCheck className="h-3.5 w-3.5" />}
                批量确认备货
              </Button>
            )}
            {onBatchDownloadLabels && (
              <Button size="sm" variant="outline" onClick={onBatchDownloadLabels} disabled={batchDownloadingLabels}>
                {batchDownloadingLabels ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Printer className="h-3.5 w-3.5" />}
                合并下载面单 PDF
              </Button>
            )}
            <Button size="sm" variant="outline" onClick={onOpenBatchUserTag}>
              <Palette className="h-3.5 w-3.5" />
              批量个人标记
            </Button>
            <Button size="sm" variant="outline" onClick={onOpenBatchServiceTag}>
              <Tag className="h-3.5 w-3.5" />
              批量服务标签
            </Button>
            <Button size="sm" variant="ghost" onClick={onClearSelection}>
              取消选择
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
});
