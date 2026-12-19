import { getConfig } from '../config/system-config-schema.js';
import { UploadLimiterUnavailableError, uploadLimiter } from '../lib/upload-limiter.js';
import { getStorageBackend, type ImageUploadResult } from './image-storage.js';
import { IMAGE_PROCESSING_MAX_BYTES, inspectBoundedImageBuffer } from './image-source-loader.js';
import { downloadPublicImage, type DownloadPublicImageOptions, type DownloadedPublicImage } from './source-public-image-download.js';

// 图片上传的唯一 owner：类型白名单、大小上限、内容校验、限流/配额与落盘。
// 账号路由（routes/image-upload.ts）和设备路由（routes/extension-device.ts）共用，
// 避免两条入口各自维护一份校验。

export const ALLOWED_IMAGE_MIME = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);

export type UploadLimitCheck = { allowed: true } | { allowed: false; reason: string; statusCode: 429 | 503 };

export type StoreImageResult =
  | { ok: true; data: ImageUploadResult }
  | { ok: false; statusCode: number; msg: string };

export function normalizeMime(value: string): string {
  return value.split(';')[0]!.trim().toLowerCase();
}

export async function checkUploadRateLimit(userId: string): Promise<UploadLimitCheck> {
  const rateLimitEnabled = await getConfig('upload_rate_limit_enabled');
  if (rateLimitEnabled) {
    const maxPerMinute = await getConfig('upload_rate_limit_per_minute');
    if (!await uploadLimiter.checkRateLimit(userId, maxPerMinute)) {
      return { allowed: false, reason: `上传过于频繁，每分钟最多 ${maxPerMinute} 次`, statusCode: 429 };
    }
  }

  return { allowed: true };
}

export async function checkUploadQuota(userId: string, bytes: number): Promise<UploadLimitCheck> {
  const quotaEnabled = await getConfig('upload_daily_quota_enabled');
  if (quotaEnabled) {
    const maxMB = await getConfig('upload_daily_quota_mb');
    const maxBytes = maxMB * 1024 * 1024;
    if (!await uploadLimiter.checkDailyQuota(userId, bytes, maxBytes)) {
      const usedMB = Math.round(await uploadLimiter.getDailyUsage(userId) / 1024 / 1024);
      return { allowed: false, reason: `今日上传配额已用完（${usedMB}MB / ${maxMB}MB）`, statusCode: 429 };
    }
  }

  return { allowed: true };
}

export async function checkUploadLimits(userId: string, bytes: number): Promise<UploadLimitCheck> {
  try {
    const rateCheck = await checkUploadRateLimit(userId);
    if (!rateCheck.allowed) return rateCheck;
    return checkUploadQuota(userId, bytes);
  } catch (error) {
    if (!(error instanceof UploadLimiterUnavailableError)) throw error;
    return { allowed: false, reason: '上传限流服务暂不可用，请稍后重试', statusCode: 503 };
  }
}

export async function storeDataUrlImage(input: {
  ownerUserId: string;
  dataUrl: unknown;
  filename?: string;
  shopId?: string;
}): Promise<StoreImageResult> {
  if (typeof input.dataUrl !== 'string' || !input.dataUrl) {
    return { ok: false, statusCode: 400, msg: '缺少 dataUrl' };
  }
  const match = /^data:(image\/[a-z0-9+.-]+);base64,(.+)$/i.exec(input.dataUrl);
  if (!match) {
    return { ok: false, statusCode: 400, msg: 'dataUrl 格式错误，需为 data:image/...;base64,...' };
  }
  const mime = normalizeMime(match[1]!);
  if (!ALLOWED_IMAGE_MIME.has(mime)) {
    return { ok: false, statusCode: 400, msg: `不支持的图片类型: ${mime}` };
  }
  const encoded = match[2]!;
  const buffer = Buffer.from(encoded, 'base64');
  if (buffer.length > IMAGE_PROCESSING_MAX_BYTES) {
    return { ok: false, statusCode: 413, msg: `图片超出 ${IMAGE_PROCESSING_MAX_BYTES / 1024 / 1024}MB 限制` };
  }
  // base64 必须规范（解码再编码不变），内容必须是声明的图片格式且尺寸在上限内
  try {
    if (!buffer.length || !/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)
      || buffer.toString('base64').replace(/=+$/, '') !== encoded.replace(/=+$/, '')) throw new Error('Invalid image encoding');
    const metadata = await inspectBoundedImageBuffer(buffer);
    if ('image/' + metadata.format !== mime) throw new Error('Image format does not match the declared MIME');
  } catch {
    return { ok: false, statusCode: 400, msg: '图片内容无效、格式不匹配或尺寸超出限制' };
  }

  const limitCheck = await checkUploadLimits(input.ownerUserId, buffer.length);
  if (!limitCheck.allowed) {
    return { ok: false, statusCode: limitCheck.statusCode, msg: limitCheck.reason };
  }

  const ext = mime.split('/')[1]!.replace('jpeg', 'jpg');
  const filename = input.filename || `upload_${Date.now()}.${ext}`;
  try {
    // 指定店铺时只用这个用户自己的店铺（不是本人的店铺报 404）
    const backend = await getStorageBackend(input.shopId, input.ownerUserId);
    const data = await backend.uploadBuffer(buffer, filename, mime, { category: 'raw', ownerId: input.ownerUserId });
    return { ok: true, data };
  } catch (error) {
    const statusCode = (error as { statusCode?: unknown } | null)?.statusCode === 404 ? 404 : 500;
    return { ok: false, statusCode, msg: `上传失败: ${error instanceof Error ? error.message : String(error)}` };
  }
}

export async function storeRemoteUrlImage(
  input: {
    ownerUserId: string;
    sourceUrl: unknown;
    filename?: string;
    shopId?: string;
  },
  deps: {
    download?: (rawUrl: string, options?: DownloadPublicImageOptions) => Promise<DownloadedPublicImage>;
  } = {},
): Promise<StoreImageResult> {
  if (typeof input.sourceUrl !== 'string' || !/^https:\/\/\S{1,4088}$/iu.test(input.sourceUrl.trim())) {
    return { ok: false, statusCode: 400, msg: 'sourceUrl 必须为有效的公网 https 图片链接' };
  }
  const sourceUrl = input.sourceUrl.trim();
  const download = deps.download ?? downloadPublicImage;
  let downloaded: DownloadedPublicImage;
  try {
    downloaded = await download(sourceUrl, {
      maxBytes: IMAGE_PROCESSING_MAX_BYTES,
      maxRedirects: 5,
      timeoutMs: 25_000,
    });
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    const statusMatch = msg.match(/HTTP\s+(\d{3})/i);
    const upstream = statusMatch ? Number(statusMatch[1]) : 0;
    const statusCode = /private|loopback|reserved|protocol|hostname|invalid|unsupported/i.test(msg)
      ? 400
      : (upstream >= 400 && upstream < 500 ? 422 : 502);
    return { ok: false, statusCode, msg: `服务端代拉生成图失败: ${msg.slice(0, 180)}` };
  }

  let mime: string;
  try {
    const metadata = await inspectBoundedImageBuffer(downloaded.buffer);
    mime = `image/${metadata.format}`;
    if (!ALLOWED_IMAGE_MIME.has(mime)) {
      return { ok: false, statusCode: 400, msg: `不支持的图片类型: ${mime}` };
    }
  } catch {
    return { ok: false, statusCode: 400, msg: '远端图片内容无效、格式不受支持或尺寸超出限制' };
  }

  const limitCheck = await checkUploadLimits(input.ownerUserId, downloaded.buffer.length);
  if (!limitCheck.allowed) {
    return { ok: false, statusCode: limitCheck.statusCode, msg: limitCheck.reason };
  }

  const ext = mime.split('/')[1]!.replace('jpeg', 'jpg');
  const filename = input.filename || `remote_${Date.now()}.${ext}`;
  try {
    const backend = await getStorageBackend(input.shopId, input.ownerUserId);
    const data = await backend.uploadBuffer(downloaded.buffer, filename, mime, { category: 'raw', ownerId: input.ownerUserId });
    return { ok: true, data };
  } catch (error) {
    const statusCode = (error as { statusCode?: unknown } | null)?.statusCode === 404 ? 404 : 500;
    return { ok: false, statusCode, msg: `上传失败: ${error instanceof Error ? error.message : String(error)}` };
  }
}

export async function storeExtensionDeviceImage(input: {
  ownerUserId: string;
  dataUrl?: string;
  sourceUrl?: string;
  filename?: string;
  shopId?: string;
}): Promise<StoreImageResult> {
  if (input.sourceUrl) {
    return storeRemoteUrlImage({
      ownerUserId: input.ownerUserId,
      sourceUrl: input.sourceUrl,
      filename: input.filename,
      shopId: input.shopId,
    });
  }
  return storeDataUrlImage({
    ownerUserId: input.ownerUserId,
    dataUrl: input.dataUrl,
    filename: input.filename,
    shopId: input.shopId,
  });
}
