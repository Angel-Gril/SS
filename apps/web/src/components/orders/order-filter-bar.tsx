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
            <select
              value={searchField}
              onChange={(e) => onSearchFieldChange(e.target.value as OrderSearchField)}
              className="h-9 rounded-md border border-input bg-background px-2 text-sm shrink-0"
              title="搜索范围"
            >
              <option value="all">全字段</option>
              <option value="posting">订单号</option>
              <option value="tracking">物流单号</option>
              <option value="sku">SKU</option>
              <option value="product">产品名</option>
              <option value="purchase">采购单号</option>
            </select>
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
          <select
            value={userColorTagId}
            onChange={(e) => onUserColorTagChange(e.target.value)}
            className="h-8 rounded-md border border-input bg-background px-2.5 text-xs"
            title="按个人标记筛选"
          >
            <option value="">个人标记</option>
            {userColorTags.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>

          <select
            value={serviceTagId}
            onChange={(e) => onServiceTagChange(e.target.value)}
            className="h-8 rounded-md border border-input bg-background px-2.5 text-xs"
            title="按服务标签筛选"
          >
            <option value="">服务标签</option>
            {serviceTags.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>

          <select
            value={shipmentUrgency}
            onChange={(e) => onShipmentUrgencyChange(e.target.value as ShipmentUrgencyFilter)}
            className="h-8 rounded-md border border-input bg-background px-2.5 text-xs"
            title="发货截止"
          >
            <option value="">发货截止</option>
            <option value="overdue">已超时</option>
            <option value="today">今日截止</option>
            <option value="tomorrow">明日截止</option>
            <option value="within3d">3 日内</option>
          </select>

          <select
            value={hasTracking}
            onChange={(e) => onHasTrackingChange(e.target.value as HasTrackingFilter)}
            className="h-8 rounded-md border border-input bg-background px-2.5 text-xs"
            title="物流单号"
          >
            <option value="">物流单号</option>
            <option value="yes">已有单号</option>
            <option value="no">未填单号</option>
          </select>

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
              <select
                value={subStatus}
                onChange={(e) => onSubStatusChange(e.target.value)}
                className="h-9 rounded-md border border-input bg-background px-3 text-sm"
                title="Ozon 子状态"
              >
                <option value="">全部 Ozon 子状态</option>
                <option value="posting_created">订单已创建</option>
                <option value="posting_awaiting_passport_data">待护照信息</option>
                <option value="posting_sent_by_seller">卖家已发货</option>
                <option value="posting_canceled_by_client">买家已取消</option>
              </select>
              <select
                value={purchaseState}
                onChange={(e) => onPurchaseStateChange(e.target.value as PurchaseStateFilter)}
                className="h-9 rounded-md border border-input bg-background px-3 text-sm"
                title="采购单关联状态"
              >
                <option value="">采购关联</option>
                <option value="unlinked">未关联采购单</option>
                <option value="linked">已关联采购单</option>
              </select>
              <Input
                value={shippingMethod}
                onChange={(e) => onShippingMethodChange(e.target.value)}
                className="h-9"
                placeholder="物流方式，如 FBS"
              />
              <select
                value={sort}
                onChange={(e) => onSortChange(e.target.value as OrderSortOption)}
                className="h-9 rounded-md border border-input bg-background px-3 text-sm"
                title="排序"
              >
                <option value="created_desc">下单时间：最新</option>
                <option value="created_asc">下单时间：最早</option>
                <option value="shipment_asc">发货截止：最近</option>
                <option value="shipment_desc">发货截止：最晚</option>
                <option value="amount_desc">订单金额：从高到低</option>
                <option value="amount_asc">订单金额：从低到高</option>
              </select>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Bookmark className="h-4 w-4 text-muted-foreground" />
              <select
                defaultValue=""
                onChange={(e) => {
                  const filter = savedOrderFilters.find((item) => item.id === e.target.value);
                  if (filter) onApplySavedFilter(filter);
                  e.target.value = '';
                }}
                className="h-9 min-w-[160px] rounded-md border border-input bg-background px-3 text-sm"
                title="已保存筛选"
              >
                <option value="">已保存筛选</option>
                {savedOrderFilters.map((filter) => (
                  <option key={filter.id} value={filter.id}>
                    {filter.name}
                  </option>
                ))}
              </select>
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
