import { sanitizeSourceStandardSizeValues } from 'shared/source-standard-attributes';
import {
  cleanPublishName,
  containsCjkText,
  containsRussianText,
  hasSuspiciousPublishName,
  lowercaseCyrillicVariantPart,
  TITLE_STOP_WORDS,
  variantWordCount,
} from '../../services/collect-title-normalizer.js';

export const DESCRIPTION_MAX_LENGTH = 5000;

export const OZON_VARIANT_ATTR_NAME_BY_ID: Record<number, string> = {
  10096: 'Цвет',
  10097: 'Название цвета',
  4295: 'Российский размер',
  9533: 'Размер производителя',
  9688: 'Размер производителя',
  9689: 'Российский размер',
  9695: 'Российский размер',
};

const OZON_MARKETING_WORD_RE = /(^|[^\p{L}\p{N}])(?:100%\s*оригинал\p{L}*|проверен\p{L}*|оригинал\p{L}*|original|verified|authentic)(?=$|[^\p{L}\p{N}])/giu;
const OZON_COLOR_TOKEN_RE = /^(?:бел|черн|красн|син|голуб|зел[её]н|желт|розов|фиолет|сер|беж|корич|хаки|бирюз|салатов|графит|серебрист|серебр|золот|оранж|бордов|молочн|крем|оливк|сиренев|лилов|изумруд|лаванд|мятн|пудров|коралл|терракот|персиков|бронз|сапфир|верблюд)\p{L}*$/iu;
const OZON_COLOR_PREFIX_RE = /^(?:светло|темно|тёмно|ярко|нежно|бледно|пастельно|дымчато)$/iu;
const OZON_COMPOUND_COLOR_PREFIX_RE = /^(?:бело|черно|чёрно|красно|сине|голубо|зелено|зелёно|желто|жёлто|розово|фиолетово|серо|бежево|коричнево|бирюзово|салатово|графитово|серебристо|золотисто|оранжево|бордово|молочно|кремово|оливково|сиренево|лилово|изумрудно|лавандово|мятно|пудрово|кораллово|терракотово|персиково|бронзово|винно)$/iu;
const OZON_COLOR_TAIL_RE = /^(?:сапфир|матов\p{L}*|глянцев\p{L}*|жемчуж\p{L}*|перламутр\p{L}*|металлик\p{L}*|металлическ\p{L}*|мрамор\p{L}*|меланж\p{L}*|карбон\p{L}*|неон\p{L}*|хамелеон\p{L}*)$/iu;
const OZON_COLOR_NOISE_RE = /^(?:хлопок|лен|лён|шерсть|кожа|замша|шелк|шёлк|сатин|атлас|полиэстер|вискоза|кашемир|акрил|для|на|с|со|и|по|из|от|к)$/iu;

const SOURCE_COLOR_TO_OZON: Array<[RegExp, string]> = [
  [/酒红|枣红|葡萄红/i, 'бордовый'],
  [/浅蓝|天蓝|湖蓝/i, 'голубой'],
  [/深蓝|藏青|宝蓝/i, 'синий'],
  [/米白|乳白|奶白|象牙白/i, 'молочный'],
  [/咖啡|棕|褐|驼/i, 'коричневый'],
  [/卡其/i, 'хаки'],
  [/米色|杏色|裸色|肤色/i, 'бежевый'],
  [/灰/i, 'серый'],
  [/白/i, 'белый'],
  [/黑/i, 'черный'],
  [/红/i, 'красный'],
  [/绿/i, 'зеленый'],
  [/蓝/i, 'синий'],
  [/黄/i, 'желтый'],
  [/粉/i, 'розовый'],
  [/紫/i, 'фиолетовый'],
  [/橙/i, 'оранжевый'],
];

const SOURCE_MATERIAL_TO_OZON: Array<[RegExp, string]> = [
  [/色丁|satin/i, 'Сатин'],
  [/乳胶|latex|латекс/i, 'Латекс'],
  [/聚酯纤维|涤纶|полиэстер|polyester/i, 'Полиэстер'],
  [/棉|хлопок|cotton/i, 'Хлопок'],
  [/锦纶|尼龙|nylon|полиамид/i, 'Полиамид'],
  [/氨纶|spandex|эластан/i, 'Эластан'],
  [/蕾丝|lace|кружев/i, 'Кружево'],
  [/真丝|桑蚕丝|silk|шелк|шёлк/i, 'Шелк'],
  [/粘纤|粘胶|viscose|вискоз/i, 'Вискоза'],
];

export type VariantPublishSanitizeOptions = { variantIndex?: number };

export function normalizeOzonDictionaryText(value: unknown): string {
  return String(value || '')
    .normalize('NFKC')
    .toLocaleLowerCase('ru-RU')
    .replace(/ё/g, 'е')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeVariantConflictValue(value: unknown): string {
  return cleanPublishName(value)
    .toLocaleLowerCase('ru-RU')
    .replace(/ё/g, 'е')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function splitOzonCompositeDictionaryValue(value: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const rawPart of value.split(/\s*(?:,|;|\+|，|、|；|&)\s*/u)) {
    const part = rawPart.trim();
    const key = normalizeOzonDictionaryText(part);
    if (!part || !key || seen.has(key)) continue;
    seen.add(key);
    out.push(part);
  }
  return out;
}

function hasVolumeInTitle(value: string): boolean {
  return /(^|[^\p{L}\p{N}])\d{1,5}(?:[,.]\d+)?\s*(?:мл|ml)($|[^\p{L}])/iu.test(value);
}

function isRedundantVolumeVariantTitlePart(base: string, rawName: string, rawValue: string): boolean {
  if (!/(об[ъь]?е?м|volume|мл|ml)/iu.test(rawName)) return false;
  if (!hasVolumeInTitle(base)) return false;
  return /^\s*\d{1,5}(?:[,.]\d+)?\s*$/u.test(String(rawValue || ''));
}

function isColorLikeVariantName(name: unknown): boolean {
  return /цвет|color|colour/i.test(String(name || ''));
}

export function isStrictColorVariantName(name: unknown): boolean {
  const normalized = normalizeOzonDictionaryText(name);
  return normalized === 'цвет' || normalized === 'color' || normalized === 'colour';
}

function isColorNameVariantName(name: unknown): boolean {
  const normalized = normalizeOzonDictionaryText(name);
  return normalized === 'название цвета'
    || normalized === 'color name'
    || normalized === 'colour name';
}

function stripOzonMarketingWords(value: unknown): string {
  return String(value || '')
    .normalize('NFKC')
    .replace(OZON_MARKETING_WORD_RE, '$1');
}

export function sanitizeOzonAttrText(value: unknown): string {
  return stripOzonMarketingWords(value)
    .replace(/[ \t\f\v\r]+/g, ' ')
    .replace(/\s*\/\s*/g, ' / ')
    .replace(/\s*([,;])\s*/g, '$1 ')
    .replace(/\s*-\s*/g, '-')
    .replace(/\s+/g, ' ')
    .replace(/\s+([,;])/g, '$1')
    .replace(/([,;]){2,}/g, '$1')
    .replace(/[,;]\s*$/g, '')
    .trim();
}

function sanitizeOzonDescriptionText(value: unknown): string {
  return stripOzonMarketingWords(value)
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t\f\v]+/g, ' ')
    .replace(/\s*\n\s*/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function normalizeColorToken(value: string): string {
  return value
    .replace(/^[^\p{L}\p{N}]+/gu, '')
    .replace(/[^\p{L}\p{N}-]+$/gu, '')
    .trim();
}

function isColorToken(value: string): boolean {
  if (OZON_COLOR_TOKEN_RE.test(value)) return true;
  const parts = value.split('-').map((part) => part.trim()).filter(Boolean);
  if (parts.length < 2) return false;
  if (OZON_COLOR_PREFIX_RE.test(parts[0] || '')) {
    const tail = parts.slice(1).join('-');
    if (tail && isColorToken(tail)) return true;
  }
  return parts.every((part, index) => (
    OZON_COLOR_TOKEN_RE.test(part)
    || (index < parts.length - 1 && OZON_COMPOUND_COLOR_PREFIX_RE.test(part))
  ));
}

function isAllowedColorTail(value: string): boolean {
  if (!value || /\d/u.test(value)) return false;
  if (OZON_COLOR_NOISE_RE.test(value)) return false;
  return OZON_COLOR_TAIL_RE.test(value) || /^[\p{L}-]{3,}$/u.test(value);
}

function colorFamilyKey(value: unknown): string {
  const tokens = sanitizeOzonAttrText(value)
    .split(/[\s-]+/u)
    .map((part) => normalizeColorToken(part))
    .filter(Boolean);
  for (const token of tokens) {
    if (OZON_COLOR_PREFIX_RE.test(token) || OZON_COMPOUND_COLOR_PREFIX_RE.test(token)) continue;
    if (OZON_COLOR_TOKEN_RE.test(token)) return normalizeOzonDictionaryText(token);
  }
  return '';
}

function colorSpecificity(value: unknown): number {
  const text = sanitizeOzonAttrText(value);
  if (!text) return 0;
  const tokens = text
    .split(/[\s-]+/u)
    .map((part) => normalizeColorToken(part))
    .filter(Boolean);
  const family = colorFamilyKey(text);
  if (!family) return 0;
  const meaningful = tokens.filter((token) => !OZON_COLOR_PREFIX_RE.test(token) && !OZON_COMPOUND_COLOR_PREFIX_RE.test(token));
  if (meaningful.length > 1) return 2;
  return /[\s-]/u.test(text) ? 2 : 1;
}

function compactColorSegments(segments: string[]): string[] {
  const rows = segments.map((segment) => ({
    segment,
    family: colorFamilyKey(segment),
    specificity: colorSpecificity(segment),
  }));
  const seen = new Set<string>();
  const out: string[] = [];
  for (const row of rows) {
    const key = normalizeOzonDictionaryText(row.segment);
    if (!key || seen.has(key)) continue;
    if (row.family && rows.some((other) => (
      other !== row
      && other.family === row.family
      && other.specificity > row.specificity
    ))) {
      continue;
    }
    seen.add(key);
    out.push(row.segment);
  }
  return out;
}

function colorNameRepeatsColorFamily(colorValue: unknown, colorNameValue: unknown): boolean {
  const colorNameFamily = colorFamilyKey(colorNameValue);
  if (!colorNameFamily) return false;
  return splitOzonCompositeDictionaryValue(sanitizeOzonAttrText(colorValue))
    .some((part) => colorFamilyKey(part) === colorNameFamily);
}

function extractSafeColorSegment(value: string): string {
  const text = sanitizeOzonAttrText(value);
  if (!text || containsCjkText(text) || isLikelyDescriptiveColorVariantValue(text)) return '';

  const tokens = text
    .split(/\s+/)
    .map((part) => normalizeColorToken(part))
    .filter(Boolean);
  if (!tokens.length) return '';

  const firstColorIndex = tokens.findIndex((token) => isColorToken(token));
  if (firstColorIndex < 0) return '';

  if (firstColorIndex === 1 && OZON_COLOR_PREFIX_RE.test(tokens[0] || '')) {
    return `${tokens[0]} ${tokens[1]}`;
  }

  if (firstColorIndex === 1 && OZON_COMPOUND_COLOR_PREFIX_RE.test(tokens[0] || '')) {
    return `${tokens[0]}-${tokens[1]}`;
  }

  if (firstColorIndex === 0) {
    if (tokens.length >= 2 && OZON_COMPOUND_COLOR_PREFIX_RE.test(tokens[0] || '') && isColorToken(tokens[1] || '')) {
      return `${tokens[0]}-${tokens[1]}`;
    }
    if (tokens.length >= 2 && isAllowedColorTail(tokens[1] || '')) {
      return `${tokens[0]} ${tokens[1]}`;
    }
    return tokens[0] || '';
  }

  return tokens[firstColorIndex] || '';
}

export function extractSafeColorValue(value: unknown): string {
  const colors = splitOzonCompositeDictionaryValue(sanitizeOzonAttrText(value))
    .map((part) => extractSafeColorSegment(part))
    .filter(Boolean);
  return compactColorSegments(colors).join(', ');
}

function isAllowedStrictOzonColorTail(value: string): boolean {
  if (!value || /\d/u.test(value)) return false;
  if (OZON_COLOR_NOISE_RE.test(value)) return false;
  return OZON_COLOR_TAIL_RE.test(value);
}

function extractStrictOzonColorSegment(value: string): string {
  const text = sanitizeOzonAttrText(value);
  if (!text || containsCjkText(text) || isLikelyDescriptiveColorVariantValue(text)) return '';

  const tokens = text
    .split(/\s+/)
    .map((part) => normalizeColorToken(part))
    .filter(Boolean);
  if (!tokens.length) return '';

  const firstColorIndex = tokens.findIndex((token) => isColorToken(token));
  if (firstColorIndex < 0) return '';

  if (firstColorIndex === 1 && OZON_COLOR_PREFIX_RE.test(tokens[0] || '')) {
    return `${tokens[0]} ${tokens[1]}`;
  }

  if (firstColorIndex === 1 && OZON_COMPOUND_COLOR_PREFIX_RE.test(tokens[0] || '')) {
    return `${tokens[0]}-${tokens[1]}`;
  }

  if (firstColorIndex === 0) {
    if (tokens.length >= 2 && OZON_COMPOUND_COLOR_PREFIX_RE.test(tokens[0] || '') && isColorToken(tokens[1] || '')) {
      return `${tokens[0]}-${tokens[1]}`;
    }
    if (tokens.length >= 2 && isAllowedStrictOzonColorTail(tokens[1] || '')) {
      return `${tokens[0]} ${tokens[1]}`;
    }
    return tokens[0] || '';
  }

  return tokens[firstColorIndex] || '';
}

export function extractStrictOzonColorValue(value: unknown): string {
  const colors = splitOzonCompositeDictionaryValue(sanitizeOzonAttrText(value))
    .map((part) => extractStrictOzonColorSegment(part))
    .filter(Boolean);
  return compactColorSegments(colors).join(', ');
}

export function isLikelyDescriptiveColorVariantValue(value: unknown): boolean {
  const text = sanitizeOzonAttrText(value);
  if (!text || containsCjkText(text)) return false;
  if (/(?:\d+\s*[xх*]\s*\d+|\d+(?:[,.]\d+)?\s*(?:см|mm|мм))/iu.test(text)) return true;
  if (/(?:аксессуар|фото|держател|инструмент|мойк|раковин|кухн|набор|кукла|толщин|покрыти|монтажн)/iu.test(text)) return true;
  const words = variantWordCount(text);
  if (words >= 5) return true;
  if (text.length >= 36 && words >= 4) return true;
  return false;
}

function normalizeCodeLikeVariantLabel(value: unknown): string {
  const text = sanitizeOzonAttrText(value);
  if (!text || containsCjkText(text)) return '';
  if (/https?:\/\/|www\.|@/iu.test(text)) return '';
  if (isLikelyDescriptiveColorVariantValue(text)) return '';
  const compact = text.replace(/\s+/g, '');
  const match = compact.match(/^([a-z]{1,6})[-_](\d{1,4}[a-z]?)$/iu);
  if (!match?.[1] || !match[2]) return '';
  return `${match[1].toLocaleUpperCase('ru-RU')}-${match[2].toLocaleUpperCase('ru-RU')}`;
}

function sanitizeSupplementalVariantAttrValue(value: unknown): string {
  const text = sanitizeOzonAttrText(value);
  if (!text || containsCjkText(text)) return '';
  if (/https?:\/\/|www\.|@/iu.test(text)) return '';
  const words = variantWordCount(text);
  if (words >= 5) return '';
  if (text.length > 40) return '';
  return text;
}

function normalizeStructuredSupplementalVariantValue(value: unknown): string {
  const text = sanitizeOzonAttrText(value);
  if (!text || containsCjkText(text)) return '';
  if (/https?:\/\/|www\.|@/iu.test(text)) return '';

  const exactColor = extractSafeColorValue(text);
  if (exactColor && normalizeOzonDictionaryText(exactColor) === normalizeOzonDictionaryText(text)) {
    return exactColor;
  }

  const dimension = text.match(/^(\d{1,4}(?:[,.]\d+)?)\s*[xх*×]\s*(\d{1,4}(?:[,.]\d+)?)\s*(см|cm)?$/iu);
  if (dimension?.[1] && dimension[2]) {
    const first = dimension[1].replace(',', '.');
    const second = dimension[2].replace(',', '.');
    const unit = dimension[3] ? ' см' : '';
    return `${first}x${second}${unit}`;
  }

  const type = text.match(/^(?:тип|type|вариант|variant|style|стиль|модель)\s*[-#№]?\s*([a-zа-я]?\d{1,3}|[a-zа-я])$/iu);
  if (type?.[1]) return `Тип ${type[1].toLocaleUpperCase('ru-RU')}`;

  return '';
}

function neutralSupplementalVariantLabel(options?: VariantPublishSanitizeOptions): string {
  const index = Number(options?.variantIndex);
  const suffix = Number.isInteger(index) && index >= 0 ? index + 1 : 1;
  return `Тип ${suffix}`;
}

function sanitizeSupplementalVariantTitleValue(value: unknown): string {
  return normalizeStructuredSupplementalVariantValue(value);
}

function sanitizeSupplementalVariantAttrValueForOzonPublish(value: unknown, options?: VariantPublishSanitizeOptions): string {
  const structured = normalizeStructuredSupplementalVariantValue(value);
  if (structured) return structured;
  const codeLike = normalizeCodeLikeVariantLabel(value);
  if (codeLike) return codeLike;
  const text = sanitizeSupplementalVariantAttrValue(value);
  return text ? neutralSupplementalVariantLabel(options) : '';
}

function sanitizeVariantAttrValueForPublish(name: unknown, value: unknown): string {
  if (isStrictColorVariantName(name)) return extractSafeColorValue(value) || normalizeCodeLikeVariantLabel(value);
  if (isColorNameVariantName(name)) return sanitizeSupplementalVariantAttrValue(value);
  if (isColorLikeVariantName(name)) return extractSafeColorValue(value);
  return sanitizeOzonAttrText(value);
}

function sanitizeVariantAttrValueForOzonPublish(
  name: unknown,
  value: unknown,
  options?: VariantPublishSanitizeOptions,
): string {
  if (isStrictColorVariantName(name)) return extractStrictOzonColorValue(value);
  if (isColorNameVariantName(name)) return sanitizeSupplementalVariantAttrValueForOzonPublish(value, options);
  if (isColorLikeVariantName(name)) return extractStrictOzonColorValue(value);
  return sanitizeOzonAttrText(value);
}

function sourceVariantAttrKind(name: unknown): 'color' | 'size' | null {
  const text = String(name || '').normalize('NFKC').trim();
  if (/颜色|色号|颜色分类/i.test(text)) return 'color';
  if (/尺码|尺寸|规格/i.test(text)) return 'size';
  return null;
}

function translateSourceColorSegmentToOzon(value: unknown): string {
  const text = sanitizeOzonAttrText(value);
  if (!text) return '';
  if (!containsCjkText(text)) return extractStrictOzonColorValue(text) || extractSafeColorValue(text);
  for (const [pattern, color] of SOURCE_COLOR_TO_OZON) {
    if (pattern.test(text)) return color;
  }
  return '';
}

export function translateSourceColorValueToOzon(value: unknown): string {
  const text = sanitizeOzonAttrText(value);
  if (!text) return '';
  if (!containsCjkText(text)) return extractStrictOzonColorValue(text) || extractSafeColorValue(text);
  const parts = text.split(/[,，、;；/|\s]+/u).map((part) => part.trim()).filter(Boolean);
  const colors = compactColorSegments(parts.map(translateSourceColorSegmentToOzon).filter(Boolean));
  return colors.join(', ');
}

export function translateSourceMaterialValueToOzon(value: unknown): string {
  const text = sanitizeOzonAttrText(value);
  if (!text) return '';
  for (const [pattern, material] of SOURCE_MATERIAL_TO_OZON) {
    if (pattern.test(text)) return material;
  }
  return text;
}

function extractSourceApparelSizeToken(value: unknown): string {
  const text = String(value || '').normalize('NFKC').trim();
  const match = text.match(/^(\d+\s*XL|XXXXL|XXXL|XXL|XL|XS|L|M|S|均码)(?=\s|\d|[-_/、,，()[\]【】]|斤|公斤|kg|кг|$)/i)
    || text.match(/^(\d{2,3})$/i);
  if (!match?.[1]) return '';
  return match[1].replace(/\s+/g, '').toUpperCase();
}

function sanitizeSourceSizeVariantValue(value: unknown): string {
  for (const candidate of sanitizeSourceStandardSizeValues([value])) {
    const sizeToken = extractSourceApparelSizeToken(candidate);
    if (sizeToken) return sizeToken === '均码' ? 'Универсальный' : sizeToken;
    const text = sanitizeOzonAttrText(candidate);
    if (text && !containsCjkText(text)) return text;
  }
  return '';
}

export function sourceInternationalSizeToRussianSize(value: unknown): string {
  const text = sanitizeSourceSizeVariantValue(value);
  if (/^(?:均码|one\s*size|one-size|universal|универсальн\p{L}*|os)$/iu.test(text)) return 'Универсальный';
  const upperText = text.toUpperCase();
  const normalized = upperText.replace(/\s+/g, '');
  const map: Record<string, string> = {
    XS: '44',
    S: '46',
    M: '48',
    L: '50',
    XL: '52',
    XXL: '54',
    '2XL': '54',
    XXXL: '56',
    '3XL': '56',
    XXXXL: '58',
    '4XL': '58',
  };
  return map[normalized] || text;
}

function sanitizeVariantAttrValueForTitle(name: unknown, value: unknown): string {
  if (isStrictColorVariantName(name)) {
    const color = extractSafeColorValue(value);
    return splitOzonCompositeDictionaryValue(color).length > 3 ? '' : color;
  }
  if (isColorNameVariantName(name)) return sanitizeSupplementalVariantTitleValue(value);
  if (isColorLikeVariantName(name)) return extractSafeColorValue(value);
  return sanitizeVariantAttrValueForPublish(name, value);
}

export function normalizeVariantTitleParts(variantAttrs?: Record<string, string>, includeColorLabel = false, base = ''): string[] {
  if (!variantAttrs || !Object.keys(variantAttrs).length) return [];
  const parts: string[] = [];
  const seen = new Set<string>();
  const colorValue = Object.entries(variantAttrs)
    .filter(([name]) => isStrictColorVariantName(name))
    .map(([, value]) => sanitizeVariantAttrValueForTitle('Цвет', value))
    .filter(Boolean)
    .join(', ');
  for (const [rawName, rawValue] of Object.entries(variantAttrs)) {
    if (isRedundantVolumeVariantTitlePart(base, rawName, rawValue)) continue;
    if (isColorNameVariantName(rawName) && colorNameRepeatsColorFamily(colorValue, rawValue)) continue;
    const value = sanitizeVariantAttrValueForTitle(rawName, rawValue);
    if (isStrictColorVariantName(rawName) && isLikelyDescriptiveColorVariantValue(rawValue) && !value) continue;
    if (!value) continue;
    if (containsCjkText(value)) continue;
    const part = includeColorLabel && isStrictColorVariantName(rawName)
      ? cleanPublishName(`${value} цвет`)
      : lowercaseCyrillicVariantPart(value);
    const key = part.toLocaleLowerCase('ru-RU').replace(/[^\p{L}\p{N}]+/gu, '');
    if (!key || seen.has(key)) continue;
    seen.add(key);
    parts.push(part);
  }
  return parts.slice(0, 4);
}

export function sanitizeVariantAttrsForPublish(variantAttrs?: Record<string, string>): Record<string, string> {
  if (!variantAttrs || typeof variantAttrs !== 'object') return {};
  const out: Record<string, string> = {};
  for (const [rawName, rawValue] of Object.entries(variantAttrs)) {
    const name = String(rawName || '').trim();
    const value = sanitizeVariantAttrValueForPublish(name, rawValue);
    if (!name || !value) continue;
    if (containsCjkText(name) || containsCjkText(value)) continue;
    out[name] = value;
  }
  return out;
}

export function sanitizeVariantAttrsForOzonPublish(
  variantAttrs?: Record<string, string>,
  options?: VariantPublishSanitizeOptions,
): Record<string, string> {
  if (!variantAttrs || typeof variantAttrs !== 'object') return {};
  const out: Record<string, string> = {};
  for (const [rawName, rawValue] of Object.entries(variantAttrs)) {
    const name = String(rawName || '').trim();
    const sourceKind = sourceVariantAttrKind(name);
    if (sourceKind === 'color' || (isStrictColorVariantName(name) && containsCjkText(rawValue))) {
      const value = translateSourceColorValueToOzon(rawValue);
      if (value) {
        out['Цвет'] = value;
      }
      continue;
    }
    if (sourceKind === 'size') {
      const value = sanitizeSourceSizeVariantValue(rawValue);
      if (value) {
        out['Российский размер'] = sourceInternationalSizeToRussianSize(value);
        out['Размер производителя'] = value;
      }
      continue;
    }
    const value = sanitizeVariantAttrValueForOzonPublish(name, rawValue, options);
    if (!value && isStrictColorVariantName(name)) {
      const codeLike = normalizeCodeLikeVariantLabel(rawValue);
      if (codeLike) {
        out['Название цвета'] = codeLike;
        continue;
      }
      if (sanitizeSupplementalVariantAttrValue(rawValue)) {
        out['Название цвета'] = sanitizeSupplementalVariantAttrValueForOzonPublish(rawValue, options);
        continue;
      }
    }
    if (!name || !value) continue;
    if (containsCjkText(name) || containsCjkText(value)) continue;
    out[name] = value;
  }
  return out;
}

export function sanitizeVariantAttrSetsForOzonPublish(
  variantAttrSets?: Array<Record<string, string> | null | undefined>,
): Record<string, string>[] {
  const inputs = Array.isArray(variantAttrSets) ? variantAttrSets : [];
  const sanitized = inputs.map((attrs, index) => sanitizeVariantAttrsForOzonPublish(
    attrs && typeof attrs === 'object' ? attrs : undefined,
    { variantIndex: index },
  ));

  for (let index = 0; index < sanitized.length; index += 1) {
    const attrs = sanitized[index]!;
    if (Object.keys(attrs).some((name) => isColorNameVariantName(name))) continue;
    const rawAttrs = inputs[index];
    if (!rawAttrs || typeof rawAttrs !== 'object') continue;
    const rawColorEntry = Object.entries(rawAttrs).find(([name]) => isStrictColorVariantName(name));
    const safeColorEntry = Object.entries(attrs).find(([name]) => isStrictColorVariantName(name));
    if (!rawColorEntry || !safeColorEntry) continue;
    const rawColorKey = normalizeOzonDictionaryText(rawColorEntry[1]);
    const safeColorKey = normalizeOzonDictionaryText(safeColorEntry[1]);
    const translatedSourceColorKey = containsCjkText(rawColorEntry[1])
      ? normalizeOzonDictionaryText(translateSourceColorValueToOzon(rawColorEntry[1]))
      : '';
    if (translatedSourceColorKey && translatedSourceColorKey === safeColorKey) continue;
    if (rawColorKey && safeColorKey && rawColorKey !== safeColorKey) {
      attrs['Название цвета'] = neutralSupplementalVariantLabel({ variantIndex: index });
    }
  }

  const occupiedColorNames = new Set<string>();
  const needsNeutralColorName: Array<{ index: number; name: string }> = [];

  function nextNeutralColorName(): string {
    let suffix = 1;
    let label = `Тип ${suffix}`;
    while (occupiedColorNames.has(normalizeOzonDictionaryText(label))) {
      suffix += 1;
      label = `Тип ${suffix}`;
    }
    occupiedColorNames.add(normalizeOzonDictionaryText(label));
    return label;
  }

  for (let index = 0; index < sanitized.length; index += 1) {
    const attrs = sanitized[index]!;
    const colorNameEntry = Object.entries(attrs).find(([name]) => isColorNameVariantName(name));
    if (!colorNameEntry) continue;
    const colorEntry = Object.entries(attrs).find(([name]) => isStrictColorVariantName(name));
    if (colorEntry && colorNameRepeatsColorFamily(colorEntry[1], colorNameEntry[1])) {
      needsNeutralColorName.push({ index, name: colorNameEntry[0] });
      continue;
    }
    const rawAttrs = inputs[index];
    const rawColorNameEntry = rawAttrs && typeof rawAttrs === 'object'
      ? Object.entries(rawAttrs).find(([name]) => isColorNameVariantName(name))
      : null;
    const rawStructured = normalizeStructuredSupplementalVariantValue(rawColorNameEntry?.[1])
      || normalizeCodeLikeVariantLabel(rawColorNameEntry?.[1])
      || normalizeCodeLikeVariantLabel(colorNameEntry[1]);
    const key = normalizeOzonDictionaryText(colorNameEntry[1]);
    if (!key) continue;
    if (rawStructured) {
      occupiedColorNames.add(key);
    } else {
      needsNeutralColorName.push({ index, name: colorNameEntry[0] });
    }
  }

  for (const entry of needsNeutralColorName) {
    sanitized[entry.index]![entry.name] = nextNeutralColorName();
  }

  const duplicateSignatureGroups = new Map<string, number[]>();
  for (let index = 0; index < sanitized.length; index += 1) {
    const attrs = sanitized[index]!;
    if (Object.keys(attrs).some((name) => isColorNameVariantName(name))) continue;
    if (!Object.keys(attrs).some((name) => isStrictColorVariantName(name))) continue;
    const signature = Object.entries(attrs)
      .map(([name, value]) => [cleanPublishName(name), cleanPublishName(value)] as const)
      .filter(([name, value]) => name && value)
      .sort(([a], [b]) => a.localeCompare(b, 'ru-RU'))
      .map(([name, value]) => `${normalizeVariantConflictValue(name)}=${normalizeVariantConflictValue(value)}`)
      .join('|');
    if (!signature) continue;
    const group = duplicateSignatureGroups.get(signature) || [];
    group.push(index);
    duplicateSignatureGroups.set(signature, group);
  }

  for (const indexes of duplicateSignatureGroups.values()) {
    if (indexes.length < 2) continue;
    for (const index of indexes) {
      sanitized[index]!['Название цвета'] = nextNeutralColorName();
    }
  }

  return sanitized;
}

export function sanitizeOzonVariantPublishAttributes<T extends { id: number; complex_id?: number; values: any[] }>(
  attributes: T[] | null | undefined,
  options?: VariantPublishSanitizeOptions,
): T[] {
  if (!Array.isArray(attributes)) return [];
  return attributes
    .map((attr) => {
      const name = OZON_VARIANT_ATTR_NAME_BY_ID[Number(attr.id)] || '';
      if (!name || (!isStrictColorVariantName(name) && !isColorNameVariantName(name))) return attr;
      if (isStrictColorVariantName(name)) {
        const strictValues = Array.isArray(attr.values)
          ? attr.values
            .map((raw) => {
              const value = sanitizeVariantAttrValueForOzonPublish(name, raw?.value, options);
              const dictId = Number(raw?.dictionary_value_id);
              if (!value || !Number.isFinite(dictId) || dictId <= 0) return null;
              return { value, dictionary_value_id: dictId };
            })
            .filter((value): value is { value: string; dictionary_value_id: number } => !!value)
          : [];
        if (strictValues.length) {
          return {
            ...attr,
            values: strictValues,
          } as T;
        }
        return null;
      }
      const rawValue = Array.isArray(attr.values)
        ? attr.values.map((value) => value?.value).filter(Boolean).join(', ')
        : '';
      const value = sanitizeVariantAttrValueForOzonPublish(name, rawValue, options);
      if (!value) return null;
      const originalValue = Array.isArray(attr.values) && attr.values.length === 1
        ? String(attr.values[0]?.value || '').trim()
        : '';
      const nextValue: { value: string; dictionary_value_id?: number } = { value };
      if (normalizeOzonDictionaryText(value) === normalizeOzonDictionaryText(originalValue)) {
        const dictId = Number(attr.values[0]?.dictionary_value_id);
        if (Number.isFinite(dictId) && dictId > 0) nextValue.dictionary_value_id = dictId;
      } else {
        nextValue.dictionary_value_id = 0;
      }
      return {
        ...attr,
        values: [nextValue],
      } as T;
    })
    .filter((attr): attr is T => !!attr);
}

export function sanitizeOzonVariantPublishAttributeSets<T extends { id: number; complex_id?: number; values: any[] }>(
  attributeSets?: Array<T[] | null | undefined>,
): T[][] {
  const inputs = Array.isArray(attributeSets) ? attributeSets : [];
  const sanitized = inputs.map((attributes, index) => sanitizeOzonVariantPublishAttributes(attributes, { variantIndex: index }));
  const occupiedColorNames = new Set<string>();
  const needsNeutralColorName: Array<{ index: number; attrIndex: number }> = [];

  for (let index = 0; index < sanitized.length; index += 1) {
    const attrs = sanitized[index] || [];
    for (let attrIndex = 0; attrIndex < attrs.length; attrIndex += 1) {
      const attr = attrs[attrIndex];
      if (!attr) continue;
      const name = OZON_VARIANT_ATTR_NAME_BY_ID[Number(attr.id)] || '';
      if (!isColorNameVariantName(name)) continue;
      const value = Array.isArray(attr.values) && attr.values.length === 1 ? String(attr.values[0]?.value || '') : '';
      const key = normalizeOzonDictionaryText(value);
      if (!key) continue;
      const rawAttr = Array.isArray(inputs[index]) ? inputs[index]![attrIndex] : null;
      const rawValue = rawAttr && Array.isArray(rawAttr.values)
        ? rawAttr.values.map((item) => item?.value).filter(Boolean).join(', ')
        : '';
      if (normalizeStructuredSupplementalVariantValue(rawValue)) {
        occupiedColorNames.add(key);
      } else {
        needsNeutralColorName.push({ index, attrIndex });
      }
    }
  }

  for (const entry of needsNeutralColorName) {
    let suffix = 1;
    let label = `Тип ${suffix}`;
    while (occupiedColorNames.has(normalizeOzonDictionaryText(label))) {
      suffix += 1;
      label = `Тип ${suffix}`;
    }
    const attr = sanitized[entry.index]?.[entry.attrIndex];
    if (!attr) continue;
    attr.values = [{ value: label, dictionary_value_id: 0 }];
    occupiedColorNames.add(normalizeOzonDictionaryText(label));
  }

  return sanitized;
}

export function findVariantAttributeConflicts(
  variantsInput: unknown,
): Array<{ skus: string[]; attrs: Record<string, string> }> {
  const variants = Array.isArray(variantsInput) ? variantsInput as any[] : [];
  const bySignature = new Map<string, { skus: string[]; attrs: Record<string, string> }>();
  const sanitizedAttrSets = sanitizeVariantAttrSetsForOzonPublish(variants.map((variant) => (
    variant?.attrs && typeof variant.attrs === 'object'
      ? variant.attrs as Record<string, string>
      : undefined
  )));

  for (let index = 0; index < variants.length; index += 1) {
    const variant = variants[index];
    const sku = String(variant?.sku || '').trim();
    if (!sku) continue;
    const attrs = sanitizedAttrSets[index] || {};
    const entries = Object.entries(attrs)
      .map(([name, value]) => [cleanPublishName(name), cleanPublishName(value)] as const)
      .filter(([name, value]) => name && value)
      .sort(([a], [b]) => a.localeCompare(b, 'ru-RU'));
    if (!entries.length) continue;
    const signature = entries
      .map(([name, value]) => `${normalizeVariantConflictValue(name)}=${normalizeVariantConflictValue(value)}`)
      .join('|');
    if (!signature) continue;
    const existing = bySignature.get(signature);
    if (existing) {
      existing.skus.push(sku);
      continue;
    }
    bySignature.set(signature, {
      skus: [sku],
      attrs: Object.fromEntries(entries),
    });
  }

  return Array.from(bySignature.values())
    .filter((entry) => entry.skus.length > 1);
}

function wordKeys(value: string): string[] {
  return cleanPublishName(value)
    .split(/\s+/)
    .map((word) => word.toLocaleLowerCase('ru-RU').replace(/[^\p{L}\p{N}]+/gu, ''))
    .filter(Boolean);
}

function compactRepeatedPublishBase(base: string): string {
  const words = cleanPublishName(base).split(/\s+/).filter(Boolean);
  const out: string[] = [];
  const seen = new Set<string>();
  for (const word of words) {
    const key = word.toLocaleLowerCase('ru-RU').replace(/[^\p{L}\p{N}]+/gu, '');
    if (key.length > 2 && !TITLE_STOP_WORDS.has(key) && seen.has(key) && out.length >= 3) break;
    out.push(word);
    if (key.length > 2 && !TITLE_STOP_WORDS.has(key)) seen.add(key);
    if (out.length >= 9) break;
  }
  return cleanPublishName(out.join(' '));
}

function normalizeKnownPublishBaseName(value: string): string {
  const text = cleanPublishName(value);
  if (/^скатерт\p{L}*-дорожк\p{L}*\s+на\s+стол\s+дорожк\p{L}*\s+сервировочн\p{L}*$/iu.test(text)) {
    return 'Дорожка на стол сервировочная';
  }
  const tableRunner = text.match(/^(?:(?<brand>.+?)\s+)?скатерт\p{L}*-дорожк\p{L}*\s+на\s+стол(?:\s+(?<size>\d{1,4}(?:[,.]\d+)?\s*[xх*×]\s*\d{1,4}(?:[,.]\d+)?\s*(?:см|cm)?))?(?:,?\s+(?:кухонн\p{L}*\s+)?дорожк\p{L}*\s+сервировочн\p{L}*)$/iu);
  if (tableRunner?.groups) {
    const brand = cleanPublishName(tableRunner.groups.brand || '');
    const size = cleanPublishName(tableRunner.groups.size || '').replace(/\s*[xх*×]\s*/iu, 'x');
    return cleanPublishName(`Скатерть-дорожка на стол${brand ? ` ${brand}` : ''}${size ? `, ${size}` : ''}`);
  }
  return text;
}

function compactPublishBaseName(base: string): string {
  const cleanBase = normalizeKnownPublishBaseName(base);
  if (!cleanBase) return '';
  if (!hasSuspiciousPublishName(cleanBase) && cleanBase.length <= 90) return cleanBase;

  const segment = String(base || '')
    .split(/[,;|]+/)
    .map((part) => compactRepeatedPublishBase(part))
    .find((part) => part && !containsCjkText(part) && part.length >= 4);
  return segment || compactRepeatedPublishBase(cleanBase);
}

function removeLeadingVariantOverlap(base: string, part: string): string {
  const baseKeys = wordKeys(base);
  const tokens = cleanPublishName(part).split(/\s+/).filter(Boolean);
  while (tokens.length && baseKeys.length) {
    const tokenKey = tokens[0]!.toLocaleLowerCase('ru-RU').replace(/[^\p{L}\p{N}]+/gu, '');
    const lastBaseKey = baseKeys[baseKeys.length - 1];
    if (!tokenKey || tokenKey !== lastBaseKey) break;
    tokens.shift();
    baseKeys.pop();
  }
  return cleanPublishName(tokens.join(' '));
}

function appendVariantTitleParts(base: string, parts: string[]): string {
  const cleanBase = compactPublishBaseName(base);
  if (!parts.length) return cleanBase;
  const nextParts = parts
    .map((part) => removeLeadingVariantOverlap(cleanBase, part))
    .filter(Boolean);
  if (!nextParts.length) return cleanBase;
  const usePunctuation = nextParts.length > 1
    || nextParts.some((part) => /[,.]/.test(part) || (/\s/.test(part) && !/\sцвет$/i.test(part)))
    || cleanBase.length > 70;
  return cleanPublishName(`${cleanBase}${usePunctuation ? ', ' : ' '}${nextParts.join(', ')}`);
}

export function shortenSpammyPublishName(base: string, variantParts: string[]): string {
  const cleanBase = cleanPublishName(base);
  if (/автовизитк/i.test(cleanBase)) {
    return appendVariantTitleParts('Автовизитка для автомобиля', variantParts);
  }

  if (!hasSuspiciousPublishName(cleanBase)) {
    return appendVariantTitleParts(cleanBase, variantParts);
  }

  const phrase = String(base || '')
    .split(/[,;|]+/)
    .map((part) => cleanPublishName(part))
    .find((part) => part && !containsCjkText(part) && part.length >= 4);
  const fallback = compactRepeatedPublishBase(cleanBase);
  return appendVariantTitleParts(phrase || fallback, variantParts);
}

export function sanitizePublishDescription(value: unknown, maxLength = DESCRIPTION_MAX_LENGTH): string {
  let text = String(value || '').normalize('NFKC');
  if (!text.trim()) return '';
  text = text
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<(br|\/p|\/div|\/li|\/h[1-6])\b[^>]*>/gi, '\n')
    .replace(/<li\b[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/g, "'")
    .replace(/[ \t\f\v]+/g, ' ')
    .replace(/\s*\n\s*/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  text = sanitizeOzonDescriptionText(text)
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return text.slice(0, maxLength).trim();
}

function sanitizeNotesPublishDescription(value: unknown): string {
  const text = sanitizePublishDescription(value);
  if (!text) return '';
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line && !/^重量[:：]/.test(line) && !/^(offer_id|sku|category_id|type_id)\s*:/i.test(line))
    .join('\n')
    .trim();
}

export function resolvePublishDescription(
  item: { notes?: string | null; metadata?: unknown },
  clonedDescription?: unknown,
): string {
  const meta = item.metadata && typeof item.metadata === 'object' && !Array.isArray(item.metadata)
    ? item.metadata as Record<string, any>
    : {};
  const candidates = [
    meta.publishDescriptionRu,
    meta.sourceDescriptionRu,
    clonedDescription,
  ];
  for (const candidate of candidates) {
    const description = sanitizePublishDescription(candidate);
    if (description && containsRussianText(description)) return description;
  }
  return sanitizeNotesPublishDescription(item.notes);
}
