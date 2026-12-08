// 精铺上架默认定价倍率设置（本机 chrome.storage.local，ss-erp:jingpu:pricing:v1）：
//   - sellPercent：默认售价 = 1688 进价 × sellPercent%（默认 300% = 3.0 倍，范围 50%～2000%）；
//   - oldPricePercent：默认划线原价 = 售价 × oldPricePercent%（默认 150% = 1.5 倍，范围 100%～300%；100% 表示同价无划线差）。
export const PRICING_KEY = 'ss-erp:jingpu:pricing:v1';

export const DEFAULT_PRICING = Object.freeze({
  sellPercent: 300,
  oldPricePercent: 150,
});

const MIN_SELL_PERCENT = 50;
const MAX_SELL_PERCENT = 2000;
const MIN_OLD_PERCENT = 100;
const MAX_OLD_PERCENT = 300;
export const OZON_LOW_PRICE_THRESHOLD = 25;
export const OZON_LOW_PRICE_MIN_DISCOUNT = 2;
const OZON_LOW_PRICE_SAFE_GAP = 2.5;

const money = (value) => Math.round(value * 100) / 100;

export function isLowPriceDiscountTooSmall(price, oldPrice) {
  const p = Number(price);
  const o = Number(oldPrice);
  return Number.isFinite(p) && Number.isFinite(o) && p > 0 && p <= OZON_LOW_PRICE_THRESHOLD
    && o > p && money(o - p) <= OZON_LOW_PRICE_MIN_DISCOUNT;
}

export function normalizePricing(input) {
  const sellPercent = Number(input?.sellPercent);
  const oldPricePercent = Number(input?.oldPricePercent);
  if (!Number.isFinite(sellPercent) || sellPercent < MIN_SELL_PERCENT || sellPercent > MAX_SELL_PERCENT) {
    throw new Error(`默认售价倍率应在 ${MIN_SELL_PERCENT}%～${MAX_SELL_PERCENT}% 之间`);
  }
  if (!Number.isFinite(oldPricePercent) || oldPricePercent < MIN_OLD_PERCENT || oldPricePercent > MAX_OLD_PERCENT) {
    throw new Error(`划线原价倍率应在 ${MIN_OLD_PERCENT}%～${MAX_OLD_PERCENT}% 之间`);
  }
  return {
    sellPercent: Math.round(sellPercent * 10) / 10,
    oldPricePercent: Math.round(oldPricePercent * 10) / 10,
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

export function computePrice(cost, pricing = DEFAULT_PRICING) {
  const base = Number(cost);
  if (!Number.isFinite(base) || base <= 0) return null;
  const sell = Number(pricing?.sellPercent) || DEFAULT_PRICING.sellPercent;
  const oldRatio = Number(pricing?.oldPricePercent) || DEFAULT_PRICING.oldPricePercent;
  const price = money(base * (sell / 100));
  let oldPrice = money(price * (oldRatio / 100));
  if (oldRatio > 100 && isLowPriceDiscountTooSmall(price, oldPrice)) {
    oldPrice = money(price + OZON_LOW_PRICE_SAFE_GAP);
  }
  return { price, oldPrice };
}
