// Ozon 内容评级高分引擎（精铺通道共享）：
//   1. JSON 富内容（属性 22336 / 11254，Ozon 官方 version 0.3：raTextBlock + 可选 raVideo + raShowcase roll）
//   2. 原生 JSON 尺码表（属性 13164，Ozon 官方 version 0.1 tc 表格，按 SKU 俄码/国际码/体重区间自动生成）
//   3. #Хэштеги 俄文长尾搜索词（属性 22232，最多 20 个、每个 ≤ 28 字符、去中文与营销词、转标准 #词组）

export const OZON_RICH_CONTENT_ATTR_IDS = Object.freeze([22336, 11254]);
export const OZON_SIZE_CHART_ATTR_ID = 13164;
export const OZON_SEARCH_TAGS_ATTR_ID = 23171;
export const OZON_RU_SIZE_ATTR_ID = 4295;
export const OZON_VIDEO_URL_ATTR_ID = 21841;
export const OZON_VIDEO_NAME_ATTR_ID = 21837;

export function isOfficialOzonTempVideoUrl(rawUrl) {
  const s = text(rawUrl);
  if (!s) return false;
  try {
    const u = new URL(s);
    if (u.protocol !== 'https:' || u.username || u.password || u.port || u.hash || u.search) return false;
    return /^(?:cdn\d*\.ozone\.ru|ir(?:-\d+)?\.ozone\.ru|ir(?:-\d+)?\.ozonstatic\.cn)$/i.test(u.hostname)
      && /^\/s3\/sc-temporary\/(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_.-]+\.mp4$/i.test(u.pathname);
  } catch {
    return false;
  }
}

export function pickPrimarySourceVideoUrl(product) {
  if (!product || typeof product !== 'object') return '';
  const list = [];
  if (Array.isArray(product?.global_data?.video_urls)) list.push(...product.global_data.video_urls);
  if (Array.isArray(product?.global_data?.media_gallery?.video_urls)) list.push(...product.global_data.media_gallery.video_urls);
  if (Array.isArray(product?.video_urls)) list.push(...product.video_urls);
  if (Array.isArray(product?.sourceVideos)) {
    for (const v of product.sourceVideos) list.push(typeof v === 'string' ? v : (v?.url || v?.videoUrl || v?.src));
  }
  for (const raw of list) {
    let s = text(raw);
    if (!s) continue;
    if (s.startsWith('//')) s = `https:${s}`;
    s = s.replace(/^http:\/\//iu, 'https://');
    try {
      const u = new URL(s);
      if (u.protocol === 'https:' && /\.mp4(?:$|[?#])/iu.test(u.pathname + u.search)) return u.href;
    } catch { /* ignore */ }
  }
  return '';
}

export function buildOzonVideoAttributes({ fields = [], videoUrl = '', videoTitle = 'product-video.mp4' } = {}) {
  const cleanUrl = text(videoUrl);
  if (!isOfficialOzonTempVideoUrl(cleanUrl)) return [];
  const fieldIds = new Set((Array.isArray(fields) ? fields : []).map(fieldIdOf));
  if (!fieldIds.has(OZON_VIDEO_URL_ATTR_ID)) return [];
  const out = [{ id: OZON_VIDEO_URL_ATTR_ID, complex_id: 100001, values: [{ value: cleanUrl }] }];
  if (fieldIds.has(OZON_VIDEO_NAME_ATTR_ID)) {
    const safeTitle = text(videoTitle).replace(/[^\w.\-\sЀ-ӿ]+/gu, '_').slice(0, 80) || 'product-video.mp4';
    out.push({ id: OZON_VIDEO_NAME_ATTR_ID, complex_id: 100001, values: [{ value: safeTitle }] });
  }
  return out;
}

const HAN_RE = /[\u3400-\u9fff]/u;
const CYRILLIC_RE = /[А-Яа-яЁё]/u;
const BANNED_TAG_RE = /(?:распродаж|скидк|акци|хит|оптом|дешев|бесплатн|1688|taobao|pdd|pinduoduo|ozon|wildberries|wb|новинк\s*202\d)/iu;
// M42-P0：Ozon FB_hashtag_prohibited 高危禁售标签拦截（儿童安全带改装扣/消音扣、武器弹药、烟酒、违禁药、非法渔具等）
const PROHIBITED_TAG_RE = /(?:накладк[аи]\s+на\s+ремень\s+детск|адаптер\s+ремня\s+безопасн|заглушк[аи]\s+ремня|удлинител[ья]\s+ремня\s+безопасн|взрывчат|детонатор|фейерверк|электрошокер|арбалет|кастет|газов\w*\s+баллончик|вейп|сигарет|табак|морфин|марихуан|героин|электроудочк|браконьерск\w*\s+сет|рыболовн\w*\s+сет|дрон\s+fpv|нацистск|экстремизм)/iu;

const PROHIBITED_TITLE_BLOCK_RE = /(?:炸药|雷管|烟花|鞭炮|打火机油|汽油|硫酸|盐酸|农药|除草剂|杀虫剂|枪支|手枪|步枪|电击器|指虎|弓弩|催泪瓦斯|管制刀具|电子烟|烟弹|香烟|雪茄|白酒|伏特加|威士忌|吗啡|大麻|处方药|呼吸机|输液泵|手术器械|血糖传感器|活体昆虫|多肉植物|植物种子|儿童安全带固定器|儿童安全带护肩|安全带三角固定器|安全带插扣|安全带消音扣|防勒护肩套|电捕鱼器|накладк[аи]\s+на\s+ремень\s+детск|адаптер\s+ремня\s+безопасн|заглушк[аи]\s+ремня|взрывчат|фейерверк|электрошокер|вейп|сигарет)/iu;
const PROHIBITED_TITLE_SENSITIVE_RE = /(?:充电宝|移动电源|锂电池|蓄电池|电动平衡车|电动滑板车|香水|指甲油|发胶|摩丝|保健品|膳食补充剂|蛋白粉|GPS追踪器|对讲机|电钻|电锯|角磨机|повербанк|литий-ионн|электросамокат|духи|биодобавк|трекер\s+gps|бензопил)/iu;

export function assessJingpuRiskNote(rawTitle) {
  const s = text(rawTitle).replace(/ё/giu, 'е');
  if (!s) return '';
  const blockHit = s.match(PROHIBITED_TITLE_BLOCK_RE);
  if (blockHit) {
    return `风控预警（禁售红线）：标题命中高危词「${blockHit[0]}」，该类商品在 Ozon 极易触发禁售拒审或跨境禁运，建议谨慎上架或核查平台禁售清单`;
  }
  const sensHit = s.match(PROHIBITED_TITLE_SENSITIVE_RE);
  if (sensHit) {
    return `物流风控提示（敏感货）：标题命中「${sensHit[0]}」，可能涉及带电/液体/保健/电机敏货，请确认所选跨境物流线路支持承运`;
  }
  return '';
}
const INT_SIZE_RE = /\b(XXS|XS|S|M|L|XL|XXL|2XL|3XL|XXXL|4XL|XXXXL|5XL|6XL)\b/i;
const WEIGHT_JIN_RE = /(\d{2,3})\s*[-~～至到]\s*(\d{2,3})\s*斤/u;
const WEIGHT_KG_RE = /(\d{2,3})\s*[-~～至到]\s*(\d{2,3})\s*(?:kg|кг|公斤|千克)/iu;

const text = (v) => String(v ?? '').trim();
const fieldIdOf = (f) => Number(f?.attributeId ?? f?.id ?? 0);

export function findOzonRichContentField(fields) {
  const list = Array.isArray(fields) ? fields : [];
  for (const id of OZON_RICH_CONTENT_ATTR_IDS) {
    const hit = list.find((f) => fieldIdOf(f) === id);
    if (hit) return hit;
  }
  return list.find((f) => /rich[-\s]*(?:контент|content)|json\s*富内容|富内容/iu.test(text(f?.name))) || null;
}

export function findOzonSizeChartField(fields) {
  const list = Array.isArray(fields) ? fields : [];
  return list.find((f) => fieldIdOf(f) === OZON_SIZE_CHART_ATTR_ID)
    || list.find((f) => /таблица\s+размеров\s*json|size\s*chart|json\s*尺码|json大小图表/iu.test(text(f?.name)))
    || null;
}

export function findOzonSearchTagsField(fields) {
  const list = Array.isArray(fields) ? fields : [];
  return list.find((f) => fieldIdOf(f) === OZON_SEARCH_TAGS_ATTR_ID)
    || list.find((f) => /х[еэ]штег|hashtag|主题标签/iu.test(text(f?.name)))
    || null;
}

export function normalizeOzonSearchTags(rawTags, maxCount = 20) {
  const rawList = Array.isArray(rawTags)
    ? rawTags
    : text(rawTags).split(/[,\n;，；]+/u);
  const seen = new Set();
  const out = [];
  for (const raw of rawList) {
    const cleaned = text(raw)
      .replace(/^#+/u, '')
      .replace(/https?:\/\/\S+/giu, '')
      .replace(/["'«»()[\]{}<>!?.,;:/*+=\\|]+/gu, ' ')
      .replace(/\s+/gu, ' ')
      .trim()
      .toLowerCase();
    if (!cleaned || cleaned.length < 2 || cleaned.length > 28) continue;
    if (HAN_RE.test(cleaned) || !CYRILLIC_RE.test(cleaned)) continue;
    if (BANNED_TAG_RE.test(cleaned) || PROHIBITED_TAG_RE.test(cleaned.replace(/ё/gu, 'е'))) continue;
    if (seen.has(cleaned)) continue;
    seen.add(cleaned);
    out.push(cleaned);
    if (out.length >= maxCount) break;
  }
  return out;
}

export function formatOzonHashtagValue(tags) {
  const clean = normalizeOzonSearchTags(tags);
  if (!clean.length) return '';
  // Ozon BR_hashtags_symbols_validation 严禁连字符（如 мэри-джейн / серо-голубой）或任何非字母数字下划线符号
  const formatted = [];
  let totalLen = 0;
  for (const tag of clean) {
    const token = tag
      .replace(/[^\p{L}\p{N}_]+/gu, '_')
      .replace(/_+/gu, '_')
      .replace(/^_+|_+$/gu, '');
    if (token.length < 2) continue;
    const item = `#${token}`;
    if (totalLen + (formatted.length ? 1 : 0) + item.length > 900) break;
    formatted.push(item);
    totalLen += (formatted.length > 1 ? 1 : 0) + item.length;
  }
  return formatted.join(' ');
}

export function buildOzonRichContentV03({ description = '', images = [], videoUrl = '' } = {}) {
  const cleanDesc = text(description)
    .replace(/<br\s*\/?>/giu, '\n')
    .replace(/<li[^>]*>/giu, '\n')
    .replace(/<[^>]+>/gu, '')
    .replace(/https?:\/\/\S+/giu, '')
    .trim();
  const paragraphs = cleanDesc
    ? cleanDesc.split(/\r?\n+/u).map(text).filter((line) => line.length >= 2 && !HAN_RE.test(line))
    : [];
  const validImages = [...new Set(
    (Array.isArray(images) ? images : [])
      .map(text)
      .filter((u) => /^https:\/\//iu.test(u)),
  )].slice(0, 12);
  const validVideo = /^https:\/\//iu.test(text(videoUrl)) ? text(videoUrl) : '';

  if (!paragraphs.length && !validImages.length && !validVideo) return '';

  const content = [];
  if (paragraphs.length) {
    content.push({
      widgetName: 'raTextBlock',
      theme: 'default',
      padding: 'type2',
      gapSize: 'm',
      text: {
        size: 'size3',
        align: 'left',
        color: 'color1',
        items: paragraphs.slice(0, 12).map((line) => ({ type: 'text', content: line.slice(0, 800) })),
      },
    });
  }
  if (validVideo) {
    content.push({
      widgetName: 'raVideo',
      type: 'embedded',
      width: 300,
      height: 168.5,
      sources: [{ type: 'video/mp4', src: validVideo }],
    });
  }
  if (validImages.length) {
    content.push({
      widgetName: 'raShowcase',
      type: 'roll',
      blocks: validImages.map((src) => ({
        imgLink: '',
        img: {
          src,
          srcMobile: src,
          alt: '',
          position: 'to_the_edge',
          positionMobile: 'to_the_edge',
          widthMobile: 900,
          heightMobile: 1200,
          width: 900,
          height: 1200,
        },
      })),
    });
  }
  return JSON.stringify({ content, version: 0.3 });
}

function extractWeightRangeRu(label) {
  const s = text(label);
  const jin = WEIGHT_JIN_RE.exec(s);
  if (jin) {
    const lo = Math.round(Number(jin[1]) * 0.5);
    const hi = Math.round(Number(jin[2]) * 0.5);
    if (lo >= 25 && hi <= 150 && hi >= lo) return `${lo}–${hi}`;
  }
  const kg = WEIGHT_KG_RE.exec(s);
  if (kg) {
    const lo = Number(kg[1]);
    const hi = Number(kg[2]);
    if (lo >= 25 && hi <= 150 && hi >= lo) return `${lo}–${hi}`;
  }
  return '';
}

export function buildOzonSizeChartJson({ skus = [], rows = [] } = {}) {
  const ruSizeBySku = new Map();
  for (const row of Array.isArray(rows) ? rows : []) {
    if (Number(row?.attributeId) === OZON_RU_SIZE_ATTR_ID && row?.skuKey != null && text(row?.value)) {
      ruSizeBySku.set(String(row.skuKey), text(row.value));
    }
  }
  const byKey = new Map();
  for (const sku of Array.isArray(skus) ? skus : []) {
    const key = String(sku?.key ?? '');
    const label = text(sku?.label || sku?.name || '');
    const intMatch = INT_SIZE_RE.exec(label);
    const intSize = intMatch ? intMatch[1].toUpperCase() : '';
    const ruSize = ruSizeBySku.get(key) || '';
    const weightKg = extractWeightRangeRu(label);
    if (!intSize && !ruSize) continue;
    const dedupe = `${ruSize}|${intSize}`;
    if (!byKey.has(dedupe)) {
      byKey.set(dedupe, { ruSize: ruSize || intSize, intSize: intSize || ruSize, weightKg });
    } else if (weightKg && !byKey.get(dedupe).weightKg) {
      byKey.get(dedupe).weightKg = weightKg;
    }
  }
  const entries = [...byKey.values()];
  if (entries.length < 2) return '';

  const body = [
    { data: [['Российский размер', 'RU'], ...entries.map((e) => e.ruSize)] },
    { data: [['Международный размер', 'INT'], ...entries.map((e) => e.intSize)] },
  ];
  if (entries.some((e) => e.weightKg)) {
    body.push({ data: [['Рекомендуемый вес', 'кг'], ...entries.map((e) => e.weightKg || '—')] });
  }
  return JSON.stringify({
    version: 0.1,
    content: [{ widgetName: 'tc', title: 'Таблица размеров', body }],
  });
}
