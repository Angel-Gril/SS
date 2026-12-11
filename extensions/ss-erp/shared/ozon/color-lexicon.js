// 通用颜色词典（单一真源）：中文（1688/货源）常见颜色词 ↔ Ozon 俄语词典查询词与 ZH_HANS 别名。
// 统一供 shared/ozon/attribute-prefill.js、lanes/jingpu/attribute-plan.js、lanes/jingpu/copy-ai.js 复用，
// 并导出 CHINESE_COLOR_VALUE_RU 供变体规格解析对齐校验。
//
// 这里只放与商品无关的颜色知识，不含任何具体类目或具体商品。

export const COLOR_ENTRIES = Object.freeze([
  { zh: ['黑色', '黑'], ru: 'черный', zhQueries: ['黑色'] },
  { zh: ['白色', '白'], ru: 'белый', zhQueries: ['白色'] },
  { zh: ['深灰', '深灰色', '炭灰', '炭灰色'], ru: 'темно-серый', zhQueries: ['深灰色', '灰色'] },
  { zh: ['浅灰', '浅灰色', '灰色', '灰'], ru: 'серый', zhQueries: ['灰色'] },
  { zh: ['深蓝', '深蓝色', '藏青', '藏青色', '藏蓝色', '海军蓝'], ru: 'темно-синий', zhQueries: ['深蓝色', '蓝色'] },
  { zh: ['浅天蓝', '浅天蓝色'], ru: 'светло-голубой', zhQueries: ['浅蓝色', '蓝色'] },
  { zh: ['天蓝', '天蓝色'], ru: 'голубой', zhQueries: ['天蓝色', '蓝色'] },
  { zh: ['浅蓝', '浅蓝色', '蓝色', '蓝'], ru: 'синий', zhQueries: ['蓝色'] },
  { zh: ['深绿', '深绿色', '墨绿', '墨绿色', '军绿', '军绿色'], ru: 'темно-зеленый', zhQueries: ['深绿色', '绿色'] },
  { zh: ['浅绿', '浅绿色', '绿色', '绿'], ru: 'зеленый', zhQueries: ['绿色'] },
  { zh: ['酒红', '酒红色', '深红', '深红色'], ru: 'бордовый', zhQueries: ['酒红色', '红色'] },
  { zh: ['红色', '红'], ru: 'красный', zhQueries: ['红色'] },
  { zh: ['咖啡色', '咖啡', '咖色', '棕色', '棕', '褐色', '驼色', '驼'], ru: 'коричневый', zhQueries: ['棕色', '咖色', '褐色'] },
  { zh: ['浅米色'], ru: 'светло-бежевый', zhQueries: ['米色', '浅米色'] },
  { zh: ['米色', '米白', '米白色', '杏色', '米', '杏'], ru: 'бежевый', zhQueries: ['米色', '杏色', '卡其色'] },
  { zh: ['粉色', '粉红', '粉红色', '浅粉色', '粉'], ru: 'розовый', zhQueries: ['粉红色', '粉色', '浅粉色'] },
  { zh: ['紫色', '紫'], ru: 'фиолетовый', zhQueries: ['紫色'] },
  { zh: ['黄色', '黄'], ru: 'желтый', zhQueries: ['黄色'] },
  { zh: ['橙色', '橘色', '橙', '橘'], ru: 'оранжевый', zhQueries: ['橙色', '橘色'] },
  { zh: ['卡其色', '卡其'], ru: 'хаки', zhQueries: ['卡其色', '米色'] },
  { zh: ['金银色', '银色', '银', '灰色亮片'], ru: 'серебристый', zhQueries: ['银色'] },
  { zh: ['金色', '香槟金', '金'], ru: 'золотистый', zhQueries: ['金色'] },
]);

const ORDERED_TOKENS = COLOR_ENTRIES
  .flatMap((entry) => entry.zh.map((zh) => ({ zh, ru: entry.ru, zhQueries: entry.zhQueries })))
  .sort((a, b) => b.zh.length - a.zh.length);

/** 精确中文颜色词 → Ozon 俄语颜色值（与 variant-spec.js 对齐的单一派生表）。 */
export const CHINESE_COLOR_VALUE_RU = Object.freeze(
  Object.fromEntries(
    COLOR_ENTRIES.flatMap((entry) => entry.zh.map((zh) => [zh, entry.ru])),
  ),
);

const norm = (text) => String(text || '').toLowerCase();

/**
 * 从一段中文文本里按长词优先匹配所有颜色词条目，去重返回 [{ ru, zhQueries }]。
 * 例如「深灰色」优先于「灰」，「粉红色」优先于「红」。
 */
export function matchColorEntries(text) {
  const source = norm(text);
  if (!source) return [];
  const found = [];
  const seenRu = new Set();
  let rest = source;
  for (const item of ORDERED_TOKENS) {
    if (!rest.includes(item.zh)) continue;
    if (!seenRu.has(item.ru)) {
      seenRu.add(item.ru);
      found.push({ ru: item.ru, zhQueries: item.zhQueries.slice() });
    }
    rest = rest.split(item.zh).join(' ');
  }
  return found;
}

/**
 * 从一段中文文本里找出所有颜色词，按出现顺序（长词优先）返回俄语查询词。
 */
export function colorsFromText(text) {
  return matchColorEntries(text).map((entry) => entry.ru);
}

/** 文本里第一个颜色词（俄语，用于单值属性） */
export function firstColorFromText(text) {
  const all = colorsFromText(text);
  return all.length ? all[0] : '';
}

/** 文本里第一个颜色对应的 ZH_HANS 字典查询别名数组 */
export function findFirstColorQueries(text) {
  const first = matchColorEntries(text)[0];
  return first ? first.zhQueries.slice() : [];
}

/** 俄文单一颜色词正则（用于清洗多颜色共享标题里误入的孤立颜色词） */
export const SINGLE_COLOR_RU_RE = /(?:^|[\s,])(?:ч[её]рн(?:ый|ая|ое|ые|ого|ому|ым|ом)|бел(?:ый|ая|ое|ые)|красн(?:ый|ая|ое|ые)|син(?:ий|яя|ее|ие)|голуб(?:ой|ая|ое|ые)|зел[её]н(?:ый|ая|ое|ые)|ж[её]лт(?:ый|ая|ое|ые)|розов(?:ый|ая|ое|ые)|фиолетов(?:ый|ая|ое|ые)|сер(?:ый|ая|ое|ые)|коричнев(?:ый|ая|ое|ые)|бежев(?:ый|ая|ое|ые)|оранжев(?:ый|ая|ое|ые)|бордов(?:ый|ая|ое|ые)|бирюзов(?:ый|ая|ое|ые)|золотист(?:ый|ая|ое|ые)|серебрист(?:ый|ая|ое|ые)|хаки)(?=$|[\s,;.)])/giu;

/** 清理多颜色共享标题里残留的俄文单一颜色词，避免 1688 原标题写「黑色」污染咖色/白色 SKU。 */
export function stripSingleColorWordsRu(title) {
  const cleaned = String(title ?? '').trim()
    .replace(SINGLE_COLOR_RU_RE, ' ')
    .replace(/\s*,\s*,+/gu, ', ')
    .replace(/\s+,/gu, ',')
    .replace(/,\s*$/gu, '')
    .replace(/^\s*,\s*/gu, '')
    .replace(/\s{2,}/gu, ' ')
    .trim();
  return cleaned ? cleaned.charAt(0).toUpperCase() + cleaned.slice(1) : '';
}
