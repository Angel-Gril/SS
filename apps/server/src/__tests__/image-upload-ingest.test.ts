import sharp from 'sharp';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  getStorageBackend: vi.fn(),
  getConfig: vi.fn(),
  checkRateLimit: vi.fn(),
  checkDailyQuota: vi.fn(),
  getDailyUsage: vi.fn(),
}));

vi.mock('../services/image-storage.js', () => ({ getStorageBackend: mocks.getStorageBackend }));
vi.mock('../config/system-config-schema.js', () => ({ getConfig: mocks.getConfig }));
vi.mock('../lib/upload-limiter.js', () => ({
  UploadLimiterUnavailableError: class UploadLimiterUnavailableError extends Error {},
  uploadLimiter: {
    checkRateLimit: mocks.checkRateLimit,
    checkDailyQuota: mocks.checkDailyQuota,
    getDailyUsage: mocks.getDailyUsage,
  },
}));

import { storeDataUrlImage, storeRemoteUrlImage, storeExtensionDeviceImage } from '../services/image-upload-ingest.js';

// 内容要能被解出来、格式和声明的一致（storeDataUrlImage 会检查），所以用真的 2×2 PNG
let PNG = '';

describe('storeDataUrlImage', () => {
  beforeAll(async () => {
    const image = await sharp({ create: { width: 2, height: 2, channels: 3, background: { r: 255, g: 255, b: 255 } } }).png().toBuffer();
    PNG = `data:image/png;base64,${image.toString('base64')}`;
  });

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getConfig.mockImplementation(async (key: string) => ({
      upload_rate_limit_enabled: true,
      upload_rate_limit_per_minute: 30,
      upload_daily_quota_enabled: true,
      upload_daily_quota_mb: 500,
    } as Record<string, unknown>)[key]);
    mocks.checkRateLimit.mockResolvedValue(true);
    mocks.checkDailyQuota.mockResolvedValue(true);
    mocks.getDailyUsage.mockResolvedValue(0);
  });

  it('uploads through the shop-aware storage backend and tags the owner', async () => {
    const uploadBuffer = vi.fn(async () => ({ url: 'https://cdn.example.test/a.png', filename: 'a.png', backend: 'oss' }));
    mocks.getStorageBackend.mockResolvedValue({ uploadBuffer });

    const result = await storeDataUrlImage({ ownerUserId: 'owner-1', dataUrl: PNG, filename: 'a.png', shopId: 'shop-1' });

    expect(result).toEqual({ ok: true, data: { url: 'https://cdn.example.test/a.png', filename: 'a.png', backend: 'oss' } });
    expect(mocks.getStorageBackend).toHaveBeenCalledWith('shop-1', 'owner-1');
    expect(uploadBuffer).toHaveBeenCalledWith(expect.any(Buffer), 'a.png', 'image/png', { category: 'raw', ownerId: 'owner-1' });
  });

  it('rejects non-image payloads and unsupported types before touching limits or storage', async () => {
    expect(await storeDataUrlImage({ ownerUserId: 'owner-1', dataUrl: 'https://example.test/a.png' }))
      .toMatchObject({ ok: false, statusCode: 400 });
    expect(await storeDataUrlImage({ ownerUserId: 'owner-1', dataUrl: 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=' }))
      .toMatchObject({ ok: false, statusCode: 400 });
    expect(mocks.checkRateLimit).not.toHaveBeenCalled();
    expect(mocks.getStorageBackend).not.toHaveBeenCalled();
  });

  it('rejects a non-canonical encoding and content that is not the declared image type before touching limits or storage', async () => {
    const encoded = PNG.split(',')[1]!;
    for (const dataUrl of [
      `data:image/png;base64,${encoded.slice(0, 8)}-${encoded.slice(8)}`,
      `data:image/jpeg;base64,${encoded}`,
      'data:image/png;base64,iVBORw0KGgo=',
    ]) {
      expect(await storeDataUrlImage({ ownerUserId: 'owner-1', dataUrl }))
        .toEqual({ ok: false, statusCode: 400, msg: '图片内容无效、格式不匹配或尺寸超出限制' });
    }
    expect(mocks.checkRateLimit).not.toHaveBeenCalled();
    expect(mocks.getStorageBackend).not.toHaveBeenCalled();
  });

  it('keeps a shop that is not the owner\'s as 404', async () => {
    mocks.getStorageBackend.mockRejectedValue(Object.assign(new Error('店铺不存在'), { statusCode: 404 }));
    const result = await storeDataUrlImage({ ownerUserId: 'owner-1', dataUrl: PNG, shopId: 'shop-2' });
    expect(result).toEqual({ ok: false, statusCode: 404, msg: '上传失败: 店铺不存在' });
    expect(mocks.getStorageBackend).toHaveBeenCalledWith('shop-2', 'owner-1');
  });

  it('stops at the rate limit and never calls storage', async () => {
    mocks.checkRateLimit.mockResolvedValue(false);
    const result = await storeDataUrlImage({ ownerUserId: 'owner-1', dataUrl: PNG });
    expect(result).toMatchObject({ ok: false, statusCode: 429 });
    expect(mocks.getStorageBackend).not.toHaveBeenCalled();
  });

  it('reports a storage failure without throwing', async () => {
    mocks.getStorageBackend.mockResolvedValue({ uploadBuffer: vi.fn(async () => { throw new Error('bucket down'); }) });
    const result = await storeDataUrlImage({ ownerUserId: 'owner-1', dataUrl: PNG });
    expect(result).toEqual({ ok: false, statusCode: 500, msg: '上传失败: bucket down' });
  });
});

describe('storeRemoteUrlImage & storeExtensionDeviceImage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('downloads public https generated image, validates format, enforces quota, and stores to R2/OSS', async () => {
    const pngBuffer = await sharp({ create: { width: 4, height: 4, channels: 3, background: { r: 20, g: 120, b: 220 } } }).png().toBuffer();
    const uploadBuffer = vi.fn(async () => ({ url: 'https://ss-erp.com/api/cdn/remote-1.png', filename: 'direct-white.png', backend: 'r2' }));
    mocks.getStorageBackend.mockResolvedValue({ uploadBuffer });
    mocks.getConfig.mockImplementation(async (key: string) => ({
      upload_rate_limit_enabled: true,
      upload_rate_limit_per_minute: 30,
      upload_daily_quota_enabled: true,
      upload_daily_quota_mb: 500,
    } as Record<string, unknown>)[key]);
    mocks.checkRateLimit.mockResolvedValue(true);
    mocks.checkDailyQuota.mockResolvedValue(true);

    const download = vi.fn(async (url: string) => ({
      sourceUrl: url,
      finalUrl: url,
      contentType: 'image/png',
      buffer: pngBuffer,
      redirectCount: 0,
    }));

    const result = await storeRemoteUrlImage(
      { ownerUserId: 'owner-1', sourceUrl: 'https://img.tuba.ink/gen/1.png', filename: 'direct-white.png', shopId: 'shop-1' },
      { download },
    );
    expect(result).toEqual({ ok: true, data: { url: 'https://ss-erp.com/api/cdn/remote-1.png', filename: 'direct-white.png', backend: 'r2' } });
    expect(download).toHaveBeenCalledWith('https://img.tuba.ink/gen/1.png', expect.objectContaining({ maxRedirects: 5 }));
    expect(uploadBuffer).toHaveBeenCalledWith(pngBuffer, 'direct-white.png', 'image/png', { category: 'raw', ownerId: 'owner-1' });
  });

  it('rejects non-https URLs and SSRF-blocked addresses before touching limits or storage', async () => {
    expect(await storeRemoteUrlImage({ ownerUserId: 'owner-1', sourceUrl: 'http://127.0.0.1/secret.png' }))
      .toMatchObject({ ok: false, statusCode: 400 });
    expect(await storeRemoteUrlImage(
      { ownerUserId: 'owner-1', sourceUrl: 'https://internal.local/x.png' },
      { download: async () => { throw new Error('Resolved IP is private or loopback'); } },
    )).toMatchObject({ ok: false, statusCode: 400 });
    expect(await storeExtensionDeviceImage({ ownerUserId: 'owner-1', sourceUrl: 'http://insecure.test/a.png' }))
      .toMatchObject({ ok: false, statusCode: 400 });
    expect(mocks.getStorageBackend).not.toHaveBeenCalled();
  });
});
