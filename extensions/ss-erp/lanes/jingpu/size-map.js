// 类目与性别感知的 Ozon 尺码映射（4295 俄罗斯尺码 + 9533 制造商尺码）
// 对齐 packages/shared/src/source-size-chart-template-catalog.ts 的品类分流逻辑，
// 并清洗 1688 常见的体重/身高后缀脏规格（如「M 100-110斤」「2XL【建议140-160斤】」「120cm」「39码」）。

const ONE_SIZE_PATTERN = /均码|统一码|均一码|通码|free\s*size|one\s*size/iu;
const ONE_SIZE_RU = 'универсальный';

// 女装字母码 → 俄码（与 shared/ozon/attribute-prefill.js 既有测试夹具完全一致）
const WOMEN_LETTER_RU = Object.freeze({
  XXS: '40', XS: '42', S: '44', M: '46', L: '48', XL: '50',
  XXL: '52', '2XL': '52', XXXL: '54', '3XL': '54',
  XXXXL: '56', '4XL': '56', XXXXXL: '58', '5XL': '58',
  XXXXXXL: '60', '6XL': '60',
});

// 男装字母码 → 俄码（比女装大 1 档 +2 俄码，符合 Ozon 俄罗斯男装标准）
const MEN_LETTER_RU = Object.freeze({
  XXS: '42', XS: '44', S: '46', M: '48', L: '50', XL: '52',
  XXL: '54', '2XL': '54', XXXL: '56', '3XL': '56',
  XXXXL: '58', '4XL': '58', XXXXXL: '60', '5XL': '60',
  XXXXXXL: '62', '6XL': '62',
});

// 牛仔裤腰围码（W23..W38 / 23..38）→ 俄码
const JEANS_WAIST_RU = Object.freeze({
  23: '38', 24: '38', 25: '40', 26: '42', 27: '42', 28: '44',
  29: '46', 30: '46', 31: '48', 32: '50', 33: '52', 34: '54',
  35: '54', 36: '56', 37: '56', 38: '58',
});

const LETTER_NORMALIZE = Object.freeze({
  XXL: '2XL', XXXL: '3XL', XXXXL: '4XL', XXXXXL: '5XL', XXXXXXL: '6XL',
});

const text = (value) => String(value ?? '').trim();

/** 按来源标题和 Ozon 类目判断尺码换算档位。 */
export function detectSizeProfile({ sourceTitle = '', category = null } = {}) {
  const combined = `${text(sourceTitle)} ${text(category?.zhName)} ${text(category?.ruName)}`;
  if (/(运动鞋|板鞋|皮鞋|男鞋|女鞋|童鞋|单鞋|凉鞋|拖鞋|短靴|长靴|靴子|鞋|кроссовк|ботинк|туфл|сапог|тапочк|сандал|обув)/iu.test(combined)) {
    return 'shoes';
  }
  if (/(牛仔裤|джинс)/iu.test(combined)) return 'jeans';
  if (/(童装|儿童|宝宝|婴儿|男童|女童|幼童|детск|реб[её]н|малыш)/iu.test(combined)) return 'children_apparel';
  if (/(袜子|短袜|长袜|船袜|中筒袜|носк)/iu.test(combined)) return 'socks';
  const hasMen = /(男装|男士|男款|男式|男生|男裤|男T恤|мужск|для мужчин)/iu.test(combined);
  const hasWomen = /(女装|女士|女款|女式|女生|连衣裙|半身裙|睡裙|文胸|胸罩|женск|для женщин|плать|юбк|ночная\s*сорочка)/iu.test(combined);
  if (hasMen && !hasWomen) return 'men_apparel';
  if (hasWomen) return 'women_apparel';
  return 'general';
}

/** 清洗 1688 规格里的体重/建议后缀，抽出规范尺码 token 与类型。 */
export function extractCleanSizeToken(rawSize) {
  const raw = text(rawSize);
  if (!raw) return null;
  if (ONE_SIZE_PATTERN.test(raw)) return { token: '均码', kind: 'one_size' };

  // 去掉括号和体重/建议说明（例如「M 100-110斤」「2XL【建议140-160斤】」「L(推荐110-125斤)」）
  const cleaned = raw
    .replace(/[（([【][^）)\]]*(?:斤|kg|公斤|建议|推荐|体重|身高)[^）)\]]*[）)\]]/giu, ' ')
    .replace(/\d+(?:\.\d+)?\s*[-~～到]\s*\d+(?:\.\d+)?\s*(?:斤|kg|公斤)/giu, ' ')
    .replace(/(?:建议|推荐)\s*\d+(?:\.\d+)?\s*(?:斤|kg|公斤)?/giu, ' ')
    .trim();

  // 优先抽字母码（包含 2XL..6XL、XXS..XXXXL）
  const letterMatch = /(?:^|[^A-Za-z0-9])([2-6]XL|X{1,6}L|X{1,2}S|[SML])(?:$|[^A-Za-z0-9])/iu.exec(cleaned);
  if (letterMatch) {
    const up = letterMatch[1].toUpperCase();
    return { token: LETTER_NORMALIZE[up] || up, kind: 'letter' };
  }

  // 牛仔裤 W28 / W30
  const waistMatch = /(?:^|[^A-Za-z0-9])W(\d{2})(?:$|[^0-9])/iu.exec(cleaned);
  if (waistMatch) return { token: waistMatch[1], kind: 'waist' };

  // 数字尺码（鞋码 35–47、童装身高 70–170cm、裤码 24–38、俄码 40–66）
  const numMatch = /(?:^|[^\d.])(\d{2,3})(?:\s*(?:码|号|cm|厘米))?(?:$|[^\d.])/iu.exec(cleaned);
  if (numMatch) return { token: numMatch[1], kind: 'number' };

  return null;
}

/** 把 1688 尺码换算成 Ozon 4295（Российский размер）字典查询词。 */
export function mapToRussianSize(rawSize, profile = 'women_apparel') {
  const parsed = extractCleanSizeToken(rawSize);
  if (!parsed) return '';
  if (parsed.kind === 'one_size') return ONE_SIZE_RU;
  if (parsed.kind === 'letter') {
    const table = profile === 'men_apparel' ? MEN_LETTER_RU : WOMEN_LETTER_RU;
    return table[parsed.token] || '';
  }
  if (parsed.kind === 'waist') {
    return JEANS_WAIST_RU[Number(parsed.token)] || '';
  }
  const num = Number(parsed.token);
  if (profile === 'jeans' && num >= 23 && num <= 38) {
    return JEANS_WAIST_RU[num] || '';
  }
  if (profile === 'children_apparel' && num >= 50 && num <= 176) return String(num);
  if (profile === 'shoes' && num >= 16 && num <= 50) return String(num);
  if (num >= 20 && num <= 176) return String(num);
  return '';
}

/** 提取用于 Ozon 9533（Размер производителя / 制造商尺码）的干净原尺码；均码返回空串。 */
export function manufacturerSizeOf(rawSize) {
  const parsed = extractCleanSizeToken(rawSize);
  if (!parsed || parsed.kind === 'one_size') return '';
  if (parsed.kind === 'waist') return `W${parsed.token}`;
  return parsed.token;
}
