import { sanitizeSourceStandardSizeValues } from 'shared/source-standard-attributes';
import {
  cleanPublishName,
  containsCjkText,
} from '../../services/collect-title-normalizer.js';
import { metadataRecord } from './category-helpers.js';
import {
  OZON_VARIANT_ATTR_NAME_BY_ID,
  extractSafeColorValue,
  extractStrictOzonColorValue,
  isLikelyDescriptiveColorVariantValue,
  normalizeOzonDictionaryText,
  normalizeVariantTitleParts,
  sanitizeOzonAttrText,
  sanitizePublishDescription,
  shortenSpammyPublishName,
  sourceInternationalSizeToRussianSize,
  splitOzonCompositeDictionaryValue,
  translateSourceColorValueToOzon,
  translateSourceMaterialValueToOzon,
} from './variant-sanitize.js';

const OZON_ORIGIN_COUNTRY_ATTR_ID = 4389;
const OZON_MARKING_CODE_REQUIRED_ATTR_ID = 23536;
const OZON_CELL_ATTR_NAME = 'Количество ячеек, шт';
const OZON_PACK_ATTR_NAME = 'Количество в упаковке, шт';

export function calcPublishPrice(baseCny: number, markupPct = 0, markupAmount = 0): number {
  const base = Number.isFinite(baseCny) && baseCny > 0 ? baseCny : 100;
  const pct = Number.isFinite(markupPct) ? markupPct : 0;
  const fixed = Number.isFinite(markupAmount) ? markupAmount : 0;
  return Math.max(1, Math.ceil(base * (1 + pct / 100) + fixed));
}

export function getVariantOverridePrice(
  overrides: Record<string | number, unknown> | undefined,
  variant: { sku?: unknown },
  index: number,
): number | null {
  if (!overrides) return null;
  const raw = (variant.sku != null ? overrides[String(variant.sku)] : undefined)
    ?? overrides[index]
    ?? overrides[String(index)];
  const value = Number(raw);
  return Number.isFinite(value) && value > 0 ? Math.ceil(value) : null;
}

export function resolveVariantPublishPriceCny(input: {
  itemOverrides?: Record<string | number, unknown>;
  variant: { sku?: unknown; price?: unknown };
  index: number;
  groupBasePriceCny: number;
  markupPct?: number;
  markupAmount?: number;
  fxRate?: number | null;
}): number {
  const overridePrice = getVariantOverridePrice(input.itemOverrides, input.variant, input.index);
  if (overridePrice != null) {
    return calcPublishPrice(overridePrice, input.markupPct, input.markupAmount);
  }

  const variantPriceRaw = input.variant.price != null && input.variant.price !== ''
    ? Number(input.variant.price)
    : null;
  const fxRate = Number.isFinite(Number(input.fxRate)) && Number(input.fxRate) > 0 ? Number(input.fxRate) : null;
  const variantBaseCny = variantPriceRaw != null && Number.isFinite(variantPriceRaw) && variantPriceRaw > 0
    ? (fxRate ? variantPriceRaw * fxRate : variantPriceRaw)
    : null;

  return calcPublishPrice(
    variantBaseCny != null ? variantBaseCny : input.groupBasePriceCny,
    input.markupPct,
    input.markupAmount,
  );
}

export function parseOzonVariantSpecFromText(value: unknown): { cells: string; pack: string } | null {
  let text = String(value || '');
  try {
    text = decodeURIComponent(text);
  } catch {
    // Keep the raw value if it is not valid URI-encoded text.
  }
  if (!text) return null;

  const slugMatch = text.match(/(?:^|[-/_\s])(\d{1,5})[-_\s]*(?:yach|iach|яч)[-_\s]*(\d{1,4})[-_\s]*(?:sht|шт)(?:[-/_\s?&]|$)/i);
  if (slugMatch?.[1] && slugMatch[2]) return { cells: slugMatch[1], pack: slugMatch[2] };

  const ruMatch = text.match(/(?:^|[^\d])(\d{1,5})\s*(?:яч|ячеек|ячейки|ячейк)[^\d]{0,20}(\d{1,4})\s*(?:шт|штук)(?:[^\d]|$)/i);
  if (ruMatch?.[1] && ruMatch[2]) return { cells: ruMatch[1], pack: ruMatch[2] };

  return null;
}

function parseOzonVariantSpecFromVariant(variant: { link?: unknown; url?: unknown; title?: unknown; name?: unknown }): { cells: string; pack: string } | null {
  return parseOzonVariantSpecFromText(variant.link)
    || parseOzonVariantSpecFromText(variant.url)
    || parseOzonVariantSpecFromText(variant.title)
    || parseOzonVariantSpecFromText(variant.name);
}

export function enrichOzonVariantAttrsFromLink(
  attrs: unknown,
  variant: { link?: unknown; url?: unknown; title?: unknown; name?: unknown },
): Record<string, string> {
  const next: Record<string, string> = attrs && typeof attrs === 'object' && !Array.isArray(attrs)
    ? { ...(attrs as Record<string, string>) }
    : {};
  const spec = parseOzonVariantSpecFromVariant(variant);
  if (!spec) return next;

  if (spec.cells && !String(next[OZON_CELL_ATTR_NAME] || '').trim()) next[OZON_CELL_ATTR_NAME] = spec.cells;
  if (spec.pack && !String(next[OZON_PACK_ATTR_NAME] || '').trim()) next[OZON_PACK_ATTR_NAME] = spec.pack;
  return next;
}

export function enrichOzonVariantSpecs<T extends { attrs?: unknown; link?: unknown; url?: unknown; title?: unknown; name?: unknown }>(variants: T[]): T[] {
  return variants.map((variant) => ({
    ...variant,
    attrs: enrichOzonVariantAttrsFromLink(variant.attrs, variant),
  }));
}

export function resolvePublishName(item: { title?: string | null; metadata?: unknown }, variantAttrs?: Record<string, string>): string {
  const meta = (item.metadata && typeof item.metadata === 'object' ? item.metadata : {}) as Record<string, any>;
  const base = String(meta.publishTitleRu || meta.sourceTitleRu || item.title || '').trim();
  const cleanBase = cleanPublishName(base);
  const attrParts = normalizeVariantTitleParts(variantAttrs, /автовизитк/i.test(cleanBase), cleanBase);
  return shortenSpammyPublishName(base, attrParts).slice(0, 200);
}

export function suggestNeutralOzonPublishTitle(item: { title?: string | null; metadata?: unknown }): { suggestedTitle: string; reasons: string[] } | null {
  const meta = metadataRecord(item.metadata);
  if (String(meta.publishTitleRu || '').trim()) return null;

  const sourceTitle = String(meta.sourceTitleRu || item.title || '').trim();
  const cleanTitle = cleanPublishName(sourceTitle);
  if (!cleanTitle || containsCjkText(cleanTitle)) return null;

  const lower = cleanTitle.toLocaleLowerCase('ru-RU');
  const hasFigurine = /(^|[^\p{L}])(фигурк\p{L}*|статуэтк\p{L}*)($|[^\p{L}])/iu.test(lower);
  const hasRiskyTerms = /(^|[^\p{L}])(девочк\p{L}*|девушк\p{L}*|прозрачн\p{L}*|лисиц\p{L}*|аниме|манг\p{L}*)($|[^\p{L}])/iu.test(lower);
  if (hasFigurine && hasRiskyTerms) {
    const height = cleanTitle.match(/(^|[^\p{L}\p{N}])(\d{1,3})\s*(?:см|cm)($|[^\p{L}])/iu)?.[2];
    return {
      suggestedTitle: cleanPublishName(`Коллекционная декоративная фигурка${height ? `, ${height} см` : ''}`),
      reasons: ['标题含可能触发 Ozon 审核的敏感/营销词，建议改成中性商品名'],
    };
  }

  const hasBodyHairMist = /(^|[^\p{L}])мист($|[^\p{L}])/iu.test(lower)
    && /(^|[^\p{L}])тел[ао]($|[^\p{L}])/iu.test(lower)
    && /(^|[^\p{L}])волос($|[^\p{L}])/iu.test(lower);
  if (hasBodyHairMist) {
    const volume = cleanTitle.match(/(^|[^\p{L}\p{N}])(\d{1,5}(?:[,.]\d+)?)\s*(?:мл|ml)($|[^\p{L}])/iu)?.[2];
    return {
      suggestedTitle: cleanPublishName(`Парфюмированный мист для тела и волос${volume ? `, ${volume} мл` : ''}`),
      reasons: ['标题含品牌/变体后缀或疑似堆词，建议改成中性商品名'],
    };
  }

  return null;
}

export function syncOzonTitleAttribute<T extends { id: number; complex_id?: number; values: any[] }>(
  attributes: T[] | null | undefined,
  title: string,
): Array<T | { id: number; complex_id: number; values: { value: string }[] }> {
  return syncOzonCoreTextAttributes(attributes, title);
}

export function syncOzonCoreTextAttributes<T extends { id: number; complex_id?: number; values: any[] }>(
  attributes: T[] | null | undefined,
  title: string,
  description?: unknown,
): Array<T | { id: number; complex_id: number; values: { value: string }[] }> {
  const cleanTitle = cleanPublishName(title).slice(0, 200);
  const cleanDescription = sanitizePublishDescription(description);
  const attrs = Array.isArray(attributes)
    ? attributes.filter((attr) => Number(attr.id) !== 4180 && (cleanDescription ? Number(attr.id) !== 4191 : true))
    : [];
  const next: Array<T | { id: number; complex_id: number; values: { value: string }[] }> = [...attrs];
  if (cleanTitle) {
    next.push({
      id: 4180,
      complex_id: 0,
      values: [{ value: cleanTitle }],
    });
  }
  if (cleanDescription) {
    next.push({
      id: 4191,
      complex_id: 0,
      values: [{ value: cleanDescription }],
    });
  }
  return next;
}

export function syncOzonVariantGroupingAttributes<T extends { id: number; complex_id?: number; values: any[] }>(
  attributes: T[] | null | undefined,
  importItem: { offer_id?: unknown; _sourceModelId?: unknown; _sourceItemId?: unknown },
): Array<T | { id: number; complex_id: number; values: { value: string; dictionary_value_id: number }[] }> {
  const MERGE_ATTR_ID = 8292;
  const mergeValue = importItem._sourceModelId || `model-${importItem._sourceItemId || 'group'}`;
  const attrs = Array.isArray(attributes)
    ? attributes.filter((attr) => Number(attr.id) !== MERGE_ATTR_ID)
    : [];
  return [
    ...attrs,
    {
      id: MERGE_ATTR_ID,
      complex_id: 0,
      values: [{ value: String(mergeValue), dictionary_value_id: 0 }],
    },
  ];
}

function getOzonVariantAttrKind(value: { id?: number | null; name?: string | null } | string | number | null | undefined): string {
  if (typeof value === 'number') {
    const known = OZON_VARIANT_ATTR_NAME_BY_ID[value];
    return known ? getOzonVariantAttrKind(known) : '';
  }
  if (typeof value === 'string') {
    const text = value.toLocaleLowerCase('ru-RU');
    if (/цвет|color|colour/i.test(text)) return 'color';
    if (/размер|size/i.test(text)) return 'size';
    if (/об[ъь]е?м|volume|мл|ml/i.test(text)) return 'volume';
    if (/аромат|запах|scent|fragrance/i.test(text)) return 'scent';
    if (/модель|model/i.test(text)) return 'model';
    if (/ячеек|ячеек|ячейки|яч/i.test(text)) return 'cells';
    if (/упаковк|pack/i.test(text)) return 'pack';
    return '';
  }
  if (value && typeof value === 'object') {
    return getOzonVariantAttrKind(
      value.name
      || (value.id != null ? OZON_VARIANT_ATTR_NAME_BY_ID[Number(value.id)] : '')
      || (value.id != null ? Number(value.id) : ''),
    );
  }
  return '';
}

export function shouldApplyCollectedVariantAttrOverride(
  attributes: Array<{ id: number; complex_id?: number; values?: any[] }> | null | undefined,
  attrId: number,
): boolean {
  const targetKind = getOzonVariantAttrKind(Number(attrId));
  if (!targetKind) return true;
  const attrs = Array.isArray(attributes) ? attributes : [];
  return !attrs.some((attr) => {
    if (!Array.isArray(attr?.values) || !attr.values.length) return false;
    return getOzonVariantAttrKind({
      id: Number(attr?.id),
      name: OZON_VARIANT_ATTR_NAME_BY_ID[Number(attr?.id)] || null,
    }) === targetKind;
  });
}

export type OzonDictionaryEntry = { id: number; value?: string | null };
export type OzonResolvedAttributeValue = { value: string; dictionary_value_id: number };
export type OzonDictionaryResolveOptions = {
  allowTextFallback?: boolean;
  allowPartialDictionaryValues?: boolean;
};

export function resolveOzonDictionaryAttributeValues(
  rawValue: unknown,
  dict: OzonDictionaryEntry[],
  options?: OzonDictionaryResolveOptions,
): { values: OzonResolvedAttributeValue[]; matched: boolean; matchType: 'exact' | 'split' | 'partial' | 'text-fallback' | 'empty' } {
  const text = sanitizeOzonAttrText(rawValue);
  if (!text) return { values: [], matched: false, matchType: 'empty' };
  const allowTextFallback = options?.allowTextFallback !== false;
  const allowPartialDictionaryValues = options?.allowPartialDictionaryValues === true;
  const entries = Array.isArray(dict) ? dict.filter((entry) => Number.isFinite(Number(entry.id)) && String(entry.value || '').trim()) : [];
  const uniqueResolvedValues = (values: Array<OzonDictionaryEntry | null | undefined>) => {
    const seen = new Set<number>();
    return values
      .filter((entry): entry is OzonDictionaryEntry => !!entry)
      .map(toOzonResolvedAttributeValue)
      .filter((value) => {
        if (seen.has(value.dictionary_value_id)) return false;
        seen.add(value.dictionary_value_id);
        return true;
      });
  };

  if (isLikelyDescriptiveColorVariantValue(text)) {
    const extractedColor = extractSafeColorValue(text);
    if (!extractedColor) return { values: [], matched: false, matchType: 'empty' };
    const extractedParts = splitOzonCompositeDictionaryValue(extractedColor);
    const resolvedExtracted = extractedParts.map((part) => findOzonDictionaryEntry(entries, part, true));
    if (resolvedExtracted.every(Boolean)) {
      return {
        values: uniqueResolvedValues(resolvedExtracted),
        matched: true,
        matchType: 'split',
      };
    }
    if (allowPartialDictionaryValues) {
      const partialValues = uniqueResolvedValues(resolvedExtracted);
      if (partialValues.length) return { values: partialValues, matched: true, matchType: 'partial' };
    }
    return { values: [], matched: false, matchType: 'empty' };
  }

  const exact = findOzonDictionaryEntry(entries, text, false);
  if (exact) {
    return { values: [toOzonResolvedAttributeValue(exact)], matched: true, matchType: 'exact' };
  }

  const parts = splitOzonCompositeDictionaryValue(text);
  if (parts.length > 1) {
    const resolvedParts = parts.map((part) => findOzonDictionaryEntry(entries, part, true));
    if (resolvedParts.every(Boolean)) {
      const values = uniqueResolvedValues(resolvedParts);
      return { values, matched: true, matchType: 'split' };
    }

    const strictColor = extractStrictOzonColorValue(text);
    if (strictColor) {
      const strictParts = splitOzonCompositeDictionaryValue(strictColor);
      const resolvedStrictParts = strictParts.map((part) => findOzonDictionaryEntry(entries, part, true));
      if (strictParts.length === parts.length && resolvedStrictParts.length && resolvedStrictParts.every(Boolean)) {
        return { values: uniqueResolvedValues(resolvedStrictParts), matched: true, matchType: 'split' };
      }
      if (allowPartialDictionaryValues) {
        const partialValues = uniqueResolvedValues(resolvedStrictParts);
        if (partialValues.length) return { values: partialValues, matched: true, matchType: 'partial' };
      }
    }

    if (!allowTextFallback) return { values: [], matched: false, matchType: 'empty' };
    return { values: [{ value: text, dictionary_value_id: 0 }], matched: false, matchType: 'text-fallback' };
  }

  const extractedColor = extractSafeColorValue(text);
  if (extractedColor && normalizeOzonDictionaryText(extractedColor) !== normalizeOzonDictionaryText(text)) {
    const extractedParts = splitOzonCompositeDictionaryValue(extractedColor);
    const resolvedExtracted = extractedParts.map((part) => findOzonDictionaryEntry(entries, part, true));
    if (resolvedExtracted.every(Boolean)) {
      return {
        values: uniqueResolvedValues(resolvedExtracted),
        matched: true,
        matchType: 'split',
      };
    }
    if (allowPartialDictionaryValues) {
      const partialValues = uniqueResolvedValues(resolvedExtracted);
      if (partialValues.length) return { values: partialValues, matched: true, matchType: 'partial' };
    }
  }

  const partial = isSafeLooseDictionaryMatch(text)
    ? findOzonDictionaryEntry(entries, text, true)
    : null;
  if (partial) {
    return { values: [toOzonResolvedAttributeValue(partial)], matched: true, matchType: 'partial' };
  }

  if (!allowTextFallback) return { values: [], matched: false, matchType: 'empty' };
  return { values: [{ value: text, dictionary_value_id: 0 }], matched: false, matchType: 'text-fallback' };
}

function isSafeLooseDictionaryMatch(value: string): boolean {
  const text = normalizeOzonDictionaryText(value);
  if (!text) return false;
  if (/\s/.test(text)) return false;
  if (/[-/]/.test(text)) return false;
  if (/[a-zа-я]+\d|\d+[a-zа-я]/iu.test(text)) return false;
  return true;
}

function toOzonResolvedAttributeValue(entry: OzonDictionaryEntry): OzonResolvedAttributeValue {
  return {
    value: String(entry.value || '').trim(),
    dictionary_value_id: Number(entry.id),
  };
}

function resolveUnisexAdultGenderDictionaryValues(dict: OzonDictionaryEntry[]): OzonResolvedAttributeValue[] {
  const entries = Array.isArray(dict) ? dict.filter((entry) => Number.isFinite(Number(entry.id)) && String(entry.value || '').trim()) : [];
  const findExact = (aliases: string[]) => aliases
    .map((alias) => entries.find((entry) => normalizeOzonDictionaryText(entry.value) === normalizeOzonDictionaryText(alias)))
    .find((entry): entry is OzonDictionaryEntry => !!entry) || null;

  const male = findExact(['Мужской', 'Для мужчин', 'Мужчины', 'Male']);
  const female = findExact(['Женский', 'Для женщин', 'Женщины', 'Female']);
  if (!male || !female) return [];

  const seen = new Set<number>();
  return [male, female]
    .map(toOzonResolvedAttributeValue)
    .filter((value) => {
      if (seen.has(value.dictionary_value_id)) return false;
      seen.add(value.dictionary_value_id);
      return true;
    });
}

function findOzonDictionaryEntry(
  dict: OzonDictionaryEntry[],
  rawTarget: string,
  allowLooseMatch: boolean,
): OzonDictionaryEntry | null {
  const target = normalizeOzonDictionaryText(rawTarget);
  if (!target) return null;

  const exact = dict.find((entry) => normalizeOzonDictionaryText(entry.value) === target);
  if (exact) return exact;

  const numToken = target.match(/^(\d+)/)?.[1];
  if (numToken) {
    const numeric = dict.find((entry) => normalizeOzonDictionaryText(entry.value) === numToken);
    if (numeric) return numeric;
  }

  if (!allowLooseMatch) return null;
  return dict.find((entry) => {
    const value = normalizeOzonDictionaryText(entry.value);
    return value && value.includes(target);
  }) || dict.find((entry) => {
    const value = normalizeOzonDictionaryText(entry.value);
    return value.length >= 2 && target.includes(value);
  }) || null;
}

function findOzonOriginChinaEntry(dict: OzonDictionaryEntry[]): OzonDictionaryEntry | null {
  return findOzonDictionaryEntry(dict, 'Китай', true)
    || findOzonDictionaryEntry(dict, 'China', true)
    || findOzonDictionaryEntry(dict, '中国', true)
    || null;
}

function isOzonOriginRussiaValue(value: unknown, dict: OzonDictionaryEntry[]): boolean {
  const row = value && typeof value === 'object' ? value as Record<string, unknown> : {};
  const dictionaryId = Number(row.dictionary_value_id);
  if (Number.isFinite(dictionaryId) && dictionaryId > 0) {
    const dictEntry = dict.find((entry) => Number(entry.id) === dictionaryId);
    if (dictEntry && isOzonOriginRussiaText(dictEntry.value)) return true;
  }
  return isOzonOriginRussiaText(row.value);
}

function isOzonOriginRussiaText(value: unknown): boolean {
  const text = normalizeOzonDictionaryText(value);
  return text === 'россия'
    || text === 'russia'
    || text === 'ru'
    || text === 'российская федерация'
    || text.includes('российск')
    || text.includes('russian federation');
}

export function normalizeOzonOriginCountryForChinaSeller<T extends { id: number; complex_id?: number; values: any[] }>(
  attributes: T[] | null | undefined,
  originCountryDict: OzonDictionaryEntry[] = [],
): Array<T | { id: number; complex_id?: number; values: { value: string; dictionary_value_id: number }[] }> {
  const attrs = Array.isArray(attributes) ? attributes : [];
  const china = findOzonOriginChinaEntry(originCountryDict);
  const chinaValue = String(china?.value || 'Китай').trim();
  const chinaDictionaryId = Number(china?.id) || 0;
  const hasOriginCountryAttr = attrs.some((attr) => Number(attr.id) === OZON_ORIGIN_COUNTRY_ATTR_ID);
  const normalized: Array<T | { id: number; complex_id?: number; values: { value: string; dictionary_value_id: number }[] }> = attrs.map((attr) => {
    if (Number(attr.id) !== OZON_ORIGIN_COUNTRY_ATTR_ID) return attr;
    const values = Array.isArray(attr.values) ? attr.values : [];
    if (!values.some((value) => isOzonOriginRussiaValue(value, originCountryDict))) return attr;
    return {
      ...attr,
      values: [{ value: chinaValue, dictionary_value_id: chinaDictionaryId }],
    };
  });
  if (!hasOriginCountryAttr && chinaDictionaryId > 0) {
    normalized.push({
      id: OZON_ORIGIN_COUNTRY_ATTR_ID,
      complex_id: 0,
      values: [{ value: chinaValue, dictionary_value_id: chinaDictionaryId }],
    });
  }
  return normalized;
}

export function normalizeOzonMarkingCodeRequirementForChinaSeller<T extends { id: number; complex_id?: number; values: any[] }>(
  attributes: T[] | null | undefined,
  categoryAttrs: Array<{ id?: unknown; name?: unknown }> | null | undefined = [],
): Array<T | { id: number; complex_id: number; values: { value: string; dictionary_value_id: number }[] }> {
  const attrs = Array.isArray(attributes) ? attributes : [];
  const hasExistingMarkingAttr = attrs.some((attr) => Number(attr.id) === OZON_MARKING_CODE_REQUIRED_ATTR_ID);
  const categorySupportsMarkingAttr = Array.isArray(categoryAttrs)
    && categoryAttrs.some((attr) => Number(attr?.id) === OZON_MARKING_CODE_REQUIRED_ATTR_ID);
  if (!hasExistingMarkingAttr && !categorySupportsMarkingAttr) return attrs;

  return [
    ...attrs.filter((attr) => Number(attr.id) !== OZON_MARKING_CODE_REQUIRED_ATTR_ID),
    {
      id: OZON_MARKING_CODE_REQUIRED_ATTR_ID,
      complex_id: 0,
      values: [{ value: 'false', dictionary_value_id: 0 }],
    },
  ];
}

export type SourceStandardOzonAttributeKey = 'brand' | 'colors' | 'sizes' | 'materials' | 'gender' | 'seasons';

export type SourceStandardOzonAttributeDef = {
  id: number;
  name: string;
  is_required?: boolean;
  dictionary_id?: number | null;
};

export type SourceStandardOzonAttributePlanCandidate = {
  standardKey: SourceStandardOzonAttributeKey;
  attributeId: number;
  attributeName: string;
  required: boolean;
  dictionaryId: number | null;
  needsDictionaryResolution: boolean;
  values: string[];
};

export type SourceStandardOzonAttributePlanGap = {
  attributeId: number;
  attributeName: string;
  standardKey: SourceStandardOzonAttributeKey | 'unknown';
  reason: 'no_source_standard_value';
};

function sourceStandardOzonAttributeKey(attr: { id?: unknown; name?: unknown }): SourceStandardOzonAttributeKey | null {
  const name = normalizeOzonDictionaryText(attr.name);
  if (Number(attr.id) === 85 || /^(бренд|brand)$/.test(name)) return 'brand';
  if (/название цвета|color name|colour name/.test(name)) return null;
  if (/цвет|color|colour/.test(name)) return 'colors';
  if (name === 'российский размер' || Number(attr.id) === 4295 || Number(attr.id) === 9689 || Number(attr.id) === 9695) return 'sizes';
  if (/материал|состав|material|composition|ткань|fabric/.test(name)) return 'materials';
  if (/^(пол|gender)$/.test(name) || /для кого|кому подходит/.test(name)) return 'gender';
  if (/сезон|season/.test(name)) return 'seasons';
  return null;
}

function sourceStandardOzonValues(standard: Record<string, any>, key: SourceStandardOzonAttributeKey): string[] {
  if (key === 'brand') {
    const value = String(standard.brand?.value || '').trim();
    if (value) return [value];
    return standard.brand?.isBrandless ? ['Без бренда'] : [];
  }
  if (key === 'colors') {
    if (!Array.isArray(standard.colors)) return [];
    const colors = standard.colors.map((value) => translateSourceColorValueToOzon(value) || String(value || '').trim()).filter(Boolean);
    return colors.length > 5 ? ['Разноцветный'] : colors;
  }
  if (key === 'sizes') return Array.isArray(standard.sizes) ? sanitizeSourceStandardSizeValues(standard.sizes).map(sourceInternationalSizeToRussianSize).filter(Boolean) : [];
  if (key === 'materials') return Array.isArray(standard.materials) ? standard.materials.map(translateSourceMaterialValueToOzon).filter(Boolean) : [];
  if (key === 'gender') {
    const value = String(standard.gender?.value || '').trim();
    if (value === 'female') return ['Женский'];
    if (value === 'male') return ['Мужской'];
    if (value === 'unisex') return ['Унисекс'];
    return value ? [value] : [];
  }
  if (key === 'seasons') {
    const labels: Record<string, string> = {
      'all-season': 'Всесезонный',
      spring: 'Весна',
      summer: 'Лето',
      autumn: 'Осень',
      winter: 'Зима',
    };
    return Array.isArray(standard.seasons) ? standard.seasons.map((value) => labels[String(value)] || String(value || '').trim()).filter(Boolean) : [];
  }
  return [];
}

export function buildSourceStandardOzonAttributePlan(
  standard: Record<string, any>,
  categoryAttrs: SourceStandardOzonAttributeDef[] | null | undefined,
  existingAttributes: Array<{ id?: unknown; values?: unknown }> | null | undefined = [],
): { candidates: SourceStandardOzonAttributePlanCandidate[]; missingRequired: SourceStandardOzonAttributePlanGap[] } {
  const existingIds = new Set((Array.isArray(existingAttributes) ? existingAttributes : [])
    .map((attr) => Number(attr?.id))
    .filter((id) => Number.isFinite(id) && id > 0));
  const candidates: SourceStandardOzonAttributePlanCandidate[] = [];
  const missingRequired: SourceStandardOzonAttributePlanGap[] = [];
  for (const attr of Array.isArray(categoryAttrs) ? categoryAttrs : []) {
    const attributeId = Number(attr.id);
    if (!Number.isFinite(attributeId) || attributeId <= 0 || existingIds.has(attributeId)) continue;
    const standardKey = sourceStandardOzonAttributeKey(attr);
    if (!standardKey) continue;
    const values = sourceStandardOzonValues(standard || {}, standardKey);
    if (values.length) {
      const dictionaryId = Number(attr.dictionary_id);
      candidates.push({
        standardKey,
        attributeId,
        attributeName: String(attr.name || ''),
        required: attr.is_required === true,
        dictionaryId: Number.isFinite(dictionaryId) && dictionaryId > 0 ? dictionaryId : null,
        needsDictionaryResolution: Number.isFinite(dictionaryId) && dictionaryId > 0,
        values,
      });
    } else if (attr.is_required === true) {
      missingRequired.push({
        attributeId,
        attributeName: String(attr.name || ''),
        standardKey,
        reason: 'no_source_standard_value',
      });
    }
  }
  return { candidates, missingRequired };
}

export function isOzonCredentialAuthError(err: unknown): boolean {
  const message = String((err as any)?.message || err || '');
  return /\b(?:401|403)\b|api-?key\s+is\s+deactivated|invalid\s+api-?key|invalid\s+client-?id|unauthorized|permission\s+denied/i.test(message);
}

export interface CategoryAspectAttrDef {
  id: number;
  name?: string | null;
  is_aspect?: boolean | null;
  dictionary_id?: number | null;
}

export function disambiguateOzonVariantGroupAspects(
  items: Array<{
    offer_id?: string;
    _sourceItemId?: string | null;
    _sourceModelId?: string | null;
    _sourceVariantSku?: string | null;
    _isVariantItem?: boolean;
    _variantAttrs?: Record<string, string | undefined>;
    attributes: Array<{ id: number; complex_id?: number; values: Array<{ value: string; dictionary_value_id?: number }> }>;
  }>,
  categoryAttrDefs: CategoryAspectAttrDef[],
): number {
  if (!Array.isArray(items) || items.length < 2) return 0;

  const has8292 = categoryAttrDefs.some((a) => Number(a.id) === 8292);
  const has9048 = categoryAttrDefs.some((a) => Number(a.id) === 9048);
  const aspectDefs = categoryAttrDefs.filter((a) => a.is_aspect === true);
  const aspectIds = aspectDefs.map((a) => Number(a.id)).sort((a, b) => a - b);

  // Preferred free-text aspect attribute to resolve duplicate aspect combinations
  const freeTextAspectDef =
    aspectDefs.find((a) => Number(a.id) === 10097 && (!a.dictionary_id || Number(a.dictionary_id) === 0))
    || aspectDefs.find((a) => Number(a.id) === 9533 && (!a.dictionary_id || Number(a.dictionary_id) === 0))
    || aspectDefs.find((a) => !a.dictionary_id || Number(a.dictionary_id) === 0)
    || categoryAttrDefs.find((a) => Number(a.id) === 10097 && (!a.dictionary_id || Number(a.dictionary_id) === 0))
    || null;

  // Bucket multi-variant items belonging to the same source item / merge group
  const groups = new Map<string, typeof items>();
  for (const item of items) {
    if (!item._isVariantItem && !item._sourceItemId) continue;
    const g8292 = item.attributes.find((a) => Number(a.id) === 8292)?.values?.[0]?.value?.trim();
    const g9048 = item.attributes.find((a) => Number(a.id) === 9048)?.values?.[0]?.value?.trim();
    const key = item._sourceItemId
      ? `src:${item._sourceItemId}`
      : (g8292 ? `8292:${g8292}` : (g9048 ? `9048:${g9048}` : ''));
    if (!key) continue;
    const bucket = groups.get(key) || [];
    bucket.push(item);
    groups.set(key, bucket);
  }

  let disambiguatedCount = 0;

  for (const bucket of groups.values()) {
    if (bucket.length < 2) continue;

    // 1) Guarantee all items in the multi-variant group carry the exact same category-supported merge attribute (8292 / 9048)
    const canonicalGroupId = String(
      bucket[0]?._sourceModelId
      || bucket.map((it) => it.attributes.find((a) => Number(a.id) === 8292)?.values?.[0]?.value?.trim()).find(Boolean)
      || bucket.map((it) => it.attributes.find((a) => Number(a.id) === 9048)?.values?.[0]?.value?.trim()).find(Boolean)
      || `model-${bucket[0]?._sourceItemId || 'group'}`,
    ).trim();

    if (canonicalGroupId) {
      for (const item of bucket) {
        if (has8292) {
          item.attributes = item.attributes.filter((a) => Number(a.id) !== 8292);
          item.attributes.push({ id: 8292, complex_id: 0, values: [{ value: canonicalGroupId, dictionary_value_id: 0 }] });
        }
        if (has9048 && !has8292) {
          item.attributes = item.attributes.filter((a) => Number(a.id) !== 9048);
          item.attributes.push({ id: 9048, complex_id: 0, values: [{ value: canonicalGroupId, dictionary_value_id: 0 }] });
        }
      }
    }

    if (!aspectIds.length || !freeTextAspectDef) continue;

    const aspectSignature = (item: (typeof bucket)[number]): string =>
      aspectIds
        .map((id) => {
          const found = item.attributes.find((a) => Number(a.id) === id);
          const vals = (found?.values || [])
            .map((v) => String(v.dictionary_value_id || v.value || '').trim().toLowerCase())
            .filter(Boolean)
            .sort()
            .join(',');
          return `${id}:${vals}`;
        })
        .join('|');

    const seenSignatures = new Set<string>();
    const collisionCounts = new Map<string, number>();

    for (const item of bucket) {
      const sig = aspectSignature(item);
      if (!seenSignatures.has(sig)) {
        seenSignatures.add(sig);
        collisionCounts.set(sig, 1);
        continue;
      }

      const nextIndex = (collisionCounts.get(sig) || 1) + 1;
      collisionCounts.set(sig, nextIndex);

      const targetId = Number(freeTextAspectDef.id);
      const existingText = String(item.attributes.find((a) => Number(a.id) === targetId)?.values?.[0]?.value || '').trim();
      const baseColorText = String(item.attributes.find((a) => Number(a.id) === 10096)?.values?.[0]?.value || '').trim();
      const rawVariantHint = Object.values(item._variantAttrs || {})
        .map((v) => String(v || '').trim())
        .filter((v) => v && !/[一-鿿]/.test(v))
        .join(' / ');

      const baseLabel = existingText || rawVariantHint || baseColorText || 'вариант';
      let candidate = rawVariantHint && rawVariantHint !== existingText && !seenSignatures.has(`${sig}#${rawVariantHint.toLowerCase()}`)
        ? rawVariantHint
        : `${baseLabel} (${nextIndex})`;

      // Ensure final signature after injecting targetId is strictly unique within the group
      let attempt = nextIndex;
      while (true) {
        const nextAttrs = item.attributes.filter((a) => Number(a.id) !== targetId);
        nextAttrs.push({ id: targetId, complex_id: 0, values: [{ value: candidate, dictionary_value_id: 0 }] });
        const testSig = aspectIds
          .map((id) => {
            const found = nextAttrs.find((a) => Number(a.id) === id);
            const vals = (found?.values || [])
              .map((v) => String(v.dictionary_value_id || v.value || '').trim().toLowerCase())
              .filter(Boolean)
              .sort()
              .join(',');
            return `${id}:${vals}`;
          })
          .join('|');
        if (!seenSignatures.has(testSig)) {
          item.attributes = nextAttrs;
          seenSignatures.add(testSig);
          disambiguatedCount++;
          break;
        }
        attempt++;
        candidate = `${baseLabel} (${attempt})`;
      }
    }
  }

  return disambiguatedCount;
}

export type SourceStandardOzonPublishAttributeInput = {
  standard: Record<string, any>;
  categoryAttrs: SourceStandardOzonAttributeDef[] | null | undefined;
  existingAttributes?: Array<{ id: number; complex_id?: number; values?: any[] }> | null | undefined;
  getAttributeDictValues?: (attributeId: number, candidate: SourceStandardOzonAttributePlanCandidate) => Promise<OzonDictionaryEntry[]> | OzonDictionaryEntry[];
};

export type SourceStandardOzonPublishAttributeApplied = {
  standardKey: SourceStandardOzonAttributeKey;
  attributeId: number;
  attributeName: string;
  matchType: 'exact' | 'split' | 'partial' | 'text-fallback' | 'empty';
  valueCount: number;
};

export async function buildSourceStandardOzonPublishAttributes(input: SourceStandardOzonPublishAttributeInput): Promise<{
  attributes: Array<{ id: number; complex_id: number; values: OzonResolvedAttributeValue[] }>;
  applied: SourceStandardOzonPublishAttributeApplied[];
  missingRequired: SourceStandardOzonAttributePlanGap[];
}> {
  const existingAttributes = Array.isArray(input.existingAttributes) ? input.existingAttributes : [];
  const plan = buildSourceStandardOzonAttributePlan(input.standard || {}, input.categoryAttrs, existingAttributes);
  const attributes: Array<{ id: number; complex_id: number; values: OzonResolvedAttributeValue[] }> = [];
  const applied: SourceStandardOzonPublishAttributeApplied[] = [];

  for (const candidate of plan.candidates) {
    const dictionaryId = Number(candidate.dictionaryId);
    let resolvedValues: OzonResolvedAttributeValue[] = [];
    let matchType: SourceStandardOzonPublishAttributeApplied['matchType'] = 'text-fallback';

    if (Number.isFinite(dictionaryId) && dictionaryId > 0 && input.getAttributeDictValues) {
      const dict = await input.getAttributeDictValues(candidate.attributeId, candidate);
      const allowTextFallback = false;
      const allowPartialDictionaryValues = candidate.standardKey === 'colors';
      const collected: OzonResolvedAttributeValue[] = [];
      for (const value of candidate.values) {
        const resolved = resolveOzonDictionaryAttributeValues(value, dict, {
          allowTextFallback,
          allowPartialDictionaryValues,
        });
        matchType = resolved.matchType;
        for (const item of resolved.values) {
          if (!collected.some((existing) => existing.dictionary_value_id === item.dictionary_value_id)) collected.push(item);
        }
      }
      if (!collected.length && candidate.standardKey === 'gender' && candidate.values.some((value) => normalizeOzonDictionaryText(value) === 'унисекс')) {
        collected.push(...resolveUnisexAdultGenderDictionaryValues(dict));
        if (collected.length) matchType = 'exact';
      }
      resolvedValues = collected;
    } else if (!Number.isFinite(dictionaryId) || dictionaryId <= 0) {
      resolvedValues = candidate.values
        .map((value) => sanitizeOzonAttrText(value))
        .filter((value) => value && !containsCjkText(value))
        .map((value) => ({ value, dictionary_value_id: 0 }));
    }

    if (!resolvedValues.length) continue;
    attributes.push({
      id: candidate.attributeId,
      complex_id: 0,
      values: resolvedValues,
    });
    applied.push({
      standardKey: candidate.standardKey,
      attributeId: candidate.attributeId,
      attributeName: candidate.attributeName,
      matchType,
      valueCount: resolvedValues.length,
    });
  }

  return { attributes, applied, missingRequired: plan.missingRequired };
}
