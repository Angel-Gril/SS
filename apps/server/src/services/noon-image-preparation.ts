
import sharp from 'sharp';
import {
  NOON_IMAGE_INPUT_BYTES, NOON_IMAGE_OUTPUT_BYTES, noonImageSizes, prepareNoonImageRequest,
  type NoonImageMime, type PreparedNoonImage,
} from 'shared/noon-image-preparation';
import { inspectBoundedImageBuffer } from './image-source-loader.js';

const MAX_INPUT_EDGE = 8192;
const MAX_INPUT_PIXELS = 20_000_000;
const MAX_IN_FLIGHT = 2;
const TIMEOUT_SECONDS = 7;
const PNG_HEADER = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

export class NoonImagePreparationError extends Error {
  constructor(readonly status: 400 | 413 | 422 | 429 | 503, message: string) { super(message); }
}

const invalidImage = () => new NoonImagePreparationError(422, '无法处理图片。请选择文件完整、格式正确的单帧 JPG、PNG 或 WebP。');

function decodeInput(encoded: string) {
  const maxEncoded = Math.ceil(NOON_IMAGE_INPUT_BYTES / 3) * 4;
  if (encoded.length > maxEncoded) throw new NoonImagePreparationError(413, '单张原图不能超过 5 MiB。');
  if (encoded.length % 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)) throw invalidImage();
  const buffer = Buffer.from(encoded, 'base64');
  if (buffer.byteLength > NOON_IMAGE_INPUT_BYTES) throw new NoonImagePreparationError(413, '单张原图不能超过 5 MiB。');
  if (buffer.toString('base64') !== encoded) throw invalidImage();
  return buffer;
}

function checkMagic(buffer: Buffer, mime: NoonImageMime) {
  switch (mime) {
    case 'image/jpeg':
      return buffer[0] === 255 && buffer[1] === 216 && buffer[2] === 255;
    case 'image/png':
      return buffer.subarray(0, 8).equals(PNG_HEADER);
    case 'image/webp':
      return buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP';
  }
}

// libpng can expose an APNG as a still image. Refuse animation chunks explicitly.
function pngAnimation(buffer: Buffer) {
  for (let offset = 8; offset + 12 <= buffer.length;) {
    const length = buffer.readUInt32BE(offset);
    if (length > buffer.length - offset - 12) throw invalidImage();
    const type = buffer.toString('latin1', offset + 4, offset + 8);
    if (type === 'acTL' || type === 'fcTL' || type === 'fdAT') return true;
    if (type === 'IEND') return false;
    offset += length + 12;
  }
  throw invalidImage();
}

function webpAnimation(buffer: Buffer) {
  if (buffer.length < 20 || buffer.readUInt32LE(4) + 8 !== buffer.length) throw invalidImage();
  for (let offset = 12; offset + 8 <= buffer.length;) {
    const type = buffer.toString('latin1', offset, offset + 4);
    const length = buffer.readUInt32LE(offset + 4);
    const end = offset + 8 + length + length % 2;
    if (end > buffer.length) throw invalidImage();
    if (type === 'ANIM' || type === 'ANMF' || (type === 'VP8X' && length && ((buffer[offset + 8] ?? 0) & 2))) return true;
    offset = end;
  }
  return false;
}

export function createNoonImagePreparation() {
  let inFlight = 0;
  return async function prepareNoonImage(raw: unknown): Promise<PreparedNoonImage> {
    const request = prepareNoonImageRequest.safeParse(raw);
    if (!request.success) throw new NoonImagePreparationError(400, '请选择图片、画幅和处理方式。');
    if (inFlight >= MAX_IN_FLIGHT) throw new NoonImagePreparationError(429, '本机图片处理繁忙，请稍后重试。');
    inFlight++;
    try {
      const { data, mime, shape, fit } = request.data;
      const bytes = decodeInput(data);
      if (!checkMagic(bytes, mime)
        || (mime === 'image/png' && pngAnimation(bytes))
        || (mime === 'image/webp' && webpAnimation(bytes))) throw invalidImage();

      const image = sharp(bytes, { failOn: 'warning', limitInputPixels: MAX_INPUT_PIXELS, sequentialRead: true });
      const nativeMetadata = await image.metadata();
      const metadata = await inspectBoundedImageBuffer(bytes, async () => nativeMetadata);
      if (metadata.format !== mime.slice(6) || (nativeMetadata.pages ?? 1) !== 1
        || metadata.width > MAX_INPUT_EDGE || metadata.height > MAX_INPUT_EDGE
        || metadata.width * metadata.height > MAX_INPUT_PIXELS) throw invalidImage();

      const { width, height } = noonImageSizes[shape];
      const { info, data: jpeg } = await image
        .autoOrient()
        .toColourspace('srgb')
        .flatten({ background: '#ffffff' })
        .resize(width, height, {
          fit: fit === 'pad' ? 'contain' : 'cover',
          position: 'centre',
          background: '#ffffff',
          fastShrinkOnLoad: false,
        })
        .jpeg({ quality: 88 })
        .timeout({ seconds: TIMEOUT_SECONDS })
        .toBuffer({ resolveWithObject: true });
      if (info.format !== 'jpeg' || info.width !== width || info.height !== height
        || !jpeg.byteLength || jpeg.byteLength > NOON_IMAGE_OUTPUT_BYTES) {
        throw new NoonImagePreparationError(422, '生成的 JPG 超出输出限制，请缩小原图后重试。');
      }
      const turned = (nativeMetadata.orientation ?? 1) >= 5;
      return {
        mime: 'image/jpeg',
        data: jpeg.toString('base64'),
        width,
        height,
        sourceWidth: turned ? metadata.height : metadata.width,
        sourceHeight: turned ? metadata.width : metadata.height,
        bytes: jpeg.byteLength,
      };
    } catch (error) {
      if (error instanceof NoonImagePreparationError) throw error;
      if (error instanceof Error && /timeout|timed out/i.test(error.message)) {
        throw new NoonImagePreparationError(503, '本机处理超时。请缩小原图后重试。');
      }
      throw invalidImage();
    } finally {
      inFlight--;
    }
  };
}

export const prepareNoonImage = createNoonImagePreparation();
