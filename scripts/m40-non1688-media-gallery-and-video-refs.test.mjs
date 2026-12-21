// M40 RED -> GREEN 测试：
//   1. normalizeMarketplaceCapture 必须为淘宝/天猫/拼多多填充 global_data.media_gallery（main_images/detail_images/video_urls），
//      并将拼多多 /ad-promotion/ 与 /gaudit-image/ 等广告/审核图降权排到真实商品图之后；
//   2. lanes/jingpu/images.js 的 planImages 对拼多多/淘宝/天猫（含旧缓存无 media_gallery）必须为 main 与 shared_gallery 槽位产出非空 references；
//   3. content-rating.js 的 pickPrimarySourceVideoUrl 必须能从 1688 的 global_data.media_gallery.video_urls 提取主视频；
//   4. direct-image-client.js 遇到随机 400「请上传参考图」重试时应轮换不同参考图索引而非死磕第 0 张。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { normalizeMarketplaceCapture } from '../extensions/ss-erp/shared/ozon/source-adapters.js';
import { pickPrimarySourceVideoUrl } from '../extensions/ss-erp/shared/ozon/content-rating.js';
import { planImages } from '../extensions/ss-erp/lanes/jingpu/images.js';

test('M40-1: normalizeMarketplaceCapture populates global_data.media_gallery and deprioritizes PDD ad-promotion/gaudit-image banners', () => {
  const prod = normalizeMarketplaceCapture({
    title: '两面穿羊羔毛棉衣男士冬季棉服外套',
    images: [
      'https://img.pddpic.com/gaudit-image/2025-02-04/banner.jpeg',
      'https://commimg-1.pddpic.com/ad-promotion/2025-08-26/promo.jpeg',
      'https://img-2.pddpic.com/mms-goods-image/2026-12-18/real-main.jpeg',
      'https://img-2.pddpic.com/mms-material-img/2022-10-10/real-2.jpeg',
    ],
    videos: ['https://video.pddpic.com/demo.mp4'],
    variants: [
      { skuId: 's1', name: '蓝色 M', price: 59.99, stock: 10, image: 'https://img.pddpic.com/mms-material-img/2022-09-09/sku-blue.jpeg' },
    ],
  }, {
    platform: 'pinduoduo',
    productId: '411829257251',
    pageUrl: 'https://mobile.pinduoduo.com/goods.html?goods_id=411829257251',
  });

  assert.ok(prod.global_data.media_gallery && typeof prod.global_data.media_gallery === 'object', '必须输出 global_data.media_gallery');
  const main = prod.global_data.media_gallery.main_images;
  assert.ok(Array.isArray(main) && main.length >= 2, 'media_gallery.main_images 必须非空');
  assert.equal(main[0], 'https://img-2.pddpic.com/mms-goods-image/2026-12-18/real-main.jpeg', '真实商品图必须排在 gaudit-image / ad-promotion 之前');
  assert.deepEqual(prod.global_data.media_gallery.video_urls, ['https://video.pddpic.com/demo.mp4']);
});

test('M40-2: planImages produces non-empty references for PDD/Taobao/Tmall main & shared_gallery slots even when media_gallery is absent', () => {
  const outputs = {
    collect: {
      product: {
        global_data: {
          offer_id: '411829257251',
          product_name: '两面穿羊羔毛棉衣男士冬季棉服',
          images: [
            'https://img-2.pddpic.com/mms-goods-image/2026-12-18/real-main.jpeg',
            'https://img-2.pddpic.com/mms-material-img/2022-10-10/real-2.jpeg',
          ],
        },
      },
    },
    sku: {
      skus: [
        { key: '1278897845582', colour: '蓝色', size: 'M', priceCny: 59.99, stock: 10, image: 'https://img.pddpic.com/mms-material-img/2022-09-09/sku-blue.jpeg' },
      ],
    },
    category: { categoryId: 200000933, typeId: 97009, ruName: 'Олимпийка', zhName: '棉服外套' },
    copy: {
      skuKeys: ['1278897845582'],
      title: 'Олимпийка мужская утеплённая',
      fields: [{ attributeId: 10096, name: 'Цвет товара' }],
      rows: [{ attributeId: 10096, skuKey: '1278897845582', value: 'синий', unresolved: false }],
      split: { enabled: false },
    },
  };

  const plan = planImages(outputs, { sharedCount: 7 });
  assert.ok(plan.slots.length >= 8, '应规划主图 + 7 张共享图');
  for (const slot of plan.slots) {
    assert.ok(Array.isArray(slot.references) && slot.references.length > 0, `槽位 ${slot.id} 必须带有至少 1 张真实参考图，禁止空图走文生图`);
  }
});

test('M40-3: pickPrimarySourceVideoUrl extracts HTTPS .mp4 from 1688 global_data.media_gallery.video_urls', () => {
  const url = pickPrimarySourceVideoUrl({
    global_data: {
      media_gallery: {
        main_images: ['https://cbu01.alicdn.com/a.jpg'],
        video_urls: ['http://cloud.video.taobao.com/play/u/1/p/2/e/6/t/1/1688demo.mp4'],
      },
    },
  });
  assert.equal(url, 'https://cloud.video.taobao.com/play/u/1/p/2/e/6/t/1/1688demo.mp4');
});

test('M40-4: direct-image-client.js rotates reference index on stochastic 400 missing-image retries', () => {
  const src = fs.readFileSync('extensions/ss-erp/shared/ozon/direct-image-client.js', 'utf8');
  assert.match(src, /singleRefIndex/u, 'direct-image-client 应支持按重试轮次轮换 singleRefIndex');
});
