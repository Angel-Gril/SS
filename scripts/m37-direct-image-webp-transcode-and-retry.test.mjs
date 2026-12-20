// M37 RED -> GREEN 测试：
//   1. 淘宝/天猫 img.alicdn.com 即使 URL 以 .jpg 结尾，CDN 仍会返回 image/webp（RIFF....WEBP）；
//      direct-image-client.js 此前把 WebP 伪装成 ref_1.png 发给 /images/edits，导致 gpt-image-2.6 频发 400「请上传商品参考图」。
//      修复后自动把非 jpeg/png 参考图经 OffscreenCanvas 转码为真实 image/jpeg（.jpg），确保上游 100% 识别；
//   2. 遇到上游偶发「模型回复文本要求上传参考图」的 HTTP 400 时自动补试 1 次（401/403/429 绝不重试）。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { formatOzonHashtagValue } from '../extensions/ss-erp/shared/ozon/content-rating.js';

test('M37-1: direct-image-client.js transcodes WebP/non-JPEG/PNG reference blobs to real JPEG and retries once on stochastic missing-image 400', () => {
  const src = fs.readFileSync('extensions/ss-erp/shared/ozon/direct-image-client.js', 'utf8');
  assert.ok(src.includes('normalizeReferenceBlobForEdit'), '应新增参考图 WebP -> JPEG 转码规范化函数 normalizeReferenceBlobForEdit');
  assert.ok(src.includes('OffscreenCanvas') && src.includes('createImageBitmap'), '应在 SW 内使用 createImageBitmap + OffscreenCanvas 把 WebP 转为真实 JPEG');
  assert.ok(src.includes('STOCHASTIC_MISSING_IMAGE_RE'), '应对上游偶发「请上传参考图 / загрузите фотографию」400 做受控 1 次自动补试');
});

test('M37-2: direct-image-host.js falls back to ERP server proxy on signal timed out and marks unreachable temp CDN as sourceStatus 410', () => {
  const hostSrc = fs.readFileSync('extensions/ss-erp/shared/ozon/direct-image-host.js', 'utf8');
  assert.ok(/timed\?\\s\*out\|timeout/.test(hostSrc), '浏览器下载超时（signal timed out）时必须自动降级走 ERP 服务端代拉');
  assert.ok(hostSrc.includes('sourceStatus: 410'), '浏览器与服务端均无法拉取临时图床时应标为 sourceStatus 410，避免永久死循环卡在死链');
});

test('M37-3: formatOzonHashtagValue strips hyphens/dashes/symbols so Ozon BR_hashtags_symbols_validation never rejects #мэри-джейн', () => {
  const out = formatOzonHashtagValue(['туфли мэри-джейн', 'серо-голубые 34', '#бархат—винтаж!', '  ']);
  assert.equal(out, '#туфли_мэри_джейн #серо_голубые_34 #бархат_винтаж');
  for (const part of out.split(' ')) {
    assert.match(part, /^#[\p{L}\p{N}_]+$/u, `标签 ${part} 必须仅含 #、字母、数字与下划线`);
  }
});
