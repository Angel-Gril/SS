'use client';

import { memo } from 'react';
import {
  AlertTriangle,
  Calculator,
  CheckCircle2,
  Droplets,
  ExternalLink,
  Eye,
  Image as ImageIcon,
  Languages,
  Trash2,
  Upload,
  Wand2,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { SourceProductImage } from '@/components/source-listing/source-product-image';
import { formatDate } from '@/lib/utils';
import {
  detailPriceText,
  platformLabel,
  readinessBadgeClass,
  sourceAttributeCount,
  sourceCategoryText,
  sourceDetailImageCount,
  sourceDetailPreviewImages,
  sourceDirectListingInfo,
  sourceDisplayTitle,
  sourceHasEditedImages,
  sourceHasTranslation,
  sourceHasWatermark,
  sourceImageCount,
  sourceMainPreviewImage,
  sourceMissingFields,
  sourcePreviewImages,
  sourceReadinessBadges,
  sourceVideoCount,
  variantCount,
  workflowActionClass,
} from './source-collect-helpers';
import type { DetailSection, SourceCollectItem } from './source-collect-types';

export const SourceProductRow = memo(function SourceProductRow({
  item,
  onDetail,
  onDelete,
}: {
  item: SourceCollectItem;
  onDetail: (item: SourceCollectItem, section?: DetailSection) => void;
  onDelete: (item: SourceCollectItem) => void;
}) {
  const preview = sourceMainPreviewImage(item);
  const directListing = sourceDirectListingInfo(item);
  const missing = directListing.listed ? [] : sourceMissingFields(item);
  const badges = sourceReadinessBadges(item);
  const translated = sourceHasTranslation(item);
  const watermarked = sourceHasWatermark(item);
  const edited = sourceHasEditedImages(item);

  return (
    <div className="rounded-md border bg-card px-4 py-4 transition-colors hover:border-primary/30 hover:bg-muted/20">
      <div className="flex gap-4">
        <button
          type="button"
          onClick={() => onDetail(item)}
          className="relative h-24 w-24 shrink-0 overflow-hidden rounded-md border bg-muted focus:outline-none focus:ring-2 focus:ring-ring"
          title="查看采集详情"
        >
          {preview ? (
            <SourceProductImage src={preview} alt="" className="h-full w-full object-cover" />
          ) : (
            <div className="flex h-full w-full items-center justify-center text-muted-foreground">
              <ImageIcon className="h-7 w-7" />
            </div>
          )}
          <span className="absolute bottom-1 right-1 rounded bg-background/90 px-1.5 py-0.5 text-[10px] text-muted-foreground">
            {sourcePreviewImages(item).length || sourceImageCount(item)}
          </span>
        </button>

        <div className="min-w-0 flex-1">
          <div className="flex flex-col gap-2 lg:flex-row lg:items-start lg:justify-between">
            <div className="min-w-0">
              <button
                type="button"
                onClick={() => onDetail(item)}
                className="line-clamp-2 text-left text-base font-medium leading-snug hover:text-primary"
              >
                {sourceDisplayTitle(item)}
              </button>
              <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                <span>{item.sourceProductId || item.sku || item.id}</span>
                <Badge variant="outline" className="h-5 px-2 text-[11px]">{platformLabel(item.sourcePlatform)}</Badge>
                {sourceCategoryText(item) ? <span className="line-clamp-1 max-w-xl">{sourceCategoryText(item)}</span> : null}
              </div>
            </div>

            <div className="flex shrink-0 flex-col gap-2 text-left lg:text-right">
              <div className="text-base font-semibold">{detailPriceText(item)}</div>
              <div className="text-xs text-muted-foreground">{formatDate(item.createdAt)}</div>
            </div>
          </div>

          <div className="mt-3 flex flex-wrap gap-1.5">
            {badges.map((badge) => (
              <Badge
                key={badge.label}
                variant="outline"
                title={badge.title}
                className={`h-6 rounded-full px-2 text-[11px] font-medium ${readinessBadgeClass(badge.tone)}`}
              >
                {badge.tone === 'ok' ? <CheckCircle2 className="mr-1 h-3 w-3" /> : null}
                {badge.tone === 'warn' ? <AlertTriangle className="mr-1 h-3 w-3" /> : null}
                {badge.label}
              </Badge>
            ))}
          </div>

          <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap gap-3 text-xs text-muted-foreground">
              <span>主图 {sourcePreviewImages(item).length}/{sourceImageCount(item)}</span>
              <span>详情图 {sourceDetailPreviewImages(item).length}/{sourceDetailImageCount(item)}</span>
              <span>视频 {sourceVideoCount(item)}</span>
              <span>SKU {variantCount(item)}</span>
              <span>属性 {sourceAttributeCount(item)}</span>
              {directListing.listed ? (
                <span className="text-emerald-700 dark:text-emerald-400 font-medium">
                  精铺已同步 Ozon{directListing.firstOfferId ? ` · 货号 ${directListing.firstOfferId}` : ''}
                </span>
              ) : missing.length ? (
                <span>缺失 {missing.length}</span>
              ) : (
                <span>上架检查通过</span>
              )}
            </div>
            <div className="flex items-center gap-1">
              {directListing.listed ? (
                <>
                  <Button variant="outline" size="sm" className="h-7 px-2.5 text-xs gap-1" onClick={() => onDetail(item)}>
                    <Eye className="h-3.5 w-3.5" />
                    查看详情
                  </Button>
                  {item.sourceUrl ? (
                    <Button variant="outline" size="sm" className="h-7 px-2.5 text-xs gap-1" asChild>
                      <a href={item.sourceUrl} target="_blank" rel="noreferrer">
                        <ExternalLink className="h-3.5 w-3.5" />
                        源链接
                      </a>
                    </Button>
                  ) : null}
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-7 px-2 text-xs text-destructive hover:text-destructive gap-1"
                    onClick={() => onDelete(item)}
                    title="删除采集记录"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    删除
                  </Button>
                </>
              ) : (
                <>
                  <Button variant="ghost" size="sm" className="h-8 w-8 p-0" onClick={() => onDetail(item)} title="查看采集详情">
                    <Eye className="h-4 w-4" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    className={`h-8 w-8 p-0 ${workflowActionClass(translated)}`}
                    onClick={() => onDetail(item, 'translation')}
                    title="翻译标题/描述"
                  >
                    <Languages className="h-4 w-4" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    className={`h-8 w-8 p-0 ${workflowActionClass(watermarked)}`}
                    onClick={() => onDetail(item, 'images')}
                    title="图片加水印"
                  >
                    <Droplets className="h-4 w-4" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    className={`h-8 w-8 p-0 ${workflowActionClass(edited)}`}
                    onClick={() => onDetail(item, 'images')}
                    title="改图/清洗图片"
                  >
                    <Wand2 className="h-4 w-4" />
                  </Button>
                  <Button variant="ghost" size="sm" className="h-8 w-8 p-0" onClick={() => onDetail(item, 'listing')} title="核价/上架检查">
                    <Calculator className="h-4 w-4" />
                  </Button>
                  <Button variant="ghost" size="sm" className="h-8 w-8 p-0" onClick={() => onDetail(item, 'listing')} title="上架到OZON">
                    <Upload className="h-4 w-4" />
                  </Button>
                  {item.sourceUrl ? (
                    <Button variant="ghost" size="sm" className="h-8 w-8 p-0" asChild>
                      <a href={item.sourceUrl} target="_blank" rel="noreferrer" title="打开来源页面">
                        <ExternalLink className="h-4 w-4" />
                      </a>
                    </Button>
                  ) : null}
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-8 w-8 p-0 text-destructive hover:text-destructive"
                    onClick={() => onDelete(item)}
                    title="删除采集记录"
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
});
