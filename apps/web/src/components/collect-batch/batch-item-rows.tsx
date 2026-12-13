'use client';

import React, { useState } from 'react';
import { ChevronDown, ChevronRight, Image as ImageIcon, Plus, Star, Trash2, X } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { TableCell, TableRow } from '@/components/ui/table';
import {
  collectedVideoCount,
  computeBatchPricePreview,
  deriveReturnCancelRate,
  firstInsightValue,
  formatDimensions,
  formatNumberMetric,
  formatPercentMetric,
  formatRubMetric,
  getDisplayImages,
  getOzonInsights,
  hasCollectedDescription,
  hasCollectedRichContent,
  hasSourceCategory,
  type BatchItem,
  type BatchPricingMode,
} from './batch-helpers';

interface BatchItemRowsProps {
  item: BatchItem;
  selected: boolean;
  pricingMode: BatchPricingMode;
  markupPct: number;
  markupAmount: number;
  oldPriceMultiplier: number;
  variantPriceOverrides: Record<string, string>;
  onToggleSelect: (id: string, checked: boolean) => void;
  onRemoveRow: (id: string) => void;
  onUpdateParentPrice: (id: string, price: number) => Promise<void>;
  onVariantPriceChange: (itemId: string, sku: string, value: string) => void;
  onDeleteVariant: (itemId: string, sku: string) => Promise<void>;
  onSaveImages: (itemId: string, nextImages: string[]) => Promise<void>;
}

export const BatchItemRows = React.memo(function BatchItemRows({
  item,
  selected,
  pricingMode,
  markupPct,
  markupAmount,
  oldPriceMultiplier,
  variantPriceOverrides,
  onToggleSelect,
  onRemoveRow,
  onUpdateParentPrice,
  onVariantPriceChange,
  onDeleteVariant,
  onSaveImages,
}: BatchItemRowsProps) {
  const [variantsExpanded, setVariantsExpanded] = useState(false);
  const [imagesExpanded, setImagesExpanded] = useState(false);
  const [draftImages, setDraftImages] = useState<string[]>(() => getDisplayImages(item));
  const [newImageUrl, setNewImageUrl] = useState('');
  const [savingImages, setSavingImages] = useState(false);
  const [parentPriceDraft, setParentPriceDraft] = useState(item.purchasePrice || '');

  const variants = Array.isArray(item.variants) ? item.variants : [];
  const insights = getOzonInsights(item);
  const displayImages = getDisplayImages(item);
  const basePriceNum = parseFloat(parentPriceDraft || item.purchasePrice || '0');
  const pricePreview = computeBatchPricePreview({
    basePrice: basePriceNum,
    pricingMode,
    markupPct,
    markupAmount,
    oldPriceMultiplier,
  });

  const soldCount = firstInsightValue(insights, ['soldCount', 'monthlySales', 'orderedUnits', 'ordersCount']);
  const soldSum = firstInsightValue(insights, ['soldSum', 'monthlyRevenue', 'revenue']);
  const minFollowPrice = firstInsightValue(insights, ['minFollowPriceRub', 'minSellerPriceRub', 'lowestSellerPriceRub', 'minPriceRub']);
  const returnCancelRate = deriveReturnCancelRate(insights);
  const weightG = firstInsightValue(insights, ['weightGrams', 'weightG', 'weight']);

  const openImageEditor = () => {
    if (!imagesExpanded) setDraftImages(getDisplayImages(item));
    setImagesExpanded((prev) => !prev);
  };

  const handleAddImage = () => {
    const clean = newImageUrl.trim();
    if (!/^https?:\/\/\S+$/i.test(clean)) return;
    if (!draftImages.includes(clean)) setDraftImages((prev) => [...prev, clean]);
    setNewImageUrl('');
  };

  const handleMakePrimary = (idx: number) => {
    setDraftImages((prev) => {
      if (idx <= 0 || idx >= prev.length) return prev;
      return [prev[idx]!, ...prev.slice(0, idx), ...prev.slice(idx + 1)];
    });
  };

  const handleSaveImagesClick = async () => {
    if (!draftImages.length) return;
    setSavingImages(true);
    try {
      await onSaveImages(item.id, draftImages);
      setImagesExpanded(false);
    } finally {
      setSavingImages(false);
    }
  };

  return (
    <>
      <TableRow className={selected ? 'bg-primary/[0.03]' : undefined}>
        <TableCell>
          <input
            type="checkbox"
            className="rounded"
            checked={selected}
            onChange={(e) => onToggleSelect(item.id, e.target.checked)}
            aria-label={`选择 ${item.sku || item.title}`}
          />
        </TableCell>
        <TableCell>
          <div className="flex items-start gap-2.5">
            {displayImages[0] ? (
              <img src={displayImages[0]} alt="" className="w-11 h-11 rounded object-cover border shrink-0" />
            ) : (
              <div className="w-11 h-11 rounded bg-muted border shrink-0" />
            )}
            <div className="min-w-0 flex-1 space-y-1">
              <div className="text-xs font-medium line-clamp-2">{item.title}</div>
              <div className="flex items-center gap-1.5 flex-wrap text-[11px] text-muted-foreground">
                <span className="font-mono">{item.sku || '-'}</span>
                <span>· {displayImages.length}图</span>
                {item.metadata?.watermarkApplied && <Badge variant="outline" className="text-[10px] border-blue-300 text-blue-600 px-1 py-0">水印</Badge>}
                {item.metadata?.ozonAttributes && <Badge variant="outline" className="text-[10px] border-emerald-200 bg-emerald-50/70 text-emerald-700 px-1 py-0">属性</Badge>}
                {hasCollectedDescription(item) && <Badge variant="outline" className="text-[10px] border-sky-200 bg-sky-50/70 text-sky-700 px-1 py-0">简介</Badge>}
                {hasCollectedRichContent(item) && <Badge variant="outline" className="text-[10px] border-primary/30 bg-primary/5 text-primary px-1 py-0">富文本</Badge>}
                {collectedVideoCount(item) > 0 && <Badge variant="outline" className="text-[10px] border-rose-300 text-rose-700 px-1 py-0">视频 {collectedVideoCount(item)}</Badge>}
                {hasSourceCategory(item) ? (
                  <Badge variant="outline" className="text-[10px] border-green-300 text-green-700 px-1 py-0">源分类</Badge>
                ) : (
                  <Badge variant="outline" className="text-[10px] border-amber-300 text-amber-700 px-1 py-0">待继承</Badge>
                )}
              </div>
              <div className="flex items-center gap-2 pt-0.5">
                {variants.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setVariantsExpanded((prev) => !prev)}
                    className="inline-flex items-center gap-0.5 text-[11px] text-primary hover:underline"
                  >
                    {variantsExpanded ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
                    {variants.length} 个变体（管理/单独标价）
                  </button>
                )}
                <button
                  type="button"
                  onClick={openImageEditor}
                  className="inline-flex items-center gap-1 text-[11px] text-muted-foreground hover:text-primary"
                >
                  <ImageIcon className="h-3 w-3" />
                  改款换图
                </button>
              </div>
            </div>
          </div>
        </TableCell>
        <TableCell className="text-right">
          <div className="flex flex-col items-end gap-0.5">
            <Input
              type="number"
              step="0.01"
              value={parentPriceDraft}
              onChange={(e) => setParentPriceDraft(e.target.value)}
              onBlur={() => {
                const n = parseFloat(parentPriceDraft);
                if (Number.isFinite(n) && n > 0 && String(n) !== String(item.purchasePrice || '')) {
                  void onUpdateParentPrice(item.id, n);
                }
              }}
              className="h-7 w-20 text-right text-xs font-mono px-1.5"
              aria-label="基准价格"
            />
            {pricePreview.sellPrice > 0 && (
              <span className="text-[10px] text-muted-foreground font-mono">
                售 ¥{pricePreview.sellPrice} / 划 ¥{pricePreview.oldPrice}
              </span>
            )}
          </div>
        </TableCell>
        <TableCell className="text-right text-xs font-mono">{formatRubMetric(minFollowPrice)}</TableCell>
        <TableCell className="text-right text-xs font-mono">{formatNumberMetric(soldCount)}</TableCell>
        <TableCell className="text-right text-xs font-mono">{formatRubMetric(soldSum)}</TableCell>
        <TableCell className="text-right text-xs font-mono">{formatPercentMetric(returnCancelRate)}</TableCell>
        <TableCell className="text-right text-[11px] text-muted-foreground font-mono">
          <div>{formatNumberMetric(weightG, 'g')}</div>
          <div>{formatDimensions(insights)}</div>
        </TableCell>
        <TableCell className="text-right">
          <button
            type="button"
            onClick={() => onRemoveRow(item.id)}
            className="text-muted-foreground hover:text-destructive p-1"
            title="从本次队列移除"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </TableCell>
      </TableRow>

      {variantsExpanded && variants.length > 0 && (
        <TableRow className="bg-muted/20">
          <TableCell colSpan={9} className="py-2 px-4">
            <div className="space-y-1.5">
              <div className="text-xs font-medium text-muted-foreground">
                子变体列表（共 {variants.length} 个 — 可直接填子变体专属售价或删除不需要的款式）
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-1.5 max-h-64 overflow-y-auto pr-1">
                {variants.map((variant, idx) => {
                  const vSku = String(variant.sku || variant.productId || '').trim();
                  const vImg = variant.image || (Array.isArray(variant.images) ? variant.images[0] : '');
                  const specText = variant.attrs && typeof variant.attrs === 'object'
                    ? Object.entries(variant.attrs).map(([k, v]) => `${k}:${v}`).join(' / ')
                    : [variant.color, variant.size].filter(Boolean).join(' / ');
                  return (
                    <div key={vSku || idx} className="flex items-center gap-2 rounded border bg-background px-2 py-1.5 text-xs">
                      {vImg ? (
                        <img src={vImg} alt="" className="w-8 h-8 rounded object-cover border shrink-0" />
                      ) : (
                        <div className="w-8 h-8 rounded bg-muted border shrink-0" />
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="font-mono text-[11px] truncate">{vSku || `变体 #${idx + 1}`}</div>
                        <div className="text-[11px] text-muted-foreground truncate">{specText || variant.title || variant.name || '默认规格'}</div>
                      </div>
                      {vSku && (
                        <>
                          <Input
                            type="number"
                            step="0.01"
                            placeholder="专属价¥"
                            value={variantPriceOverrides[vSku] || ''}
                            onChange={(e) => onVariantPriceChange(item.id, vSku, e.target.value)}
                            className="h-7 w-20 text-right text-[11px] font-mono px-1.5"
                          />
                          <button
                            type="button"
                            onClick={() => void onDeleteVariant(item.id, vSku)}
                            className="text-muted-foreground hover:text-destructive p-1"
                            title="删除该子变体"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </TableCell>
        </TableRow>
      )}

      {imagesExpanded && (
        <TableRow className="bg-muted/20">
          <TableCell colSpan={9} className="py-2.5 px-4">
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="text-xs font-medium">改款换图（支持设主图、删原图、粘贴新图链接）</div>
                <div className="flex items-center gap-1.5">
                  <Button type="button" size="sm" variant="outline" className="h-7 text-xs" onClick={() => setImagesExpanded(false)}>取消</Button>
                  <Button type="button" size="sm" className="h-7 text-xs" disabled={savingImages || !draftImages.length} onClick={handleSaveImagesClick}>
                    {savingImages ? '保存中...' : `保存图片 (${draftImages.length})`}
                  </Button>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <Input
                  value={newImageUrl}
                  onChange={(e) => setNewImageUrl(e.target.value)}
                  placeholder="粘贴新图片 https://... 链接后点添加"
                  className="h-8 text-xs flex-1"
                />
                <Button type="button" size="sm" variant="outline" className="h-8 text-xs" onClick={handleAddImage}>
                  <Plus className="h-3.5 w-3.5 mr-1" />添加
                </Button>
              </div>
              <div className="flex items-center gap-2 flex-wrap">
                {draftImages.map((url, idx) => (
                  <div key={`${url}-${idx}`} className="relative group w-20 rounded border bg-background p-1">
                    <img src={url} alt="" className="w-full h-20 object-cover rounded" />
                    <div className="flex items-center justify-between mt-1 gap-1">
                      {idx === 0 ? (
                        <span className="text-[10px] font-medium text-primary">主图</span>
                      ) : (
                        <button type="button" onClick={() => handleMakePrimary(idx)} className="text-[10px] text-muted-foreground hover:text-primary inline-flex items-center">
                          <Star className="h-2.5 w-2.5 mr-0.5" />设主
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setDraftImages((prev) => prev.filter((_, i) => i !== idx))}
                        className="text-muted-foreground hover:text-destructive"
                        title="删除图片"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </TableCell>
        </TableRow>
      )}
    </>
  );
});
