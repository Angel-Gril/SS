// M30 RED -> GREEN 测试（举一反三系统性修复）：
//   1. Ozon 类目推荐引擎（ozon-category-search.js）：
//      - 禁止泛单字后缀（袋/包/杯/管/器/机等）在无真实 2+ 字词命中时跨品类乱推（根治 眼袋->箭袋/睡袋、单肩包->茶包/面包）
//      - 提取 2/3/4 字中文品类词 + 长词精确匹配阶梯加权（根治 运动水壶->水壶/Чайник、加湿器->桌面、吸管杯->虹吸管）
//      - 场景/位置/规格修饰词叶子降权（桌面/厨房/车载/便携等不得靠精确 2 字压过真实商品品类）
//      - 补齐 1688↔Ozon 高频跨境品类同义词（眼霜/面霜->护肤霜、单肩包/斜挎包/饺子包->包/袋、运动水杯->运动水壶、文胸->胸罩、吹风机->电吹风等）
//   2. 类目手动搜索（category-detect.js:searchCategories）：支持多词分词搜索与中文同义词回退检索
//   3. 俄文标题润色（title-ai.js:polishRuTitle）：修复无词边界导致的形容词/变格词破坏（шёлковой 不再被改成 из шёлкаовой）
//   4. AI 标题质检与自动纠错重试（copy-ai.js）：
//      - 首次混入中文或缺类目词时自动带错误原因重试 1 次，修复成功即保留高质量 AI 标题，仍失败才回退规则标题
//      - titleProblem 支持俄语常见词尾屈折（Сумка->сумок/сумки、Бутылка->бутылки），同时严拦无关类目词
//   5. 图片翻译兜底提示（translate.js）：wan2.7-image* 兜底翻译时给出清晰的可操作提示
import assert from 'node:assert/strict';
import test from 'node:test';
import { recommendCategories } from '../extensions/ss-erp/pages/donor/ozon-category-search.js';
import { searchCategories } from '../extensions/ss-erp/shared/ozon/category-detect.js';
import { generateTitleWithAi } from '../extensions/ss-erp/shared/ozon/title-ai.js';
import { createCopyWriter, titleProblem } from '../extensions/ss-erp/lanes/jingpu/copy-ai.js';
import { createTranslateStage } from '../extensions/ss-erp/lanes/jingpu/translate.js';
import { memoryStorage } from './jingpu-lane-fakes.mjs';

test('M30-1: recommendCategories eliminates 1-char suffix pollution, scene-modifier hijacking, and bigram-only truncation', () => {
  const cases = [
    {
      name: '桌面加湿器不应被「桌面」抢占',
      title: '新款1.5L加湿器家用轻音卧室三喷大雾量无线便携式办公室桌面小型',
      expectTop: '17039635/91456', // 空气加湿器
      forbidTop3: ['桌面'],
    },
    {
      name: '桌面静音小风扇不应被「桌面」抢占',
      title: '桌面小型静音电风扇办公室宿舍便携USB小风扇',
      forbidTop3: ['桌面'],
    },
    {
      name: '单肩包/斜挎包/饺子包应推「包/袋」而非茶包/面包',
      title: '跨境新款2026百搭单肩包旅行斜挎包水洗皱尼龙复古休闲轻便饺子包',
      expectTop: '17027904/970575517', // 包/袋
      forbidTop3: ['茶包', '面包'],
    },
    {
      name: '眼霜/眼袋应推「护肤霜」而非箭袋/睡袋/纸袋',
      title: '眼霜紧致抗皱淡化细纹泪沟脂肪粒正品眼霜淡皱纹眼袋黑眼圈',
      expectTop: '17028991/93883', // 护肤霜
      forbidTop3: ['箭袋', '睡袋', '纸袋'],
    },
    {
      name: '面霜应推「护肤霜」',
      title: '玻尿酸补水保湿面霜女秋冬滋润紧致护肤品',
      expectTop: '17028991/93883', // 护肤霜
    },
    {
      name: '运动水壶/水杯应推「运动水壶」而非炊具烧水壶 Чайник',
      title: '大容量简约运动水壶车载水杯健身塑料杯子防摔防漏带茶隔学生便携',
      expectTop: '17028698/94435', // 运动水壶
      forbidTop1: ['水壶'],
    },
    {
      name: 'Tritan 运动吸管水杯不应推烧水壶或卫浴虹吸管',
      title: '大容量tritan水杯女夏季高颜值吸管杯学生户外运动健身水壶耐高温',
      expectTopOneOf: ['17028698/94435', '17028971/93016'], // 运动水壶 or 吸管杯
      forbidTop3: ['虹吸管'],
    },
    {
      name: '家用吹风机应推「电吹风」而非宠物/建筑吹风机',
      title: '高颜值便携家用吹风机大风力负离子护发速干风筒',
      expectTop: '17039639/91730', // 电吹风
    },
    {
      name: '小胸无痕文胸应推「胸罩」而非文胸配件',
      title: '小胸内衣女聚拢无痕舒适上托无钢圈防下垂文胸',
      expectTop: '200001517/93065', // 胸罩
    },
    {
      name: '加厚防滑瑜伽垫应推「瑜伽、健身垫」',
      title: '加厚防滑瑜伽垫健身垫初学者女运动垫子',
      expectTop: '17028709/95918', // 瑜伽、健身垫
    },
    {
      name: '316不锈钢保温杯应推「热水瓶 / Термос」而非马克杯 Кружка',
      title: '保温杯316男士户外运动杯子学生不锈钢杯双饮吸管水杯批发定制',
      expectTop: '17027928/92576', // 热水瓶 / Термос
    },
  ];

  for (const c of cases) {
    const recs = recommendCategories({ title: c.title }, 5);
    assert.ok(recs.length > 0, `${c.name}：应返回推荐候选`);
    const topKey = `${recs[0].categoryId}/${recs[0].typeId}`;
    const top3Labels = recs.slice(0, 3).map((r) => r.label);
    if (c.expectTop) {
      assert.equal(topKey, c.expectTop, `${c.name}：Top-1 实际为 ${topKey}（${recs[0].label}），前三=${top3Labels.join(', ')}`);
    }
    if (c.expectTopOneOf) {
      assert.ok(c.expectTopOneOf.includes(topKey), `${c.name}：Top-1 实际为 ${topKey}（${recs[0].label}），期望之一=${c.expectTopOneOf.join('|')}`);
    }
    for (const bad of c.forbidTop3 || []) {
      assert.ok(!top3Labels.includes(bad), `${c.name}：前三不应出现「${bad}」，实际=${top3Labels.join(', ')}`);
    }
    for (const bad of c.forbidTop1 || []) {
      assert.notEqual(recs[0].label, bad, `${c.name}：Top-1 不应为「${bad}」`);
    }
  }
});

test('M30-2: searchCategories supports multi-word token matching and Chinese ecommerce synonyms', () => {
  const types = {
    zh: [
      { categoryId: 17027904, typeId: 970575517, name: '包/袋', path: ['小百货和配饰', '配饰'] },
      { categoryId: 17028991, typeId: 93883, name: '护肤霜', path: ['美容和卫生', '护理化妆品'] },
      { categoryId: 17028698, typeId: 94435, name: '运动水壶', path: ['运动与休闲', '旅游餐具'] },
    ],
    ru: [
      { categoryId: 17027904, typeId: 970575517, name: 'Сумка', path: ['Аксессуары'] },
      { categoryId: 17028991, typeId: 93883, name: 'Крем для ухода за кожей', path: ['Красота'] },
      { categoryId: 17028698, typeId: 94435, name: 'Бутылка для воды спортивная', path: ['Спорт'] },
    ],
  };

  assert.equal(searchCategories('斜挎包', types)[0]?.typeId, 970575517, '搜「斜挎包」应找到「包/袋」');
  assert.equal(searchCategories('眼霜', types)[0]?.typeId, 93883, '搜「眼霜」应找到「护肤霜」');
  assert.equal(searchCategories('运动水杯', types)[0]?.typeId, 94435, '搜「运动水杯」应找到「运动水壶」');
  assert.equal(searchCategories('бутылка воды', types)[0]?.typeId, 94435, '多词空格俄语搜索应命中「Бутылка для воды спортивная」');
});

test('M30-3: generateTitleWithAi / polishRuTitle preserves Russian adjectives and inflections while still polishing bare material nouns', async () => {
  const runPolish = async (rawTitle) => {
    const out = await generateTitleWithAi({
      baseUrl: 'https://token-plan.maas.qianwenaiapi.com/compatible-mode/v1',
      apiKey: 'sk-test-12345678',
      model: 'qwen4-max',
      sourceTitle: 'test',
      typeName: 'Трусы',
      attributes: [],
    }, async () => ({ content: rawTitle, model: 'qwen4-max' }));
    return out.title;
  };
  assert.equal(
    await runPolish('Трусы-боксеры мужские с шёлковой вставкой'),
    'Трусы-боксеры мужские с шёлковой вставкой',
    '绝不能把形容词 шёлковой 破坏成 из шёлкаовой',
  );
  assert.equal(
    await runPolish('Куртка полиэстеровая демисезонная'),
    'Куртка полиэстеровая демисезонная',
    '绝不能把形容词 полиэстеровая 破坏成 из полиэстераовая',
  );
  assert.equal(
    await runPolish('Бюстгальтер с кружевами и шёлком'),
    'Бюстгальтер с кружевами и шёлком',
    '已有介词 с/и 且带变格词尾时不应误插 из',
  );
  assert.equal(
    await runPolish('Юбка женская хлопок'),
    'Юбка женская из хлопка',
    '裸名词材质应正常润色为 из хлопка',
  );
  assert.equal(
    await runPolish('Юбка женская из хлопка'),
    'Юбка женская из хлопка',
    '已有 из 不应重复插入',
  );
});

test('M30-4: copy-ai automatically repairs leaked Chinese or missing category noun with 1 retry, and titleProblem accepts Russian inflections', async () => {
  // 俄语词尾屈折容错
  assert.equal(titleProblem('Набор сумок женских нейлоновых', 'Сумка'), '', 'Сумка 复数/属格 сумок 应放行');
  assert.equal(titleProblem('Бутылки спортивные для воды 680 мл', 'Бутылка'), '', 'Бутылка 复数 бутылки 应放行');
  assert.match(titleProblem('Бутылка для воды 680 мл', 'Чайник'), /没有类目名词「чайник」/u, '无关类目词仍应严格拦截');

  // 自动纠错重试 1 次：第 1 次含中文「冰丝」，第 2 次纠错后返回纯俄文 -> 直接采纳！
  let titleCalls = 0;
  const send = async (type, payload) => {
    assert.equal(type, 'ss-erp:direct-ai-text');
    if (payload.messages[0]?.role === 'system') {
      titleCalls++;
      if (titleCalls === 1) return { content: 'Трусы-боксеры мужские из冰丝 ткани дышащие', model: 'qwen4-max' };
      // 纠错重试的 prompt 应明确带回错误原因
      const promptText = payload.messages.map((m) => m.content).join('\n');
      assert.match(promptText, /китайск|иероглиф|中文/iu);
      return { content: 'Трусы-боксеры мужские из гладкой дышащей ткани, комплект', model: 'qwen4-max' };
    }
    return { content: 'Комфортные мужские трусы-боксеры для ежедневной носки.', model: 'qwen4-max' };
  };

  const writer = createCopyWriter({
    send,
    config: { baseUrl: 'https://token-plan.maas.qianwenaiapi.com/compatible-mode/v1', apiKey: 'sk-test-12345678', textModel: 'qwen4-max' },
    vision: { report: { 视觉总结: '男士冰丝平角内裤', 核心卖点: ['透气', '冰丝'] } },
  });
  const res = await writer({
    fields: [{ attributeId: 9163, name: 'Пол' }],
    rows: [{ attributeId: 9163, skuKey: 's1', value: 'Мужской', unresolved: false }],
    ruleTitle: 'Трусы мужские',
    split: false,
    sourceTitle: '男士冰丝平角内裤',
    typeName: 'Трусы',
  });
  assert.equal(titleCalls, 2, '首次标题含中文时应自动重试 1 次纠错');
  assert.equal(res.title, 'Трусы-боксеры мужские из гладкой дышащей ткани, комплект');
  assert.ok(res.notes.some((n) => /纠错|qwen4-max/u.test(n)));
});

test('M30-5: translate-only warns when falling back to wan2.7-image* model for Russian text translation', async () => {
  const storage = memoryStorage();
  await storage.set('ss-erp:jingpu:image-mode:v1', { mode: 'translate-only', sharedCount: 7 });
  await storage.set('ss-erp:jingpu:aliyun:v1', { apiKey: 'sk-sp-plan-key-12345678', baseUrl: 'https://token-plan.maas.qianwenaiapi.com/compatible-mode/v1' });
  await storage.set('ss-erp:image-provider:v1', {
    baseUrl: 'https://token-plan.maas.qianwenaiapi.com',
    apiKey: 'sk-sp-plan-key-12345678',
    model: 'wan2.7-image-pro',
    mode: 'dashscope-async',
  });
  const stage = createTranslateStage({
    storage,
    send: async (type) => {
      if (type === 'ss-erp:direct-image-generate') return { url: 'https://img.example.com/out.png' };
      if (type === 'ss-erp:direct-image-host') return { hosted: true, url: 'https://app.ss-erp.com/api/cdn/out.png' };
      throw new Error(`unexpected ${type}`);
    },
  });
  const out = await stage.run({
    productId: '1064150483325',
    outputs: {
      collect: { product: { global_data: { media_gallery: { main_images: ['https://cbu01.alicdn.com/a.jpg'], detail_images: [] } } } },
      sku: { translate: [] },
    },
    progress: null,
    save: async () => {},
  });
  assert.equal(out.images.length, 1);
  assert.ok(out.notes.some((n) => /wan2\.7|俄文拼写|纯棚拍|qwen-mt-image/u.test(n)),
    `应提示 wan2.7 模型俄文文字拼写局限性，实际 notes=${JSON.stringify(out.notes)}`);
});

test('M30-6: publish-steps surfaces fatal all-image rejection warnings (images=0 + warning_all_image_failed / hieroglyphs) to prevent infinite PRODUCT_HAS_NOT_BEEN_TAGGED_YET loops', async () => {
  const fs = await import('node:fs');
  const vm = await import('node:vm');
  const code = fs.readFileSync('extensions/ss-erp/shared/ozon/publish-steps.js', 'utf8');
  const ctx = {
    globalThis: {},
    console,
  };
  ctx.globalThis = ctx;
  ctx.SSERP_DIRECT_OZON = {
    ozonPost: async () => ({
      items: [
        {
          offer_id: '964201182771-USB-',
          id: 7426260076,
          sku: 0,
          statuses: { status_name: 'Не продаётся' },
          images: [],
          errors: [
            {
              code: 'DESCRIPTION_DECLINE',
              field: 'description',
              attribute_id: 4194,
              level: 'ERROR_LEVEL_WARNING',
              texts: { message: 'На изображении товара используются иероглифы или фарси' },
            },
            {
              code: 'warning_all_image_failed',
              field: 'pictures',
              attribute_id: 4194,
              level: 'ERROR_LEVEL_WARNING',
              texts: { message: 'Не удалось загрузить фото в карточку' },
            },
          ],
        },
        {
          offer_id: 'benign-warning-ok',
          id: 7426260077,
          sku: 123456,
          statuses: { status_name: 'Продаётся' },
          images: ['https://cdn.ozon.ru/ok.jpg'],
          errors: [
            { code: 'warning_video_recommended', level: 'ERROR_LEVEL_WARNING', texts: { message: 'Добавьте видео' } },
          ],
        },
      ],
    }),
  };
  vm.runInNewContext(code, ctx);
  const res = await ctx.SSERP_DIRECT_PUBLISH_STEPS.run({ action: 'products', offers: ['964201182771-USB-', 'benign-warning-ok'] });
  const rejected = res.rows.find((r) => r.offerId === '964201182771-USB-');
  const benign = res.rows.find((r) => r.offerId === 'benign-warning-ok');
  assert.ok(rejected.errors.length >= 1, '全部图片被 Ozon 拒审且 images=0 时必须暴露致命图片拒审原因，避免后台队列无限轮询 90 次');
  assert.ok(rejected.errors.some((e) => /иероглиф|warning_all_image_failed/iu.test(e)));
  assert.deepEqual(benign.errors, [], '有图且仅普通提示性 warning 时仍应忽略');
});
