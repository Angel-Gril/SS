// 1688 真实包装回填 + 扩展分品类默认包装 + 类目/性别感知 Ozon 尺码映射（4295 + 9533）+ 本土仓标记属性提醒测试（RED → GREEN）
import assert from 'node:assert/strict';
import test from 'node:test';
import { planAttributes } from '../extensions/ss-erp/lanes/jingpu/attribute-plan.js';
import {
  canAutoAcceptReview, defaultPackagingFor, prepareReview, resolvePackagingFor,
} from '../extensions/ss-erp/lanes/jingpu/review.js';
import {
  VISION_REPORT_KEYS, buildVisionPrompt,
} from '../extensions/ss-erp/shared/ozon/vision-prompt.js';
import {
  extractVisionPackaging,
} from '../extensions/ss-erp/shared/ozon/packaging-rules.js';
import { recommendCategories } from '../extensions/ss-erp/pages/donor/ozon-category-search.js';
import {
  detectSizeProfile, extractCleanSizeToken, manufacturerSizeOf, mapToRussianSize,
} from '../extensions/ss-erp/shared/ozon/size-map.js';
import { acceptSkuDrafts, prepareSkuDrafts } from '../extensions/ss-erp/lanes/jingpu/sku.js';
import { WAREHOUSE_ID, reviewed } from './jingpu-lane-publish-fixtures.mjs';

test('P1: 1688 real packaging (per-SKU > product-level) overrides defaults, guards wholesale >50kg, and expands category defaults', async () => {
  // 扩展分品类默认包装
  assert.deepEqual(defaultPackagingFor({ zhName: '板凳', ruName: 'Скамья' }), { weightG: 2500, widthMm: 380, heightMm: 480, depthMm: 380 });
  assert.deepEqual(defaultPackagingFor({ zhName: '拉杆箱', ruName: 'Чемодан' }), { weightG: 3200, widthMm: 380, heightMm: 550, depthMm: 240 });
  assert.deepEqual(defaultPackagingFor({ zhName: '运动鞋', ruName: 'Кроссовки' }), { weightG: 750, widthMm: 240, heightMm: 120, depthMm: 320 });
  assert.deepEqual(defaultPackagingFor({ zhName: '便当盒', ruName: 'Ланч-бокс' }), { weightG: 650, widthMm: 220, heightMm: 120, depthMm: 240 });
  assert.deepEqual(defaultPackagingFor({ zhName: '收纳盒', ruName: 'Кофр' }), { weightG: 500, widthMm: 260, heightMm: 120, depthMm: 320 });
  assert.deepEqual(defaultPackagingFor({ zhName: '发夹', ruName: 'Заколка' }), { weightG: 80, widthMm: 120, heightMm: 30, depthMm: 160 });
  assert.deepEqual(defaultPackagingFor({ zhName: 'T恤', ruName: 'Футболка' }), { weightG: 250, widthMm: 200, heightMm: 40, depthMm: 300 });

  // 1688 逐 SKU 包装透传 sku.js 并优先于整品包装和默认值
  const collected = {
    sourceUrl: 'https://detail.1688.com/offer/1001.html',
    product: {
      global_data: {
        product_name: '测试保温饭盒',
        packaging: {
          dimensions: { weight_g: 680, length_mm: 230, width_mm: 180, height_mm: 110 },
        },
      },
      sku_matrix: [
        {
          sku_unique_id: 's-small',
          specs: { color_name_cn: '米白色', size_name_cn: '二件套' },
          price: { amount: 15.2 },
          stock_quantity: 100,
          sku_image_url: 'https://img.example/1.jpg',
          packaging: { weight_g: 520, length_mm: 210, width_mm: 160, height_mm: 95 },
        },
        {
          sku_unique_id: 's-large',
          specs: { color_name_cn: '卡其色', size_name_cn: '三件套' },
          price: { amount: 20.5 },
          stock_quantity: 100,
          sku_image_url: 'https://img.example/2.jpg',
        },
      ],
    },
  };
  const drafts = prepareSkuDrafts(collected);
  const confirmed = acceptSkuDrafts({ drafts: drafts.drafts, translate: [] }, drafts);
  assert.deepEqual(confirmed.skus[0].packaging, { weightG: 520, depthMm: 210, widthMm: 160, heightMm: 95 });
  assert.equal(confirmed.skus[1].packaging, undefined);

  // resolvePackagingFor 优先级：SKU 包装 > 整品包装 > 类目默认
  const smallPkg = resolvePackagingFor({ sku: confirmed.skus[0], collected, category: { zhName: '便当盒', ruName: 'Ланч-бокс' } });
  assert.equal(smallPkg.source, 'sku');
  assert.deepEqual(smallPkg.packaging, { weightG: 520, depthMm: 210, widthMm: 160, heightMm: 95 });

  const largePkg = resolvePackagingFor({ sku: confirmed.skus[1], collected, category: { zhName: '便当盒', ruName: 'Ланч-бокс' } });
  assert.equal(largePkg.source, 'product');
  assert.deepEqual(largePkg.packaging, { weightG: 680, depthMm: 230, widthMm: 180, heightMm: 110 });

  // 整箱批发超重（> 50kg）自动防呆拦截，回退类目默认并记 warning
  const cartonCollected = {
    product: { global_data: { packaging: { dimensions: { weight_g: 85000, length_mm: 1200, width_mm: 800, height_mm: 600 } } } },
  };
  const guarded = resolvePackagingFor({ sku: {}, collected: cartonCollected, category: { zhName: 'T恤', ruName: 'Футболка' } });
  assert.equal(guarded.source, 'default');
  assert.equal(guarded.packaging.weightG, 250);
  assert.equal(guarded.ignoredExtremeWeight, 85000);

  // prepareReview 实际把 1688 实采包装写进审核条目并附带来源说明
  const { offerId, outputs } = await reviewed('skirt');
  const withPkg = structuredClone(outputs);
  withPkg.collect.product.global_data.packaging = { dimensions: { weight_g: 340, length_mm: 280, width_mm: 220, height_mm: 45 } };
  const prepared = prepareReview({ outputs: withPkg, offerBase: offerId, warehouses: [{ warehouse_id: WAREHOUSE_ID, name: 'W' }] });
  assert.equal(prepared.cards[0].items[0].weight, 340);
  assert.equal(prepared.cards[0].items[0].depth, 280);
  assert.equal(prepared.cards[0].items[0].width, 220);
  assert.equal(prepared.cards[0].items[0].height, 45);
  assert.ok(prepared.notes.some((n) => /1688.*包装/.test(n)));
});

test('P2: size-map handles men/women/jeans/children/shoes profiles, cleans dirty 1688 weight-tagged specs, and fills 4295 + 9533', async () => {
  assert.equal(detectSizeProfile({ sourceTitle: '男士短袖T恤纯棉潮牌', category: { zhName: 'T恤', ruName: 'Футболка' } }), 'men_apparel');
  assert.equal(detectSizeProfile({ sourceTitle: '法式碎花连衣裙女夏', category: { zhName: '连衣裙', ruName: 'Платье' } }), 'women_apparel');
  assert.equal(detectSizeProfile({ sourceTitle: '高腰直筒牛仔裤男修身', category: { zhName: '牛仔裤', ruName: 'Джинсы' } }), 'jeans');
  assert.equal(detectSizeProfile({ sourceTitle: '儿童纯棉卫衣男童春装', category: { zhName: '卫衣', ruName: 'Толстовка' } }), 'children_apparel');
  assert.equal(detectSizeProfile({ sourceTitle: '夏季透气网面运动鞋男', category: { zhName: '运动鞋', ruName: 'Кроссовки' } }), 'shoes');

  // 清洗 1688 脏规格
  assert.deepEqual(extractCleanSizeToken('M 100-110斤'), { token: 'M', kind: 'letter' });
  assert.deepEqual(extractCleanSizeToken('2XL【建议140-160斤】'), { token: '2XL', kind: 'letter' });
  assert.deepEqual(extractCleanSizeToken('均码 80-130斤'), { token: '均码', kind: 'one_size' });
  assert.deepEqual(extractCleanSizeToken('120cm'), { token: '120', kind: 'number' });
  assert.deepEqual(extractCleanSizeToken('W30'), { token: '30', kind: 'waist' });
  assert.deepEqual(extractCleanSizeToken('39码'), { token: '39', kind: 'number' });

  // 按类目与性别换算俄码
  assert.equal(mapToRussianSize('S', 'women_apparel'), '44');
  assert.equal(mapToRussianSize('M', 'women_apparel'), '46');
  assert.equal(mapToRussianSize('S', 'men_apparel'), '46');
  assert.equal(mapToRussianSize('M 100-110斤', 'men_apparel'), '48');
  assert.equal(mapToRussianSize('2XL【建议140-160斤】', 'men_apparel'), '54');
  assert.equal(mapToRussianSize('W30', 'jeans'), '46');
  assert.equal(mapToRussianSize('32码', 'jeans'), '50');
  assert.equal(mapToRussianSize('120cm', 'children_apparel'), '120');
  assert.equal(mapToRussianSize('39码', 'shoes'), '39');
  assert.equal(mapToRussianSize('均码 80-130斤', 'women_apparel'), 'универсальный');

  assert.equal(manufacturerSizeOf('M 100-110斤'), 'M');
  assert.equal(manufacturerSizeOf('2XL【建议140-160斤】'), '2XL');
  assert.equal(manufacturerSizeOf('均码 80-130斤'), '');

  // 端到端 planAttributes：男装短袖 T 恤带体重斤数脏规格，4295 应映到男装俄码 48/50/54（非女装 46/48/52），9533 同步填 M/L/2XL
  const fields = [
    { attributeId: 8229, name: '类型', required: true, ownership: 'SKU', isCollection: false, dictionaryId: 10 },
    { attributeId: 31, name: '品牌', required: true, ownership: 'SKU', isCollection: false, dictionaryId: 20 },
    { attributeId: 10096, name: '商品颜色', required: true, ownership: 'SKU', isCollection: true, dictionaryId: 30 },
    { attributeId: 4295, name: '俄罗斯尺码', required: true, ownership: 'SKU', isCollection: true, dictionaryId: 40 },
    { attributeId: 9533, name: '制造商尺码', required: false, ownership: 'SKU', isCollection: false, dictionaryId: 0 },
    { attributeId: 9163, name: '性别', required: true, ownership: 'SKU', isCollection: false, dictionaryId: 50 },
    { attributeId: 23536, name: '需要标记代码', required: false, ownership: 'SKU', isCollection: false, dictionaryId: 0 },
  ];
  const dicts = {
    8229: [{ id: 93244, value: 'Футболка' }],
    31: [{ id: 126745801, value: 'Нет бренда' }],
    10096: [{ id: 101, value: 'черный' }, { id: 102, value: 'белый' }],
    4295: [44, 46, 48, 50, 52, 54, 56].map((n) => ({ id: 4000 + n, value: String(n) })),
    9163: [{ id: 501, value: 'Мужской' }, { id: 502, value: 'Женский' }],
  };
  const skus = [
    { key: 'b-m', colour: '黑色', size: 'M 100-115斤', priceCny: 20 },
    { key: 'b-l', colour: '黑色', size: 'L 115-130斤', priceCny: 20 },
    { key: 'w-2xl', colour: '白色', size: '2XL【建议150-165斤】', priceCny: 20 },
  ];
  const planned = await planAttributes({
    fields,
    skus,
    sourceTitle: '男士短袖T恤纯棉宽松潮牌',
    offerId: '99887766',
    category: { categoryId: 200000933, typeId: 93244, zhName: 'T恤', ruName: 'Футболка' },
    dictionary: async (attrId) => dicts[attrId] || [],
  });
  const ruBySku = Object.fromEntries(planned.rows.filter((r) => r.attributeId === 4295 && !r.unresolved).map((r) => [r.skuKey, r.value]));
  assert.deepEqual(ruBySku, { 'b-m': '48', 'b-l': '50', 'w-2xl': '54' }, '男装字母码必须按男装表换算（S=46, M=48, L=50, 2XL=54）');

  const mfrBySku = Object.fromEntries(planned.rows.filter((r) => r.attributeId === 9533).map((r) => [r.skuKey, r.value]));
  assert.deepEqual(mfrBySku, { 'b-m': 'M', 'b-l': 'L', 'w-2xl': '2XL' }, '9533 制造商尺码应同步填清洗后的原尺码');

  // 绝不强行写 23536=false（避免 Ozon marking_auto_corrected 警告且兼容未来本土仓）
  assert.equal(planned.rows.some((r) => r.attributeId === 23536), false);
});

test('P3: review.js surfaces a non-blocking Честный ЗНАК / FBO-FBS marking note when category includes attr 23536 or 22232', async () => {
  const { offerId, outputs } = await reviewed('skirt');
  const withMarking = structuredClone(outputs);
  withMarking.copy.fields = [
    ...withMarking.copy.fields,
    { attributeId: 23536, name: '需要标记代码', required: false },
  ];
  const prepared = prepareReview({ outputs: withMarking, offerBase: offerId, warehouses: [{ warehouse_id: WAREHOUSE_ID, name: 'W' }] });
  assert.ok(prepared.notes.some((n) => /Честный ЗНАК|诚实标签/.test(n)), '应展示本土仓诚实标签温和提示');
  assert.equal(canAutoAcceptReview(prepared), true, '诚实标签温和提示不应阻断无异常自动上架');
});

test('P4: vision prompt requests single-item packaging estimate, resolvePackagingFor ranks 1688 > vision > boxed toy/model fallback', async () => {
  const prompt = buildVisionPrompt({
    product: { title: '1:64蓝牙桌面迷你合金遥控叉车吊车工程模型玩具', skus: [{ label: '黄色 / 1:64', color: '黄色', size: '1:64' }] },
    fields: [],
    categoryTitle: '玩具车',
  });
  assert.ok(prompt.includes('包装估算'), 'vision prompt should ask for single-item packaging estimate');
  assert.ok(prompt.includes('weight_g') && prompt.includes('depth_mm'), 'vision prompt should specify packaging fields');
  assert.ok(VISION_REPORT_KEYS.includes('包装估算'));

  // extractVisionPackaging parses valid estimates and rejects extreme/invalid values
  assert.deepEqual(
    extractVisionPackaging({ 包装估算: { weight_g: 420, width_mm: 170, height_mm: 115, depth_mm: 230 } }),
    { weightG: 420, widthMm: 170, heightMm: 115, depthMm: 230 },
  );
  assert.equal(extractVisionPackaging({ 包装估算: { weight_g: 99999, width_mm: 0 } }), null);

  // Boxed toy / RC model fallback works via category OR 1688 sourceTitle
  assert.deepEqual(
    defaultPackagingFor({ zhName: '遥控车', ruName: 'Машинка на радиоуправлении' }),
    { weightG: 450, widthMm: 180, heightMm: 120, depthMm: 240 },
  );
  assert.deepEqual(
    defaultPackagingFor({ zhName: '其他', ruName: 'Прочее' }, '1:64蓝牙桌面迷你合金遥控叉车吊车工程模型玩具'),
    { weightG: 450, widthMm: 180, heightMm: 120, depthMm: 240 },
  );

  // Priority: vision beats static default, but 1688 real packaging still beats vision
  const vision = { report: { 包装估算: { weight_g: 480, width_mm: 190, height_mm: 125, depth_mm: 250 } } };
  const fromVision = resolvePackagingFor({
    sku: {},
    collected: { product: { global_data: { product_name: '1:64 遥控叉车' } } },
    category: { zhName: '模型', ruName: 'Модель' },
    vision,
  });
  assert.equal(fromVision.source, 'vision');
  assert.deepEqual(fromVision.packaging, { weightG: 480, widthMm: 190, heightMm: 125, depthMm: 250 });

  const from1688 = resolvePackagingFor({
    sku: { packaging: { weightG: 390, widthMm: 165, heightMm: 105, depthMm: 215 } },
    collected: { product: { global_data: { product_name: '1:64 遥控叉车' } } },
    category: { zhName: '模型', ruName: 'Модель' },
    vision,
  });
  assert.equal(from1688.source, 'sku');
  assert.equal(from1688.packaging.weightG, 390);

  // prepareReview wires outputs.vision into packaging and surfaces a friendly note
  const { offerId, outputs } = await reviewed('skirt');
  const withVision = structuredClone(outputs);
  withVision.vision = vision;
  const prepared = prepareReview({ outputs: withVision, offerBase: offerId, warehouses: [{ warehouse_id: WAREHOUSE_ID, name: 'W' }] });
  assert.equal(prepared.cards[0].items[0].weight, 480);
  assert.equal(prepared.cards[0].items[0].width, 190);
  assert.equal(prepared.cards[0].items[0].height, 125);
  assert.equal(prepared.cards[0].items[0].depth, 250);
  assert.ok(prepared.notes.some((n) => /视觉.*估算/.test(n)));
});

test('P5: toy/model titles with vehicle words (吊车/挖掘机/叉车) recommend 儿童用品 > 遥控玩具 instead of 建筑和装修 > 吊车', () => {
  const recs = recommendCategories({
    title: '1:64蓝牙桌面迷你合金遥控叉车吊车带拖板自卸挖掘机工程模型玩具',
  }, 5);
  assert.ok(recs.length > 0, 'should return category recommendations');
  assert.equal(recs[0].typeId, 95528, `top-1 should be 遥控玩具 (95528), got ${recs[0].label} (${recs[0].typeId}) under ${recs[0].pathTitles?.join(' > ')}`);
  assert.equal(recs[0].pathTitles[0], '儿童用品');
});
