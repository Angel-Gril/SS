// M38 RED -> GREEN 测试：
//   1. 淘宝/天猫/拼多多/1688 货源视频统一提取到 global_data.video_urls（仅保留合法 HTTPS .mp4，过滤 .m3u8/非法链接）；
//   2. shared/ozon/direct-video-upload.js：校验 Ozon 官方临时视频链接（支持 cdn*.ozone.ru 与 ir-*.ozonstatic.cn）、
//      下载校验 MP4（≤50MB）并经已登录卖家后台标签页直传 /api/media-storage/upload-file，失败优雅降级不阻断上架；
//   3. content-rating.js + lanes/jingpu/review.js：审核阶段自动上传主视频并同时注入 Ozon 属性 21841/21837 与 Rich Content raVideo；
//   4. 精铺消息白名单（runtime-message-policy.js）与 service-worker.js 接线契约。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';
import { extractTaobaoIceMarketplace, normalizeMarketplaceCapture } from '../extensions/ss-erp/shared/ozon/source-adapters.js';
import { buildOzonVideoAttributes, isOfficialOzonTempVideoUrl } from '../extensions/ss-erp/shared/ozon/content-rating.js';
import { createReviewStage } from '../extensions/ss-erp/lanes/jingpu/review.js';
import { memoryStorage } from './jingpu-lane-fakes.mjs';

const require = createRequire(import.meta.url);

test('M38-1: extractTaobaoIceMarketplace and normalizeMarketplaceCapture extract HTTPS .mp4 video_urls for Taobao/Tmall/PDD', () => {
  const ice = {
    item: { itemId: '727599749997', title: '法式优雅高跟凉鞋', images: ['https://gw.alicdn.com/a.jpg'] },
    componentsVO: {
      headImageVO: {
        videos: [
          { url: 'http://cloud.video.taobao.com/play/u/125005921/p/2/e/6/t/1/418444855173.mp4?appKey=38829' },
          { url: 'https://cloud.video.taobao.com/live/stream.m3u8' },
        ],
      },
    },
    skuBase: {
      props: [{ pid: '1', name: '尺码', values: [{ vid: '10', name: '35' }] }],
      skus: [{ skuId: 's1', propPath: '1:10' }],
    },
    skuCore: { sku2info: { s1: { price: { priceText: '109' }, quantity: 6 } } },
  };
  const extracted = extractTaobaoIceMarketplace(ice);
  assert.deepEqual(extracted.videos, ['https://cloud.video.taobao.com/play/u/125005921/p/2/e/6/t/1/418444855173.mp4?appKey=38829']);

  const prod = normalizeMarketplaceCapture({ taobaoIceDetail: ice }, {
    platform: 'taobao',
    productId: '727599749997',
    pageUrl: 'https://item.taobao.com/item.htm?id=727599749997',
  });
  assert.deepEqual(prod.global_data.video_urls, ['https://cloud.video.taobao.com/play/u/125005921/p/2/e/6/t/1/418444855173.mp4?appKey=38829']);
});

test('M38-2: direct-video-upload validates official Ozon temp video URLs, uploads MP4 via seller tab, and fails softly when unavailable', async () => {
  const mod = require('../extensions/ss-erp/shared/ozon/direct-video-upload.js');

  assert.equal(mod.isOfficialOzonTempVideoUrl('https://ir-21.ozonstatic.cn/s3/sc-temporary/fa/7d/demo.mp4'), true);
  assert.equal(mod.isOfficialOzonTempVideoUrl('https://cdn1.ozone.ru/s3/sc-temporary/ce/8b/demo.mp4'), true);
  assert.equal(mod.isOfficialOzonTempVideoUrl('https://cloud.video.taobao.com/demo.mp4'), false);
  assert.equal(mod.isOfficialOzonTempVideoUrl('http://ir-21.ozonstatic.cn/s3/sc-temporary/fa/7d/demo.mp4'), false);

  const mp4Bytes = new Uint8Array([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x6d, 0x70, 0x34, 0x32, 0, 0, 0, 0]);
  const res = await mod.uploadVideoToOzonMediaStorage({
    videoUrl: 'https://cloud.video.taobao.com/play/test.mp4',
    filename: 'taobao-727599749997.mp4',
    companyId: '4494016',
    sellerTabId: 42,
    fetcher: async () => ({
      ok: true,
      status: 200,
      headers: { get: () => 'video/mp4' },
      arrayBuffer: async () => mp4Bytes.buffer,
    }),
    executeInTab: async (tabId, payload) => {
      assert.equal(tabId, 42);
      assert.equal(payload.companyId, '4494016');
      assert.ok(payload.base64.length > 0);
      return { status: 200, json: { url: 'https://ir-21.ozonstatic.cn/s3/sc-temporary/fa/7d/demo.mp4' } };
    },
  });
  assert.equal(res.ok, true);
  assert.equal(res.url, 'https://ir-21.ozonstatic.cn/s3/sc-temporary/fa/7d/demo.mp4');

  // 无卖家后台标签页时优雅降级返回 ok=false，绝不抛异常阻断商品上架
  const noTab = await mod.uploadVideoToOzonMediaStorage({
    videoUrl: 'https://cloud.video.taobao.com/play/test.mp4',
    sellerTabId: null,
  });
  assert.equal(noTab.ok, false);
  assert.ok(noTab.reason.includes('卖家后台'));
});

test('M38-3: buildOzonVideoAttributes and review stage inject Ozon 21841/21837 and Rich Content raVideo when video upload succeeds', async () => {
  const ozonUrl = 'https://ir-21.ozonstatic.cn/s3/sc-temporary/fa/7d/demo.mp4';
  assert.equal(isOfficialOzonTempVideoUrl(ozonUrl), true);

  const fields = [
    { attributeId: 85, name: '品牌', required: true },
    { attributeId: 22336, name: 'Rich-контент JSON', required: false },
    { attributeId: 21841, name: 'Озон.Видео: ссылка', required: false },
    { attributeId: 21837, name: 'Озон.Видео: название', required: false },
  ];
  const vAttrs = buildOzonVideoAttributes({ fields, videoUrl: ozonUrl, videoTitle: 'product-video.mp4' });
  assert.deepEqual(vAttrs, [
    { id: 21841, complex_id: 100001, values: [{ value: ozonUrl }] },
    { id: 21837, complex_id: 100001, values: [{ value: 'product-video.mp4' }] },
  ]);
  // 严禁把未转存的国内视频链接直接写入 Ozon 属性
  assert.deepEqual(buildOzonVideoAttributes({ fields, videoUrl: 'https://cloud.video.taobao.com/raw.mp4' }), []);

  const storage = memoryStorage();
  let videoUploadCalls = 0;
  const send = async (type, payload) => {
    if (type === 'ss-erp:direct-publish-step') return { ready: [] };
    if (type === 'ss-erp:direct-ozon-post') return { warehouses: [{ warehouse_id: 101, name: 'Main WH', status: 'created' }] };
    if (type === 'ss-erp:direct-video-upload') {
      videoUploadCalls += 1;
      assert.equal(payload.videoUrl, 'https://cloud.video.taobao.com/play/418444855173.mp4');
      return { ok: true, url: ozonUrl, filename: 'taobao-727599749997.mp4' };
    }
    throw new Error('unexpected ' + type);
  };

  const stage = createReviewStage({ send, storage });
  const prepared = await stage.run({
    platform: 'taobao',
    productId: '727599749997',
    outputs: {
      collect: {
        product: {
          global_data: {
            product_name: '法式高跟凉鞋',
            images: ['https://app.ss-erp.com/api/cdn/a.jpg'],
            video_urls: ['https://cloud.video.taobao.com/play/418444855173.mp4'],
          },
        },
      },
      sku: { skus: [{ key: 's1', colour: '米色', size: '35', priceCny: 109, stock: 6 }] },
      category: { categoryId: 17028922, typeId: 93080, ruName: 'Босоножки', zhName: '凉鞋' },
      copy: {
        skuKeys: ['s1'],
        title: 'Босоножки женские бежевые на высоком каблуке',
        description: 'Удобные босоножки на каждый день.',
        fields,
        rows: [{ attributeId: 85, skuKey: null, value: 'Нет бренда', dictionaryValueIds: [126745801], unresolved: false }],
        split: { enabled: false, cards: [{ segment: '', skuKeys: ['s1'], rows: [{ attributeId: 85, skuKey: null, value: 'Нет бренда', dictionaryValueIds: [126745801], unresolved: false }], unresolved: [] }] },
        textNotes: [],
      },
      images: { groups: [{ key: 'g1', skuKeys: ['s1'] }], slots: [{ id: 'g1', group: 'g1', url: 'https://app.ss-erp.com/api/cdn/hero.png' }] },
      translate: { results: [] },
    },
  });

  assert.equal(videoUploadCalls, 1);
  const attrs = prepared.cards[0].items[0].attributes;
  const attr21841 = attrs.find((a) => Number(a.id) === 21841);
  assert.ok(attr21841 && attr21841.values[0].value === ozonUrl && attr21841.complex_id === 100001, '必须注入 Ozon 视频属性 21841');
  const richAttr = attrs.find((a) => Number(a.id) === 22336);
  assert.ok(richAttr && richAttr.values[0].value.includes('raVideo') && richAttr.values[0].value.includes(ozonUrl), 'Rich Content 必须包含 raVideo 播放器与官方视频链接');
  assert.ok(prepared.notes.some((n) => /视频/u.test(n)), '审核提示应告知已自动上传货源主视频');
});

test('M38-4: policy, service-worker, collect-background, and pdd backfill wire ss-erp:direct-video-upload cleanly', () => {
  const policy = fs.readFileSync('extensions/ss-erp/shared/message-security/runtime-message-policy.js', 'utf8');
  const sw = fs.readFileSync('extensions/ss-erp/background/service-worker.js', 'utf8');
  const bg = fs.readFileSync('extensions/ss-erp/background/collect-background.js', 'utf8');
  const dvu = fs.readFileSync('extensions/ss-erp/shared/ozon/direct-video-upload.js', 'utf8');
  assert.ok(policy.includes('ss-erp:direct-video-upload'), 'runtime-message-policy 应放行精铺专属 ss-erp:direct-video-upload');
  assert.ok(sw.includes('ss-erp:direct-video-upload'), 'service-worker 应处理 ss-erp:direct-video-upload');
  assert.ok(bg.includes('direct-video-upload.js'), 'collect-background 应加载 shared/ozon/direct-video-upload.js');
  // 真实联调回归：当 payload.companyId 为空时，service-worker 必须回退到 ozonClient.readCredentials().clientId，
  // 且卖家后台注入脚本必须回退读取 sc_company_id cookie，避免 Ozon /api/media-storage/upload-file 返回 403 Failed to get company ID
  const swSlice = sw.slice(sw.indexOf("case 'ss-erp:direct-video-upload':"), sw.indexOf("case 'ss-erp:direct-erp-sync':"));
  assert.ok(swSlice.includes('readCredentials'), 'service-worker 处理 direct-video-upload 时应回退读取 ozonClient.readCredentials().clientId');
  assert.ok(dvu.includes('sc_company_id'), 'direct-video-upload 卖家后台注入函数应回退读取 sc_company_id cookie');
});
