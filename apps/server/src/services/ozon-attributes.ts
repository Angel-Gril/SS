const SKIP_ATTRS = new Set(['22057', '11254', '23171', '22336']);
const BRAND_ATTR_IDS = new Set(['85', '31']);
const GENERIC_BRAND_RE = /^(?:нет\s*бренда|без\s*бренда|no\s*brand|unbranded|generic|noname|oem|无品牌)$/iu;
const DOMESTIC_SOURCE_PLATFORMS = new Set(['1688', 'pinduoduo', 'pdd', 'taobao', 'tmall']);
const OZON_VIDEO_MEDIA_ATTRS = new Set([
  '21837',
  '21838',
  '21839',
  '21840',
  '21841',
  '21842',
  '21843',
  '21844',
  '21845',
  '21846',
  '22964',
  '23255',
  '23256',
]);
const UNSAFE_CLONED_ATTR_NAME_RE = /(видео|video|обложк|cover|rich|медиа|media|мультимеди|видеофон|background|banner|баннер|视频|封面|富文本|富媒体)/i;
const UNSAFE_CLONED_ATTR_VIDEO_VALUE_RE = /(?:cdnvideo\.v\.ozone\.ru|\/(?:s3|vod)\/video-\d+\/|\.(?:m3u8|mp4|webm|mov)(?:[?#"'\s]|$))/i;

export interface OzonImportAttribute {
  id: number;
  complex_id: number;
  values: { value: string; dictionary_value_id?: number }[];
}

/**
 * 将 OZON Seller API 返回的 ozonAttributes 转成 import API 入参格式。
 * - SKIP 掉若干 OZON 不允许写入的字段
 * - followBrand=false 时去掉品牌（attr 85），由后端注入"无品牌"
 * - dictionary_value_id 为 0/缺失时不写入 ID，保留 value 文本
 */
export function convertOzonRawAttrs(
  rawAttrs: any[] | null | undefined,
  followBrand: boolean,
): OzonImportAttribute[] {
  if (!Array.isArray(rawAttrs)) return [];
  return rawAttrs
    .filter((x: any) => !shouldSkipOzonPublishAttr(x))
    .filter((x: any) => followBrand || !BRAND_ATTR_IDS.has(String(x.attribute_id)))
    .map((x: any) => ({
      id: Number(x.attribute_id),
      complex_id: Number(x.complex_id) || 0,
      values: Array.isArray(x.values) ? x.values.map((v: any) => {
        const val: any = { value: v.value || '' };
        if (v.dictionary_value_id && String(v.dictionary_value_id) !== '0') {
          val.dictionary_value_id = Number(v.dictionary_value_id);
        }
        return val;
      }) : [],
    }))
    .filter((x: any) => x.values.length > 0);
}

export function shouldSkipOzonPublishAttr(attr: any): boolean {
  const id = attr?.attribute_id ?? attr?.id;
  if (SKIP_ATTRS.has(String(id))) return true;
  if (isOzonVideoMediaAttributeId(id)) return false;

  const names = [
    attr?.attribute_name,
    attr?.name,
    attr?.attributeName,
  ].map((value) => String(value || '').trim()).filter(Boolean);

  if (names.some((name) => UNSAFE_CLONED_ATTR_NAME_RE.test(name))) return true;

  const valuesText = JSON.stringify(attr?.values || '');
  return UNSAFE_CLONED_ATTR_VIDEO_VALUE_RE.test(valuesText);
}

export function isOzonVideoMediaAttributeId(value: unknown): boolean {
  return OZON_VIDEO_MEDIA_ATTRS.has(String(value));
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** 提取源商品中的品牌名（忽略「Нет бренда / Без бренда / No brand」等无品牌占位词），用于防复制禁令清洗。 */
export function extractSourceBrandNames(item: { metadata?: any } | null | undefined): string[] {
  const meta = item?.metadata && typeof item.metadata === 'object' ? item.metadata : {};
  const candidates: string[] = [];
  const push = (raw: unknown) => {
    const clean = String(raw ?? '').replace(/\s+/g, ' ').trim();
    if (clean.length < 2 || clean.length > 80 || GENERIC_BRAND_RE.test(clean)) return;
    if (!candidates.some((one) => one.toLowerCase() === clean.toLowerCase())) candidates.push(clean);
  };
  push(meta.brand);
  push(meta.brandName);
  if (Array.isArray(meta.ozonAttributes)) {
    for (const attr of meta.ozonAttributes) {
      const id = String(attr?.attribute_id ?? attr?.id ?? '');
      if (!BRAND_ATTR_IDS.has(id)) continue;
      for (const v of Array.isArray(attr?.values) ? attr.values : []) push(v?.value);
    }
  }
  return candidates;
}

/** 从标题或描述中剥离源品牌词，降低 Ozon「违反复制禁令」风险；若剥离后为空则保留原文避免空标题。 */
export function stripSourceBrandFromText(rawText: string, brandNames: string[]): string {
  const original = String(rawText ?? '').trim();
  if (!original || !Array.isArray(brandNames) || !brandNames.length) return original;
  let cleaned = original;
  const sorted = [...brandNames].filter(Boolean).sort((a, b) => b.length - a.length);
  for (const brand of sorted) {
    const escaped = escapeRegExp(brand.trim());
    if (!escaped) continue;
    const isAscii = /^[A-Za-z0-9\s.&'-]+$/.test(brand);
    const pattern = isAscii
      ? new RegExp(`(?<![A-Za-z0-9])${escaped}(?![A-Za-z0-9])`, 'gi')
      : new RegExp(escaped, 'giu');
    cleaned = cleaned.replace(pattern, ' ');
  }
  cleaned = cleaned
    .replace(/\s{2,}/g, ' ')
    .replace(/^[\s,.;:/\\|—–-]+|[\s,.;:/\\|—–-]+$/g, '')
    .replace(/\s+([,.;:!?])/g, '$1')
    .replace(/([,.;:])\s*([,.;:])+/g, '$1')
    .trim();
  return cleaned.length >= 3 ? cleaned : original;
}

const RICH_CONTENT_URL_KEYS = new Set([
  'src',
  'srcMobile',
  'srcDesktop',
  'url',
  'link',
  'href',
  'cover',
  'coverUrl',
  'poster',
  'videoUrl',
  'image',
  'imageUrl',
]);

/** 清洗 Ozon 富文本 JSON 中出现的源品牌词，严格保留图片与视频 URL 字段不被破坏。 */
export function stripSourceBrandFromRichContentJson(richJson: string, brandNames: string[]): string {
  const raw = String(richJson || '').trim();
  if (!raw || !brandNames.length) return raw;
  try {
    const parsed = JSON.parse(raw);
    const walk = (node: unknown, keyName = ''): unknown => {
      if (typeof node === 'string') {
        if (RICH_CONTENT_URL_KEYS.has(keyName) || /^https?:\/\//i.test(node.trim())) return node;
        return stripSourceBrandFromText(node, brandNames);
      }
      if (Array.isArray(node)) {
        return node.map((child) => walk(child, keyName));
      }
      if (node && typeof node === 'object') {
        const out: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
          out[k] = walk(v, k);
        }
        return out;
      }
      return node;
    };
    return JSON.stringify(walk(parsed));
  } catch {
    return raw;
  }
}

/** Ozon 与国内货源商品默认允许复制富文本（自动清洗源品牌词）；显式传 copySourceRichMedia=false 时关闭。 */
export function shouldCopySourceRichMedia(options: {
  sourcePlatform?: unknown;
  copySourceRichMedia?: unknown;
}): boolean {
  if (options.copySourceRichMedia === true) return true;
  if (options.copySourceRichMedia === false) return false;
  const platform = String(options.sourcePlatform || '').trim().toLowerCase();
  if (!platform) return false;
  return platform === 'ozon' || DOMESTIC_SOURCE_PLATFORMS.has(platform);
}

export type BrandPublishMode = 'none' | 'own' | 'source';

export interface BrandPublishPolicy {
  mode: BrandPublishMode;
  ownBrand: string;
  followBrand: boolean;
}

/** 品牌 3 选 1 策略解析：默认 none（无品牌）；own 需提供非空自有品牌名；source 强行保留源品牌。 */
export function resolveBrandPublishPolicy(input: {
  brandMode?: unknown;
  customBrand?: unknown;
  followBrand?: unknown;
}): BrandPublishPolicy {
  const rawMode = String(input?.brandMode || '').trim().toLowerCase();
  const ownBrand = String(input?.customBrand || '').replace(/\s+/g, ' ').trim().slice(0, 60);
  if (rawMode === 'own') {
    if (ownBrand) return { mode: 'own', ownBrand, followBrand: false };
    return { mode: 'none', ownBrand: '', followBrand: false };
  }
  if (rawMode === 'source' || (!rawMode && input?.followBrand === true)) {
    return { mode: 'source', ownBrand: '', followBrand: true };
  }
  return { mode: 'none', ownBrand: '', followBrand: false };
}

/** 同时兼容 Ozon 类目字典里的「Нет бренда」与「Без бренда」。 */
export function findNoBrandDictionaryEntry<T extends { id: number; value?: string | null }>(
  values: T[] | null | undefined,
): T | null {
  if (!Array.isArray(values)) return null;
  return values.find((v) => /^(?:нет|без)\s*бренда$/iu.test(String(v?.value || '').trim()))
    || values.find((v) => /(?:нет|без)\s*бренда/iu.test(String(v?.value || '')))
    || null;
}

/** 在 Ozon 品牌字典中按名称（忽略大小写）匹配店铺自有品牌。 */
export function findBrandDictionaryEntry<T extends { id: number; value?: string | null }>(
  values: T[] | null | undefined,
  brandName: string,
): T | null {
  const target = String(brandName || '').replace(/\s+/g, ' ').trim().toLowerCase();
  if (!target || !Array.isArray(values)) return null;
  return values.find((v) => String(v?.value || '').replace(/\s+/g, ' ').trim().toLowerCase() === target) || null;
}
