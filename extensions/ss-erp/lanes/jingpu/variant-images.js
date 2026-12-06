// 变体图的规则（方案第 3 节 variant-images.js），从旧面板 runColourHeroes、runStyleHeroes、saveStyleHero、computeImagePlan、
// buildPlan 的图片部分和 runPublish 的图片检查里属于规则的部分搬来：
//   - 封面：拆卡时每个款式一张，多个颜色时每个颜色一张，都用这一组自己在 1688 的 SKU 图做参考图（几组共用参考图时，
//     模型画出来几乎一样，Ozon 上几个颜色会共用一张首图）；只有一组时不出封面，用主图；
//   - 共用的图：主图 + 7 张共享详情图（提示词用 shared/ozon/direct-prompt-plan.js 的规则版）；拆卡时只要主图和第 1 张详情图
//     （旧面板拆卡时每张卡只带 2 张共用的图：几十张卡共用一套大图，Ozon 异步抓图会整批超时）；
//   - 每个 SKU 的图：自己那组的封面在最前，再接共用的图，最多 15 张；
//   - 上传前硬校验（方案第 4 节「上传规则」）：只能是生成图或翻译图，没翻译的 1688 原图一张都不能有；
//     两个以上颜色时，不同的首图要和颜色一样多。
// 和旧面板不同：旧面板的 SKU 首图优先用该颜色的 1688 原图，图片规则改了以后不再这样；颜色封面最多 8 张的上限没有搬
// （每个 SKU 只带自己那一张封面，颜色多了也不超过 15 张）。
import { buildDirectPromptPlan } from '../../shared/ozon/direct-prompt-plan.js';
import { styleOf } from './style-split.js';

export const MAX_IMAGES = 15;
const SHARED_GALLERY = 7;
const SPLIT_GALLERY = 1;
const MAX_REFERENCES = 3;
const COLOUR_ID = 10096;

// 旧面板 STYLE_HERO_PROMPT（拆卡时的款式封面），实测出来的写法，照抄
const STYLE_HERO_PROMPT = [
  'Studio e-commerce product photograph for an Ozon listing, aspect ratio 3:4.',
  'Show the exact product and variant visible in the supplied reference image.',
  'Preserve its visible shape, material, colours, texture, proportions, components and quantity.',
  'Do not invent accessories or substitute a different product.',
  'No added text, lettering, logo, watermark, labels or price badges.',
  'Soft even studio light, complete product view, product fills about 75% of the frame, sharp commercial retouching.',
].join(' ');

// 旧面板 runColourHeroes 的颜色封面提示词
const colourHeroPrompt = (colour) => [
  'Studio product photograph of the exact product in the reference image. Preserve the shape, material, details, and variant.',
  `Use the selected variant colour (${colour}) for the product, preserving its other details.`,
  'Full product view on a plain light background, product occupying 70-80% of the frame, no text, no watermark.',
].join(' ');

const text = (value) => String(value ?? '').trim();
const httpsUrl = (value) => (/^https:\/\//u.test(text(value)) ? text(value) : '');

/** SKU 的颜色：第 5 阶段对上字典的颜色行（俄文），没有就用规格名里的颜色。 */
export function colourOf(sku, rows) {
  const row = rows.find((one) => one.attributeId === COLOUR_ID && one.skuKey === String(sku.key) && !one.unresolved && text(one.value));
  return row ? text(row.value) : text(sku.colour);
}

/**
 * 要单独出封面的组：[{ key, label, mode, skuKeys, reference }]。mode 是 style（拆卡，按款式）或 colour（按颜色）；
 * reference 是这一组第一个带图 SKU 的 1688 图，没有时为空。只有一组时返回空数组。
 */
export function heroGroups({ skus, rows, split }) {
  const groups = new Map();
  for (const sku of skus) {
    const label = split ? styleOf(sku) : colourOf(sku, rows);
    if (!label) continue;
    const key = `${split ? 'style' : 'colour'}:${label}`;
    if (!groups.has(key)) groups.set(key, { key, label, mode: split ? 'style' : 'colour', skuKeys: [], reference: '' });
    const group = groups.get(key);
    group.skuKeys.push(String(sku.key));
    if (!group.reference) group.reference = httpsUrl(sku.image);
  }
  return groups.size >= 2 ? [...groups.values()] : [];
}

/**
 * 本商品要生成的图：每组一张封面（id 是组的 key），再加主图（main）和共享详情图（direct-prompt-plan 的 slotId）。
 * 每张是 { id, kind, group, prompt, references }，kind 是 hero、main、gallery。
 * product = { title, typeName, attributes: [{ name, value }], mainImages }。
 */
export function imageSlots({ product, groups, split, sharedCount = SHARED_GALLERY }) {
  const mainImages = (product.mainImages || []).map(httpsUrl).filter(Boolean);
  const media = mainImages.map((url, index) => ({
    refId: `img${index + 1}`, url, sourceType: index === 0 ? 'main' : 'detail', visualRole: index === 0 ? 'front' : '',
  }));
  const plan = buildDirectPromptPlan({
    product: { title: product.title, categoryName: product.typeName, attributes: product.attributes || [] }, media, skus: [],
  });
  const shared = mainImages.slice(0, MAX_REFERENCES);
  const heroes = groups.map((group) => ({
    id: group.key, kind: 'hero', group: group.key,
    prompt: group.mode === 'style' ? STYLE_HERO_PROMPT : colourHeroPrompt(group.label),
    // 款式封面只用这个款式自己的图（没有时不带参考图）；颜色封面没有自己的图时用商品主图
    references: group.reference ? [group.reference] : (group.mode === 'style' ? [] : mainImages.slice(0, 2)),
  }));
  const main = { id: 'main', kind: 'main', group: null, prompt: plan.perSku[0].slots[0].prompt, references: shared };
  const galleryLimit = Number.isSafeInteger(Number(sharedCount)) && Number(sharedCount) >= 1
    ? Math.min(Number(sharedCount), SHARED_GALLERY)
    : SHARED_GALLERY;
  const gallery = plan.sharedGallery.slice(0, split ? SPLIT_GALLERY : galleryLimit)
    .map((slot) => ({ id: slot.slotId, kind: 'gallery', group: null, prompt: slot.prompt, references: shared }));
  return [...heroes, main, ...gallery];
}

/**
 * 交给 direct-lane.js 的 planDirectItems 的 images：每个 SKU 自己那组的封面（scope SKU）+ 共用的图（scope PRODUCT），
 * planDirectItems 按「SKU 图在前、共用的图在后、最多 15 张」拼。images 是第 6a 阶段的产出，translated 是翻译好的图。
 */
export function imageEntries({ skuKeys, images, translated = [] }) {
  const slots = images?.slots || [];
  const heroBySku = new Map();
  for (const group of images?.groups || []) {
    const url = slots.find((slot) => slot.id === group.key)?.url;
    if (url) for (const skuKey of group.skuKeys) heroBySku.set(skuKey, url);
  }
  const shared = slots.filter((slot) => slot.kind !== 'hero').map((slot) => slot.url).concat(translated);
  return [
    ...skuKeys.filter((skuKey) => heroBySku.has(skuKey)).map((skuKey) => ({ scope: 'SKU', skuKey, url: heroBySku.get(skuKey) })),
    ...shared.filter(Boolean).map((url) => ({ scope: 'PRODUCT', skuKey: null, url })),
  ];
}

/**
 * 上传前的图片硬校验。items = [{ offerId, images, colour }]，allowed 是生成图和翻译图的地址。返回问题列表，空数组表示通过。
 */
export function imageProblems(items, allowed) {
  const problems = [];
  for (const item of items) {
    if (!item.images.length) problems.push(`${item.offerId}：没有图片`);
    const foreign = item.images.filter((url) => !allowed.has(url));
    if (foreign.length) problems.push(`${item.offerId}：有 ${foreign.length} 张不是生成图或翻译图（没翻译的 1688 原图不能上传）`);
  }
  const colours = new Set(items.map((item) => item.colour).filter(Boolean));
  const firsts = new Set(items.map((item) => item.images[0]).filter(Boolean));
  if (colours.size >= 2 && firsts.size < colours.size) {
    problems.push(`变体图没有按颜色区分：${colours.size} 个颜色只有 ${firsts.size} 张不同的首图`);
  }
  return problems;
}
