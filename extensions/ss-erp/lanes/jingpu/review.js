// 第 7 阶段「审核」（方案第 2 节「先审核再上传」）。run 把前面各阶段的产出拼成上架草稿给人看（页面上是编辑表，
// review-view.js），人改价格、包装、标题，勾掉不上传的货号后确认；accept 校验后产出交给第 8 阶段上传的条目。
//   - 每个货号一条，由 shared/publish/direct-lane.js 的 planDirectItems 拼（属性分产品级和 SKU 级、字典值带文本、
//     尺寸平铺、颜色尺码相同的 SKU 只留一个）；拆卡时一张卡一组，单货号的卡货号就是卡号（style-split.js）；
//   - 价格照旧面板的默认：进价 × 3.0，折扣前价格 = 售价 × 1.5（真实上架记录里裙子 32 → 96、袜子 19 → 57 就是这个倍率）；
//     包装默认 250 克、200 × 40 × 300 毫米，库存默认 10，都可以在表里改；
//   - 已经在 Ozon 上的货号（按货号查商品信息）和台账里记着上架成功的货号默认不上传，通道不更新已有商品；
//     旧面板用别的前缀上架过这个货源时整个审核拦下（ledger.js）；
//   - 上传前硬校验（方案第 10 节第 3 条第 1 项）：图片只能是生成图或翻译图、多个颜色的首图各不相同（variant-images.js）；
//     P4a 起第 6a、6b 阶段的产出里只有转存到 ERP 图床后的地址，所以这里认的也只是转存过的图；
//     价格按货号逐条设、必须大于 0；必填属性、标题、重量和尺寸不能缺；
//   - 第 6b 阶段翻译好的详情图排在生成的共用图后面，每张卡都带（translate.js）；
//   - 标题、描述用的是 AI 还是规则（第 5 阶段的 textNotes，copy-ai.js）排在 notes 最前面给人看，接着是图片翻译的说明。
// 和旧面板不同：字典里对不上的属性行不发（旧面板会把对不上字典的原文一起发出去），对不上的属性写进 notes 给人看；
// 货号后缀按规格名取（旧面板查重用的 offerIdFor 规则），因为 planDirectItems 从 SKU 标识取后缀，通道的 SKU 标识是 adapter 的编码串。
import {
  assessJingpuRiskNote,
  buildOzonRichContentV03,
  buildOzonSizeChartJson,
  buildOzonVideoAttributes,
  findOzonRichContentField,
  findOzonSizeChartField,
  isOfficialOzonTempVideoUrl,
  pickPrimarySourceVideoUrl,
} from '../../shared/ozon/content-rating.js';
import { defaultPackagingFor, resolvePackagingFor } from '../../shared/ozon/packaging-rules.js';
import { pickUsableWarehouse } from '../../shared/ozon/publish-flow.js';
import { offerIdFor, planDirectItems } from '../../shared/publish/direct-lane.js';
import { skuLabelOf } from './attribute-plan.js';
import { createLedger, legacyConflict } from './ledger.js';
import { DEFAULT_PRICING, computePrice, estimateNetProfit, isLowPriceDiscountTooSmall, readPricing } from './pricing.js';
import { activeStoreOf, readStoreState, rememberStoreDefaults } from './stores.js';
import { useCardBaseAsOffer } from './style-split.js';
import { colourOf, imageEntries, imageProblems, MAX_IMAGES } from './variant-images.js';

export { defaultPackagingFor, resolvePackagingFor };
export const REVIEW_DEFAULTS = Object.freeze({
  multiplier: 3, oldPriceRatio: 1.5, weightG: 250, widthMm: 200, heightMm: 40, depthMm: 300, stock: 10,
});
const MARKING_ATTR_IDS = new Set([23536, 22232]);
const MARKING_ATTR_NAME = /标记代码|маркиров|тн\s*вэд/iu;
const MAX_PRICE = 10000000;
const MAX_SIZE = 1000000;
const MAX_STOCK = 100000;
const MAX_TITLE = 200;
const LISTED = 8;
const MERGE_ATTR_IDS = [8292, 9048];

function mergeValueOf(item, attrId) {
  const attr = (item?.attributes || []).find((one) => Number(one?.id) === attrId);
  return text(attr?.values?.[0]?.value);
}

/** 未拆卡的多 SKU 卡片，若类目支持 8292/9048 合并属性，则同卡所有货号必须共享同一非空合并值，否则 Ozon 会建成多张独立单品卡。 */
export function mergeProblems(cards, fields = []) {
  const schemaIds = MERGE_ATTR_IDS.filter((id) => (fields || []).some((f) => Number(f?.attributeId ?? f?.id) === id));
  if (!schemaIds.length) return [];
  const problems = [];
  for (const card of cards || []) {
    const items = card?.items || [];
    if (items.length <= 1) continue;
    const validAttr = schemaIds.some((id) => {
      const vals = items.map((item) => mergeValueOf(item, id));
      return vals.every(Boolean) && new Set(vals).size === 1;
    });
    if (!validAttr) {
      problems.push(`卡片 ${card.cardBase} 共 ${items.length} 个变体缺少一致的合并属性（${schemaIds.join('/')}），直接上传会被 Ozon 拆成独立单品卡`);
    }
  }
  return problems;
}

/** 是否满足「无异常自动上架」条件：无冲突、仓库有效、所有勾选新货号无缺项、无未解析属性、多变体合并属性完整。 */
export function canAutoAcceptReview(prepared) {
  if (!prepared?.cards?.length || prepared.conflict) return false;
  if (prepared.stock > 0 && !prepared.warehouses?.some((w) => w.id === prepared.warehouseId)) return false;
  if ((prepared.notes || []).some((n) => /字典里对不上|冲突|失败/u.test(String(n || '')))) return false;
  const activeCards = prepared.cards
    .map((card) => ({ ...card, items: (card.items || []).filter((item) => item.upload && item.state === 'new') }))
    .filter((card) => card.items.length);
  if (!activeCards.length) return false;
  if (mergeProblems(activeCards, prepared.fields).length) return false;
  for (const card of activeCards) {
    for (const item of card.items) {
      if (!(Number(item.price) > 0) || item.missingRequired?.length || !item.images?.length) return false;
      if (isLowPriceDiscountTooSmall(item.price, item.oldPrice)) return false;
      const title = text(item.name);
      if (title.length < 3 || title.length > MAX_TITLE) return false;
    }
  }
  return true;
}

const text = (value) => String(value ?? '').trim();
const listOf = (lines) => lines.slice(0, LISTED).join('；') + (lines.length > LISTED ? ` 等 ${lines.length} 项` : '');
const money = (value) => Math.round(value * 100) / 100;
const httpsUrls = (list) => list.map(text).filter((url) => /^https:\/\//u.test(url));
const textsOf = (list) => (Array.isArray(list) ? list : []).map(text).filter(Boolean);
// 第 6b 阶段的产出里翻译好的图（没翻译、跳过时为空）
const translatedOf = (translate) => httpsUrls((Array.isArray(translate?.images) ? translate.images : []).map((image) => image?.url));

/** 按当前定价策略（固定倍率或利润反算模板）换算售价与划线原价。 */
export function priceFor(cost, pricing = DEFAULT_PRICING, packaging = null) {
  return computePrice(cost, pricing, packaging);
}

// 规格名 → 货号：基础货号 + 尺码后缀，撞号时依次加 -2、-3（旧面板 buildPlan 里查重用的规则）
function offerIdsFor(base, skus) {
  const used = new Map();
  return new Map(skus.map((sku, index) => {
    const id = offerIdFor(base, skuLabelOf(sku), index);
    const count = (used.get(id) || 0) + 1;
    used.set(id, count);
    return [String(sku.key), count === 1 ? id : `${id}-${count}`];
  }));
}

function cardsOf(copy) {
  if (copy.split?.enabled) return copy.split.cards;
  const { title, description, rows, skuKeys, unresolved } = copy;
  return [{ segment: '', cardBase: null, skuKeys, title, description, rows, unresolved }];
}

/**
 * 拼审核草稿（不发请求）。outputs 是各阶段的产出；offerBase 是货号前缀；existing 是已经在 Ozon 上的货号；
 * ledger 是 ledger.js 读出的台账；warehouses 是 Ozon 仓库列表。
 */
export function prepareReview({
  outputs, offerBase, existing = new Set(), ledger = { offers: {}, legacy: null }, warehouses = [], pricing = DEFAULT_PRICING, storeDefaults = null, uploadedVideo = null,
}) {
  const { copy, category, images, translate } = outputs;
  if (!copy?.skuKeys?.length) throw new Error('还没有文案和属性');
  const translated = translatedOf(translate);
  if (!images?.slots?.length && !translated.length) throw new Error('还没有生成图或翻译图');
  const skuByKey = new Map((outputs.sku?.skus || []).map((sku) => [String(sku.key), sku]));
  const split = Boolean(copy.split?.enabled);
  const notes = [...textsOf(copy.textNotes), ...textsOf(translate?.notes)];
  let usedRealPackaging = false;
  let usedVisionPackaging = false;
  let extremeWeightIgnored = null;
  let firstProfitSummary = null;
  let negativeProfitCount = 0;
  let worstProfitCny = Infinity;
  let worstProfitPrice = 0;
  const cards = cardsOf(copy).map((card) => {
    const cardBase = card.cardBase || offerBase;
    const skus = card.skuKeys.map((key) => skuByKey.get(key)).filter(Boolean);
    const packagingRows = skus.map((sku) => {
      const resolved = resolvePackagingFor({ sku, collected: outputs.collect, category, vision: outputs.vision });
      if (resolved.source === 'vision') usedVisionPackaging = true;
      else if (resolved.source !== 'default') usedRealPackaging = true;
      if (resolved.ignoredExtremeWeight && !extremeWeightIgnored) extremeWeightIgnored = resolved.ignoredExtremeWeight;
      return { skuKey: String(sku.key), ...resolved.packaging };
    });
    const packByKey = new Map(packagingRows.map((p) => [p.skuKey, p]));
    const pricingRows = skus.map((sku) => {
      const pack = packByKey.get(String(sku.key)) || null;
      const calc = priceFor(sku.priceCny, pricing, pack);
      if (calc?.profitEstimate && !firstProfitSummary) {
        firstProfitSummary = { price: calc.price, ...calc.profitEstimate };
      } else if (calc && pricing?.mode !== 'profit_template') {
        const est = estimateNetProfit({
          costCny: sku.priceCny,
          sellPriceCny: calc.price,
          weightG: pack?.weightG,
          widthMm: pack?.widthMm,
          heightMm: pack?.heightMm,
          depthMm: pack?.depthMm,
          commissionRate: pricing?.commissionRate,
          domesticFeeCny: pricing?.domesticFeeCny,
          otherRate: pricing?.otherRate,
          vatRate: pricing?.vatRate,
          preferredMode: pricing?.preferredMode,
        });
        if (est.grossProfitCny < 0) {
          negativeProfitCount += 1;
          if (est.grossProfitCny < worstProfitCny) {
            worstProfitCny = est.grossProfitCny;
            worstProfitPrice = calc.price;
          }
        }
      }
      return { skuKey: String(sku.key), price: calc?.price, oldPrice: calc?.oldPrice, currencyCode: 'CNY', vat: '0' };
    });
    const plan = planDirectItems({
      editor: {
        category: { categoryId: category.categoryId, typeId: category.typeId },
        selectedSkuKeys: card.skuKeys,
        copy: { titleRu: card.title, descriptionRu: card.description },
        pricing: { items: pricingRows },
        packaging: packagingRows,
      },
      workspace: { fields: copy.fields, values: card.rows.filter((row) => !row.unresolved) },
      offerBase: cardBase,
      images: imageEntries({ skuKeys: card.skuKeys, images, translated }),
      defaults: { currency: 'CNY', vat: '0' },
    });
    const ids = offerIdsFor(cardBase, skus);
    for (const item of plan.items) item.offerId = ids.get(String(item.skuKey));
    if (split) useCardBaseAsOffer(plan.items, cardBase);
    for (const note of plan.notes) {
      if (typeof note === 'object') notes.push(`${skuLabelOf(skuByKey.get(String(note.scope))) || note.scope}：${note.detail}`);
    }
    for (const one of card.unresolved || []) notes.push(`${cardBase}：属性「${one.name || one.attributeId}」字典里对不上，没有发`);
    const richField = findOzonRichContentField(copy.fields);
    const sizeChartField = findOzonSizeChartField(copy.fields);
    const sizeChartJson = sizeChartField ? buildOzonSizeChartJson({ skus, rows: card.rows }) : '';
    const officialVideoUrl = uploadedVideo && isOfficialOzonTempVideoUrl(uploadedVideo.url) ? uploadedVideo.url : '';
    const videoAttrs = officialVideoUrl
      ? buildOzonVideoAttributes({ fields: copy.fields, videoUrl: officialVideoUrl, videoTitle: uploadedVideo.filename || `${cardBase}.mp4` })
      : [];
    const items = plan.items.map((item) => {
      const sku = skuByKey.get(String(item.skuKey));
      const state = ledger.offers[item.offerId] ? 'done' : (existing.has(item.offerId) ? 'exists' : 'new');
      const attrs = [...item.attributes];
      if (richField) {
        const richId = Number(richField.attributeId ?? richField.id);
        if (richId > 0 && !attrs.some((a) => Number(a.id) === richId)) {
          const richJson = buildOzonRichContentV03({
            description: item.description || card.description,
            images: item.images,
            videoUrl: officialVideoUrl,
          });
          if (richJson) attrs.push({ id: richId, values: [{ value: richJson }] });
        }
      }
      if (sizeChartField && sizeChartJson) {
        const scId = Number(sizeChartField.attributeId ?? sizeChartField.id);
        if (scId > 0 && !attrs.some((a) => Number(a.id) === scId)) {
          attrs.push({ id: scId, values: [{ value: sizeChartJson }] });
        }
      }
      for (const vAttr of videoAttrs) {
        if (!attrs.some((a) => Number(a.id) === Number(vAttr.id))) attrs.push(vAttr);
      }
      return {
        offerId: item.offerId, skuKey: String(item.skuKey), label: skuLabelOf(sku), colour: colourOf(sku, card.rows),
        costCny: sku.priceCny, price: item.price, oldPrice: item.oldPrice, weight: item.weight,
        width: item.dimensions.width, height: item.dimensions.height, depth: item.dimensions.depth,
        name: item.name, description: item.description, categoryId: item.categoryId, typeId: item.typeId,
        currency: item.currency, vat: item.vat, images: item.images, attributes: attrs,
        missingRequired: item.missingRequired, state, upload: state === 'new',
      };
    });
    return { cardBase, segment: card.segment, items };
  });
  const riskWarning = assessJingpuRiskNote(`${text(outputs.collect?.product?.global_data?.product_name)} ${text(copy.title)}`);
  if (riskWarning) notes.unshift(riskWarning);
  if (firstProfitSummary) {
    notes.push(`利润定价模板（佣金 ${pricing.commissionRate}% / 目标毛利 ${pricing.targetMarginRate}% / 保底 ¥${pricing.minProfitCny}）：首货号售价 ¥${firstProfitSummary.price.toFixed(2)}，跨境运费约 ¥${firstProfitSummary.crossBorderFeeCny.toFixed(2)}，预估毛利 ¥${firstProfitSummary.grossProfitCny.toFixed(2)}（${firstProfitSummary.grossMarginRate}%，${firstProfitSummary.channelName}）`);
  } else if (negativeProfitCount > 0) {
    notes.unshift(`亏损预警：按当前固定倍率定价，有 ${negativeProfitCount} 个货号预估单件毛利为负（最低 ¥${worstProfitCny.toFixed(2)}，售价 ¥${worstProfitPrice.toFixed(2)} 未覆盖进价+跨境运费+佣金），建议在「设置 → 定价」切换为「利润反算模板」或调高售价`);
  }
  if (uploadedVideo?.ok && isOfficialOzonTempVideoUrl(uploadedVideo.url)) {
    notes.push('已自动转存货源主视频至 Ozon 官方视频中心（将随商品写入视频属性 21841 与富内容播放器）');
  } else if (uploadedVideo?.skippedReason) {
    notes.push(`检测到货源主视频，本次跳过视频上传（${uploadedVideo.skippedReason}），不影响图片与商品正常上架`);
  }
  if (usedRealPackaging) notes.push('包装毛重/尺寸已优先采用 1688 页面实采数据，提交前可按单件实际包装核对');
  if (usedVisionPackaging) notes.push('包装毛重/尺寸已采用视觉模型估算值，提交前可按单件实际包装微调');
  if (extremeWeightIgnored) notes.push(`1688 页面采集到超重包装 ${extremeWeightIgnored}g（疑似整箱批发重），已自动回退为类目默认单件包装，请核对`);
  if ((copy.fields || []).some((f) => MARKING_ATTR_IDS.has(Number(f?.attributeId ?? f?.id)) || MARKING_ATTR_NAME.test(String(f?.name || '')))) {
    notes.push('提示：该类目支持俄罗斯诚实标签（Честный ЗНАК / ТН ВЭД）；跨境直发无需强填标记代码，若后续走俄罗斯本土仓（FBO/FBS）发货请按平台规则准备标码');
  }
  const usable = pickUsableWarehouse(warehouses);
  const usableList = usable.usable.map((one) => ({ id: Number(one.warehouse_id), name: text(one.name) }));
  const rememberedWh = Number(storeDefaults?.warehouseId);
  const warehouseId = usableList.some((w) => w.id === rememberedWh) ? rememberedWh : (Number(usable.warehouse?.warehouse_id) || null);
  const rememberedStock = Number(storeDefaults?.stock);
  const stock = Number.isSafeInteger(rememberedStock) && rememberedStock >= 0 && rememberedStock <= MAX_STOCK ? rememberedStock : REVIEW_DEFAULTS.stock;
  return {
    offerBase, split: { enabled: split, reason: text(copy.split?.reason) }, category,
    fields: (copy.fields || []).map(({ attributeId, name, required }) => ({ attributeId, name, required })),
    conflict: legacyConflict({ legacy: ledger.legacy, offerBase, split }),
    cards, notes, warehouses: usableList, warehouseId, stock,
  };
}

// 人填的数：大于 0、不超过上限，否则返回 null
function positive(value, max, digits) {
  const number = Number(value);
  if (!Number.isFinite(number) || number <= 0 || number > max) return null;
  return digits ? Number(number.toFixed(digits)) : Math.round(number);
}

function checkedItem(item, edit) {
  const problems = [];
  const price = positive(edit.price, MAX_PRICE, 2);
  const oldPriceText = text(edit.oldPrice);
  const oldPrice = oldPriceText ? positive(oldPriceText, MAX_PRICE, 2) : null;
  const weight = positive(edit.weight, MAX_SIZE, 0);
  const dimensions = { height: positive(edit.height, MAX_SIZE, 0), depth: positive(edit.depth, MAX_SIZE, 0), width: positive(edit.width, MAX_SIZE, 0) };
  const name = text(edit.name);
  if (price === null) problems.push('售价要大于 0');
  if (oldPriceText && (oldPrice === null || oldPrice < price)) problems.push('折扣前价格不能低于售价');
  if (oldPrice !== null && price !== null && isLowPriceDiscountTooSmall(price, oldPrice)) {
    problems.push('售价 ≤ 25 元时折扣前价格需比售价高出 2 元以上（否则 Ozon 会拒审），或留空不填原价');
  }
  if (weight === null) problems.push('毛重要大于 0');
  if (Object.values(dimensions).includes(null)) problems.push('包装长宽高都要大于 0');
  if (name.length < 3 || name.length > MAX_TITLE) problems.push(`标题要 3～${MAX_TITLE} 个字`);
  if (item.missingRequired.length) problems.push(`缺必填属性 ${item.missingRequired.map((one) => one.name || one.id).join('、')}`);
  const images = Array.isArray(edit.images) ? edit.images.map(text).filter(Boolean).slice(0, MAX_IMAGES) : item.images;
  const upload = {
    offerId: item.offerId, name, description: item.description, categoryId: item.categoryId, typeId: item.typeId,
    price: price?.toFixed(2) ?? null, oldPrice: oldPrice ? oldPrice.toFixed(2) : null, currency: item.currency, vat: item.vat,
    weight, dimensions, images, attributes: item.attributes,
  };
  return { upload, problems: problems.map((one) => `${item.offerId}：${one}`) };
}

/**
 * 校验人提交的 { items: [{ offerId, upload, price, oldPrice, weight, width, height, depth, name }], stock, warehouseId }。
 * allowedImages 是生成图和翻译图的地址。返回 { offerBase, cards: [{ cardBase, segment, items }], stock: { count, warehouseId } }，
 * items 是交给 Ozon 导入的条目（旧面板 toImportItem 的形状）。
 */
export function acceptReview(value, prepared, allowedImages) {
  if (!prepared?.cards?.length) throw new Error('还没有可审核的草稿');
  if (prepared.conflict) throw new Error(prepared.conflict);
  if (!Array.isArray(value?.items)) throw new Error('确认的内容格式不对');
  const edits = new Map();
  for (const edit of value.items) {
    if (edits.has(edit?.offerId)) throw new Error(`货号重复提交：${text(edit?.offerId).slice(0, 80)}`);
    edits.set(edit?.offerId, edit);
  }
  const known = new Set(prepared.cards.flatMap((card) => card.items.map((item) => item.offerId)));
  const unknown = [...edits.keys()].filter((offerId) => !known.has(offerId));
  if (unknown.length) throw new Error(`确认的货号对不上草稿：${text(unknown[0]).slice(0, 80)}`);
  const problems = [];
  const chosen = [];
  const rawSuffix = text(value?.offerSuffix);
  if (rawSuffix && !/^[A-Za-z0-9]{1,12}$/u.test(rawSuffix)) {
    throw new Error('货号后缀格式不对：仅支持 1～12 位英文字母或数字（例如 v2）');
  }
  const effectiveOfferBase = rawSuffix ? `${prepared.offerBase}-${rawSuffix}`.slice(0, 80) : prepared.offerBase;
  const rewriteOfferId = (offerId) => (rawSuffix ? `${String(offerId || '').slice(0, 99 - rawSuffix.length)}-${rawSuffix}` : offerId);
  const mergeMode = ['merge', 'split'].includes(text(value?.mergeMode)) ? text(value.mergeMode) : 'auto';
  const mergeModelName = text(value?.mergeModelName).slice(0, 80);
  const schemaMergeId = MERGE_ATTR_IDS.find((id) => (prepared.fields || []).some((f) => Number(f?.attributeId ?? f?.id) === id)) || 8292;
  const applyMergeOverride = (uploadItem) => {
    const attrs = (uploadItem.attributes || []).map((a) => ({ ...a, values: [...(a.values || [])] }));
    if (mergeMode === 'split') {
      return { ...uploadItem, attributes: attrs.filter((a) => !MERGE_ATTR_IDS.includes(Number(a.id))) };
    }
    const desiredModel = mergeModelName || (rawSuffix ? effectiveOfferBase : '');
    if (desiredModel) {
      const rest = attrs.filter((a) => Number(a.id) !== schemaMergeId);
      rest.push({ id: schemaMergeId, values: [{ value: desiredModel }] });
      return { ...uploadItem, attributes: rest };
    }
    return { ...uploadItem, attributes: attrs };
  };
  let cards = prepared.cards.map((card) => {
    const items = [];
    for (const item of card.items) {
      const edit = edits.get(item.offerId);
      if (edit?.upload !== true) continue;
      if (item.state !== 'new' && !rawSuffix) {
        problems.push(`${item.offerId}：${item.state === 'done' ? '已经上架过' : '已经在 Ozon 上'}，通道不更新已有商品`);
        continue;
      }
      const checked = checkedItem(item, edit);
      problems.push(...checked.problems);
      const renamed = rawSuffix ? { ...checked.upload, offerId: rewriteOfferId(checked.upload.offerId) } : checked.upload;
      const finalUpload = applyMergeOverride(renamed);
      items.push(finalUpload);
      chosen.push({ ...finalUpload, colour: item.colour });
    }
    return { cardBase: rawSuffix ? rewriteOfferId(card.cardBase) : card.cardBase, segment: card.segment, items };
  }).filter((card) => card.items.length);
  if (mergeMode === 'split') {
    cards = cards.flatMap((card) => card.items.map((item) => ({ cardBase: item.offerId, segment: card.segment, items: [item] })));
  } else if (mergeMode === 'merge' && cards.length > 1) {
    const allItems = cards.flatMap((card) => card.items);
    const sharedModel = mergeModelName || effectiveOfferBase;
    cards = [{
      cardBase: effectiveOfferBase,
      segment: '',
      items: allItems.map((item) => {
        const rest = (item.attributes || []).filter((a) => Number(a.id) !== schemaMergeId);
        rest.push({ id: schemaMergeId, values: [{ value: sharedModel }] });
        return { ...item, attributes: rest };
      }),
    }];
  }
  if (!chosen.length) throw new Error('至少选一个要上传的货号');
  problems.push(...imageProblems(chosen, allowedImages));
  problems.push(...mergeProblems(cards, prepared.fields));
  const count = Number(value.stock);
  if (!Number.isSafeInteger(count) || count < 0 || count > MAX_STOCK) problems.push(`库存要是 0～${MAX_STOCK} 的整数`);
  const warehouseId = Number(value.warehouseId) || null;
  if (count > 0 && !prepared.warehouses.some((one) => one.id === warehouseId)) problems.push('要设库存就得选一个仓库');
  if (problems.length) throw new Error(`还不能上传：${listOf(problems)}`);
  return { offerBase: effectiveOfferBase, cards, stock: { count, warehouseId: count > 0 ? warehouseId : null } };
}

/** 第 6a、6b 阶段的产出里能上传的图：生成图和翻译图（都是转存到 ERP 图床后的地址）。 */
export function allowedImagesOf(outputs) {
  return new Set([...httpsUrls((outputs.images?.slots || []).map((slot) => slot.url)), ...translatedOf(outputs.translate)]);
}

const warehouseList = (result) => (Array.isArray(result?.warehouses) ? result.warehouses : Array.isArray(result?.result) ? result.result : []);

/** send 见 messages.js，storage 见 run-store.js。货号前缀用来源商品号。 */
export function createReviewStage({ send, storage }) {
  if (typeof send !== 'function' || !storage) throw new TypeError('createReviewStage 需要 send 和 storage');
  const ledger = createLedger({ storage });
  return Object.freeze({
    run: async (ctx) => {
      const offerBase = ctx.productId;
      const pricing = await readPricing(storage);
      const draft = prepareReview({ outputs: ctx.outputs, offerBase, pricing });
      const offers = draft.cards.flatMap((card) => card.items.map((item) => item.offerId));
      const products = await send('ss-erp:direct-publish-step', { action: 'products', offers });
      const warehouses = warehouseList(await send('ss-erp:direct-ozon-post', { path: '/v2/warehouse/list', body: {} }));
      const activeStore = activeStoreOf(await readStoreState(storage));
      const storeDefaults = activeStore ? { stock: activeStore.defaultStock, warehouseId: activeStore.defaultWarehouseId } : null;
      // M38：若货源采到主视频（1688/淘宝/天猫/拼多多 .mp4），尝试经已登录卖家后台直传 Ozon 官方视频中心，失败不阻断上架
      let uploadedVideo = null;
      const sourceVideoUrl = pickPrimarySourceVideoUrl(ctx.outputs?.collect?.product);
      if (sourceVideoUrl) {
        try {
          const vRes = await send('ss-erp:direct-video-upload', {
            videoUrl: sourceVideoUrl,
            filename: `${ctx.platform || 'source'}-${ctx.productId || 'video'}.mp4`,
            companyId: String(activeStore?.clientId || '').trim(),
          });
          if (vRes && vRes.ok && isOfficialOzonTempVideoUrl(vRes.url)) {
            uploadedVideo = { ok: true, url: vRes.url, filename: vRes.filename || `${ctx.productId}.mp4` };
          } else if (vRes && vRes.reason) {
            uploadedVideo = { ok: false, skippedReason: String(vRes.reason).slice(0, 120) };
          }
        } catch (err) {
          uploadedVideo = { ok: false, skippedReason: String(err?.message || err).slice(0, 120) };
        }
      }
      return prepareReview({
        outputs: ctx.outputs, offerBase, existing: new Set(products?.ready || []),
        ledger: await ledger.read(ctx.platform, ctx.productId), warehouses, pricing, storeDefaults, uploadedVideo,
      });
    },
    accept: async (value, ctx) => {
      const accepted = acceptReview(value, ctx.prepared, allowedImagesOf(ctx.outputs));
      await rememberStoreDefaults(storage, '', { stock: accepted.stock.count, warehouseId: accepted.stock.warehouseId }).catch(() => {});
      return accepted;
    },
  });
}
