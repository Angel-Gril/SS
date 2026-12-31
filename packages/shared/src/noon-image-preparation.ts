
import { z } from 'zod';

export const NOON_IMAGE_INPUT_BYTES = 5 * 1024 * 1024;
export const NOON_IMAGE_BATCH_BYTES = 24 * 1024 * 1024;
export const NOON_IMAGE_OUTPUT_BYTES = 2 * 1024 * 1024;
export const NOON_IMAGE_MAX_FILES = 8;
export const NOON_IMAGE_PREPARE_PATH = '/api/noon/images/prepare';
export const NOON_IMAGE_BODY_LIMIT = Math.ceil(NOON_IMAGE_INPUT_BYTES / 3) * 4 + 2048;

export const noonImageMime = z.enum(['image/jpeg', 'image/png', 'image/webp']);
export const noonImageShape = z.enum(['square', 'portrait']);
export const noonImageFit = z.enum(['pad', 'crop']);
export const noonImageSizes = {
  square: { width: 1200, height: 1200 },
  portrait: { width: 1200, height: 1500 },
} as const;

export const prepareNoonImageRequest = z.object({
  mime: noonImageMime,
  data: z.string().min(4),
  shape: noonImageShape,
  fit: noonImageFit,
}).strict();

export type PrepareNoonImageRequest = z.infer<typeof prepareNoonImageRequest>;
export type NoonImageShape = z.infer<typeof noonImageShape>;
export type NoonImageFit = z.infer<typeof noonImageFit>;
export type NoonImageMime = z.infer<typeof noonImageMime>;
export type PreparedNoonImage = {
  mime: 'image/jpeg';
  data: string;
  sourceWidth: number;
  sourceHeight: number;
  width: number;
  height: number;
  bytes: number;
};

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);
export function isNoonImageLoopbackHost(host: string): boolean {
  return LOOPBACK_HOSTS.has(host);
}

export function isNoonImageLoopbackOrigin(origin: string): boolean {
  try {
    const url = new URL(origin);
    return (url.protocol === 'http:' || url.protocol === 'https:')
      && isNoonImageLoopbackHost(url.hostname) && origin === url.origin;
  } catch {
    return false;
  }
}
