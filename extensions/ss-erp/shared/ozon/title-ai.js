// 俄文标题的 AI 通道（OpenAI 兼容 /chat/completions）
//
// 为什么单独一个文件：
//   - 扩展里的 BYOK profile 只登记了图像操作（profile-schema.js 的 OPERATIONS
//     是 TEXT_TO_IMAGE / IMAGE_TO_IMAGE / FULL_EDIT / INPAINT），没有文本能力；
//   - 阿里 DashScope 的文本/视觉都在 compatible-mode/v1 上，用同一把 key 就能调。
// 所以这里自带一份极简配置（baseUrl / model / apiKey），存 chrome.storage.local，
// 由面板上的输入框维护；没有配置时上层自动退回规则生成（title-rules.js）。

const CONFIG_KEY = 'ss-erp:title-ai:v1';

export const DEFAULT_TITLE_AI = Object.freeze({
  // 2026-11：默认用团队自己的千问网关（OpenAI 兼容）；DashScope 同一套协议，可替换
  baseUrl: 'https://token-plan.maas.qianwenaiapi.com/compatible-mode/v1',
  // 选型实测：qwen3.8-flash 长提示会顶到 45s 超时；glm-5.3 是推理模型
  // （reasoning_tokens 579/612，预算不够只回一个字符）；qwen3.6-flash 14s 稳定完整。
  model: 'qwen3.6-flash',
});

export async function readTitleAiConfig() {
  try {
    const stored = await chrome.storage.local.get(CONFIG_KEY);
    const value = stored && stored[CONFIG_KEY];
    if (!value || typeof value !== 'object') return null;
    const baseUrl = String(value.baseUrl || '').trim();
    const apiKey = String(value.apiKey || '').trim();
    const model = String(value.model || '').trim();
    if (!baseUrl || !apiKey || !model) return null;
    return { baseUrl, apiKey, model };
  } catch { return null; }
}

export async function writeTitleAiConfig(config) {
  const baseUrl = String((config && config.baseUrl) || '').trim();
  const apiKey = String((config && config.apiKey) || '').trim();
  const model = String((config && config.model) || '').trim();
  await chrome.storage.local.set({ [CONFIG_KEY]: { baseUrl, apiKey, model, savedAt: Date.now() } });
  return { baseUrl, model, hasKey: Boolean(apiKey) };
}

// Ozon 俄语标题一致性 7 条硬规则（吸收企鹅店长实战规范，压短保速）：
const SYSTEM_PROMPT = [
  'Ты пишешь название товара для Ozon на русском. Одна строка 40-140 символов, без кавычек, эмодзи и брендов.',
  'СТРОГО только русский язык (кириллица) и латиница для кодов/единиц (USB, LED, мл, см); НИ ОДНОГО китайского иероглифа!',
  'Обязательно включи точный главный тип товара из поля «Тип товара» в начале; для комплекта/набора формат: «Комплект/Набор + тип из N предметов: компонент 1, компонент 2 и компонент 3».',
  'Соблюдай род, число и падеж русского языка; не нагромождай бессвязную строку существительных и не переводи китайские мусорные теги буквально.',
  'Атрибуты из входных данных важнее визуальной оценки: не противоречь им по материалу, цвету и полу.',
  'Запрещены слова: распродажа, акция, скидка, оптом, дропшиппинг, новый, хит, тренд. Ответ — только готовое название.',
].join(' ');

async function callDirectAiText(payload, send) {
  if (send) return await send('ss-erp:direct-ai-text', payload);
  return await new Promise((resolve, reject) => {
    try {
      chrome.runtime.sendMessage({ contractVersion: 3, type: 'ss-erp:direct-ai-text', payload }, (response) => {
        const lastError = chrome.runtime.lastError;
        if (lastError) { reject(new Error(String(lastError.message || lastError).slice(0, 200))); return; }
        if (!response) { reject(new Error('AI 通道没有返回')); return; }
        if (response.ok === false) { reject(new Error(String(response.error || 'AI 请求失败').slice(0, 240))); return; }
        resolve(response.result || response);
      });
    } catch (error) { reject(error); }
  });
}

/**
 * 一次结构化调用生成：
 *   1. 20 个俄文 SEO 长尾搜索标签（写入 Ozon 属性 22232 #Хэштеги，提升搜索曝光）
 *   2. 高权重可选类目属性（严格从给定的 Ozon 字典候选值原样选取，拉高内容评级「特征」分）
 */
export async function generateSeoTagsAndOptionalAttrsWithAi(input, send) {
  const baseUrl = String(input.baseUrl || '').replace(/\/+$/, '');
  if (!/^https:\/\//.test(baseUrl)) throw new Error('AI baseUrl 必须是 https 地址');
  const requiredSchema = (Array.isArray(input.requiredFields) ? input.requiredFields : []).slice(0, 8).map((f) => ({
    id: Number(f.attributeId || f.id),
    name: String(f.name || ''),
    options: Array.isArray(f.sampleOptions) ? f.sampleOptions.slice(0, 40) : [],
  }));
  const optionalSchema = (Array.isArray(input.optionalFields) ? input.optionalFields : []).slice(0, 10).map((f) => ({
    id: Number(f.attributeId || f.id),
    name: String(f.name || ''),
    options: Array.isArray(f.sampleOptions) ? f.sampleOptions.slice(0, 25) : [],
  }));
  const realKwLine = Array.isArray(input.realKeywords) && input.realKeywords.length
    ? `Реальные высокочастотные поисковые запросы покупателей Ozon в этой категории (приоритетно включи наиболее релевантные 15-20 фраз в searchTags): ${input.realKeywords.slice(0, 25).join(', ')}`
    : '';
  const user = [
    `Категория Ozon: ${input.typeName || '—'}`,
    `Название (RU): ${input.titleRu || '—'}`,
    `Исходное название (ZH): ${String(input.sourceTitle || '').slice(0, 240)}`,
    `Визуальное описание / особенности: ${String(input.summary || '').slice(0, 600)}`,
    realKwLine,
    requiredSchema.length ? `ОБЯЗАТЕЛЬНЫЕ атрибуты Ozon (приоритетно заполни; если options не пуст — выбирай ТОЧНО из options, без китайских иероглифов; не выдумывай сертификаты/штрихкоды):\n${JSON.stringify(requiredSchema)}` : '',
    optionalSchema.length ? `Опциональные атрибуты (выбирай значение ТОЧНО из options, если options не пуст; не уверен — пропусти):\n${JSON.stringify(optionalSchema)}` : '',
    '',
    'Верни СТРОГО один JSON-объект без Markdown и комментариев:',
    '{"searchTags":["до 20 русских поисковых тегов для Ozon, каждый 2-28 символов, без #, без слов распродажа/скидка/хит/оптом"],"requiredAttributes":[{"id":123,"value":"точное значение"}],"optionalAttributes":[{"id":456,"value":"точное значение"}]}',
  ].filter(Boolean).join('\n');
  const reply = await callDirectAiText({
    baseUrl,
    apiKey: input.apiKey,
    model: input.model,
    temperature: 0.2,
    maxTokens: 1000,
    timeoutMs: 120000,
    enableThinking: false,
    messages: [{ role: 'user', content: user }],
  }, send);
  const raw = String((reply && (reply.content || reply.text)) || '').trim();
  const match = raw.match(/\{[\s\S]*\}/);
  if (!match) return { searchTags: [], requiredAttributes: [], optionalAttributes: [] };
  try {
    const parsed = JSON.parse(match[0]);
    const parseAttrs = (arr) => (Array.isArray(arr)
      ? arr
        .map((a) => ({ id: Number(a && a.id), value: String((a && a.value) || '').trim() }))
        .filter((a) => Number.isSafeInteger(a.id) && a.id > 0 && a.value)
      : []);
    const searchTags = Array.isArray(parsed.searchTags) ? parsed.searchTags.map((t) => String(t || '').trim()).filter(Boolean) : [];
    const requiredAttributes = parseAttrs(parsed.requiredAttributes);
    const optionalAttributes = parseAttrs(parsed.optionalAttributes);
    return { searchTags, requiredAttributes, optionalAttributes };
  } catch {
    return { searchTags: [], requiredAttributes: [], optionalAttributes: [] };
  }
}

/**
 * @param {object} input { baseUrl, apiKey, model, sourceTitle, typeName, attributes:[{name,value}] }
 * @returns {Promise<{title:string, raw:string}>}
 */
/**
 * 生成 Ozon 商品描述（俄文）。
 * 输入可能是中文的视觉摘要，必须翻译+改写，不能直接发中文：
 * 实测把中文摘要当描述发过去，Ozon 侧存成空字符串（卡片被判「Не удалось создать описание」）。
 * send 可选（两个生成函数都一样）：send(type, payload) 发消息并返回后台回复里的 result（精铺上架通道传
 * lanes/jingpu/messages.js 的 send）；不给时照旧直接用 chrome.runtime.sendMessage。
 */
export async function generateDescriptionWithAi(input, send) {
  const baseUrl = String(input.baseUrl || "").replace(/\/+$/, "");
  if (!/^https:\/\//.test(baseUrl)) throw new Error("AI baseUrl 必须是 https 地址");
  const points = (input.sellingPoints || []).slice(0, 5).join("; ");
  const painBlock = Array.isArray(input.painPoints) && input.painPoints.length
    ? "Сомнения покупателей из отзывов конкурентов (сними их фактами, без выдуманных гарантий): "
      + input.painPoints.slice(0, 4).map((p) => (typeof p === 'string' ? p : p?.ruTrustConstraint || p?.zhSummary || '')).filter(Boolean).join("; ")
    : "";
  const user = [
    `Тип товара (категория Ozon): ${input.typeName || "—"}`,
    `Название для Ozon: ${input.titleRu || "—"}`,
    `Исходное описание (может быть на китайском): ${String(input.summary || "").slice(0, 1200)}`,
    `Ключевые особенности: ${points || "—"}`,
    ...(painBlock ? [painBlock] : []),
    "",
    "Напиши описание товара для Ozon на русском языке, 500–900 символов.",
    "Только русский текст, без китайских иероглифов, без эмодзи, без Markdown.",
    "Структура: 1–2 предложения о товаре, затем особенности списком через перевод строки.",
  ].join("\n");
  const payload = {
    baseUrl, apiKey: input.apiKey, model: input.model,
    temperature: 0.3, maxTokens: 900, timeoutMs: 180000,
    enableThinking: input.enableThinking === true,
    messages: [{ role: "user", content: user }],
  };
  const bodyText = (body) => String((body && (body.content || body.text)) || "");
  const reply = send ? bodyText(await send("ss-erp:direct-ai-text", payload)) : await new Promise((resolve, reject) => {
    try {
      chrome.runtime.sendMessage({ contractVersion: 3, type: "ss-erp:direct-ai-text", payload }, (response) => {
        const lastError = chrome.runtime.lastError;
        if (lastError) { reject(new Error(String(lastError.message || lastError))); return; }
        if (!response || response.ok === false) { reject(new Error(String((response && response.error) || "描述生成失败"))); return; }
        // SW 的回复是 { ok, result: { content, model } }，不是在顶层
        resolve(bodyText((response && response.result) || response || {}));
      });
    } catch (error) { reject(error); }
  });
  const text = String(reply || "").replace(/[\u4e00-\u9fff]+/g, " ").replace(/\s+/g, " ").trim();
  if (!text) throw new Error("描述生成返回空");
  return text.slice(0, 3000);
}
export async function generateTitleWithAi(input, send) {
  const baseUrl = String(input.baseUrl || '').replace(/\/+$/, '');
  if (!/^https:\/\//.test(baseUrl)) throw new Error('AI baseUrl 必须是 https 地址');
  const realKwHint = Array.isArray(input.realKeywords) && input.realKeywords.length
    ? `Популярные реальные поисковые запросы Ozon в этой категории (органично используй 1–2 самые точные ключевые фразы без спама): ${input.realKeywords.slice(0, 12).join(', ')}`
    : '';
  const repairBlock = input.repairFeedback
    ? [
        `ПРЕДЫДУЩАЯ ПОПЫТКА НЕ ПРОШЛА ПРОВЕРКУ: «${String(input.repairFeedback.previousTitle || '').slice(0, 140)}»`,
        `Причина ошибки: ${String(input.repairFeedback.problem || '')}`,
        'Исправь ошибку: перепиши название СТРОГО на чистом русском языке (0 китайских иероглифов!) и обязательно включи точное название типа товара из поля «Тип товара».',
      ]
    : [];
  const user = [
    `Тип товара (категория Ozon): ${input.typeName || '—'}`,
    `Исходное название (китайский, 1688): ${input.sourceTitle || '—'}`,
    `Заполненные атрибуты: ${(input.attributes || []).map((one) => `${one.name}=${one.value}`).join('; ') || '—'}`,
    ...(realKwHint ? [realKwHint] : []),
    ...(input.multiColor ? ['ВАЖНО: товар продаётся в нескольких цветах (мультицвет) — НЕ указывай конкретный цвет (чёрный, белый, красный, синий, зелёный, бежевый, коричневый и т.д.) в названии, даже если цвет есть в китайском названии.'] : []),
    ...repairBlock,
    'Напиши название товара для Ozon.',
  ].join('\n');
  const payload = {
    baseUrl,
    apiKey: input.apiKey,
    model: input.model,
    temperature: 0.3,
    maxTokens: 600,
    enableThinking: input.enableThinking === true,
    messages: [
      { role: 'system', content: SYSTEM_PROMPT },
      { role: 'user', content: user },
    ],
  };

  // 走 SW 调用：扩展页 origin 的 fetch 会被 CORS 挡（和 Ozon 直连一样）
  const reply = send ? await send('ss-erp:direct-ai-text', payload) : await new Promise((resolve, reject) => {
    try {
      chrome.runtime.sendMessage({ contractVersion: 3, type: 'ss-erp:direct-ai-text', payload }, (response) => {
        const lastError = chrome.runtime.lastError;
        if (lastError) { reject(new Error(String(lastError.message || lastError).slice(0, 200))); return; }
        if (!response) { reject(new Error('AI 通道没有返回')); return; }
        if (response.ok === false) { reject(new Error(String(response.error || 'AI 请求失败').slice(0, 240))); return; }
        resolve(response.result);
      });
    } catch (error) { reject(error); }
  });

  const raw = String((reply && reply.content) || '').trim();
  if (!raw) throw new Error('AI 没有返回内容');
  // 有的模型会把标题按词换行输出，先拼回一行再清洗
  const joined = raw.split(/\r?\n/).map((line) => line.trim()).filter(Boolean).join(' ');
  const title = clampTitle(polishRuTitle(joined.replace(/^["'«»\s]+|["'«»\s]+$/g, '').replace(/[×✕]/g, 'x')));
  return { title, raw, model: (reply && reply.model) || input.model };
}

/** Ozon 上限 500，但过长会稀释关键词；超过 140 按词边界截断（类型在最前，不会被切掉） */
function clampTitle(title) {
  const text = String(title || '').trim();
  if (text.length <= 140) return text;
  const cut = text.slice(0, 140);
  const space = cut.lastIndexOf(' ');
  return (space > 60 ? cut.slice(0, space) : cut).trim();
}

// 模型常把材质写成裸名词（«полиэстер»），俄文标题里应是 «из полиэстера»。
// 必须严格限定完整俄语词边界，且前面不能已有介词（из/с/без/для/в/на/от/по/под/и），
// 避免把形容词或变格词（如 шёлковой、полиэстеровая、кружевами、шёлком）破坏成 «из шёлкаовой»。
const MATERIAL_FIX = [
  [/(?<![а-яёА-ЯЁ])полиэстер(а|ом)?(?![а-яёА-ЯЁ])/giu, 'из полиэстера'],
  [/(?<![а-яёА-ЯЁ])(?:хлопок|хлопка)(?![а-яёА-ЯЁ])/giu, 'из хлопка'],
  [/(?<![а-яёА-ЯЁ])(?:шёлк|шелк|шёлка|шелка)(?![а-яёА-ЯЁ])/giu, 'из шёлка'],
  [/(?<![а-яёА-ЯЁ])вискоз(а|ы)(?![а-яёА-ЯЁ])/giu, 'из вискозы'],
  [/(?<![а-яёА-ЯЁ])кружев(о|а)(?![а-яёА-ЯЁ])/giu, 'из кружева'],
  [/(?<![а-яёА-ЯЁ])деним(а)?(?![а-яёА-ЯЁ])/giu, 'из денима'],
  [/(?<![а-яёА-ЯЁ])(?:шерсть|шерсти|шёрсть|шёрсти)(?![а-яёА-ЯЁ])/giu, 'из шерсти'],
];
const PREP_BEFORE_RE = /(?:^|[\s,(])(?:из|с|со|без|для|в|во|на|от|по|под|и)$/iu;

export function polishRuTitle(title) {
  let out = String(title || '');
  for (const [re, replacement] of MATERIAL_FIX) {
    // 回调参数随正则是否有捕获组变化：统一取「最后一个参数当整串、倒数第二个当偏移」
    out = out.replace(re, (match, ...rest) => {
      const whole = String(rest[rest.length - 1] || '');
      const offset = Number(rest[rest.length - 2]) || 0;
      const before = whole.slice(0, offset).trimEnd().toLowerCase();
      if (PREP_BEFORE_RE.test(before)) return match;   // 前面已有介词（如 «из …» «с …»）就不动
      return replacement;
    });
  }
  return out.replace(/\s+/g, ' ').trim();
}
