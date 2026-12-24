'use client';

import { ChevronDown, ChevronUp, Loader2, RefreshCw, Search, ShoppingCart, Shuffle } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { formatPreviewPrice } from '@/lib/collect-publish-pricing';
import { summarizeFollowSellerOriginRisk } from 'shared/ozon-seller-origin';
import type { CollectedItem, OzonCategoryCatalogEntry, PublishPreviewRow, RandomizeConfig } from './collect-types';

export function CollectPublishThumbStrip({
  selectedItems,
  totalCount,
}: {
  selectedItems: CollectedItem[];
  totalCount: number;
}) {
  if (totalCount <= 0) return null;
  return (
    <div className="rounded-md border p-2 bg-muted/30">
      <div className="text-xs text-muted-foreground mb-2">将上架 {totalCount} 件商品</div>
      <div className="flex gap-1.5 flex-wrap max-h-24 overflow-y-auto">
        {selectedItems.slice(0, 12).map((it) => (
          it.images?.[0] ? (
            <img key={it.id} src={it.images[0]} alt="" title={it.title} className="h-12 w-12 rounded border object-cover" />
          ) : (
            <div key={it.id} title={it.title} className="h-12 w-12 rounded border bg-muted flex items-center justify-center">
              <ShoppingCart className="h-4 w-4 opacity-30" />
            </div>
          )
        ))}
        {totalCount > 12 && (
          <div className="h-12 w-12 rounded border bg-muted/50 flex items-center justify-center text-xs text-muted-foreground">
            +{totalCount - 12}
          </div>
        )}
      </div>
    </div>
  );
}

export function CollectPublishPricingSection({
  weight,
  depth,
  width,
  height,
  markup,
  markupAmount,
  randomizeConfig,
  randomOfferIdEnabled,
  titleSuggestionItems,
  onWeightChange,
  onDepthChange,
  onWidthChange,
  onHeightChange,
  onMarkupChange,
  onMarkupAmountChange,
  onRandomOfferIdChange,
}: {
  weight: string;
  depth: string;
  width: string;
  height: string;
  markup: string;
  markupAmount: string;
  randomizeConfig: RandomizeConfig | null;
  randomOfferIdEnabled: boolean;
  titleSuggestionItems: CollectedItem[];
  onWeightChange: (v: string) => void;
  onDepthChange: (v: string) => void;
  onWidthChange: (v: string) => void;
  onHeightChange: (v: string) => void;
  onMarkupChange: (v: string) => void;
  onMarkupAmountChange: (v: string) => void;
  onRandomOfferIdChange: (v: boolean) => void;
}) {
  const randomizeEnabled = !!randomizeConfig?.enabled;
  const randomOfferIdAvailable = !!(randomizeConfig?.enabled && randomizeConfig.randomOfferId);
  return (
    <>
      <div className="grid grid-cols-4 gap-2">
        <div className="space-y-1"><Label className="text-xs">重量(g)</Label><Input value={weight} onChange={(e) => onWeightChange(e.target.value)} type="number" className="h-8 text-sm" /></div>
        <div className="space-y-1"><Label className="text-xs">长(mm)</Label><Input value={depth} onChange={(e) => onDepthChange(e.target.value)} type="number" className="h-8 text-sm" /></div>
        <div className="space-y-1"><Label className="text-xs">宽(mm)</Label><Input value={width} onChange={(e) => onWidthChange(e.target.value)} type="number" className="h-8 text-sm" /></div>
        <div className="space-y-1"><Label className="text-xs">高(mm)</Label><Input value={height} onChange={(e) => onHeightChange(e.target.value)} type="number" className="h-8 text-sm" /></div>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1"><Label className="text-xs">加价比例 %</Label><Input value={markup} onChange={(e) => onMarkupChange(e.target.value)} type="number" className="h-8 text-sm" placeholder="0" /></div>
        <div className="space-y-1"><Label className="text-xs">固定加价 CNY</Label><Input value={markupAmount} onChange={(e) => onMarkupAmountChange(e.target.value)} type="number" className="h-8 text-sm" placeholder="0" /></div>
      </div>
      <p className="text-xs text-muted-foreground">卖价 = 基价 × (1 + 加价%/100) + 固定加价；变体价格框用于修正基价后统一加价。</p>

      {randomizeEnabled && (
        <div className="rounded-md border bg-muted/20 p-3">
          <label className="flex cursor-pointer items-start gap-2">
            <input type="checkbox" checked={randomOfferIdEnabled} onChange={(e) => onRandomOfferIdChange(e.target.checked)} disabled={!randomOfferIdAvailable} className="mt-0.5 h-4 w-4 rounded" />
            <span className="space-y-1">
              <span className="flex items-center gap-1 text-sm font-medium"><Shuffle className="h-3.5 w-3.5" /> 随机货号</span>
              <span className="block text-xs text-muted-foreground">默认基于源 SKU 生成随机 offer_id。右侧明细填写货号时，会优先使用手动值。</span>
              <span className="block text-[11px] text-muted-foreground">尺寸浮动 ±{randomizeConfig?.dimensionJitterMm ?? 0}mm，最小 {randomizeConfig?.dimensionMinMm ?? 0}mm；重量分档 {randomizeConfig?.weightBuckets || '未配置'}。</span>
            </span>
          </label>
        </div>
      )}

      {titleSuggestionItems.length > 0 && (
        <div className="rounded-md border border-amber-200 bg-amber-50/80 p-3 space-y-2">
          <div className="text-sm font-medium text-amber-900">标题建议</div>
          <div className="space-y-2">
            {titleSuggestionItems.slice(0, 3).map((item) => (
              <div key={item.id} className="rounded border bg-background p-2 text-xs">
                <div className="font-medium line-clamp-1">{item.title}</div>
                <div className="mt-1 text-muted-foreground line-clamp-1">{item.titleSuggestion?.suggestedTitle}</div>
                <div className="mt-1 text-[11px] text-amber-700">{item.titleSuggestion?.reasons?.join(' · ')}</div>
              </div>
            ))}
            {titleSuggestionItems.length > 3 && (
              <div className="text-[11px] text-amber-700">还有 {titleSuggestionItems.length - 3} 个商品有建议标题</div>
            )}
          </div>
        </div>
      )}
    </>
  );
}

interface CollectBrandRiskCardProps {
  selectedItems: CollectedItem[];
  publishMode: 'follow' | 'clone';
  autoFallbackCrossCountryToClone?: boolean;
  publishBrandMode: 'none' | 'own' | 'source';
  publishCustomBrand: string;
  copySourceRichMedia: boolean;
  onModeChange: (mode: 'follow' | 'clone') => void;
  onAutoFallbackCrossCountryChange?: (value: boolean) => void;
  onBrandModeChange: (mode: 'none' | 'own' | 'source') => void;
  onCustomBrandChange: (value: string) => void;
  onCopySourceRichMediaChange: (value: boolean) => void;
}

export function CollectBrandRiskCard({
  selectedItems,
  publishMode,
  autoFallbackCrossCountryToClone = false,
  publishBrandMode,
  publishCustomBrand,
  copySourceRichMedia,
  onModeChange,
  onAutoFallbackCrossCountryChange,
  onBrandModeChange,
  onCustomBrandChange,
  onCopySourceRichMediaChange,
}: CollectBrandRiskCardProps) {
  const sellerOriginRisk = summarizeFollowSellerOriginRisk(selectedItems);
  const rawImgCount = selectedItems.filter(
    (i) => !(Array.isArray(i.metadata?.watermarkedImages) && i.metadata.watermarkedImages.length > 0),
  ).length;
  const untranslatedDomesticItems = selectedItems.filter((i) => {
    const platform = String(i.sourcePlatform || i.metadata?.sourcePlatform || '').trim().toLowerCase();
    const imgs = Array.isArray(i.images) ? i.images : [];
    const isDomestic = /^(?:1688|pdd|pinduoduo|taobao|tmall|xianyu|goofish)$/i.test(platform)
      || imgs.some((u) => /(?:alicdn\.com|1688\.com|taobaocdn\.com|pddpic\.com)/i.test(String(u || '')));
    if (!isDomestic) return false;
    const processed = (Array.isArray(i.metadata?.watermarkedImages) && i.metadata.watermarkedImages.length > 0)
      || (Array.isArray(i.metadata?.aiTranslatedImages) && i.metadata.aiTranslatedImages.length > 0)
      || i.metadata?.watermarkApplied === true
      || i.metadata?.aiImageApplied === true;
    return !processed;
  });

  return (
    <div className="rounded-md border bg-muted/30 p-3 space-y-3">
      <div className="space-y-2">
        <Label className="text-xs">上货模式</Label>
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => onModeChange('clone')}
            className={`rounded-md border p-2 text-left transition ${publishMode === 'clone' ? 'border-primary bg-primary/5' : 'border-input hover:bg-background'}`}
          >
            <div className="text-sm font-medium">复制商品（独立建卡）</div>
            <div className="text-[11px] text-muted-foreground mt-0.5">走 /v3/product/import 建新卡，原产国自动改中国，俄本土款可上</div>
          </button>
          <button
            type="button"
            onClick={() => onModeChange('follow')}
            className={`rounded-md border p-2 text-left transition ${publishMode === 'follow' ? 'border-primary bg-primary/5' : 'border-input hover:bg-background'}`}
          >
            <div className="text-sm font-medium">普通跟卖（import-by-sku）</div>
            <div className="text-[11px] text-muted-foreground mt-0.5">
              {sellerOriginRisk.russiaLocalCount > 0
                ? `含 ${sellerOriginRisk.russiaLocalCount} 件俄本土卖家卡，跨境店不可直接跟卖`
                : '仅限跟卖同国跨境卖家商品卡，不拉源商品详情'}
            </div>
          </button>
        </div>

        {sellerOriginRisk.russiaLocalCount > 0 && (
          <div className="rounded border border-amber-300 bg-amber-50/80 px-2.5 py-2 text-[11px] text-amber-900 space-y-1">
            <div className="font-medium">
              检测到 {sellerOriginRisk.russiaLocalCount} 件俄罗斯本土卖家源卡（Ozon 禁止中国跨境店跨国复制跟卖）
            </div>
            <div>
              {publishMode === 'clone'
                ? '当前已选「复制商品（独立建卡）」：将通过 /v3/product/import 新建独立商品卡，并自动将原产国（4389）改为中国（Китай）。'
                : '请切换为「复制商品（独立建卡）」，或勾选下方自动转独立建卡，否则提交 import-by-sku 会被 Ozon 审核拦截。'}
            </div>
          </div>
        )}

        {publishMode === 'follow' && onAutoFallbackCrossCountryChange && (
          <label className="flex items-center gap-2 pt-0.5 text-xs cursor-pointer select-none">
            <input
              type="checkbox"
              checked={autoFallbackCrossCountryToClone}
              onChange={(e) => onAutoFallbackCrossCountryChange(e.target.checked)}
              className="h-3.5 w-3.5 rounded border-input"
            />
            <span>跟卖遇俄罗斯本土/跨国卖家拦截时，自动转独立建卡（原产国设为中国）</span>
          </label>
        )}
      </div>

      {publishMode === 'clone' && (
        <div className="space-y-2">
          <Label className="text-xs">品牌策略（按店铺类型选择）</Label>
          <div className="grid grid-cols-3 gap-1.5">
            {([
              ['none', '无品牌（推荐）', '跨境白牌默认'],
              ['own', '我的自有品牌', '本土/品牌店'],
              ['source', '保留源品牌', '需官方授权'],
            ] as const).map(([key, title, sub]) => (
              <button
                key={key}
                type="button"
                onClick={() => onBrandModeChange(key)}
                className={`rounded-md border p-2 text-left transition ${publishBrandMode === key ? (key === 'source' ? 'border-destructive bg-destructive/5' : 'border-primary bg-primary/5') : 'border-input hover:bg-background'}`}
              >
                <div className="text-xs font-medium">{title}</div>
                <div className="text-[10px] text-muted-foreground mt-0.5">{sub}</div>
              </button>
            ))}
          </div>
          {publishBrandMode === 'own' && (
            <Input
              value={publishCustomBrand}
              onChange={(e) => onCustomBrandChange(e.target.value)}
              placeholder="输入你的 Ozon 店铺自有品牌名（自动清洗源品牌并替换）"
              className="h-8 text-xs"
            />
          )}
          <label className="flex items-center gap-2 pt-1 text-xs cursor-pointer select-none">
            <input
              type="checkbox"
              checked={copySourceRichMedia}
              onChange={(e) => onCopySourceRichMediaChange(e.target.checked)}
              className="h-3.5 w-3.5 rounded border-input"
            />
            <span>复制源商品富文本内容（自动清洗富文本中的源品牌词）</span>
          </label>
        </div>
      )}

      {selectedItems.length > 0 && (
        <div
          className={`rounded border px-2.5 py-2 text-[11px] space-y-1 ${publishBrandMode === 'source' ? 'border-destructive/50 bg-destructive/5 text-destructive' : rawImgCount > 0 ? 'border-amber-300 bg-amber-50/70 text-amber-900' : 'border-emerald-300 bg-emerald-50/70 text-emerald-900'}`}
        >
          <div className="font-medium">防复制禁令风控检查</div>
          {publishBrandMode === 'source' && (
            <div>• 高风险警告：强行保留竞品源品牌极易触发 Ozon「违反复制禁令」或品牌方侵权投诉，仅限持有官方授权书时使用。</div>
          )}
          {publishBrandMode === 'own' && (
            <div>• 自有品牌模式：将剥离源商品品牌并替换为「{publishCustomBrand.trim() || '未填写，将回退无品牌'}」{copySourceRichMedia ? '，保留富文本并自动清洗其中的源品牌词' : '，并跳过竞品富文本与视频'}。</div>
          )}
          {publishBrandMode === 'none' && (
            <div>• 已开启无品牌保护：自动剥离源品牌属性（31/85）并清洗标题/简介{copySourceRichMedia ? '/富文本' : ''}中的源品牌词，统一写入 Нет бренда / Без бренда{copySourceRichMedia ? '' : '，且不复制竞品富文本与视频'}。</div>
          )}
          {untranslatedDomesticItems.length > 0 && (
            <div className="rounded border border-rose-300 bg-rose-50 px-2 py-1.5 text-rose-800 font-medium">
              • 强提醒（1688/国内货源中文水印原图）：有 {untranslatedDomesticItems.length}/{selectedItems.length} 件商品尚未经过 AI 翻译/去中文或改图处理，直接上架 Ozon 易触发审核拒审或买家差评；强烈建议先在精铺工作台或图片处理中心进行 AI 去中文翻译后再发布。
            </div>
          )}
          {rawImgCount > 0 && (
            <div>• 提示：{rawImgCount}/{selectedItems.length} 件商品尚未经过水印或改图重构；对竞品采集商品建议先做「批量打水印」或用扩展精铺 AI 重绘主图再上架。</div>
          )}
        </div>
      )}
    </div>
  );
}

interface CollectPublishPreviewAsideProps {
  rows: PublishPreviewRow[];
  minPrice: number | null;
  maxPrice: number | null;
  formulaText: string;
  expanded: boolean;
  diagnosticsExpanded: boolean;
  onToggleExpanded: () => void;
  onExpand: () => void;
  onToggleDiagnostics: () => void;
  onSetOfferIdOverride: (itemId: string, value: string) => void;
  onSetVariantOfferIdOverride: (itemId: string, variantKey: string, value: string) => void;
  getOfferPreviewText: (row: PublishPreviewRow) => string;
}

export function CollectPublishPreviewAside({
  rows,
  minPrice,
  maxPrice,
  formulaText,
  expanded,
  diagnosticsExpanded,
  onToggleExpanded,
  onExpand,
  onToggleDiagnostics,
  onSetOfferIdOverride,
  onSetVariantOfferIdOverride,
  getOfferPreviewText,
}: CollectPublishPreviewAsideProps) {
  const visibleRows = expanded ? rows : rows.slice(0, 4);
  const hiddenCount = Math.max(0, rows.length - visibleRows.length);
  const optimizedTitleCount = rows.filter((row) => row.titleOptimized).length;
  const missingImageCount = rows.filter((row) => row.imageCount <= 0).length;
  const missingCategoryCount = rows.filter((row) => !row.categoryId || !row.typeId).length;

  return (
    <aside className="border-t bg-muted/20 px-4 py-4 lg:border-l lg:border-t-0 overflow-y-auto">
      <div className="space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold">价格与货号</h3>
            <p className="mt-1 text-xs text-muted-foreground">{rows.length} 个上架 SKU</p>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-8 px-2 text-xs"
            onClick={onToggleExpanded}
            disabled={!rows.length}
          >
            {expanded ? '收起' : '展开'}
            {expanded ? <ChevronUp className="ml-1 h-3.5 w-3.5" /> : <ChevronDown className="ml-1 h-3.5 w-3.5" />}
          </Button>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div className="rounded-md border bg-background p-3">
            <p className="text-[11px] text-muted-foreground">最低售价</p>
            <p className="mt-1 text-lg font-semibold tabular-nums">{formatPreviewPrice(minPrice)}</p>
          </div>
          <div className="rounded-md border bg-background p-3">
            <p className="text-[11px] text-muted-foreground">最高售价</p>
            <p className="mt-1 text-lg font-semibold tabular-nums">{formatPreviewPrice(maxPrice)}</p>
          </div>
        </div>

        <div className="rounded-md border bg-background p-3">
          <div className="text-xs font-medium">{formulaText}</div>
          <p className="mt-1 text-[11px] text-muted-foreground">
            变体价格框填写的是修正后的基价，会继续套用左侧加价。
          </p>
        </div>

        <div className="rounded-md border bg-background p-3">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="text-xs font-medium">上架检查</div>
              <p className="mt-1 text-[11px] text-muted-foreground">
                标题优化 {optimizedTitleCount} 个 · 图片缺失 {missingImageCount} 个 · 类目缺失 {missingCategoryCount} 个
              </p>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-7 shrink-0 px-2 text-xs"
              onClick={onToggleDiagnostics}
              disabled={!rows.length}
            >
              {diagnosticsExpanded ? '收起详情' : '查看详情'}
            </Button>
          </div>
        </div>

        <div className="space-y-2">
          {visibleRows.length ? (
            visibleRows.map((row) => (
              <div key={row.key} className="rounded-md border bg-background p-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="line-clamp-1 text-xs font-medium">{row.title}</div>
                    <div className="mt-0.5 flex items-center gap-2 text-[11px] text-muted-foreground">
                      <span className="font-mono">{row.sku || '无源SKU'}</span>
                      {row.isVariant && <span>变体</span>}
                      {row.manual && <span>手动基价</span>}
                      {!row.manual && row.priceSource === 'variant' && <span>变体价</span>}
                      {row.titleOptimized && <span className="text-amber-600">标题已优化</span>}
                    </div>
                  </div>
                  <div className="shrink-0 text-sm font-semibold tabular-nums">
                    {formatPreviewPrice(row.finalPrice)}
                  </div>
                </div>
                <div className="mt-2 space-y-1">
                  <Label className="text-[11px] text-muted-foreground">上架货号 offer_id</Label>
                  <Input
                    value={row.offerOverride}
                    onChange={(e) => {
                      if (row.isVariant) onSetVariantOfferIdOverride(row.itemId, row.variantKey, e.target.value);
                      else onSetOfferIdOverride(row.itemId, e.target.value);
                    }}
                    placeholder={row.savedOfferId || getOfferPreviewText(row)}
                    className="h-8 font-mono text-xs"
                  />
                </div>
                {diagnosticsExpanded && (
                  <div className="mt-2 rounded-md bg-muted/40 p-2 text-[11px] text-muted-foreground">
                    <div className="line-clamp-2">
                      <span className="text-foreground">标题：</span>{row.publishName || '-'}
                    </div>
                    <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1">
                      <span>类目 {row.categoryId || '-'}</span>
                      <span>type {row.typeId || '-'}</span>
                      <span>图片 {row.imageCount} 张</span>
                    </div>
                    {row.mainImage && (
                      <div className="mt-2 flex items-center gap-2">
                        <img src={row.mainImage} alt="" className="h-9 w-9 rounded border object-cover" />
                        <span className="line-clamp-1 min-w-0 font-mono">{row.mainImage}</span>
                      </div>
                    )}
                  </div>
                )}
              </div>
            ))
          ) : (
            <div className="rounded-md border bg-background p-4 text-center text-xs text-muted-foreground">
              选择商品后显示价格和货号
            </div>
          )}
          {hiddenCount > 0 && (
            <button
              type="button"
              className="w-full rounded-md border border-dashed bg-background px-3 py-2 text-xs text-muted-foreground hover:text-foreground"
              onClick={onExpand}
            >
              还有 {hiddenCount} 个 SKU，点击展开
            </button>
          )}
        </div>
      </div>
    </aside>
  );
}

export function CollectCategoryCatalogBox({
  query,
  total,
  results,
  searching,
  refreshing,
  error,
  selectedPath,
  disabled,
  onQueryChange,
  onSearch,
  onSelect,
}: {
  query: string;
  total: number;
  results: OzonCategoryCatalogEntry[];
  searching: boolean;
  refreshing: boolean;
  error: string;
  selectedPath: string;
  disabled: boolean;
  onQueryChange: (val: string) => void;
  onSearch: (refresh: boolean) => void;
  onSelect: (entry: OzonCategoryCatalogEntry) => void;
}) {
  return (
    <div className="rounded-md border bg-muted/20 p-3 space-y-3">
      <div className="flex items-start justify-between gap-3">
        <div>
          <Label className="text-xs">OZON 类目目录</Label>
          <p className="mt-1 text-[11px] text-muted-foreground">按中文/俄文关键词搜索，点选后自动填入分类和类型。</p>
        </div>
        {total > 0 && (
          <Badge variant="secondary" className="h-5 text-[11px]">{total} 条</Badge>
        )}
      </div>
      <div className="flex gap-2">
        <Input
          value={query}
          onChange={(e) => onQueryChange(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); onSearch(false); } }}
          placeholder="如：牛仔裤 / футболка / 类目ID"
          className="h-8 text-sm"
        />
        <Button type="button" variant="outline" size="sm" className="h-8 px-2" onClick={() => onSearch(false)} disabled={searching || refreshing || disabled}>
          {searching ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Search className="h-3.5 w-3.5" />}
        </Button>
        <Button type="button" variant="outline" size="sm" className="h-8 px-2" onClick={() => onSearch(true)} disabled={searching || refreshing || disabled}>
          {refreshing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
        </Button>
      </div>
      {error && <p className="text-xs text-destructive">{error}</p>}
      {selectedPath && (
        <p className="rounded border bg-background px-2 py-1.5 text-xs text-muted-foreground">
          已选择：{selectedPath}
        </p>
      )}
      {results.length > 0 && (
        <div className="max-h-44 space-y-1 overflow-y-auto pr-1">
          {results.map((entry) => (
            <button
              key={`${entry.descriptionCategoryId}:${entry.typeId}`}
              type="button"
              onClick={() => onSelect(entry)}
              className="w-full rounded-md border bg-background px-2 py-2 text-left transition hover:border-primary/60 hover:bg-primary/5"
            >
              <div className="line-clamp-1 text-xs font-medium">{entry.displayPathZh || entry.displayPathRu}</div>
              <div className="mt-1 flex flex-wrap gap-2 text-[11px] text-muted-foreground">
                <span>category {entry.descriptionCategoryId}</span>
                <span>type {entry.typeId}</span>
                {entry.typeNameRu && <span className="line-clamp-1">{entry.typeNameRu}</span>}
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
