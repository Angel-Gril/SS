// 生图提示词：纯规则生成，零模型
//
// 依据（实跑精铺 v20260803 得到）：
//   modules/image-generation/direct-prompt-plan.js
//     export function buildDirectImagePromptPlan({ rawData })    ← 只吃采集数据
//   modules/image-generation/direct-prompt-text.js
//     DIRECT_FORBIDDEN_ITEMS   ← 14 条硬编码负面清单
//   modules/image-generation/prompt-plan-schema.js
//     SHARED_SLOT_BLUEPRINTS   ← 7 个槽位（scene/detail/function/fitment/spec/package/poster）
//
// 关键结论：提示词不需要视觉模型。精铺的 vision 失败时 run-workflow 直接
// `.catch(() => ({}))` 然后照常进入 IMAGE 阶段，说明生图不依赖视觉理解。
// 结构化输入（标题 + 1688 属性 + 索引选的参考图）已经足够。

import {
  SELECTED_REFERENCE_LIMIT,
  selectReferences,
  evenSample,
} from './reference-selector.js';
import { resolveInfographicTemplate } from './infographic-templates.js';

export const DIRECT_PROMPT_VERSION = 'direct-prompt-v1';

// 通用/百货类目槽位蓝图（含三视图 + 特写 + 场景 + 功能 + 规格 + 包装）
export const SLOT_BLUEPRINTS = Object.freeze([
  { slotId: 'shared_gallery_1', sortOrder: 1, goalType: 'three_view_side', brief: '侧面 / 45° 立体视角（三视图之一），完整呈现商品厚度、轮廓比例与侧面细节', sellingPoint: 'Вид сбоку и объём' },
  { slotId: 'shared_gallery_2', sortOrder: 2, goalType: 'three_view_back', brief: '背面 / 底面完整视角（三视图之二），完整呈现背面结构、接口、背板或底座做工', sellingPoint: 'Вид сзади и конструкция' },
  { slotId: 'shared_gallery_3', sortOrder: 3, goalType: 'detail_image',    brief: '材质与工艺细节微距特写，聚焦表面纹理、边缘做工或核心零部件质感', sellingPoint: 'Материал и фактура' },
  { slotId: 'shared_gallery_4', sortOrder: 4, goalType: 'scene_image',     brief: '真实使用 / 摆放 / 安装场景图，清晰传达商品日常使用环境', sellingPoint: 'Сценарий применения' },
  { slotId: 'shared_gallery_5', sortOrder: 5, goalType: 'function_image',  brief: '核心功能卖点图，直观展现一个真实核心功能，不与其他图重复', sellingPoint: 'Ключевая функция' },
  { slotId: 'shared_gallery_6', sortOrder: 6, goalType: 'spec_board',      brief: '结构/材质/适配视觉一览图，禁止虚构数字尺寸，仅用商品结构与材质构图表达', sellingPoint: 'Характеристики без лишних цифр' },
  { slotId: 'shared_gallery_7', sortOrder: 7, goalType: 'package_image',   brief: '整洁零售包装与随附完整配件陈列图，严格基于来源可见配件', sellingPoint: 'Комплектация' },
]);

// 服饰/内衣/鞋包类目独立槽位蓝图（正面/侧面/背面三视图 + 面料微距 + 穿搭场景 + 舒适功能 + 包装）
export const APPAREL_SLOT_BLUEPRINTS = Object.freeze([
  { slotId: 'shared_gallery_1', sortOrder: 1, goalType: 'three_view_side', brief: '服饰侧面 / 45° 立体版型视角（三视图之一），展示剪裁线条、立体廓形与贴合度', sellingPoint: 'Посадка и силуэт сбоку' },
  { slotId: 'shared_gallery_2', sortOrder: 2, goalType: 'three_view_back', brief: '服饰背面完整视角（三视图之二），展示后背结构、走线、搭扣、肩带或腰线剪裁', sellingPoint: 'Вид сзади и крой' },
  { slotId: 'shared_gallery_3', sortOrder: 3, goalType: 'detail_image',    brief: '面料织纹与缝线工艺微距特写，聚焦透气纹理、车线、蕾丝/锁边或面料弹性质感', sellingPoint: 'Ткань и детали пошива' },
  { slotId: 'shared_gallery_4', sortOrder: 4, goalType: 'scene_image',     brief: '自然日常穿搭/居家/出行使用场景图，展现上身氛围与风格搭配', sellingPoint: 'Образ на каждый день' },
  { slotId: 'shared_gallery_5', sortOrder: 5, goalType: 'function_image',  brief: '核心穿着舒适度与结构亮点图（如透气、弹力、收腰、无痕支撑等可见结构）', sellingPoint: 'Комфорт и поддержка' },
  { slotId: 'shared_gallery_6', sortOrder: 6, goalType: 'spec_board',      brief: '版型亮点与质感细节组合展示图，不虚构厘米尺码数字，突出做工品质', sellingPoint: 'Качество исполнения' },
  { slotId: 'shared_gallery_7', sortOrder: 7, goalType: 'package_image',   brief: '整洁折叠成品与清新零售包装陈列图，干净商业棚拍质感', sellingPoint: 'Аккуратная упаковка' },
]);

const APPAREL_CATEGORY_RE = /(?:服装|服饰|女装|男装|童装|内衣|文胸|胸罩|内裤|睡衣|睡裙|连衣裙|半身裙|短裙|长裙|T恤|Polo|短袖|卫衣|毛衣|针织|衬衫|外套|大衣|羽绒服|夹克|裤|牛仔|袜|鞋|靴|包|帽|围巾|бюстгальтер|плать|юбк|футболк|поло|майк|топ|толстовк|худи|свитер|джемпер|кардиган|жилет|рубашк|блузк|куртк|пальто|брюк|джинс|шорт|костюм|бель[её]|носк|колгот|пижам|сорочк|халат|комбинезон|купальник|обув|кроссовк|ботинк|туфл|сумк|рюкзак|одежд|шапк)/iu;

const INTIMATE_OR_SENSITIVE_RE = /(?:内衣|文胸|胸罩|内裤|泳衣|泳装|比基尼|情趣|塑身衣|打底裤|卫生巾|护垫|脱毛|私处|бюстгальтер|трусы|нижн\S*\s*бель|бель[её]\s*жен|купальник|корсет|боди)/iu;

export function isApparelCategory(categoryName) {
  return APPAREL_CATEGORY_RE.test(String(categoryName || ''));
}

export function isIntimateOrSensitiveCategory(categoryName, title = '') {
  return INTIMATE_OR_SENSITIVE_RE.test(`${String(categoryName || '')} ${String(title || '')}`);
}

export function slotBlueprintsFor(categoryName) {
  return isApparelCategory(categoryName) ? APPAREL_SLOT_BLUEPRINTS : SLOT_BLUEPRINTS;
}

function summarizeVisionFacts(vision) {
  if (!vision || typeof vision !== 'object') return '';
  const pieces = [];
  const add = (label, raw) => {
    const val = Array.isArray(raw) ? raw.map((x) => clean(x, 60)).filter(Boolean).slice(0, 3).join(', ') : clean(raw, 160);
    if (val) pieces.push(`${label}: ${val}`);
  };
  add('visual_summary', vision['视觉总结'] || vision.summary);
  add('material', vision['材质判断'] || vision.material);
  add('craft', vision['工艺判断'] || vision.craft);
  add('highlights', vision['核心卖点'] || vision.sellingPoints);
  return pieces.join('; ');
}

// 负面清单：逐条对应 Ozon 图片驳回原因（照抄精铺 DIRECT_FORBIDDEN_ITEMS）
export const FORBIDDEN_ITEMS = Object.freeze([
  'no source-language marketplace copy outside preserved product artwork',
  'no pure white empty background or plain white cutout',
  'no OEM/original/certification/warranty claims without evidence',
  'no performance or safety improvement claims without evidence',
  'no scratch-proof, crash-proof, permanent, best, strongest, 100% claims',
  'no factory, workshop, production line, workers, machinery, QC table, warehouse, factory-direct copy',
  'no watermark, QR code, phone number, price, discount badge, marketplace UI',
  'no tiny unreadable typography, low contrast text, or long paragraphs',
  'no redesigned product, changed product shape, changed color, changed structure, or changed proportions',
  'no altered retail package artwork or translated product-surface text',
  'no invented accessory, omitted accessory, wrong SKU bundle, or wrong parts count',
  'no measurement lines, dimension labels, numeric cm/mm labels, or invented dimensions',
  'no wrong capacity unit, wrong SKU capacity, invented load capacity, or converted capacity/weight claims',
  'no generic benefit badge, standalone slogan badge, duplicated feature labels, or plain photo without Russian title',
]);

// 无意义的属性值（照抄精铺 isMeaninglessSkuFeature 的判定思路）
const MEANINGLESS = new Set([
  'default', 'none', 'null', 'undefined', 'unknown', 'object', 'reference_only',
  'sku_default', 'no', 'n/a', 'na', '-', '--', '无', '否', '默认', '其他', '其它',
]);

// 1688 属性名 → 提示词里用的语义槽
const FACT_KEYS = [
  { key: 'material', patterns: [/材质/, /材料/, /материал/i] },
  { key: 'color', patterns: [/颜色/, /色彩/, /色/, /цвет/i, /color/i] },
  { key: 'size', patterns: [/尺寸/, /规格/, /大小/, /размер/i, /size/i] },
  { key: 'capacity', patterns: [/容量/, /净含量/, /объ[её]м/i] },
  { key: 'style', patterns: [/风格/, /款式/, /стиль/i, /style/i] },
  { key: 'model', patterns: [/型号/, /model/i] },
  { key: 'craft', patterns: [/工艺/, /技法/, /craft/i] },
  { key: 'package', patterns: [/包装/, /包装内容/, /комплект/i] },
];

/** 从属性数组里提取有意义的 facts */
export function extractFacts(attributes) {
  const list = Array.isArray(attributes) ? attributes : [];
  const facts = {};
  for (const item of list) {
    const name = String((item && item.name) || '');
    const value = String((item && item.value) || '').trim();
    if (!value || MEANINGLESS.has(value.toLowerCase())) continue;
    if (value.length > 120) continue;
    const hit = FACT_KEYS.find((f) => f.patterns.some((re) => re.test(name)));
    if (!hit) continue;
    if (!facts[hit.key]) facts[hit.key] = value;
  }
  return facts;
}

/** 负面提示词组 */
export function buildNegativePrompt() {
  return FORBIDDEN_ITEMS.join(', ');
}

/**
 * 生成一张图的提示词。
 *
 * @param {object} input
 *   product  { title, categoryName?, attributes?[] }
 *   slot     SLOT_BLUEPRINTS 中的一项
 *   refs     selectReferences() 的结果
 *   variant  { label?, facts? }  SKU 变体
 */
export function buildSlotPrompt({
  product,
  slot,
  refs,
  variant,
  vision = null,
  customPrompt = '',
  template = null,
  script = null,
  allowRussianInfographic = false,
}) {
  const facts = variant && variant.facts ? variant.facts : extractFacts(product && product.attributes);
  const title = clean(product && product.title, 180);
  const category = clean(product && product.categoryName, 80);
  const visionLine = summarizeVisionFacts(vision);
  const userCustom = clean(customPrompt, 260);

  const factLine = Object.entries(facts)
    .filter(([, v]) => v)
    .map(([k, v]) => `${k}: ${v}`)
    .join('; ');

  const refLines = (refs || []).map((r) => `- ${r.visualRole}: ${r.reason}`).join('\n');
  const headline = allowRussianInfographic
    ? clean(script?.headline || slot.defaultHeadline || slot.sellingPoint, 48)
    : '';
  const callouts = allowRussianInfographic
    ? (Array.isArray(script?.callouts) && script.callouts.length ? script.callouts : (slot.defaultCallouts || []))
      .map((c) => clean(c, 40)).filter(Boolean).slice(0, 4)
    : [];
  const visualFocus = allowRussianInfographic ? clean(script?.visualFocus, 180) : '';

  const parts = [
    // 审核实测：生成图若不能一眼看出商品类型，Ozon 回 DESCRIPTION_DECLINE
    // 「Фото товара не соответствует его типу」。主图必须完整、正面、类型可辨。
    category ? `The product type must be unmistakable (${category}): full view of the actual reference product; preserve its visible shape, material, colour, structure and proportions; product occupies ${allowRussianInfographic ? '55-70%' : '70-80%'} of the frame; choose a setting suitable for this product; keep the entire product visible.` : '',
    allowRussianInfographic
      ? `Task: create one high-converting Ozon marketplace Russian e-commerce infographic slide (Инфографика), aspect ratio 3:4.`
      : `Task: create one Ozon marketplace product image, aspect ratio 3:4.`,
    template?.artStyle && allowRussianInfographic ? `Visual template style: ${template.artStyle}.` : '',
    `Goal type: ${slot.goalType}. ${slot.brief}`,
    visualFocus ? `Composition & angle direction: ${visualFocus}.` : '',
    category ? `Ozon category: ${category}.` : '',
    isIntimateOrSensitiveCategory(category, title)
      ? 'Ozon moderation safety: present the product neatly laid flat (flat-lay) or on an invisible ghost mannequin / clean minimalist hanger; NEVER show exposed human skin, bare torso, suggestive poses, or close-up anatomical body parts.'
      : '',
    variant && variant.label ? `SKU variant: ${clean(variant.label, 120)}.` : '',
    title
      // 源标题只作为隐藏身份元数据，不允许被渲染成可见文字
      ? `Hidden product identity (do not render Chinese characters or copy this raw title): ${title}.`
      : '',
    factLine ? `Grounded product facts (use ONLY these verified facts, never invent unverified numbers): ${factLine}.` : '',
    visionLine ? `Verified visual inspection report (follow these exact observed materials and details): ${visionLine}.` : '',
    userCustom ? `Additional visual art direction: ${userCustom}.` : '',
    refLines ? `Reference images and their roles:\n${refLines}` : '',
    allowRussianInfographic
      ? [
        headline ? `Render crisp Russian Cyrillic headline at top: "${headline}".` : '',
        callouts.length ? `Render ONLY these verified short Russian callout badges with clean minimalist icons/arrows: ${callouts.map((c) => `"${c}"`).join(' | ')}.` : '',
        'Use modern Ozon/Wildberries infographic hierarchy (clean typography, ample breathing room, zero Chinese/English text, zero prices/discounts/URLs/contacts/Chestny Znak).',
      ].filter(Boolean).join(' ')
      : `No added text, captions, lettering or badges. Convey the selling point through the product and composition.`,
    `Negative: ${buildNegativePrompt()}.`,
  ];

  return parts.filter(Boolean).join('\n');
}

/**
 * 生成整个计划：7 个共享槽位（按 8 套行业模板自动/手动分流，支持俄文信息图与三视图）+ 每个 SKU 一张干净无字英雄图（选项 1）。
 */
export function buildDirectPromptPlan({
  product,
  media,
  skus,
  perSkuCount = 8,
  vision = null,
  customPrompt = '',
  imageTemplate = 'auto',
  infographicScripts = null,
} = {}) {
  const refs = selectReferences(media, SELECTED_REFERENCE_LIMIT);
  const variants = normalizeSkus(skus, product);
  const template = resolveInfographicTemplate({
    requested: imageTemplate,
    categoryName: product && product.categoryName,
    title: product && product.title,
    vision,
  });
  const blueprints = template.slots;
  const scriptBySlot = infographicScripts && typeof infographicScripts === 'object' ? infographicScripts : {};

  const sharedSlots = blueprints.slice(0, 7).map((slot) => {
    const allowRussianInfographic = Boolean(template.infographic);
    return {
      ...slot,
      scope: 'shared',
      templateId: template.id,
      allowRussianInfographic,
      inputImageUrls: refs.map((r) => r.url).slice(0, SELECTED_REFERENCE_LIMIT),
      prompt: buildSlotPrompt({
        product,
        slot,
        refs,
        vision,
        customPrompt,
        template,
        script: scriptBySlot[slot.slotId] || null,
        allowRussianInfographic,
      }),
    };
  });

  const perSku = variants.map((variant) => {
    const hero = {
      slotId: `sku_hero_${variant.key}`,
      sortOrder: 0,
      goalType: 'hero_image',
      brief: '主图：完整正面商品占画面 68%~78%，干净商业布景，严格保留参考图的颜色、形状与规格细节，绝对无任何文字或角标',
      sellingPoint: 'Главное изображение товара',
    };
    const urls = uniqueUrls([
      variant.sourceImageUrl,
      ...refs.map((r) => r.url),
    ]).slice(0, 9);
    return {
      variantKey: variant.key,
      variantLabel: variant.label,
      imageCount: perSkuCount,
      slots: [{
        ...hero,
        scope: 'sku',
        allowRussianInfographic: false,
        inputImageUrls: urls,
        prompt: buildSlotPrompt({
          product,
          slot: hero,
          refs,
          variant,
          vision,
          customPrompt,
          allowRussianInfographic: false,
        }),
      }],
    };
  });

  const hasVision = Boolean(summarizeVisionFacts(vision));
  return {
    version: DIRECT_PROMPT_VERSION,
    templateId: template.id,
    aspectRatio: '3:4',
    referenceIds: refs.map((r) => r.refId),
    sharedGallery: sharedSlots,
    perSku,
    negativePrompt: buildNegativePrompt(),
    requiresVision: false,
    usesVisionReport: hasVision,
  };
}

function normalizeSkus(skus, product) {
  const list = Array.isArray(skus) ? skus : [];
  const out = [];
  for (const item of list) {
    const key = String((item && item.key) || '');
    if (!key) continue;
    out.push({
      key,
      label: clean(item.label, 120),
      sourceImageUrl: String((item && item.imageUrl) || ''),
      facts: extractFacts(product && product.attributes),
    });
  }
  if (out.length) return out;
  return [{ key: 'default', label: '产品级', sourceImageUrl: '', facts: extractFacts(product && product.attributes) }];
}

function uniqueUrls(list) {
  const seen = new Set();
  const out = [];
  for (const value of list) {
    const v = String(value == null ? '' : value).trim();
    if (!v || seen.has(v)) continue;
    seen.add(v);
    out.push(v);
  }
  return out;
}

function clean(value, max) {
  return String(value == null ? '' : value).replace(/\s+/g, ' ').trim().slice(0, max);
}

export function directPromptInfo() {
  return Object.freeze({
    version: DIRECT_PROMPT_VERSION,
    slots: SLOT_BLUEPRINTS.length,
    forbiddenItems: FORBIDDEN_ITEMS.length,
    requiresVision: false,
  });
}
