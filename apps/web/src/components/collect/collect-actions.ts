import { api } from '@/lib/api';
import { parseFiniteNumberOrDefault } from '@/lib/collect-publish-pricing';
import type { CollectedItem } from './collect-types';

export function sendToExtension(message: any, timeoutMs = 30000): Promise<any> {
  return new Promise((resolve) => {
    const requestId = Date.now() + '-' + Math.random().toString(36).slice(2);
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    function finish(response: any) {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      window.removeEventListener('message', onMessage);
      resolve(response);
    }
    function onMessage(event: MessageEvent) {
      if (event.source !== window) return;
      if (!event.data || event.data.direction !== 'ss-erp:from-extension') return;
      if (event.data.requestId !== requestId) return;
      finish(event.data.response);
    }
    window.addEventListener('message', onMessage);
    window.postMessage({ direction: 'ss-erp:to-extension', requestId, message }, '*');
    timer = setTimeout(() => {
      finish({ ok: false, error: '扩展未响应，请确认已安装并启用 SS ERP 扩展' });
    }, timeoutMs);
  });
}

export function buildPublishOzonPayload(params: {
  selectedIds: Set<string>;
  variantPriceOverrides: Record<string, Record<string, string>>;
  offerIdOverrides: Record<string, string>;
  variantOfferIdOverrides: Record<string, Record<string, string>>;
  publishShopId: string;
  publishCategoryId: string;
  publishTypeId: string;
  publishWeight: string;
  publishHeight: string;
  publishDepth: string;
  publishWidth: string;
  publishMarkup: string;
  publishMarkupAmount: string;
  publishMode: 'follow' | 'clone';
  autoFallbackCrossCountryToClone?: boolean;
  publishBrandMode: 'none' | 'own' | 'source';
  publishCustomBrand: string;
  copySourceRichMedia?: boolean;
  randomOfferIdEnabled: boolean;
  useItemCategory: boolean;
}) {
  const {
    selectedIds,
    variantPriceOverrides,
    offerIdOverrides,
    variantOfferIdOverrides,
    publishShopId,
    publishCategoryId,
    publishTypeId,
    publishWeight,
    publishHeight,
    publishDepth,
    publishWidth,
    publishMarkup,
    publishMarkupAmount,
    publishMode,
    autoFallbackCrossCountryToClone = false,
    publishBrandMode,
    publishCustomBrand,
    copySourceRichMedia = true,
    randomOfferIdEnabled,
    useItemCategory,
  } = params;

  const priceOverrides: Record<string, Record<string, number>> = {};
  for (const id of selectedIds) {
    const overrides = variantPriceOverrides[id];
    if (!overrides) continue;
    const cleaned: Record<string, number> = {};
    for (const [sku, val] of Object.entries(overrides)) {
      const num = parseFloat(val);
      if (Number.isFinite(num) && num > 0) cleaned[sku] = num;
    }
    if (Object.keys(cleaned).length) priceOverrides[id] = cleaned;
  }

  const offerIds: Record<string, string> = {};
  const variantOfferIds: Record<string, Record<string, string>> = {};
  for (const id of selectedIds) {
    const offerId = offerIdOverrides[id]?.trim();
    if (offerId) offerIds[id] = offerId;
    const variantOverrides = variantOfferIdOverrides[id] || {};
    const cleanedVariants = Object.fromEntries(
      Object.entries(variantOverrides)
        .map(([sku, value]) => [sku, value.trim()])
        .filter(([, value]) => value),
    );
    if (Object.keys(cleanedVariants).length) variantOfferIds[id] = cleanedVariants;
  }

  return {
    ids: Array.from(selectedIds),
    shopId: publishShopId,
    categoryId: Number(publishCategoryId),
    typeId: Number(publishTypeId),
    weight: Number(publishWeight) || 500,
    height: Number(publishHeight) || 100,
    depth: Number(publishDepth) || 100,
    width: Number(publishWidth) || 100,
    markupPct: parseFiniteNumberOrDefault(publishMarkup, 0),
    markupAmount: parseFiniteNumberOrDefault(publishMarkupAmount, 0),
    mode: publishMode,
    ...(autoFallbackCrossCountryToClone ? { autoFallbackCrossCountryToClone: true } : {}),
    brandMode: publishBrandMode,
    ...(publishBrandMode === 'own' && publishCustomBrand.trim() ? { customBrand: publishCustomBrand.trim() } : {}),
    followBrand: publishBrandMode === 'source',
    copySourceRichMedia,
    randomOfferId: randomOfferIdEnabled,
    useItemCategory,
    source: 'collect-page',
    ...(Object.keys(priceOverrides).length ? { priceOverrides } : {}),
    ...(Object.keys(offerIds).length ? { offerIds } : {}),
    ...(Object.keys(variantOfferIds).length ? { variantOfferIds } : {}),
  };
}

export interface AutoInheritOutcome {
  ok: boolean;
  errorTitle?: string;
  successTitle?: string;
  warnings: string[];
  inheritedCount: number;
  categoryId?: string;
  typeId?: string;
  weight?: string;
  height?: string;
  depth?: string;
  width?: string;
}

export async function runAutoInheritFromOzon(
  selected: CollectedItem[],
  publishShopId: string,
): Promise<AutoInheritOutcome> {
  const productIds = selected.map((i) => i.sku).filter((s): s is string => !!s && /^\d+$/.test(s));
  if (!productIds.length) {
    return { ok: false, errorTitle: '所选商品无有效的数字 SKU（product_id）', warnings: [], inheritedCount: 0 };
  }
  const res = await sendToExtension({ type: 'spb-self-hosted:get-listing-data', productIds });
  if (!res.ok || !Array.isArray(res.data) || !res.data.length) {
    return {
      ok: false,
      errorTitle: res.error || '扩展未响应，请确认已打开 seller.ozon.ru',
      warnings: [],
      inheritedCount: 0,
    };
  }
  const first = res.data.find((d: any) => d.ok && d.descriptionCategoryId);
  if (!first) {
    return {
      ok: false,
      errorTitle: `继承失败: ${res.data[0]?.error || '未能获取分类属性'}`,
      warnings: [],
      inheritedCount: 0,
    };
  }

  const selectedBySku = new Map(selected.map((item) => [String(item.sku || ''), item]));
  const warnings: string[] = [];
  let inheritedCount = 0;
  for (const row of res.data) {
    if (!row?.ok) continue;
    const item = selectedBySku.get(String(row.productId || ''));
    if (!item) continue;
    const categoryId = Number(row.descriptionCategoryId) || 0;
    const typeId = Number(row.typeId) || 0;
    if (!categoryId && !typeId && !row.weight && !row.height && !row.width && !row.depth) continue;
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
    if (saved.code !== 1) {
      warnings.push(saved.msg || `${item.title} 继承保存失败`);
      continue;
    }
    if (categoryId && typeId) inheritedCount++;
  }

  const base: AutoInheritOutcome = {
    ok: true,
    warnings,
    inheritedCount,
    categoryId: first.descriptionCategoryId ? String(first.descriptionCategoryId) : undefined,
    weight: first.weight ? String(first.weight) : undefined,
    height: first.height ? String(first.height) : undefined,
    depth: first.depth ? String(first.depth) : undefined,
    width: first.width ? String(first.width) : undefined,
  };

  if (first.typeId) {
    base.typeId = String(first.typeId);
    base.successTitle = inheritedCount > 1
      ? `已分别继承 ${inheritedCount} 件商品的源分类/尺寸`
      : '已从源商品继承属性（通过扩展）';
    return base;
  }

  if (first.descriptionCategoryId && publishShopId) {
    const typeRes = await api.post<{ types: { typeId: number; typeName: string }[]; autoTypeId: number | null }>(
      '/api/collect/resolve-type-id',
      { shopId: publishShopId, descriptionCategoryId: first.descriptionCategoryId },
    );
    if (typeRes.code === 1 && typeRes.data?.autoTypeId) {
      base.typeId = String(typeRes.data.autoTypeId);
      base.successTitle = inheritedCount > 1
        ? `已分别继承 ${inheritedCount} 件商品的源分类/尺寸`
        : '已从源商品继承属性（含自动匹配 type_id）';
      return base;
    }
    if (typeRes.code === 1 && typeRes.data?.types?.length) {
      base.typeId = String(typeRes.data.types[0]!.typeId);
      base.successTitle = inheritedCount > 1
        ? `已分别继承 ${inheritedCount} 件商品的源分类/尺寸`
        : `已继承分类，type_id 有 ${typeRes.data.types.length} 个选项，已选第一个`;
      return base;
    }
  }

  base.successTitle = inheritedCount > 1
    ? `已分别继承 ${inheritedCount} 件商品的源分类/尺寸，部分 type_id 需补齐`
    : '已继承分类/重量/尺寸，type_id 需手动从分类树获取';
  return base;
}

export async function runEnrichItemsFromOzon(selected: CollectedItem[]): Promise<{
  ok: boolean;
  enriched: number;
  error?: string;
}> {
  const productIds = selected.map((i) => i.sku).filter((s): s is string => !!s && /^\d+$/.test(s));
  if (!productIds.length) {
    return { ok: false, enriched: 0, error: '所选商品无有效的数字 SKU' };
  }
  const res = await sendToExtension({ type: 'spb-self-hosted:fetch-ozon-product-batch', productIds });
  if (!res.ok || !Array.isArray(res.data)) {
    return { ok: false, enriched: 0, error: res.error || '扩展补全失败' };
  }
  let enriched = 0;
  for (const r of res.data) {
    if (!r.ok || !r.data) continue;
    const item = selected.find((i) => i.sku === String(r.data.productId));
    if (!item) continue;
    await api.put(`/api/collect/${item.id}`, {
      title: r.data.title,
      images: r.data.images,
      sourceUrl: r.data.url,
    });
    enriched++;
  }
  return { ok: true, enriched };
}
