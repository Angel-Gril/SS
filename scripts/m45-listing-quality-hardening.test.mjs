// M45 RED -> GREEN 测试：
//   1. offerSuffix 去噪：剔除【304不锈钢】/500ml/100g/2026新款等材质容量年份噪音，保留真实尺码与款式型号；
//   2. 数值型 isAspect（如 8513 包装件数）在无 10097 且颜色碰撞时自动从 SKU 解析数量并合入同一张多变体卡；
//   3. publish-steps.js 将 SPU_ALREADY_EXISTS_IN_ANOTHER_ACCOUNT 与 inappropriate_image_photo_rejected 转译为清晰中文原因；
//   4. 内衣/泳装/贴身个护类目在 direct-prompt-plan.js 自动注入平铺/隐形人台/无露肤安全棚拍约束，防 Ozon 审核删图；
//   5. upload.js 与 upload-queue-worker.js 将 PRODUCT_HAS_NOT_BEEN_TAGGED_YET / ITEM_NOT_FOUND 纳入 STOCK_LATER 正常等待态。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';
import { offerSuffix, offerIdFor } from '../extensions/ss-erp/shared/publish/direct-lane.js';
import { planCopyWithSplit } from '../extensions/ss-erp/lanes/jingpu/copy.js';
import { buildDirectPromptPlan } from '../extensions/ss-erp/shared/ozon/direct-prompt-plan.js';

function loadPublishSteps(ozonPost) {
  const src = fs.readFileSync('extensions/ss-erp/shared/ozon/publish-steps.js', 'utf8');
  const ctx = vm.createContext({ globalThis: {}, SSERP_DIRECT_OZON: { ozonPost } });
  ctx.globalThis = ctx;
  vm.runInContext(src, ctx);
  return ctx.SSERP_DIRECT_PUBLISH_STEPS;
}

test('M45-1: offerSuffix strips promo brackets, steel grades (304/316), units (500ml/100g) & years while keeping real sizes/models', () => {
  assert.equal(offerSuffix('粉色【304不锈钢 防霉抗菌】', 0), '1');
  assert.equal(offerIdFor('1092402435936', '粉色【304不锈钢 防霉抗菌】', 0), '1092402435936-1');
  assert.equal(offerSuffix('白色 500ml 大容量', 1), '2');
  assert.equal(offerSuffix('【2026新款】黑色 100g 升级版', 2), '3');
  assert.equal(offerSuffix('316不锈钢保温杯 750ML', 3), '4');

  // 真实服装/鞋码与款式型号保持不变
  assert.equal(offerSuffix('黑色 / S', 0), 'S');
  assert.equal(offerSuffix('灰色 / 2XL', 1), '2XL');
  assert.equal(offerSuffix('白色 / 42', 0), '42');
  assert.equal(offerSuffix('蓝色 / 44/46', 0), '44-46');
  assert.equal(offerSuffix('款式01 / 均码', 0), '01');
  assert.equal(offerSuffix('L06822托尼盖', 0), 'L06822');
});

test('M45-2: pack-count numeric isAspect (8513) differentiates same-color SKUs and merges them into ONE card', async () => {
  const fields = [
    { attributeId: 85, name: 'Бренд', required: true, ownership: 'PRODUCT', isCollection: false, isAspect: false, dictionaryId: 28732849 },
    { attributeId: 8229, name: 'Тип', required: true, ownership: 'PRODUCT', isCollection: false, isAspect: false, dictionaryId: 1960 },
    { attributeId: 9048, name: 'Название модели (для объединения в одну карточку)', required: false, ownership: 'PRODUCT', isCollection: false, isAspect: false, dictionaryId: 0 },
    { attributeId: 4191, name: 'Аннотация', required: false, ownership: 'PRODUCT', isCollection: false, isAspect: false, dictionaryId: 0 },
    { attributeId: 10096, name: 'Цвет товара', required: false, ownership: 'SKU', isCollection: true, isAspect: true, dictionaryId: 1494 },
    { attributeId: 8513, name: 'Количество в упаковке, шт', required: false, ownership: 'SKU', isCollection: false, isAspect: true, dictionaryId: 0 },
  ];
  const skus = [
    { key: 'p1', colour: '透明 1个装', size: '', priceCny: 8 },
    { key: 'p3', colour: '透明 3个装', size: '', priceCny: 19 },
    { key: 'p5', colour: '透明 5个装', size: '', priceCny: 29 },
  ];
  const dicts = {
    85: [{ id: 126745801, value: 'Нет бренда' }],
    8229: [{ id: 95421, value: 'Елочное украшение' }],
    10096: [{ id: 61590, value: 'прозрачный' }],
  };

  const out = await planCopyWithSplit({
    fields,
    skus,
    sourceTitle: '透明亚克力收纳盒 防尘桌面整理盒',
    offerId: 'BOX-8513',
    category: { categoryId: 17028733, typeId: 95421, ruName: 'Органайзер' },
    dictionary: async (id) => dicts[id] || [],
  });

  assert.equal(out.split.enabled, false, `按件数 8513 区分的同色 SKU 应合卡，实际拆卡原因: ${out.split.reason}`);
  const packRows = out.rows.filter((r) => r.attributeId === 8513 && !r.unresolved);
  assert.deepEqual(
    packRows.map((r) => [r.skuKey, r.value]).sort(),
    [['p1', '1'], ['p3', '3'], ['p5', '5']],
  );
});

test('M45-3: publish-steps formats SPU_ALREADY_EXISTS and inappropriate_image_photo_rejected into clear Chinese diagnostics', async () => {
  const post = async (path) => {
    if (path !== '/v3/product/info/list') throw new Error(`unexpected ${path}`);
    return {
      items: [
        {
          offer_id: 'DUP-1',
          id: 1001,
          sku: 0,
          images: [],
          statuses: { status_name: 'Не продаётся' },
          errors: [
            {
              code: 'SPU_ALREADY_EXISTS_IN_ANOTHER_ACCOUNT',
              level: 'ERROR_LEVEL_ERROR',
              texts: {
                description: 'Такой же товар дублируется в следующих карточках и кабинетах: 109240243593611 - 4494016.',
                message: '{"DUPLICATES":[{"OFFERID":"109240243593611","COMPANYID":4494016}]}',
              },
            },
          ],
        },
        {
          offer_id: 'IMG-1',
          id: 1002,
          sku: 0,
          images: [],
          statuses: { status_name: 'Не продаётся' },
          errors: [
            {
              code: 'inappropriate_image_photo_rejected',
              level: 'ERROR_LEVEL_WARNING',
              attribute_id: 4195,
              texts: {
                description: 'Размещение неприемлемого или шокирующего контента на фото не допускается.',
              },
            },
          ],
        },
      ],
    };
  };

  const steps = loadPublishSteps(post);
  const res = await steps.run({ action: 'products', offers: ['DUP-1', 'IMG-1'] });
  const dupRow = res.rows.find((r) => r.offerId === 'DUP-1');
  const imgRow = res.rows.find((r) => r.offerId === 'IMG-1');
  assert.ok(dupRow.errors.length === 1);
  assert.match(dupRow.errors[0], /同款重复商品/u);
  assert.match(dupRow.errors[0], /109240243593611/u);
  assert.match(dupRow.errors[0], /4494016/u);

  assert.ok(imgRow.errors.length === 1, '全部图片被删且报 inappropriate_image_photo_rejected 应视为致命错误');
  assert.match(imgRow.errors[0], /图片被 Ozon 审核判违规删除/u);
  assert.match(imgRow.errors[0], /inappropriate_image_photo_rejected/u);
});

test('M45-4: intimate apparel / swimwear categories inject flat-lay / no-exposed-skin Ozon safety guardrail in prompt plan', () => {
  const braPlan = buildDirectPromptPlan({
    product: { title: '无痕聚拢文胸女', categoryName: 'Бюстгальтер', attributes: [] },
    media: [{ refId: 'img1', url: 'https://img.example/bra.jpg', sourceType: 'main' }],
    skus: [{ key: 'k1', label: '肤色 / M' }],
  });
  const braMainPrompt = braPlan.perSku[0].slots[0].prompt;
  const braGalleryPrompt = braPlan.sharedGallery[0].prompt;
  assert.match(braMainPrompt, /flat-lay|invisible ghost mannequin/iu);
  assert.match(braMainPrompt, /NEVER show exposed human skin/iu);
  assert.match(braGalleryPrompt, /flat-lay|invisible ghost mannequin/iu);

  const combPlan = buildDirectPromptPlan({
    product: { title: '宽齿梳子', categoryName: 'Расческа', attributes: [] },
    media: [{ refId: 'img1', url: 'https://img.example/comb.jpg', sourceType: 'main' }],
    skus: [{ key: 'k1', label: '黑色' }],
  });
  assert.doesNotMatch(combPlan.perSku[0].slots[0].prompt, /invisible ghost mannequin/iu);
});

test('M45-5: upload.js and upload-queue-worker.js treat PRODUCT_HAS_NOT_BEEN_TAGGED_YET and ITEM_NOT_FOUND as waitable STOCK_LATER states', () => {
  const uploadSrc = fs.readFileSync('extensions/ss-erp/lanes/jingpu/upload.js', 'utf8');
  const workerSrc = fs.readFileSync('extensions/ss-erp/lanes/jingpu/upload-queue-worker.js', 'utf8');
  for (const [name, src] of [['upload.js', uploadSrc], ['upload-queue-worker.js', workerSrc]]) {
    assert.ok(src.includes('PRODUCT_HAS_NOT_BEEN_TAGGED_YET'), `${name} 应将 PRODUCT_HAS_NOT_BEEN_TAGGED_YET 列入 STOCK_LATER`);
    assert.ok(src.includes('ITEM_NOT_FOUND'), `${name} 应将 ITEM_NOT_FOUND 列入 STOCK_LATER`);
  }
});
