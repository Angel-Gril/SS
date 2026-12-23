import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_PRICING,
  computePrice,
  estimateNetProfit,
  normalizePricing,
  readPricing,
  writePricing,
} from '../extensions/ss-erp/shared/ozon/jingpu-pricing.js';
import { memoryStorage } from './jingpu-lane-fakes.mjs';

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

test('profit_template validates the stored precision before overwriting a valid template', async () => {
  const storage = memoryStorage();
  const rates = { mode: 'profit_template', commissionRate: 19.94, targetMarginRate: 50, otherRate: 20 };
  const saved = await writePricing(storage, rates);
  assert.equal(saved.commissionRate, 19.9);

  // 19.96 + 50 + 20 写入后变成 90%，24.96% VAT 写入后占含税售价的 20%。
  await assert.rejects(writePricing(storage, { ...rates, commissionRate: 19.96 }), /小于 90%/);
  await assert.rejects(writePricing(storage, { ...rates, commissionRate: 0, vatRate: 24.96 }), /小于 90%/);
  assert.deepEqual(await readPricing(storage), saved);
});

test('oversized profit_template meets both the selling price margin and the minimum profit after VAT', () => {
  const pack = { weightG: 35000, widthMm: 1200, heightMm: 400, depthMm: 500 };
  const costCny = 120;
  // 第一组由目标毛利率定价，第二组由保底毛利定价，逐项取整后仍须达标。
  for (const minProfitCny of [6, 902]) {
    const pricing = normalizePricing({ mode: 'profit_template', vatRate: 22, minProfitCny });
    const { price, profitEstimate } = computePrice(costCny, pricing, pack);
    assert.equal(profitEstimate.mode, 'fallback');
    const actual = estimateNetProfit({ costCny, sellPriceCny: price, ...pricing, ...pack });
    const fixedCosts = costCny + pricing.domesticFeeCny + actual.crossBorderFeeCny;
    const keep = 1 - (pricing.commissionRate + pricing.otherRate + pricing.targetMarginRate) / 100 - 22 / 122;
    assert.ok(price * keep - actual.lastMileFeeCny >= fixedCosts);
    assert.ok(actual.grossProfitCny >= price * pricing.targetMarginRate / 100);
    assert.ok(actual.grossProfitCny >= minProfitCny);
    assert.equal(profitEstimate.grossProfitCny, actual.grossProfitCny);
  }
});
