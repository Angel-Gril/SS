// Ozon 类目属性规划公共算法：规则预填 + 颜色/尺码/性别/视觉兜底 + 变体集合裁剪 + 字典文本补全。
import { pickDictionaryValue, planPrefill, planVariantPrefill } from './attribute-prefill.js';
import { colorsFromText } from './color-lexicon.js';
import { variantBlockers } from './variant-key.js';
import { exactDictionaryValue, matchDictionaryValue } from './dictionary-match.js';
import { detectSizeProfile, manufacturerSizeOf, mapToRussianSize } from './size-map.js';

const COLOUR_ID = 10096;
const COLOUR_NAME_ID = 10097;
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
const collection = (field) => (typeof field?.isCollection === 'boolean'
  ? field.isCollection
  : String(field?.ownership || '').toUpperCase() === 'SKU');
const text = (value) => String(value ?? '').trim();
const hasValue = (row) => row.dictionaryValueIds.length > 0 || text(row.value) !== '';
const dictionaryRow = (attributeId, skuKey, chosen) => ({
  attributeId, skuKey, value: String(chosen.value || ''), dictionaryValueIds: [chosen.id], unresolved: false,
});
const matchOrPick = (list, value) => matchDictionaryValue(list, value) || pickDictionaryValue(list, 'fuzzy', value, {});

export function skuLabelOf(sku) {
  return [text(sku?.colour), text(sku?.size)].filter(Boolean).join(' / ');
}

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

async function genderFromTitle(rows, { fields, skus, sourceTitle, dictionary }) {
  const field = findField(fields, (one) => /性别|пол/iu.test(String(one.name || '')) && hasDict(one));
  if (!field) return rows;
  const id = fieldId(field);
  if (rows.some((row) => row.attributeId === id && !row.unresolved && hasValue(row))) return rows;
  const chosen = matchOrPick(await dictionary(id), /男/u.test(sourceTitle) ? 'мужской' : 'женский');
  if (!chosen) return rows;
  return [...rows.filter((row) => !(row.attributeId === id && row.unresolved)), ...skus.map((sku) => dictionaryRow(id, String(sku.key), chosen))];
}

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

function stripPromoBrackets(raw) {
  const cleaned = text(raw).replace(/[【\[][^】\]]*[】\]]/gu, ' ').replace(/\s+/gu, ' ').trim();
  return cleaned || text(raw);
}

const PAIR_COUNT_RE = /(\d+)\s*(?:对装?|双装?)/u;
const PIECE_COUNT_RE = /(\d+)\s*(?:个装?|只装?|件装?|支装?|把装?|套装?|盒装?|瓶装?|片装?|根装?|条装?|枚装?|袋装?|组装?|шт|pcs|pack)/iu;

function russianPairUnit(n) {
  const mod100 = n % 100;
  const mod10 = n % 10;
  if (mod100 >= 11 && mod100 <= 14) return 'пар';
  if (mod10 === 1) return 'пара';
  if (mod10 >= 2 && mod10 <= 4) return 'пары';
  return 'пар';
}

export function extractRussianPackLabel(raw) {
  const source = text(raw);
  const pair = source.match(PAIR_COUNT_RE);
  if (pair && Number(pair[1]) > 0) {
    const n = Number(pair[1]);
    return `${n} ${russianPairUnit(n)}`;
  }
  const piece = source.match(PIECE_COUNT_RE);
  if (piece && Number(piece[1]) > 0) {
    return `${Number(piece[1])} шт.`;
  }
  return '';
}

function buildRussianVariantColorName(sku, fallbackColor) {
  const raw = text(sku?.colour) || skuLabelOf(sku);
  const core = stripPromoBrackets(raw);
  const colours = colorsFromText(core);
  // 括号里常写【1对】【2个装】【5条装】，先从完整 raw 提取件数/对数，避免剥离括号时丢失数量特征
  const packLabel = extractRussianPackLabel(raw);
  const asciiTokens = (core.match(/[A-Za-z0-9]+(?:[-_.][A-Za-z0-9]+)*/gu) || [])
    .filter((tok) => tok.length >= 2 && tok.length <= 24);
  if (colours.length) {
    let base = colours.join(' + ');
    if (packLabel) base = `${base}, ${packLabel}`;
    return base.slice(0, 60);
  }
  if (asciiTokens.length) {
    const joined = asciiTokens.slice(0, 3).join(' ');
    const prefix = packLabel ? `${packLabel}, ` : '';
    return `${prefix}модель ${joined}`.slice(0, 60);
  }
  if (packLabel) {
    const colorPart = text(fallbackColor) ? `${text(fallbackColor)}, ` : '';
    return `${colorPart}${packLabel}`.slice(0, 60);
  }
  return text(fallbackColor) || 'вариант';
}

const PACK_COUNT_ATTR_IDS = new Set([8513, 22126, 11051]);
const PACK_COUNT_FIELD_RE = /количество в упаковке|общее количество|единиц в одном товаре|包装数量|一个包装中的数量|总数量|总件数|件数|每包数量/iu;

function baseVariantSignature(rows, skuKey) {
  return rows
    .filter((row) => row.skuKey === skuKey
      && (row.attributeId === COLOUR_ID || row.attributeId === SIZE_ID || PACK_COUNT_ATTR_IDS.has(row.attributeId))
      && !row.unresolved)
    .map((row) => `${row.attributeId}=${text(row.dictionaryValueIds[0] || row.value)}`)
    .sort()
    .join('|');
}

async function colourNameFromSku(rows, { fields, skus }) {
  if (!Array.isArray(skus) || skus.length < 2) return rows;
  const field = fields.find((one) => byId(COLOUR_NAME_ID)(one) && !hasDict(one));
  if (!field) return rows;
  if (rows.some((row) => row.attributeId === COLOUR_NAME_ID && !row.unresolved && hasValue(row))) return rows;

  // 仅当 (10096 颜色, 4295 尺码, 件数维度) 无法把所有 SKU 两两区分开时，才自动填充 10097（Название цвета）保证同卡合并不碰撞
  const sigs = new Set();
  let hasCollision = false;
  for (const sku of skus) {
    const sig = baseVariantSignature(rows, String(sku.key));
    if (sigs.has(sig)) {
      hasCollision = true;
      break;
    }
    sigs.add(sig);
  }
  if (!hasCollision) return rows;

  const colourBySku = new Map(
    rows
      .filter((row) => row.attributeId === COLOUR_ID && row.skuKey && !row.unresolved && text(row.value))
      .map((row) => [String(row.skuKey), text(row.value)]),
  );
  const used = new Map();
  const valueByStyle = new Map();
  const added = [];
  for (const sku of skus) {
    const skuKey = String(sku.key);
    const styleKey = (text(sku?.colour) || skuLabelOf(sku)).toLowerCase();
    let value = valueByStyle.get(styleKey);
    if (!value) {
      const base = buildRussianVariantColorName(sku, colourBySku.get(skuKey) || '');
      const normKey = base.toLowerCase();
      const count = (used.get(normKey) || 0) + 1;
      used.set(normKey, count);
      value = count === 1 ? base : `${base} (${count})`.slice(0, 60);
      valueByStyle.set(styleKey, value);
    }
    added.push({ attributeId: COLOUR_NAME_ID, skuKey, value, dictionaryValueIds: [], unresolved: false });
  }
  return [...rows, ...added];
}

async function numericAspectFromSku(rows, { fields, skus }) {
  if (!Array.isArray(skus) || skus.length < 2) return rows;
  const packField = fields.find(
    (one) => (PACK_COUNT_ATTR_IDS.has(fieldId(one)) || (Boolean(one?.isAspect) && PACK_COUNT_FIELD_RE.test(String(one?.name || ''))))
      && !hasDict(one),
  );
  if (!packField) return rows;
  const id = fieldId(packField);
  if (rows.some((row) => row.attributeId === id && !row.unresolved && hasValue(row))) return rows;

  const parsed = skus.map((sku) => {
    const raw = text(sku?.colour) || skuLabelOf(sku);
    const m = raw.match(PIECE_COUNT_RE) || raw.match(PAIR_COUNT_RE);
    return { skuKey: String(sku.key), value: m ? String(Number(m[1])) : '' };
  });
  const validValues = parsed.map((p) => p.value).filter((v) => Number(v) > 0);
  if (validValues.length !== skus.length || new Set(validValues).size < 2) return rows;
  return [
    ...rows,
    ...parsed.map((p) => ({ attributeId: id, skuKey: p.skuKey, value: p.value, dictionaryValueIds: [], unresolved: false })),
  ];
}

export async function fillMissing(rows, input) {
  let filled = rows;
  for (const step of [colourFromTitle, sizeFromSku, genderFromTitle, colourFromText, numericAspectFromSku, colourNameFromSku, visionObserved, applyStoreBrandPolicy]) {
    filled = await step(filled, input);
  }
  return filled;
}

export function pruneForVariants({ fields, rows, skuCount }) {
  const { info, blockers } = variantBlockers({ fields, skuCount });
  const variant = { supported: info.supported, reason: info.reason };
  if (blockers.length) return { rows, variant, blockers, singleCard: false };
  const collectionIds = new Set(fields.filter(collection).map(fieldId));
  const required = new Set(fields.filter((field) => field?.required).map(fieldId));
  const singleCard = skuCount === 1 && !info.supported;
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

export async function planAttributes({ fields, skus, sourceTitle, offerId, category, dictionary, vision, brandPolicy }) {
  const input = {
    fields, skus, sourceTitle: text(sourceTitle), offerId, category, dictionary, brandPolicy,
    visionText: text(vision?.summary), observed: flattenObserved(vision?.report?.['属性观察']),
  };
  const filled = await fillMissing(await ruleValues(input), input);
  return pruneForVariants({ fields, rows: filled, skuCount: skus.length });
}

export async function finishAttributes(rows, { fields, dictionary }) {
  return fillDictionaryText(await normaliseColours(rows, { fields, dictionary }), { dictionary });
}
