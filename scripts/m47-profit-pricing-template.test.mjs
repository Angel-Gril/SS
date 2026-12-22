// M47 RED -> GREEN 测试（推荐顺序 #1：精铺利润定价模板）：
//   1. 兼容旧版固定倍率模式（mode: 'multiplier' / 默认缺省），并能在低价品（如 ¥3 抹布 × 300% = ¥9）时算出真实亏损预警；
//   2. 新增「利润反算定价模板」（mode: 'profit_template'），复用 shared/ozon/pricing-calculator.js 的真实 GUOO FBS 运费档、
//      尾程费、Ozon 类目佣金、汇损/退货率、目标毛利率与单件最低保底毛利（minProfitCny），彻底杜绝低价品亏本；
//   3. prepareReview 先解析包装件重尺再按单件真实重量/体积算价，输出预估毛利摘要或在倍率模式亏本时给出清晰预警；
//   4. normalizePricing / readPricing / writePricing 严格校验边界值，settings-render 正确回显利润模板试算结果。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import {
  DEFAULT_PRICING,
  computePrice,
  estimateNetProfit,
  normalizePricing,
  readPricing,
  writePricing,
} from '../extensions/ss-erp/lanes/jingpu/pricing.js';
import { prepareReview } from '../extensions/ss-erp/lanes/jingpu/review.js';
import { memoryStorage } from './jingpu-lane-fakes.mjs';

test('M47-1: multiplier mode preserves exact legacy formula while estimateNetProfit catches underwater low-cost items', () => {
  const legacy = computePrice(3, DEFAULT_PRICING);
  assert.equal(legacy.price, 9);
  assert.equal(legacy.oldPrice, 13.5);

  const check = estimateNetProfit({
    costCny: 3,
    sellPriceCny: 9,
    weightG: 150,
    widthMm: 150,
    heightMm: 50,
    depthMm: 200,
    commissionRate: 18,
    domesticFeeCny: 3,
    otherRate: 3,
  });
  assert.ok(check.grossProfitCny < 0, `¥3 进价卖 ¥9 扣除跨境运费+佣金必亏本，实际毛利: ${check.grossProfitCny}`);
  assert.ok(check.crossBorderFeeCny > 0);
});

test('M47-2: profit_template mode prevents loss on ¥3 cleaning cloth and honors targetMarginRate + minProfitCny', () => {
  const tpl = normalizePricing({
    mode: 'profit_template',
    sellPercent: 300,
    oldPricePercent: 150,
    commissionRate: 18,
    targetMarginRate: 20,
    minProfitCny: 8,
    domesticFeeCny: 3,
    otherRate: 3,
    frontDiscountRate: 30,
    preferredMode: 'auto',
  });
  assert.equal(tpl.mode, 'profit_template');
  assert.equal(tpl.minProfitCny, 8);

  const cloth = computePrice(3, tpl, { weightG: 120, widthMm: 150, heightMm: 40, depthMm: 200 });
  assert.ok(cloth.price > 20, `¥3 抹布在利润模板下必须覆盖运费+佣金+¥8保底毛利，实际售价: ${cloth.price}`);
  assert.ok(cloth.oldPrice > cloth.price, '划线价应高于售价');
  assert.ok(cloth.profitEstimate, '利润模板必须返回 profitEstimate 明细');
  assert.ok(cloth.profitEstimate.grossProfitCny >= 7.9, `单件毛利应达到保底 ¥8，实际: ${cloth.profitEstimate.grossProfitCny}`);
  assert.ok(cloth.profitEstimate.channelName.includes('GUOO'), `应命中真实 GUOO 运费渠道，实际: ${cloth.profitEstimate.channelName}`);

  // 高客单商品（进价 ¥60，重 400g）：售价不应像固定 300%（¥180）那样虚高，同时稳定达标 20% 净利率
  const chair = computePrice(60, tpl, { weightG: 400, widthMm: 200, heightMm: 80, depthMm: 300 });
  assert.ok(chair.price < 180, `¥60 轻中件按利润反算应比盲目 ×300%（¥180）更有价格竞争力，实际: ${chair.price}`);
  assert.ok(chair.profitEstimate.grossMarginRate >= 19.5, `毛利率应达到目标 20%，实际: ${chair.profitEstimate.grossMarginRate}%`);
});

test('M47-3: profit_template gracefully handles oversized heavy packages outside GUOO tiers without NaN/crash', () => {
  const tpl = normalizePricing({
    mode: 'profit_template',
    commissionRate: 18,
    targetMarginRate: 20,
    minProfitCny: 10,
    domesticFeeCny: 5,
    otherRate: 3,
    frontDiscountRate: 25,
    preferredMode: 'auto',
  });
  const giant = computePrice(120, tpl, { weightG: 35000, widthMm: 1200, heightMm: 800, depthMm: 1500 });
  assert.ok(Number.isFinite(giant.price) && giant.price > 120);
  assert.ok(Number.isFinite(giant.oldPrice) && giant.oldPrice >= giant.price);
  assert.ok(giant.profitEstimate.grossProfitCny >= 9.5);
});

test('M47-4: storage round-trip validates bounds and preserves backward compatibility for old multiplier records', async () => {
  const storage = memoryStorage();
  // 旧数据只有 sellPercent / oldPricePercent（没有 mode 字段）
  await storage.set('ss-erp:jingpu:pricing:v1', { sellPercent: 250, oldPricePercent: 140 });
  const loadedOld = await readPricing(storage);
  assert.equal(loadedOld.mode, 'multiplier');
  assert.equal(loadedOld.sellPercent, 250);

  const saved = await writePricing(storage, {
    mode: 'profit_template',
    commissionRate: 16,
    targetMarginRate: 25,
    minProfitCny: 6,
    domesticFeeCny: 2.5,
    otherRate: 4,
    frontDiscountRate: 30,
    preferredMode: 'standard',
  });
  const reloaded = await readPricing(storage);
  assert.deepEqual(reloaded, saved);
  assert.equal(reloaded.mode, 'profit_template');
  assert.equal(reloaded.preferredMode, 'standard');

  assert.throws(() => normalizePricing({ mode: 'profit_template', commissionRate: 60, targetMarginRate: 40 }), /佣金|费率/u);
});

test('M47-5: prepareReview uses resolved SKU packaging for profit_template pricing and warns when multiplier pricing loses money', () => {
  const baseOutputs = {
    collect: { product: { global_data: { product_name: '银丝抹布厨房洗碗刷锅' } } },
    sku: { skus: [{ key: 's1', colour: '灰色', size: '', priceCny: 3, packaging: { weightG: 120, widthMm: 150, heightMm: 40, depthMm: 200 } }] },
    category: { categoryId: 17028718, typeId: 96024, ruName: 'Тряпка' },
    copy: {
      title: 'Тряпка кухонная с серебряной нитью',
      description: 'Удобная тряпка для мытья посуды.',
      skuKeys: ['s1'],
      fields: [{ attributeId: 8229, name: 'Тип', required: true }],
      rows: [{ attributeId: 8229, skuKey: null, value: 'Тряпка', dictionaryValueIds: [96024], unresolved: false }],
      split: { enabled: false, reason: '', cards: [] },
      textNotes: [],
    },
    images: { groups: [], slots: [{ id: 'main', kind: 'main', url: 'https://cdn.example/main.png' }] },
    translate: { images: [], notes: [] },
  };

  const profitPrepared = prepareReview({
    outputs: baseOutputs,
    offerBase: 'CLOTH-1',
    pricing: normalizePricing({
      mode: 'profit_template',
      commissionRate: 18,
      targetMarginRate: 20,
      minProfitCny: 8,
      domesticFeeCny: 3,
      otherRate: 3,
      frontDiscountRate: 30,
      preferredMode: 'auto',
    }),
  });
  const profitItem = profitPrepared.cards[0].items[0];
  assert.ok(Number(profitItem.price) > 20, `利润模板算价应防亏本，实际: ${profitItem.price}`);
  assert.ok(profitPrepared.notes.some((n) => /利润定价模板/.test(n)), '应输出利润定价模板汇总说明');

  const lossPrepared = prepareReview({
    outputs: baseOutputs,
    offerBase: 'CLOTH-1',
    pricing: DEFAULT_PRICING,
  });
  assert.equal(Number(lossPrepared.cards[0].items[0].price), 9);
  assert.ok(lossPrepared.notes.some((n) => /亏损预警/.test(n)), '固定倍率算价低于运费+佣金成本时应给出亏损预警');

  const html = fs.readFileSync('extensions/ss-erp/lanes/jingpu/workbench.html', 'utf8');
  assert.ok(html.includes('profit_template'), 'workbench.html 设置弹窗应提供利润反算定价模板选项');

  const bridgeSrc = fs.readFileSync('extensions/ss-erp/content/page-bridge.js', 'utf8');
  assert.ok(bridgeSrc.includes('Object.values(loaderData)'), 'page-bridge 应兼容非 home 键的淘宝/天猫 loaderData 详情切片');
});
