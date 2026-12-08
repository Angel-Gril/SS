// 第 2 阶段「确认 SKU」（方案第 2 节）。run 把采集到的 SKU 排成给人选的草稿，人勾选要上架的 SKU、
// 给读不到进价的 SKU 填进价，accept 校验后产出本次要上架的 SKU。勾选状态用旧工作台的 sku-upload-selection.js。
//   - 读不到进价时 adapter 给 null（不再给 "0"），这里要求勾选的 SKU 都有进价，缺的必须由人填；
//   - 库存为 0 的 SKU 默认不勾，界面上标「无货」；库存未知（null）照常勾选；
//   - 两个 SKU 标识相同时无法分开确认，直接报错，不合并；
//   - P3e 起同一处还列出 1688 详情图，勾上的由第 6b 阶段翻译成俄文（2026-12-02 用户定：确认 SKU 时一起勾，默认都不勾，
//     最多 6 张，见 translate.js）。
import {
  filterUploadEnabledDrafts, hasUploadEnabledDraft, setDraftUploadEnabled,
} from '../../pages/donor/ui/modules/sku-upload-selection.js';
import { acceptPicks, detailImagesOf } from './translate.js';

const MAX_PRICE_CNY = 100000;
const MAX_TEXT = 200;
const LISTED_IN_ERROR = 5;

const text = (value) => String(value ?? '').trim().slice(0, MAX_TEXT);

/** 进价：大于 0、不超过 10 万的数，保留两位小数；其它情况返回 null。 */
export function priceOf(value) {
  if (value === null || value === undefined || String(value).trim() === '') return null;
  const number = Number(value);
  return Number.isFinite(number) && number > 0 && number <= MAX_PRICE_CNY ? Math.round(number * 100) / 100 : null;
}

function stockOf(value) {
  return Number.isSafeInteger(value) && value >= 0 ? value : null;
}

function imageOf(value) {
  try {
    const url = new URL(String(value ?? ''));
    return url.protocol === 'https:' ? url.href : null;
  } catch {
    return null;
  }
}

function positiveInt(value) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Math.round(n) : null;
}

/** 从 1688 逐 SKU 采集结果提取包装毛重与长宽高（毫米）；全部为空时返回 undefined。 */
function packagingOf(raw) {
  if (!raw || typeof raw !== 'object') return undefined;
  const weightG = positiveInt(raw.weightG ?? raw.weight_g);
  const depthMm = positiveInt(raw.depthMm ?? raw.depth_mm ?? raw.lengthMm ?? raw.length_mm);
  const widthMm = positiveInt(raw.widthMm ?? raw.width_mm);
  const heightMm = positiveInt(raw.heightMm ?? raw.height_mm);
  if (!weightG && !depthMm && !widthMm && !heightMm) return undefined;
  return {
    ...(weightG ? { weightG } : {}),
    ...(depthMm ? { depthMm } : {}),
    ...(widthMm ? { widthMm } : {}),
    ...(heightMm ? { heightMm } : {}),
  };
}

export const skuLabel = (draft) => [draft.colour, draft.size].filter(Boolean).join(' / ') || draft.key;

/**
 * 第 1 阶段的产出 → { drafts, detailImages }。每个草稿是 { key, colour, size, sourcePriceCny, priceCny, stock, image, uploadEnabled }；
 * detailImages 是可以勾来翻译的 1688 详情图地址。
 */
export function prepareSkuDrafts(collected) {
  const rows = collected?.product?.sku_matrix;
  if (!Array.isArray(rows) || !rows.length) throw new Error('采集结果里没有 SKU');
  const seen = new Set();
  const drafts = rows.map((row, index) => {
    const key = text(row?.sku_unique_id);
    if (!key) throw new Error(`第 ${index + 1} 个 SKU 没有标识`);
    if (seen.has(key)) throw new Error(`有两个 SKU 的标识相同（${key.slice(0, 80)}），无法分开确认；请到 1688 页面核对规格后重新采集`);
    seen.add(key);
    const stock = stockOf(row.stock_quantity);
    const sourcePriceCny = priceOf(row.price?.amount);
    const packaging = packagingOf(row.packaging);
    const draft = {
      key, colour: text(row.specs?.color_name_cn), size: text(row.specs?.size_name_cn),
      sourcePriceCny, priceCny: sourcePriceCny, stock, image: imageOf(row.sku_image_url),
      ...(packaging ? { packaging } : {}),
    };
    return setDraftUploadEnabled(draft, stock !== 0);
  });
  return { drafts, detailImages: detailImagesOf(collected) };
}

function listOf(drafts) {
  const names = drafts.slice(0, LISTED_IN_ERROR).map(skuLabel).join('、');
  return drafts.length > LISTED_IN_ERROR ? `${names} 等 ${drafts.length} 个` : names;
}

/**
 * 校验人提交的 { drafts: [{ key, uploadEnabled, priceCny }], translate: [详情图地址] }（只认 prepared 里有的 key 和详情图；
 * 没提交的 SKU 算不勾，没提交 translate 算一张都不翻译）。
 * 返回 { skus: [{ key, colour, size, priceCny, priceSource, stock, image }], translate }，priceSource 是 source 或 manual。
 */
export function acceptSkuDrafts(value, prepared) {
  const known = new Map((prepared?.drafts || []).map((draft) => [draft.key, draft]));
  if (!known.size) throw new Error('还没有可确认的 SKU，请先采集');
  if (!Array.isArray(value?.drafts)) throw new Error('确认的内容格式不对');
  const seen = new Set();
  const merged = value.drafts.map((item) => {
    const base = known.get(item?.key);
    if (!base || seen.has(item.key)) throw new Error(`确认的 SKU 对不上采集结果：${String(item?.key).slice(0, 80)}`);
    seen.add(item.key);
    const priceCny = base.sourcePriceCny ?? priceOf(item.priceCny);
    return setDraftUploadEnabled({ ...base, priceCny }, item.uploadEnabled === true);
  });
  if (!hasUploadEnabledDraft(merged)) throw new Error('至少选一个 SKU');
  const selected = filterUploadEnabledDrafts(merged);
  const unpriced = selected.filter((draft) => draft.priceCny === null);
  if (unpriced.length) throw new Error(`这些 SKU 没有读到进价，请填上大于 0 的进价：${listOf(unpriced)}`);
  return {
    skus: selected.map(({ key, colour, size, priceCny, sourcePriceCny, stock, image, packaging }) => ({
      key, colour, size, priceCny, priceSource: sourcePriceCny === null ? 'manual' : 'source', stock, image,
      ...(packaging ? { packaging } : {}),
    })),
    translate: acceptPicks(value.translate, prepared.detailImages),
  };
}

/** 仅 1 个有货且已读出进价的 SKU 时直接自动确认，不打断用户（P4c，Feature A）。 */
export function canAutoConfirmSku(prepared) {
  const drafts = prepared?.drafts;
  return Array.isArray(drafts) && drafts.length === 1 && drafts[0].uploadEnabled === true && drafts[0].sourcePriceCny !== null;
}

export function createSkuStage() {
  return Object.freeze({
    run: async (ctx) => prepareSkuDrafts(ctx.outputs.collect),
    autoAccept: (prepared) => (canAutoConfirmSku(prepared) ? acceptSkuDrafts({ drafts: prepared.drafts, translate: [] }, prepared) : null),
    accept: async (value, ctx) => acceptSkuDrafts(value, ctx.prepared),
  });
}
