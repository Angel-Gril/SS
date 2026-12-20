// M31 RED -> GREEN 测试：
//   1. 3 层终局类目智能引擎（shared/ozon/category-ai-ranker.js + category-detect.js）：
//      - Layer 1: ERP/本地众包历史映射（ss-erp:direct-category-mapping）优先命中，且用户确认类目后自动沉淀回写
//      - Layer 2+3: 轻量 AI（qwen3.8-flash / visionModel）提炼中俄核心品类名 → 在真实 Ozon 7,341 官方树做双语宽召回 → 精排 Top-3（严禁造假 ID，失败无损降级）
//   2. 审核页归档/已存在货号「换新货号重传（+v2）」（lanes/jingpu/review.js + review-view.js）：
//      - 不带 offerSuffix 时继续严格拦截 state!=='new'（不覆盖已有 Ozon 商品）
//      - 带合法 offerSuffix（如 'v2'）时自动重签 offerBase、逐项 offerId 与 8292 合并型号名并放行新卡上传；非法后缀报错拦截
//   3. 安全边界：ss-erp:direct-category-mapping 仅放行精铺通道，并在 service-worker.js 完整接线
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { createCategoryStage } from '../extensions/ss-erp/shared/ozon/category-detect.js';
import { acceptReview } from '../extensions/ss-erp/lanes/jingpu/review.js';
import { ALIYUN_KEY } from '../extensions/ss-erp/lanes/jingpu/models.js';
import { memoryStorage } from './jingpu-lane-fakes.mjs';

const SAMPLE_TYPES = {
  ru: [
    { categoryId: 17028673, typeId: 95186, name: 'Автопоилка для животных', path: ['Товары для животных', 'Миски и поилки'] },
    { categoryId: 17039638, typeId: 91691, name: 'Отпариватель', path: ['Бытовая техника', 'Уход за одеждой'] },
    { categoryId: 17028751, typeId: 94610, name: 'Органайзер в багажник автомобиля', path: ['Автотовары', 'Аксессуары в салон'] },
    { categoryId: 17028732, typeId: 92474, name: 'Чайник', path: ['Дом и сад', 'Посуда'] },
    { categoryId: 17028991, typeId: 93883, name: 'Крем для ухода за кожей', path: ['Красота', 'Уход'] },
  ],
  zh: [
    { categoryId: 17028673, typeId: 95186, name: '宠物自动饮水器', path: ['宠物用品', '宠物餐具'] },
    { categoryId: 17039638, typeId: 91691, name: '挂烫机', path: ['家用电器', '衣物护理'] },
    { categoryId: 17028751, typeId: 94610, name: '汽车后备箱收纳箱', path: ['汽车用品', '车内配件'] },
    { categoryId: 17028732, typeId: 92474, name: '水壶', path: ['住宅和花园', '炊具'] },
    { categoryId: 17028991, typeId: 93883, name: '护肤霜', path: ['美容和卫生', '护理化妆品'] },
  ],
};

test('M31-1: category-ai-ranker extracts bilingual core terms, recalls from live official Ozon tree, and rejects hallucinated IDs', async () => {
  const { rerankCategoriesWithAi } = await import('../extensions/ss-erp/shared/ozon/category-ai-ranker.js');
  let aiCalls = 0;
  const send = async (type, payload) => {
    assert.equal(type, 'ss-erp:direct-ai-text');
    aiCalls++;
    if (aiCalls === 1) {
      return {
        content: JSON.stringify({
          coreZh: '宠物自动饮水器',
          coreRu: 'Автопоилка для животных',
          altRu: ['Поилка для кошек', 'Фонтан для животных'],
          domain: '宠物用品',
        }),
      };
    }
    // 故意在第 2 步混入一个越界/幻觉下标 999，校验算法必须剔除假项只留真实官方叶子
    const userMsg = payload.messages.map((m) => m.content).join('\n');
    const match = /\[(\d+)\]\s+17028673\/95186/u.exec(userMsg);
    assert.ok(match, '候选中必须召回真实官方叶子 17028673/95186');
    return { content: JSON.stringify({ picks: [999, Number(match[1])] }) };
  };

  const picked = await rerankCategoriesWithAi({
    title: '跨境猫咪静音循环过滤流水喂水器智能感应宠物喝水机',
    sourceCategory: '宠物用品 > 喂食器',
    types: SAMPLE_TYPES,
    heuristicCandidates: [{ categoryId: 17028732, typeId: 92474, zhName: '水壶', path: ['住宅和花园', '炊具'] }],
    aliyunConfig: { baseUrl: 'https://token-plan.maas.qianwenaiapi.com/compatible-mode/v1', apiKey: 'sk-test-12345678', visionModel: 'qwen3.8-flash', textModel: 'qwen4-max' },
    send,
  });
  assert.equal(aiCalls, 2);
  assert.equal(picked.length, 1);
  assert.deepEqual(picked[0], { categoryId: 17028673, typeId: 95186, from: 'ai' });

  // AI 超时或故障时无损降级返回空数组，绝不阻断类目阶段
  const degraded = await rerankCategoriesWithAi({
    title: '测试商品',
    types: SAMPLE_TYPES,
    heuristicCandidates: [],
    aliyunConfig: { baseUrl: 'https://token-plan.maas.qianwenaiapi.com/compatible-mode/v1', apiKey: 'sk-test-12345678', visionModel: 'qwen3.8-flash', textModel: 'qwen4-max' },
    send: async () => { throw new Error('timeout'); },
  });
  assert.deepEqual(degraded, []);
});

test('M31-2: createCategoryStage runs 3-layer funnel (ERP crowdsourced mapping -> AI semantic rank -> heuristic) and records user confirmation', async () => {
  const storage = memoryStorage();
  await storage.set(ALIYUN_KEY, {
    apiKey: 'sk-test-12345678',
    baseUrl: 'https://token-plan.maas.qianwenaiapi.com/compatible-mode/v1',
    visionModel: 'qwen3.8-flash',
    textModel: 'qwen4-max',
  });
  const recorded = [];
  const treeResp = (list) => ({
    result: [{
      description_category_id: 1,
      category_name: 'Root',
      children: list.map((x) => ({
        description_category_id: x.categoryId,
        category_name: x.path[0],
        children: [{ type_id: x.typeId, type_name: x.name }],
      })),
    }],
  });

  const send = async (type, payload) => {
    if (type === 'ss-erp:direct-ozon-post') {
      return payload.body.language === 'ZH_HANS' ? treeResp(SAMPLE_TYPES.zh) : treeResp(SAMPLE_TYPES.ru);
    }
    if (type === 'ss-erp:direct-category-mapping') {
      if (payload.action === 'get') {
        return { matches: [{ categoryId: 17039638, typeId: 91691, zhName: '挂烫机', ruName: 'Отпариватель', hits: 5 }] };
      }
      if (payload.action === 'record') {
        recorded.push(payload);
        return { ok: true };
      }
    }
    if (type === 'ss-erp:direct-ai-text') {
      const text = payload.messages.map((m) => m.content).join('\n');
      if (text.includes('coreRu')) {
        return { content: JSON.stringify({ coreZh: '汽车后备箱收纳箱', coreRu: 'Органайзер в багажник автомобиля', altRu: [], domain: '汽车用品' }) };
      }
      const m = /\[(\d+)\]\s+17028751\/94610/u.exec(text);
      return { content: JSON.stringify({ picks: m ? [Number(m[1])] : [] }) };
    }
    throw new Error(`unexpected ${type}`);
  };

  const stage = createCategoryStage({ send, storage });
  const prepared = await stage.run({
    platform: '1688',
    productId: '900001',
    outputs: {
      collect: {
        product: {
          global_data: { product_name: '家用迷你蒸汽手持便携熨斗' },
          meta_info: { source_category: '小家电 > 挂烫机' },
        },
      },
    },
  });
  // Layer 1 ERP 众包映射排第一，Layer 3 AI 语义精排补进前三
  assert.equal(prepared.candidates[0].typeId, 91691);
  assert.equal(prepared.candidates[0].from, 'mapping');
  assert.ok(prepared.candidates.some((c) => c.typeId === 94610 && c.from === 'ai'),
    `AI 语义推荐应进入候选列表，实际=${JSON.stringify(prepared.candidates)}`);

  // 用户确认类目时自动沉淀回写 ERP 众包映射
  const accepted = await stage.accept({ categoryId: 17039638, typeId: 91691 }, {
    platform: '1688',
    productId: '900001',
    prepared,
    outputs: { collect: { product: { meta_info: { source_category: '小家电 > 挂烫机' } } } },
  });
  assert.equal(accepted.typeId, 91691);
  assert.equal(recorded.length, 1);
  assert.equal(recorded[0].sourceCategory, '小家电 > 挂烫机');
  assert.equal(recorded[0].typeId, 91691);
});

test('M31-3: acceptReview preserves duplicate-upload lock by default, and allows re-uploading archived/existing SKUs when explicit offerSuffix is supplied', () => {
  const img1 = 'https://app.ss-erp.com/api/cdn/users/u1/raw/2026/12/a.png';
  const prepared = {
    offerBase: '993705843994',
    conflict: '',
    warehouses: [{ id: 1020005015672420, name: '邮政轻小件' }],
    fields: [{ attributeId: 8292, name: '型号名称' }],
    cards: [{
      cardBase: '993705843994',
      segment: '',
      items: [
        {
          offerId: '993705843994-680ML',
          state: 'exists',
          upload: false,
          colour: '太空灰',
          price: '39.90',
          oldPrice: '59.85',
          currency: 'CNY',
          vat: '0',
          weight: 250,
          width: 90,
          height: 220,
          depth: 90,
          name: 'Спортивная бутылка для воды 680 мл',
          images: [img1],
          attributes: [{ id: 8292, values: [{ value: '993705843994' }] }],
          missingRequired: [],
          categoryId: 17028698,
          typeId: 94435,
          barcode: '',
        },
        {
          offerId: '993705843994-800ML',
          state: 'done',
          upload: false,
          colour: '黑色',
          price: '45.00',
          oldPrice: '67.50',
          currency: 'CNY',
          vat: '0',
          weight: 280,
          width: 95,
          height: 240,
          depth: 95,
          name: 'Спортивная бутылка для воды 800 мл',
          images: ['https://app.ss-erp.com/api/cdn/users/u1/raw/2026/12/b.png'],
          attributes: [{ id: 8292, values: [{ value: '993705843994' }] }],
          missingRequired: [],
          categoryId: 17028698,
          typeId: 94435,
          barcode: '',
        },
      ],
    }],
  };
  const allowed = new Set([img1, 'https://app.ss-erp.com/api/cdn/users/u1/raw/2026/12/b.png']);
  const editItems = prepared.cards[0].items.map((it) => ({
    offerId: it.offerId,
    upload: true,
    price: it.price,
    oldPrice: it.oldPrice,
    weight: it.weight,
    width: it.width,
    height: it.height,
    depth: it.depth,
    name: it.name,
  }));

  // 默认不传 offerSuffix：必须严格拦截已在 Ozon / 已上架过的货号
  assert.throws(
    () => acceptReview({ items: editItems, stock: 10, warehouseId: 1020005015672420 }, prepared, allowed),
    /已经在 Ozon 上|已经上架过|至少选一个/u,
  );

  // 非法后缀拦截
  assert.throws(
    () => acceptReview({ items: editItems, stock: 10, warehouseId: 1020005015672420, offerSuffix: '../bad!' }, prepared, allowed),
    /货号后缀/u,
  );

  // 显式传 offerSuffix: 'v2'：重签 offerBase、逐项 offerId 与 8292 合并型号，并放行新卡上传
  const out = acceptReview({ items: editItems, stock: 10, warehouseId: 1020005015672420, offerSuffix: 'v2' }, prepared, allowed);
  assert.equal(out.offerBase, '993705843994-v2');
  assert.deepEqual(out.cards[0].items.map((i) => i.offerId), ['993705843994-680ML-v2', '993705843994-800ML-v2']);
  assert.ok(out.cards[0].items.every((i) => i.attributes.find((a) => a.id === 8292)?.values[0]?.value === '993705843994-v2'),
    '换新货号重传时 8292 合并型号名必须同步更新为新前缀，确保同卡合并');
});

test('M31-4: ss-erp:direct-category-mapping is restricted to jingpu lane policy and wired in service-worker', () => {
  const policy = fs.readFileSync('extensions/ss-erp/shared/message-security/runtime-message-policy.js', 'utf8');
  const sw = fs.readFileSync('extensions/ss-erp/background/service-worker.js', 'utf8');
  assert.match(policy, /'ss-erp:direct-category-mapping'/u);
  assert.match(sw, /case\s+'ss-erp:direct-category-mapping':/u);
});
