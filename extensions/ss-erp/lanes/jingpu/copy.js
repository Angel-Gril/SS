// 第 5 阶段「文案和属性」（方案第 2、3 节）：读选定类目的 Ozon 属性，按 attribute-plan.js 算出每个 SKU 的属性值，
// 再按旧面板 buildPlan 的规则生成俄文标题和描述。标题、描述、属性都存在这个商品自己的状态记录里，不沿用上一个商品的。
//   - 标题用规则版（title-rules.js 的 buildRuTitle）：类目俄文名在最前，性别取已填的性别属性；
//   - 描述：AI 描述要用「设置 → 直连密钥」里的阿里云 Key，这一处还没有，所以先用旧面板没有 AI 时的兜底：
//     「标题. 类目俄文名」，在句子边界收尾、去掉链接，写进属性 4191（Ozon 只认这个属性里的描述）；
//   - 读不到类目属性或字典时这一阶段失败，下次从这一阶段重跑；字典在页面里和 chrome.storage.local 里都有缓存，重跑不会全部重读；
//   - 要不要按款式拆卡在这里定（style-split.js），拆时每张卡各规划一遍，后面的生图、审核、上传都按卡走。
// 和旧面板不同：旧面板读不到属性时固定等 3 秒再读一次，这里不等。
import { buildRuTitle } from '../../shared/ozon/title-rules.js';
import { fieldId, finishAttributes, planAttributes, uniqueByLabel } from './attribute-plan.js';
import { createDictionaries } from './dictionary-match.js';
import { splitCards, splitDecision } from './style-split.js';

export const DESCRIPTION_ID = 4191;
const MAX_TITLE = 200;
const MAX_FALLBACK_DESCRIPTION = 600;
const MAX_DESCRIPTION = 2000;
const MAX_DESCRIPTION_VALUE = 6000;
const TITLE_ATTRIBUTES = 12;
const MIN_DESCRIPTION = 20;

const text = (value) => String(value ?? '').trim();
const positiveId = (value) => (Number.isSafeInteger(Number(value)) && Number(value) > 0 ? Number(value) : 0);

/** 描述要在句子边界收尾：文本在长度上限处硬断时，退到最后一个句号、叹号或问号。 */
export function trimToSentence(value, maxLength = MAX_DESCRIPTION) {
  let out = text(value);
  if (out.length > maxLength) out = out.slice(0, maxLength);
  if (!/[.!?]$/u.test(out)) {
    const cut = Math.max(out.lastIndexOf('. '), out.lastIndexOf('! '), out.lastIndexOf('? '));
    if (cut > 80) out = out.slice(0, cut + 1);
  }
  return out.replace(/\s+/gu, ' ').trim();
}

/** Ozon 不许文本属性里有外部链接（error_external_link_in_text_attribute）。 */
export function stripLinks(value) {
  return String(value || '')
    .replace(/https?:\/\/\S+/giu, '')
    .replace(/www\.\S+/giu, '')
    .replace(/[a-z0-9-]+\.(com|cn|ru|net|org)(\/\S*)?/giu, '')
    .replace(/\s{2,}/gu, ' ')
    .trim();
}

/** 规则标题：品类名词 + 性别 + 材质 + 特征，性别取已填属性里名字是「性别 / пол」的那一行。 */
export function ruleTitle({ sourceTitle, typeName, fields, rows }) {
  const nameOf = (attributeId) => String(fields.find((field) => fieldId(field) === attributeId)?.name || '');
  const gender = rows.find((row) => /性别|пол/iu.test(nameOf(row.attributeId)));
  const { title } = buildRuTitle({
    sourceTitle,
    typeName,
    gender: text(gender?.value),
    attributes: rows.slice(0, TITLE_ATTRIBUTES).map((row) => ({ name: nameOf(row.attributeId), value: String(row.value || '') })),
  });
  return String(title || '').slice(0, MAX_TITLE);
}

/** 没有 AI 描述时的描述：「标题. 类目俄文名」。 */
export function fallbackDescription({ title, typeName }) {
  return stripLinks(trimToSentence([title, typeName].filter(Boolean).join('. ').slice(0, MAX_FALLBACK_DESCRIPTION)));
}

/**
 * fields、skus、category、dictionary 见 attribute-plan.js 的 planAttributes；category 还要带 ruName（第 3 阶段的产出）。
 * 返回第 5 阶段的产出 { title, description, rows, variant, blockers, singleCard, skuKeys, duplicateSkus, unresolved }：
 * skuKeys 是参与规划的 SKU，duplicateSkus 是规格名和前面重复、被去掉的 SKU，unresolved 是字典里对不上的属性。
 */
export async function planCopy({ fields, skus, sourceTitle, offerId, category, dictionary }) {
  const { kept, duplicates } = uniqueByLabel(skus);
  const typeName = text(category.ruName);
  const plan = await planAttributes({ fields, skus: kept, sourceTitle, offerId, category, dictionary });
  const title = ruleTitle({ sourceTitle: text(sourceTitle), typeName, fields, rows: plan.rows });
  const description = fallbackDescription({ title, typeName });
  const planned = [...plan.rows];
  const hasDescription = planned.some((row) => row.attributeId === DESCRIPTION_ID && text(row.value).length > MIN_DESCRIPTION);
  if (!hasDescription && description) {
    planned.push({ attributeId: DESCRIPTION_ID, skuKey: null, value: description.slice(0, MAX_DESCRIPTION_VALUE), dictionaryValueIds: [], unresolved: false });
  }
  const rows = await finishAttributes(planned, { fields, dictionary });
  const unresolvedIds = [...new Set(rows.filter((row) => row.unresolved).map((row) => row.attributeId))];
  return {
    title,
    description,
    rows,
    variant: plan.variant,
    blockers: plan.blockers,
    singleCard: plan.singleCard,
    skuKeys: kept.map((sku) => String(sku.key)),
    duplicateSkus: duplicates.map((sku) => String(sku.key)),
    unresolved: unresolvedIds.map((attributeId) => ({
      attributeId, name: String(fields.find((field) => fieldId(field) === attributeId)?.name || ''),
    })),
  };
}

// 后面的阶段（审核、上传）要用的属性信息：只留 direct-lane.js 的 planDirectItems 和审核表用到的几项
const FIELD_KEYS = ['attributeId', 'name', 'required', 'ownership', 'editorMode', 'dictionaryId', 'valuePolicy', 'cardinality'];
export const compactFields = (fields) => fields.map((field) => Object.fromEntries(FIELD_KEYS.map((key) => [key, field[key] ?? null])));

/**
 * planCopy 之后按 style-split.js 判断要不要按款式拆卡；要拆时每张卡按卡号（offerId + 款式序号）再规划一遍属性、标题、描述，
 * 合并卡片的属性就按卡号填（旧面板 buildSplitPlans 逐卡调 buildPlan 也是这样）。
 * 产出在 planCopy 的基础上多两项：fields（compactFields）和 split = { enabled, reason, cards }，
 * cards 每张是 { segment, cardBase, skuKeys, title, description, rows, blockers, unresolved }，不拆时为空。
 */
export async function planCopyWithSplit(input) {
  const whole = await planCopy(input);
  const kept = input.skus.filter((sku) => whole.skuKeys.includes(String(sku.key)));
  const decision = splitDecision({ skus: kept, rows: whole.rows, blockers: whole.blockers });
  const cards = [];
  if (decision.enabled) {
    for (const card of splitCards({ skus: kept, offerBase: input.offerId })) {
      const skus = kept.filter((sku) => card.skuKeys.includes(String(sku.key)));
      const planned = await planCopy({ ...input, skus, offerId: card.cardBase });
      const { title, description, rows, blockers, unresolved, skuKeys } = planned;
      cards.push({ segment: card.segment, cardBase: card.cardBase, skuKeys, title, description, rows, blockers, unresolved });
    }
  }
  return { ...whole, fields: compactFields(input.fields), split: { ...decision, cards } };
}

/** send 见 messages.js，storage 见 run-store.js。用第 1 阶段的标题、第 2 阶段的 SKU、第 3 阶段的类目。 */
export function createCopyStage({ send, storage }) {
  if (typeof send !== 'function' || !storage) throw new TypeError('createCopyStage 需要 send 和 storage');
  const { dictionaryFor } = createDictionaries({ send, storage });
  return Object.freeze({
    run: async (ctx) => {
      const category = ctx.outputs.category;
      const skus = ctx.outputs.sku?.skus;
      if (!positiveId(category?.categoryId) || !positiveId(category?.typeId)) throw new Error('还没有选定类目');
      if (!Array.isArray(skus) || !skus.length) throw new Error('还没有确认要上架的 SKU');
      const { categoryId, typeId } = category;
      const schema = await send('ss-erp:direct-ozon-attributes', { categoryId, typeId });
      const fields = Array.isArray(schema?.fields) ? schema.fields : [];
      if (!fields.length) throw new Error(`读不到类目 ${categoryId}/${typeId} 的属性（多半是 Ozon 限流），稍后从这一步重试`);
      return planCopyWithSplit({
        fields,
        skus,
        sourceTitle: ctx.outputs.collect?.product?.global_data?.product_name,
        offerId: ctx.productId,
        category,
        dictionary: async (attributeId) => (await dictionaryFor(category, attributeId)).values,
      });
    },
  });
}
