// M32 RED -> GREEN 测试：
//   1. 第 5 阶段 AI 协助补填缺失的 Ozon 必填属性（copy-ai.js + copy.js + title-ai.js）：
//      - 对缺失的官方字典必填属性（如宠物类目「专为 / Предназначено для」、美妆「使用范围」等），优先连同字典候选值送给 AI 补填，
//        经 finishAttributes 严格校验真实 dictionaryValueIds 后并入 rows，消除假卡点；
//      - 严禁把条码/认证/海关编码等敏感必填项交给 AI 编造；AI 返回无效字典值时仍标 unresolved 并继续拦截；
//   2. Layer 1 众包类目映射无 1688 面包屑时按 AI 提炼 coreZh 兜底沉淀与命中（category-ai-ranker.js + category-detect.js）：
//      - 1688 采集不到 source_category 时，自动以 AI 提炼出的标准核心品类名 coreZh 作为 mappingKey，
//        确认类目时同时写入本地缓存与 ERP 众包映射，下次同品类秒中。
import assert from 'node:assert/strict';
import test from 'node:test';
import { createCopyStage, missingRequiredForCards } from '../extensions/ss-erp/lanes/jingpu/copy.js';
import { createCategoryStage } from '../extensions/ss-erp/shared/ozon/category-detect.js';
import { ALIYUN_KEY } from '../extensions/ss-erp/lanes/jingpu/models.js';
import { memoryStorage } from './jingpu-lane-fakes.mjs';

test('M32-1: copy stage uses AI + official Ozon dictionary to fill missing required fields (e.g. 专为) while skipping sensitive cert/barcode fields', async () => {
  const storage = memoryStorage();
  await storage.set(ALIYUN_KEY, {
    apiKey: 'sk-test-12345678',
    baseUrl: 'https://token-plan.maas.qianwenaiapi.com/compatible-mode/v1',
    visionModel: 'qwen3.8-flash',
    textModel: 'qwen4-max',
  });

  const fields = [
    { attributeId: 85, name: '品牌', required: true, dictionaryId: 28732849, ownership: 'PRODUCT' },
    { attributeId: 4191, name: '描述', required: false, dictionaryId: 0, ownership: 'PRODUCT' },
    { attributeId: 23171, name: '#Хештеги', required: false, dictionaryId: 0, ownership: 'PRODUCT' },
    { attributeId: 9501, name: '专为', required: true, dictionaryId: 5001, ownership: 'PRODUCT', valuePolicy: 'DICTIONARY' },
    { attributeId: 9999, name: 'Сертификат соответствия', required: true, dictionaryId: 0, ownership: 'PRODUCT' },
  ];
  const dicts = {
    85: [{ id: 126745801, value: 'Нет бренда' }],
    9501: [{ id: 101, value: 'Для кошек' }, { id: 102, value: 'Для собак' }, { id: 103, value: 'Для птиц' }],
  };

  let seoPromptSeen = '';
  const send = async (type, payload) => {
    if (type === 'ss-erp:direct-ozon-attributes') {
      return { fields };
    }
    if (type === 'ss-erp:direct-ozon-attribute-values') {
      return { values: dicts[payload.attributeId] || [] };
    }
    if (type === 'ss-erp:direct-category-keywords') return { keywords: [] };
    if (type === 'ss-erp:direct-competitor-pain-points') return { painPoints: [] };
    if (type === 'ss-erp:direct-ai-text') {
      const txt = payload.messages.map((m) => m.content).join('\n');
      if (payload.messages[0]?.role === 'system') {
        return { content: 'Автокормушка для кошек и собак 2 в 1 с поилкой', model: 'qwen4-max' };
      }
      if (txt.includes('Напиши описание товара')) {
        return { content: 'Удобная автокормушка и поилка 2 в 1 для кошек и собак из безопасного пластика.', model: 'qwen4-max' };
      }
      seoPromptSeen = txt;
      return {
        content: JSON.stringify({
          searchTags: ['автокормушка для кошек', 'миска для собак'],
          requiredAttributes: [
            { id: 9501, value: 'Для кошек' },
            { id: 9999, value: 'FAKE-CERT-123' },
          ],
          optionalAttributes: [],
        }),
        model: 'qwen4-max',
      };
    }
    throw new Error(`unexpected ${type}`);
  };

  const stage = createCopyStage({ send, storage });
  const result = await stage.run({
    productId: '758327979016',
    outputs: {
      collect: { product: { global_data: { product_name: '新款自动猫咪喂食器狗碗二合一饮水机' } } },
      sku: { skus: [{ key: 's1', colour: '灰色', size: '', priceCny: 10.88, stock: 100 }] },
      category: { categoryId: 17028673, typeId: 95186, ruName: 'Автокормушка', zhName: '宠物自动喂食器' },
      vision: { report: { 视觉总结: '灰色猫咪狗狗二合一自动喂食饮水器', 核心卖点: ['喂食饮水二合一', '大容量'] } },
    },
  });

  // 1. 9501「专为」应送进 AI 提示词并带真实字典选项；9999「Сертификат」绝不能送给 AI
  assert.ok(seoPromptSeen.includes('9501') && seoPromptSeen.includes('Для кошек'), '应把缺失的字典必填属性 9501 及候选值传给 AI');
  assert.ok(!seoPromptSeen.includes('9999'), '绝不能把认证/条码类敏感必填属性传给 AI 编造');

  // 2. 9501 经官方字典解析拿到真实 dictionaryValueIds=[101]，不再出现在 missingRequired 中
  const petTargetRow = result.rows.find((r) => r.attributeId === 9501);
  assert.ok(petTargetRow && !petTargetRow.unresolved, '9501 应被解析为有效必填行');
  assert.deepEqual(petTargetRow.dictionaryValueIds, [101]);

  // 3. 9999 虽被 AI 强行返回，仍必须被忽略拦截（绝不采纳编造的认证号）
  assert.equal(result.rows.some((r) => r.attributeId === 9999), false, '敏感认证属性绝不允许被 AI 编造写入');
  const missing = missingRequiredForCards({ fields: result.fields, whole: result, cards: result.split.cards });
  assert.ok(!missing.includes('专为'), '「专为」已补齐，不应再阻断生图');
  assert.ok(missing.includes('Сертификат соответствия'), '真正缺的认证号仍应保留拦截');
  assert.ok(result.textNotes.some((n) => /必填属性/u.test(n)), '审核提示应注明 AI 补齐了必填属性');
});

test('M32-2: category stage uses AI-extracted coreZh as crowdsourced mappingKey when 1688 source_category is empty', async () => {
  const storage = memoryStorage();
  await storage.set(ALIYUN_KEY, {
    apiKey: 'sk-test-12345678',
    baseUrl: 'https://token-plan.maas.qianwenaiapi.com/compatible-mode/v1',
    visionModel: 'qwen3.8-flash',
    textModel: 'qwen4-max',
  });

  const treeResp = (lang) => ({
    result: [{
      description_category_id: 17028673,
      category_name: lang === 'ZH_HANS' ? '宠物用品' : 'Товары для животных',
      children: [{ type_id: 95186, type_name: lang === 'ZH_HANS' ? '宠物自动喂食器' : 'Автокормушка' }],
    }],
  });

  const mappingCalls = [];
  const send = async (type, payload) => {
    if (type === 'ss-erp:direct-ozon-post') return treeResp(payload.body.language);
    if (type === 'ss-erp:direct-category-mapping') {
      mappingCalls.push(payload);
      return payload.action === 'get' ? { matches: [] } : { ok: true };
    }
    if (type === 'ss-erp:direct-ai-text') {
      const txt = payload.messages.map((m) => m.content).join('\n');
      if (txt.includes('coreRu')) {
        return { content: JSON.stringify({ coreZh: '宠物自动喂食器', coreRu: 'Автокормушка', altRu: [], domain: '宠物用品' }) };
      }
      return { content: JSON.stringify({ picks: [0] }) };
    }
    throw new Error(`unexpected ${type}`);
  };

  const stage = createCategoryStage({ send, storage });
  const prepared = await stage.run({
    platform: '1688',
    productId: '758327979016',
    outputs: {
      collect: {
        product: {
          global_data: { product_name: '新款自动猫咪喂食器狗碗二合一饮水机' },
          meta_info: { source_category: '' }, // 1688 面包屑为空！
        },
      },
    },
  });

  assert.equal(prepared.mappingKey, '宠物自动喂食器', '无 source_category 时应把 AI 提炼的 coreZh 作为 mappingKey');
  await stage.accept({ categoryId: 17028673, typeId: 95186 }, {
    platform: '1688',
    productId: '758327979016',
    prepared,
    outputs: { collect: { product: { meta_info: { source_category: '' } } } },
  });

  const recCall = mappingCalls.find((c) => c.action === 'record');
  assert.ok(recCall, '即使 1688 没采到面包屑，确认类目后也应按 coreZh 上报 ERP 众包映射');
  assert.equal(recCall.sourceCategory, '宠物自动喂食器');
  assert.equal(recCall.typeId, 95186);
  const localSaved = await storage.get('ss-erp:jingpu:catmap:v1:1688:宠物自动喂食器');
  assert.equal(localSaved?.typeId, 95186, '本地缓存也应以 coreZh 落盘');
});

test('M32-3: dom.js element() sets data-* and aria-* via setAttribute so upload-queue remove/pause/resume/unlock buttons work', async () => {
  const { element } = await import('../extensions/ss-erp/lanes/jingpu/dom.js');
  const attrs = new Map();
  const prevDoc = globalThis.document;
  globalThis.document = {
    createElement: (tag) => ({
      tagName: tag.toUpperCase(),
      setAttribute: (k, v) => attrs.set(k, String(v)),
      getAttribute: (k) => (attrs.has(k) ? attrs.get(k) : null),
      append: () => {},
    }),
  };
  try {
    const btn = element('button', {
      type: 'button',
      className: 'jingpu-ghost',
      'data-q-action': 'remove',
      'data-q-id': '1688:957717761902',
      'aria-label': '移除任务',
      textContent: '移除',
    });
    assert.equal(btn.getAttribute('data-q-action'), 'remove', 'data-q-action 必须通过 setAttribute 写入，否则 closest("button[data-q-action]") 永远为 null');
    assert.equal(btn.getAttribute('data-q-id'), '1688:957717761902');
    assert.equal(btn.getAttribute('aria-label'), '移除任务');
    assert.equal(btn.textContent, '移除');
  } finally {
    globalThis.document = prevDoc;
  }
});
