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
    var vatPct = Number(params.vatPct ?? 22);
    var vatRate = (Number.isFinite(vatPct) && vatPct >= 0 ? vatPct : 22) / 100;

    var fixedCost = cost + ship;
    var profitBeforeVatCny = sell * (1 - commRate) - fixedCost;
    var marginBeforeVatPct = sell > 0 ? (profitBeforeVatCny / sell) * 100 : 0;

    var vatAmountCny = sell * vatRate / (1 + vatRate);
    var profitAfterVatCny = profitBeforeVatCny - vatAmountCny;
    var marginAfterVatPct = sell > 0 ? (profitAfterVatCny / sell) * 100 : 0;

    var netRetention = 1 - commRate - vatRate / (1 + vatRate);
    var targetMarginRate = Math.max(0, marginBeforeVatPct / 100);
    var marginDenom = netRetention - targetMarginRate;

    return {
      profitBeforeVatCny: roundCny(profitBeforeVatCny),
      marginBeforeVatPct: roundCny(marginBeforeVatPct),
      vatAmountCny: roundCny(vatAmountCny),
      profitAfterVatCny: roundCny(profitAfterVatCny),
      marginAfterVatPct: roundCny(marginAfterVatPct),
      keepProfitAmountSellCny: netRetention > 0 ? roundCny((fixedCost + Math.max(0, profitBeforeVatCny)) / netRetention) : null,
      keepProfitMarginSellCny: marginDenom > 0 ? roundCny(fixedCost / marginDenom) : null,
    };
  }

  function roundCny(value) {
    return Math.round(value * 100) / 100;
  }

  function calculateQuotePoolPrice(prices, { maxQuotes = 12 } = {}) {
    const limit = Math.min(12, Math.max(0, Math.floor(Number(maxQuotes) || 0)));
    const sorted = [];
    for (const raw of Array.isArray(prices) ? prices : []) {
      if (sorted.length >= limit) break;
      const price = Number(raw);
      if (Number.isFinite(price) && price > 0) sorted.push(price);
    }
    sorted.sort((a, b) => a - b);
    const mean = values => values.reduce((sum, n) => sum + n, 0) / values.length;
    const n = sorted.length;
    const center = n ? mean(n > 2 ? sorted.slice(1, -1) : sorted) : 0;
    // 去极值仅用于确定基准，边界内的首尾报价仍是有效样本。
    const validPrices = [];
    const removedPrices = [];
    for (const price of sorted) {
      (price >= center * 0.6 && price <= center * 1.4 ? validPrices : removedPrices).push(price);
    }
    let tier = 3;
    let price = center;
    if (validPrices.length >= 3) {
      tier = 1;
      price = mean(validPrices);
    } else if (n >= 4) {
      tier = 2;
      price = (sorted[Math.floor((n - 1) / 2)] + sorted[Math.floor(n / 2)]) / 2;
    }
    return { finalPrice: roundCny(price), tier, validPrices, removedPrices, avgWithoutExtremes: roundCny(center) };
  }

  function analyzeQuantityAndSpecRisk(ozonText, supplierText) {
    var left = String(ozonText || '').slice(0, 2048).normalize('NFKC').toLowerCase();
    var right = String(supplierText || '').slice(0, 2048).normalize('NFKC').toLowerCase();
    function quantity(text) {
      var count = text.match(/(?:^|[^\d.,])(\d{1,3})\s*(?:шт(?:ук[аи]?)?(?![а-яё])|个装|件套|套装|片装|件装?|只|枚|包)/u)
        || text.match(/(?:набор|комплект|套装)\s*(?:из\s*)?(\d{1,3})(?!\d|[.,]\d|\s*(?:(?:к?г|k?g|м?л|m?l|см|cm|мм|mm)(?![a-zа-яё])|克|公斤|升|毫升|厘米|毫米))/u);
      return Number(count && count[1]) || 1;
    }
    function measure(text, pattern, largeUnit, scale) {
      var match = text.match(pattern);
      if (!match) return [];
      var factor = largeUnit.test(match[2]) ? scale : 1;
      // 长宽高顺序可以不同，先统一单位再逐边比较。
      return match[1].split(/[×xх*]/u).map(value => Number(value.replace(',', '.')) * factor).sort((a, b) => b - a);
    }
    var ozonQuantity = quantity(left);
    var supplierQuantity = quantity(right);
    var reasons = [];
    var set = /(?:набор|комплект)(?![а-яё])|套装/u;
    if (ozonQuantity !== supplierQuantity) {
      reasons.push('多件装数量可能不符（Ozon ' + ozonQuantity + ' 件，货源 ' + supplierQuantity + ' 件）');
    } else if (ozonQuantity === 1 && set.test(left) !== set.test(right)) {
      reasons.push('疑似多件装，请核对套装件数');
    }
    [
      ['重量', /(\d{1,7}(?:[.,]\d{1,4})?)\s*(kg|кг|千克|公斤|g|г|克)(?![a-zа-яё])/u, /kg|кг|千克|公斤/u, 1000],
      ['尺寸', /((?:\d{1,7}(?:[.,]\d{1,4})?\s*[×xх*]\s*){0,2}\d{1,7}(?:[.,]\d{1,4})?)\s*(cm|см|厘米|mm|мм|毫米)(?![a-zа-яё])/u, /cm|см|厘米/u, 10],
      ['容量', /(\d{1,7}(?:[.,]\d{1,4})?)\s*(ml|мл|毫升|l|л|升)(?![a-zа-яё])/u, /^(?:l|л|升)$/u, 1000]
    ].forEach(function (spec) {
      var a = measure(left, spec[1], spec[2], spec[3]);
      var b = measure(right, spec[1], spec[2], spec[3]);
      if (a.length === b.length && a.some((v, i) => v > 0 && b[i] > 0 && Math.max(v, b[i]) / Math.min(v, b[i]) > 1.3)) {
        reasons.push(spec[0] + '规格差异明显');
      }
    });
    return {
      ozonQuantity: ozonQuantity, supplierQuantity: supplierQuantity,
      needsReview: reasons.length > 0, reason: reasons.join('，')
    };
  }

  function estimateCrossborderShippingCny(weightGrams, sellPriceCny) {
    const kg = Number(weightGrams) / 1000;
    if (!Number.isFinite(kg) || kg <= 0) return { shippingCny: 18, estimated: true, tierLabel: '缺重默认估算' };
    // GUOO FBS 票费和公斤费取自 pricing-calculator.js，快捷核价按实重估算，不计算体积重。
    const quote = (tierLabel, ticket, rate) => ({ shippingCny: roundCny(ticket + kg * rate), estimated: false, tierLabel });
    if (kg <= 0.5 && sellPriceCny <= 135) return quote('轻小件', 3.12, 36.4);
    if (kg <= 2) {
      if (sellPriceCny <= 135) return quote('标准件（低客单）', 23.92, 26);
      if (sellPriceCny > 635) return quote('标准件（高客单）', 22.88, 36.4);
      return quote('标准件', 16.64, 36.4);
    }
    if (sellPriceCny <= 135) return quote('经济件（低客单）', 23.92, 17.68);
    if (sellPriceCny <= 635) return quote('经济件', 37.44, 17.68);
    return kg <= 5 ? quote('经济件（高客单）', 22.88, 26) : quote('经济件（高客单大件）', 64.48, 23.92);
  }

  function decideCostingVerdict(input = {}) {
    const { profitAfterVatCny: profit, marginAfterVatPct: margin, quantityRisk,
      targetMarginPct = 20, maxMarginPct = 80 } = input;
    const count = Number(input.validPriceCount) || 0;
    const confidence = count >= 3 ? 'HIGH' : count >= 2 ? 'MEDIUM' : 'LOW';
    const riskFlags = [];
    const reasons = [];
    function flag(code, message) {
      riskFlags.push(code);
      reasons.push(message);
    }
    if (count < 2) flag('FEW_QUOTES', '有效报价不足，请复核采购价');
    if (quantityRisk === true || quantityRisk?.needsReview) flag('QUANTITY_RISK', quantityRisk.reason || '请核对多件装数量和规格');
    if (!Number.isFinite(profit) || !Number.isFinite(margin)) {
      flag('MISSING_PRICE', '缺少售价或成本，暂不能计算净利');
    } else {
      if (profit <= 0) flag('NO_PROFIT', '含税净利不为正');
      if (margin < targetMarginPct) flag('LOW_MARGIN', '税后毛利率低于目标 ' + targetMarginPct + '%');
      if (margin > maxMarginPct) flag('HIGH_MARGIN', '税后毛利率超过 ' + maxMarginPct + '%，疑似错款或配件价');
    }
    const verdict = riskFlags.includes('NO_PROFIT') ? 'REJECT' : riskFlags.length ? 'REVIEW' : 'RECOMMEND';
    const label = { REJECT: '建议放弃', REVIEW: '建议复核', RECOMMEND: '推荐上架' }[verdict];
    return { verdict, label, confidence, reason: reasons.join('，') || '税后毛利率达到目标', riskFlags };
  }

  // 列表内容脚本与图搜 Worker 分别加载，两端通过定价模块复用同一套计算。
  function estimateOzonQuickMargin(params = {}) {
    const { rubPerCny = 12.5, commissionRate = 0.22, weightGrams, vatPct = 22 } = params;
    const costCny = Number(params.costCny);
    const revenueCny = roundCny(Number(params.ozonPriceRub) / rubPerCny);
    if (!(revenueCny > 0 && costCny > 0 && rubPerCny > 0) || !Number.isFinite(revenueCny + costCny)) return null;
    const shipping = params.logisticsCny != null && Number.isFinite(Number(params.logisticsCny)) && params.logisticsCny >= 0
      ? { shippingCny: Number(params.logisticsCny), estimated: false, tierLabel: '指定运费' }
      : estimateCrossborderShippingCny(weightGrams, revenueCny);
    const commissionPct = Math.max(0, Math.min(80, Number(commissionRate) * 100));
    const vat = calculateVatProfitComparison({
      sellPriceCny: revenueCny, costCny, commissionPct, shippingCny: shipping.shippingCny, vatPct,
    });
    return {
      ...vat, revenueCny, commissionCny: roundCny(revenueCny * commissionPct / 100),
      logisticsCny: shipping.shippingCny, shippingEstimated: shipping.estimated, tierLabel: shipping.tierLabel,
      // M35 旧调用者读取税前利润。决策和面板使用明确的 AfterVat 字段。
      profitCny: vat.profitBeforeVatCny, marginPct: Math.round(vat.marginBeforeVatPct * 10) / 10,
    };
  }

  var ACCESSORY_NOISE_RE = /(?:表带|腕带|保护膜|钢化膜|贴膜|保护套|硅胶套|充电线|数据线|转接头|替换装|替换头|配件|零件|空盒|空盒子|喜糖盒|包装盒|礼品盒空|收纳盒空|袋子|包装袋|挂绳|说明书|防尘塞)/u;
  var OZON_IS_ACCESSORY_RE = /(?:ремешок|чехол|пленк|стекло|кабель|зарядк|насадк|коробк|пакет|аксессуар|表带|贴膜|保护套|空盒|配件)/iu;

  function evaluateSourceMatchVerdict(params = {}) {
    const title = String(params.ozonTitle || '');
    const accessory = OZON_IS_ACCESSORY_RE.test(title);
    const revenue = Number(params.ozonPriceRub) / (Number(params.rubPerCny) || 12.5);
    let filteredOutCount = 0;
    const candidates = [];
    for (const item of Array.isArray(params.items) ? params.items : []) {
      const price = Number(item?.priceCny);
      if (!(price > 0 && Number.isFinite(price))) continue;
      if (!accessory && (ACCESSORY_NOISE_RE.test(item.title) || (revenue >= 80 && price < Math.max(3, revenue * 0.03)))) {
        filteredOutCount++;
        continue;
      }
      candidates.push({ price, title: item.title });
      if (candidates.length === 12) break;
    }
    const quotePool = calculateQuotePoolPrice(candidates.map(item => item.price));
    const reliableCostCny = quotePool.finalPrice || null;
    const matchedCount = quotePool.validPrices.length;
    const risks = candidates.filter(item => !matchedCount || quotePool.validPrices.includes(item.price))
      .map(item => analyzeQuantityAndSpecRisk(title, item.title));
    const quantityRisk = risks.find(risk => risk.needsReview) || risks[0] || null;
    const margin = estimateOzonQuickMargin({ ...params, costCny: reliableCostCny });
    const decision = decideCostingVerdict({
      validPriceCount: matchedCount, quantityRisk, profitAfterVatCny: margin?.profitAfterVatCny,
      marginAfterVatPct: margin?.marginAfterVatPct, targetMarginPct: params.targetMarginPct, maxMarginPct: params.maxMarginPct,
    });
    // 保留 M42 的枚举，避免旧版面板丢失判定条。
    const verdict = reliableCostCny ? { RECOMMEND: 'RECOMMEND', REVIEW: 'CAUTION', REJECT: 'SKIP' }[decision.verdict] : 'SKIP';
    const reason = reliableCostCny ? decision.reason : '没有有效的同款报价';
    return {
      ...decision, verdict, label: reliableCostCny ? decision.label : '建议放弃',
      filteredOutCount, matchedCount, reliableCostCny, margin, quantityRisk, quotePool,
      reason: reason + (filteredOutCount ? '，已剔除 ' + filteredOutCount + ' 条配件、空盒或异常低价' : ''),
    };
  }

  var api = {
    calculateQuotePoolPrice,
    analyzeQuantityAndSpecRisk,
    estimateCrossborderShippingCny,
    decideCostingVerdict,
    estimateOzonQuickMargin,
    evaluateSourceMatchVerdict,
    DEFAULT_PRICE_FORMULA_CONFIG: DEFAULT_PRICE_FORMULA_CONFIG,
    calculateOzonActualPrice: calculateOzonActualPrice,
    calculateVatProfitComparison: calculateVatProfitComparison,
  };

  if (root) root.SS_ERP_OZON_PRICING_FORMULA = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : (typeof self !== 'undefined' ? self : this));
