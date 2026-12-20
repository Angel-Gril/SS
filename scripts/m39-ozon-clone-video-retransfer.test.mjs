// M39 RED -> GREEN 测试（扩展侧）：Ozon 复制跟卖自动提取竞品 .mp4 视频并经已登录卖家后台转存至本店铺媒体中心
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';

const require = createRequire(import.meta.url);

test('M39-ext-1: pickPrimaryOzonCompetitorVideoUrl extracts competitor MP4 from sourceVideos or ozonAttributes(21841) and ignores m3u8/sc-temporary', () => {
  const mod = require('../extensions/ss-erp/shared/ozon/direct-video-upload.js');
  assert.equal(typeof mod.pickPrimaryOzonCompetitorVideoUrl, 'function');

  // 1. From sourceVideos (skipping m3u8)
  const fromWidgets = mod.pickPrimaryOzonCompetitorVideoUrl({
    sourceVideos: [
      { url: 'https://cdnvideo.v.ozone.ru/vod/video-72/abc/master.m3u8' },
      { url: 'https://v-1.ozone.ru/vod/video-72/01MAA92HMGJCY7J62Q9P8NEH92/asset_1_h264.mp4' },
    ],
  });
  assert.equal(fromWidgets, 'https://v-1.ozone.ru/vod/video-72/01MAA92HMGJCY7J62Q9P8NEH92/asset_1_h264.mp4');

  // 2. Fallback to ozonAttributes id=21841
  const fromAttrs = mod.pickPrimaryOzonCompetitorVideoUrl({
    sourceVideos: [],
    ozonAttributes: [
      { id: 4180, values: [{ value: 'Босоножки' }] },
      { id: 21841, complex_id: 100001, values: [{ value: 'https://cdnvideo.v.ozone.ru/vod/video-64/DEMO1/asset_2_h264.mp4' }] },
    ],
  });
  assert.equal(fromAttrs, 'https://cdnvideo.v.ozone.ru/vod/video-64/DEMO1/asset_2_h264.mp4');

  // 3. Already has seller-owned sc-temporary MP4 -> returns '' (no duplicate upload)
  const alreadyUploaded = mod.pickPrimaryOzonCompetitorVideoUrl({
    sourceVideos: [
      { url: 'https://ir-21.ozonstatic.cn/s3/sc-temporary/56/ed/56edeaf3fb9c1e9858bb119cce20b046.mp4' },
      { url: 'https://v-1.ozone.ru/vod/video-72/01MAA92HMGJCY7J62Q9P8NEH92/asset_1_h264.mp4' },
    ],
  });
  assert.equal(alreadyUploaded, '');
});

test('M39-ext-2: reuploadOzonCompetitorVideo uploads competitor MP4 via seller tab and prepends official sc-temporary entry to sourceVideos', async () => {
  const mod = require('../extensions/ss-erp/shared/ozon/direct-video-upload.js');
  assert.equal(typeof mod.reuploadOzonCompetitorVideo, 'function');

  const mp4Bytes = new Uint8Array([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x6d, 0x70, 0x34, 0x32, 0, 0, 0, 0]);
  const productData = {
    productId: '6743218167',
    sourceVideos: [
      { url: 'https://v-1.ozone.ru/vod/video-72/01MAA92HMGJCY7J62Q9P8NEH92/asset_1_h264.mp4', coverUrl: 'https://ir.ozone.ru/s3/cover.jpg' },
    ],
  };

  const res = await mod.reuploadOzonCompetitorVideo(productData, {
    companyId: '4494016',
    sellerTabId: 88,
    fetcher: async () => ({
      ok: true,
      status: 200,
      headers: { get: () => 'video/mp4' },
      arrayBuffer: async () => mp4Bytes.buffer,
    }),
    executeInTab: async (tabId, payload) => {
      assert.equal(tabId, 88);
      assert.equal(payload.companyId, '4494016');
      assert.equal(payload.filename, 'ozon-6743218167.mp4');
      return { status: 200, json: { url: 'https://ir-21.ozonstatic.cn/s3/sc-temporary/aa/bb/reup.mp4' } };
    },
  });

  assert.equal(res.ok, true);
  assert.equal(productData.sourceVideos[0].url, 'https://ir-21.ozonstatic.cn/s3/sc-temporary/aa/bb/reup.mp4');
  assert.equal(productData.sourceVideos[0].originalUrl, 'https://v-1.ozone.ru/vod/video-72/01MAA92HMGJCY7J62Q9P8NEH92/asset_1_h264.mp4');
  assert.equal(productData.sourceVideos[0].transferStatus, 'uploaded');

  // 无卖家标签页时优雅降级不抛错且保留原始 sourceVideos 供服务端兜底
  const untouched = {
    productId: '6743218167',
    sourceVideos: [{ url: 'https://v-1.ozone.ru/vod/video-72/01MAA92HMGJCY7J62Q9P8NEH92/asset_1_h264.mp4' }],
  };
  const soft = await mod.reuploadOzonCompetitorVideo(untouched, { sellerTabId: null });
  assert.equal(soft.ok, false);
  assert.equal(untouched.sourceVideos.length, 1);
  assert.equal(untouched.sourceVideos[0].url, 'https://v-1.ozone.ru/vod/video-72/01MAA92HMGJCY7J62Q9P8NEH92/asset_1_h264.mp4');
});

test('M39-ext-3: collect-background.js wires reuploadOzonCompetitorVideo in enrichOzonWorkbenchPublishProductData', () => {
  const bg = fs.readFileSync('extensions/ss-erp/background/collect-background.js', 'utf8');
  const slice = bg.slice(
    bg.indexOf('async function enrichOzonWorkbenchPublishProductData'),
    bg.indexOf('async function buildOzonWorkbenchPublishRows'),
  );
  assert.ok(slice.includes('reuploadOzonCompetitorVideo'), 'enrichOzonWorkbenchPublishProductData 应调用 reuploadOzonCompetitorVideo 自动转存竞品视频');
});
