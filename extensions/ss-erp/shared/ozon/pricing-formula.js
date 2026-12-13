export const DEFAULT_PRICE_FORMULA_CONFIG = Object.freeze({
  thresholdRatio: 1.06,
  lowFactor: 0.525,
  highMultiplier: 2.25,
  singlePriceFactor: 0.95,
});

/**
 * Ozon 前台黑标价 / 绿标价分段反推真实到手售价（系数支持由 ERP 热配置覆盖）。
 */
export function calculateOzonActualPrice(blackPrice, greenPrice, config = DEFAULT_PRICE_FORMULA_CONFIG) {
  const black = Number(blackPrice) || 0;
  const green = Number(greenPrice) || 0;
  const thresholdRatio = Number(config?.thresholdRatio) > 1 ? Number(config.thresholdRatio) : DEFAULT_PRICE_FORMULA_CONFIG.thresholdRatio;
  const lowFactor = Number.isFinite(Number(config?.lowFactor)) ? Number(config.lowFactor) : DEFAULT_PRICE_FORMULA_CONFIG.lowFactor;
  const highMultiplier = Number.isFinite(Number(config?.highMultiplier)) ? Number(config.highMultiplier) : DEFAULT_PRICE_FORMULA_CONFIG.highMultiplier;
  const singlePriceFactor = Number.isFinite(Number(config?.singlePriceFactor)) ? Number(config.singlePriceFactor) : DEFAULT_PRICE_FORMULA_CONFIG.singlePriceFactor;

  if (black > 0 && green > 0) {
    if (black < green * thresholdRatio) {
      return Math.round((black - (black - green) * lowFactor) * 100) / 100;
    }
    return Math.round((black + (black - green) * highMultiplier) * 100) / 100;
  }
  const single = green || black;
  return single > 0 ? Math.round(single * singlePriceFactor * 100) / 100 : 0;
}

/**
 * 同价 VAT 税后预测利润 + 反算「保原利润额」与「保原利润率」新目标售价。
 */
export function calculateVatProfitComparison({
  sellPriceCny,
  costCny,
  shippingCny = 0,
  commissionPct = 18,
  vatPct = 5,
}) {
  const sell = Math.max(0, Number(sellPriceCny) || 0);
  const cost = Math.max(0, Number(costCny) || 0);
  const ship = Math.max(0, Number(shippingCny) || 0);
  const commRate = Math.max(0, Math.min(80, Number(commissionPct) || 0)) / 100;
  const vatRate = Math.max(0, Math.min(50, Number(vatPct) || 0)) / 100;

  const fixedCost = cost + ship;
  const profitBeforeVatCny = sell * (1 - commRate) - fixedCost;
  const marginBeforeVatPct = sell > 0 ? (profitBeforeVatCny / sell) * 100 : 0;

  const vatAmountCny = sell * vatRate;
  const profitAfterVatCny = profitBeforeVatCny - vatAmountCny;
  const marginAfterVatPct = sell > 0 ? (profitAfterVatCny / sell) * 100 : 0;

  const netRetention = Math.max(0.05, 1 - commRate - vatRate);
  const keepProfitAmountSellCny = (fixedCost + Math.max(0, profitBeforeVatCny)) / netRetention;

  const targetMarginRate = Math.max(0, marginBeforeVatPct / 100);
  const marginDenom = Math.max(0.05, 1 - commRate - vatRate - targetMarginRate);
  const keepProfitMarginSellCny = fixedCost / marginDenom;

  const r2 = (v) => Math.round(v * 100) / 100;
  return {
    profitBeforeVatCny: r2(profitBeforeVatCny),
    marginBeforeVatPct: r2(marginBeforeVatPct),
    vatAmountCny: r2(vatAmountCny),
    profitAfterVatCny: r2(profitAfterVatCny),
    marginAfterVatPct: r2(marginAfterVatPct),
    keepProfitAmountSellCny: r2(keepProfitAmountSellCny),
    keepProfitMarginSellCny: r2(keepProfitMarginSellCny),
  };
}
