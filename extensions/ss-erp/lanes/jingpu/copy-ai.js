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
import { stripSingleColorWordsRu } from '../../shared/ozon/color-lexicon.js';
import {
  findOzonSearchTagsField,
  normalizeOzonSearchTags,
} from '../../shared/ozon/content-rating.js';
import {
  generateDescriptionWithAi,
  generateSeoTagsAndOptionalAttrsWithAi,
  generateTitleWithAi,
} from '../../shared/ozon/title-ai.js';
import { visionReportToPairs } from '../../shared/ozon/vision-prompt.js';
import { fieldId } from './attribute-plan.js';

export { stripSingleColorWordsRu };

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

function matchesCategoryNoun(foldedTitle, noun) {
  if (foldedTitle.includes(noun)) return true;
  if (noun.length < 5) return false;
  // 容忍俄语常见阴/中性复数与变格尾音变化（如 Сумка→сумки/сумок、Бутылка→бутылки/бутылок、Юбка→юбки/юбок）
  const stems = [];
  if (/[аяоеьйыи]$/u.test(noun)) stems.push(noun.slice(0, -1));
  if (/ка$/u.test(noun) && noun.length >= 5) {
    const base = noun.slice(0, -2);
    stems.push(`${base}ок`, `${base}ек`);
  }
  return stems.some((stem) => stem.length >= 4 && new RegExp(`(^|[^а-яa-z0-9-])${stem}[а-я]*`, 'u').test(foldedTitle));
}

/** AI 标题不能用的原因，能用时返回空串。 */
export function titleProblem(title, typeName) {
  if (!text(title)) return 'AI 没有写出标题';
  if (HAN.test(title)) return 'AI 标题里有中文';
  const noun = categoryNoun(typeName);
  if (!noun) return '类目没有俄文名，查不了 AI 标题里有没有类目名词';
  if (!matchesCategoryNoun(fold(title), noun)) return `AI 标题里没有类目名词「${noun}」`;
  return '';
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
  return async ({ fields, rows, ruleTitle, split, sourceTitle, typeName, categoryId = 0, typeId = 0, dictionary }) => {
    if (!config) return { title: '', description: '', searchTags: [], optionalAttributes: [], notes: ['没填阿里云 Key：标题和描述用规则生成'] };
    const ai = { baseUrl: config.baseUrl, apiKey: config.apiKey, model: config.textModel };
    const report = vision?.report && typeof vision.report === 'object' ? vision.report : null;
    const notes = [];
    // M13-2：非阻断读取 7 天类目真词池（ERP 共享缓存 → 卖家后台 all_queries/v2 → Ozon 搜索联想词）
    let realKeywords = [];
    let realKeywordSource = '';
    if (typeof send === 'function' && categoryId > 0 && typeId > 0) {
      try {
        const kwRes = await send('ss-erp:direct-category-keywords', { categoryId, typeId, typeName });
        const rawList = Array.isArray(kwRes?.keywords) ? kwRes.keywords : [];
        realKeywords = normalizeOzonSearchTags(rawList.map((k) => (typeof k === 'string' ? k : k?.keyword)), 25);
        realKeywordSource = text(kwRes?.source);
      } catch { /* 拉词失败不阻断文案主流程 */ }
    }
    let title = '';
    const skipAiTitleForSplit = Boolean(split) && text(ruleTitle).length >= 20;
    if (skipAiTitleForSplit) {
      notes.push('按款式拆卡：每张卡用规则标题');
    } else {
      try {
        const multiColor = distinctColoursOf(rows).size > 1;
        const baseInput = {
          ...ai, sourceTitle, typeName, multiColor, realKeywords, attributes: titlePairs({ fields, rows, report }),
        };
        const written = await generateTitleWithAi(baseInput, send);
        let candidateTitle = multiColor ? stripSingleColorWordsRu(written.title) : text(written.title);
        let problem = titleProblem(candidateTitle, typeName);
        let repaired = false;
        // 首次出现偶发中文混入或缺类目名词时，带具体错误原因自动纠错重试 1 次（不轻易作废整条高质量 AI 俄文标题）
        if (problem && /有中文|没有类目名词/u.test(problem)) {
          try {
            const retried = await generateTitleWithAi({
              ...baseInput,
              repairFeedback: { previousTitle: candidateTitle, problem },
            }, send);
            const retryCandidate = multiColor ? stripSingleColorWordsRu(retried.title) : text(retried.title);
            const retryProblem = titleProblem(retryCandidate, typeName);
            if (!retryProblem) {
              candidateTitle = retryCandidate;
              problem = '';
              repaired = true;
            }
          } catch { /* 纠错重试异常时静默保留首次校验结论并回退规则标题 */ }
        }
        if (problem) notes.push(`标题用规则生成：${problem}（AI 写的是「${text(written.title).slice(0, 80)}」）`);
        else {
          title = candidateTitle;
          notes.push(`标题是 AI（${config.textModel}）写的${repaired ? '（自动纠错后通过质检）' : ''}，请核对它和属性有没有矛盾`);
        }
      } catch (error) {
        notes.push(`标题用规则生成：AI 没写成（${errorText(error)}）`);
      }
    }
    // M14-2：非阻断读取竞品中差评痛点（来自 Ozon 市场雷达或同品缓存），反向写入详情描述信任背书
    let painPoints = [];
    if (typeof send === 'function' && categoryId > 0 && typeId > 0) {
      try {
        const painRes = await send('ss-erp:direct-competitor-pain-points', { categoryId, typeId, typeName });
        if (Array.isArray(painRes?.painPoints)) painPoints = painRes.painPoints.slice(0, 4);
      } catch { /* 痛点读取失败不阻断文案主流程 */ }
    }
    let description = '';
    try {
      description = text(await generateDescriptionWithAi({
        ...ai,
        typeName,
        titleRu: title || ruleTitle,
        summary: text(report?.['视觉总结']) || text(vision?.summary),
        sellingPoints: Array.isArray(report?.['核心卖点']) ? report['核心卖点'].map(text) : [],
        painPoints,
      }, send));
      notes.push(`描述是 AI（${config.textModel}）写的${split ? '，各张卡共用' : ''}`);
      if (painPoints.length) {
        notes.push(`已吸收竞品中差评痛点写入详情背书：${painPoints.map((p) => p?.zhSummary || p?.bucket).filter(Boolean).join('、')}`);
      }
    } catch (error) {
      notes.push(`描述用规则生成：AI 没写成（${errorText(error)}）`);
    }

    let searchTags = [];
    let requiredAttributes = [];
    let optionalAttributes = [];
    const filledIds = new Set((rows || []).filter((r) => !r.unresolved && text(r.value)).map((r) => Number(r.attributeId)));
    const SKIP_AI_ATTR_IDS = new Set([4191, 85, 31, 8292, 9048, 11254, 22336, 13164, 22232, 23171, 23536, 10096, 4295]);
    const SENSITIVE_ATTR_NAME_RE = /штрихкод|barcode|тн\s*вэд|hs编码|сертификат|декларац|маркировк|честный|артикул|条码|认证|许可证|海关/iu;
    const isAiFillable = (f) => {
      const id = fieldId(f);
      return id > 0 && !filledIds.has(id) && !SKIP_AI_ATTR_IDS.has(id)
        && String(f.ownership || '').toUpperCase() !== 'SKU'
        && !['READ_ONLY', 'MEDIA_WORKBENCH'].includes(String(f.editorMode || ''))
        && !SENSITIVE_ATTR_NAME_RE.test(text(f.name));
    };
    const unfilledRequired = (fields || []).filter((f) => f.required === true && isAiFillable(f)).slice(0, 8);
    const unfilledOptional = (fields || []).filter((f) => !f.required && isAiFillable(f)).slice(0, 8);
    const hasTagsField = Boolean(findOzonSearchTagsField(fields));
    if (hasTagsField || unfilledRequired.length || unfilledOptional.length) {
      try {
        const buildSchemaList = async (list, optionCap) => {
          const out = [];
          for (const f of list) {
            const id = fieldId(f);
            let sampleOptions = [];
            if (f.dictionaryId && typeof dictionary === 'function') {
              try {
                const dict = await dictionary(id);
                sampleOptions = (Array.isArray(dict) ? dict : []).slice(0, optionCap).map((o) => text(o?.value)).filter(Boolean);
              } catch { /* ignore */ }
            }
            out.push({ attributeId: id, name: text(f.name), sampleOptions });
          }
          return out;
        };
        const requiredFields = await buildSchemaList(unfilledRequired, 40);
        const optionalFields = await buildSchemaList(unfilledOptional, 25);
        const seo = await generateSeoTagsAndOptionalAttrsWithAi({
          ...ai,
          typeName,
          titleRu: title || ruleTitle,
          sourceTitle,
          realKeywords,
          summary: [text(report?.['视觉总结']), text(vision?.summary), description.slice(0, 320)].filter(Boolean).join(' '),
          requiredFields,
          optionalFields,
        }, send);
        searchTags = normalizeOzonSearchTags([...(seo.searchTags || []), ...realKeywords], 20);
        const allowedReqIds = new Set(unfilledRequired.map((f) => fieldId(f)));
        const rawReq = [...(Array.isArray(seo.requiredAttributes) ? seo.requiredAttributes : []), ...(Array.isArray(seo.optionalAttributes) ? seo.optionalAttributes : [])];
        const seenReq = new Set();
        for (const item of rawReq) {
          const id = Number(item?.id);
          const val = text(item?.value);
          if (!allowedReqIds.has(id) || seenReq.has(id) || !val || HAN.test(val)) continue;
          seenReq.add(id);
          requiredAttributes.push({ id, value: val });
        }
        optionalAttributes = (Array.isArray(seo.optionalAttributes) ? seo.optionalAttributes : [])
          .filter((a) => !allowedReqIds.has(Number(a?.id)) && !HAN.test(text(a?.value)));
        if (realKeywords.length) {
          notes.push(`已采纳 Ozon 真实热搜词（来源：${realKeywordSource || 'cache'}）：${realKeywords.slice(0, 8).join('、')}`);
        }
        if (searchTags.length) notes.push(`已生成 ${searchTags.length} 个俄文 SEO 搜索标签（#Хэштеги）`);
        if (requiredAttributes.length) {
          const reqNames = requiredAttributes.map((r) => text(unfilledRequired.find((f) => fieldId(f) === r.id)?.name) || String(r.id)).join('、');
          notes.push(`AI 协助补齐了 ${requiredAttributes.length} 项必填属性（${reqNames}，按官方字典校验），请审核页核对`);
        }
        if (optionalAttributes.length) notes.push(`AI 补充了 ${optionalAttributes.length} 项可选类目特征（按字典自动校验）`);
      } catch (_error) { /* SEO/属性增强失败不阻断主流程 */ }
    }
    return { title, description, searchTags, requiredAttributes, optionalAttributes, notes };
  };
}
