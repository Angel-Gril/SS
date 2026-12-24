export type OzonSourceSellerOrigin = 'crossborder' | 'russia_local' | 'unknown';

export interface OzonSellerOriginInspectable {
  id?: string;
  title?: string;
  sourcePlatform?: unknown;
  salesSchema?: unknown;
  isCrossborder?: unknown;
  sourceSellerOrigin?: unknown;
  deliveryText?: unknown;
  metadata?: Record<string, unknown> | null;
}

const CROSSBORDER_SCHEMA_RE = /(?:cross\s*-?\s*border|global|abroad|rfbs[_\s-]*cn|china|cn[_\s-]*fbs|海外|跨境|中国发货)/i;
const RUSSIA_LOCAL_SCHEMA_RE = /^(?:fbo|fbs|rfbs|real[_\s-]*fbs|express|ru[_\s-]*(?:fbo|fbs))$/i;
const CROSSBORDER_TEXT_RE = /(?:доставк[а-я\s]*из-за\s+рубеж|из-за\s+рубеж|from\s+abroad|cross\s*-?\s*border|ozon\s+global|跨境发货|海外直邮|中国大陆发货)/i;
const RUSSIA_LOCAL_TEXT_RE = /(?:склад[а-я\s]*ozon|доставка\s+со\s+склада\s+ozon|россия\s*\(fbo\)|俄罗斯本土|俄仓发货)/i;

function readObject(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function normalizeExplicitOrigin(value: unknown): OzonSourceSellerOrigin | null {
  const raw = String(value ?? '').trim().toLowerCase();
  if (raw === 'crossborder' || raw === 'cross_border' || raw === 'china_crossborder' || raw === 'global') {
    return 'crossborder';
  }
  if (raw === 'russia_local' || raw === 'ru_local' || raw === 'local' || raw === 'domestic_ru') {
    return 'russia_local';
  }
  return null;
}

/**
 * 推断 Ozon 源商品卡归属卖家的国家类型（中国/海外跨境 vs 俄罗斯本土）。
 * 注意：商品属性 id:4389（原产国=中国）不能用于推断卖家国籍，因为俄罗斯本土卖家同样大量销售中国产商品。
 */
export function inferOzonSourceSellerOrigin(input: OzonSellerOriginInspectable | null | undefined): OzonSourceSellerOrigin {
  if (!input || typeof input !== 'object') return 'unknown';
  const meta = readObject(input.metadata);
  const insights = readObject(meta.ozonInsights);
  const rawSource = readObject(meta.rawSourceProduct);

  const explicit = normalizeExplicitOrigin(input.sourceSellerOrigin)
    ?? normalizeExplicitOrigin(meta.sourceSellerOrigin)
    ?? normalizeExplicitOrigin(insights.sourceSellerOrigin);
  if (explicit) return explicit;

  const explicitBool = input.isCrossborder ?? meta.isCrossborder ?? insights.isCrossborder ?? rawSource.isCrossborder;
  if (explicitBool === true) return 'crossborder';
  if (explicitBool === false) return 'russia_local';

  const schemaCandidates = [
    input.salesSchema,
    meta.salesSchema,
    insights.salesSchema,
    rawSource.salesSchema,
  ]
    .map((v) => String(v ?? '').trim())
    .filter(Boolean);

  for (const schema of schemaCandidates) {
    if (CROSSBORDER_SCHEMA_RE.test(schema)) return 'crossborder';
    if (RUSSIA_LOCAL_SCHEMA_RE.test(schema)) return 'russia_local';
  }

  const deliveryCandidates = [
    input.deliveryText,
    meta.deliveryText,
    meta.shippingText,
    insights.deliveryText,
    rawSource.deliveryText,
  ]
    .map((v) => String(v ?? '').trim())
    .filter(Boolean);

  for (const text of deliveryCandidates) {
    if (CROSSBORDER_TEXT_RE.test(text)) return 'crossborder';
    if (RUSSIA_LOCAL_TEXT_RE.test(text)) return 'russia_local';
  }

  return 'unknown';
}

export interface FollowSellerOriginRiskSummary {
  totalOzonItems: number;
  russiaLocalCount: number;
  crossborderCount: number;
  unknownCount: number;
  russiaLocalIds: string[];
  shouldRecommendClone: boolean;
}

export function summarizeFollowSellerOriginRisk(
  items: ReadonlyArray<OzonSellerOriginInspectable>,
): FollowSellerOriginRiskSummary {
  let totalOzonItems = 0;
  let russiaLocalCount = 0;
  let crossborderCount = 0;
  let unknownCount = 0;
  const russiaLocalIds: string[] = [];

  for (const item of items) {
    const meta = readObject(item.metadata);
    const platform = String(item.sourcePlatform ?? meta.sourcePlatform ?? 'ozon').trim().toLowerCase();
    if (platform && platform !== 'ozon') continue;
    totalOzonItems += 1;
    const origin = inferOzonSourceSellerOrigin(item);
    if (origin === 'russia_local') {
      russiaLocalCount += 1;
      if (item.id) russiaLocalIds.push(String(item.id));
    } else if (origin === 'crossborder') {
      crossborderCount += 1;
    } else {
      unknownCount += 1;
    }
  }

  return {
    totalOzonItems,
    russiaLocalCount,
    crossborderCount,
    unknownCount,
    russiaLocalIds,
    shouldRecommendClone: russiaLocalCount > 0,
  };
}
