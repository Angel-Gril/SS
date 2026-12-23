import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_PRICING,
  computePrice,
  estimateNetProfit,
  normalizePricing,
} from '../extensions/ss-erp/shared/ozon/jingpu-pricing.js';

test('M55: jingpu profit_template pricing accounts for 22% Russia cross-border VAT cleanly', () => {
  assert.equal(DEFAULT_PRICING.vatRate, 0);
  const norm = normalizePricing({ mode: 'profit_template', vatRate: 22 });
  assert.equal(norm.vatRate, 22);
  assert.throws(() => normalizePricing({ vatRate: 40 }), /0%.*35%/);

  const pack = { weightG: 300, widthMm: 200, heightMm: 50, depthMm: 250 };
  const noVat = computePrice(30, { ...DEFAULT_PRICING, mode: 'profit_template', vatRate: 0 }, pack);
  const withVat22 = computePrice(30, { ...DEFAULT_PRICING, mode: 'profit_template', vatRate: 22 }, pack);

  // 开启 22% VAT 后，为维持同样 20% 税后毛利，反算售价必须明显高于 0% VAT，且 vatFeeCny > 0
  assert.ok(withVat22.price > noVat.price + 20, `expected VAT price ${withVat22.price} > noVat ${noVat.price} + 20`);
  assert.ok(withVat22.profitEstimate.vatFeeCny > 0);
  assert.ok(withVat22.profitEstimate.grossProfitCny >= DEFAULT_PRICING.minProfitCny - 0.1);

  // 同售价下 estimateNetProfit 计入 22% VAT 后毛利准确扣除含税剥离税额
  const est0 = estimateNetProfit({ costCny: 30, sellPriceCny: 122, ...pack, vatRate: 0 });
  const est22 = estimateNetProfit({ costCny: 30, sellPriceCny: 122, ...pack, vatRate: 22 });
  assert.equal(est22.vatFeeCny, 22);
  assert.ok(Math.abs((est0.grossProfitCny - est22.grossProfitCny) - 22) < 0.05);
});
