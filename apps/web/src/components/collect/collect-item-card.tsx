'use client';

import { memo, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Droplets,
  Edit2,
  ExternalLink,
  Image as ImageIcon,
  Layers,
  Save,
  ShoppingCart,
  Trash2,
  Upload,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { formatVariantAttrs } from '@/lib/ozon-attr-names';
import { formatDate } from '@/lib/utils';
import {
  collectedVideoCount,
  hasCjkText,
  hasCollectedDescription,
  hasCollectedRichContent,
  type CollectedItem,
} from './collect-types';

interface CollectItemCardProps {
  item: CollectedItem;
  selected: boolean;
  selectedVariantSkus: string[];
  variantPriceOverrides: Record<string, string>;
  onToggleSelect: (id: string) => void;
  onSavePrice: (id: string, priceInput: string) => Promise<boolean>;
  onOpenEditItem: (item: CollectedItem) => void;
  onOpenEditImages: (item: CollectedItem) => void;
  onSingleWatermark?: (item: CollectedItem) => void;
  onSingleClone?: (item: CollectedItem) => void;
  onSinglePublish?: (item: CollectedItem) => void;
  onDelete: (id: string) => void;
  onToggleVariantSelect: (itemId: string, sku: string | undefined, checked: boolean) => void;
  onToggleAllVariants: (item: CollectedItem, checked: boolean) => void;
  onBatchDeleteVariants: (item: CollectedItem) => void;
  onDeleteVariant: (itemId: string, sku?: string) => void;
  onVariantPriceChange: (itemId: string, variantKey: string, val: string) => void;
}

export const CollectItemCard = memo(function CollectItemCard({
  item,
  selected,
  selectedVariantSkus,
  variantPriceOverrides,
  onToggleSelect,
  onSavePrice,
  onOpenEditItem,
  onOpenEditImages,
  onSingleWatermark,
  onSingleClone,
  onSinglePublish,
  onDelete,
  onToggleVariantSelect,
  onToggleAllVariants,
  onBatchDeleteVariants,
  onDeleteVariant,
  onVariantPriceChange,
}: CollectItemCardProps) {
  const [editingPrice, setEditingPrice] = useState(false);
  const [priceInput, setPriceInput] = useState('');
  const [imgBroken, setImgBroken] = useState(false);
  const [variantsExpanded, setVariantsExpanded] = useState(false);

  const selectableSkus = (item.variants || [])
    .map((v) => v.sku)
    .filter((sku): sku is string => !!sku);
  const allVariantsSelected = selectableSkus.length > 0 && selectedVariantSkus.length === selectableSkus.length;

  async function commitPrice() {
    const ok = await onSavePrice(item.id, priceInput);
    if (ok) setEditingPrice(false);
  }

  return (
    <div
      className={`relative rounded-lg border p-3 sm:p-4 transition-colors ${selected ? 'border-primary/50 bg-primary/5' : 'hover:bg-muted/30'}`}
    >
      <div className="flex gap-3 sm:gap-4">
        <div className="flex items-start pt-1">
          <input
            type="checkbox"
            checked={selected}
            onChange={() => onToggleSelect(item.id)}
            className="h-4 w-4 rounded"
          />
        </div>

        <div className="shrink-0">
          {item.images && item.images.length > 0 && !imgBroken ? (
            <img
              src={item.images[0]}
              alt=""
              className="h-20 w-20 rounded-md border object-cover cursor-pointer hover:opacity-80 transition-opacity"
              onClick={() => window.open(item.images![0], '_blank')}
              onError={() => setImgBroken(true)}
            />
          ) : (
            <div className="h-20 w-20 rounded-md border bg-muted flex items-center justify-center" title="图片暂时无法加载">
              <ShoppingCart className="h-6 w-6 opacity-30" />
            </div>
          )}
        </div>

        <div className="flex-1 min-w-0 flex flex-col sm:flex-row sm:gap-4">
          <div className="flex-1 min-w-0 space-y-1">
            <div className="flex items-start gap-2">
              {item.sourceUrl ? (
                <a
                  href={item.sourceUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-sm font-medium line-clamp-2 hover:text-primary hover:underline transition-colors"
                >
                  {item.title}
                  <ExternalLink className="h-3 w-3 inline ml-1 opacity-50" />
                </a>
              ) : (
                <p className="text-sm font-medium line-clamp-2">{item.title}</p>
              )}
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              {item.sku && (
                <span className="font-mono text-xs text-muted-foreground bg-muted px-1.5 py-0.5 rounded">
                  SKU: {item.sku}
                </span>
              )}
              {item.sourceProductId && item.sourceProductId !== item.sku && (
                <span className="font-mono text-xs text-muted-foreground bg-muted px-1.5 py-0.5 rounded">
                  源ID: {item.sourceProductId}
                </span>
              )}
              {item.sourcePlatform && (
                <Badge variant="outline" className="text-xs font-normal">{item.sourcePlatform}</Badge>
              )}
              {(item.metadata?.titleNeedsReview || hasCjkText(item.metadata?.publishTitleRu || item.title)) && (
                <Badge variant="destructive" className="text-xs font-normal">上架标题需检查</Badge>
              )}
              {item.variants && item.variants.length > 0 && (
                <button
                  type="button"
                  onClick={() => setVariantsExpanded((v) => !v)}
                  className="inline-flex items-center gap-1 text-xs px-1.5 py-0.5 rounded border border-primary/30 text-primary bg-primary/5 hover:bg-primary/10 transition-colors"
                  title={item.modelId ? `model_id: ${item.modelId}` : '多变体商品'}
                >
                  <Layers className="h-3 w-3" />
                  {item.variants.length} 个变体
                  {variantsExpanded ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
                </button>
              )}
            </div>
            <p className="text-xs text-muted-foreground">{formatDate(item.createdAt)}</p>
          </div>

          <div className="flex items-center gap-3 mt-2 sm:mt-0 sm:flex-col sm:items-end sm:justify-between sm:min-w-[140px]">
            <div className="flex items-center gap-2">
              <Badge variant={item.status === 'collected' ? 'warning' : item.status === 'listed' ? 'success' : 'secondary'}>
                {item.status === 'collected' ? '已采集' : item.status === 'listed' ? '已上架' : item.status}
              </Badge>
              {item.metadata?.watermarkApplied && (
                <Badge variant="outline" className="text-xs border-blue-300 text-blue-600">水印</Badge>
              )}
              {item.metadata?.ozonAttributes && (
                <Badge variant="outline" className="text-xs border-emerald-200 bg-emerald-50/70 text-emerald-700">属性完整</Badge>
              )}
              {hasCollectedDescription(item) && (
                <Badge variant="outline" className="text-xs border-sky-200 bg-sky-50/70 text-sky-700">简介</Badge>
              )}
              {hasCollectedRichContent(item) && (
                <Badge variant="outline" className="text-xs border-primary/30 bg-primary/5 text-primary">富内容</Badge>
              )}
              {collectedVideoCount(item) > 0 && (
                <Badge variant="outline" className="text-xs border-rose-300 text-rose-700">
                  视频 {collectedVideoCount(item)}
                </Badge>
              )}
            </div>
            <div>
              {editingPrice ? (
                <div className="flex items-center gap-1">
                  <Input
                    value={priceInput}
                    onChange={(e) => setPriceInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') commitPrice();
                      if (e.key === 'Escape') setEditingPrice(false);
                    }}
                    className="h-7 w-20 text-xs"
                    type="number"
                    autoFocus
                  />
                  <Button size="icon" variant="ghost" className="h-6 w-6" onClick={commitPrice}>
                    <Save className="h-3 w-3" />
                  </Button>
                </div>
              ) : (
                <span
                  className="text-sm font-semibold tabular-nums cursor-pointer hover:text-primary transition-colors"
                  onClick={() => {
                    setPriceInput(item.purchasePrice || '');
                    setEditingPrice(true);
                  }}
                  title={
                    item.priceNeedsReview
                      ? `待核价：原始 ${item.originalCurrency || '?'} ${item.originalPrice || '?'}（按汇率 ${item.exchangeRateUsed || '?'} 估算 CNY）`
                      : item.originalCurrency && item.originalCurrency !== 'CNY'
                        ? `原始 ${item.originalCurrency} ${item.originalPrice}（按汇率 ${item.exchangeRateUsed || '?'} 换算）`
                        : item.currency && item.currency !== 'CNY'
                          ? `数据库 currency=${item.currency}（异常，应为 CNY）`
                          : undefined
                  }
                >
                  {item.purchasePrice ? (
                    <>
                      RMB {item.purchasePrice}
                      {item.priceNeedsReview && (
                        <span className="ml-1 text-[10px] px-1 rounded bg-amber-100 text-amber-700">待核价</span>
                      )}
                      {item.originalCurrency && item.originalCurrency !== 'CNY' && !item.priceNeedsReview && (
                        <span className="ml-1 text-[10px] text-muted-foreground">
                          ({item.originalCurrency} {item.originalPrice})
                        </span>
                      )}
                      {item.currency && item.currency !== 'CNY' && (
                        <span className="ml-1 text-[10px] text-destructive">⚠{item.currency}</span>
                      )}
                    </>
                  ) : '-'}
                  <Edit2 className="h-3 w-3 inline ml-1 opacity-40" />
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center justify-end gap-1 ml-auto sm:ml-0">
              {onSingleWatermark && (
                <Button size="sm" variant="outline" className="h-7 px-2 text-xs gap-1" onClick={() => onSingleWatermark(item)} title="单独为该商品图片添加水印">
                  <Droplets className="h-3 w-3" />
                  加水印
                </Button>
              )}
              {onSingleClone && (
                <Button size="sm" variant="outline" className="h-7 px-2 text-xs" onClick={() => onSingleClone(item)} title="进入精细改款工作台">
                  改款
                </Button>
              )}
              {onSinglePublish && (
                <Button size="sm" className="h-7 px-2 text-xs gap-1" onClick={() => onSinglePublish(item)} title="直接上架该商品到 Ozon">
                  <Upload className="h-3 w-3" />
                  直接上架
                </Button>
              )}
              <Button size="icon" variant="ghost" className="h-7 w-7" onClick={() => onOpenEditItem(item)} title="编辑商品信息">
                <Edit2 className="h-3.5 w-3.5" />
              </Button>
              <Button size="icon" variant="ghost" className="h-7 w-7" onClick={() => onOpenEditImages(item)} title="编辑图片">
                <ImageIcon className="h-3.5 w-3.5" />
              </Button>
              <Button size="icon" variant="ghost" className="h-7 w-7" onClick={() => onDelete(item.id)} title="删除">
                <Trash2 className="h-3.5 w-3.5 text-destructive" />
              </Button>
            </div>
          </div>
        </div>
      </div>

      {item.variants && item.variants.length > 0 && variantsExpanded && (
        <div className="mt-3 pt-3 border-t border-dashed">
          <div className="text-xs text-muted-foreground mb-2 flex items-center gap-2 flex-wrap">
            <Layers className="h-3 w-3" />
            <span className="mr-auto">
              变体明细（共 {item.variants.length} 个 SKU{item.modelId ? `，model ${item.modelId}` : ''}）
            </span>
            {selectableSkus.length > 0 && (
              <>
                <label className="inline-flex items-center gap-1">
                  <input
                    type="checkbox"
                    checked={allVariantsSelected}
                    onChange={(e) => onToggleAllVariants(item, e.target.checked)}
                    className="h-3.5 w-3.5 rounded"
                  />
                  全选变体
                </label>
                {selectedVariantSkus.length > 0 && (
                  <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => onBatchDeleteVariants(item)}>
                    <Trash2 className="h-3.5 w-3.5 mr-1 text-destructive" />
                    删除选中({selectedVariantSkus.length})
                  </Button>
                )}
              </>
            )}
          </div>
          <div className="space-y-1.5">
            {item.variants.map((v, idx) => {
              const attrText = (v.attrs && Object.keys(v.attrs).length ? formatVariantAttrs(v.attrs) : '')
                || (v.sku || `变体 #${idx + 1}`);
              const variantKey = v.sku || String(idx);
              const overrideValue = variantPriceOverrides[variantKey] ?? '';
              const isVarSelected = !!v.sku && selectedVariantSkus.includes(v.sku);
              return (
                <div key={idx} className="flex items-center gap-2 text-xs px-2 py-1.5 rounded bg-muted/40">
                  {v.sku ? (
                    <input
                      type="checkbox"
                      checked={isVarSelected}
                      onChange={(e) => onToggleVariantSelect(item.id, v.sku, e.target.checked)}
                      className="h-3.5 w-3.5 rounded shrink-0"
                      title="选择变体"
                    />
                  ) : (
                    <span className="h-3.5 w-3.5 shrink-0" />
                  )}
                  {v.images?.[0] && (
                    <img src={v.images[0]} alt="" className="h-8 w-8 rounded object-cover border shrink-0" />
                  )}
                  <span className="flex-1 min-w-0 truncate">{attrText}</span>
                  {v.sku && <span className="font-mono text-[10px] text-muted-foreground">{v.sku}</span>}
                  <Input
                    type="number"
                    placeholder={v.price != null ? `原价 ${String(v.price)}` : '组价'}
                    value={overrideValue}
                    onChange={(e) => onVariantPriceChange(item.id, variantKey, e.target.value)}
                    className="h-7 w-20 text-xs"
                  />
                  {v.stock != null && (
                    <span className="text-[10px] text-muted-foreground">库存 {v.stock}</span>
                  )}
                  <Button
                    size="icon"
                    variant="ghost"
                    className="h-7 w-7 shrink-0"
                    onClick={() => onDeleteVariant(item.id, v.sku)}
                    title="删除该变体"
                  >
                    <Trash2 className="h-3.5 w-3.5 text-destructive" />
                  </Button>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
});
