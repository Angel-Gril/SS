// 按款式拆卡（方案第 3 节 style-split.js）。规则从旧面板 pages/donor/direct-lane-panel.js 的 styleOf、styleSegments、
// buildSplitPlans 和 runSplitPublish 里属于规则的部分搬来，不搬面板里的输入框、等待和全局变量：
//   - 款式名是规格名「颜色 / 尺码」的第一段（1688 常把几十个款式放在「颜色」这一维），按采集顺序去重；
//   - 一张卡一个款式，卡号 = 货号前缀 + 款式序号（序号跟款式在采集里的顺序走，前缀 A → A1…A55）；
//   - 一张卡只有一个货号时，货号就是卡号本身，不带 -S、-1 这类后缀；
//   - 合并卡片的属性（8292「合并至一张卡片」/ 型号）按卡号填，每张卡取不同的值，Ozon 不会把它们并成一张。
// 和旧面板不同：旧面板拆不拆由人勾「按款式拆卡」，这里按规则判断（splitDecision），理由写进产出给人看。
// 「SKU 上限」「只做款式」「更新已存在卡」这几个面板选项没有搬。
import { skuLabelOf } from './attribute-plan.js';

const COLOUR_ID = 10096;
const COLOUR_NAME_ID = 10097;
const SIZE_ID = 4295;
const PACK_COUNT_ID = 8513;
const TOTAL_COUNT_ID = 22126;
const UNIT_COUNT_ID = 11051;
const VARIANT_AXES = new Set([COLOUR_ID, COLOUR_NAME_ID, SIZE_ID, PACK_COUNT_ID, TOTAL_COUNT_ID, UNIT_COUNT_ID]);

export const styleOf = (sku) => skuLabelOf(sku).split('/')[0].trim();

/** 按款式名去重后的款式列表，保持采集顺序。 */
export function styleSegments(skus) {
  const out = [];
  for (const sku of Array.isArray(skus) ? skus : []) {
    const segment = styleOf(sku);
    if (segment && !out.includes(segment)) out.push(segment);
  }
  return out;
}

// 一个 SKU 在 Ozon 上用来区分变体的取值：颜色和尺码里已经对上字典的那几行
function variantSignature(rows, skuKey) {
  return rows
    .filter((row) => row.skuKey === skuKey && VARIANT_AXES.has(row.attributeId) && !row.unresolved)
    .map((row) => `${row.attributeId}=${String(row.dictionaryValueIds[0] || row.value).trim()}`)
    .sort()
    .join('|');
}

/**
 * 要不要按款式拆卡。两个以上款式，并且下面任一条成立时拆：
 *   - 类目不能把多个 SKU 合成一张卡（第 5 阶段记下的 VARIANT_UNSUPPORTED）；
 *   - 两个不同款式的颜色、尺码完全相同（款式名不是颜色词时颜色都落到同一个兜底值），一起发 Ozon 只会报重复变体。
 * skus 是参与规划的 SKU，rows、blockers 是第 5 阶段的属性行和阻断项。返回 { enabled, reason }。
 */
export function splitDecision({ skus, rows, blockers }) {
  const segments = styleSegments(skus);
  if (segments.length < 2) return { enabled: false, reason: '' };
  if ((blockers || []).some((one) => one.code === 'VARIANT_UNSUPPORTED')) {
    return { enabled: true, reason: `类目不能把多个 SKU 合成一张卡，${segments.length} 个款式各上一张卡` };
  }
  const styleBySignature = new Map();
  for (const sku of skus) {
    const signature = variantSignature(rows, String(sku.key));
    const style = styleOf(sku);
    const other = styleBySignature.get(signature);
    if (other !== undefined && other !== style) {
      return {
        enabled: true,
        reason: `款式「${other.slice(0, 40)}」和「${style.slice(0, 40)}」的颜色、尺码完全相同，Ozon 会当成同一个变体；${segments.length} 个款式各上一张卡`,
      };
    }
    styleBySignature.set(signature, style);
  }
  return { enabled: false, reason: '' };
}

/** 一个款式一张卡：[{ segment, cardBase, skuKeys }]，卡号 = offerBase + 款式序号。 */
export function splitCards({ skus, offerBase }) {
  const base = String(offerBase || '').trim();
  if (!base) throw new Error('拆卡需要货号前缀');
  return styleSegments(skus).map((segment, index) => ({
    segment,
    cardBase: base + String(index + 1),
    skuKeys: skus.filter((sku) => styleOf(sku) === segment).map((sku) => String(sku.key)),
  }));
}

/** 单货号的卡：货号就是卡号。items 是这张卡的上架条目（direct-lane.js 的 planDirectItems），原地改。 */
export function useCardBaseAsOffer(items, cardBase) {
  if (items.length === 1) items[0].offerId = cardBase;
  return items;
}
