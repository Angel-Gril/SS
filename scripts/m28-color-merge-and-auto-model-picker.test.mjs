// M28 RED -> GREEN 测试：
//   1. 1688 常见颜色词（肤色/裸色/浅蓝/浅粉/浅绿/奶白/香芋紫/玫红等）完整映射至独立 Ozon 颜色，
//      5 色 × 4 码 = 20 SKU 内衣商品不再误触发 style-split 拆成 5 张卡，而是合并为 1 张 20 变体同卡；
//   2. 阿里云 /models 自动识别最佳视觉模型与文案模型（过滤音频/视频/生图/路由等非对话模型）；
//   3. settings-view 拉取可用模型时自动回填并保存最佳视觉与文案模型；保存阿里云 Key 且未指定有效模型时自动探测并切换可用模型。
import assert from 'node:assert/strict';
import test from 'node:test';
import { planAttributes } from '../extensions/ss-erp/shared/ozon/attribute-plan.js';
import { colorsFromText } from '../extensions/ss-erp/shared/ozon/color-lexicon.js';
import { splitDecision } from '../extensions/ss-erp/lanes/jingpu/style-split.js';
import { createSettingsView } from '../extensions/ss-erp/lanes/jingpu/settings-view.js';
import { ALIYUN_KEY } from '../extensions/ss-erp/lanes/jingpu/models.js';
import { memoryStorage } from './jingpu-lane-fakes.mjs';

test('M28-1: 5-color lingerie (肤色/浅蓝色/粉色/黑色/浅绿) × 4 sizes merges into ONE 20-SKU card instead of splitting into 5 cards', async () => {
  assert.equal(colorsFromText('肤色')[0], 'бежевый', '肤色必须识别为 бежевый');
  assert.equal(colorsFromText('浅蓝色')[0], 'голубой', '浅蓝色必须与深/纯蓝色区分开');
  assert.equal(colorsFromText('蓝色')[0], 'синий');
  assert.equal(colorsFromText('奶白色')[0], 'кремовый');
  assert.equal(colorsFromText('白色')[0], 'белый');
  assert.equal(colorsFromText('香芋紫')[0], 'сиреневый');

  const fields = [
    { attributeId: 31, name: '品牌', required: true, ownership: 'SKU', dictionaryId: 1 },
    { attributeId: 8292, name: '合并至一张卡片', required: false, ownership: 'SKU', dictionaryId: 0 },
    { attributeId: 4295, name: '俄罗斯尺码', required: true, ownership: 'SKU', dictionaryId: 2 },
    { attributeId: 10096, name: '商品颜色', required: true, ownership: 'SKU', dictionaryId: 3 },
    { attributeId: 9163, name: '性别', required: true, ownership: 'SKU', dictionaryId: 4 },
  ];
  const colours = ['肤色', '浅蓝色', '粉色', '黑色', '浅绿'];
  const sizes = ['M', 'L', 'XL', '2XL'];
  const skus = [];
  for (const colour of colours) {
    for (const size of sizes) {
      skus.push({ key: `${colour}-${size}`, colour, size, priceCny: 21 });
    }
  }
  const dicts = {
    4295: [
      { id: 101, value: '44' }, { id: 102, value: '46' },
      { id: 103, value: '48' }, { id: 104, value: '50' }, { id: 105, value: '52' },
    ],
    10096: [
      { id: 201, value: 'бежевый' },
      { id: 202, value: 'голубой' },
      { id: 203, value: 'синий' },
      { id: 204, value: 'розовый' },
      { id: 205, value: 'черный' },
      { id: 206, value: 'светло-зеленый' },
      { id: 207, value: 'зеленый' },
    ],
    9163: [{ id: 301, value: 'Женский' }],
  };

  const planned = await planAttributes({
    fields,
    skus,
    sourceTitle: '超薄无痕内衣女小胸聚拢提拉透气无钢圈文胸',
    offerId: '1021412593476',
    category: { categoryId: 200001517, typeId: 93065, ruName: 'Бюстгальтер' },
    dictionary: async (id) => dicts[id] || [],
  });

  const decision = splitDecision({ skus, rows: planned.rows, blockers: planned.blockers });
  assert.equal(decision.enabled, false, `5 个不同颜色不应拆成 5 张卡，实际拆卡原因: ${decision.reason}`);
});

test('M28-2: pickBestAliyunModels filters non-chat models and auto-picks best vision + text models', async () => {
  const { pickBestAliyunModels } = await import('../extensions/ss-erp/shared/ozon/aliyun-model-picker.js');
  const tokenPlanModels = [
    'qwen3.7-max', 'qwen3.7-plus', 'qwen3.6-flash', 'glm-5.2', 'deepseek-v4-pro',
    'wan2.7-image', 'wan2.7-image-pro', 'qwen-audio-3.0-tts-plus', 'deepseek-v4-flash-0731',
    'qwen3.8-max', 'qwen-audio-3.0-realtime-plus', 'deepseek-v4-pro-0813', 'qwen3.8-flash',
    'deepseek-v4.1-flash', 'glm-5.3', 'auto', 'wan3.0-video', 'deepseek-v4.1-flash-1017',
    'qwen-image-3.0-pro', 'qwen-audio-3.0-asr-flash', 'qwen4-max', 'decision-model',
    'glm-5.4', 'happywan', 'deepseek-v4.1-flash-1214',
  ];

  const picked = pickBestAliyunModels(tokenPlanModels);
  assert.equal(picked.visionModel, 'qwen3.8-flash', '应自动识别最新千问多模态 flash 视觉模型');
  assert.equal(picked.textModel, 'qwen4-max', '应自动识别最强千问 max 文案模型');
  assert.equal(picked.usableModels.some((m) => /audio|video|image|happywan|decision-model|^auto$/i.test(m)), false,
    '可用模型胶囊列表应过滤掉音频/视频/生图/路由等非对话模型');
});

test('M28-3: settings-view auto-fills and persists best vision + text models on pull and on Aliyun save', async () => {
  const makeNode = (extra = {}) => {
    const listeners = new Map();
    return {
      value: '',
      checked: false,
      disabled: false,
      hidden: false,
      textContent: '',
      dataset: {},
      classList: { toggle() {} },
      setAttribute() {},
      replaceChildren() {},
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, []);
        listeners.get(type).push(fn);
      },
      async dispatch(type, event = {}) {
        for (const fn of listeners.get(type) || []) await fn({ preventDefault() {}, ...event });
      },
      ...extra,
    };
  };
  const makeForm = (names, buttons = {}) => {
    const elements = {};
    for (const name of names) elements[name] = makeNode();
    const status = makeNode();
    return makeNode({
      elements,
      status,
      querySelector(sel) {
        if (sel === '[data-status]') return status;
        if (sel === 'button[type="submit"]') return makeNode();
        return buttons[sel] || null;
      },
    });
  };

  const modelsBtn = makeNode();
  const ozon = makeForm(['clientId', 'apiKey', 'label', 'erpShopId', 'watermarkText', 'watermarkLocked']);
  const aliyun = makeForm(['apiKey', 'baseUrl', 'visionModel', 'textModel', 'translateApiKey', 'visionEnabled'], {
    '#jingpu-aliyun-models-btn': modelsBtn,
    '#jingpu-aliyun-models-list': makeNode(),
  });
  const image = makeForm(['baseUrl', 'apiKey', 'model'], {
    '#jingpu-image-test': makeNode(),
    '#jingpu-image-profile-list': makeNode(),
    '#jingpu-image-models-list': makeNode(),
  });
  const section = makeNode({ querySelectorAll: () => [], ownerDocument: { getElementById: () => null, querySelectorAll: () => [] } });
  const storage = memoryStorage();
  await storage.set(ALIYUN_KEY, {
    apiKey: 'sk-sp-test-token-plan-key',
    baseUrl: 'https://token-plan.maas.qianwenaiapi.com/compatible-mode/v1',
    visionModel: '',
    textModel: '',
    visionEnabled: false,
  });

  createSettingsView({
    ui: { section, ozon, aliyun, image },
    send: async (type) => {
      if (type === 'ss-erp:direct-ai-models') {
        return { ok: true, models: ['qwen3.6-flash', 'qwen3.8-flash', 'qwen3.8-max', 'qwen4-max', 'wan2.7-image'] };
      }
      return {};
    },
    storage,
    permissions: { request: () => Promise.resolve(true) },
  });

  // 1) 点「拉取可用模型」后自动识别并直接填入 + 持久化保存
  await modelsBtn.dispatch('click');
  assert.equal(aliyun.elements.visionModel.value, 'qwen3.8-flash');
  assert.equal(aliyun.elements.textModel.value, 'qwen4-max');
  const savedAfterPull = await storage.get(ALIYUN_KEY);
  assert.equal(savedAfterPull.visionModel, 'qwen3.8-flash');
  assert.equal(savedAfterPull.textModel, 'qwen4-max');

  // 2) 重置为默认空模型后点「保存」，也能自动探测并匹配套餐内可用模型，避免 qwen3-max 404
  aliyun.elements.visionModel.value = '';
  aliyun.elements.textModel.value = '';
  aliyun.elements.baseUrl.value = 'https://token-plan.maas.qianwenaiapi.com/compatible-mode/v1';
  await aliyun.dispatch('submit');
  const savedAfterSubmit = await storage.get(ALIYUN_KEY);
  assert.equal(savedAfterSubmit.visionModel, 'qwen3.8-flash');
  assert.equal(savedAfterSubmit.textModel, 'qwen4-max');
});
