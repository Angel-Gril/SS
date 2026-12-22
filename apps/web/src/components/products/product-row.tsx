'use client';

import { memo, useState } from 'react';
import { Archive, Check, ExternalLink, Pencil, Sparkles, X } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { TableCell, TableRow } from '@/components/ui/table';
import { toast } from '@/components/ui/use-toast';
import {
  OzonPriceIndexBadge,
  ProductImage,
  ProfitBadge,
  StatusBadge,
} from './product-badges';
import {
  formatCompactMoney,
  formatDateTime,
  getDisplaySku,
  getOzonProductUrl,
  isProductMutable,
  toFiniteNumber,
  type InlinePriceForm,
  type Product,
} from './product-types';

export interface ProductTableRowProps {
  product: Product;
  selected: boolean;
  isYandex: boolean;
  hasSelectedWarehouse: boolean;
  onToggleSelect: (productId: string) => void;
  onPreview: (productId: string) => void;
  onEditDetail: (productId: string) => void;
  onEditYandex: (productId: string) => void;
  onSavePrice: (productId: string, form: InlinePriceForm) => Promise<boolean>;
  onSaveStock: (productId: string, stockValue: string) => Promise<boolean>;
  onArchiveProduct: (productId: string, archive: boolean) => void;
  onSeoOptimize?: (productId: string) => void;
}

export const ProductTableRow = memo(function ProductTableRow({
  product: p,
  selected,
  isYandex,
  hasSelectedWarehouse,
  onToggleSelect,
  onPreview,
  onEditDetail,
  onEditYandex,
  onSavePrice,
  onSaveStock,
  onArchiveProduct,
  onSeoOptimize,
}: ProductTableRowProps) {
  // 行内改价与改库存状态完全隔离在单行内部，避免编辑输入导致整张商品表重渲染
  const [editingPrice, setEditingPrice] = useState(false);
  const [priceForm, setPriceForm] = useState<InlinePriceForm>({
    price: '',
    oldPrice: '',
    minPrice: '',
  });
  const [editingStock, setEditingStock] = useState(false);
  const [stockValue, setStockValue] = useState('');

  const mutable = isProductMutable(p);
  const displaySku = isYandex ? p.sku || p.offerId : getDisplaySku(p);
  const ozonProductUrl = isYandex ? null : getOzonProductUrl(p);
  const priceNumber = toFiniteNumber(p.price);
  const commissionRate = toFiniteNumber(p.commissionRate);
  const commissionAmount =
    priceNumber != null && commissionRate != null ? (priceNumber * commissionRate) / 100 : null;
  const salePrice = formatCompactMoney(p.price, p.currency);
  const oldPrice = formatCompactMoney(p.oldPrice, p.currency);
  const minPrice = formatCompactMoney(p.minPrice, p.currency);
  const promoPrice = formatCompactMoney(p.marketingPrice ?? p.price, p.currency, {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  });
  const buyerPrice = formatCompactMoney(p.buyerPriceCny, 'CNY');
  const competitorPrice = formatCompactMoney(
    p.competitorMinPrice,
    p.competitorCurrency || p.currency,
  );
  const isArchived = String(p.visibility || '').toUpperCase() === 'ARCHIVED';

  function beginEditPrice() {
    if (isYandex) {
      onEditYandex(p.id);
      return;
    }
    if (!mutable) {
      toast({ title: '商品不可操作，请先同步并确认仍在售', variant: 'destructive' });
      return;
    }
    setPriceForm({
      price: p.price || '',
      oldPrice: p.oldPrice || '',
      minPrice: p.minPrice || '',
    });
    setEditingPrice(true);
  }

  async function commitPrice() {
    const ok = await onSavePrice(p.id, priceForm);
    if (ok) setEditingPrice(false);
  }

  function beginEditStock() {
    if (isYandex) {
      onEditYandex(p.id);
      return;
    }
    if (!mutable) {
      toast({ title: '商品不可操作，请先同步并确认仍在售', variant: 'destructive' });
      return;
    }
    setStockValue(String(p.warehouseStock ?? p.stock));
    setEditingStock(true);
  }

  async function commitStock() {
    const ok = await onSaveStock(p.id, stockValue);
    if (ok) setEditingStock(false);
  }

  return (
    <TableRow className={selected ? 'bg-muted/30' : ''}>
      <TableCell className="px-3 py-2">
        <input
          type="checkbox"
          checked={selected}
          onChange={() => onToggleSelect(p.id)}
          className="rounded border-gray-300"
        />
      </TableCell>
      <TableCell className="min-w-0 px-3 py-2">
        <div className="flex min-w-0 items-start gap-3">
          <button type="button" onClick={() => onPreview(p.id)} className="shrink-0">
            <ProductImage src={p.images?.[0]} />
          </button>
          <div className="min-w-0 flex-1 space-y-1">
            {ozonProductUrl ? (
              <a
                href={ozonProductUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="block truncate text-sm font-medium leading-5 text-foreground hover:text-primary hover:underline"
                title={p.title}
              >
                {p.title}
              </a>
            ) : (
              <button
                type="button"
                className="block max-w-full truncate text-left text-sm font-medium leading-5 hover:text-primary hover:underline"
                onClick={() => onPreview(p.id)}
                title={p.title}
              >
                {p.title}
              </button>
            )}
            <div className="flex min-w-0 items-center gap-x-2 overflow-hidden font-mono text-[11px] text-muted-foreground">
              {displaySku ? <span>SKU {displaySku}</span> : <span>SKU 待生成</span>}
              {p.offerId && <span className="min-w-0 truncate">Offer {p.offerId}</span>}
            </div>
          </div>
        </div>
      </TableCell>
      <TableCell className="px-3 py-2 align-top">
        <div className="space-y-1 text-[11px] leading-5">
          {(p.categoryLabel || p.categoryId) && (
            <div className="truncate text-muted-foreground" title={p.categoryLabel || p.categoryId || undefined}>
              {p.categoryLabel || `类目 ${p.categoryId}${p.categoryTypeId ? ` / ${p.categoryTypeId}` : ''}`}
            </div>
          )}
          {commissionRate != null && (
            <div className="font-medium tabular-nums whitespace-nowrap">
              rFBS {commissionRate.toLocaleString('en-US', { maximumFractionDigits: 2 })}%
            </div>
          )}
          {commissionAmount != null && (
            <div className="text-muted-foreground tabular-nums whitespace-nowrap">
              佣金 {p.currency || 'CNY'} {commissionAmount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </div>
          )}
          {!p.categoryId && commissionRate == null && (
            <div className="text-muted-foreground">{isYandex ? '未提供类目' : '待同步类目/佣金'}</div>
          )}
        </div>
      </TableCell>
      <TableCell className="px-3 py-2 align-top">
        {isYandex ? (
          <Badge variant="secondary">{p.platformStatusName || p.status || '待同步'}</Badge>
        ) : (
          <div className="space-y-1">
            <StatusBadge
              status={p.status}
              visibility={p.visibility}
              syncStatus={p.syncStatus}
              ozonStatusName={p.ozonStatusName}
              ozonStatusDescription={p.ozonStatusDescription}
              ozonModerateStatus={p.ozonModerateStatus}
              ozonStatusTone={p.ozonStatusTone}
            />
            {Array.isArray(p.ozonErrors) && p.ozonErrors.length > 0 && (
              <div className="flex flex-wrap gap-1">
                {p.ozonErrors.slice(0, 2).map((err, idx) => (
                  <Badge
                    key={`${err.code}-${idx}`}
                    variant="destructive"
                    className="px-1.5 py-0 text-[10px] font-normal"
                    title={`${err.code}: ${err.description || err.label}`}
                  >
                    {err.label}
                  </Badge>
                ))}
              </div>
            )}
          </div>
        )}
      </TableCell>
      <TableCell className="px-3 py-2 align-top">
        {editingPrice ? (
          <div className="space-y-1.5">
            <div className="grid grid-cols-[42px_1fr] items-center gap-1">
              <span className="text-[10px] text-muted-foreground">售价</span>
              <Input
                className="h-7 text-xs"
                value={priceForm.price}
                onChange={(e) => setPriceForm((form) => ({ ...form, price: e.target.value }))}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void commitPrice();
                  if (e.key === 'Escape') setEditingPrice(false);
                }}
                autoFocus
              />
            </div>
            <div className="grid grid-cols-[42px_1fr] items-center gap-1">
              <span className="text-[10px] text-muted-foreground">划线</span>
              <Input
                className="h-7 text-xs"
                value={priceForm.oldPrice}
                onChange={(e) => setPriceForm((form) => ({ ...form, oldPrice: e.target.value }))}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void commitPrice();
                  if (e.key === 'Escape') setEditingPrice(false);
                }}
              />
            </div>
            <div className="grid grid-cols-[42px_1fr] items-center gap-1">
              <span className="text-[10px] text-muted-foreground">最低</span>
              <Input
                className="h-7 text-xs"
                value={priceForm.minPrice}
                onChange={(e) => setPriceForm((form) => ({ ...form, minPrice: e.target.value }))}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void commitPrice();
                  if (e.key === 'Escape') setEditingPrice(false);
                }}
              />
            </div>
            <div className="flex items-center justify-end gap-1">
              <Button size="sm" variant="ghost" className="h-7 w-7 p-0" onClick={() => void commitPrice()}>
                <Check className="h-3 w-3 text-emerald-600" />
              </Button>
              <Button size="sm" variant="ghost" className="h-7 w-7 p-0" onClick={() => setEditingPrice(false)}>
                <X className="h-3 w-3" />
              </Button>
            </div>
          </div>
        ) : (
          <div className={`group flex items-center justify-between gap-2 ${mutable ? '' : 'opacity-60'}`}>
            <button
              type="button"
              className={`min-w-0 flex-1 space-y-1 text-left leading-4 ${mutable ? 'cursor-pointer' : 'cursor-not-allowed'}`}
              onClick={beginEditPrice}
            >
              <div className="flex items-baseline gap-1 whitespace-nowrap">
                <span className="text-muted-foreground">销售价:</span>
                <span className="tabular-nums font-semibold text-foreground">{salePrice || '-'}</span>
              </div>
              <div className="flex items-baseline gap-1 whitespace-nowrap">
                <span className="text-muted-foreground">划线价:</span>
                <span className="tabular-nums text-muted-foreground line-through decoration-muted-foreground/70">
                  {oldPrice || '未设置'}
                </span>
              </div>
              {!isYandex && (
                <div className="flex items-baseline gap-1 whitespace-nowrap">
                  <span className="text-muted-foreground">最低价:</span>
                  <span className="tabular-nums text-muted-foreground">{minPrice || '未设置'}</span>
                </div>
              )}
              {!isYandex && (
                <div className="flex items-baseline gap-1 whitespace-nowrap">
                  <span className="text-muted-foreground">促销后:</span>
                  <span className="tabular-nums font-medium text-rose-500">{promoPrice || '-'}</span>
                </div>
              )}
              {buyerPrice && (
                <div className="flex items-baseline gap-1 whitespace-nowrap text-[10px] text-amber-600">
                  <span>买手价格:</span>
                  <span className="tabular-nums">{buyerPrice}</span>
                </div>
              )}
              {p.profitTier && p.profitTier !== 'unknown' && (
                <ProfitBadge tier={p.profitTier} marginPct={p.profitMarginPct} />
              )}
              {p.ozonPriceIndexTier && p.ozonPriceIndexTier !== 'unknown' && (
                <OzonPriceIndexBadge tier={p.ozonPriceIndexTier} competitorPrice={competitorPrice} />
              )}
            </button>
            <Button
              size="sm"
              variant="ghost"
              className="h-7 w-7 shrink-0 p-0 text-muted-foreground hover:bg-muted hover:text-foreground"
              disabled={!mutable}
              title="修改价格"
              onClick={beginEditPrice}
            >
              <Pencil className="h-3.5 w-3.5" />
            </Button>
          </div>
        )}
      </TableCell>
      <TableCell className="px-3 py-2 text-right align-top">
        {editingStock ? (
          <div className="flex items-center gap-1 justify-end">
            <Input
              type="number"
              className="w-20 h-7 text-xs"
              value={stockValue}
              onChange={(e) => setStockValue(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void commitStock();
                if (e.key === 'Escape') setEditingStock(false);
              }}
              autoFocus
            />
            <Button size="sm" variant="ghost" className="h-7 w-7 p-0" onClick={() => void commitStock()}>
              <Check className="h-3 w-3 text-emerald-600" />
            </Button>
            <Button size="sm" variant="ghost" className="h-7 w-7 p-0" onClick={() => setEditingStock(false)}>
              <X className="h-3 w-3" />
            </Button>
          </div>
        ) : (
          <div
            className={`group inline-flex items-center gap-1 ${mutable ? 'cursor-pointer' : 'cursor-not-allowed opacity-60'}`}
            onClick={beginEditStock}
          >
            <span className={`tabular-nums font-medium ${(p.warehouseStock ?? p.stock) <= 0 ? 'text-destructive' : ''}`}>
              {isYandex && p.platformStockKnown === false ? '—' : p.warehouseStock ?? p.stock}
            </span>
            <Pencil className="h-3 w-3 opacity-0 group-hover:opacity-50" />
          </div>
        )}
      </TableCell>
      <TableCell className="whitespace-nowrap px-3 py-2 text-right align-top tabular-nums">
        <div>{p.weight != null ? `${p.weight} g` : '-'}</div>
        <div className="text-[11px] text-muted-foreground">
          {hasSelectedWarehouse ? '当前仓' : '总库存'}
        </div>
      </TableCell>
      <TableCell className="px-3 py-2 align-top text-[11px] text-muted-foreground">
        <div className="truncate font-mono" title={p.platformProductId || undefined}>
          PID {p.platformProductId || '-'}
        </div>
        <div className="truncate" title={p.offerId || undefined}>
          Offer {p.offerId || '-'}
        </div>
        <div>同步 {formatDateTime(p.platformSyncedAt || p.lastOzonSyncAt)}</div>
      </TableCell>
      <TableCell className="whitespace-nowrap px-3 py-2 align-top text-xs text-muted-foreground">
        <div>创建 {formatDateTime(p.ozonCreatedAt || p.createdAt)}</div>
        <div>更新 {formatDateTime(p.ozonUpdatedAt || p.updatedAt)}</div>
      </TableCell>
      <TableCell className="px-3 py-2 text-right align-top">
        <div className="flex items-center justify-end gap-1.5">
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="h-7 px-2 text-muted-foreground hover:bg-muted hover:text-foreground"
            onClick={() => (isYandex ? onEditYandex(p.id) : onEditDetail(p.id))}
          >
            <Pencil className="h-3 w-3" />
            编辑
          </Button>
          {ozonProductUrl && (
            <a
              href={ozonProductUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-7 w-7 items-center justify-center rounded-md border text-muted-foreground transition-colors hover:border-primary/40 hover:bg-primary/5 hover:text-primary"
              title="打开 Ozon 商品页"
            >
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          )}
          {!isYandex && onSeoOptimize && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-7 px-2"
              disabled={!p.platformProductId}
              title="按类目 7 天真词库优化标题与 23171 #Хештеги"
              onClick={() => onSeoOptimize(p.id)}
            >
              <Sparkles className="h-3 w-3" />
              真词
            </Button>
          )}
          {!isYandex && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-7 px-2"
              disabled={!p.platformProductId}
              title={isArchived ? '恢复到 Ozon 在售列表' : '快捷归档到 Ozon'}
              onClick={() => onArchiveProduct(p.id, !isArchived)}
            >
              <Archive className="h-3 w-3" />
              {isArchived ? '恢复' : '归档'}
            </Button>
          )}
        </div>
      </TableCell>
    </TableRow>
  );
});
