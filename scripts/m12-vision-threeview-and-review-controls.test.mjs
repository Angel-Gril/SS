import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const repoRoot = fileURLToPath(new URL('..', import.meta.url));
const read = (rel) => fs.readFileSync(path.join(repoRoot, rel), 'utf8');

test('M12-1: vision-ai.js disables deep thinking and caps timeout to 60s to prevent 8-minute hangs', async () => {
  const visionAiPath = path.join(repoRoot, 'extensions/ss-erp/shared/ozon/vision-ai.js');
  const { describeProductWithAi } = await import('file://' + visionAiPath.replace(/\\/g, '/'));
  let captured = null;
  const fakeSend = async (_type, payload) => {
    captured = payload;
    return {
      content: JSON.stringify({
        视觉总结: '纯棉女式连衣裙，米色圆领短袖',
        核心卖点: ['透气纯棉', '显瘦高腰'],
        材质判断: '纯棉',
        工艺判断: '平缝锁边',
        属性观察: { Состав: 'Хлопок' },
      }),
    };
  };
  const out = await describeProductWithAi({
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    apiKey: 'sk-test-vision-key-1234',
    imageUrls: ['https://cdn.example.com/main1.jpg'],
    product: { title: '纯棉连衣裙', skus: [{ label: '米色 / M', color: '米色', size: 'M' }] },
    fields: [{ name: 'Состав', description: '材质' }],
    categoryTitle: '连衣裙',
  }, fakeSend);

  assert.equal(captured.enableThinking, false, 'vision-ai must pass enableThinking: false');
  assert.ok(captured.timeoutMs <= 60000, `vision-ai timeoutMs must be <= 60000ms (got ${captured.timeoutMs})`);
  assert.equal(out.report?.材质判断, '纯棉');
});

test('M12-2: direct-prompt-plan & variant-images support apparel/general three-view slots, vision facts, custom prompt, and spec-matched heroes', async () => {
  const planMod = await import('file://' + path.join(repoRoot, 'extensions/ss-erp/shared/ozon/direct-prompt-plan.js').replace(/\\/g, '/'));
  const varMod = await import('file://' + path.join(repoRoot, 'extensions/ss-erp/lanes/jingpu/variant-images.js').replace(/\\/g, '/'));

  assert.equal(typeof planMod.isApparelCategory, 'function');
  assert.equal(planMod.isApparelCategory('Бюстгальтер'), true);
  assert.equal(planMod.isApparelCategory('Поло'), true);
  assert.equal(planMod.isApparelCategory('Кофр для хранения'), false);

  const apparelPlan = planMod.buildDirectPromptPlan({
    product: { title: '无痕蕾丝文胸', categoryName: 'Бюстгальтер', attributes: [] },
    media: [{ refId: 'img1', url: 'https://cdn.example.com/1.jpg', sourceType: 'main', visualRole: 'front' }],
    skus: [],
    vision: {
      视觉总结: '米色无痕冰丝女士文胸，无钢圈立体罩杯',
      材质判断: '冰丝锦纶',
      工艺判断: '一片式热压无痕',
      核心卖点: ['无钢圈聚拢', '高弹透气'],
    },
    customPrompt: '柔光高端内衣棚拍质感',
  });
  assert.equal(apparelPlan.usesVisionReport, true);
  assert.equal(apparelPlan.sharedGallery[0].goalType, 'three_view_side');
  assert.equal(apparelPlan.sharedGallery[1].goalType, 'three_view_back');
  assert.equal(apparelPlan.sharedGallery[2].goalType, 'detail_image');
  assert.match(apparelPlan.perSku[0].slots[0].prompt, /冰丝锦纶|一片式热压无痕/u);
  assert.match(apparelPlan.perSku[0].slots[0].prompt, /柔光高端内衣棚拍质感/u);

  // 非颜色区分（不同规格款式各自带独立 1688 SKU 图）时，也能按规格匹配生成各自专属封面
  const specGroups = varMod.heroGroups({
    skus: [
      { key: 'k1', spec: '500ml便携款', colour: '', size: '', image: 'https://cdn.example.com/spec-a.jpg' },
      { key: 'k2', spec: '1000ml大容量款', colour: '', size: '', image: 'https://cdn.example.com/spec-b.jpg' },
    ],
    rows: [],
    split: false,
  });
  assert.equal(specGroups.length, 2, 'distinct non-color specs with own SKU images must get matched hero covers');
  assert.equal(specGroups[0].reference, 'https://cdn.example.com/spec-a.jpg');
  assert.equal(specGroups[1].reference, 'https://cdn.example.com/spec-b.jpg');
});

test('M12-3: review acceptReview supports manual merge/split switch and custom 8292 model name; stores supports locked default watermark', async () => {
  const reviewMod = await import('file://' + path.join(repoRoot, 'extensions/ss-erp/lanes/jingpu/review.js').replace(/\\/g, '/'));
  const storesMod = await import('file://' + path.join(repoRoot, 'extensions/ss-erp/lanes/jingpu/stores.js').replace(/\\/g, '/'));

  const allowed = new Set(['https://cdn.example.com/c1.jpg', 'https://cdn.example.com/c2.jpg', 'https://cdn.example.com/s1.jpg']);
  const prepared = {
    offerBase: 'OFFER-X',
    split: { enabled: false, reason: '' },
    fields: [{ attributeId: 8292, name: 'Объединить на одной карточке', required: false }],
    conflict: '',
    notes: [],
    warehouses: [{ id: 1001, name: 'Main' }],
    warehouseId: 1001,
    stock: 10,
    cards: [{
      cardBase: 'OFFER-X',
      segment: '',
      items: [
        {
          offerId: 'OFFER-X-S', skuKey: 's1', label: '红 / S', colour: 'красный',
          price: '50.00', oldPrice: '75.00', weight: 200, width: 200, height: 40, depth: 250,
          name: 'Топ женский', description: 'Описание', categoryId: 1, typeId: 2, currency: 'CNY', vat: '0',
          images: ['https://cdn.example.com/c1.jpg', 'https://cdn.example.com/s1.jpg'],
          attributes: [{ id: 8292, values: [{ value: 'OFFER-X' }] }],
          missingRequired: [], state: 'new', upload: true,
        },
        {
          offerId: 'OFFER-X-M', skuKey: 's2', label: '黑 / M', colour: 'черный',
          price: '50.00', oldPrice: '75.00', weight: 200, width: 200, height: 40, depth: 250,
          name: 'Топ женский', description: 'Описание', categoryId: 1, typeId: 2, currency: 'CNY', vat: '0',
          images: ['https://cdn.example.com/c2.jpg', 'https://cdn.example.com/s1.jpg'],
          attributes: [{ id: 8292, values: [{ value: 'OFFER-X' }] }],
          missingRequired: [], state: 'new', upload: true,
        },
      ],
    }],
  };

  const baseItems = prepared.cards[0].items.map((i) => ({
    offerId: i.offerId, upload: true, price: i.price, oldPrice: i.oldPrice,
    weight: i.weight, width: i.width, height: i.height, depth: i.depth, name: i.name, images: i.images,
  }));

  // Custom 8292 merge model name
  const merged = reviewMod.acceptReview({
    items: baseItems, stock: 10, warehouseId: 1001, mergeMode: 'merge', mergeModelName: 'CUSTOM-MODEL-99',
  }, prepared, allowed);
  assert.equal(merged.cards.length, 1);
  assert.equal(merged.cards[0].items[0].attributes.find((a) => a.id === 8292)?.values[0]?.value, 'CUSTOM-MODEL-99');
  assert.equal(merged.cards[0].items[1].attributes.find((a) => a.id === 8292)?.values[0]?.value, 'CUSTOM-MODEL-99');

  // Manual split into independent single-item cards (strips 8292)
  const splitOut = reviewMod.acceptReview({
    items: baseItems, stock: 10, warehouseId: 1001, mergeMode: 'split',
  }, prepared, allowed);
  assert.equal(splitOut.cards.length, 2, 'manual split must emit one card per uploaded offer');
  assert.equal(splitOut.cards[0].items[0].attributes.some((a) => a.id === 8292), false);

  // Store-level default watermark lock
  const entry = storesMod.prepareStoreEntry({
    clientId: '4494016',
    apiKey: '1234567890123456789012345',
    label: 'BINI',
    watermarkText: 'BINI',
    watermarkLocked: true,
  });
  assert.equal(entry.watermarkText, 'BINI');
  assert.equal(entry.watermarkLocked, true);

  const html = read('extensions/ss-erp/lanes/jingpu/workbench.html');
  assert.match(html, /jingpu-custom-prompt/u);
  assert.match(html, /jingpu-review-merge-mode/u);
  assert.match(html, /jingpu-review-merge-name/u);
});
