// 3 商品跨类目实战压测暴露的 P0/P1/P2 堵点修复 + 自定义 1688 进价倍率设置测试（RED → GREEN）：
//   B1 (P0): attribute-plan.js 在 singleCard 拆卡/单 SKU 模式下按真实 isCollection 裁剪且绝不误删必填属性（如 类型 8229、品牌 85/31）；
//            copy.js 在第 5 阶段末尾提前拦截真正缺必填属性的类目，绝不白烧第 6a 阶段生图费；
//   B2 (P1): 多颜色同卡商品的 AI 共享标题向 title-ai.js 透传 multiColor:true 提示并清洗俄文单色词（防止 1688 原标题里的「黑色」污染咖色 SKU）；
//   B3 (P1): 非服装类目（收纳盒/家居）规则标题识别常用家居卖点（透明/大容量/带盖/折叠/便携等）且绝不退化成单字词「Кофр」；
//   B4 (P1): 共享详情图默认 3 张（可选 3/4/5/7）、生图并发提至 6 路，使 2 色 6 图 1 个波次跑完；
//   B5 (P2): 新增 pricing.js 支持在设置里按 1688 进价的 xx% 倍率计算默认售价与划线原价，并在 SKU 确认页提供「批量填进价」。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { pruneForVariants } from '../extensions/ss-erp/lanes/jingpu/attribute-plan.js';
import { createCopyStage, missingRequiredForCards } from '../extensions/ss-erp/lanes/jingpu/copy.js';
import { createCopyWriter, stripSingleColorWordsRu } from '../extensions/ss-erp/lanes/jingpu/copy-ai.js';
import { DEFAULT_SHARED_COUNT, SHARED_COUNT_OPTIONS } from '../extensions/ss-erp/lanes/jingpu/image-mode.js';
import { createImagesStage, PRODUCTION_CONCURRENCY } from '../extensions/ss-erp/lanes/jingpu/images.js';
import {
  DEFAULT_PRICING, PRICING_KEY, computePrice, normalizePricing, readPricing, writePricing,
} from '../extensions/ss-erp/lanes/jingpu/pricing.js';
import { createReviewStage, prepareReview, priceFor } from '../extensions/ss-erp/lanes/jingpu/review.js';
import { buildRuTitle } from '../extensions/ss-erp/shared/ozon/title-rules.js';
import { memoryStorage } from './jingpu-lane-fakes.mjs';
import { WAREHOUSE_ID, fakeOzon, reviewed } from './jingpu-lane-publish-fixtures.mjs';

test('B1: singleCard never strips required non-collection attributes (e.g. 8229 Type / 85 Brand) when ownership is SKU, and Stage 5 blocks truly missing required fields before images', async () => {
  // 真实 Ozon 收纳盒类目 17027937/95483 的直连属性形状：direct-ozon-client 一律标 ownership:'SKU'，但 isCollection 为 false
  const fields = [
    { attributeId: 8229, name: '类型', required: true, ownership: 'SKU', isCollection: false, dictionaryId: 100 },
    { attributeId: 85, name: '品牌', required: true, ownership: 'SKU', isCollection: false, dictionaryId: 200 },
    { attributeId: 4389, name: '制造国', required: false, ownership: 'SKU', isCollection: false, dictionaryId: 300 },
    { attributeId: 10096, name: '商品颜色', required: false, ownership: 'SKU', isCollection: true, dictionaryId: 400 },
  ];
  const rows = [
    { attributeId: 8229, skuKey: 'sku-1', value: 'Кофр для хранения вещей', dictionaryValueIds: [95483], unresolved: false },
    { attributeId: 85, skuKey: 'sku-1', value: 'Нет бренда', dictionaryValueIds: [126745801], unresolved: false },
    { attributeId: 4389, skuKey: 'sku-1', value: 'Китай', dictionaryValueIds: [90295], unresolved: false },
    { attributeId: 10096, skuKey: 'sku-1', value: 'прозрачный', dictionaryValueIds: [61574], unresolved: false },
  ];
  const pruned = pruneForVariants({ fields, rows, skuCount: 1 });
  assert.equal(pruned.singleCard, true);
  assert.ok(pruned.rows.some((r) => r.attributeId === 8229), '必填属性 类型(8229) 绝不能在 singleCard 模式下被删');
  assert.ok(pruned.rows.some((r) => r.attributeId === 85), '必填属性 品牌(85) 绝不能在 singleCard 模式下被删');
  assert.equal(pruned.rows.some((r) => r.attributeId === 10096), false, '非必填集合属性 10096 在单卡不支持成组时照常裁剪');

  // 第 5 阶段提前拦截真正缺失的必填属性（不花钱进入第 6a 阶段生图）
  const missingFields = [
    { attributeId: 8229, name: '类型', required: true, ownership: 'SKU', isCollection: false, dictionaryId: 100 },
    { attributeId: 99999, name: '特殊认证编号', required: true, ownership: 'SKU', isCollection: false, dictionaryId: 0 },
  ];
  assert.deepEqual(
    missingRequiredForCards({
      fields: missingFields,
      whole: { rows: [{ attributeId: 8229, skuKey: 's1', value: 'Кофр', dictionaryValueIds: [1], unresolved: false }] },
      cards: [],
    }),
    ['特殊认证编号'],
  );

  const stage = createCopyStage({
    storage: memoryStorage(),
    send: async (type, payload) => {
      if (type === 'ss-erp:direct-ozon-attributes') return { fields: missingFields };
      if (type === 'ss-erp:direct-ozon-attribute-values') {
        if (payload.attributeId === 8229) return { values: [{ id: 1, value: 'Кофр' }], hasNext: false };
        return { values: [], hasNext: false };
      }
      throw new Error(type);
    },
  });
  const copyOutput = await stage.run({
    productId: '1054095623161',
    outputs: {
      collect: { product: { global_data: { product_name: '测试收纳盒' } } },
      sku: { skus: [{ key: 's1', colour: '高款带盖', size: '', priceCny: 7.82 }] },
      category: { categoryId: 17027937, typeId: 95483, ruName: 'Кофр', zhName: '收纳盒' },
    },
  });
  assert.deepEqual(copyOutput.missingRequired, ['特殊认证编号']);
  let generateCalls = 0;
  const imgStage = createImagesStage({
    storage: memoryStorage(),
    send: async (type) => {
      if (type === 'ss-erp:direct-image-generate') generateCalls += 1;
      throw new Error(`unexpected ${type}`);
    },
  });
  await assert.rejects(
    imgStage.run({
      productId: '1054095623161',
      outputs: {
        collect: { product: { global_data: { product_name: '测试收纳盒', images: ['https://img.example/1.jpg'] } } },
        sku: { skus: [{ key: 's1', colour: '高款带盖', size: '', priceCny: 7.82 }] },
        category: { categoryId: 17027937, typeId: 95483, ruName: 'Кофр', zhName: '收纳盒' },
        copy: copyOutput,
      },
      save: async () => {},
    }),
    /缺必填属性.*特殊认证编号.*提前拦截/,
  );
  assert.equal(generateCalls, 0, '缺必填属性时绝不能发起任何生图请求');
});

test('B2: multi-color AI titles pass multiColor prompt hint and strip stray Russian single-color words while preserving single-color titles', async () => {
  assert.equal(
    stripSingleColorWordsRu('Юбка женская из искусственной кожи, черная, А-силуэт, с высокой посадкой, короткая'),
    'Юбка женская из искусственной кожи, А-силуэт, с высокой посадкой, короткая',
  );
  assert.equal(
    stripSingleColorWordsRu('Футболка мужская белая хлопковая свободная'),
    'Футболка мужская хлопковая свободная',
  );

  const sent = [];
  const send = async (type, payload) => {
    sent.push({ type, payload });
    if (sent.length === 1) {
      return { content: 'Юбка женская из искусственной кожи, черная, А-силуэт, с высокой посадкой' };
    }
    return { content: 'Описание товара для Ozon на русском языке без проблем.' };
  };
  const writer = createCopyWriter({
    send,
    config: { baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1', apiKey: 'sk-test-12345678', textModel: 'qwen3-max' },
    vision: null,
  });
  const res = await writer({
    fields: [{ attributeId: 10096, name: '商品颜色' }],
    rows: [
      { attributeId: 10096, skuKey: 's1', value: 'черный', dictionaryValueIds: [1], unresolved: false },
      { attributeId: 10096, skuKey: 's2', value: 'коричневый', dictionaryValueIds: [2], unresolved: false },
    ],
    ruleTitle: 'Юбка женская А-силуэт',
    split: false,
    sourceTitle: 'PU皮半身裙女2023秋冬新款黑色小个子A字裙',
    typeName: 'Юбка',
  });
  assert.match(sent[0].payload.messages[1].content, /нескольких цветах|мультицвет/iu, '多颜色商品 prompt 必须显式禁止单一颜色词');
  assert.doesNotMatch(res.title, /черн/iu, '多颜色共享标题不得残留单一颜色词 черная');
  assert.match(res.title, /^Юбка женская из искусственной кожи/u);
});

test('B3: non-apparel rule titles extract storage/home features and never collapse to a bare single word', () => {
  const box = buildRuTitle({
    typeName: 'Кофр для хранения вещей',
    sourceTitle: '拼豆专用收纳盒套装54色颗粒分装瓶子大容量拼豆工具透明收纳盒子带盖',
  });
  assert.ok(box.title.split(/\s+/u).length >= 3, `非服装规则标题不应只有 1 个词，实际：${box.title}`);
  assert.match(box.title, /прозрачн/iu);
  assert.match(box.title, /вместительн/iu);
  assert.match(box.title, /с крышкой/iu);

  // 即使完全没命中特征词，也不应把多词俄文类目名砍成孤零零 1 个词
  const plain = buildRuTitle({
    typeName: 'Кофр для хранения вещей',
    sourceTitle: '测试商品名称无任何已知关键词',
  });
  assert.equal(plain.title, 'Кофр для хранения вещей');
});

test('B4: fast image defaults use sharedCount=3 (options 3/4/5/7) and PRODUCTION_CONCURRENCY=6', () => {
  assert.equal(DEFAULT_SHARED_COUNT, 3);
  assert.deepEqual([...SHARED_COUNT_OPTIONS], [3, 4, 5, 7]);
  assert.equal(PRODUCTION_CONCURRENCY, 6);
});

test('B5: configurable 1688 pricing multiplier persists in storage, applies in review stage, and workbench exposes pricing & bulk cost UI', async () => {
  assert.equal(PRICING_KEY, 'ss-erp:jingpu:pricing:v1');
  assert.equal(DEFAULT_PRICING.mode, 'multiplier');
  assert.equal(DEFAULT_PRICING.sellPercent, 300);
  assert.equal(DEFAULT_PRICING.oldPricePercent, 150);
  const normalized = normalizePricing({ sellPercent: 250, oldPricePercent: 120 });
  assert.equal(normalized.mode, 'multiplier');
  assert.equal(normalized.sellPercent, 250);
  assert.equal(normalized.oldPricePercent, 120);
  assert.throws(() => normalizePricing({ sellPercent: 20, oldPricePercent: 150 }), /50.*2000/);
  assert.throws(() => normalizePricing({ sellPercent: 300, oldPricePercent: 80 }), /100.*300/);

  assert.deepEqual(computePrice(20, { sellPercent: 250, oldPricePercent: 120 }), { price: 50, oldPrice: 60 });
  assert.deepEqual(priceFor(20, { sellPercent: 250, oldPricePercent: 120 }), { price: 50, oldPrice: 60 });
  // 默认不传 pricing 时仍保持 300% / 150%
  assert.deepEqual(priceFor(32), { price: 96, oldPrice: 144 });

  const storage = memoryStorage();
  await writePricing(storage, { sellPercent: 250, oldPricePercent: 125 });
  const stored = await readPricing(storage);
  assert.equal(stored.mode, 'multiplier');
  assert.equal(stored.sellPercent, 250);
  assert.equal(stored.oldPricePercent, 125);

  // 在 createReviewStage 里自动读出自定义倍率（32 元进价 × 250% = 80.00，原价 × 125% = 100.00）
  const { offerId, outputs } = await reviewed('skirt');
  const ozon = fakeOzon();
  const stage = createReviewStage({ send: ozon.send, storage });
  const prepared = await stage.run({ platform: '1688', productId: offerId, outputs });
  assert.equal(prepared.cards[0].items[0].price, '80.00');
  assert.equal(prepared.cards[0].items[0].oldPrice, '100.00');

  // 直接调 prepareReview 传 pricing 也生效
  const customPrepared = prepareReview({ outputs, offerBase: offerId, warehouses: [{ id: WAREHOUSE_ID, name: 'W' }], pricing: { sellPercent: 200, oldPricePercent: 100 } });
  assert.equal(customPrepared.cards[0].items[0].price, '64.00');
  assert.equal(customPrepared.cards[0].items[0].oldPrice, '64.00');

  // 工作台 HTML 包含批量填进价与定价倍率表单
  const html = fs.readFileSync('extensions/ss-erp/lanes/jingpu/workbench.html', 'utf8');
  assert.match(html, /id="jingpu-sku-bulk-price"/);
  assert.match(html, /id="jingpu-sku-bulk-apply"/);
  assert.match(html, /id="jingpu-settings-pricing"/);
});
