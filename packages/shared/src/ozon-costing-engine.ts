export const UNIFIED_COSTING_ENGINE_VERSION = 'm63-unified-costing-v2';

export const DEFAULT_UNIFIED_COSTING_CONFIG = Object.freeze({
  vatPct: 22,
  targetMarginPct: 20,
  maxMarginPct: 80,
  commissionPct: 18,
  domesticFeeCny: 3,
  otherRatePct: 3,
  cnyToRubRate: 12.5,
  minValidQuotes: 3,
  lowerDeviationPct: -45,
  upperDeviationPct: 80,
  maxQuotesInPool: 12,
  minViablePurchaseCostCny: 3,
});

export interface PreSearchPurchaseBudgetInput {
  ozonPriceRub?: number | null;
  ozonPriceCny?: number | null;
  cnyToRubRate?: number | null;
  weightGrams?: number | null;
  lengthMm?: number | null;
  widthMm?: number | null;
  heightMm?: number | null;
  shippingCnyOverride?: number | null;
  commissionPct?: number | null;
  vatPct?: number | null;
  domesticFeeCny?: number | null;
  otherRatePct?: number | null;
  targetMarginPct?: number | null;
  minViablePurchaseCostCny?: number | null;
}

export interface PreSearchPurchaseBudgetResult {
  ozonPriceRub: number;
  sellPriceCny: number;
  cnyToRubRate: number;
  shipping: CrossborderShippingEstimate;
  commissionPct: number;
  commissionCny: number;
  vatPct: number;
  vatAmountCny: number;
  domesticFeeCny: number;
  otherFeeCny: number;
  targetMarginPct: number;
  targetProfitCny: number;
  maxBreakEvenPurchaseCostCny: number;
  maxAcceptablePurchaseCostCny: number;
  minViablePurchaseCostCny: number;
  shouldPrune: boolean;
  pruneReason: string;
}

export interface QuotePoolResult {
  finalPriceCny: number | null;
  tier: 'tier1_filtered_average' | 'tier2_middle_median' | 'tier3_average_without_extremes' | 'none';
  sortedPrices: number[];
  pricesWithoutExtremes: number[];
  avgWithoutExtremes: number | null;
  validPrices: number[];
  removedPrices: number[];
  confidence: 'high' | 'medium' | 'low';
}

export interface QuantitySpecRiskResult {
  ozonQuantity: number | null;
  supplierQuantity: number | null;
  needsReview: boolean;
  reason: string;
  ozonSpecs: string[];
  supplierSpecs: string[];
}

export interface CrossborderShippingEstimate {
  shippingCny: number;
  tierKey: 'extra_small' | 'standard_small' | 'economy_budget' | 'standard_big' | 'fallback_default';
  tierLabel: string;
  estimated: boolean;
  chargeableWeightG: number;
}

export interface UnifiedCostingInput {
  ozonPriceRub?: number | null;
  ozonPriceCny?: number | null;
  cnyToRubRate?: number | null;
  purchaseCostCny?: number | null;
  supplierQuotePricesCny?: ReadonlyArray<number> | null;
  weightGrams?: number | null;
  lengthMm?: number | null;
  widthMm?: number | null;
  heightMm?: number | null;
  shippingCnyOverride?: number | null;
  commissionPct?: number | null;
  vatPct?: number | null;
  domesticFeeCny?: number | null;
  otherRatePct?: number | null;
  targetMarginPct?: number | null;
  maxMarginPct?: number | null;
  ozonTitle?: string | null;
  supplierTitle?: string | null;
}

export type CostingDecisionVerdict = 'RECOMMEND' | 'REVIEW' | 'REJECT';

export interface UnifiedCostingResult {
  engineVersion: string;
  ozonPriceRub: number;
  sellPriceCny: number;
  cnyToRubRate: number;
  purchaseCostCny: number;
  quotePool: QuotePoolResult | null;
  shipping: CrossborderShippingEstimate;
  commissionPct: number;
  commissionCny: number;
  vatPct: number;
  vatAmountCny: number;
  domesticFeeCny: number;
  otherFeeCny: number;
  totalCostBeforeVatCny: number;
  totalCostAfterVatCny: number;
  profitBeforeVatCny: number;
  marginBeforeVatPct: number;
  profitAfterVatCny: number;
  marginAfterVatPct: number;
  profitAfterVatRub: number;
  suggestedSellPriceCny: number | null;
  suggestedSellPriceRub: number | null;
  maxBreakEvenPurchaseCostCny: number;
  maxAcceptablePurchaseCostCny: number;
  priceDeviationPct: number | null;
  quantityRisk: QuantitySpecRiskResult;
  verdict: CostingDecisionVerdict;
  verdictLabel: string;
  allowListing: boolean;
  confidence: 'high' | 'medium' | 'low';
  riskFlags: string[];
  reason: string;
}

const r2 = (n: number): number => Math.round((n + (n >= 0 ? 1e-9 : -1e-9)) * 100) / 100;
const r1 = (n: number): number => Math.round((n + (n >= 0 ? 1e-9 : -1e-9)) * 10) / 10;

function toPositiveNumber(value: unknown): number | null {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function toNonNegativeNumber(value: unknown, fallback: number): number {
  if (value === null || value === undefined || value === '') return fallback;
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

/**
 * 含税倒算俄跨境 VAT：税额 = 含税售价 × r / (1 + r)。
 * 与 apps/server/src/routes/finance.ts 与 extensions/ss-erp/shared/ozon/jingpu-pricing.js 完全同口径。
 */
export function computeInclusiveVatCny(sellPriceCny: number, vatPct: number): number {
  const sell = Math.max(0, Number(sellPriceCny) || 0);
  const pct = Math.max(0, Math.min(50, Number(vatPct) || 0));
  if (!(sell > 0) || !(pct > 0)) return 0;
  const rate = pct / 100;
  return r2((sell * rate) / (1 + rate));
}

/**
 * 移植自 OzonFast (ai_purchase_price_calculator + mingshao_quote_template) 的多报价去极值采购价池：
 * 1. 取前 maxQuotes（默认 12）条正数报价；
 * 2. 排序，>2 条时去除最低和最高价；
 * 3. 计算去极值均价 avgWithoutExtremes；
 * 4. 过滤出落在 ±40% 区间内的有效报价；
 * 5. Tier1：有效报价均值；Tier2（原始 ≥4）：去极值中位数；Tier3：去极值均值。
 */
export function calculateQuotePoolPrice(
  rawPrices: ReadonlyArray<number>,
  options: { maxQuotes?: number } = {},
): QuotePoolResult {
  const maxQuotes = Math.max(1, Math.min(30, options.maxQuotes ?? DEFAULT_UNIFIED_COSTING_CONFIG.maxQuotesInPool));
  const validInput: number[] = [];
  for (const raw of rawPrices || []) {
    const n = Number(raw);
    if (Number.isFinite(n) && n > 0) {
      validInput.push(r2(n));
      if (validInput.length >= maxQuotes) break;
    }
  }
  if (!validInput.length) {
    return {
      finalPriceCny: null,
      tier: 'none',
      sortedPrices: [],
      pricesWithoutExtremes: [],
      avgWithoutExtremes: null,
      validPrices: [],
      removedPrices: [],
      confidence: 'low',
    };
  }

  const sortedPrices = [...validInput].sort((a, b) => a - b);
  const pricesWithoutExtremes = sortedPrices.length > 2 ? sortedPrices.slice(1, -1) : [...sortedPrices];
  const avgWithoutExtremes = pricesWithoutExtremes.reduce((sum, p) => sum + p, 0) / pricesWithoutExtremes.length;
  const lower = avgWithoutExtremes * 0.6;
  const upper = avgWithoutExtremes * 1.4;
  const validPrices = pricesWithoutExtremes.filter((p) => p >= lower && p <= upper);
  const removedPrices = pricesWithoutExtremes.filter((p) => p < lower || p > upper);

  let finalPriceCny: number;
  let tier: QuotePoolResult['tier'];

  if (validPrices.length > 0) {
    finalPriceCny = r2(validPrices.reduce((sum, p) => sum + p, 0) / validPrices.length);
    tier = 'tier1_filtered_average';
  } else if (sortedPrices.length >= 4 && pricesWithoutExtremes.length > 0) {
    const mid = Math.floor(pricesWithoutExtremes.length / 2);
    const medianVal = pricesWithoutExtremes.length % 2 === 1
      ? pricesWithoutExtremes[mid]!
      : (pricesWithoutExtremes[mid - 1]! + pricesWithoutExtremes[mid]!) / 2;
    finalPriceCny = r2(medianVal);
    tier = 'tier2_middle_median';
  } else {
    finalPriceCny = r2(avgWithoutExtremes);
    tier = 'tier3_average_without_extremes';
  }

  const effectiveCount = validPrices.length || pricesWithoutExtremes.length;
  const confidence: QuotePoolResult['confidence'] = effectiveCount >= DEFAULT_UNIFIED_COSTING_CONFIG.minValidQuotes
    ? 'high'
    : effectiveCount >= 2
      ? 'medium'
      : 'low';

  return {
    finalPriceCny,
    tier,
    sortedPrices,
    pricesWithoutExtremes,
    avgWithoutExtremes: r2(avgWithoutExtremes),
    validPrices,
    removedPrices,
    confidence,
  };
}

const COUNT_PATTERNS = [
  /(?<![\d.,])(\d{1,3})\s*(?:шт\.?|штук|pcs?|pieces?|片|个|只|件|套|枚|包|条|张|瓶|支)(?![a-zа-я])/iu,
  /(?:набор|комплект)\s*(?:из)?\s*(\d{1,3})/iu,
  /(\d{1,3})\s*(?:个装|件套|片装|只装|枚装|套装|包装|支装|瓶装|条装|张装)/u,
];
const SET_WORDS_RE = /(?:набор|комплект|\bset\b|\bkit\b|套装|组合装|礼盒装|多件装|整套)/iu;
const WEIGHT_SPEC_RE = /(?<![\d.,])(\d{1,5}(?:[.,]\d{1,2})?)\s*(kg|кг|公斤|千克|g|гр|г|克)(?![a-zа-я])/giu;
const CAPACITY_SPEC_RE = /(?<![\d.,])(\d{1,5}(?:[.,]\d{1,2})?)\s*(ml|мл|毫升|l|л|升)(?![a-zа-я])/giu;
const DIM_SPEC_RE = /(?<![\d.,])(\d{1,4}(?:[.,]\d{1,2})?)\s*(?:x|х|×|\*)\s*(\d{1,4}(?:[.,]\d{1,2})?)(?:\s*(?:x|х|×|\*)\s*(\d{1,4}(?:[.,]\d{1,2})?))?\s*(mm|毫米|cm|厘米|см|m|м|米)?/giu;

function extractCountHint(text: string): { quantity: number | null; hasSetWord: boolean } {
  const raw = String(text || '').trim();
  if (!raw) return { quantity: null, hasSetWord: false };
  const hasSetWord = SET_WORDS_RE.test(raw);
  for (const re of COUNT_PATTERNS) {
    const m = raw.match(re);
    if (m?.[1]) {
      const q = Number(m[1]);
      if (Number.isInteger(q) && q >= 1 && q <= 500) {
        return { quantity: q, hasSetWord };
      }
    }
  }
  return { quantity: null, hasSetWord };
}

interface ScalarSpec {
  kind: 'weight' | 'capacity';
  baseValue: number;
  label: string;
}

function extractScalarSpecs(text: string): ScalarSpec[] {
  const raw = String(text || '').trim();
  if (!raw) return [];
  const out: ScalarSpec[] = [];
  for (const m of raw.matchAll(WEIGHT_SPEC_RE)) {
    const val = Number(String(m[1] || '').replace(',', '.'));
    const unit = String(m[2] || '').toLowerCase();
    if (!(val > 0)) continue;
    const isKg = unit === 'kg' || unit === 'кг' || unit === '公斤' || unit === '千克';
    out.push({ kind: 'weight', baseValue: isKg ? val * 1000 : val, label: `${val}${unit}` });
  }
  for (const m of raw.matchAll(CAPACITY_SPEC_RE)) {
    const val = Number(String(m[1] || '').replace(',', '.'));
    const unit = String(m[2] || '').toLowerCase();
    if (!(val > 0)) continue;
    const isL = unit === 'l' || unit === 'л' || unit === '升';
    out.push({ kind: 'capacity', baseValue: isL ? val * 1000 : val, label: `${val}${unit}` });
  }
  return out;
}

function extractDimLabels(text: string): string[] {
  const raw = String(text || '').trim();
  if (!raw) return [];
  const labels: string[] = [];
  for (const m of raw.matchAll(DIM_SPEC_RE)) {
    const parts = [m[1], m[2], m[3]].filter(Boolean).join('x');
    labels.push(`${parts}${m[4] || ''}`);
  }
  return labels.slice(0, 3);
}

/**
 * 移植自 OzonFast (match/quantity_risk.py)：检测多件装/套装件数及重量/容量规格差异。
 */
export function analyzeQuantityAndSpecRisk(
  ozonText?: string | null,
  supplierText?: string | null,
): QuantitySpecRiskResult {
  const ozonRaw = String(ozonText || '').trim();
  const supRaw = String(supplierText || '').trim();
  const ozonCount = extractCountHint(ozonRaw);
  const supCount = extractCountHint(supRaw);
  const ozonScalars = extractScalarSpecs(ozonRaw);
  const supScalars = extractScalarSpecs(supRaw);
  const ozonDims = extractDimLabels(ozonRaw);
  const supDims = extractDimLabels(supRaw);

  const reasons: string[] = [];
  if (ozonCount.quantity && supCount.quantity && ozonCount.quantity !== supCount.quantity) {
    reasons.push(`Ozon 疑似 ${ozonCount.quantity} 件装，货源疑似 ${supCount.quantity} 件装`);
  } else if (ozonCount.quantity && ozonCount.quantity > 1 && !supCount.quantity) {
    reasons.push(`Ozon 疑似 ${ozonCount.quantity} 件装，货源件数未明确`);
  } else if (supCount.quantity && supCount.quantity > 1 && !ozonCount.quantity) {
    reasons.push(`货源疑似 ${supCount.quantity} 件装，Ozon 件数未明确`);
  }

  if (ozonCount.hasSetWord && !ozonCount.quantity && !supCount.hasSetWord) {
    reasons.push('Ozon 标题疑似套装但货源未体现套装');
  }

  for (const kind of ['weight', 'capacity'] as const) {
    const oFirst = ozonScalars.find((s) => s.kind === kind);
    const sFirst = supScalars.find((s) => s.kind === kind);
    if (oFirst && sFirst) {
      const diff = Math.abs(oFirst.baseValue - sFirst.baseValue) / Math.max(oFirst.baseValue, sFirst.baseValue);
      if (diff > 0.35) {
        const label = kind === 'weight' ? '重量' : '容量';
        reasons.push(`${label}规格差异较大（Ozon ${oFirst.label} vs 货源 ${sFirst.label}）`);
      }
    }
  }

  return {
    ozonQuantity: ozonCount.quantity,
    supplierQuantity: supCount.quantity,
    needsReview: reasons.length > 0,
    reason: reasons.join('；'),
    ozonSpecs: [...ozonScalars.map((s) => s.label), ...ozonDims],
    supplierSpecs: [...supScalars.map((s) => s.label), ...supDims],
  };
}

/**
 * 基于真实重量(g)、尺寸(mm) 与售价(CNY) 估算跨境运费档（对齐 GUOO/RETS Standard 主力运费结构）。
 */
export function estimateCrossborderShipping(params: {
  weightGrams?: number | null;
  lengthMm?: number | null;
  widthMm?: number | null;
  heightMm?: number | null;
  sellPriceCny?: number | null;
  shippingCnyOverride?: number | null;
}): CrossborderShippingEstimate {
  const override = toPositiveNumber(params.shippingCnyOverride);
  const weightG = toPositiveNumber(params.weightGrams);
  const sellCny = toPositiveNumber(params.sellPriceCny) ?? 0;

  let chargeableWeightG = weightG ?? 300;
  let hasEffectiveWeight = Boolean(weightG);
  const l = toPositiveNumber(params.lengthMm);
  const w = toPositiveNumber(params.widthMm);
  const h = toPositiveNumber(params.heightMm);
  if (l && w && h) {
    const volWeightG = Math.round(((l / 10) * (w / 10) * (h / 10)) / 12000 * 1000);
    if (volWeightG > 0 && (!weightG || volWeightG > weightG)) {
      chargeableWeightG = volWeightG;
      hasEffectiveWeight = true;
    }
  }

  if (override !== null) {
    return {
      shippingCny: r2(override),
      tierKey: 'standard_small',
      tierLabel: '自定义/外部运费',
      estimated: false,
      chargeableWeightG,
    };
  }

  if (!hasEffectiveWeight) {
    return {
      shippingCny: 18,
      tierKey: 'fallback_default',
      tierLabel: '缺重默认估算(¥18)',
      estimated: true,
      chargeableWeightG: 300,
    };
  }

  const weightKg = chargeableWeightG / 1000;
  if (chargeableWeightG <= 500 && (sellCny <= 0 || sellCny <= 136)) {
    return {
      shippingCny: r2(3.12 + weightKg * 36.4),
      tierKey: 'extra_small',
      tierLabel: 'Extra Small 轻小件',
      estimated: false,
      chargeableWeightG,
    };
  }
  if (chargeableWeightG <= 2000 && sellCny <= 635) {
    return {
      shippingCny: r2(8.5 + weightKg * 34.0),
      tierKey: 'standard_small',
      tierLabel: 'Standard Small 小件',
      estimated: false,
      chargeableWeightG,
    };
  }
  if (sellCny <= 136 && chargeableWeightG > 500) {
    return {
      shippingCny: r2(10.5 + weightKg * 26.5),
      tierKey: 'economy_budget',
      tierLabel: 'Economy Budget 经济大件',
      estimated: false,
      chargeableWeightG,
    };
  }
  return {
    shippingCny: r2(18.0 + weightKg * 31.0),
    tierKey: 'standard_big',
    tierLabel: 'Standard Big 大件/高客单',
    estimated: false,
    chargeableWeightG,
  };
}

/**
 * 搜前预算反算与剪枝：在发起图搜之前，仅基于 Ozon 售价、重量/运费、VAT、佣金、杂费和目标毛利率，
 * 倒算出「保本最高采购价」与「达标最高可接受采购价」。若即使拿货价压到阈值以下仍不达标，
 * 直接 0 成本剪枝跳过图搜，避免浪费图搜额度与风控预算。
 */
export function computePreSearchPurchaseBudget(
  input: PreSearchPurchaseBudgetInput,
): PreSearchPurchaseBudgetResult {
  const cnyToRubRate = toPositiveNumber(input.cnyToRubRate) ?? DEFAULT_UNIFIED_COSTING_CONFIG.cnyToRubRate;
  const vatPct = Math.min(50, Math.max(0, toNonNegativeNumber(input.vatPct, DEFAULT_UNIFIED_COSTING_CONFIG.vatPct)));
  const commissionPct = Math.min(60, Math.max(0, toNonNegativeNumber(input.commissionPct, DEFAULT_UNIFIED_COSTING_CONFIG.commissionPct)));
  const domesticFeeCny = toNonNegativeNumber(input.domesticFeeCny, DEFAULT_UNIFIED_COSTING_CONFIG.domesticFeeCny);
  const otherRatePct = Math.min(30, Math.max(0, toNonNegativeNumber(input.otherRatePct, DEFAULT_UNIFIED_COSTING_CONFIG.otherRatePct)));
  const targetMarginPct = Math.min(80, Math.max(0, toNonNegativeNumber(input.targetMarginPct, DEFAULT_UNIFIED_COSTING_CONFIG.targetMarginPct)));
  const minViablePurchaseCostCny = toNonNegativeNumber(
    input.minViablePurchaseCostCny,
    DEFAULT_UNIFIED_COSTING_CONFIG.minViablePurchaseCostCny,
  );

  const rawRub = toPositiveNumber(input.ozonPriceRub);
  const rawCny = toPositiveNumber(input.ozonPriceCny);
  const sellPriceCny = rawRub ? r2(rawRub / cnyToRubRate) : (rawCny ?? 0);
  const ozonPriceRub = rawRub ?? (rawCny ? r2(rawCny * cnyToRubRate) : 0);

  const shipping = estimateCrossborderShipping({
    weightGrams: input.weightGrams,
    lengthMm: input.lengthMm,
    widthMm: input.widthMm,
    heightMm: input.heightMm,
    sellPriceCny,
    shippingCnyOverride: input.shippingCnyOverride,
  });

  const commissionCny = r2(sellPriceCny * (commissionPct / 100));
  const otherFeeCny = r2(sellPriceCny * (otherRatePct / 100));
  const vatAmountCny = computeInclusiveVatCny(sellPriceCny, vatPct);
  const targetProfitCny = r2(sellPriceCny * (targetMarginPct / 100));

  const maxBreakEvenPurchaseCostCny = sellPriceCny > 0
    ? r2(sellPriceCny - shipping.shippingCny - domesticFeeCny - commissionCny - otherFeeCny - vatAmountCny)
    : 0;
  const maxAcceptablePurchaseCostCny = sellPriceCny > 0
    ? r2(maxBreakEvenPurchaseCostCny - targetProfitCny)
    : 0;

  let shouldPrune = false;
  let pruneReason = '';

  if (!(sellPriceCny > 0)) {
    shouldPrune = true;
    pruneReason = '缺少 Ozon 售价，搜前剪枝跳过图搜';
  } else if (!shipping.estimated) {
    if (maxBreakEvenPurchaseCostCny <= 0) {
      shouldPrune = true;
      pruneReason = `0 元拿货含 ${vatPct}% VAT 仍亏损（保本采购上限 ¥${maxBreakEvenPurchaseCostCny.toFixed(2)}），搜前剪枝跳过图搜`;
    } else if (maxAcceptablePurchaseCostCny <= minViablePurchaseCostCny) {
      shouldPrune = true;
      pruneReason = `达标最高采购价仅 ¥${maxAcceptablePurchaseCostCny.toFixed(2)}（≤ 剪枝阈值 ¥${minViablePurchaseCostCny.toFixed(2)}），搜前剪枝跳过图搜`;
    }
  } else {
    // 缺重时按理论最低运费档（¥3.12）做乐观兜底，避免误杀轻小件；连最低运费都达不到阈值才剪枝
    const optimisticMaxAcceptable = r2(
      sellPriceCny - 3.12 - domesticFeeCny - commissionCny - otherFeeCny - vatAmountCny - targetProfitCny,
    );
    if (optimisticMaxAcceptable <= minViablePurchaseCostCny) {
      shouldPrune = true;
      pruneReason = `即使按最低轻小件运费(¥3.12)估算，达标最高采购价仅 ¥${optimisticMaxAcceptable.toFixed(2)}（≤ ¥${minViablePurchaseCostCny.toFixed(2)}），搜前剪枝跳过图搜`;
    }
  }

  return {
    ozonPriceRub: r2(ozonPriceRub),
    sellPriceCny: r2(sellPriceCny),
    cnyToRubRate,
    shipping,
    commissionPct,
    commissionCny,
    vatPct,
    vatAmountCny,
    domesticFeeCny: r2(domesticFeeCny),
    otherFeeCny,
    targetMarginPct,
    targetProfitCny,
    maxBreakEvenPurchaseCostCny,
    maxAcceptablePurchaseCostCny,
    minViablePurchaseCostCny: r2(minViablePurchaseCostCny),
    shouldPrune,
    pruneReason,
  };
}

/**
 * 统一含税多因子核价引擎（前后端 + 批量 Excel 清单 + 服务端重算唯一真源）。
 */
export function computeUnifiedOzonCosting(input: UnifiedCostingInput): UnifiedCostingResult {
  const cnyToRubRate = toPositiveNumber(input.cnyToRubRate) ?? DEFAULT_UNIFIED_COSTING_CONFIG.cnyToRubRate;
  const vatPct = Math.min(50, Math.max(0, toNonNegativeNumber(input.vatPct, DEFAULT_UNIFIED_COSTING_CONFIG.vatPct)));
  const commissionPct = Math.min(60, Math.max(0, toNonNegativeNumber(input.commissionPct, DEFAULT_UNIFIED_COSTING_CONFIG.commissionPct)));
  const domesticFeeCny = toNonNegativeNumber(input.domesticFeeCny, DEFAULT_UNIFIED_COSTING_CONFIG.domesticFeeCny);
  const otherRatePct = Math.min(30, Math.max(0, toNonNegativeNumber(input.otherRatePct, DEFAULT_UNIFIED_COSTING_CONFIG.otherRatePct)));
  const targetMarginPct = Math.min(80, Math.max(0, toNonNegativeNumber(input.targetMarginPct, DEFAULT_UNIFIED_COSTING_CONFIG.targetMarginPct)));
  const maxMarginPct = Math.min(95, Math.max(targetMarginPct + 10, toNonNegativeNumber(input.maxMarginPct, DEFAULT_UNIFIED_COSTING_CONFIG.maxMarginPct)));

  const rawRub = toPositiveNumber(input.ozonPriceRub);
  const rawCny = toPositiveNumber(input.ozonPriceCny);
  // 同时存在 RUB 原价和旧估算 CNY 时，优先按实时汇率由 RUB 原价现算，避免过时估算覆盖实时汇率
  const sellPriceCny = rawRub ? r2(rawRub / cnyToRubRate) : (rawCny ?? 0);
  const ozonPriceRub = rawRub ?? (rawCny ? r2(rawCny * cnyToRubRate) : 0);

  const quotePool = Array.isArray(input.supplierQuotePricesCny) && input.supplierQuotePricesCny.length > 0
    ? calculateQuotePoolPrice(input.supplierQuotePricesCny)
    : null;
  const purchaseCostCny = toPositiveNumber(input.purchaseCostCny) ?? quotePool?.finalPriceCny ?? 0;

  const shipping = estimateCrossborderShipping({
    weightGrams: input.weightGrams,
    lengthMm: input.lengthMm,
    widthMm: input.widthMm,
    heightMm: input.heightMm,
    sellPriceCny,
    shippingCnyOverride: input.shippingCnyOverride,
  });

  const commissionCny = r2(sellPriceCny * (commissionPct / 100));
  const otherFeeCny = r2(sellPriceCny * (otherRatePct / 100));
  const vatAmountCny = computeInclusiveVatCny(sellPriceCny, vatPct);
  const maxBreakEvenPurchaseCostCny = sellPriceCny > 0
    ? r2(sellPriceCny - shipping.shippingCny - domesticFeeCny - commissionCny - otherFeeCny - vatAmountCny)
    : 0;
  const maxAcceptablePurchaseCostCny = sellPriceCny > 0
    ? r2(maxBreakEvenPurchaseCostCny - r2(sellPriceCny * (targetMarginPct / 100)))
    : 0;

  const totalCostBeforeVatCny = r2(purchaseCostCny + shipping.shippingCny + domesticFeeCny + commissionCny + otherFeeCny);
  const totalCostAfterVatCny = r2(totalCostBeforeVatCny + vatAmountCny);
  const profitBeforeVatCny = r2(sellPriceCny - totalCostBeforeVatCny);
  const rawMarginBeforeVatPct = sellPriceCny > 0 ? (profitBeforeVatCny / sellPriceCny) * 100 : 0;
  const marginBeforeVatPct = r1(rawMarginBeforeVatPct);
  const profitAfterVatCny = r2(sellPriceCny - totalCostAfterVatCny);
  const rawMarginAfterVatPct = sellPriceCny > 0 ? (profitAfterVatCny / sellPriceCny) * 100 : 0;
  const marginAfterVatPct = r1(rawMarginAfterVatPct);
  const profitAfterVatRub = r2(profitAfterVatCny * cnyToRubRate);

  // 反算达到目标含税毛利率所需建议售价（若建议售价跨越运费档门槛，按新售价迭代收敛一次确保新档下仍达标）
  const vatEffectiveRate = vatPct > 0 ? (vatPct / 100) / (1 + vatPct / 100) : 0;
  const retention = 1 - commissionPct / 100 - otherRatePct / 100 - vatEffectiveRate - targetMarginPct / 100;
  let suggestedSellPriceCny: number | null = null;
  if (purchaseCostCny > 0 && retention > 0.05) {
    let candidateShipping = shipping.shippingCny;
    for (let iter = 0; iter < 3; iter += 1) {
      const candidatePrice = r2((purchaseCostCny + candidateShipping + domesticFeeCny) / retention);
      const nextShip = estimateCrossborderShipping({
        weightGrams: input.weightGrams,
        lengthMm: input.lengthMm,
        widthMm: input.widthMm,
        heightMm: input.heightMm,
        sellPriceCny: candidatePrice,
        shippingCnyOverride: input.shippingCnyOverride,
      }).shippingCny;
      suggestedSellPriceCny = candidatePrice;
      if (Math.abs(nextShip - candidateShipping) < 0.01) break;
      candidateShipping = nextShip;
    }
  }
  const suggestedSellPriceRub = suggestedSellPriceCny != null ? r2(suggestedSellPriceCny * cnyToRubRate) : null;
  const priceDeviationPct = suggestedSellPriceCny && sellPriceCny > 0
    ? r1(((sellPriceCny - suggestedSellPriceCny) / suggestedSellPriceCny) * 100)
    : null;

  const quantityRisk = analyzeQuantityAndSpecRisk(input.ozonTitle, input.supplierTitle);
  const riskFlags: string[] = [];
  const reasons: string[] = [];

  let verdict: CostingDecisionVerdict = 'RECOMMEND';
  let confidence: 'high' | 'medium' | 'low' = quotePool ? quotePool.confidence : 'medium';

  if (!(sellPriceCny > 0)) {
    verdict = 'REJECT';
    confidence = 'low';
    riskFlags.push('missing_sell_price');
    reasons.push('缺少 Ozon 售价，无法核价');
  } else if (!(purchaseCostCny > 0)) {
    verdict = 'REJECT';
    confidence = 'low';
    riskFlags.push('missing_purchase_cost');
    reasons.push('缺少有效采购成本，无法核价');
  } else {
    if (shipping.estimated) {
      riskFlags.push('missing_weight');
      reasons.push('缺少重量，按默认运费 ¥18 估算');
      if (confidence === 'high') confidence = 'medium';
    }
    if (quotePool && quotePool.validPrices.length < DEFAULT_UNIFIED_COSTING_CONFIG.minValidQuotes) {
      riskFlags.push('low_quote_sample');
      reasons.push(`有效同款报价仅 ${quotePool.validPrices.length} 个（建议 ≥3 个）`);
    }
    if (quantityRisk.needsReview) {
      riskFlags.push('quantity_or_spec_mismatch');
      reasons.push(quantityRisk.reason);
    }

    if (profitAfterVatCny <= 0) {
      verdict = 'REJECT';
      riskFlags.push('negative_profit');
      reasons.push(`含 ${vatPct}% VAT 后亏损 ¥${profitAfterVatCny.toFixed(2)}（${marginAfterVatPct}%）`);
    } else if (rawMarginAfterVatPct + 1e-9 < targetMarginPct) {
      verdict = 'REVIEW';
      riskFlags.push('below_target_margin');
      reasons.push(`税后毛利率 ${marginAfterVatPct}% 低于目标 ${targetMarginPct}%`);
    } else if (rawMarginAfterVatPct - 1e-9 > maxMarginPct) {
      verdict = 'REVIEW';
      riskFlags.push('suspicious_high_margin');
      reasons.push(`税后毛利率 ${marginAfterVatPct}% 高于 ${maxMarginPct}%，疑似错款、配件价或件数不一致`);
    }

    if (verdict === 'RECOMMEND' && (quantityRisk.needsReview || shipping.estimated)) {
      verdict = 'REVIEW';
    }

    if (priceDeviationPct !== null && priceDeviationPct < DEFAULT_UNIFIED_COSTING_CONFIG.lowerDeviationPct && verdict === 'RECOMMEND') {
      verdict = 'REVIEW';
      riskFlags.push('price_deviation_low');
      reasons.push(`售价低于目标建议价 ${Math.abs(priceDeviationPct)}%`);
    }
  }

  const verdictLabel = verdict === 'RECOMMEND'
    ? '允许上架'
    : verdict === 'REVIEW'
      ? '需人工复核'
      : '淘汰';

  const summaryReason = reasons.length > 0
    ? reasons.join('；')
    : `含 ${vatPct}% VAT 净利 ¥${profitAfterVatCny.toFixed(2)}（${marginAfterVatPct}%），达到目标毛利 ${targetMarginPct}%`;

  return {
    engineVersion: UNIFIED_COSTING_ENGINE_VERSION,
    ozonPriceRub: r2(ozonPriceRub),
    sellPriceCny: r2(sellPriceCny),
    cnyToRubRate,
    purchaseCostCny: r2(purchaseCostCny),
    quotePool,
    shipping,
    commissionPct,
    commissionCny,
    vatPct,
    vatAmountCny,
    domesticFeeCny: r2(domesticFeeCny),
    otherFeeCny,
    totalCostBeforeVatCny,
    totalCostAfterVatCny,
    profitBeforeVatCny,
    marginBeforeVatPct,
    profitAfterVatCny,
    marginAfterVatPct,
    profitAfterVatRub,
    suggestedSellPriceCny,
    suggestedSellPriceRub,
    maxBreakEvenPurchaseCostCny,
    maxAcceptablePurchaseCostCny,
    priceDeviationPct,
    quantityRisk,
    verdict,
    verdictLabel,
    allowListing: verdict === 'RECOMMEND',
    confidence,
    riskFlags,
    reason: summaryReason,
  };
}
