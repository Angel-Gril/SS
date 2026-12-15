import sharp from 'sharp';
import { createHash, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { IMAGE_PROCESSING_MAX_PIXELS, loadBoundedImageSource } from './image-source-loader.js';

const APPAREL_CATEGORY_IDS = new Set([
  200000933, // Одежда / 女装连衣裙上衣
  200001517, // Нижнее бельё / 保暖内衣
  200001493, // Обувь / 鞋靴
  200001451, // Аксессуары / 服饰配件
  15621031,  // Одежда (legacy)
]);

const APPAREL_KEYWORD_RE = /服装|女装|男装|童装|连衣裙|上衣|卫衣|毛衣|针织|T恤|内衣|睡衣|裤|外套|大衣|羽绒|鞋|裙|одежд|плать|лонгслив|футболк|толстовк|бель|брюк|джинс|куртк|обув/i;

const TARGET_WIDTH = 900;
const TARGET_HEIGHT = 1200;
const WATERMARK_DIR = join(process.cwd(), 'public', 'watermarked');

export function isOzonApparelCategory(input: {
  descriptionCategoryId?: number | string | null;
  categoryLabel?: string | null;
  title?: string | null;
}): boolean {
  const cid = Number(input.descriptionCategoryId);
  if (Number.isFinite(cid) && APPAREL_CATEGORY_IDS.has(cid)) return true;
  if (input.categoryLabel && APPAREL_KEYWORD_RE.test(String(input.categoryLabel))) return true;
  if (input.title && APPAREL_KEYWORD_RE.test(String(input.title))) return true;
  return false;
}

export function needsApparelThreeByFourFit(width?: number | null, height?: number | null): boolean {
  const w = Number(width);
  const h = Number(height);
  if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) return false;
  const ratio = w / h;
  // Standard Ozon 3:4 vertical apparel ratio is 0.75; allow +-8% tolerance [0.69, 0.81]
  return ratio < 0.69 || ratio > 0.81;
}

export async function fitImageBufferToThreeByFour(buffer: Buffer): Promise<Buffer> {
  return sharp(buffer, { limitInputPixels: IMAGE_PROCESSING_MAX_PIXELS })
    .rotate()
    .resize(TARGET_WIDTH, TARGET_HEIGHT, {
      fit: 'contain',
      background: { r: 255, g: 255, b: 255, alpha: 1 },
    })
    .jpeg({ quality: 92, mozjpeg: true })
    .toBuffer();
}

export async function ensureApparelThreeByFourImageUrl(
  imageUrl: string,
  baseUrl: string,
): Promise<string> {
  const { buffer } = await loadBoundedImageSource(imageUrl);
  const meta = await sharp(buffer, { limitInputPixels: IMAGE_PROCESSING_MAX_PIXELS }).metadata();
  if (!needsApparelThreeByFourFit(meta.width, meta.height)) {
    return imageUrl;
  }
  const fitted = await fitImageBufferToThreeByFour(buffer);
  if (!existsSync(WATERMARK_DIR)) mkdirSync(WATERMARK_DIR, { recursive: true });
  const hash = createHash('sha256').update(fitted).digest('hex').slice(0, 20);
  const filename = `fit34_${hash}.jpg`;
  const finalPath = join(WATERMARK_DIR, filename);
  if (!existsSync(finalPath)) {
    const tmpPath = join(WATERMARK_DIR, `.${filename}.${randomBytes(4).toString('hex')}.tmp`);
    try {
      writeFileSync(tmpPath, fitted);
      renameSync(tmpPath, finalPath);
    } catch (err) {
      try { unlinkSync(tmpPath); } catch { /* ignore */ }
      throw err;
    }
  }
  return `${String(baseUrl || '').replace(/\/+$/, '')}/watermarked/${filename}`;
}
