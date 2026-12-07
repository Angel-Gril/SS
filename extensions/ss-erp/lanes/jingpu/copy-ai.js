// 第 5 阶段的 AI 文案（2026-12-01 用户定：AI 写，规则把关）。用「设置 → 直连密钥」里的阿里云 Key 和文案模型（models.js），
// 经后台 ss-erp:direct-ai-text 调用；请求和清洗用旧面板的 shared/ozon/title-ai.js。
//   - 标题：AI 先写；写出来的标题里没有类目名词、带中文，或者没写成时，用规则标题。旧面板在真实店铺踩过：AI 写的标题缺商品名词
//     （«Женский с длинным рукавом…»），Ozon 判成无意义文本，卡片建不出来，所以旧面板上架一直用规则标题（6e58eaee）。
//     按款式拆卡时每张卡用规则标题，不调 AI。给 AI 的属性照旧面板「生成标题」按钮：视觉报告的属性对，再用规划出的性别、
//     材质、类型、颜色盖掉同名的（卖家数据优先）；AI 标题和属性矛盾（材质、颜色写错）时由人在审核页改；
//   - 描述：AI 写，参考视觉总结和核心卖点；没写成时用规则描述。拆卡时只给整个商品写一段，各张卡共用；
//   - 每一项用的是 AI 还是规则、为什么，写进 notes，审核页列出来。
// 没填 Key 时不调用，全用规则版（和旧面板没有 AI 配置时一样）。AI 请求没有可查询的外部状态，失败或结果不确定都退回规则版，
// 不让这一阶段失败；这一阶段重跑时会再调一次（多一次费用）。
import { generateDescriptionWithAi, generateTitleWithAi } from '../../shared/ozon/title-ai.js';
import { visionReportToPairs } from '../../shared/ozon/vision-prompt.js';
import { fieldId } from './attribute-plan.js';

const HAN = /[㐀-鿿]/u;
const CYRILLIC_WORD = /^[Ѐ-ӿ-]+$/u;
// 旧面板 collectAttributePairs 取的四项和它们没有属性名时用的名字
const PAIR_IDS = [[9163, 'Пол'], [6383, 'Материал'], [8229, 'Тип'], [10096, 'Цвет']];

const text = (value) => String(value ?? '').trim();
const errorText = (error) => String(error?.message || error || '未知错误').slice(0, 120);
const fold = (value) => text(value).toLowerCase().replaceAll('ё', 'е');

/** 类目俄文名里的名词：第一个词（旧面板给标题补名词时的取法）；不是俄文时返回空串。 */
export function categoryNoun(typeName) {
  const noun = fold(typeName).split(/[;,/|\s(]/u).filter(Boolean)[0] || '';
  return CYRILLIC_WORD.test(noun) ? noun : '';
}

/** AI 标题不能用的原因，能用时返回空串。 */
export function titleProblem(title, typeName) {
  if (!text(title)) return 'AI 没有写出标题';
  if (HAN.test(title)) return 'AI 标题里有中文';
  const noun = categoryNoun(typeName);
  if (!noun) return '类目没有俄文名，查不了 AI 标题里有没有类目名词';
  if (!fold(title).includes(noun)) return `AI 标题里没有类目名词「${noun}」`;
  return '';
}

const SINGLE_COLOR_RU = /(?:^|[\s,])(?:ч[её]рн(?:ый|ая|ое|ые|ого|ому|ым|ом)|бел(?:ый|ая|ое|ые)|красн(?:ый|ая|ое|ые)|син(?:ий|яя|ее|ие)|голуб(?:ой|ая|ое|ые)|зел[её]н(?:ый|ая|ое|ые)|ж[её]лт(?:ый|ая|ое|ые)|розов(?:ый|ая|ое|ые)|фиолетов(?:ый|ая|ое|ые)|сер(?:ый|ая|ое|ые)|коричнев(?:ый|ая|ое|ые)|бежев(?:ый|ая|ое|ые)|оранжев(?:ый|ая|ое|ые)|бордов(?:ый|ая|ое|ые)|бирюзов(?:ый|ая|ое|ые)|золотист(?:ый|ая|ое|ые)|серебрист(?:ый|ая|ое|ые)|хаки)(?=$|[\s,;.)])/giu;

/** 清理多颜色共享标题里残留的俄文单一颜色词，避免 1688 原标题写「黑色」污染咖色/白色 SKU。 */
export function stripSingleColorWordsRu(title) {
  const cleaned = text(title)
    .replace(SINGLE_COLOR_RU, ' ')
    .replace(/\s*,\s*,+/gu, ', ')
    .replace(/\s+,/gu, ',')
    .replace(/,\s*$/gu, '')
    .replace(/^\s*,\s*/gu, '')
    .replace(/\s{2,}/gu, ' ')
    .trim();
  return cleaned ? cleaned.charAt(0).toUpperCase() + cleaned.slice(1) : '';
}

function distinctColoursOf(rows) {
  return new Set(
    (rows || [])
      .filter((row) => row.attributeId === 10096 && !row.unresolved && text(row.value))
      .map((row) => fold(row.value)),
  );
}

/**
 * 旧面板 collectAttributePairs（新商品，Ozon 上还没有这些货号）：性别、材质、类型、颜色四项，各取规划出的第一行有文本的值；
 * 多颜色同卡商品省略 10096 颜色，避免 AI 把第一个 SKU 的颜色写进所有变体共用的标题（例如白款标题写着 черный）。
 */
export function attributePairs({ fields, rows }) {
  const nameOf = new Map(fields.map((field) => [fieldId(field), text(field.name)]));
  const multiColor = distinctColoursOf(rows).size > 1;
  const pairs = [];
  for (const [id, fallbackName] of PAIR_IDS) {
    if (id === 10096 && multiColor) continue;
    const own = rows.filter((row) => row.attributeId === id && !row.unresolved);
    const row = own.find((one) => text(one.value)) || own[0];
    if (row && text(row.value)) pairs.push({ name: nameOf.get(id) || fallbackName, value: text(row.value) });
  }
  return pairs;
}

/** 给 AI 标题的属性：视觉报告的属性对，规划出的属性盖掉同名的；多颜色商品同时剔除视觉里的单一颜色词。 */
export function titlePairs({ fields, rows, report }) {
  const multiColor = distinctColoursOf(rows).size > 1;
  const merged = new Map(visionReportToPairs(report).map((one) => [one.name, one.value]));
  if (multiColor) {
    for (const key of [...merged.keys()]) {
      if (/цвет|颜色|color/iu.test(key)) merged.delete(key);
    }
  }
  for (const one of attributePairs({ fields, rows })) merged.set(one.name, one.value);
  return [...merged].map(([name, value]) => ({ name, value }));
}

/**
 * send 见 messages.js；config 是 models.js 的 aliyunConfig（null 表示没填 Key）；vision 是第 4 阶段的产出（跳过时为空）。
 * 返回 write({ fields, rows, ruleTitle, split, sourceTitle, typeName }) → { title, description, notes }：
 * title、description 是 AI 写成并通过检查的（description 还没收尾、去链接，见 copy.js），空串表示用规则版。
 */
export function createCopyWriter({ send, config, vision }) {
  return async ({ fields, rows, ruleTitle, split, sourceTitle, typeName }) => {
    if (!config) return { title: '', description: '', notes: ['没填阿里云 Key：标题和描述用规则生成'] };
    const ai = { baseUrl: config.baseUrl, apiKey: config.apiKey, model: config.textModel };
    const report = vision?.report && typeof vision.report === 'object' ? vision.report : null;
    const notes = [];
    let title = '';
    if (split) {
      notes.push('按款式拆卡：每张卡用规则标题');
    } else {
      try {
        const multiColor = distinctColoursOf(rows).size > 1;
        const written = await generateTitleWithAi({
          ...ai, sourceTitle, typeName, multiColor, attributes: titlePairs({ fields, rows, report }),
        }, send);
        const candidateTitle = multiColor ? stripSingleColorWordsRu(written.title) : text(written.title);
        const problem = titleProblem(candidateTitle, typeName);
        if (problem) notes.push(`标题用规则生成：${problem}（AI 写的是「${text(written.title).slice(0, 80)}」）`);
        else {
          title = candidateTitle;
          notes.push(`标题是 AI（${config.textModel}）写的，请核对它和属性有没有矛盾`);
        }
      } catch (error) {
        notes.push(`标题用规则生成：AI 没写成（${errorText(error)}）`);
      }
    }
    let description = '';
    try {
      description = text(await generateDescriptionWithAi({
        ...ai,
        typeName,
        titleRu: title || ruleTitle,
        summary: text(report?.['视觉总结']) || text(vision?.summary),
        sellingPoints: Array.isArray(report?.['核心卖点']) ? report['核心卖点'].map(text) : [],
      }, send));
      notes.push(`描述是 AI（${config.textModel}）写的${split ? '，各张卡共用' : ''}`);
    } catch (error) {
      notes.push(`描述用规则生成：AI 没写成（${errorText(error)}）`);
    }
    return { title, description, notes };
  };
}
