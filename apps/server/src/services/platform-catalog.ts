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

/** 将平台精选货盘转为标准 Ozon /v3/product/import 载荷（零生图等待，秒级直发；支持按店铺轮换首图防跨店撞款）。 */
export function buildCatalogOzonImportItem(input: {
  item: CatalogItemForImport;
  offerId: string;
  sellPriceCny: number;
  oldPriceCny: number;
  currency?: string;
  imageRotateOffset?: number;
}): OzonImportItem {
  const { item, offerId, sellPriceCny, oldPriceCny } = input;
  const rawImages = (Array.isArray(item.images) ? item.images : [])
    .map((u) => String(u || '').trim())
    .filter((u) => /^https?:\/\//i.test(u))
    .slice(0, 15);
  if (!rawImages.length) {
    throw new Error('货盘商品缺少公网主图，无法直接上架到 Ozon');
  }
  const offset = rawImages.length > 1 && Number.isFinite(Number(input.imageRotateOffset))
    ? ((Math.floor(Number(input.imageRotateOffset)) % rawImages.length) + rawImages.length) % rawImages.length
    : 0;
  const images = offset > 0
    ? [...rawImages.slice(offset), ...rawImages.slice(0, offset)]
    : rawImages;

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

export interface CatalogRefreshClient {
  getImportInfo: (taskId: number | string) => Promise<any>;
  getProductInfoList?: (productIds: number[]) => Promise<any[]>;
  getWarehouseList?: () => Promise<Array<{ warehouse_id: number; status?: string }>>;
  updateStock: (stocks: { offer_id: string; product_id: number; stock: number; warehouse_id: number }[]) => Promise<{ result: unknown[] }>;
}

const TRANSIENT_STOCK_ERROR_RE = /PRODUCT_IS_NOT_CREATED|TOO_FREQUENT|Stock is updated too frequently|RATE_LIMIT|TEMPORARILY_UNAVAILABLE|PRODUCT_NOT_FOUND|not created|try again/i;

/** 识别 Ozon 刚建品后约 60~90 秒冷却期内的瞬态库存写入错误（应保持 submitted 自动重试，而非标成无仓终态）。 */
export function isTransientOzonStockWriteError(errors: unknown): boolean {
  if (!Array.isArray(errors) || !errors.length) return false;
  return errors.some((entry: any) => {
    const text = `${String(entry?.code || '')} ${String(entry?.message || '')}`.trim();
    return Boolean(text && TRANSIENT_STOCK_ERROR_RE.test(text));
  });
}

export interface RefreshSubmittedCatalogListingsResult {
  checked: number;
  activated: number;
  importedNoWarehouse: number;
  failed: number;
  pending: number;
}

const DEFAULT_INITIAL_DISTRIBUTION_STOCK = 20;

/**
 * 回查已提交到 Ozon 的平台货盘分销记录（status = submitted / imported_no_warehouse）：
 * - 查 /v1/product/import/info 获取审核与建品结果；
 * - 建品成功（imported 且 product_id > 0）后自动挑选活跃仓写入初始可售库存并标为 active；
 * - 无可用活跃仓时标为 imported_no_warehouse，后续同步仓库后再次刷新可自动补库存开售；
 * - 失败时标为 failed 并写入明确错误说明。
 */
export async function refreshSubmittedCatalogListings(params: {
  db: Pick<PrismaClient, 'catalogDistributionListing' | 'shop' | 'warehouse'>;
  decryptKey: (encrypted: string) => string;
  createClient: (opts: { clientId: string; apiKey: string }) => CatalogRefreshClient;
  userId?: string;
  limit?: number;
}): Promise<RefreshSubmittedCatalogListingsResult> {
  const { db, decryptKey, createClient, userId, limit = 20 } = params;
  const rows = await db.catalogDistributionListing.findMany({
    where: {
      ...(userId ? { userId } : {}),
      status: { in: ['submitted', 'imported_no_warehouse'] },
      ozonTaskId: { not: null },
    },
    include: {
      catalogItem: { select: { stockAvailable: true } },
    },
    orderBy: { updatedAt: 'asc' },
    take: Math.min(Math.max(1, limit), 50),
  });

  const summary: RefreshSubmittedCatalogListingsResult = {
    checked: rows.length,
    activated: 0,
    importedNoWarehouse: 0,
    failed: 0,
    pending: 0,
  };
  if (!rows.length) return summary;

  const shopIds = Array.from(new Set(rows.map((r) => r.shopId)));
  const shops = await db.shop.findMany({
    where: { id: { in: shopIds }, platform: 'OZON', status: 'ACTIVE' },
    select: { id: true, clientId: true, apiKeyEncrypted: true },
  });
  const shopMap = new Map(shops.map((s) => [s.id, s]));
  const clientCache = new Map<string, CatalogRefreshClient>();
  const warehouseCache = new Map<string, number | null>();

  async function resolveWarehouseId(shopId: string, client: CatalogRefreshClient): Promise<number | null> {
    if (warehouseCache.has(shopId)) return warehouseCache.get(shopId) ?? null;
    const localWh = await db.warehouse.findFirst({
      where: { shopId, status: { in: ['created', 'working', 'active'] } },
      orderBy: { createdAt: 'asc' },
      select: { platformWarehouseId: true },
    });
    if (localWh?.platformWarehouseId && Number(localWh.platformWarehouseId) > 0) {
      const id = Number(localWh.platformWarehouseId);
      warehouseCache.set(shopId, id);
      return id;
    }
    if (typeof client.getWarehouseList === 'function') {
      try {
        const remoteList = await client.getWarehouseList();
        const usable = (remoteList || []).find((w) => Number(w?.warehouse_id) > 0 && w.status !== 'disabled' && w.status !== 'blocked');
        if (usable) {
          const id = Number(usable.warehouse_id);
          warehouseCache.set(shopId, id);
          return id;
        }
      } catch {
        // 忽略远端查仓异常，交由无仓分支安全降级
      }
    }
    warehouseCache.set(shopId, null);
    return null;
  }

  for (const row of rows) {
    const shop = shopMap.get(row.shopId);
    if (!shop?.clientId || !shop.apiKeyEncrypted || !row.ozonTaskId) {
      summary.pending += 1;
      continue;
    }

    let client = clientCache.get(shop.id);
    if (!client) {
      client = createClient({ clientId: shop.clientId, apiKey: decryptKey(shop.apiKeyEncrypted) });
      clientCache.set(shop.id, client);
    }

    try {
      const rawInfo = await client.getImportInfo(Number(row.ozonTaskId) || row.ozonTaskId);
      const items = Array.isArray(rawInfo?.items)
        ? rawInfo.items
        : Array.isArray(rawInfo?.result?.items)
        ? rawInfo.result.items
        : [];
      const item = items.find((i: any) => i?.offer_id === row.offerId) || items[0];
      if (!item || item.status === 'pending' || item.status === 'processing') {
        summary.pending += 1;
        continue;
      }

      const itemErrors = Array.isArray(item.errors) ? item.errors : [];
      if (item.status === 'failed' || (itemErrors.length > 0 && item.status !== 'imported')) {
        const msg = itemErrors
          .map((e: any) => e?.message || e?.description || e?.code)
          .filter(Boolean)
          .join('；') || `Ozon 导入失败 (${item.status})`;
        await db.catalogDistributionListing.update({
          where: { id: row.id },
          data: {
            ...(Number(item.product_id) > 0 ? { ozonProductId: String(item.product_id) } : {}),
            status: 'failed',
            errorMessage: msg.slice(0, 400),
          },
        });
        summary.failed += 1;
        continue;
      }

      const productId = Number(item.product_id) || Number(row.ozonProductId) || 0;
      if (item.status === 'imported' && productId > 0) {
        if (typeof client.getProductInfoList === 'function') {
          try {
            const liveDetails = await client.getProductInfoList([productId]);
            const detail = Array.isArray(liveDetails) ? liveDetails[0] : null;
            if (detail) {
              const liveErrors = Array.isArray(detail.errors) ? detail.errors : [];
              const fatalErrors = liveErrors.filter((e: any) => String(e?.level || '').toUpperCase() === 'ERROR_LEVEL_ERROR');
              if (fatalErrors.length > 0) {
                const fatalMsg = fatalErrors
                  .map((e: any) => e?.texts?.description || e?.message || e?.code)
                  .filter(Boolean)
                  .join('；') || 'Ozon 审核拒绝';
                await db.catalogDistributionListing.update({
                  where: { id: row.id },
                  data: {
                    ozonProductId: String(productId),
                    status: 'failed',
                    errorMessage: fatalMsg.slice(0, 400),
                  },
                });
                summary.failed += 1;
                continue;
              }
              const hasMintedSku = Number(detail.sku) > 0
                || (Array.isArray(detail.sources) && detail.sources.some((s: any) => Number(s?.sku) > 0))
                || ['Готов к продаже', 'Продаётся'].includes(String(detail?.statuses?.status_name || ''));
              if (!hasMintedSku) {
                await db.catalogDistributionListing.update({
                  where: { id: row.id },
                  data: {
                    ozonProductId: String(productId),
                    status: 'submitted',
                    errorMessage: 'Ozon 已建品，正在审核生成 SKU，完成后将自动写库存开售',
                  },
                });
                summary.pending += 1;
                continue;
              }
            }
          } catch {
            // 读取商品详情瞬态异常时不阻断后续库存探测
          }
        }

        const warehouseId = await resolveWarehouseId(shop.id, client);
        if (!warehouseId) {
          await db.catalogDistributionListing.update({
            where: { id: row.id },
            data: {
              ozonProductId: String(productId),
              status: 'imported_no_warehouse',
              errorMessage: 'Ozon 已建品，但该店铺未找到可用活跃仓库，请同步仓库后点击刷新以自动设库存开售',
            },
          });
          summary.importedNoWarehouse += 1;
          continue;
        }

        const initialStock = Math.min(
          Math.max(1, Number((row as any).catalogItem?.stockAvailable) || DEFAULT_INITIAL_DISTRIBUTION_STOCK),
          DEFAULT_INITIAL_DISTRIBUTION_STOCK,
        );
        const stockResp = await client.updateStock([{
          offer_id: row.offerId,
          product_id: productId,
          stock: initialStock,
          warehouse_id: warehouseId,
        }]);
        const stockEntry = Array.isArray(stockResp?.result) ? (stockResp.result[0] as any) : null;
        const stockErrors = Array.isArray(stockEntry?.errors) ? stockEntry.errors : [];
        if (stockErrors.length > 0 || stockEntry?.updated === false) {
          const stockMsg = stockErrors.map((e: any) => e?.message || e?.code).filter(Boolean).join('；') || 'Ozon 库存尚未就绪';
          if (isTransientOzonStockWriteError(stockErrors) || (stockEntry?.updated === false && stockErrors.length === 0)) {
            await db.catalogDistributionListing.update({
              where: { id: row.id },
              data: {
                ozonProductId: String(productId),
                status: 'submitted',
                errorMessage: `Ozon 已建品，等待冷却期后自动补库存：${stockMsg}`.slice(0, 400),
              },
            });
            summary.pending += 1;
            continue;
          }
          await db.catalogDistributionListing.update({
            where: { id: row.id },
            data: {
              ozonProductId: String(productId),
              status: 'imported_no_warehouse',
              errorMessage: `Ozon 已建品，但写入库存失败：${stockMsg}`.slice(0, 400),
            },
          });
          summary.importedNoWarehouse += 1;
          continue;
        }

        await db.catalogDistributionListing.update({
          where: { id: row.id },
          data: {
            ozonProductId: String(productId),
            status: 'active',
            errorMessage: null,
          },
        });
        summary.activated += 1;
        continue;
      }

      summary.pending += 1;
    } catch {
      summary.pending += 1;
    }
  }

  return summary;
}

export interface SellerFulfillmentSettlement {
  sellerId: string;
  sellerName: string;
  sellerEmail: string;
  orderCount: number;
  validOrderCount: number;
  shippedCount: number;
  pendingShipCount: number;
  totalSupplyCostCny: number;
}

/** 按卖家聚合平台货盘代发订单数与应结供货总成本（排除已取消订单）。 */
export function summarizeCatalogFulfillmentBySeller(
  orders: Array<{
    status: string;
    domesticStatus?: string | null;
    purchaseAmount?: unknown;
    shop?: { userId?: string; user?: { id: string; nickname?: string | null; email?: string | null } | null } | null;
  }>,
): SellerFulfillmentSettlement[] {
  const bySeller = new Map<string, SellerFulfillmentSettlement>();
  for (const ord of orders) {
    const sellerId = ord.shop?.user?.id || ord.shop?.userId || 'unknown';
    const current = bySeller.get(sellerId) || {
      sellerId,
      sellerName: ord.shop?.user?.nickname || ord.shop?.user?.email || sellerId,
      sellerEmail: ord.shop?.user?.email || '',
      orderCount: 0,
      validOrderCount: 0,
      shippedCount: 0,
      pendingShipCount: 0,
      totalSupplyCostCny: 0,
    };
    current.orderCount += 1;
    if (ord.status !== 'cancelled') {
      current.validOrderCount += 1;
      current.totalSupplyCostCny = round2(current.totalSupplyCostCny + (Number(ord.purchaseAmount) || 0));
      if (ord.domesticStatus === 'shipped' || ord.domesticStatus === 'in_transit' || ord.domesticStatus === 'received') {
        current.shippedCount += 1;
      } else {
        current.pendingShipCount += 1;
      }
    }
    bySeller.set(sellerId, current);
  }
  return Array.from(bySeller.values()).sort((a, b) => b.totalSupplyCostCny - a.totalSupplyCostCny);
}
