(function (root) {
  'use strict';

  var DEFAULT_PRICE_FORMULA_CONFIG = Object.freeze({
    thresholdRatio: 1.06,
    lowFactor: 0.525,
    highMultiplier: 2.25,
    singlePriceFactor: 0.95,
  });

  function calculateOzonActualPrice(blackPrice, greenPrice, config) {
    var cfg = config && typeof config === 'object' ? config : DEFAULT_PRICE_FORMULA_CONFIG;
    var black = Number(blackPrice) || 0;
    var green = Number(greenPrice) || 0;
    var thresholdRatio = Number(cfg.thresholdRatio) > 1 ? Number(cfg.thresholdRatio) : DEFAULT_PRICE_FORMULA_CONFIG.thresholdRatio;
    var lowFactor = Number.isFinite(Number(cfg.lowFactor)) ? Number(cfg.lowFactor) : DEFAULT_PRICE_FORMULA_CONFIG.lowFactor;
    var highMultiplier = Number.isFinite(Number(cfg.highMultiplier)) ? Number(cfg.highMultiplier) : DEFAULT_PRICE_FORMULA_CONFIG.highMultiplier;
    var singlePriceFactor = Number.isFinite(Number(cfg.singlePriceFactor)) ? Number(cfg.singlePriceFactor) : DEFAULT_PRICE_FORMULA_CONFIG.singlePriceFactor;

    if (black > 0 && green > 0) {
      if (black < green * thresholdRatio) {
        return Math.round((black - (black - green) * lowFactor) * 100) / 100;
      }
      return Math.round((black + (black - green) * highMultiplier) * 100) / 100;
    }
    var single = green || black;
    return single > 0 ? Math.round(single * singlePriceFactor * 100) / 100 : 0;
  }

  function calculateVatProfitComparison(input) {
    var params = input && typeof input === 'object' ? input : {};
    var sell = Math.max(0, Number(params.sellPriceCny) || 0);
    var cost = Math.max(0, Number(params.costCny) || 0);
    var ship = Math.max(0, Number(params.shippingCny) || 0);
    var commRate = Math.max(0, Math.min(80, Number(params.commissionPct != null ? params.commissionPct : 18) || 0)) / 100;
    var vatRate = Math.max(0, Math.min(50, Number(params.vatPct != null ? params.vatPct : 5) || 0)) / 100;

    var fixedCost = cost + ship;
    var profitBeforeVatCny = sell * (1 - commRate) - fixedCost;
    var marginBeforeVatPct = sell > 0 ? (profitBeforeVatCny / sell) * 100 : 0;

    var vatAmountCny = sell * vatRate;
    var profitAfterVatCny = profitBeforeVatCny - vatAmountCny;
    var marginAfterVatPct = sell > 0 ? (profitAfterVatCny / sell) * 100 : 0;

    var netRetention = Math.max(0.05, 1 - commRate - vatRate);
    var keepProfitAmountSellCny = (fixedCost + Math.max(0, profitBeforeVatCny)) / netRetention;

    var targetMarginRate = Math.max(0, marginBeforeVatPct / 100);
    var marginDenom = Math.max(0.05, 1 - commRate - vatRate - targetMarginRate);
    var keepProfitMarginSellCny = fixedCost / marginDenom;

    var r2 = function (v) { return Math.round(v * 100) / 100; };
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

  var api = {
    DEFAULT_PRICE_FORMULA_CONFIG: DEFAULT_PRICE_FORMULA_CONFIG,
    calculateOzonActualPrice: calculateOzonActualPrice,
    calculateVatProfitComparison: calculateVatProfitComparison,
  };

  if (root) root.SS_ERP_OZON_PRICING_FORMULA = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : (typeof self !== 'undefined' ? self : this));
