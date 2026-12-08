// 1688 真实包装回填 + 分品类合理默认包装兜底（防 Ozon ML_INCORRECT_VOLUME_WEIGHT 体积重量拒审）。
// 优先级：逐 SKU 1688 实采 > 整品 1688 实采 > 商品尺寸 > 分品类默认兜底；自动过滤 >50kg 整箱批发重。

export const DEFAULT_PACKAGING = Object.freeze({
  weightG: 250,
  widthMm: 200,
  heightMm: 40,
  depthMm: 300,
});

const MAX_SINGLE_ITEM_WEIGHT_G = 50000;
const MIN_SINGLE_ITEM_WEIGHT_G = 10;
const MAX_SINGLE_DIM_MM = 3000;
const MIN_SINGLE_DIM_MM = 10;

const CATEGORY_PACKAGING_TIERS = [
  [/(行李箱|拉杆箱|登机箱|чемодан)/iu, { weightG: 3200, widthMm: 380, heightMm: 550, depthMm: 240 }],
  [/(板凳|凳子|餐椅|椅子|高凳|茶几|餐桌|书桌|置物架|推车|书架|鞋架|衣架|衣柜|鞋柜|储物柜|沙发|床架|Скамья|Стул|Табурет|Стол|Стеллаж|Шкаф|Кресло|Диван)/iu, { weightG: 2500, widthMm: 380, heightMm: 480, depthMm: 380 }],
  [/(运动鞋|板鞋|皮鞋|男鞋|女鞋|童鞋|短靴|长靴|靴子|拖鞋|凉鞋|кроссовк|ботинк|туфл|сапог|тапочк|сандал)/iu, { weightG: 750, widthMm: 240, heightMm: 120, depthMm: 320 }],
  [/(电饭煲|空气炸锅|咖啡机|榨汁机|吸尘器|吹风机|按摩器|筋膜枪|饭盒|便当盒|午餐盒|保温杯|水壶|炒锅|汤锅|кастрюл|сковород|ланч-бокс|термос|массажер|фен|чайник)/iu, { weightG: 650, widthMm: 220, heightMm: 120, depthMm: 240 }],
  [/(收纳箱|收纳盒|储物盒|整理箱|泡脚桶|кофр|контейнер|ящик|ванночк)/iu, { weightG: 500, widthMm: 260, heightMm: 120, depthMm: 320 }],
  [/(遥控|叉车|挖掘机|吊车|工程车|汽车模型|模型车|轨道车|玩具车|积木|手办|公仔|无人机|模型|玩具|игрушк|машинк|конструктор|модель|радиоуправля|квадрокоптер|экскаватор|погрузчик)/iu, { weightG: 450, widthMm: 180, heightMm: 120, depthMm: 240 }],
  [/(发夹|鲨鱼夹|发卡|耳环|耳钉|项链|手链|戒指|手机壳|保护膜|数据线|заколк|серьг|кольц|браслет|чехол|кабел)/iu, { weightG: 80, widthMm: 120, heightMm: 30, depthMm: 160 }],
];

export function defaultPackagingFor(category, sourceTitle = '') {
  const label = `${category?.zhName || ''} ${category?.ruName || ''} ${sourceTitle || ''}`;
  for (const [pattern, pkg] of CATEGORY_PACKAGING_TIERS) {
    if (pattern.test(label)) return { ...pkg };
  }
  return { ...DEFAULT_PACKAGING };
}

const bounded = (value, min, max) => {
  const n = Number(value);
  return Number.isFinite(n) && n >= min && n <= max ? Math.round(n) : null;
};

function readRawPackaging(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const rawWeight = Number(raw.weightG ?? raw.weight_g);
  if (Number.isFinite(rawWeight) && rawWeight > MAX_SINGLE_ITEM_WEIGHT_G) {
    return { weightG: null, depthMm: null, widthMm: null, heightMm: null, ignoredExtremeWeight: Math.round(rawWeight) };
  }
  const weightG = bounded(rawWeight, MIN_SINGLE_ITEM_WEIGHT_G, MAX_SINGLE_ITEM_WEIGHT_G);
  const depthMm = bounded(raw.depthMm ?? raw.depth_mm ?? raw.lengthMm ?? raw.length_mm, MIN_SINGLE_DIM_MM, MAX_SINGLE_DIM_MM);
  const widthMm = bounded(raw.widthMm ?? raw.width_mm, MIN_SINGLE_DIM_MM, MAX_SINGLE_DIM_MM);
  const heightMm = bounded(raw.heightMm ?? raw.height_mm, MIN_SINGLE_DIM_MM, MAX_SINGLE_DIM_MM);
  return { weightG, depthMm, widthMm, heightMm, ignoredExtremeWeight: null };
}

/** 从视觉分析报告（report['包装估算']）提取有效的单件包装估算；任一关键数值越界或全空返回 null。 */
export function extractVisionPackaging(reportOrVision) {
  const report = reportOrVision?.report && typeof reportOrVision.report === 'object'
    ? reportOrVision.report
    : reportOrVision;
  const raw = report?.['包装估算'] ?? report?.packagingEstimate;
  const parsed = readRawPackaging(raw);
  if (!parsed || parsed.ignoredExtremeWeight) return null;
  if (!parsed.weightG || !parsed.widthMm || !parsed.heightMm || !parsed.depthMm) return null;
  return {
    weightG: parsed.weightG,
    widthMm: parsed.widthMm,
    heightMm: parsed.heightMm,
    depthMm: parsed.depthMm,
  };
}

export function resolvePackagingFor({ sku, collected, category, vision = null }) {
  const sourceTitle = collected?.product?.global_data?.product_name || '';
  const fallback = defaultPackagingFor(category, sourceTitle);
  const skuRaw = readRawPackaging(sku?.packaging);
  const prodRaw = readRawPackaging(collected?.product?.global_data?.packaging?.dimensions);
  const measRaw = readRawPackaging(collected?.product?.global_data?.measurements);
  const visionRaw = extractVisionPackaging(vision);
  const pick = (key) => skuRaw?.[key] ?? prodRaw?.[key] ?? measRaw?.[key] ?? visionRaw?.[key] ?? fallback[key];
  const fromSku = Boolean(skuRaw && (skuRaw.weightG || skuRaw.depthMm || skuRaw.widthMm || skuRaw.heightMm));
  const fromProd = Boolean(prodRaw && (prodRaw.weightG || prodRaw.depthMm || prodRaw.widthMm || prodRaw.heightMm));
  const fromMeas = Boolean(measRaw && (measRaw.weightG || measRaw.depthMm || measRaw.widthMm || measRaw.heightMm));
  const source = fromSku ? 'sku' : (fromProd ? 'product' : (fromMeas ? 'measurements' : (visionRaw ? 'vision' : 'default')));
  const ignoredExtremeWeight = skuRaw?.ignoredExtremeWeight ?? prodRaw?.ignoredExtremeWeight ?? measRaw?.ignoredExtremeWeight ?? null;
  return {
    source,
    ignoredExtremeWeight,
    packaging: { weightG: pick('weightG'), widthMm: pick('widthMm'), heightMm: pick('heightMm'), depthMm: pick('depthMm') },
  };
}
