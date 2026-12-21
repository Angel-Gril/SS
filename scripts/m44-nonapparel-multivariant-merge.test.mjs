// M44 RED -> GREEN 测试：
//   1. 非服装类目（梳子 17028985/93999、牙刷杯 17027905/92044）具备 9048 合并属性与 isAspect 变体维度（10096/10097）时，
//      detectVariantSupport 判定支持多变体同卡合并，不再误报 VARIANT_UNSUPPORTED；
//   2. 真实 6-SKU 梳子（型号/带logo 区分，无中文颜色词）与真实 15-SKU 牙刷杯（多色组合套装，10096 首色碰撞），
//      自动补全无中文的俄文 10097（Название цвета），共享同一个 9048，合并为 1 张多变体卡并调用 AI 生成完整俄文标题；
//   3. 当类目确实必须拆卡且规则标题过短（如光秃秃的「Расческа」/「Стакан из металла」）时，改由 AI 生成高质量俄文标题；
//   4. 确实既无合并属性也无双维度（或旧夹具无 9048 / 无 isAspect）的类目仍按预期返回 VARIANT_UNSUPPORTED。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { detectVariantSupport, variantBlockers } from '../extensions/ss-erp/shared/ozon/variant-key.js';
import { planCopyWithSplit } from '../extensions/ss-erp/lanes/jingpu/copy.js';
import { createCopyWriter } from '../extensions/ss-erp/lanes/jingpu/copy-ai.js';
import { heroGroups } from '../extensions/ss-erp/lanes/jingpu/variant-images.js';

const HAN = /[㐀-鿿]/u;

const COMB_FIELDS = [
  { attributeId: 85, name: 'Бренд', required: true, ownership: 'PRODUCT', isCollection: false, isAspect: false, dictionaryId: 28732849 },
  { attributeId: 8229, name: 'Тип', required: true, ownership: 'PRODUCT', isCollection: false, isAspect: false, dictionaryId: 1960 },
  { attributeId: 9048, name: 'Название модели (для объединения в одну карточку)', required: false, ownership: 'PRODUCT', isCollection: false, isAspect: false, dictionaryId: 0 },
  { attributeId: 4191, name: 'Аннотация', required: false, ownership: 'PRODUCT', isCollection: false, isAspect: false, dictionaryId: 0 },
  { attributeId: 10096, name: 'Цвет товара', required: false, ownership: 'SKU', isCollection: true, isAspect: true, dictionaryId: 1494 },
  { attributeId: 10097, name: 'Название цвета', required: false, ownership: 'SKU', isCollection: false, isAspect: true, dictionaryId: 0 },
];

const CUP_FIELDS = [
  { attributeId: 85, name: 'Бренд', required: true, ownership: 'PRODUCT', isCollection: false, isAspect: false, dictionaryId: 28732849 },
  { attributeId: 8229, name: 'Тип', required: true, ownership: 'PRODUCT', isCollection: false, isAspect: false, dictionaryId: 1960 },
  { attributeId: 9048, name: 'Название модели (для объединения в одну карточку)', required: false, ownership: 'PRODUCT', isCollection: false, isAspect: false, dictionaryId: 0 },
  { attributeId: 4191, name: 'Аннотация', required: false, ownership: 'PRODUCT', isCollection: false, isAspect: false, dictionaryId: 0 },
  { attributeId: 10096, name: 'Цвет товара', required: false, ownership: 'SKU', isCollection: true, isAspect: true, dictionaryId: 1494 },
  { attributeId: 10097, name: 'Название цвета', required: false, ownership: 'SKU', isCollection: false, isAspect: true, dictionaryId: 0 },
];

const COLOR_DICT = [
  { id: 61573, value: 'бежевый' },
  { id: 61574, value: 'черный' },
  { id: 61580, value: 'розовый' },
  { id: 61581, value: 'синий' },
  { id: 61582, value: 'фиолетовый' },
  { id: 61584, value: 'серый' },
  { id: 61585, value: 'белый' },
];

function makeDict(typeId, typeName) {
  const map = {
    85: [{ id: 126745801, value: 'Нет бренда' }],
    8229: [{ id: typeId, value: typeName }],
    10096: COLOR_DICT,
  };
  return async (id) => map[id] || [];
}

function fakeAiWriter({ title, description }) {
  const calls = [];
  const send = async (type, payload) => {
    if (type === 'ss-erp:direct-category-keywords') return { keywords: [], source: '' };
    if (type === 'ss-erp:direct-ai-text') {
      const kind = payload.messages[0].role === 'system' ? 'title' : 'description';
      calls.push(kind);
      return { content: kind === 'title' ? title : description, model: payload.model };
    }
    throw new Error(`unexpected ${type}`);
  };
  const write = createCopyWriter({
    send,
    config: { baseUrl: 'https://example.invalid', apiKey: 'sk-test', textModel: 'qwen4-max' },
    vision: null,
  });
  return { write, calls };
}

test('M44-1: detectVariantSupport supports non-apparel categories with 9048 + isAspect (comb 17028985/93999 & cup 17027905/92044)', () => {
  const comb = detectVariantSupport({ fields: COMB_FIELDS, skuCount: 6 });
  assert.equal(comb.supported, true, `梳子类目应支持多变体同卡，实际: ${comb.reason}`);
  assert.deepEqual(variantBlockers({ fields: COMB_FIELDS, skuCount: 6 }).blockers, []);

  const cup = detectVariantSupport({ fields: CUP_FIELDS, skuCount: 15 });
  assert.equal(cup.supported, true, `牙刷杯类目应支持多变体同卡，实际: ${cup.reason}`);
  assert.deepEqual(variantBlockers({ fields: CUP_FIELDS, skuCount: 15 }).blockers, []);

  // 无合并属性且无尺码的类目仍不允许成组
  const noMerge = COMB_FIELDS.filter((f) => f.attributeId !== 9048);
  const resNoMerge = variantBlockers({ fields: noMerge, skuCount: 4 });
  assert.equal(resNoMerge.info.supported, false);
  assert.equal(resNoMerge.blockers[0]?.code, 'VARIANT_UNSUPPORTED');
});

test('M44-2: real 6-SKU comb (607099717266) merges into ONE 6-variant card with unique Russian 10097 and full AI title', async () => {
  const skus = [
    { key: '4257993788616', colour: 'L06822托尼盖', size: '', priceCny: 6 },
    { key: '4257993788617', colour: 'L6112托尼盖', size: '', priceCny: 6 },
    { key: '4257993788618', colour: 'L06819托尼盖', size: '', priceCny: 6 },
    { key: '5324403538277', colour: '带logo06822', size: '', priceCny: 7 },
    { key: '5324403538276', colour: '带logo6112', size: '', priceCny: 7 },
    { key: '5324403538275', colour: '带logo06819', size: '', priceCny: 7 },
  ];
  const aiTitle = 'Расческа парикмахерская профессиональная антистатическая карбоновая для стрижки и укладки волос';
  const aiDesc = 'Профессиональная парикмахерская расческа с антистатическим покрытием для точной стрижки и укладки.';
  const { write, calls } = fakeAiWriter({ title: aiTitle, description: aiDesc });

  const out = await planCopyWithSplit({
    fields: COMB_FIELDS,
    skus,
    sourceTitle: '专业美发剪发梳防静电耐高温碳素梳子理发店专用',
    offerId: '607099717266',
    category: { categoryId: 17028985, typeId: 93999, ruName: 'Расческа' },
    dictionary: makeDict(93999, 'Расческа'),
  }, write);

  assert.equal(out.split.enabled, false, `6 款梳子应合并为一张多变体卡，实际拆卡原因: ${out.split.reason}`);
  assert.equal(out.titleSource, 'ai');
  assert.equal(out.title, aiTitle);
  assert.ok(calls.includes('title'));

  const mergeRows = out.rows.filter((r) => r.attributeId === 9048 && !r.unresolved);
  assert.ok(mergeRows.length >= 1, '必须保留 9048 合并属性');
  assert.equal(new Set(mergeRows.map((r) => r.value)).size, 1, '同卡所有 SKU 的 9048 必须一致');
  assert.equal(mergeRows[0].value, '607099717266');

  const colorNames = out.rows.filter((r) => r.attributeId === 10097 && !r.unresolved);
  assert.equal(colorNames.length, 6, '6 个型号款式应各有独立的 10097 颜色名称');
  assert.equal(new Set(colorNames.map((r) => r.value)).size, 6, '6 个 SKU 的 10097 必须两两不同');
  for (const row of colorNames) {
    assert.ok(row.value.length > 0 && !HAN.test(row.value), `10097 不能含中文: ${row.value}`);
  }
});

test('M44-3: real 15-SKU toothbrush cup (1092402435936) merges into ONE 15-variant card with 15 unique Russian 10097 values', async () => {
  const labels = [
    '粉色+蓝色+紫色+灰色【304不锈钢 防霉抗菌】',
    '粉色+蓝色+紫色【304不锈钢 防霉抗菌】',
    '蓝色+紫色+灰色【304不锈钢 防霉抗菌】',
    '粉色+灰色+紫色【304不锈钢 防霉抗菌】',
    '粉色+蓝色+灰色【304不锈钢 防霉抗菌】',
    '紫色+粉色【304不锈钢 防霉抗菌】',
    '蓝色+灰色【304不锈钢 防霉抗菌】',
    '粉色+灰色【304不锈钢 防霉抗菌】',
    '紫色+蓝色【304不锈钢 防霉抗菌】',
    '紫色+灰色【304不锈钢 防霉抗菌】',
    '粉色+蓝色【304不锈钢 防霉抗菌】',
    '粉色【304不锈钢 防霉抗菌】',
    '蓝色【304不锈钢 防霉抗菌】',
    '紫色【304不锈钢 防霉抗菌】',
    '灰色【304不锈钢 防霉抗菌】',
  ];
  const skus = labels.map((colour, i) => ({ key: `cup-${i + 1}`, colour, size: '', priceCny: 12 + i }));
  const aiTitle = 'Стакан для зубных щеток из нержавеющей стали 304 антибактериальный для ванной комнаты';
  const aiDesc = 'Прочный стакан для зубных щеток из нержавеющей стали 304. Не ржавеет и легко моется.';
  const { write } = fakeAiWriter({ title: aiTitle, description: aiDesc });

  const out = await planCopyWithSplit({
    fields: CUP_FIELDS,
    skus,
    sourceTitle: '304不锈钢漱口杯家用刷牙杯子简约牙刷杯防摔抗菌',
    offerId: '1092402435936',
    category: { categoryId: 17027905, typeId: 92044, ruName: 'Стакан для зубных щеток' },
    dictionary: makeDict(92044, 'Стакан для зубных щеток'),
  }, write);

  assert.equal(out.split.enabled, false, `15 款牙刷杯应合并为一张多变体卡，实际拆卡原因: ${out.split.reason}`);
  assert.equal(out.titleSource, 'ai');
  assert.equal(out.title, aiTitle);

  const colorNames = out.rows.filter((r) => r.attributeId === 10097 && !r.unresolved);
  assert.equal(colorNames.length, 15, '15 个 SKU 应各有 10097');
  assert.equal(new Set(colorNames.map((r) => r.value)).size, 15, '15 个 SKU 的 10097 必须全部唯一');
  for (const row of colorNames) {
    assert.ok(row.value.length > 0 && !HAN.test(row.value), `10097 不能含中文: ${row.value}`);
  }
});

test('M44-4: when a category truly has to split and ruleTitle is bare (<20 chars), split cards upgrade to AI SEO title', async () => {
  const noMergeFields = COMB_FIELDS.filter((f) => f.attributeId !== 9048);
  const skus = [
    { key: 'a', colour: 'L06822托尼盖', size: '', priceCny: 6 },
    { key: 'b', colour: 'L6112托尼盖', size: '', priceCny: 6 },
  ];
  const aiTitle = 'Расческа парикмахерская антистатическая карбоновая для стрижки волос';
  const aiDesc = 'Профессиональная расческа для стрижки и укладки волос.';
  const { write, calls } = fakeAiWriter({ title: aiTitle, description: aiDesc });

  const out = await planCopyWithSplit({
    fields: noMergeFields,
    skus,
    sourceTitle: '专业美发剪发梳防静电碳素梳子',
    offerId: '607099717266',
    category: { categoryId: 17028985, typeId: 93999, ruName: 'Расческа' },
    dictionary: makeDict(93999, 'Расческа'),
  }, write);

  assert.equal(out.split.enabled, true);
  assert.ok(calls.includes('title'), '规则标题过短时拆卡也应调用 AI 生成标题');
  assert.equal(out.split.cards.length, 2);
  for (const card of out.split.cards) {
    assert.equal(card.title, aiTitle, '每张拆出的卡不应退化成光秃秃的 Расческа');
  }
});

test('M44-5: 15-SKU cup produces 15 distinct heroGroups via 10097; 2-style x 2-size apparel shares 10097 per style (2 heroGroups)', async () => {
  const cupSkus = [
    { key: 'c1', colour: '粉色+蓝色+紫色+灰色【304】', size: '', image: 'https://img.example/1.jpg' },
    { key: 'c2', colour: '粉色+蓝色【304】', size: '', image: 'https://img.example/2.jpg' },
    { key: 'c3', colour: '粉色【304】', size: '', image: 'https://img.example/3.jpg' },
  ];
  const cupOut = await planCopyWithSplit({
    fields: CUP_FIELDS,
    skus: cupSkus,
    sourceTitle: '304不锈钢漱口杯',
    offerId: '1092402435936',
    category: { categoryId: 17027905, typeId: 92044, ruName: 'Стакан для зубных щеток' },
    dictionary: makeDict(92044, 'Стакан для зубных щеток'),
  });
  const cupHeroes = heroGroups({ skus: cupSkus, rows: cupOut.rows, split: false });
  assert.equal(cupHeroes.length, 3, '粉色四件套/两件套/单件必须各自独立出首图，不能混成一张粉色图');

  const apparelFields = [
    ...COMB_FIELDS,
    { attributeId: 4295, name: 'Российский размер', required: true, ownership: 'SKU', isCollection: true, isAspect: true, dictionaryId: 835 },
  ];
  const apparelSkus = [
    { key: 'a1', colour: 'A01款', size: 'S', image: 'https://img.example/a.jpg' },
    { key: 'a2', colour: 'A01款', size: 'M', image: 'https://img.example/a.jpg' },
    { key: 'b1', colour: 'B02款', size: 'S', image: 'https://img.example/b.jpg' },
    { key: 'b2', colour: 'B02款', size: 'M', image: 'https://img.example/b.jpg' },
  ];
  const apparelDict = async (id) => {
    if (id === 4295) return [{ id: 1, value: '44' }, { id: 2, value: '46' }];
    return makeDict(93999, 'Расческа')(id);
  };
  const appOut = await planCopyWithSplit({
    fields: apparelFields,
    skus: apparelSkus,
    sourceTitle: '服装测试',
    offerId: 'APP-1',
    category: { categoryId: 200000933, typeId: 93999, ruName: 'Платье' },
    dictionary: apparelDict,
  });
  const appHeroes = heroGroups({ skus: apparelSkus, rows: appOut.rows, split: false });
  assert.equal(appHeroes.length, 2, '同款多尺码应共享同一个 10097，只生成 2 张款式首图');
});

test('M44-6: ERP source listing check short-circuits Jingpu-synced items and Yandex dialog exposes loading/retry/guidance', () => {
  const listingSrc = fs.readFileSync('apps/web/src/components/collect-source/source-listing-check-section.tsx', 'utf8');
  assert.ok(listingSrc.includes('sourceDirectListingInfo(item)'));
  assert.ok(listingSrc.includes('if (directListing.listed)'));
  assert.ok(listingSrc.includes('精铺扩展直连上架状态'));

  const yandexSrc = fs.readFileSync('apps/web/src/components/yandex/product-manager.tsx', 'utf8');
  assert.ok(yandexSrc.includes('正在读取 Yandex 店铺币种与仓库配置'));
  assert.ok(yandexSrc.includes('重新读取店铺配置'));
  assert.ok(yandexSrc.includes('priceStepHint'));
});
