// 精铺上架默认定价策略公共引擎（供 lanes/jingpu/pricing.js 桥接复用）：
//   支持两种模式：
//   1. multiplier（固定倍率，兼容旧配置）：售价 = 进价 × sellPercent%，划线原价 = 售价 × oldPricePercent%；
//   2. profit_template（利润反算定价模板）：复用 shared/ozon/pricing-calculator.js 的真实 GUOO FBS 运费档、
//      俄罗斯尾程费、Ozon 类目佣金、国内运费、汇损/杂费、目标毛利率与单件最低保底毛利，防低价品亏本、高客单虚高。
import { DEFAULT_PRICING_INPUT, calculatePricing } from './pricing-calculator.js';

export const PRICING_KEY = 'ss-erp:jingpu:pricing:v1';

export const DEFAULT_PRICING = Object.freeze({
  mode: 'multiplier',
  sellPercent: 300,
  oldPricePercent: 150,
  commissionRate: 18,
  targetMarginRate: 20,
  minProfitCny: 6,
  domesticFeeCny: 3,
  otherRate: 3,
  vatRate: 0,
  frontDiscountRate: 30,
  preferredMode: 'auto',
});

const MIN_SELL_PERCENT = 50;
const MAX_SELL_PERCENT = 2000;
const MIN_OLD_PERCENT = 100;
const MAX_OLD_PERCENT = 300;
const VALID_MODES = new Set(['multiplier', 'profit_template']);
const VALID_TRANSPORT = new Set(['auto', 'express', 'standard', 'economy']);
const FALLBACK_WEIGHT_G = 300;
const FALLBACK_DIMS_MM = { widthMm: 200, heightMm: 50, depthMm: 250 };
const CNY_TO_RUB = DEFAULT_PRICING_INPUT.cnyToRubRate;
const MAX_LAST_MILE_RUB = 200;
export const OZON_LOW_PRICE_THRESHOLD = 25;
export const OZON_LOW_PRICE_MIN_DISCOUNT = 2;
const OZON_LOW_PRICE_SAFE_GAP = 2.5;

const money = (value) => Math.round(value * 100) / 100;
const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi);

export function isLowPriceDiscountTooSmall(price, oldPrice) {
  const p = Number(price);
  const o = Number(oldPrice);
  return Number.isFinite(p) && Number.isFinite(o) && p > 0 && p <= OZON_LOW_PRICE_THRESHOLD
    && o > p && money(o - p) <= OZON_LOW_PRICE_MIN_DISCOUNT;
}

function numOr(value, fallback) {
  if (value === undefined || value === null || String(value).trim() === '') return fallback;
  return Number(value);
}

export function normalizePricing(input) {
  const rawMode = String(input?.mode || DEFAULT_PRICING.mode).trim().toLowerCase();
  const mode = VALID_MODES.has(rawMode) ? rawMode : DEFAULT_PRICING.mode;
  const sellPercent = numOr(input?.sellPercent, DEFAULT_PRICING.sellPercent);
  const oldPricePercent = numOr(input?.oldPricePercent, DEFAULT_PRICING.oldPricePercent);
  if (!Number.isFinite(sellPercent) || sellPercent < MIN_SELL_PERCENT || sellPercent > MAX_SELL_PERCENT) {
    throw new Error(`默认售价倍率应在 ${MIN_SELL_PERCENT}%～${MAX_SELL_PERCENT}% 之间`);
  }
  if (!Number.isFinite(oldPricePercent) || oldPricePercent < MIN_OLD_PERCENT || oldPricePercent > MAX_OLD_PERCENT) {
    throw new Error(`划线原价倍率应在 ${MIN_OLD_PERCENT}%～${MAX_OLD_PERCENT}% 之间`);
  }
  const commissionRate = numOr(input?.commissionRate, DEFAULT_PRICING.commissionRate);
  const targetMarginRate = numOr(input?.targetMarginRate, DEFAULT_PRICING.targetMarginRate);
  const minProfitCny = numOr(input?.minProfitCny, DEFAULT_PRICING.minProfitCny);
  const domesticFeeCny = numOr(input?.domesticFeeCny, DEFAULT_PRICING.domesticFeeCny);
  const otherRate = numOr(input?.otherRate, DEFAULT_PRICING.otherRate);
  const vatRate = numOr(input?.vatRate, DEFAULT_PRICING.vatRate);
  const frontDiscountRate = numOr(input?.frontDiscountRate, DEFAULT_PRICING.frontDiscountRate);
  const rawTransport = String(input?.preferredMode || DEFAULT_PRICING.preferredMode).trim().toLowerCase();
  const preferredMode = VALID_TRANSPORT.has(rawTransport) ? rawTransport : DEFAULT_PRICING.preferredMode;

  if (!Number.isFinite(commissionRate) || commissionRate < 0 || commissionRate > 50) {
    throw new Error('Ozon 类目佣金率应在 0%～50% 之间');
  }
  if (!Number.isFinite(targetMarginRate) || targetMarginRate < 0 || targetMarginRate > 80) {
    throw new Error('目标毛利率应在 0%～80% 之间');
  }
  if (!Number.isFinite(vatRate) || vatRate < 0 || vatRate > 35) {
    throw new Error('跨境增值税 VAT 应在 0%～35% 之间');
  }
  if (!Number.isFinite(minProfitCny) || minProfitCny < 0 || minProfitCny > 5000) {
    throw new Error('最低保底毛利应在 ¥0～¥5000 之间');
  }
  if (!Number.isFinite(domesticFeeCny) || domesticFeeCny < 0 || domesticFeeCny > 500) {
    throw new Error('国内运费/贴单费应在 ¥0～¥500 之间');
  }
  if (!Number.isFinite(otherRate) || otherRate < 0 || otherRate > 30) {
    throw new Error('汇损/退货杂费率应在 0%～30% 之间');
  }
  if (!Number.isFinite(frontDiscountRate) || frontDiscountRate < 0 || frontDiscountRate > 80) {
    throw new Error('前台划线折扣率应在 0%～80% 之间');
  }

  // 单项校验保留原始输入边界，合计校验与存储、重读使用相同精度。
  const rates = {
    commissionRate: Math.round(commissionRate * 10) / 10,
    targetMarginRate: Math.round(targetMarginRate * 10) / 10,
    otherRate: Math.round(otherRate * 10) / 10,
    vatRate: Math.round(vatRate * 10) / 10,
  };
  const vatEffectivePct = rates.vatRate / (100 + rates.vatRate) * 100;
  const subtotal = Math.round((rates.commissionRate + rates.targetMarginRate + rates.otherRate) * 10) / 10;
  if (subtotal + vatEffectivePct >= 90) {
    throw new Error('佣金率 + 目标毛利率 + 杂费率 + 增值税占比总和必须小于 90%，否则无法反算有效售价');
  }

  return {
    mode,
    sellPercent: Math.round(sellPercent * 10) / 10,
    oldPricePercent: Math.round(oldPricePercent * 10) / 10,
    ...rates,
    minProfitCny: money(minProfitCny),
    domesticFeeCny: money(domesticFeeCny),
    frontDiscountRate: Math.round(frontDiscountRate * 10) / 10,
    preferredMode,
  };
}

export async function readPricing(storage) {
  if (!storage || typeof storage.get !== 'function') return { ...DEFAULT_PRICING };
  try {
    const stored = await storage.get(PRICING_KEY);
    if (!stored || typeof stored !== 'object') return { ...DEFAULT_PRICING };
    return normalizePricing(stored);
  } catch {
    return { ...DEFAULT_PRICING };
  }
}

export async function writePricing(storage, input) {
  const clean = normalizePricing(input);
  await storage.set(PRICING_KEY, { ...clean, savedAt: Date.now() });
  return clean;
}

function packagingMetrics(packaging) {
  const weightG = Number(packaging?.weightG) > 0 ? Number(packaging.weightG) : FALLBACK_WEIGHT_G;
  const widthMm = Number(packaging?.widthMm) > 0 ? Number(packaging.widthMm) : FALLBACK_DIMS_MM.widthMm;
  const heightMm = Number(packaging?.heightMm) > 0 ? Number(packaging.heightMm) : FALLBACK_DIMS_MM.heightMm;
  const depthMm = Number(packaging?.depthMm) > 0 ? Number(packaging.depthMm) : FALLBACK_DIMS_MM.depthMm;
  return {
    packageWeightG: weightG,
    lengthCm: Math.max(1, depthMm / 10),
    widthCm: Math.max(1, widthMm / 10),
    heightCm: Math.max(1, heightMm / 10),
  };
}

function lastMileFeeCnyOf(priceCny) {
  const rub = clamp(priceCny * CNY_TO_RUB * 0.02, 15, MAX_LAST_MILE_RUB);
  return money(rub / CNY_TO_RUB);
}

function fallbackCrossBorderFeeCny(metrics) {
  const actualKg = Math.max(0.05, metrics.packageWeightG / 1000);
  const volKg = (metrics.lengthCm * metrics.widthCm * metrics.heightCm) / 12000;
  const billableKg = Math.max(actualKg, volKg);
  return money(billableKg * 32 + 5);
}

function solveMinProfitPriceCny({ fixedCostsCny, minProfitCny, commissionPct, otherPct }) {
  const varRate = (commissionPct + otherPct) / 100;
  const keep = Math.max(0.1, 1 - varRate);
  let low = fixedCostsCny + minProfitCny;
  let high = Math.max(low * 4, 50);
  const net = (p) => p * keep - lastMileFeeCnyOf(p) - fixedCostsCny;
  while (net(high) < minProfitCny && high < 1000000) high *= 1.5;
  for (let i = 0; i < 50; i += 1) {
    const mid = (low + high) / 2;
    if (net(mid) < minProfitCny) low = mid;
    else high = mid;
  }
  return money(high);
}

/** 估算给定进价、售价与包装尺寸下的单件跨境真实毛利（元与毛利率%）。 */
export function estimateNetProfit({
  costCny,
  sellPriceCny,
  weightG,
  widthMm,
  heightMm,
  depthMm,
  commissionRate = DEFAULT_PRICING.commissionRate,
  domesticFeeCny = DEFAULT_PRICING.domesticFeeCny,
  otherRate = DEFAULT_PRICING.otherRate,
  vatRate = DEFAULT_PRICING.vatRate,
  preferredMode = DEFAULT_PRICING.preferredMode,
}) {
  const cost = Math.max(0, Number(costCny) || 0);
  const sell = Math.max(0, Number(sellPriceCny) || 0);
  const vat = Math.min(35, Math.max(0, Number(vatRate) || 0));
  const vatEffectivePct = vat > 0 ? (vat / (100 + vat)) * 100 : 0;
  const metrics = packagingMetrics({ weightG, widthMm, heightMm, depthMm });
  const calc = calculatePricing({
    procurementCostCny: cost,
    ...metrics,
    commissionRate,
    targetMarginRate: 0,
    frontDiscountRate: 0,
    domesticFeeCny,
    adRate: 0,
    otherRate: otherRate + vatEffectivePct,
    preferredMode,
  });
  const selected = calc?.selected || null;
  const crossBorderFeeCny = selected ? selected.crossBorderFeeCny : fallbackCrossBorderFeeCny(metrics);
  const channelName = selected ? selected.tariff.channelName : '估算超大件陆运';
  const lastMileFeeCny = lastMileFeeCnyOf(sell);
  const commissionFeeCny = money(sell * (commissionRate / 100));
  const otherFeeCny = money(sell * (otherRate / 100));
  const vatFeeCny = money(sell * (vatEffectivePct / 100));
  const grossProfitCny = money(sell - cost - domesticFeeCny - crossBorderFeeCny - lastMileFeeCny - commissionFeeCny - otherFeeCny - vatFeeCny);
  const grossMarginRate = sell > 0 ? money((grossProfitCny / sell) * 100) : 0;
  return {
    grossProfitCny,
    grossMarginRate,
    crossBorderFeeCny,
    lastMileFeeCny,
    commissionFeeCny,
    vatFeeCny,
    channelName,
  };
}

export function computePrice(cost, pricing = DEFAULT_PRICING, packaging = null) {
  const base = Number(cost);
  if (!Number.isFinite(base) || base <= 0) return null;
  const mode = String(pricing?.mode || DEFAULT_PRICING.mode);

  if (mode === 'profit_template') {
    const commissionRate = numOr(pricing?.commissionRate, DEFAULT_PRICING.commissionRate);
    const targetMarginRate = numOr(pricing?.targetMarginRate, DEFAULT_PRICING.targetMarginRate);
    const minProfitCny = numOr(pricing?.minProfitCny, DEFAULT_PRICING.minProfitCny);
    const domesticFeeCny = numOr(pricing?.domesticFeeCny, DEFAULT_PRICING.domesticFeeCny);
    const otherRate = numOr(pricing?.otherRate, DEFAULT_PRICING.otherRate);
    const vatRate = Math.min(35, Math.max(0, numOr(pricing?.vatRate, DEFAULT_PRICING.vatRate)));
    const vatEffectivePct = vatRate > 0 ? (vatRate / (100 + vatRate)) * 100 : 0;
    const effectiveOtherRate = otherRate + vatEffectivePct;
    const frontDiscountRate = numOr(pricing?.frontDiscountRate, DEFAULT_PRICING.frontDiscountRate);
    const preferredMode = String(pricing?.preferredMode || DEFAULT_PRICING.preferredMode);
    const metrics = packagingMetrics(packaging);

    const calc = calculatePricing({
      procurementCostCny: base,
      ...metrics,
      commissionRate,
      targetMarginRate,
      frontDiscountRate,
      domesticFeeCny,
      adRate: 0,
      otherRate: effectiveOtherRate,
      preferredMode,
    });
    const selected = calc?.selected || null;
    const crossBorderFeeCny = selected ? selected.crossBorderFeeCny : fallbackCrossBorderFeeCny(metrics);
    const channelName = selected ? selected.tariff.channelName : '估算超大件陆运';
    const fixedCostsCny = money(base + domesticFeeCny + crossBorderFeeCny);

    const profitAt = (price) => {
      const lastMileFeeCny = lastMileFeeCnyOf(price);
      const commissionFeeCny = money(price * (commissionRate / 100));
      const otherFeeCny = money(price * (otherRate / 100));
      const vatFeeCny = money(price * (vatEffectivePct / 100));
      const grossProfitCny = money(price - fixedCostsCny - lastMileFeeCny - commissionFeeCny - otherFeeCny - vatFeeCny);
      return { lastMileFeeCny, commissionFeeCny, vatFeeCny, grossProfitCny };
    };
    const floorPrice = minProfitCny > 0 ? solveMinProfitPriceCny({
      fixedCostsCny,
      minProfitCny,
      commissionPct: commissionRate,
      otherPct: effectiveOtherRate,
    }) : 0;
    let price = Math.max(selected?.salePriceCny ?? 0, floorPrice);
    if (!selected) {
      // 按分搜索，以下限保底价起算。上界预留尾程封顶额及三项费用分别四舍五入的误差。
      const keep = 1 - (commissionRate + effectiveOtherRate + targetMarginRate) / 100;
      if (!(keep > 0)) return null;
      const maxFees = money(MAX_LAST_MILE_RUB / CNY_TO_RUB) + 0.02;
      let low = Math.round(floorPrice * 100);
      let high = Math.ceil((fixedCostsCny + minProfitCny + maxFees) / keep * 100);
      if (!Number.isSafeInteger(high)) return null;
      while (low < high) {
        const mid = low + Math.floor((high - low) / 2);
        const p = mid / 100;
        const { lastMileFeeCny, grossProfitCny } = profitAt(p);
        if (p * keep - lastMileFeeCny >= fixedCostsCny &&
            grossProfitCny >= Math.max(minProfitCny, p * targetMarginRate / 100)) {
          high = mid;
        } else {
          low = mid + 1;
        }
      }
      price = high / 100;
    }

    let oldPrice = frontDiscountRate > 0 && frontDiscountRate < 90
      ? money(price / (1 - frontDiscountRate / 100))
      : money(price * ((Number(pricing?.oldPricePercent) || DEFAULT_PRICING.oldPricePercent) / 100));
    if (oldPrice > price && isLowPriceDiscountTooSmall(price, oldPrice)) {
      oldPrice = money(price + OZON_LOW_PRICE_SAFE_GAP);
    }

    const { lastMileFeeCny, commissionFeeCny, vatFeeCny, grossProfitCny } = profitAt(price);
    const grossMarginRate = price > 0 ? money((grossProfitCny / price) * 100) : 0;

    return {
      price,
      oldPrice,
      profitEstimate: {
        grossProfitCny,
        grossMarginRate,
        crossBorderFeeCny,
        lastMileFeeCny,
        commissionFeeCny,
        vatFeeCny,
        channelName,
        mode: selected ? selected.mode : 'fallback',
      },
    };
  }

  const sell = Number(pricing?.sellPercent) || DEFAULT_PRICING.sellPercent;
  const oldRatio = Number(pricing?.oldPricePercent) || DEFAULT_PRICING.oldPricePercent;
  const price = money(base * (sell / 100));
  let oldPrice = money(price * (oldRatio / 100));
  if (oldRatio > 100 && isLowPriceDiscountTooSmall(price, oldPrice)) {
    oldPrice = money(price + OZON_LOW_PRICE_SAFE_GAP);
  }
  return { price, oldPrice };
}
