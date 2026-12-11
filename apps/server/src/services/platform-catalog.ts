import type { PrismaClient } from '@prisma/client';
import type { OzonImportItem } from './ozon-client.js';

export interface CatalogPricingInput {
  supplyPriceCny: number;
  suggestedPriceCny: number;
  markupPct?: number | null;
  customSellPriceCny?: number | null;
}

export interface CatalogPricingResult {
  supplyPriceCny: number;
  sellPriceCny: number;
  oldPriceCny: number;
  markupPct: number;
  estimatedProfitCny: number;
  marginPct: number;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * 计算平台货盘上架到 Ozon 的售价、折扣前原价与预估毛利：
 * - 支持自定义售价 > 按加价率计算 > 沿用平台建议价；
 * - 自动守住 Ozon 低价商品（<=25）最小折扣差 >= 3 的规则。
 */
export function computeCatalogListingPricing(input: CatalogPricingInput): CatalogPricingResult {
  const supply = Math.max(0.01, round2(Number(input.supplyPriceCny) || 0));
  const suggested = Math.max(supply, round2(Number(input.suggestedPriceCny) || supply * 2));

  let sellPriceCny: number;
  if (input.customSellPriceCny != null && Number.isFinite(Number(input.customSellPriceCny)) && Number(input.customSellPriceCny) > 0) {
    sellPriceCny = round2(Number(input.customSellPriceCny));
  } else if (input.markupPct != null && Number.isFinite(Number(input.markupPct)) && Number(input.markupPct) >= 0) {
    sellPriceCny = round2(supply * (1 + Number(input.markupPct) / 100));
  } else {
    sellPriceCny = suggested;
  }

  // Ozon 要求 old_price 严格大于 price；<=25 时差价至少 >= 3，其余默认加价 ~35%
  const rawOld = sellPriceCny <= 25
    ? Math.ceil(sellPriceCny + 3)
    : Math.ceil(sellPriceCny * 1.35);
  const oldPriceCny = Math.max(round2(sellPriceCny + 3), rawOld);

  const estimatedProfitCny = round2(sellPriceCny - supply);
  const marginPct = sellPriceCny > 0 ? round2((estimatedProfitCny / sellPriceCny) * 100) : 0;
  const effectiveMarkupPct = supply > 0 ? round2(((sellPriceCny - supply) / supply) * 100) : 0;

  return {
    supplyPriceCny: supply,
    sellPriceCny,
    oldPriceCny,
    markupPct: effectiveMarkupPct,
    estimatedProfitCny,
    marginPct,
  };
}

export interface CatalogItemForImport {
  skuCode: string;
  titleRu: string;
  descriptionRu?: string | null;
  images: unknown;
  ozonCategoryId: number;
  ozonTypeId: number;
  ozonAttributes?: unknown;
  weightG: number;
  widthMm: number;
  heightMm: number;
  depthMm: number;
}

/** 将平台精选货盘转为标准 Ozon /v3/product/import 载荷（零生图等待，秒级直发）。 */
export function buildCatalogOzonImportItem(input: {
  item: CatalogItemForImport;
  offerId: string;
  sellPriceCny: number;
  oldPriceCny: number;
  currency?: string;
}): OzonImportItem {
  const { item, offerId, sellPriceCny, oldPriceCny } = input;
  const images = (Array.isArray(item.images) ? item.images : [])
    .map((u) => String(u || '').trim())
    .filter((u) => /^https?:\/\//i.test(u))
    .slice(0, 15);
  if (!images.length) {
    throw new Error('货盘商品缺少公网主图，无法直接上架到 Ozon');
  }

  const rawAttrs = Array.isArray(item.ozonAttributes) ? item.ozonAttributes : [];
  const attributes: NonNullable<OzonImportItem['attributes']> = rawAttrs
    .filter((a): a is Record<string, unknown> => Boolean(a && typeof a === 'object' && Number((a as any).id) > 0))
    .map((a) => ({
      id: Number(a.id),
      ...(a.complex_id != null ? { complex_id: Number(a.complex_id) } : { complex_id: 0 }),
      values: Array.isArray(a.values)
        ? a.values.map((v: any) => ({
            ...(Number(v?.dictionary_value_id) > 0 ? { dictionary_value_id: Number(v.dictionary_value_id) } : {}),
            value: String(v?.value ?? '').trim(),
          })).filter((v) => v.value || v.dictionary_value_id)
        : [],
    }))
    .filter((a) => a.values.length > 0);

  if (!attributes.some((a) => a.id === 85)) {
    attributes.push({ id: 85, complex_id: 0, values: [{ value: 'Нет бренда' }] });
  }
  if (item.descriptionRu && !attributes.some((a) => a.id === 4191)) {
    attributes.push({ id: 4191, complex_id: 0, values: [{ value: String(item.descriptionRu).slice(0, 5000) }] });
  }

  return {
    description_category_id: Number(item.ozonCategoryId),
    type_id: Number(item.ozonTypeId),
    name: String(item.titleRu || '').trim().slice(0, 500),
    offer_id: String(offerId || '').trim().slice(0, 100),
    price: String(sellPriceCny),
    old_price: String(oldPriceCny),
    vat: '0',
    dimension_unit: 'mm',
    weight_unit: 'g',
    weight: Math.max(10, Math.round(Number(item.weightG) || 300)),
    width: Math.max(10, Math.round(Number(item.widthMm) || 180)),
    height: Math.max(10, Math.round(Number(item.heightMm) || 60)),
    depth: Math.max(10, Math.round(Number(item.depthMm) || 240)),
    images,
    attributes,
    currency_code: (input.currency || 'CNY').toUpperCase(),
    ...(item.descriptionRu ? { description: String(item.descriptionRu).slice(0, 5000) } : {}),
  };
}

export interface CatalogOrderAttribution {
  purchasePlatform: 'platform_catalog';
  purchaseOrderId: string;
  purchaseAmount: number;
}

/**
 * 订单同步时按 (shopId, offer_id) 自动匹配平台货盘分销铺货记录：
 * 命中后自动标记为 platform_catalog 代发并带出供货总成本。
 */
export async function matchCatalogDistributionForPosting(
  db: Pick<PrismaClient, 'catalogDistributionListing'>,
  shopId: string,
  products: Array<{ offer_id?: string | null; quantity?: number | null }>,
): Promise<CatalogOrderAttribution | null> {
  if (!shopId || !Array.isArray(products) || !products.length) return null;
  const offerIds = Array.from(new Set(
    products.map((p) => String(p?.offer_id || '').trim()).filter(Boolean),
  ));
  if (!offerIds.length) return null;

  const matched = await db.catalogDistributionListing.findMany({
    where: { shopId, offerId: { in: offerIds } },
    include: { catalogItem: { select: { skuCode: true, titleZh: true } } },
  });
  if (!matched.length) return null;

  const byOffer = new Map(matched.map((row) => [row.offerId, row]));
  let totalSupplyCost = 0;
  const skuCodes: string[] = [];
  for (const prod of products) {
    const offerId = String(prod?.offer_id || '').trim();
    const row = byOffer.get(offerId);
    if (!row) continue;
    const qty = Math.max(1, Number(prod?.quantity) || 1);
    totalSupplyCost += Number(row.lockedSupplyPriceCny) * qty;
    if (row.catalogItem?.skuCode && !skuCodes.includes(row.catalogItem.skuCode)) {
      skuCodes.push(row.catalogItem.skuCode);
    }
  }
  if (!skuCodes.length) return null;

  return {
    purchasePlatform: 'platform_catalog',
    purchaseOrderId: skuCodes.join(',').slice(0, 120),
    purchaseAmount: round2(totalSupplyCost),
  };
}
