'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Loader2, Sparkles, Upload } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Table, TableBody, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { toast } from '@/components/ui/use-toast';
import { api } from '@/lib/api';
import { CollectWorkflowTabs } from '@/components/collect-workflow-tabs';
import {
  DEFAULT_BATCH_PREFERENCES,
  hasSourceCategory,
  loadBatchPreferences,
  parseSkuLines,
  saveBatchPreferences,
  sendToExtensionWithProgress,
  type BatchBrandMode,
  type BatchItem,
  type BatchPreferences,
  type BatchPricingMode,
  type BatchProgressState,
  type BatchShop,
} from '@/components/collect-batch/batch-helpers';
import { BatchConfigCard } from '@/components/collect-batch/batch-config-card';
import { BatchItemRows } from '@/components/collect-batch/batch-item-rows';

export default function BatchCollectPage() {
  const [shops, setShops] = useState<BatchShop[]>([]);
  const [wmTemplates, setWmTemplates] = useState<any[]>([]);
  const [prefsLoaded, setPrefsLoaded] = useState(false);

  const [skuInput, setSkuInput] = useState('');
  const [collecting, setCollecting] = useState(false);
  const [progress, setProgress] = useState<BatchProgressState | null>(null);
  const [pipelineStep, setPipelineStep] = useState('');
  const [collected, setCollected] = useState<BatchItem[]>([]);
  const [selectedCollectedIds, setSelectedCollectedIds] = useState<Set<string>>(new Set());
  const [variantPriceOverrides, setVariantPriceOverrides] = useState<Record<string, Record<string, string>>>({});
  const [errors, setErrors] = useState<string[]>([]);

  const [publishShopId, setPublishShopId] = useState(DEFAULT_BATCH_PREFERENCES.shopId);
  const [enableWatermark, setEnableWatermark] = useState(DEFAULT_BATCH_PREFERENCES.enableWatermark);
  const [wmTemplateId, setWmTemplateId] = useState(DEFAULT_BATCH_PREFERENCES.wmTemplateId);
  const [pricingMode, setPricingMode] = useState<BatchPricingMode>(DEFAULT_BATCH_PREFERENCES.pricingMode);
  const [publishMarkup, setPublishMarkup] = useState(DEFAULT_BATCH_PREFERENCES.markupPct);
  const [publishMarkupAmount, setPublishMarkupAmount] = useState(DEFAULT_BATCH_PREFERENCES.markupAmount);
  const [oldPriceMultiplier, setOldPriceMultiplier] = useState(DEFAULT_BATCH_PREFERENCES.oldPriceMultiplier);
  const [publishMode, setPublishMode] = useState<'follow' | 'clone'>(DEFAULT_BATCH_PREFERENCES.publishMode);
  const [brandMode, setBrandMode] = useState<BatchBrandMode>(DEFAULT_BATCH_PREFERENCES.brandMode);
  const [customBrand, setCustomBrand] = useState(DEFAULT_BATCH_PREFERENCES.customBrand);
  const [copySourceRichMedia, setCopySourceRichMedia] = useState(DEFAULT_BATCH_PREFERENCES.copySourceRichMedia);
  const [autoInheritAfterCollect, setAutoInheritAfterCollect] = useState(DEFAULT_BATCH_PREFERENCES.autoInheritAfterCollect);
  const [autoPublishAfterCollect, setAutoPublishAfterCollect] = useState(DEFAULT_BATCH_PREFERENCES.autoPublishAfterCollect);

  const [publishCategoryId, setPublishCategoryId] = useState('');
  const [publishTypeId, setPublishTypeId] = useState('');
  const [publishWeight, setPublishWeight] = useState('500');
  const [publishWidth, setPublishWidth] = useState('100');
  const [publishHeight, setPublishHeight] = useState('100');
  const [publishDepth, setPublishDepth] = useState('100');
  const [publishUseItemCategory, setPublishUseItemCategory] = useState(false);
  const [inheriting, setInheriting] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [randomizeAvailable, setRandomizeAvailable] = useState(false);
  const [randomOfferIdEnabled, setRandomOfferIdEnabled] = useState(true);

  useEffect(() => {
    const saved = loadBatchPreferences();
    setPublishShopId(saved.shopId);
    setEnableWatermark(saved.enableWatermark);
    setWmTemplateId(saved.wmTemplateId);
    setPricingMode(saved.pricingMode);
    setPublishMarkup(saved.markupPct);
    setPublishMarkupAmount(saved.markupAmount);
    setOldPriceMultiplier(saved.oldPriceMultiplier);
    setPublishMode(saved.publishMode);
    setBrandMode(saved.brandMode);
    setCustomBrand(saved.customBrand);
    setCopySourceRichMedia(saved.copySourceRichMedia);
    setAutoInheritAfterCollect(saved.autoInheritAfterCollect);
    setAutoPublishAfterCollect(saved.autoPublishAfterCollect);
    setPrefsLoaded(true);

    if (typeof window !== 'undefined') {
      const poolSkus = new URLSearchParams(window.location.search).get('poolSkus')?.trim() || '';
      if (poolSkus) {
        const lines = poolSkus.split(/[\r\n,;\s]+/).map((s) => s.trim()).filter(Boolean);
        if (lines.length) {
          setSkuInput(lines.join('\n'));
          toast({ title: `已从选品池带入 ${lines.length} 个 SKU` });
        }
      }
    }

    (async () => {
      const [sRes, wRes, rRes] = await Promise.all([
        api.get<BatchShop[]>('/api/shops'),
        api.get<any[]>('/api/watermark-templates'),
        api.get<{ enabled: boolean; randomOfferId: boolean }>('/api/collect/randomize-config'),
      ]);
      if (sRes.code === 1 && sRes.data) {
        const ozonShops = sRes.data.filter((s) => s.platform === 'OZON');
        setShops(ozonShops);
        if (!saved.shopId && ozonShops.length === 1) setPublishShopId(ozonShops[0]!.id);
      }
      if (wRes.code === 1 && wRes.data) {
        setWmTemplates(wRes.data);
        if (!saved.wmTemplateId) {
          const def = wRes.data.find((t) => t.isDefault);
          if (def) setWmTemplateId(def.id);
        }
      }
      if (rRes.code === 1 && rRes.data) {
        setRandomizeAvailable(rRes.data.enabled && rRes.data.randomOfferId);
      }
    })();
  }, []);

  useEffect(() => {
    if (!prefsLoaded) return;
    const prefs: BatchPreferences = {
      shopId: publishShopId,
      enableWatermark,
      wmTemplateId,
      pricingMode,
      markupPct: publishMarkup,
      markupAmount: publishMarkupAmount,
      oldPriceMultiplier,
      publishMode,
      brandMode,
      customBrand,
      copySourceRichMedia,
      autoInheritAfterCollect,
      autoPublishAfterCollect,
    };
    saveBatchPreferences(prefs);
  }, [
    prefsLoaded, publishShopId, enableWatermark, wmTemplateId, pricingMode,
    publishMarkup, publishMarkupAmount, oldPriceMultiplier, publishMode,
    brandMode, customBrand, copySourceRichMedia, autoInheritAfterCollect, autoPublishAfterCollect,
  ]);

  const fetchCollectedBySkus = useCallback(async (skus: string[]): Promise<{ rows: BatchItem[]; matchedBySku: Record<string, string> }> => {
    if (!skus.length) return { rows: [], matchedBySku: {} };
    const res = await api.post<{ rows: BatchItem[]; matchedBySku: Record<string, string> }>('/api/collect/by-skus', { skus });
    if (res.code === 1 && res.data?.rows) {
      return { rows: res.data.rows, matchedBySku: res.data.matchedBySku || {} };
    }
    return { rows: [], matchedBySku: {} };
  }, []);

  const runInheritForItems = useCallback(async (items: BatchItem[], shopId: string) => {
    const productIds = items.map((c) => c.sku || c.sourceProductId).filter((s): s is string => !!s && /^\d+$/.test(s));
    if (!productIds.length) return { ok: false, categoryId: '', typeId: '', rows: items, useItemCategory: false };
    setInheriting(true);
    try {
      const res = await sendToExtensionWithProgress({ type: 'spb-self-hosted:get-listing-data', productIds }, undefined, 120000);
      if (!res?.ok || !Array.isArray(res.data) || !res.data.length) {
        toast({ title: res?.error || '扩展未响应分类继承', variant: 'destructive' });
        return { ok: false, categoryId: '', typeId: '', rows: items, useItemCategory: false };
      }
      const first = res.data.find((d: any) => d.ok && d.descriptionCategoryId);
      if (!first) {
        toast({ title: '未能获取源商品分类属性', variant: 'destructive' });
        return { ok: false, categoryId: '', typeId: '', rows: items, useItemCategory: false };
      }

      const bySku = new Map(items.map((item) => [String(item.sku || item.sourceProductId || ''), item]));
      const saveTasks = res.data.filter((row: any) => row?.ok).map(async (row: any) => {
        const item = bySku.get(String(row.productId || ''));
        if (!item) return false;
        const categoryId = Number(row.descriptionCategoryId) || 0;
        const typeId = Number(row.typeId) || 0;
        if (!categoryId && !typeId && !row.weight && !row.height && !row.width && !row.depth) return false;
        const saved = await api.post<{ updatedAt: string }>('/api/collect/save-customization', {
          id: item.id,
          expectedUpdatedAt: item.updatedAt,
          ...(categoryId ? { categoryId } : {}),
          ...(typeId ? { typeId } : {}),
          ...(row.weight ? { weightG: Number(row.weight) } : {}),
          ...(row.depth ? { lengthMm: Number(row.depth) } : {}),
          ...(row.width ? { widthMm: Number(row.width) } : {}),
          ...(row.height ? { heightMm: Number(row.height) } : {}),
        });
        return saved.code === 1 && Boolean(categoryId && typeId);
      });
      const results = await Promise.all(saveTasks);
      const inheritedCount = results.filter(Boolean).length;

      let resolvedCatId = first.descriptionCategoryId ? String(first.descriptionCategoryId) : '';
      let resolvedTypeId = first.typeId ? String(first.typeId) : '';
      if (!resolvedTypeId && first.descriptionCategoryId && shopId) {
        const typeRes = await api.post<{ autoTypeId: number | null; types: any[] }>('/api/collect/resolve-type-id', {
          shopId,
          descriptionCategoryId: first.descriptionCategoryId,
        });
        if (typeRes.code === 1 && typeRes.data?.autoTypeId) resolvedTypeId = String(typeRes.data.autoTypeId);
        else if (typeRes.code === 1 && typeRes.data?.types?.length) resolvedTypeId = String(typeRes.data.types[0].typeId);
      }

      if (resolvedCatId) setPublishCategoryId(resolvedCatId);
      if (resolvedTypeId) setPublishTypeId(resolvedTypeId);
      if (first.weight) setPublishWeight(String(first.weight));
      if (first.height) setPublishHeight(String(first.height));
      if (first.depth) setPublishDepth(String(first.depth));
      if (first.width) setPublishWidth(String(first.width));
      const useItemCategory = inheritedCount > 0;
      setPublishUseItemCategory(useItemCategory);

      const refreshed = useItemCategory ? (await fetchCollectedBySkus(productIds)).rows : items;
      if (refreshed.length) setCollected(refreshed);
      toast({ title: inheritedCount > 1 ? `已并行继承 ${inheritedCount} 件商品的源分类/尺寸` : '已继承源商品分类/重量/尺寸' });
      return { ok: Boolean(resolvedCatId && resolvedTypeId), categoryId: resolvedCatId, typeId: resolvedTypeId, rows: refreshed.length ? refreshed : items, useItemCategory };
    } finally {
      setInheriting(false);
    }
  }, [fetchCollectedBySkus]);

  const submitPublish = useCallback(async (itemsToPublish: BatchItem[], overrides?: { categoryId?: string; typeId?: string; useItemCategory?: boolean }) => {
    const catId = overrides?.categoryId ?? publishCategoryId;
    const tId = overrides?.typeId ?? publishTypeId;
    const useItemCat = overrides?.useItemCategory ?? publishUseItemCategory;
    if (!itemsToPublish.length) { toast({ title: '请先选择要上架的 SKU', variant: 'destructive' }); return; }
    if (!publishShopId) { toast({ title: '请选择目标 Ozon 店铺', variant: 'destructive' }); return; }
    if (!catId || !tId) { toast({ title: '请先继承或填写分类/类型 ID', variant: 'destructive' }); return; }

    const priceOverridesPayload: Record<string, Record<string, number>> = {};
    for (const item of itemsToPublish) {
      const map = variantPriceOverrides[item.id];
      if (!map) continue;
      const cleaned: Record<string, number> = {};
      for (const [vSku, rawVal] of Object.entries(map)) {
        const num = parseFloat(rawVal);
        if (Number.isFinite(num) && num > 0) cleaned[vSku] = num;
      }
      if (Object.keys(cleaned).length) priceOverridesPayload[item.id] = cleaned;
    }

    setPublishing(true);
    try {
      const res = await api.post('/api/collect/publish-ozon', {
        ids: itemsToPublish.map((c) => c.id),
        shopId: publishShopId,
        categoryId: Number(catId),
        typeId: Number(tId),
        weight: Number(publishWeight) || 500,
        height: Number(publishHeight) || 100,
        depth: Number(publishDepth) || 100,
        width: Number(publishWidth) || 100,
        markupPct: pricingMode === 'direct' ? 0 : (Number(publishMarkup) || 0),
        markupAmount: pricingMode === 'direct' ? 0 : (Number(publishMarkupAmount) || 0),
        mode: publishMode,
        brandMode,
        ...(brandMode === 'own' && customBrand.trim() ? { customBrand: customBrand.trim() } : {}),
        followBrand: brandMode === 'source',
        copySourceRichMedia,
        randomOfferId: randomizeAvailable ? randomOfferIdEnabled : undefined,
        useItemCategory: useItemCat,
        source: 'batch-collect-page',
        ...(Object.keys(priceOverridesPayload).length ? { priceOverrides: priceOverridesPayload } : {}),
      });
      if (res.code === 1) {
        toast({ title: res.msg || '已提交 Ozon 上架' });
        setCollected([]);
        setSelectedCollectedIds(new Set());
        setVariantPriceOverrides({});
        setSkuInput('');
      } else {
        toast({ title: res.msg || '上架失败', variant: 'destructive' });
      }
    } finally {
      setPublishing(false);
    }
  }, [
    publishCategoryId, publishTypeId, publishUseItemCategory, publishShopId, variantPriceOverrides,
    publishWeight, publishHeight, publishDepth, publishWidth, pricingMode, publishMarkup,
    publishMarkupAmount, publishMode, brandMode, customBrand, copySourceRichMedia,
    randomizeAvailable, randomOfferIdEnabled,
  ]);

  async function handleCollect() {
    const { ok, bad } = parseSkuLines(skuInput);
    if (bad.length) {
      toast({ title: `${bad.length} 行格式错误`, description: bad.slice(0, 3).join('；'), variant: 'destructive' });
      return;
    }
    if (!ok.length) { toast({ title: '请输入 SKU、Ozon 链接或 SKU,价格', variant: 'destructive' }); return; }
    if (ok.length > 200) { toast({ title: '单次最多 200 条', variant: 'destructive' }); return; }
    if (enableWatermark && !wmTemplateId) {
      toast({ title: '请先选择水印模板，或取消勾选「自动添加水印」', variant: 'destructive' });
      return;
    }
    if (autoPublishAfterCollect && !publishShopId) {
      toast({ title: '开启全自动上架时，请先选择目标 Ozon 店铺', variant: 'destructive' });
      return;
    }

    setCollecting(true);
    setProgress(null);
    setPipelineStep('正在通过扩展采集 Ozon 商品与多变体...');
    setCollected([]);
    setSelectedCollectedIds(new Set());
    setVariantPriceOverrides({});
    setErrors([]);

    try {
      const productIds = ok.map((p) => p.sku);
      const productUrls = ok.map((p) => p.sourceUrl || '');
      const res = await sendToExtensionWithProgress(
        { type: 'spb-self-hosted:fetch-ozon-product-to-erp', productIds, productUrls, collectMode: 'complete' },
        (p) => setProgress(p),
        120000,
      );
      if (!res?.ok) {
        toast({ title: res?.error || '扩展采集失败', variant: 'destructive' });
        return;
      }
      if (Array.isArray(res.data?.errors)) {
        setErrors(res.data.errors.map((e: any) => `${e.productId}: ${e.error}`));
      }

      setPipelineStep('正在批量读取已采集商品...');
      const { rows, matchedBySku } = await fetchCollectedBySkus(productIds);
      const batchPriceItems: Array<{ id: string; price: number }> = [];
      const seenPriceId = new Set<string>();
      for (const line of ok) {
        if (line.targetPrice == null) continue;
        const rowId = matchedBySku[line.sku];
        if (rowId && !seenPriceId.has(rowId)) {
          seenPriceId.add(rowId);
          batchPriceItems.push({ id: rowId, price: line.targetPrice });
        }
      }
      if (batchPriceItems.length) {
        setPipelineStep(`正在批量应用 ${batchPriceItems.length} 件商品标价...`);
        await api.post('/api/collect/batch-price', { items: batchPriceItems });
      }

      if (enableWatermark && rows.length) {
        const tpl = wmTemplates.find((t) => t.id === wmTemplateId);
        if (tpl) {
          setPipelineStep(`正在为 ${rows.length} 件商品批量添加水印...`);
          const wmRes = await api.post('/api/collect/watermark', {
            ids: rows.map((r) => r.id),
            type: tpl.type,
            text: tpl.text || undefined,
            imageUrl: tpl.imageUrl || undefined,
            position: tpl.position,
            opacity: tpl.opacity,
            fontColor: tpl.fontColor,
            fontSize: tpl.fontSize,
            scale: tpl.scale,
          });
          if (wmRes.code !== 1) {
            toast({ title: `采集完成，但水印失败：${wmRes.msg}`, variant: 'destructive' });
          }
        }
      }

      let finalRows = (await fetchCollectedBySkus(productIds)).rows;
      setCollected(finalRows);
      setSelectedCollectedIds(new Set(finalRows.map((item) => item.id)));

      if (autoInheritAfterCollect && finalRows.length && publishShopId) {
        setPipelineStep('正在自动继承源商品分类/重量/尺寸...');
        const inherited = await runInheritForItems(finalRows, publishShopId);
        finalRows = inherited.rows;
        if (autoPublishAfterCollect && inherited.ok && finalRows.length) {
          setPipelineStep('全自动模式：正在一键提交上架到 Ozon...');
          await submitPublish(finalRows, {
            categoryId: inherited.categoryId,
            typeId: inherited.typeId,
            useItemCategory: inherited.useItemCategory,
          });
          return;
        }
      }
      toast({ title: `已完成 ${finalRows.length} 件商品采集${enableWatermark ? '与水印' : ''}，可在下方展开多变体或改款换图后上架` });
    } finally {
      setCollecting(false);
      setPipelineStep('');
    }
  }

  const handleToggleSelect = useCallback((id: string, checked: boolean) => {
    setSelectedCollectedIds((prev) => {
      const next = new Set(prev);
      if (checked) next.add(id);
      else next.delete(id);
      return next;
    });
  }, []);

  const handleRemoveRow = useCallback((id: string) => {
    setCollected((prev) => prev.filter((r) => r.id !== id));
    setSelectedCollectedIds((prev) => { const n = new Set(prev); n.delete(id); return n; });
  }, []);

  const handleUpdateParentPrice = useCallback(async (id: string, price: number) => {
    const res = await api.put(`/api/collect/${id}`, { purchasePrice: price });
    if (res.code === 1) {
      setCollected((prev) => prev.map((r) => (r.id === id ? { ...r, purchasePrice: String(price) } : r)));
    }
  }, []);

  const handleVariantPriceChange = useCallback((itemId: string, vSku: string, value: string) => {
    setVariantPriceOverrides((prev) => ({
      ...prev,
      [itemId]: { ...(prev[itemId] || {}), [vSku]: value },
    }));
  }, []);

  const handleDeleteVariant = useCallback(async (itemId: string, vSku: string) => {
    const res = await api.delete(`/api/collect/${itemId}/variants/${encodeURIComponent(vSku)}`);
    if (res.code === 1) {
      setCollected((prev) => prev.map((item) => (
        item.id !== itemId ? item : {
          ...item,
          variants: (item.variants || []).filter((v) => String(v.sku || v.productId || '').trim() !== vSku),
        }
      )));
      toast({ title: `已删除变体 ${vSku}` });
    } else {
      toast({ title: res.msg || '删除变体失败', variant: 'destructive' });
    }
  }, []);

  const handleSaveImages = useCallback(async (itemId: string, nextImages: string[]) => {
    const res = await api.put(`/api/collect/${itemId}`, { images: nextImages });
    if (res.code === 1) {
      setCollected((prev) => prev.map((item) => (
        item.id !== itemId ? item : {
          ...item,
          images: nextImages,
          metadata: item.metadata ? { ...item.metadata, watermarkedImages: undefined, watermarkApplied: false } : item.metadata,
        }
      )));
      toast({ title: '已更新改款图片' });
    } else {
      toast({ title: res.msg || '保存图片失败', variant: 'destructive' });
    }
  }, []);

  const previewParse = useMemo(() => parseSkuLines(skuInput), [skuInput]);
  const selectedCollected = useMemo(() => collected.filter((item) => selectedCollectedIds.has(item.id)), [collected, selectedCollectedIds]);
  const allCollectedSelected = collected.length > 0 && selectedCollected.length === collected.length;
  const selectedCategoryReadyCount = selectedCollected.filter(hasSourceCategory).length;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">SKU 批量采集与改款上架</h1>
          <p className="text-muted-foreground text-sm mt-1">
            粘贴 Ozon SKU / 链接（可选带价格）→ 扩展静默后台采集含多变体 → 自动水印/继承类目 → 一键上架或停下换图改款。
          </p>
        </div>
        <CollectWorkflowTabs active="batch" />
      </div>

      <Card>
        <CardContent className="pt-4 pb-4 space-y-3">
          <Label className="text-sm font-medium">
            ① 粘贴 SKU 或 Ozon 链接（每行：<code className="text-xs px-1 py-0.5 bg-muted rounded">SKU,价格</code> 或纯 <code className="text-xs px-1 py-0.5 bg-muted rounded">SKU</code>）
          </Label>
          <textarea
            className="w-full h-32 rounded-md border border-input bg-background px-3 py-2 text-sm font-mono resize-y"
            placeholder={'1502334613,58.00\nhttps://www.ozon.ru/product/example-1502333093/,62.50\n1502333613'}
            value={skuInput}
            onChange={(e) => setSkuInput(e.target.value)}
            disabled={collecting}
          />
          <div className="flex items-center gap-3 text-xs text-muted-foreground flex-wrap">
            <span>识别到 {previewParse.ok.length} 条唯一有效 SKU，{previewParse.bad.length} 条格式错误</span>
            {previewParse.bad.length > 0 && (
              <span className="text-destructive">无效行：{previewParse.bad.slice(0, 2).join('；')}</span>
            )}
            <span className="ml-auto">最多 200 条/次 · 扩展无须手动打开 ozon.ru</span>
          </div>
        </CardContent>
      </Card>

      <BatchConfigCard
        shops={shops}
        wmTemplates={wmTemplates}
        collecting={collecting}
        validCount={previewParse.ok.length}
        pipelineStep={pipelineStep}
        progress={progress}
        publishShopId={publishShopId}
        enableWatermark={enableWatermark}
        wmTemplateId={wmTemplateId}
        pricingMode={pricingMode}
        publishMarkup={publishMarkup}
        publishMarkupAmount={publishMarkupAmount}
        oldPriceMultiplier={oldPriceMultiplier}
        publishMode={publishMode}
        brandMode={brandMode}
        customBrand={customBrand}
        copySourceRichMedia={copySourceRichMedia}
        autoInheritAfterCollect={autoInheritAfterCollect}
        autoPublishAfterCollect={autoPublishAfterCollect}
        randomizeAvailable={randomizeAvailable}
        randomOfferIdEnabled={randomOfferIdEnabled}
        onShopChange={setPublishShopId}
        onEnableWatermarkChange={setEnableWatermark}
        onWmTemplateChange={setWmTemplateId}
        onPricingModeChange={setPricingMode}
        onMarkupChange={setPublishMarkup}
        onMarkupAmountChange={setPublishMarkupAmount}
        onOldPriceMultiplierChange={setOldPriceMultiplier}
        onPublishModeChange={setPublishMode}
        onBrandModeChange={setBrandMode}
        onCustomBrandChange={setCustomBrand}
        onCopySourceRichMediaChange={setCopySourceRichMedia}
        onAutoInheritChange={setAutoInheritAfterCollect}
        onAutoPublishChange={setAutoPublishAfterCollect}
        onRandomOfferIdChange={setRandomOfferIdEnabled}
        onStartCollect={handleCollect}
      />

      {errors.length > 0 && (
        <div className="rounded-md border border-destructive/40 bg-destructive/5 p-3 text-xs text-destructive space-y-1">
          <div className="font-medium">部分 SKU 采集失败（{errors.length}）</div>
          {errors.slice(0, 6).map((err, i) => <div key={i} className="font-mono">{err}</div>)}
        </div>
      )}

      {collected.length > 0 && (
        <Card>
          <CardContent className="pt-4 pb-4 space-y-4">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <div>
                <Label className="text-sm font-medium">③ SKU 改款与多变体工作台（{collected.length} 件）</Label>
                <p className="text-xs text-muted-foreground mt-0.5">
                  已选 {selectedCollected.length} 件，{selectedCategoryReadyCount} 件已带源分类
                </p>
              </div>
              <div className="flex items-center gap-2">
                <Button type="button" size="sm" variant="outline" onClick={() => void runInheritForItems(collected, publishShopId)} disabled={inheriting || !publishShopId}>
                  {inheriting ? <Loader2 className="h-3.5 w-3.5 animate-spin mr-1" /> : <Sparkles className="h-3.5 w-3.5 mr-1" />}
                  重新继承分类/尺寸
                </Button>
                <button type="button" onClick={() => { setCollected([]); setSelectedCollectedIds(new Set()); }} className="text-xs text-muted-foreground hover:text-destructive">
                  全部清空
                </button>
              </div>
            </div>

            <div className="overflow-x-auto border rounded-md">
              <Table>
                <TableHeader>
                  <TableRow className="bg-slate-900 hover:bg-slate-900">
                    <TableHead className="w-10 text-slate-100">
                      <input type="checkbox" className="rounded border-slate-500" checked={allCollectedSelected} onChange={(e) => setSelectedCollectedIds(e.target.checked ? new Set(collected.map((i) => i.id)) : new Set())} aria-label="选中全部 SKU" />
                    </TableHead>
                    <TableHead className="min-w-[280px] text-slate-100">SKU / 变体 / 改款换图</TableHead>
                    <TableHead className="text-right text-slate-100">价格 (¥)</TableHead>
                    <TableHead className="text-right text-slate-100">跟卖最低价</TableHead>
                    <TableHead className="text-right text-slate-100">月销量</TableHead>
                    <TableHead className="text-right text-slate-100">月销售额</TableHead>
                    <TableHead className="text-right text-slate-100">退货/取消率</TableHead>
                    <TableHead className="text-right text-slate-100">重量/尺寸</TableHead>
                    <TableHead className="w-10" />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {collected.map((item) => (
                    <BatchItemRows
                      key={item.id}
                      item={item}
                      selected={selectedCollectedIds.has(item.id)}
                      pricingMode={pricingMode}
                      markupPct={Number(publishMarkup) || 0}
                      markupAmount={Number(publishMarkupAmount) || 0}
                      oldPriceMultiplier={Number(oldPriceMultiplier) || 1.35}
                      variantPriceOverrides={variantPriceOverrides[item.id] || {}}
                      onToggleSelect={handleToggleSelect}
                      onRemoveRow={handleRemoveRow}
                      onUpdateParentPrice={handleUpdateParentPrice}
                      onVariantPriceChange={handleVariantPriceChange}
                      onDeleteVariant={handleDeleteVariant}
                      onSaveImages={handleSaveImages}
                    />
                  ))}
                </TableBody>
              </Table>
            </div>

            <div className="grid grid-cols-2 md:grid-cols-6 gap-2 pt-2 border-t">
              <div><Label className="text-[11px] text-muted-foreground">分类 ID</Label><Input value={publishCategoryId} onChange={(e) => { setPublishUseItemCategory(false); setPublishCategoryId(e.target.value); }} type="number" className="h-8 text-xs" /></div>
              <div><Label className="text-[11px] text-muted-foreground">类型 ID</Label><Input value={publishTypeId} onChange={(e) => { setPublishUseItemCategory(false); setPublishTypeId(e.target.value); }} type="number" className="h-8 text-xs" /></div>
              <div><Label className="text-[11px] text-muted-foreground">默认重 (g)</Label><Input value={publishWeight} onChange={(e) => setPublishWeight(e.target.value)} type="number" className="h-8 text-xs" /></div>
              <div><Label className="text-[11px] text-muted-foreground">长 (mm)</Label><Input value={publishDepth} onChange={(e) => setPublishDepth(e.target.value)} type="number" className="h-8 text-xs" /></div>
              <div><Label className="text-[11px] text-muted-foreground">宽 (mm)</Label><Input value={publishWidth} onChange={(e) => setPublishWidth(e.target.value)} type="number" className="h-8 text-xs" /></div>
              <div><Label className="text-[11px] text-muted-foreground">高 (mm)</Label><Input value={publishHeight} onChange={(e) => setPublishHeight(e.target.value)} type="number" className="h-8 text-xs" /></div>
            </div>

            <Button size="lg" className="w-full" onClick={() => void submitPublish(selectedCollected)} disabled={publishing || !selectedCollected.length || !publishShopId || !publishCategoryId || !publishTypeId}>
              {publishing ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : <Upload className="h-4 w-4 mr-2" />}
              {publishing ? '上架中...' : `一键上架选中 ${selectedCollected.length} 件到 Ozon`}
            </Button>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
