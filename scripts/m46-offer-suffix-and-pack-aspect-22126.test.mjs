// M46 RED -> GREEN 测试（基于 3 个真实 Ozon 上架实测暴露的线上问题）：
//   1. offerSuffix 不再产出仅含标点/连字符的非法后缀（修复 894922303583-- 线上实测问题）；
//   2. 非服装耗材类目（如抹布 17028718/96024）使用 22126（Общее количество, шт / 总数量）作为 isAspect 时，
//      1条/2条/3条 自动填入 22126 并合并为 1 张 3 变体同卡，不再拆成 3 张单品卡；
//   3. 规格括号内含件数/对数（如 发夹 999987239209 的「山茶花珍珠毛绒发夹【1对】」）保留数量信息，
//      生成自然俄文 10097（含 1 пара / 2 шт.）而非丢弃括号只剩「бежевый (3)」；
//   4. 确实拆卡且共享 AI 标题时，若各卡款式带有不同件数（如 1条/2条/3条），各卡标题自动附带「, 1 шт.」等数量后缀加以区分。
import assert from 'node:assert/strict';
import test from 'node:test';
import { offerSuffix, offerIdFor } from '../extensions/ss-erp/shared/publish/direct-lane.js';
import { planCopyWithSplit } from '../extensions/ss-erp/lanes/jingpu/copy.js';
import { createCopyWriter } from '../extensions/ss-erp/lanes/jingpu/copy-ai.js';

const HAN = /[㐀-鿿]/u;

test('M46-1: offerSuffix never emits bare hyphens/underscores (fixes 894922303583-- live bug)', () => {
  const realGloveLabel = '款式 1 / 【6-12岁】均码 机器人-【翻盖设计】上青色或黑色随机发';
  const suffix = offerSuffix(realGloveLabel, 0);
  assert.ok(/[A-Za-z0-9]/.test(suffix), `后缀必须包含字母或数字，实际: "${suffix}"`);
  assert.ok(!/^[-_]|[-_]$/.test(suffix), `后缀不能以连字符或下划线开头/结尾，实际: "${suffix}"`);
  const offerId = offerIdFor('894922303583', realGloveLabel, 0);
  assert.ok(!offerId.includes('--') && !offerId.endsWith('-'), `货号不应出现双连字符或尾连字符，实际: "${offerId}"`);

  assert.equal(offerSuffix('黑色---升级款', 2), '3');
  assert.equal(offerSuffix('粉色_加厚版', 1), '2');
  assert.equal(offerSuffix('黑色 / -XL-', 0), 'XL');
});

test('M46-2: cloth category 17028718/96024 with isAspect 22126 (Общее количество, шт) merges 1条/2条/3条 into ONE 3-variant card', async () => {
  const fields = [
    { attributeId: 85, name: 'Бренд', required: true, ownership: 'PRODUCT', isCollection: false, isAspect: false, dictionaryId: 28732849 },
    { attributeId: 8229, name: 'Тип', required: true, ownership: 'PRODUCT', isCollection: false, isAspect: false, dictionaryId: 1960 },
    { attributeId: 9048, name: 'Название модели (для объединения в одну карточку)', required: false, ownership: 'PRODUCT', isCollection: false, isAspect: false, dictionaryId: 0 },
    { attributeId: 4191, name: 'Аннотация', required: false, ownership: 'PRODUCT', isCollection: false, isAspect: false, dictionaryId: 0 },
    { attributeId: 10096, name: 'Цвет товара', required: false, ownership: 'SKU', isCollection: true, isAspect: true, dictionaryId: 1494 },
    { attributeId: 22126, name: 'Общее количество, шт', required: false, ownership: 'SKU', isCollection: false, isAspect: true, dictionaryId: 0 },
    { attributeId: 9889, name: 'Размер (ДхШхВ), см', required: false, ownership: 'SKU', isCollection: false, isAspect: true, dictionaryId: 0 },
  ];
  const skus = [
    { key: 'c1', colour: '1条', size: '1片', priceCny: 3 },
    { key: 'c2', colour: '2条', size: '1片', priceCny: 8 },
    { key: 'c3', colour: '3条', size: '1片', priceCny: 8 },
  ];
  const dicts = {
    85: [{ id: 126745801, value: 'Нет бренда' }],
    8229: [{ id: 96024, value: 'Тряпка' }],
    10096: [{ id: 61584, value: 'серый' }],
  };

  const out = await planCopyWithSplit({
    fields,
    skus,
    sourceTitle: '银丝抹布厨房洗碗刷锅不伤手清洁百洁布耐磨钢丝球',
    offerId: '1102715895638',
    category: { categoryId: 17028718, typeId: 96024, ruName: 'Тряпка' },
    dictionary: async (id) => dicts[id] || [],
  });

  assert.equal(out.split.enabled, false, `抹布 1条/2条/3条 应通过 22126 合为一张多变体卡，实际拆卡原因: ${out.split.reason}`);
  const qtyRows = out.rows.filter((r) => r.attributeId === 22126 && !r.unresolved);
  assert.deepEqual(
    qtyRows.map((r) => [r.skuKey, r.value]).sort(),
    [['c1', '1'], ['c2', '2'], ['c3', '3']],
  );
});

test('M46-3: hair-clip SKU bracket quantity 【1对】/【2个装】 is preserved in Russian 10097 instead of losing quantity', async () => {
  const fields = [
    { attributeId: 85, name: 'Бренд', required: true, ownership: 'PRODUCT', isCollection: false, isAspect: false, dictionaryId: 28732849 },
    { attributeId: 8229, name: 'Тип', required: true, ownership: 'PRODUCT', isCollection: false, isAspect: false, dictionaryId: 1960 },
    { attributeId: 9048, name: 'Название модели (для объединения в одну карточку)', required: false, ownership: 'PRODUCT', isCollection: false, isAspect: false, dictionaryId: 0 },
    { attributeId: 4191, name: 'Аннотация', required: false, ownership: 'PRODUCT', isCollection: false, isAspect: false, dictionaryId: 0 },
    { attributeId: 10096, name: 'Цвет товара', required: false, ownership: 'SKU', isCollection: true, isAspect: true, dictionaryId: 1494 },
    { attributeId: 10097, name: 'Название цвета', required: false, ownership: 'SKU', isCollection: false, isAspect: true, dictionaryId: 0 },
  ];
  const skus = [
    { key: 'h1', colour: '山茶花珍珠毛绒发夹', size: '', priceCny: 8.9 },
    { key: 'h2', colour: '满钻流苏毛绒发夹', size: '', priceCny: 8.9 },
    { key: 'h3', colour: '山茶花珍珠毛绒发夹【1对】', size: '', priceCny: 14.9 },
  ];
  const dicts = {
    85: [{ id: 126745801, value: 'Нет бренда' }],
    8229: [{ id: 97576, value: 'Заколка для волос' }],
    10096: [{ id: 61573, value: 'бежевый' }],
  };

  const out = await planCopyWithSplit({
    fields,
    skus,
    sourceTitle: '秋冬毛绒闪钻发夹雪花水钻发饰侧边夹子发卡',
    offerId: '999987239209',
    category: { categoryId: 29183107, typeId: 97576, ruName: 'Заколка для волос' },
    dictionary: async (id) => dicts[id] || [],
  });

  assert.equal(out.split.enabled, false);
  const pairRow = out.rows.find((r) => r.attributeId === 10097 && r.skuKey === 'h3');
  assert.ok(pairRow && !HAN.test(pairRow.value), `10097 不得含中文: ${pairRow?.value}`);
  assert.match(pairRow.value, /1\s*пара/iu, `【1对】应转译为俄文 1 пара，实际: ${pairRow?.value}`);
});

test('M46-4: when pack-count SKUs genuinely split into separate cards with shared AI title, each card title appends its Russian pack count', async () => {
  const noAspectFields = [
    { attributeId: 85, name: 'Бренд', required: true, ownership: 'PRODUCT', isCollection: false, isAspect: false, dictionaryId: 28732849 },
    { attributeId: 8229, name: 'Тип', required: true, ownership: 'PRODUCT', isCollection: false, isAspect: false, dictionaryId: 1960 },
    { attributeId: 4191, name: 'Аннотация', required: false, ownership: 'PRODUCT', isCollection: false, isAspect: false, dictionaryId: 0 },
    { attributeId: 10096, name: 'Цвет товара', required: false, ownership: 'SKU', isCollection: true, isAspect: true, dictionaryId: 1494 },
  ];
  const skus = [
    { key: 's1', colour: '1条', size: '', priceCny: 3 },
    { key: 's2', colour: '3条', size: '', priceCny: 8 },
  ];
  const send = async (type, payload) => {
    if (type === 'ss-erp:direct-category-keywords') return { keywords: [], source: '' };
    if (type === 'ss-erp:direct-ai-text') {
      const kind = payload.messages[0].role === 'system' ? 'title' : 'description';
      return {
        content: kind === 'title'
          ? 'Тряпка для мытья посуды кухонная с серебряной нитью'
          : 'Удобная кухонная тряпка с серебряной нитью для бережной чистки посуды.',
        model: payload.model,
      };
    }
    throw new Error(`unexpected ${type}`);
  };
  const write = createCopyWriter({
    send,
    config: { baseUrl: 'https://example.invalid', apiKey: 'sk-test', textModel: 'qwen4-max' },
    vision: null,
  });
  const out = await planCopyWithSplit({
    fields: noAspectFields,
    skus,
    sourceTitle: '银丝抹布厨房洗碗刷锅清洁百洁布',
    offerId: 'SPLIT-QTY',
    category: { categoryId: 17028718, typeId: 96024, ruName: 'Тряпка' },
    dictionary: async (id) => ({
      85: [{ id: 126745801, value: 'Нет бренда' }],
      8229: [{ id: 96024, value: 'Тряпка' }],
      10096: [{ id: 61584, value: 'серый' }],
    }[id] || []),
  }, write);

  assert.equal(out.split.enabled, true);
  assert.equal(out.split.cards.length, 2);
  assert.match(out.split.cards[0].title, /1 шт\.$/u);
  assert.match(out.split.cards[1].title, /3 шт\.$/u);
  assert.notEqual(out.split.cards[0].title, out.split.cards[1].title);
});
