import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';
import vm from 'node:vm';
import { crc32 } from 'node:zlib';

const require = createRequire(import.meta.url);
const read = file => readFileSync(new URL('../extensions/ss-erp/' + file, import.meta.url), 'utf8');
const formula = require('../extensions/ss-erp/shared/ozon/pricing-formula.js');
const mtop = require('../extensions/ss-erp/shared/source-search/mtop-image-search.js');
const list = require('../extensions/ss-erp/shared/ozon/list-filter-and-export.js');

test('M62 VAT is included in the selling price and both reverse prices preserve their targets', () => {
  assert.equal(globalThis.SS_ERP_OZON_PRICING_FORMULA, formula);
  const input = { sellPriceCny: 122, costCny: 40, shippingCny: 15, commissionPct: 18 };
  for (const [vatPct, amount] of [[undefined, 22], [0, 0], [5, 5.81], [22, 22]]) {
    const calculate = sellPriceCny => formula.calculateVatProfitComparison({ ...input, sellPriceCny, vatPct });
    const v = calculate(122);
    assert.equal(v.vatAmountCny, amount);
    assert.equal(v.profitAfterVatCny, +(45.04 - amount).toFixed(2));
    assert.ok(Math.abs(calculate(v.keepProfitAmountSellCny).profitAfterVatCny - v.profitBeforeVatCny) <= 0.01);
    assert.ok(Math.abs(calculate(v.keepProfitMarginSellCny).marginAfterVatPct - v.marginBeforeVatPct) <= 0.01);
  }
  const high = formula.calculateVatProfitComparison({ ...input, vatPct: 60 });
  assert.equal(high.vatAmountCny, 45.75);
  assert.equal(formula.calculateVatProfitComparison({ ...input, vatPct: 'bad' }).vatAmountCny, 22);
});

test('M62 quote pool bounds input before sorting, trims outliers and falls back to median or trimmed mean', () => {
  const pool = formula.calculateQuotePoolPrice;
  const sample = [null, -1, 0, NaN, Infinity, 99, 12, 10, 1, 11, 500];
  const v = pool(sample, { maxQuotes: 5 });
  assert.equal(v.finalPrice, 11);
  assert.equal(v.avgWithoutExtremes, 11);
  assert.deepEqual(v.validPrices, [10, 11, 12]);
  assert.deepEqual(v.removedPrices, [1, 99]);
  assert.equal(pool([...Array(12).fill(4), 5], { maxQuotes: 13 }).validPrices.length, 12);
  const median = pool([1, 2, 10, 90, 100]);
  assert.equal(median.finalPrice, 10);
  assert.notEqual(median.tier, v.tier);
  assert.equal(pool([4, 9, 60]).finalPrice, 9);
  assert.equal(pool([2, 4]).finalPrice, 3);
  assert.equal(pool([]).validPrices.length, 0);
});

test('M62 quantities and specifications compare equivalent units and flag mismatches', () => {
  const risk = formula.analyzeQuantityAndSpecRisk;
  for (const unit of ['个装', '件套', '片装', '只', '枚', '包']) {
    const r = risk('комплект 6 шт.', '杯子2' + unit);
    assert.equal(r.ozonQuantity, 6);
    assert.equal(r.supplierQuantity, 2);
    assert.ok(r.needsReview && r.reason);
  }
  assert.equal(risk('набор из 3', '3件套').needsReview, false);
  assert.equal(risk('10 штук', '单品').needsReview, true);
  assert.equal(risk('1 кг 10 см 0,5 л', '1000g 100mm 500ml').needsReview, false);
  for (const pair of [['2 kg', '500g'], ['10 cm', '10mm'], ['1L', '200ml'], ['30×20 см', '10x20cm']]) {
    assert.ok(risk(...pair).needsReview);
  }
  assert.equal(risk('10×20 см', '200x100mm').needsReview, false);
});

test('M62 shipping and recommendation thresholds', () => {
  const ship = formula.estimateCrossborderShippingCny;
  assert.deepEqual(ship(null, 99), { shippingCny: 18, estimated: true, tierLabel: '缺重默认估算' });
  assert.equal(ship(500, 135).shippingCny, 21.32);
  assert.equal(ship(500, 135).estimated, false);
  assert.match(ship(501, 135).tierLabel, /标准/);
  assert.match(ship(100, 136).tierLabel, /标准/);
  assert.match(ship(2000, 635).tierLabel, /标准/);
  assert.match(ship(2001, 635).tierLabel, /经济/);
  assert.equal(ship(1000, 700).shippingCny, 59.28);
  assert.equal(ship(3000, 700).shippingCny, 100.88);
  const decide = extra => formula.decideCostingVerdict({
    validPriceCount: 4, profitAfterVatCny: 20, marginAfterVatPct: 20, ...extra,
  });
  assert.equal(decide().verdict, 'RECOMMEND');
  assert.equal(decide({ profitAfterVatCny: -1 }).verdict, 'REJECT');
  assert.equal(decide({ quantityRisk: { needsReview: true } }).verdict, 'REVIEW');
  assert.equal(decide({ validPriceCount: 1 }).verdict, 'REVIEW');
  assert.match(decide({ marginAfterVatPct: 81 }).reason, /错款/);
  assert.notEqual(decide({ targetMarginPct: 21 }).verdict, 'RECOMMEND');
  assert.equal(decide({ maxMarginPct: 19 }).verdict, 'REVIEW');
});

test('M62 detail and supplier panels expose VAT switching and use the actual purchase input', () => {
  const panel = read('content/ozon-panel.js');
  assert.match(panel, /costCny:\s*Number\(state.inputs && state.inputs.cost\) \|\| 0/);
  assert.match(panel, /VAT 税后利润预测/);
  for (const js of [panel, read('content/source-costing-panel.js')]) {
    assert.match(js, /data-vat-pct/);
    assert.match(js, /含税净利/);
    assert.match(js, /税后毛利率/);
  }
});

test('M62 standalone supplier core uses selected SKU, actual freight, commission and VAT', () => {
  const window = {};
  vm.runInNewContext(read('shared/source-costing/panel-core.js'), { window, globalThis: window });
  const core = window.SS_ERP_SOURCE_COSTING_CORE;
  for (const [title, specText] of [['30×20 см', '10x20cm'], ['комплект из 5', '2个装'], ['0,5 л', '500ml']]) {
    const risk = core.analyzeProductRisk({ title }, { selectedSku: { specText } });
    assert.deepEqual({ ...risk }, formula.analyzeQuantityAndSpecRisk(title, specText));
  }
  for (const vatPct of [undefined, 0, 5, 22]) {
    const { result } = window.SS_ERP_SOURCE_COSTING_CORE.computeCosting({
      status: { snapshot: { userConfig: { selectedServiceIds: ['a'] }, catalogSnapshot: { services: [{ id: 'a' }] } } },
      inputs: { priceRMB: 122, weightG: 100, cost: 40, commissionPct: 18, vatPct },
      ozon: { title: '6 шт' }, product: { title: '杯子', selectedSku: { specText: '2个装' } },
      ruleEngine: { buildServiceQuote: () => ({ available: true, matchedRule: {} }), resolveBestQuote: quotes => quotes[0] },
      profitEngine: { enrichQuote: () => ({ shippingCost: 15, commissionPct: 18, profit: 45.04 }) },
    });
    assert.equal(result.vatPct, vatPct ?? 22);
    assert.equal(result.quantityRisk.needsReview, true);
    const expected = formula.calculateVatProfitComparison({ sellPriceCny: 122, costCny: 40, shippingCny: 15, commissionPct: 18, vatPct });
    assert.deepEqual({ ...result.vatComparison }, expected);
  }
});

test('M62 quick estimates respect explicit rates, shipping and post-tax verdicts', () => {
  const input = { ozonPriceRub: 1220, rubPerCny: 10, commissionRate: 0, weightGrams: 100, costCny: 30 };
  const m = mtop.estimateOzonQuickMargin(input);
  assert.equal(m.logisticsCny, 6.76);
  assert.equal(m.shippingEstimated, false);
  assert.equal(m.vatAmountCny, 22);
  assert.equal(m.profitBeforeVatCny, 85.24);
  assert.equal(m.profitAfterVatCny, 63.24);
  assert.equal(mtop.estimateOzonQuickMargin({ ...input, weightGrams: null }).shippingEstimated, true);
  const assess = (title, cost, vatPct) => mtop.evaluateSourceMatchVerdict({
    ...input, ozonTitle: '6 шт.', vatPct,
    items: [cost, cost + 1, cost - 1, 500].map(priceCny => ({ priceCny, title })),
  });
  const r = assess('2个装', 30);
  assert.equal(r.reliableCostCny, 30);
  assert.ok(r.quantityRisk.needsReview);
  assert.notEqual(r.verdict, 'RECOMMEND');
  assert.equal(assess('6个装', 30).verdict, 'RECOMMEND');
  assert.match(assess('6个装', 75).reason, /20%/);
  assert.match(assess('6个装', 10, 0).reason, /错款/);
});

test('M62 strict and loose filters distinguish missing data from definite exclusions', () => {
  const state = { ...list.createDefaultFilterState(), minSoldCount: 5, minRating: 4 };
  assert.equal(state.includeInsufficientData, false);
  const item = { rating: 4, soldCount: null };
  assert.equal(list.evaluateItemFilterStatus(item, state), 'insufficient');
  assert.equal(list.matchesQuickFilter(item, state), false);
  state.includeInsufficientData = true;
  assert.equal(list.matchesQuickFilter(item, state), true);
  assert.equal(list.evaluateItemFilterStatus({ rating: 3 }, state), 'mismatch');
  assert.equal(list.matchesQuickFilter({ soldCount: 0 }, state), false);
  assert.equal(list.evaluateItemFilterStatus({ rating: 4, soldCount: 5 }, state), 'match');
});

test('M62 Excel export contains a STORE workbook with correct CRC, literal text and costing data', () => {
  const bytes = list.buildOzonListXlsxBytes([{
    sku: '000123', title: '=1+1<&\u0001', url: 'https://www.ozon.ru/product/123/',
    image: 'https://cdn1.ozone.ru/s3/multimedia-1/67890.jpg', priceRub: 1200,
    weightGrams: 345, soldCount: 12, soldSum: 14400, sellerCount: 3, salesSchema: 'rFBS', isCrossBorder: true,
    costing: { reliableCostCny: 18.52, margin: { profitAfterVatCny: -2.15, marginAfterVatPct: -1.79 },
      label: '需要复核', quantityRisk: { reason: '数量不同' } },
  }], { rubPerCny: 10 });
  assert.ok(bytes instanceof Uint8Array);
  const b = Buffer.from(bytes);
  const files = new Map();
  let pos = 0;
  while (b.readUInt32LE(pos) === 0x04034b50) {
    assert.equal(b.readUInt16LE(pos + 8), 0);
    const nameEnd = pos + 30 + b.readUInt16LE(pos + 26);
    const start = nameEnd + b.readUInt16LE(pos + 28);
    const end = start + b.readUInt32LE(pos + 18);
    assert.equal(crc32(b.subarray(start, end)), b.readUInt32LE(pos + 14));
    files.set(b.toString('utf8', pos + 30, nameEnd), b.toString('utf8', start, end));
    pos = end;
  }
  assert.equal(b.readUInt32LE(pos), 0x02014b50);
  assert.equal(b.readUInt32LE(b.length - 22), 0x06054b50);
  assert.equal(b.readUInt32LE(b.length - 6), pos);
  for (const name of ['[Content_Types].xml', '_rels/.rels', 'xl/workbook.xml', 'xl/_rels/workbook.xml.rels']) assert.ok(files.has(name));
  const xml = files.get('xl/worksheets/sheet1.xml');
  assert.doesNotMatch(xml, /<f[ >]|\u0001/);
  for (const text of ['SKU', '详情页', '标题', 'RUB', 'CNY', '重量', '月销量', '月销售额', '跟卖', '发货', '卖家类型',
    '风险等级', '多件装', '采购价', '含税净利', '毛利率', '核价建议', '主图链接', '000123', '=1+1&lt;&amp;', '>120<', '跨境',
    'rFBS', '18.52', '-2.15', '-1.79', '需要复核', '数量不同', 'https://cdn1.ozone.ru/s3/multimedia-1/67890.jpg', 'A1:R2']) assert.ok(xml.includes(text), text);
});

test('M62 list UI wires three states, XLSX download and local VAT recalculation', () => {
  const overlay = read('content/ozon-list-overlay.js');
  for (const s of ['evaluateItemFilterStatus', 'includeInsufficientData', '含数据不足项（宽松模式）', 'buildOzonListXlsxBytes',
    '导出 Excel (.xlsx)', 'data-vat-pct', '去极值采购价', '含税净利', 'weightGrams', 'rubPerCny']) assert.ok(overlay.includes(s), s);
});

test('M62 list drawer uses the same card price, weight and FX when changing VAT without another search', async () => {
  const overlay = read('content/ozon-list-overlay.js');
  const body = {};
  const buttons = [0, 5, 22].map(vatPct => ({
    dataset: { vatPct }, style: {}, setAttribute() {},
    addEventListener(event, callback) { this[event] = callback; },
  }));
  const panel = {
    isConnected: true, style: {}, querySelectorAll: () => buttons,
    querySelector: selector => selector.includes('img-search-body') ? body : { addEventListener() {} },
  };
  let searches = 0;
  const context = {
    window: {}, document: { getElementById: () => null, createElement: () => panel, body: { appendChild() {} } },
    SS_ERP_OZON_PRICING_FORMULA: formula, SS_ERP_OZON_LIST_TOOLS: list,
    OZON_CALC_CONFIG_STORE: { readFxSnapshot: async () => ({ cnyPerCurrency: { RUB: 0.1 } }) },
    setTimeout, clearTimeout,
    chrome: { runtime: { sendMessage(message, cb) {
      assert.equal(message.type, 'ss-erp:ozon-source-image-search');
      searches++;
      cb({ ok: true, items: [29, 30, 31, 500].map(priceCny => ({ priceCny, title: '水杯2个装' })) });
    } } },
  };
  const bootstrap = overlay.indexOf('  if (chrome.runtime && chrome.runtime.onMessage)');
  assert.ok(bootstrap > 0);
  vm.runInNewContext(overlay.slice(0, bootstrap) +
    'globalThis.drawer = showSourceImageSearchPopover; globalThis.cache = costingBySku; }());', context);
  const dom = { title: 'Чашки 6 шт.', price: 1220, priceCurrency: 'RUB', image: 'fixture' };
  await context.drawer('11111111', dom, { avgPrice: 2000, weightGrams: 100 });
  assert.match(body.innerHTML, /轻小件.*100 g.*6\.76/);
  assert.match(body.innerHTML, /多件装/);
  for (const [index, profit] of [[2, 36.4], [0, 58.4], [1, 52.59]]) {
    buttons[index].click();
    assert.equal(context.cache.get('11111111').costing.margin.profitAfterVatCny, profit);
    assert.ok(body.innerHTML.includes('含税净利 ¥' + profit));
  }
  assert.equal(searches, 1);
  await context.drawer('22222222', { ...dom, price: 122, priceCurrency: 'CNY' }, {});
  assert.equal(context.cache.get('22222222').costing.margin.revenueCny, 122);
  assert.match(body.innerHTML, /缺重默认估算/);
});
