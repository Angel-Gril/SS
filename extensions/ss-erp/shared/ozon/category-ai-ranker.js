// M31 终局类目语义匹配引擎（告别无限手工同义词枚举）：
//   Micro-step A（~0.8s，enableThinking:false）：从杂乱的 1688 标题与来源类目里提炼出唯一真实商品的中/俄核心品类名；
//   Broad Recall（<10ms）：用提炼出的中俄核心词在 Ozon 实时 7,341 条官方中俄双语类目树里宽召回 Top-30 官方叶子；
//   Micro-step B（~0.8s，enableThinking:false）：让 AI 从这 30 条真实官方叶子里精排 Top-3 下标，严格只认给定官方 ID（零幻觉）。
// 任意网络/解析/超时异常均静默返回空数组，自动无损降级回本地启发式打分，绝不阻断类目阶段。

const text = (v) => String(v ?? '').trim();
const fold = (v) => text(v).toLowerCase().replaceAll('ё', 'е');
const sameType = (a, b) => Number(a?.categoryId) === Number(b?.categoryId) && Number(a?.typeId) === Number(b?.typeId);

function parseJsonObject(raw) {
  const s = text(raw);
  const m = s.match(/\{[\s\S]*\}/u);
  if (!m) return null;
  try {
    const parsed = JSON.parse(m[0]);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

const RU_STOP_WORDS = new Set(['для', 'из', 'на', 'по', 'от', 'до', 'со', 'под', 'над', 'при', 'без', 'или', 'под']);

function expandCjkBigrams(q) {
  const hans = q.match(/[一-鿿]{2,}/gu) || [];
  const tokens = new Set();
  for (const seg of hans) {
    tokens.add(seg);
    for (let i = 0; i <= seg.length - 2; i += 1) tokens.add(seg.slice(i, i + 2));
  }
  if (tokens.has('衣服')) tokens.add('服装');
  if (tokens.has('服装')) tokens.add('衣服');
  if (tokens.has('狗狗') || tokens.has('猫咪') || /[狗猫]/u.test(q)) tokens.add('宠物');
  return [...tokens];
}

/** 用中俄双语关键词在真实 Ozon 全量叶子树里宽召回最多 limit 条候选（同时搜俄文名与中文名，支持多词匹配、中心词匹配、中文双字词干与路径加权）。 */
export function recallOfficialLeaves(types, queries, limit = 30) {
  const ruList = Array.isArray(types?.ru) ? types.ru : [];
  const zhList = Array.isArray(types?.zh) ? types.zh : [];
  const zhByKey = new Map(zhList.map((one) => [`${one.categoryId}/${one.typeId}`, one]));
  const ruByKey = new Map(ruList.map((one) => [`${one.categoryId}/${one.typeId}`, one]));
  const cleanQueries = [...new Set((Array.isArray(queries) ? queries : []).map(fold).filter((q) => q.length >= 2))].slice(0, 10);
  if (!cleanQueries.length) return [];

  const scored = new Map();
  const bump = (leaf, score) => {
    const key = `${leaf.categoryId}/${leaf.typeId}`;
    const prev = scored.get(key);
    if (!prev || score > prev.score) {
      const ru = ruByKey.get(key);
      const zh = zhByKey.get(key);
      scored.set(key, {
        categoryId: leaf.categoryId,
        typeId: leaf.typeId,
        ruName: ru?.name || '',
        zhName: zh?.name || '',
        path: zh?.path?.length ? zh.path : (ru?.path || []),
        score,
      });
    }
  };

  for (const q of cleanQueries) {
    const isCjk = /[一-鿿]/u.test(q);
    const words = q.split(/[\s,;/|-]+/u).filter((w) => w.length >= 3 && !RU_STOP_WORDS.has(w));
    const stems = words.map((w) => (w.length >= 5 && /[аяоеьйыи]$/u.test(w) ? w.slice(0, -1) : w));
    const cjkTerms = isCjk ? expandCjkBigrams(q) : [];
    const headStem = stems[0] || '';

    for (const leaf of [...ruList, ...zhList]) {
      const name = fold(leaf.name);
      if (!name) continue;
      const pathText = fold(Array.isArray(leaf.path) ? leaf.path.join(' ') : '');
      if (name === q) {
        bump(leaf, 100);
      } else if (name.includes(q)) {
        bump(leaf, 70 - Math.min(25, name.length - q.length));
      } else if (words.length >= 2 && stems.every((st) => name.includes(st))) {
        bump(leaf, 58 - Math.min(20, name.length));
      } else if (isCjk && cjkTerms.length >= 2) {
        const nameHits = cjkTerms.filter((t) => t.length === 2 && name.includes(t)).length;
        const pathHits = cjkTerms.filter((t) => t.length === 2 && pathText.includes(t)).length;
        if (nameHits >= 2) {
          bump(leaf, 64 - Math.min(18, name.length));
        } else if (nameHits === 1 && pathHits >= 2) {
          bump(leaf, 46 - Math.min(15, name.length));
        }
      } else if (words.length >= 2 && headStem.length >= 4 && name.includes(headStem)) {
        const otherInPath = stems.slice(1).some((st) => st.length >= 4 && (name.includes(st) || pathText.includes(st)));
        const headAtStart = name.startsWith(headStem);
        bump(leaf, (otherInPath ? 50 : (headAtStart ? 38 : 30)) - Math.min(14, Math.floor(name.length / 2)));
      } else if (words.length === 1 && headStem.length >= 4 && name.includes(headStem)) {
        bump(leaf, 35 - Math.min(15, name.length));
      }
    }
  }

  return [...scored.values()]
    .sort((a, b) => b.score - a.score || (a.zhName || a.ruName).length - (b.zhName || b.ruName).length)
    .slice(0, limit);
}

/**
 * 2 微步 AI 语义类目精排（总耗时约 1.5～2.5 秒，仅接受真实官方 Ozon 叶子 ID）。
 * 返回 [{ categoryId, typeId, from: 'ai' }]（最多 3 条）；未配 Key 或任意异常返回 []。
 */
export async function rerankCategoriesWithAi({
  title = '',
  sourceCategory = '',
  types,
  heuristicCandidates = [],
  aliyunConfig = null,
  send = null,
  timeoutMs = 15000,
}) {
  const cleanTitle = text(title);
  if (!cleanTitle || !aliyunConfig?.apiKey || !aliyunConfig?.baseUrl || typeof send !== 'function') return [];
  const hasTree = (Array.isArray(types?.ru) && types.ru.length > 0) || (Array.isArray(types?.zh) && types.zh.length > 0);
  if (!hasTree) return [];

  // 优先用快速模型（visionModel 如 qwen3.8-flash / qwen3.6-flash），没有再用 textModel
  const model = text(aliyunConfig.visionModel) || text(aliyunConfig.textModel);
  if (!model) return [];

  const askAi = async (prompt, maxTokens = 160) => {
    const reply = await send('ss-erp:direct-ai-text', {
      baseUrl: aliyunConfig.baseUrl,
      apiKey: aliyunConfig.apiKey,
      model,
      temperature: 0.1,
      maxTokens,
      timeoutMs,
      enableThinking: false,
      messages: [{ role: 'user', content: prompt }],
    });
    return parseJsonObject(reply?.content || reply?.text || '');
  };

  try {
    // Micro-step A：提炼唯一真实核心商品的中俄双语标准品类名（剔除「眼袋」「桌面」「跨境」等营销/场景干扰词）
    const extractPrompt = [
      'Ты классификатор товаров Ozon. Определи ОДИН реальный основной тип товара (игнорируй рекламные слова, места использования типа «桌面/настольный», симптомы типа «眼袋»).',
      `Заголовок 1688: ${cleanTitle.slice(0, 180)}`,
      sourceCategory ? `Категория 1688: ${text(sourceCategory).slice(0, 100)}` : '',
      'Верни СТРОГО JSON без пояснений: {"coreZh":"标准中文品类名","coreRu":"основной тип товара на русском","altRu":["синоним 1","синоним 2"],"domain":"大类"}',
    ].filter(Boolean).join('\n');
    const extracted = await askAi(extractPrompt, 160);
    const queries = [
      extracted?.coreRu,
      ...(Array.isArray(extracted?.altRu) ? extracted.altRu : []),
      extracted?.coreZh,
    ].map(text).filter(Boolean);

    // Broad Recall：把 AI 提炼出的双语标准词召回的官方叶子 + 本地启发式候选合并去重成 ≤30 条真实官方候选池
    const recalled = recallOfficialLeaves(types, queries, 24);
    const shortlist = [];
    const pushUnique = (one) => {
      if (!one || !one.categoryId || !one.typeId) return;
      if (shortlist.length >= 30) return;
      if (shortlist.some((seen) => sameType(seen, one))) return;
      const ru = (types.ru || []).find((x) => sameType(x, one));
      const zh = (types.zh || []).find((x) => sameType(x, one));
      if (!ru && !zh) return;
      shortlist.push({
        categoryId: one.categoryId,
        typeId: one.typeId,
        zhName: zh?.name || one.zhName || '',
        ruName: ru?.name || one.ruName || '',
        path: (zh?.path?.length ? zh.path : (ru?.path || one.path || [])).join(' > '),
      });
    };
    for (const item of recalled) pushUnique(item);
    for (const item of Array.isArray(heuristicCandidates) ? heuristicCandidates.slice(0, 12) : []) pushUnique(item);
    if (!shortlist.length) return [];

    // Micro-step B：让 AI 只从真实官方候选下标中精排 Top-3（严禁造假 ID）
    const lines = shortlist.map((item, idx) =>
      `[${idx}] ${item.categoryId}/${item.typeId} | ${[item.zhName, item.ruName].filter(Boolean).join(' / ')} (${item.path || '—'})`,
    );
    const rankPrompt = [
      'Выбери до 3 самых точных официальных категорий Ozon для товара из списка ниже. Первой ставь самую точную. НЕ выдумывай номера.',
      `Товар: ${cleanTitle.slice(0, 180)}`,
      extracted?.coreRu ? `Суть товара: ${text(extracted.coreZh)} / ${text(extracted.coreRu)}` : '',
      sourceCategory ? `Категория источника: ${text(sourceCategory).slice(0, 100)}` : '',
      'Список реальных категорий Ozon:',
      ...lines,
      'Верни СТРОГО JSON: {"picks":[индекс1, индекс2, индекс3]}',
    ].filter(Boolean).join('\n');
    const ranked = await askAi(rankPrompt, 80);
    const indices = Array.isArray(ranked?.picks) ? ranked.picks : [];
    const out = [];
    for (const rawIdx of indices) {
      const idx = Math.trunc(Number(rawIdx));
      if (!Number.isSafeInteger(idx) || idx < 0 || idx >= shortlist.length) continue;
      const hit = shortlist[idx];
      if (!out.some((seen) => sameType(seen, hit))) {
        out.push({ categoryId: hit.categoryId, typeId: hit.typeId, from: 'ai' });
      }
      if (out.length >= 3) break;
    }
    const coreZh = text(extracted?.coreZh);
    const coreRu = text(extracted?.coreRu);
    if (coreZh) Object.defineProperty(out, 'coreZh', { value: coreZh, enumerable: false });
    if (coreRu) Object.defineProperty(out, 'coreRu', { value: coreRu, enumerable: false });
    return out;
  } catch {
    return [];
  }
}
