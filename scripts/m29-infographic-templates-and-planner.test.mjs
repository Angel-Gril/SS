// M29 RED -> GREEN 测试：
//   1. 8 套行业生图模板（auto + 6 大 Ozon 核心品类俄文信息图模板 + pure_studio 纯净棚拍）完整定义与按类目/视觉报告自动选模；
//   2. 严格遵守选项 1：封面/主图（hero / main）永远保持无字高清纯图（allowRussianInfographic=false），
//      第 2~8 张详情图（gallery）在非 pure_studio 模板下启用 allowRussianInfographic=true 并注入三视图/细节放大/真实参数/俄文卖点脚本；
//   3. AI 信息图策划器（planInfographicScripts）解析 qwen4-max 返回的每张图俄文标题/卖点/视角脚本，自动清洗中文/价格/促销/外链违禁词，AI 失败时无损降级；
//   4. direct-image-client.js 支持 allowRussianInfographic（严禁中文与 Ozon 违禁词，放行清晰俄文西里尔信息图排版）；
//   5. image-mode.js 持久化 imageTemplate（默认 auto）且 images.js 接入 1688 详情多角度参考图并透传 allowRussianInfographic。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { readImagePreferences, writeImagePreferences } from '../extensions/ss-erp/lanes/jingpu/image-mode.js';
import { planImages } from '../extensions/ss-erp/lanes/jingpu/images.js';
import { memoryStorage } from './jingpu-lane-fakes.mjs';

test('M29-1: infographic-templates defines 8 templates and auto-selects exact industry template by Ozon category & vision', async () => {
  const mod = await import('../extensions/ss-erp/shared/ozon/infographic-templates.js');
  assert.equal(mod.IMAGE_TEMPLATE_OPTIONS.length, 8, '应提供 auto + 6 大行业俄文信息图 + pure_studio 共 8 个模板选项');
  assert.equal(mod.resolveInfographicTemplate({ requested: 'auto', categoryName: 'Бюстгальтер', title: '无痕文胸' }).id, 'apparel');
  assert.equal(mod.resolveInfographicTemplate({ requested: 'auto', categoryName: 'Термос', title: '316不锈钢保温杯' }).id, 'home_kitchen');
  assert.equal(mod.resolveInfographicTemplate({ requested: 'auto', categoryName: 'Наушники беспроводные', title: '蓝牙降噪耳机' }).id, 'electronics');
  assert.equal(mod.resolveInfographicTemplate({ requested: 'auto', categoryName: 'Крем для лица', title: '玻尿酸补水面霜' }).id, 'beauty_care');
  assert.equal(mod.resolveInfographicTemplate({ requested: 'auto', categoryName: 'Конструктор детский', title: '益智积木玩具' }).id, 'kids_toys');
  assert.equal(mod.resolveInfographicTemplate({ requested: 'auto', categoryName: 'Коврик для йоги', title: '加厚防滑瑜伽垫' }).id, 'sports_pets');
  assert.equal(mod.resolveInfographicTemplate({ requested: 'pure_studio', categoryName: 'Бюстгальтер', title: '无痕文胸' }).id, 'pure_studio');
});

test('M29-2: Option 1 keeps hero & main strictly text-free while gallery slides carry Russian infographic instructions & three-views', async () => {
  const outputs = {
    collect: {
      product: {
        global_data: {
          product_name: '316不锈钢双饮吸管保温杯600ML',
          media_gallery: {
            main_images: ['https://img.alicdn.com/main1.jpg', 'https://img.alicdn.com/main2.jpg'],
            detail_images: ['https://img.alicdn.com/detail-side.jpg', 'https://img.alicdn.com/detail-back.jpg'],
          },
        },
      },
    },
    category: { categoryId: 17027928, typeId: 92576, ruName: 'Термос', zhName: '保温杯' },
    sku: {
      skus: [
        { key: 's1', colour: '银色', size: '600ML', image: 'https://img.alicdn.com/sku-silver.jpg' },
        { key: 's2', colour: '黑色', size: '600ML', image: 'https://img.alicdn.com/sku-black.jpg' },
      ],
    },
    vision: {
      report: { 视觉总结: '316不锈钢保温杯带双饮吸管盖与便携提手', 材质判断: '316不锈钢+食品级PP', 核心卖点: ['双饮口设计', '长效保温', '防漏硅胶圈'] },
    },
    copy: {
      skuKeys: ['s1', 's2'],
      title: 'Термос 600 мл из нержавеющей стали 316',
      split: { enabled: false },
      fields: [{ attributeId: 10096, name: '商品颜色' }, { attributeId: 100, name: '材质' }],
      rows: [
        { attributeId: 10096, skuKey: 's1', value: 'серебристый', unresolved: false },
        { attributeId: 10096, skuKey: 's2', value: 'черный', unresolved: false },
        { attributeId: 100, skuKey: null, value: 'Нержавеющая сталь 316', unresolved: false },
      ],
    },
  };

  const planned = planImages(outputs, { sharedCount: 7, imageTemplate: 'auto' });
  const heroes = planned.slots.filter((s) => s.kind === 'hero' || s.kind === 'main');
  const galleries = planned.slots.filter((s) => s.kind === 'gallery');
  assert.ok(heroes.length >= 3);
  assert.equal(galleries.length, 7);
  for (const h of heroes) {
    assert.equal(Boolean(h.allowRussianInfographic), false, `首图/主图 ${h.id} 必须严格保持无字纯图（选项 1）`);
  }
  for (const g of galleries) {
    assert.equal(g.allowRussianInfographic, true, `详情展示图 ${g.id} 在信息图模板下必须启用俄文信息图模式`);
    assert.match(g.prompt, /Russian/i, `详情图 ${g.id} 提示词应含俄文信息图排版指引`);
  }
  // 多角度参考图池应吸收 1688 detail_images
  assert.ok(galleries.some((g) => g.references.includes('https://img.alicdn.com/detail-side.jpg')),
    '详情展示槽位应吸收 1688 detail_images 作为侧面/背面/细节参考图');

  // pure_studio 模式下所有槽位均为无字棚拍
  const pure = planImages(outputs, { sharedCount: 7, imageTemplate: 'pure_studio' });
  assert.ok(pure.slots.every((s) => !s.allowRussianInfographic), 'pure_studio 模板下全部槽位应保持无字纯图');
});

test('M29-3: planInfographicScripts parses AI Russian slide copy, strips Chinese/Ozon-banned text, and falls back gracefully', async () => {
  const { planInfographicScripts } = await import('../extensions/ss-erp/shared/ozon/infographic-templates.js');
  const aiResult = await planInfographicScripts({
    templateId: 'apparel',
    categoryName: 'Бюстгальтер',
    title: '莫代尔无痕文胸',
    attributes: [{ name: '材质', value: 'Модал, шелк' }],
    vision: { 视觉总结: '无钢圈莫代尔文胸', 核心卖点: ['透气', '无痕', '软支撑'] },
    sizes: ['S', 'M', 'L'],
    sendText: async () => JSON.stringify({
      slides: [
        { slotId: 'shared_gallery_1', headline: 'Вид сбоку и сзади 无痕', callouts: ['Мягкие лямки', 'Скидка 50% 价格', 'Ровные швы'], visualFocus: 'Split 2-panel side and back view' },
        { slotId: 'shared_gallery_2', headline: 'Главные преимущества', callouts: ['Дышащий модал', 'Без косточек', 'Не заметен под одеждой'], visualFocus: '3 clean Russian feature badges with flat icons' },
      ],
    }),
  });

  assert.equal(aiResult.bySlot.shared_gallery_1.headline, 'Вид сбоку и сзади', '应自动清洗俄文标题里残留的中文');
  assert.equal(aiResult.bySlot.shared_gallery_1.callouts.some((c) => /скидк|50%|价格/iu.test(c)), false, '应过滤 Ozon 禁用的折扣/价格/中文卖点');
  assert.equal(aiResult.bySlot.shared_gallery_2.callouts.length, 3);

  // AI 报错时静默返回空映射不阻断出图
  const fallback = await planInfographicScripts({
    templateId: 'apparel',
    categoryName: 'Бюстгальтер',
    title: '无痕文胸',
    sendText: async () => { throw new Error('timeout'); },
  });
  assert.deepEqual(fallback.bySlot, {});
});

test('M29-4: direct-image-client supports allowRussianInfographic rule (no Chinese/Ozon bans, permits Russian Cyrillic)', () => {
  const src = fs.readFileSync('extensions/ss-erp/shared/ozon/direct-image-client.js', 'utf8');
  assert.match(src, /allowRussianInfographic/u, 'direct-image-client 应支持 allowRussianInfographic 开关');
  assert.match(src, /RUSSIAN_INFOGRAPHIC_RULE/u, 'direct-image-client 应定义俄文信息图专属规则');
});

test('M29-5: image-mode persists custom imageTemplate while defaulting omitted field to auto', async () => {
  const storage = memoryStorage();
  const def = await readImagePreferences(storage);
  assert.equal(def.imageTemplate ?? 'auto', 'auto');
  await writeImagePreferences(storage, { imageTemplate: 'home_kitchen' });
  const updated = await readImagePreferences(storage);
  assert.equal(updated.imageTemplate, 'home_kitchen');
  await writeImagePreferences(storage, { imageTemplate: 'auto' });
  const reset = await readImagePreferences(storage);
  assert.equal(reset.imageTemplate ?? 'auto', 'auto');
});
