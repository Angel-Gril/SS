// 图片处理模式与候选图预过滤（P4c，Feature A）：
//   - 三种模式单选：
//       1) ai-suite（默认）：全套 AI 生图（封面 + 主图 + 共享详情图），与 P4b 已验证的规则一致；
//       2) ai-main-translate：AI 只画封面与主图，详情图走预过滤 + 阿里云 qwen-mt-image 俄文翻译；
//       3) translate-only：不调生图服务，直接对预过滤后的 1688 主图与详情图做俄文翻译；
//   - 候选图预过滤（不依赖视觉大模型）：先按 URL 排除 svg/gif/小图标，有宽高信息时排除低于 Ozon 200×200 下限、
//     超出 7680×4320 上限、以及极端横条/长条图（宽/高 < 0.35 或 > 2.8），并优先排接近 3:4 竖版的图。
import { DEFAULT_IMAGE_TEMPLATE, normalizeImageTemplate } from '../../shared/ozon/infographic-templates.js';

export const IMAGE_MODE_KEY = 'ss-erp:jingpu:image-mode:v1';

export const IMAGE_MODES = Object.freeze({
  AI_SUITE: 'ai-suite',
  AI_MAIN_TRANSLATE: 'ai-main-translate',
  TRANSLATE_ONLY: 'translate-only',
});

export const IMAGE_MODE_OPTIONS = Object.freeze([
  Object.freeze({ value: IMAGE_MODES.AI_SUITE, label: 'AI 套图', hint: '全套 AI 重画（封面 + 主图 + 共享详情图）' }),
  Object.freeze({ value: IMAGE_MODES.AI_MAIN_TRANSLATE, label: 'AI 主图 + 翻译', hint: 'AI 画封面与主图，精选详情图译俄文' }),
  Object.freeze({ value: IMAGE_MODES.TRANSLATE_ONLY, label: '仅翻译', hint: '不生图，直接翻译精选 1688 商品图' }),
]);

const VALID_MODES = new Set(Object.values(IMAGE_MODES));
const BAD_URL = /\.(?:svg|gif)(?:$|\?)|tps-\d+-\d+|_sum\.(?:jpg|png|webp)$/iu;
const MIN_SIDE = 200;
const MAX_WIDTH = 7680;
const MAX_HEIGHT = 4320;
const MIN_RATIO = 0.35;
const MAX_RATIO = 2.8;
const PREFERRED_MIN_RATIO = 0.6;
const PREFERRED_MAX_RATIO = 0.95;

const text = (value) => String(value ?? '').trim();

export const DEFAULT_SHARED_COUNT = 3;
export const SHARED_COUNT_OPTIONS = Object.freeze([3, 4, 5, 7]);
const MIN_SHARED_COUNT = 1;
const MAX_SHARED_COUNT = 7;

export function normalizeSharedCount(value) {
  const n = Number(value);
  return Number.isSafeInteger(n) && n >= MIN_SHARED_COUNT && n <= MAX_SHARED_COUNT ? n : DEFAULT_SHARED_COUNT;
}

export function normalizeImageMode(value) {
  const mode = text(value);
  return VALID_MODES.has(mode) ? mode : IMAGE_MODES.AI_SUITE;
}

export async function readImagePreferences(storage) {
  if (!storage || typeof storage.get !== 'function') {
    return { mode: IMAGE_MODES.AI_SUITE, sharedCount: DEFAULT_SHARED_COUNT };
  }
  try {
    const stored = await storage.get(IMAGE_MODE_KEY);
    if (typeof stored === 'string') {
      return { mode: normalizeImageMode(stored), sharedCount: DEFAULT_SHARED_COUNT };
    }
    const customPrompt = text(stored?.customPrompt).slice(0, 260);
    const imageTemplate = normalizeImageTemplate(stored?.imageTemplate);
    return {
      mode: normalizeImageMode(stored?.mode),
      sharedCount: normalizeSharedCount(stored?.sharedCount),
      ...(imageTemplate !== DEFAULT_IMAGE_TEMPLATE ? { imageTemplate } : {}),
      ...(customPrompt ? { customPrompt } : {}),
    };
  } catch {
    return { mode: IMAGE_MODES.AI_SUITE, sharedCount: DEFAULT_SHARED_COUNT };
  }
}

export async function readImageMode(storage) {
  return (await readImagePreferences(storage)).mode;
}

export async function writeImagePreferences(storage, patch) {
  const current = await readImagePreferences(storage);
  const customPrompt = patch?.customPrompt !== undefined
    ? text(patch.customPrompt).slice(0, 260)
    : text(current.customPrompt).slice(0, 260);
  const imageTemplate = patch?.imageTemplate !== undefined
    ? normalizeImageTemplate(patch.imageTemplate)
    : normalizeImageTemplate(current.imageTemplate);
  const next = {
    mode: patch?.mode !== undefined ? normalizeImageMode(patch.mode) : current.mode,
    sharedCount: patch?.sharedCount !== undefined ? normalizeSharedCount(patch.sharedCount) : current.sharedCount,
    ...(imageTemplate !== DEFAULT_IMAGE_TEMPLATE ? { imageTemplate } : {}),
    ...(customPrompt ? { customPrompt } : {}),
  };
  await storage.set(IMAGE_MODE_KEY, { ...next, savedAt: Date.now() });
  return next;
}

export async function writeImageMode(storage, mode) {
  return (await writeImagePreferences(storage, { mode })).mode;
}

function httpsUrlOf(value) {
  try {
    const url = new URL(text(value));
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : '';
  } catch {
    return '';
  }
}

/**
 * 评估单张候选图是否适合进入 Ozon 翻译/展示队列。
 * candidate 可以是 URL 字符串或 { url, width, height }。
 * 返回 { ok, url, preferred, reason }。
 */
export function assessCandidateImage(candidate) {
  const url = httpsUrlOf(typeof candidate === 'string' ? candidate : candidate?.url);
  if (!url) return { ok: false, url: '', preferred: false, reason: '不是 https 图片地址' };
  if (BAD_URL.test(url)) return { ok: false, url, preferred: false, reason: '界面图标或动图，不适合作为商品图' };
  const width = Number(typeof candidate === 'object' ? candidate?.width : 0);
  const height = Number(typeof candidate === 'object' ? candidate?.height : 0);
  if (Number.isFinite(width) && width > 0 && Number.isFinite(height) && height > 0) {
    if (width < MIN_SIDE || height < MIN_SIDE) {
      return { ok: false, url, preferred: false, reason: `分辨率 ${width}×${height} 低于 Ozon 200×200 下限` };
    }
    if (width > MAX_WIDTH || height > MAX_HEIGHT) {
      return { ok: false, url, preferred: false, reason: `分辨率 ${width}×${height} 超出 Ozon 上限` };
    }
    const ratio = width / height;
    if (ratio < MIN_RATIO || ratio > MAX_RATIO) {
      return { ok: false, url, preferred: false, reason: `宽高比 ${ratio.toFixed(2)} 过于极端（多为横幅/长拼图）` };
    }
    const preferred = ratio >= PREFERRED_MIN_RATIO && ratio <= PREFERRED_MAX_RATIO;
    return { ok: true, url, preferred, reason: '' };
  }
  return { ok: true, url, preferred: false, reason: '' };
}

/**
 * 去重并预过滤候选图：接近 3:4 竖版的排在前面，其余合格图保持原始采集顺序，最多取 limit 张。
 */
export function filterCandidateImages(candidates, { limit = 6 } = {}) {
  const seen = new Set();
  const preferred = [];
  const regular = [];
  for (const item of Array.isArray(candidates) ? candidates : []) {
    const judged = assessCandidateImage(item);
    if (!judged.ok || seen.has(judged.url)) continue;
    seen.add(judged.url);
    if (judged.preferred) preferred.push(judged.url);
    else regular.push(judged.url);
  }
  const cap = Number.isSafeInteger(limit) && limit > 0 ? limit : 6;
  return [...preferred, ...regular].slice(0, cap);
}

/** 从采集结果里取出主图与详情图（https、去重）。 */
export function sourceImagesOf(collected, { includeMain = false } = {}) {
  const gallery = collected?.product?.global_data?.media_gallery || {};
  const list = [
    ...(includeMain && Array.isArray(gallery.main_images) ? gallery.main_images : []),
    ...(Array.isArray(gallery.detail_images) ? gallery.detail_images : []),
  ];
  return filterCandidateImages(list, { limit: 40 });
}
