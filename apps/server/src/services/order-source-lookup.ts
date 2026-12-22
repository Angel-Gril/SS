// 订单项 → 货源一键采购链接解析器（支持传统 SupplyGoods.sku 以及精铺回写的 directListing.items[].offerId / productId）

export interface SupplyGoodsSourceRow {
  sku?: string | null;
  sourcePlatform?: string | null;
  sourceUrl?: string | null;
  purchasePrice?: unknown;
  metadata?: unknown;
}

export interface OrderSourceMatch {
  sourcePlatform: string;
  sourcePurchaseUrl: string;
  sourceCostCny: number | null;
}

function asObj(value: unknown): Record<string, any> {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, any>) : {};
}

function buildCanonicalSourceUrl(platform: string, rawUrl: string | null | undefined, sourceProductId: string): string | null {
  const direct = String(rawUrl || '').trim();
  if (/^https?:\/\//i.test(direct)) return direct;
  const pid = String(sourceProductId || '').trim();
  if (!pid) return null;
  const p = String(platform || '').trim().toLowerCase();
  if (p === '1688' && /^\d{6,20}$/.test(pid)) return `https://detail.1688.com/offer/${pid}.html`;
  if (p === 'taobao' && /^\d{6,20}$/.test(pid)) return `https://item.taobao.com/item.htm?id=${pid}`;
  if (p === 'tmall' && /^\d{6,20}$/.test(pid)) return `https://detail.tmall.com/item.htm?id=${pid}`;
  if ((p === 'pinduoduo' || p === 'pdd') && /^\d{6,20}$/.test(pid)) return `https://mobile.yangkeduo.com/goods.html?goods_id=${pid}`;
  return null;
}

export function buildOrderSourceLinkLookup(rows: SupplyGoodsSourceRow[]) {
  const byOfferOrSku = new Map<string, OrderSourceMatch>();
  const byProductId = new Map<string, OrderSourceMatch>();

  for (const row of Array.isArray(rows) ? rows : []) {
    const meta = asObj(row?.metadata);
    const dl = asObj(meta.directListing);
    const platform = String(row?.sourcePlatform || dl.sourcePlatform || meta.sourcePlatform || '').trim().toLowerCase();
    const sourceProductId = String(meta.sourceProductId || dl.sourceProductId || row?.sku || '').trim();
    const url = buildCanonicalSourceUrl(platform, row?.sourceUrl || dl.sourceUrl, sourceProductId);
    if (!url) continue;

    const baseCostNum = Number(row?.purchasePrice);
    const baseCost = Number.isFinite(baseCostNum) && baseCostNum > 0 ? baseCostNum : null;
    const baseMatch: OrderSourceMatch = {
      sourcePlatform: platform || '1688',
      sourcePurchaseUrl: url,
      sourceCostCny: baseCost,
    };

    const sku = String(row?.sku || '').trim();
    if (sku && !byOfferOrSku.has(sku)) byOfferOrSku.set(sku, baseMatch);

    const items = Array.isArray(dl.items) ? dl.items : [];
    for (const rawItem of items) {
      const item = asObj(rawItem);
      const offerId = String(item.offerId || '').trim();
      const pid = String(item.productId || '').trim();
      const itemCostRaw = Number(item.costCny ?? item.purchasePrice);
      const itemCost = Number.isFinite(itemCostRaw) && itemCostRaw > 0 ? itemCostRaw : baseCost;
      const match: OrderSourceMatch = {
        sourcePlatform: platform || '1688',
        sourcePurchaseUrl: url,
        sourceCostCny: itemCost,
      };
      if (offerId) byOfferOrSku.set(offerId, match);
      if (pid) byProductId.set(pid, match);
    }
  }

  return {
    resolve(item: { offer_id?: unknown; offerId?: unknown; sku?: unknown; product_id?: unknown; productId?: unknown }): OrderSourceMatch | null {
      const offerId = String(item?.offer_id ?? item?.offerId ?? '').trim();
      if (offerId && byOfferOrSku.has(offerId)) return byOfferOrSku.get(offerId)!;
      const sku = String(item?.sku ?? '').trim();
      if (sku && byOfferOrSku.has(sku)) return byOfferOrSku.get(sku)!;
      const pid = String(item?.product_id ?? item?.productId ?? '').trim();
      if (pid && byProductId.has(pid)) return byProductId.get(pid)!;
      return null;
    },
  };
}

export function enrichOrderItemsWithSourceLinks<T extends Record<string, any>>(
  items: unknown,
  lookup: ReturnType<typeof buildOrderSourceLinkLookup>,
): Array<T & { sourcePlatform: string | null; sourcePurchaseUrl: string | null; sourceCostCny: number | null }> {
  if (!Array.isArray(items)) return [];
  return items.map((raw) => {
    const item = (raw && typeof raw === 'object' ? raw : {}) as T;
    const hit = lookup.resolve(item);
    return {
      ...item,
      sourcePlatform: hit?.sourcePlatform ?? null,
      sourcePurchaseUrl: hit?.sourcePurchaseUrl ?? null,
      sourceCostCny: hit?.sourceCostCny ?? null,
    };
  });
}
