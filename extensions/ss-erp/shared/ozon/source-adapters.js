// 多货源平台（淘宝 / 天猫 / 拼多多）采集结果 → 精铺通道标准 product 契约转换器。
// 1688 继续由 content/donor/adapter-1688.js 直接产出标准 sku_matrix；
// 淘宝 / 天猫 / 拼多多复用 content/collect-content-script.js 同环境的
// SS_ERP_MARKETPLACE_PRODUCT_COLLECTOR / SS_ERP_PDD_PRODUCT_COLLECTOR，经本模块归一化后
// 100% 复用精铺第 2～9 阶段（SKU 确认、类目、AI 文案、阿里/生图、尺码包装、SW 后台队列、ERP 同步）。

const COLOR_KEY_RE = /颜色|主色|色彩|色号|款式|型号|分类|组合|风格|样式|图案|花色|套装|套餐|color|style/iu;
const SIZE_KEY_RE = /尺码|尺寸|码数|鞋码|身高|规格|容量|净含量|重量|size|spec/iu;
const WEIGHT_KEY_RE = /毛重|包装重|净重|克重|单品重|重量|weight/iu;
const DIM_KEY_RE = /包装尺寸|外箱尺寸|产品尺寸|外形尺寸|尺寸|长宽高|dimensions?|size/iu;

const text = (value) => String(value ?? '').trim();

function upgradeMarketplaceImageUrl(value) {
  let raw = text(value).replace(/^http:\/\//iu, 'https://');
  if (raw.startsWith('//')) raw = `https:${raw}`;
  if (!/^https:\/\/\S+$/u.test(raw)) return '';
  // 去掉淘宝 / 天猫 / 1688 低清缩略图尾缀（如 .jpg_60x60q90.jpg、_760x760q30.jpg_.webp、_q50.jpg_.webp、_.webp、_sum.jpg）拿高清原图
  raw = raw
    .replace(/(\.(?:jpe?g|png|webp))_\d{2,4}x\d{2,4}[^/?#]*\.(?:jpe?g|png|webp)(?:_\.webp)?(?=$|[?#])/iu, '$1')
    .replace(/(\.(?:jpe?g|png|webp))_q\d{1,3}\.(?:jpe?g|png|webp)(?:_\.webp)?(?=$|[?#])/iu, '$1')
    .replace(/(\.(?:jpe?g|png))_\.webp(?=$|[?#])/iu, '$1')
    .replace(/_\d{2,4}x\d{2,4}(?:q\d+)?(?=\.(?:jpe?g|png|webp)(?:$|[?#]))/iu, '')
    .replace(/_sum(?=\.(?:jpe?g|png|webp)(?:$|[?#]))/iu, '');
  return raw;
}

const uniqueUrls = (list) => {
  const seen = new Set();
  const out = [];
  for (const one of Array.isArray(list) ? list : []) {
    const clean = upgradeMarketplaceImageUrl(one);
    if (clean && !seen.has(clean)) {
      seen.add(clean);
      out.push(clean);
    }
  }
  return out;
};

/** 清洗并解析货源价格（支持 ¥/￥/元、逗号千分位、区间价取下限，以及分单位）。 */
export function parseMarketplacePrice(value, { inCents = false } = {}) {
  if (value == null || value === '') return null;
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || value <= 0) return null;
    const yuan = inCents ? value / 100 : value;
    return Math.round(yuan * 100) / 100;
  }
  const raw = text(value).replace(/[,，\s]+/gu, '');
  const match = raw.match(/(\d+(?:\.\d{1,4})?)/u);
  if (!match) return null;
  const num = Number(match[1]);
  if (!Number.isFinite(num) || num <= 0) return null;
  const yuan = inCents ? num / 100 : num;
  return Math.round(yuan * 100) / 100;
}

function resolveSourcePrice(record, platform) {
  if (!record || typeof record !== 'object') return null;
  const isPdd = text(platform).toLowerCase() === 'pdd' || text(platform).toLowerCase() === 'pinduoduo';
  const yuanCandidates = isPdd
    ? [record.groupPrice, record.group_price, record.minGroupPrice, record.min_group_price, record.purchasePrice, record.price, record.minPrice, record.normalPrice, record.normal_price]
    : [record.purchasePrice, record.price, record.minPrice, record.groupPrice, record.normalPrice];
  for (const cand of yuanCandidates) {
    const parsed = parseMarketplacePrice(cand);
    if (parsed !== null) return parsed;
  }
  const centsCandidates = [
    record.groupPriceInCents,
    record.group_price_in_cents,
    record.minGroupPriceInCents,
    record.priceInCents,
    record.price_in_cents,
  ];
  for (const cand of centsCandidates) {
    const parsed = parseMarketplacePrice(cand, { inCents: true });
    if (parsed !== null) return parsed;
  }
  return null;
}

const positiveInt = (value) => {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Math.round(n) : null;
};

function parseWeightToGrams(rawValue) {
  const raw = text(rawValue).toLowerCase();
  if (!raw) return null;
  const match = raw.match(/(\d+(?:\.\d+)?)\s*(kg|千克|公斤|g|克|斤)\b/iu)
    || raw.match(/(\d+(?:\.\d+)?)\s*(kg|千克|公斤|g|克|斤)/iu);
  if (!match) return null;
  const num = Number(match[1]);
  if (!Number.isFinite(num) || num <= 0) return null;
  const unit = match[2].toLowerCase();
  let grams = num;
  if (unit === 'kg' || unit === '千克' || unit === '公斤') grams = num * 1000;
  else if (unit === '斤') grams = num * 500;
  const rounded = Math.round(grams);
  return rounded >= 5 && rounded <= 100000 ? rounded : null;
}

function parseDimensionsToMm(rawValue) {
  const raw = text(rawValue).toLowerCase();
  if (!raw) return null;
  const tri = raw.match(/(\d+(?:\.\d+)?)\s*[*×xX]\s*(\d+(?:\.\d+)?)\s*[*×xX]\s*(\d+(?:\.\d+)?)\s*(mm|毫米|cm|厘米|m|米)?/iu);
  if (!tri) return null;
  const nums = [Number(tri[1]), Number(tri[2]), Number(tri[3])];
  if (!nums.every((n) => Number.isFinite(n) && n > 0)) return null;
  const unit = (tri[4] || '').toLowerCase();
  const factor = (unit === 'm' || unit === '米') ? 1000 : (unit === 'mm' || unit === '毫米') ? 1 : 10;
  const [l, w, h] = nums.map((n) => Math.round(n * factor));
  if (l > 3000 || w > 3000 || h > 3000) return null;
  return { lengthMm: l, widthMm: w, heightMm: h };
}

function collectAttributePairs(raw) {
  const lists = [raw?.attributes, raw?.props, raw?.goodsProperty, raw?.goods_property, raw?.params];
  const pairs = [];
  for (const list of lists) {
    if (Array.isArray(list)) {
      for (const item of list) {
        if (!item || typeof item !== 'object') continue;
        const name = text(item.name || item.key || item.label || item.spec_key);
        const value = Array.isArray(item.values) ? item.values.map(text).filter(Boolean).join(' ') : text(item.value || item.val || item.spec_value);
        if (name && value) pairs.push([name, value]);
      }
    } else if (list && typeof list === 'object') {
      for (const [k, v] of Object.entries(list)) {
        const name = text(k);
        const value = text(v);
        if (name && value) pairs.push([name, value]);
      }
    }
  }
  return pairs;
}

function extractPackagingFromAttributes(raw) {
  const pairs = collectAttributePairs(raw);
  let weightG = null;
  let dims = null;
  for (const [name, value] of pairs) {
    if (!weightG && WEIGHT_KEY_RE.test(name)) {
      weightG = parseWeightToGrams(value);
    }
    if (!dims && DIM_KEY_RE.test(name)) {
      dims = parseDimensionsToMm(value);
    }
  }
  return {
    weightG,
    lengthMm: dims?.lengthMm ?? null,
    widthMm: dims?.widthMm ?? null,
    heightMm: dims?.heightMm ?? null,
  };
}

function extractVariantAttrEntries(variant) {
  const entries = [];
  if (variant?.attrs && typeof variant.attrs === 'object' && !Array.isArray(variant.attrs)) {
    for (const [k, v] of Object.entries(variant.attrs)) {
      const val = text(v);
      if (val) entries.push([text(k), val]);
    }
  }
  const arraySources = [variant?.specs, variant?.skuSpecs, variant?.sku_specs, variant?.specList, variant?.properties];
  for (const src of arraySources) {
    if (!Array.isArray(src)) continue;
    for (const item of src) {
      if (!item || typeof item !== 'object') continue;
      const k = text(item.spec_key || item.specKey || item.name || item.key || item.label);
      const v = text(item.spec_value || item.specValue || item.value || item.val);
      if (v) entries.push([k, v]);
    }
    if (entries.length) break;
  }
  return entries;
}

function splitColorAndSize(variant, index) {
  const entries = extractVariantAttrEntries(variant);
  let colour = '';
  let size = '';
  for (const [k, val] of entries) {
    if (!colour && COLOR_KEY_RE.test(k)) colour = val;
    else if (!size && SIZE_KEY_RE.test(k)) size = val;
    else if (!colour) colour = val;
    else if (!size) size = val;
  }
  if (!colour && !size) {
    const rawName = text(variant?.name || variant?.specText);
    const parts = rawName.split(/\s*[/|;；]\s*/u).map(text).filter(Boolean);
    colour = parts[0] || `款式 ${index + 1}`;
    size = parts.length >= 2 ? parts.slice(1).join(' / ') : '';
  }
  return { color_name_cn: colour || `款式 ${index + 1}`, size_name_cn: size };
}

function collectCleanMp4Urls(candidates) {
  const seen = new Set();
  const out = [];
  for (const item of Array.isArray(candidates) ? candidates : []) {
    let raw = typeof item === 'string' ? text(item) : text(item?.url || item?.videoUrl || item?.video_url || item?.src || item?.playUrl);
    if (!raw) continue;
    if (raw.startsWith('//')) raw = `https:${raw}`;
    raw = raw.replace(/^http:\/\//iu, 'https://');
    try {
      const u = new URL(raw);
      if (u.protocol === 'https:' && /\.mp4(?:$|[?#])/iu.test(u.pathname + u.search) && !seen.has(u.href)) {
        seen.add(u.href);
        out.push(u.href);
      }
    } catch { /* ignore */ }
  }
  return out;
}

/**
 * 解析淘宝 / 天猫新版详情页 window.__ICE_APP_CONTEXT__.loaderData.home.data.res（或 __taobaoIceDetail 切片）
 * 为统一 rawMarketplace 结构（含完整 skuBase / skuCore.subPrice / SKU 图 / industryParamVO 参数）。
 */
export function extractTaobaoIceMarketplace(iceDetail) {
  const res = iceDetail && typeof iceDetail === 'object' ? iceDetail : null;
  if (!res || (!res.item && !res.skuBase)) return null;
  const item = res.item || {};
  const skuBase = res.skuBase || {};
  const sku2info = (res.skuCore && res.skuCore.sku2info) || {};
  const props = Array.isArray(skuBase.props) ? skuBase.props : [];
  const pvMap = new Map();
  for (const prop of props) {
    const pid = text(prop?.pid);
    const propName = text(prop?.name || prop?.propName);
    for (const val of Array.isArray(prop?.values) ? prop.values : []) {
      const vid = text(val?.vid);
      if (pid && vid) {
        pvMap.set(`${pid}:${vid}`, {
          propName: propName || pid,
          valName: text(val?.name),
          image: text(val?.image),
        });
      }
    }
  }
  const readSkuPrice = (info) => {
    if (!info || typeof info !== 'object') return null;
    return parseMarketplacePrice(info?.subPrice?.priceText)
      ?? parseMarketplacePrice(info?.subPrice?.priceMoney, { inCents: true })
      ?? parseMarketplacePrice(info?.price?.priceText)
      ?? parseMarketplacePrice(info?.price?.priceMoney, { inCents: true });
  };
  const fallbackPrice = readSkuPrice(sku2info['0']);
  const variants = (Array.isArray(skuBase.skus) ? skuBase.skus : []).map((row, idx) => {
    const skuId = text(row?.skuId || `tb-${idx + 1}`);
    const attrs = {};
    let skuImg = '';
    const parts = text(row?.propPath).split(';').filter(Boolean);
    for (const pair of parts) {
      const hit = pvMap.get(pair);
      if (!hit) continue;
      if (hit.valName) attrs[hit.propName] = hit.valName;
      if (!skuImg && hit.image) skuImg = hit.image;
    }
    const info = sku2info[skuId] || sku2info['0'] || {};
    const qtyRaw = Number(info?.quantity);
    return {
      skuId,
      attrs,
      name: Object.values(attrs).join(' / ') || `款式 ${idx + 1}`,
      price: readSkuPrice(info) ?? fallbackPrice,
      stock: Number.isSafeInteger(qtyRaw) && qtyRaw >= 0 ? qtyRaw : 99,
      image: skuImg,
    };
  });

  const attributes = [];
  const ip = res.plusViewVO && res.plusViewVO.industryParamVO;
  for (const list of [ip?.enhanceParamList, ip?.basicParamList]) {
    if (!Array.isArray(list)) continue;
    for (const entry of list) {
      const name = text(entry?.propertyName || entry?.name);
      const value = text(entry?.valueName || entry?.value);
      if (name && value) attributes.push({ name, value });
    }
  }

  const headVideos = res.componentsVO?.headImageVO?.videos;
  const itemVideos = item.videos;
  const videos = collectCleanMp4Urls([
    ...(Array.isArray(headVideos) ? headVideos : []),
    ...(Array.isArray(itemVideos) ? itemVideos : []),
  ]);

  return {
    title: text(item.title || res.componentsVO?.titleVO?.title?.title),
    shopName: text(res.seller?.shopName || res.componentsVO?.storeCardVO?.shopName),
    images: Array.isArray(item.images) ? item.images : [],
    videos,
    price: fallbackPrice,
    attributes,
    variants,
  };
}

/**
 * 将淘宝 / 天猫 / 拼多多采集结果归一化为精铺通道标准 product 形状。
 * 若 raw 已经是 1688 adapter1688 的标准形状（含 sku_matrix），原样返回。
 */
export function normalizeMarketplaceCapture(raw, { platform, productId, pageUrl }) {
  if (!raw || typeof raw !== 'object') throw new Error('商品页采集数据为空');
  if (Array.isArray(raw.sku_matrix) && raw.sku_matrix.length && raw.global_data) return raw;
  if (raw.taobaoIceDetail) {
    const fromIce = extractTaobaoIceMarketplace(raw.taobaoIceDetail);
    const existingLen = Array.isArray(raw.variants) ? raw.variants.length : 0;
    if (fromIce && fromIce.title && (fromIce.variants.length >= existingLen || existingLen === 0)) {
      raw = {
        ...raw,
        title: fromIce.title || raw.title,
        shopName: fromIce.shopName || raw.shopName,
        images: fromIce.images.length ? fromIce.images : raw.images,
        videos: Array.isArray(fromIce.videos) && fromIce.videos.length ? fromIce.videos : raw.videos,
        price: fromIce.price ?? raw.price,
        attributes: fromIce.attributes.length ? fromIce.attributes : raw.attributes,
        variants: fromIce.variants.length ? fromIce.variants : raw.variants,
      };
    }
  }

  const title = text(raw.title || raw.goodsName || raw.productName);
  if (!title) throw new Error('未能从商品页读取商品标题');
  const rawImages = uniqueUrls(raw.images || raw.gallery || raw.mainImages);
  const isPromoOrAuditBanner = (u) => /\/(?:ad-promotion|gaudit-image)\//iu.test(String(u || ''));
  const cleanMainImages = rawImages.filter((u) => !isPromoOrAuditBanner(u));
  const bannerImages = rawImages.filter((u) => isPromoOrAuditBanner(u));
  const images = cleanMainImages.length ? [...cleanMainImages, ...bannerImages] : rawImages;
  const detailImages = uniqueUrls(raw.detailImages || raw.detail_images);
  const videoUrls = collectCleanMp4Urls([
    ...(Array.isArray(raw.videos) ? raw.videos : []),
    ...(Array.isArray(raw.videoUrls) ? raw.videoUrls : []),
    ...(Array.isArray(raw.video_urls) ? raw.video_urls : []),
    ...(Array.isArray(raw.sourceVideos) ? raw.sourceVideos : []),
  ]);
  const fallbackPrice = resolveSourcePrice(raw, platform);

  const attrPkg = extractPackagingFromAttributes(raw);
  const weightG = positiveInt(raw.weightG ?? raw.weight_g ?? raw.packaging?.weight_g) ?? attrPkg.weightG;
  const lengthMm = positiveInt(raw.lengthMm ?? raw.length_mm ?? raw.depthMm ?? raw.packaging?.length_mm) ?? attrPkg.lengthMm;
  const widthMm = positiveInt(raw.widthMm ?? raw.width_mm ?? raw.packaging?.width_mm) ?? attrPkg.widthMm;
  const heightMm = positiveInt(raw.heightMm ?? raw.height_mm ?? raw.packaging?.height_mm) ?? attrPkg.heightMm;
  const hasPkg = Boolean(weightG || lengthMm || widthMm || heightMm);

  const rawVariants = Array.isArray(raw.variants) && raw.variants.length
    ? raw.variants
    : (Array.isArray(raw.skus) && raw.skus.length ? raw.skus : []);

  const seenIds = new Set();
  const skuMatrix = rawVariants.length
    ? rawVariants.map((variant, index) => {
      const baseId = text(variant?.skuId || variant?.sku_id || variant?.id || `${productId}-${index + 1}`);
      let uniqueId = baseId;
      let seq = 2;
      while (seenIds.has(uniqueId)) { uniqueId = `${baseId}-${seq}`; seq += 1; }
      seenIds.add(uniqueId);
      const specs = splitColorAndSize(variant, index);
      const amount = resolveSourcePrice(variant, platform) ?? fallbackPrice;
      const stockRaw = Number(variant?.stock ?? variant?.quantity);
      const stockQuantity = Number.isSafeInteger(stockRaw) && stockRaw >= 0 ? stockRaw : null;
      const skuImg = upgradeMarketplaceImageUrl(variant?.imageUrl || variant?.image || variant?.thumbUrl || (Array.isArray(variant?.images) ? variant.images[0] : ''))
        || images[index % Math.max(1, images.length)] || '';
      return {
        sku_unique_id: uniqueId,
        specs,
        price: { amount },
        stock_quantity: stockQuantity,
        sku_image_url: skuImg,
      };
    })
    : [{
      sku_unique_id: `${productId}-default`,
      specs: { color_name_cn: '默认款', size_name_cn: '' },
      price: { amount: fallbackPrice },
      stock_quantity: 99,
      sku_image_url: images[0] || '',
    }];

  return {
    meta_info: {
      source_url: text(pageUrl),
      source_platform: text(platform).toLowerCase(),
    },
    global_data: {
      offer_id: text(productId),
      product_name: title,
      category_name: text(raw.sourceCategory || raw.categoryName),
      images,
      ...(videoUrls.length ? { video_urls: videoUrls } : {}),
      media_gallery: {
        main_images: images,
        detail_images: detailImages,
        ...(videoUrls.length ? { video_urls: videoUrls } : {}),
      },
      price_range: fallbackPrice ? String(fallbackPrice) : '',
      ...(hasPkg ? {
        packaging: {
          dimensions: {
            weight_g: weightG,
            length_mm: lengthMm,
            width_mm: widthMm,
            height_mm: heightMm,
          },
        },
      } : {}),
    },
    sku_matrix: skuMatrix,
    detail_images: detailImages,
  };
}
