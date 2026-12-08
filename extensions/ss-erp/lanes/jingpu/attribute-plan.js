// 第 5 阶段「文案和属性」的属性部分（方案第 3 节）：Ozon 类目属性 + 本地规则 + 官方字典 → 每个 SKU 的属性值。
// 规则从旧面板 pages/donor/direct-lane-panel.js 的 attributesFromRules 和 buildPlan 里属于属性的部分搬来，按旧面板的顺序拆成几步：
//   1. ruleValues：shared/ozon/attribute-prefill.js 给出要填的属性和查询词，按字典选值；变体行（颜色、尺码）先占位，
//      产品级的行按 SKU 展开（直连客户端读回的属性一律标成 SKU 归属，所以实际上每一行都按 SKU 展开）；
//   2. fillMissing：规则没填上的颜色、尺码、性别，按旧面板的四段兜底依次补，再用第 4 阶段视觉报告的「属性观察」补；
//   3. pruneForVariants：类目能不能把多个 SKU 合成一张卡；只有一个取值的非必填集合属性剔除；
//   4. normaliseColours、fillDictionaryText：颜色换成俄文字典值，只有字典 ID 的行补上字典文本。
// 视觉报告（第 4 阶段的产出，跳过时为空）照旧面板用在两处：找颜色时视觉总结和标题一起看；规则和兜底都没填的属性按
// 「属性观察」查字典补上。视觉报告为空时结果和没有视觉时一样。
// 字典由调用方给：dictionary(attributeId) → 这个类目下该属性的完整字典 [{ id, value }]（dictionary-match.js，俄文）。
// 一行属性是 { attributeId, skuKey, value, dictionaryValueIds, unresolved }；skuKey 为 null 是产品级，unresolved 为真表示
// 规则想填但字典里对不上（照旧面板保留在结果里，由上传前的预检报出来）。
//
// 和旧面板不同的地方：
//   - 字典读失败时报错、这一阶段失败后续跑；旧面板把读失败当成空字典往下走，也就不会再补。
//   - 尺码兜底用 SKU 自己的尺码；旧面板取规格名「/」后的最后一段，没有尺码的 SKU 会拿颜色名去对尺码字典。
//   - 类目不能把多个 SKU 合成一张卡时不报错，记进 blockers 交给后面的阶段（拆卡在 P3）；旧面板直接报错停下。
//   - 按「属性观察」补属性时只查有字典的属性（旧面板对没有字典的属性也去读字典，读回空的，结果一样）。
import { pickDictionaryValue, planPrefill, planVariantPrefill } from '../../shared/ozon/attribute-prefill.js';
import { colorsFromText } from '../../shared/ozon/color-lexicon.js';
import { variantBlockers } from '../../shared/ozon/variant-key.js';
import { exactDictionaryValue, matchDictionaryValue } from './dictionary-match.js';
import { detectSizeProfile, manufacturerSizeOf, mapToRussianSize } from '../../shared/ozon/size-map.js';

const COLOUR_ID = 10096;
const SIZE_ID = 4295;
const MANUFACTURER_SIZE_ID = 9533;
const TYPE_ID = 8229;
const BRAND_ATTR_IDS = new Set([85, 31]);
// 8292（合并至一张卡片）与 9048（型号名称）在多变体同卡商品上所有 SKU 必须取值完全相同，
// 且 Ozon 真实类目里 8292 往往是 is_required:false；绝不能当成单值非必填属性剔除。
const MERGE_ATTR_IDS = new Set([8292, 9048]);
const DEFAULT_COLOUR = 'бежевый';
const ONE_SIZE = /均码|统一码|均一码|free\s*size|one\s*size/iu;
const ONE_SIZE_RU = 'универсальный';
const POOL_LIMIT = 200;

export const fieldId = (field) => Number(field?.attributeId || field?.id);
const skuOwned = (field) => String(field?.ownership || '').toUpperCase() === 'SKU';
// 优先认直连客户端透出的真实 isCollection；老测试夹具未提供 isCollection 时才回退 ownership:'SKU'。
const collection = (field) => (typeof field?.isCollection === 'boolean'
  ? field.isCollection
  : String(field?.ownership || '').toUpperCase() === 'SKU');
const text = (value) => String(value ?? '').trim();
const hasValue = (row) => row.dictionaryValueIds.length > 0 || text(row.value) !== '';
const dictionaryRow = (attributeId, skuKey, chosen) => ({
  attributeId, skuKey, value: String(chosen.value || ''), dictionaryValueIds: [chosen.id], unresolved: false,
});
// 自由文本 → 字典值：先按 dictionary-match 的逐级放宽，再按 attribute-prefill 的俄文词干和包含
const matchOrPick = (list, value) => matchDictionaryValue(list, value) || pickDictionaryValue(list, 'fuzzy', value, {});

/** 规则用的 SKU 规格名「颜色 / 尺码」（attribute-prefill.js 从里面认颜色词和尺码，旧面板按「/」切分）。 */
export function skuLabelOf(sku) {
  return [text(sku?.colour), text(sku?.size)].filter(Boolean).join(' / ');
}

/** 规格名相同的 SKU 只留第一个（Ozon 会把它们当成同一个变体拒掉）。返回 { kept, duplicates }。 */
export function uniqueByLabel(skus) {
  const seen = new Set();
  const kept = [];
  const duplicates = [];
  for (const sku of skus) {
    const label = skuLabelOf(sku).toLowerCase();
    if (label && seen.has(label)) duplicates.push(sku);
    else kept.push(sku);
    if (label) seen.add(label);
  }
  return { kept, duplicates };
}

async function resolveItem(item, { dictionary, category }) {
  if (item.kind === 'text') {
    return { attributeId: item.attributeId, value: String(item.value || ''), dictionaryValueIds: [], unresolved: false };
  }
  // 品牌等 7000+ 条大字典且已有实测兜底 ID（如 Нет бренда = 126745801，fullScan: false）：直接命中，省掉每品 5 次 Ozon 翻页
  if (item.fullScan === false && Number(item.fallbackValueId) > 0 && text(item.fallbackValue)) {
    return {
      attributeId: item.attributeId,
      value: text(item.fallbackValue),
      dictionaryValueIds: [Number(item.fallbackValueId)],
      unresolved: false,
    };
  }
  const list = await dictionary(item.attributeId);
  const queries = Array.isArray(item.queries) && item.queries.length ? item.queries : [item.query || ''];
  let chosen = null;
  for (const query of queries) {
    // 先按查询词预筛，筛不出来再在整份字典上选
    const needle = text(query).toLowerCase();
    const pool = needle ? list.filter((one) => String(one?.value || '').toLowerCase().includes(needle)).slice(0, POOL_LIMIT) : list;
    chosen = pickDictionaryValue(pool.length ? pool : list, item.pick, query, {
      id: item.fallbackValueId, typeId: item.attributeId === TYPE_ID ? category.typeId : undefined,
    });
    if (chosen) break;
  }
  const settled = (chosen && (Number(chosen.id) > 0 || text(chosen.value))) || item.fallbackValueId;
  return {
    attributeId: item.attributeId,
    value: chosen ? String(chosen.value || '') : String(item.fallbackValue || item.query || ''),
    dictionaryValueIds: chosen ? [chosen.id] : (item.fallbackValueId ? [item.fallbackValueId] : []),
    unresolved: !settled && queries.some(Boolean),
  };
}

/** 第 1 步：规则给出的属性行。同一属性同一 SKU 只留先来的那一行（变体行先于产品级行）。 */
export async function ruleValues({ fields, skus, sourceTitle, offerId, category, dictionary }) {
  const product = {
    title: sourceTitle, offerId, sourceProductId: offerId, typeId: category.typeId,
    skus: skus.map((sku) => ({ key: sku.key, label: skuLabelOf(sku) })), attributes: [],
  };
  const items = planPrefill(product, fields).concat(planVariantPrefill(product, fields));
  const owned = new Set(fields.filter(skuOwned).map(fieldId));
  const rows = new Map();
  const put = (row, skuKey) => {
    const key = `${row.attributeId}|${skuKey ?? ''}`;
    if (!rows.has(key)) rows.set(key, { ...row, skuKey, dictionaryValueIds: [...row.dictionaryValueIds] });
  };
  for (const item of items.filter((one) => one.skuKey != null)) put(await resolveItem(item, { dictionary, category }), String(item.skuKey));
  for (const item of items.filter((one) => one.skuKey == null)) {
    const row = await resolveItem(item, { dictionary, category });
    if (owned.has(Number(item.attributeId))) for (const sku of skus) put(row, String(sku.key));
    else put(row, null);
  }
  return [...rows.values()];
}
const findField = (fields, ...tests) => {
  for (const test of tests) {
    const hit = fields.find(test);
    if (hit) return hit;
  }
  return null;
};
const byId = (id) => (field) => fieldId(field) === id;
const hasDict = (field) => Number(field?.dictionaryId) > 0;
const SIZE_NAME = /размер|尺码|尺寸/iu;

// 2a. 规格名里一个颜色词都没有时（款式名、套装名），按标题和视觉总结里的颜色、没有就用米色，补给还没有颜色的 SKU
async function colourFromTitle(rows, { fields, skus, sourceTitle, visionText, dictionary }) {
  const field = findField(fields, (one) => byId(COLOUR_ID)(one) && hasDict(one), (one) => /颜色/iu.test(String(one.name || '')) && hasDict(one));
  if (!field) return rows;
  const id = fieldId(field);
  const chosen = matchOrPick(await dictionary(id), colorsFromText([sourceTitle, visionText].join(' '))[0] || DEFAULT_COLOUR);
  if (!chosen || skus.some((sku) => colorsFromText(skuLabelOf(sku)).length)) return rows;
  const done = new Set(rows.filter((row) => row.attributeId === id && !row.unresolved && row.skuKey).map((row) => row.skuKey));
  const kept = rows.filter((row) => !(row.attributeId === id && row.unresolved));
  return [...kept, ...skus.filter((sku) => !done.has(String(sku.key))).map((sku) => dictionaryRow(id, String(sku.key), chosen))];
}

// 2b. 尺码：按类目/性别档案清洗 1688 脏规格（体重斤数/腰围/身高/鞋码）并换算 Ozon 4295 俄码；
//     男装/牛仔裤/童装/鞋靴覆盖通用女装默认换算，同时在类目含 9533（制造商尺码）时同步补齐干净原尺码（均码不填 9533）。
const PROFILE_OVERRIDE = new Set(['men_apparel', 'jeans', 'children_apparel', 'shoes']);

async function sizeFromSku(rows, { fields, skus, sourceTitle, category, dictionary }) {
  let out = rows;
  const profile = detectSizeProfile({ sourceTitle, category });
  const field = findField(fields, (one) => byId(SIZE_ID)(one) && hasDict(one),
    (one) => one.required && SIZE_NAME.test(String(one.name || '')) && skuOwned(one) && hasDict(one),
    (one) => SIZE_NAME.test(String(one.name || '')) && skuOwned(one) && hasDict(one));
  if (field) {
    const id = fieldId(field);
    const resolvedKeys = new Set(out.filter((r) => r.attributeId === id && r.skuKey && !r.unresolved && hasValue(r)).map((r) => String(r.skuKey)));
    const overrideAll = id === SIZE_ID && PROFILE_OVERRIDE.has(profile);
    const missingAny = skus.some((sku) => text(sku.size) && !resolvedKeys.has(String(sku.key)));
    if (overrideAll || missingAny) {
      const list = await dictionary(id);
      if (list.length) {
        const replaced = new Map();
        for (const sku of skus) {
          const size = text(sku.size);
          const key = String(sku.key);
          if (!size || (!overrideAll && resolvedKeys.has(key))) continue;
          const mapped = mapToRussianSize(size, profile) || (ONE_SIZE.test(size) ? ONE_SIZE_RU : size);
          const chosen = matchDictionaryValue(list, mapped);
          if (chosen) replaced.set(key, dictionaryRow(id, key, chosen));
        }
        if (replaced.size) {
          out = overrideAll
            ? [...out.filter((r) => !(r.attributeId === id && r.skuKey && replaced.has(String(r.skuKey)))), ...replaced.values()]
            : [...out, ...replaced.values()];
        }
      }
    }
  }
  const mfrField = fields.find(byId(MANUFACTURER_SIZE_ID));
  if (mfrField && !out.some((r) => r.attributeId === MANUFACTURER_SIZE_ID && !r.unresolved && hasValue(r))) {
    const mfrList = hasDict(mfrField) ? await dictionary(MANUFACTURER_SIZE_ID) : null;
    const added = [];
    for (const sku of skus) {
      const mfr = manufacturerSizeOf(sku.size);
      if (!mfr) continue;
      if (mfrList) {
        const chosen = matchDictionaryValue(mfrList, mfr);
        if (chosen) added.push(dictionaryRow(MANUFACTURER_SIZE_ID, String(sku.key), chosen));
      } else {
        added.push({ attributeId: MANUFACTURER_SIZE_ID, skuKey: String(sku.key), value: mfr, dictionaryValueIds: [], unresolved: false });
      }
    }
    if (added.length) out = [...out, ...added];
  }
  return out;
}

// 2c. 性别：标题里有「男」是男款，否则女款（服装标题常常一个性别字都没有）
async function genderFromTitle(rows, { fields, skus, sourceTitle, dictionary }) {
  const field = findField(fields, (one) => /性别|пол/iu.test(String(one.name || '')) && hasDict(one));
  if (!field) return rows;
  const id = fieldId(field);
  if (rows.some((row) => row.attributeId === id && !row.unresolved && hasValue(row))) return rows;
  const chosen = matchOrPick(await dictionary(id), /男/u.test(sourceTitle) ? 'мужской' : 'женский');
  if (!chosen) return rows;
  return [...rows.filter((row) => !(row.attributeId === id && row.unresolved)), ...skus.map((sku) => dictionaryRow(id, String(sku.key), chosen))];
}

// 2d. 一个 SKU 都还没有颜色时：标题、视觉总结和规格名里出现的颜色；每个 SKU 优先用自己规格名里的颜色，
//     全填同一个颜色会让同尺码的两个 SKU 变成同一个变体
async function colourFromText(rows, { fields, skus, sourceTitle, visionText, dictionary }) {
  const field = findField(fields,
    (one) => byId(COLOUR_ID)(one) && hasDict(one),
    (one) => /颜色|色彩/u.test(String(one.name || '')) && skuOwned(one) && hasDict(one),
    (one) => /颜色|色彩/u.test(String(one.name || '')) && hasDict(one));
  if (!field) return rows;
  const id = fieldId(field);
  if (rows.some((row) => row.attributeId === id && row.skuKey && !row.unresolved && hasValue(row))) return rows;
  const candidates = colorsFromText([sourceTitle, visionText, ...skus.map(skuLabelOf)].join(' '));
  if (!candidates.length) return rows;
  const list = await dictionary(id);
  const chosen = candidates.map((one) => matchOrPick(list, one)).find(Boolean);
  if (!chosen) return rows;
  const own = (sku) => {
    const colour = colorsFromText(skuLabelOf(sku))[0];
    return (colour && matchOrPick(list, colour)) || chosen;
  };
  return [...rows.filter((row) => !(row.attributeId === id && row.unresolved)), ...skus.map((sku) => dictionaryRow(id, String(sku.key), own(sku)))];
}

/**
 * 视觉报告的「属性观察」拍平成 { 属性名: 值 }。模型有两种答法：扁平的 { 性别: "女性" }，或者嵌套的
 * { 类目: "Юбка", "以下字段…": [{ label, desc }] }（qwen3.6 常这么答）；名字超过 24 个字的不要，同名的后来的盖掉先来的。
 */
export function flattenObserved(raw) {
  const out = {};
  const take = (name, value) => {
    const key = text(name);
    if (Array.isArray(value)) {
      for (const one of value) take(key, one);
      return;
    }
    if (value && typeof value === 'object') {
      if ('label' in value || 'desc' in value) take(value.label, value.desc);
      else for (const [childName, child] of Object.entries(value)) take(childName, child);
      return;
    }
    if (!key || key.length > 24) return;
    if (text(value)) out[key] = text(value);
  };
  take('', raw);
  return out;
}

// 2e. 视觉报告的「属性观察」：按名字找类目属性（先全等、再包含），这个属性还一行值都没有才补；值按 ; , 、 / | 拆开
//     逐个对字典，对上第一个就用，SKU 归属的属性给每个 SKU 一行
async function visionObserved(rows, { fields, skus, observed, dictionary }) {
  let out = rows;
  for (const [name, value] of Object.entries(observed || {})) {
    const field = fields.find((one) => String(one?.name || '') === name) || fields.find((one) => String(one?.name || '').includes(name));
    const id = fieldId(field);
    if (!id || !(Number(field.dictionaryId) > 0)) continue;
    if (out.some((row) => row.attributeId === id && hasValue(row))) continue;
    const list = await dictionary(id);
    let chosen = null;
    for (const candidate of value.split(/[;,、/|]/u).map(text).filter(Boolean)) {
      chosen = matchOrPick(list, candidate);
      if (chosen) break;
    }
    if (!chosen) continue;
    const targets = skuOwned(field) ? skus.map((sku) => String(sku.key)) : [null];
    out = [...out, ...targets.map((skuKey) => dictionaryRow(id, skuKey, chosen))];
  }
  return out;
}

async function applyStoreBrandPolicy(rows, { fields, skus, brandPolicy, dictionary }) {
  if (brandPolicy?.mode !== 'own' || !text(brandPolicy.brand)) return rows;
  const brandField = fields.find((one) => BRAND_ATTR_IDS.has(fieldId(one)) && hasDict(one));
  if (!brandField) return rows;
  const id = fieldId(brandField);
  const list = await dictionary(id);
  const chosen = exactDictionaryValue(list, text(brandPolicy.brand))
    || list.find((one) => text(one?.value).toLowerCase() === text(brandPolicy.brand).toLowerCase());
  if (!chosen) return rows;
  const kept = rows.filter((row) => row.attributeId !== id);
  const targets = skuOwned(brandField) ? skus.map((sku) => String(sku.key)) : [null];
  return [...kept, ...targets.map((skuKey) => dictionaryRow(id, skuKey, chosen))];
}

/** 第 2 步：旧面板的四段兜底，再按视觉报告的「属性观察」补，最后应用店铺自有品牌策略。 */
export async function fillMissing(rows, input) {
  let filled = rows;
  for (const step of [colourFromTitle, sizeFromSku, genderFromTitle, colourFromText, visionObserved, applyStoreBrandPolicy]) {
    filled = await step(filled, input);
  }
  return filled;
}

/**
 * 第 3 步：多个 SKU 时类目必须有尺码和颜色两个集合属性才能合成一张卡，不能时返回 blockers、属性不动。
 * 单个 SKU 且类目不支持成组时剔除全部集合属性（单值的集合属性会让 Ozon 一直等变体）；
 * 只有一个取值的非必填集合属性也剔除。返回 { rows, variant: { supported, reason }, blockers, singleCard }。
 */
export function pruneForVariants({ fields, rows, skuCount }) {
  const { info, blockers } = variantBlockers({ fields, skuCount });
  const variant = { supported: info.supported, reason: info.reason };
  if (blockers.length) return { rows, variant, blockers, singleCard: false };
  const collectionIds = new Set(fields.filter(collection).map(fieldId));
  const required = new Set(fields.filter((field) => field?.required).map(fieldId));
  const singleCard = skuCount === 1 && !info.supported;
  // singleCard 仅裁剪非必填集合属性，绝不删除必填属性（如非服装类目的 类型 8229、品牌 85/31）或合并属性。
  let kept = singleCard
    ? rows.filter((row) => !collectionIds.has(row.attributeId) || required.has(row.attributeId) || MERGE_ATTR_IDS.has(row.attributeId))
    : rows;
  const seen = new Map();
  for (const row of kept) {
    if (!collectionIds.has(row.attributeId)) continue;
    const key = text(row.dictionaryValueIds[0] || row.value);
    if (!seen.has(row.attributeId)) seen.set(row.attributeId, new Set());
    if (key) seen.get(row.attributeId).add(key);
  }
  const single = new Set(
    [...seen]
      .filter(([id, values]) => values.size === 1 && !required.has(id) && !MERGE_ATTR_IDS.has(id))
      .map(([id]) => id),
  );
  kept = kept.filter((row) => !single.has(row.attributeId));
  return { rows: kept, variant, blockers, singleCard };
}
/** 第 4 步之一：颜色行还是中文或没有字典 ID 时，按「中文颜色 → 俄文颜色词 → 字典里同名的值」改写。 */
export async function normaliseColours(rows, { fields, dictionary }) {
  if (!fields.some(byId(COLOUR_ID))) return rows;
  const out = [];
  for (const row of rows) {
    const current = text(row.value);
    if (row.attributeId !== COLOUR_ID || !row.skuKey || (row.dictionaryValueIds.length && /[а-яё]/iu.test(current))) {
      out.push(row);
      continue;
    }
    const ru = colorsFromText(current)[0] || colorsFromText(row.skuKey)[0];
    const hit = ru ? exactDictionaryValue(await dictionary(COLOUR_ID), ru) : null;
    out.push(hit ? { ...row, value: String(hit.value || ru), dictionaryValueIds: [Number(hit.id)] } : row);
  }
  return out;
}

/** 第 4 步之二：只有字典 ID、没有文本的行补上字典里的文本（Ozon 把空文本当成值不在字典里）。 */
export async function fillDictionaryText(rows, { dictionary }) {
  const out = [];
  for (const row of rows) {
    if (!row.dictionaryValueIds.length || text(row.value)) {
      out.push(row);
      continue;
    }
    const wanted = Number(row.dictionaryValueIds[0]);
    const hit = (await dictionary(row.attributeId)).find((one) => Number(one.id) === wanted);
    out.push(hit && text(hit.value) ? { ...row, value: String(hit.value) } : row);
  }
  return out;
}

/**
 * 第 1～3 步。fields：direct-ozon-attributes 读回的类目属性；skus：第 2 阶段确认的 SKU（规格名相同的先用 uniqueByLabel 去掉）；
 * category：第 3 阶段选定的 { categoryId, typeId }；offerId：1688 商品号，作型号（同款合并成一张卡）；
 * vision：第 4 阶段的产出 { report, summary }，跳过时为空。
 * 返回 { rows, variant, blockers, singleCard }。旧面板在这之后、第 4 步之前生成标题、加上描述行（4191），见 copy.js。
 */
export async function planAttributes({ fields, skus, sourceTitle, offerId, category, dictionary, vision, brandPolicy }) {
  const input = {
    fields, skus, sourceTitle: text(sourceTitle), offerId, category, dictionary, brandPolicy,
    visionText: text(vision?.summary), observed: flattenObserved(vision?.report?.['属性观察']),
  };
  const filled = await fillMissing(await ruleValues(input), input);
  return pruneForVariants({ fields, rows: filled, skuCount: skus.length });
}

/** 第 4 步：normaliseColours 再 fillDictionaryText。 */
export async function finishAttributes(rows, { fields, dictionary }) {
  return fillDictionaryText(await normaliseColours(rows, { fields, dictionary }), { dictionary });
}
