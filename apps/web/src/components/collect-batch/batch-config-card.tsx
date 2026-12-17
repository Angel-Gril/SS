'use client';

import React from 'react';
import Link from 'next/link';
import { Download, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { SelectMenu } from '@/components/ui/select-menu';
import {
  computeBatchPricePreview,
  type BatchBrandMode,
  type BatchPricingMode,
  type BatchProgressState,
  type BatchShop,
} from './batch-helpers';

const PHASE_LABELS: Record<BatchProgressState['phase'], string> = {
  fetching: '抓取主商品',
  variants: '补齐多变体',
  done: '已完成',
  error: '采集失败',
};

interface BatchConfigCardProps {
  shops: BatchShop[];
  wmTemplates: any[];
  collecting: boolean;
  validCount: number;
  pipelineStep: string;
  progress: BatchProgressState | null;
  publishShopId: string;
  enableWatermark: boolean;
  wmTemplateId: string;
  pricingMode: BatchPricingMode;
  publishMarkup: string;
  publishMarkupAmount: string;
  oldPriceMultiplier: string;
  publishMode: 'follow' | 'clone';
  brandMode: BatchBrandMode;
  customBrand: string;
  copySourceRichMedia: boolean;
  autoInheritAfterCollect: boolean;
  autoPublishAfterCollect: boolean;
  randomizeAvailable: boolean;
  randomOfferIdEnabled: boolean;
  onShopChange: (v: string) => void;
  onEnableWatermarkChange: (v: boolean) => void;
  onWmTemplateChange: (v: string) => void;
  onPricingModeChange: (v: BatchPricingMode) => void;
  onMarkupChange: (v: string) => void;
  onMarkupAmountChange: (v: string) => void;
  onOldPriceMultiplierChange: (v: string) => void;
  onPublishModeChange: (v: 'follow' | 'clone') => void;
  onBrandModeChange: (v: BatchBrandMode) => void;
  onCustomBrandChange: (v: string) => void;
  onCopySourceRichMediaChange: (v: boolean) => void;
  onAutoInheritChange: (v: boolean) => void;
  onAutoPublishChange: (v: boolean) => void;
  onRandomOfferIdChange: (v: boolean) => void;
  onStartCollect: () => void;
}

export function BatchConfigCard(props: BatchConfigCardProps) {
  const samplePreview = computeBatchPricePreview({
    basePrice: 50,
    pricingMode: props.pricingMode,
    markupPct: Number(props.publishMarkup) || 0,
    markupAmount: Number(props.publishMarkupAmount) || 0,
    oldPriceMultiplier: Number(props.oldPriceMultiplier) || 1.35,
  });

  return (
    <Card>
      <CardContent className="pt-4 pb-4 space-y-4">
        <Label className="text-sm font-medium">② 店铺、定价、水印与品牌策略（自动记住上次设置）</Label>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div className="space-y-1">
            <Label className="text-xs">目标 Ozon 店铺</Label>
            <SelectMenu
              value={props.publishShopId}
              onChange={props.onShopChange}
              disabled={props.collecting}
              searchable={props.shops.length > 6}
              className="w-full"
              placeholder="选择目标店铺"
              options={[
                { value: '', label: '选择目标店铺' },
                ...props.shops.map((s) => ({ value: s.id, label: s.name })),
              ]}
            />
          </div>

          <div className="space-y-1">
            <div className="flex items-center justify-between">
              <Label className="text-xs">水印设置</Label>
              <Link href="/image-processing" className="text-[11px] text-primary hover:underline">
                管理模板
              </Link>
            </div>
            <div className="flex items-center gap-2">
              <label className="inline-flex items-center gap-1.5 text-xs whitespace-nowrap cursor-pointer">
                <input
                  type="checkbox"
                  checked={props.enableWatermark}
                  onChange={(e) => props.onEnableWatermarkChange(e.target.checked)}
                  disabled={props.collecting}
                  className="h-4 w-4 rounded"
                />
                自动加水印
              </label>
              {props.enableWatermark && (
                <SelectMenu
                  value={props.wmTemplateId}
                  onChange={props.onWmTemplateChange}
                  className="flex-1 min-w-0"
                  placeholder="请选择水印模板"
                  options={[
                    { value: '', label: '请选择水印模板' },
                    ...props.wmTemplates.map((t) => ({
                      value: t.id,
                      label: `${t.name}${t.isDefault ? '（默认）' : ''}`,
                    })),
                  ]}
                />
              )}
            </div>
          </div>
        </div>

        <div className="rounded-md border bg-muted/20 p-3 space-y-2.5">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <Label className="text-xs">
              定价模式（以基准 ¥50 为例：售 ¥{samplePreview.sellPrice} / 划线原价 ¥{samplePreview.oldPrice}）
            </Label>
            <div className="flex gap-1.5">
              <button
                type="button"
                onClick={() => props.onPricingModeChange('direct')}
                className={`px-2.5 py-1 rounded border text-xs ${props.pricingMode === 'direct' ? 'border-primary bg-primary/10 font-medium' : 'border-input'}`}
              >
                直出售价（不额外加价）
              </button>
              <button
                type="button"
                onClick={() => props.onPricingModeChange('markup')}
                className={`px-2.5 py-1 rounded border text-xs ${props.pricingMode === 'markup' ? 'border-primary bg-primary/10 font-medium' : 'border-input'}`}
              >
                基准价 + 锚定加价
              </button>
            </div>
          </div>
          <div className="grid grid-cols-3 gap-2">
            {props.pricingMode === 'markup' && (
              <>
                <div>
                  <Label className="text-[11px] text-muted-foreground">加价百分比 (%)</Label>
                  <Input type="number" value={props.publishMarkup} onChange={(e) => props.onMarkupChange(e.target.value)} className="h-8 text-xs" />
                </div>
                <div>
                  <Label className="text-[11px] text-muted-foreground">固定加价 (¥)</Label>
                  <Input type="number" value={props.publishMarkupAmount} onChange={(e) => props.onMarkupAmountChange(e.target.value)} className="h-8 text-xs" />
                </div>
              </>
            )}
            <div>
              <Label className="text-[11px] text-muted-foreground">划线原价倍率（默认 1.35）</Label>
              <Input type="number" step="0.05" value={props.oldPriceMultiplier} onChange={(e) => props.onOldPriceMultiplierChange(e.target.value)} className="h-8 text-xs" />
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <Label className="text-xs">上架模式</Label>
            <div className="grid grid-cols-2 gap-1.5">
              {([['clone', '复制商品', '复刻图片/属性/富文本'], ['follow', '普通跟卖', '仅发布基础字段']] as const).map(([m, t, sub]) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => props.onPublishModeChange(m)}
                  disabled={props.collecting}
                  className={`rounded-md border p-2 text-left ${props.publishMode === m ? 'border-primary bg-primary/5' : 'border-input'}`}
                >
                  <div className="text-xs font-medium">{t}</div>
                  <div className="text-[10px] text-muted-foreground">{sub}</div>
                </button>
              ))}
            </div>
          </div>

          {props.publishMode === 'clone' && (
            <div className="space-y-1.5">
              <Label className="text-xs">品牌策略（防复制禁令）</Label>
              <div className="grid grid-cols-3 gap-1.5">
                {([['none', '无品牌', '推荐白牌'], ['own', '自有品牌', '替换为本店'], ['source', '保留源品牌', '高风险警告']] as const).map(([k, t, sub]) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => props.onBrandModeChange(k)}
                    className={`rounded-md border p-1.5 text-left ${props.brandMode === k ? (k === 'source' ? 'border-destructive bg-destructive/5' : 'border-primary bg-primary/5') : 'border-input'}`}
                  >
                    <div className="text-xs font-medium">{t}</div>
                    <div className="text-[10px] text-muted-foreground">{sub}</div>
                  </button>
                ))}
              </div>
              {props.brandMode === 'own' && (
                <Input value={props.customBrand} onChange={(e) => props.onCustomBrandChange(e.target.value)} placeholder="输入店铺自有品牌名" className="h-8 text-xs" />
              )}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-4 text-xs pt-1">
          {props.publishMode === 'clone' && (
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input type="checkbox" checked={props.copySourceRichMedia} onChange={(e) => props.onCopySourceRichMediaChange(e.target.checked)} className="rounded" />
              复制源商品富文本（自动清洗源品牌词）
            </label>
          )}
          <label className="inline-flex items-center gap-1.5 cursor-pointer">
            <input type="checkbox" checked={props.autoInheritAfterCollect} onChange={(e) => props.onAutoInheritChange(e.target.checked)} className="rounded" />
            采完自动继承源分类/重量/尺寸
          </label>
          <label className="inline-flex items-center gap-1.5 cursor-pointer">
            <input type="checkbox" checked={props.autoPublishAfterCollect} onChange={(e) => props.onAutoPublishChange(e.target.checked)} className="rounded" />
            全自动：采完直接上架（取消勾选则停下换图改款）
          </label>
          {props.randomizeAvailable && (
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input type="checkbox" checked={props.randomOfferIdEnabled} onChange={(e) => props.onRandomOfferIdChange(e.target.checked)} className="rounded" />
              随机货号
            </label>
          )}
        </div>

        {props.collecting && (
          <div className="rounded-md border bg-primary/5 p-3 space-y-1.5 text-xs">
            <div className="flex items-center justify-between font-medium">
              <span>{props.pipelineStep || '采集中...'}</span>
              {props.progress && (
                <span className="font-mono">
                  {props.progress.current} / {props.progress.total}（成功 {props.progress.succeeded} / 失败 {props.progress.failed}）
                </span>
              )}
            </div>
            {props.progress && (
              <>
                <div className="h-1.5 rounded-full bg-muted overflow-hidden">
                  <div
                    className="h-full bg-primary transition-all"
                    style={{ width: `${Math.round((props.progress.current / Math.max(1, props.progress.total)) * 100)}%` }}
                  />
                </div>
                <div className="text-[11px] text-muted-foreground">
                  当前 SKU：{props.progress.sku} · {PHASE_LABELS[props.progress.phase] || props.progress.phase}
                  {props.progress.variantCount ? `（已发现 ${props.progress.variantCount} 个变体）` : ''}
                </div>
              </>
            )}
          </div>
        )}

        <Button size="lg" className="w-full" onClick={props.onStartCollect} disabled={props.collecting || !props.validCount}>
          {props.collecting ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : <Download className="h-4 w-4 mr-2" />}
          {props.collecting
            ? '执行中（实时进度推送，不设固定死超时）...'
            : props.autoPublishAfterCollect
            ? `一键全自动采集并上架 ${props.validCount} 件商品`
            : `开始采集 ${props.validCount} 件商品（采完可改款换图）`}
        </Button>
      </CardContent>
    </Card>
  );
}
