// 多货源平台（淘宝 / 天猫 / 拼多多）采集结果 → 精铺通道标准 product 契约转换器。
// 1688 继续由 content/donor/adapter-1688.js 直接产出标准 sku_matrix；
// 淘宝 / 天猫 / 拼多多复用 content/collect-content-script.js 同环境的
// SS_ERP_MARKETPLACE_PRODUCT_COLLECTOR / SS_ERP_PDD_PRODUCT_COLLECTOR，经本模块归一化后
// 100% 复用精铺第 2～9 阶段（SKU 确认、类目、AI 文案、阿里/生图、尺码包装、SW 后台队列、ERP 同步）。

const COLOR_KEY_RE = /颜色|色彩|款式|型号|分类|组合|风格|样式|color|style/iu;
const SIZE_KEY_RE = /尺码|尺寸|码数|规格|容量|重量|size|spec/iu;

const text = (value) => String(value ?? '').trim();

const httpsUrl = (value) => {
  const raw = text(value).replace(/^http:\/\//iu, 'https://');
  if (raw.startsWith('//')) return `https:${raw}`;
  return /^https:\/\/\S+$/u.test(raw) ? raw : '';
};

const uniqueUrls = (list) => {
  const seen = new Set();
  const out = [];
  for (const one of Array.isArray(list) ? list : []) {
    const clean = httpsUrl(one);
    if (clean && !seen.has(clean)) {
      seen.add(clean);
      out.push(clean);
    }
  }
  return out;
};

const positiveNumber = (value) => {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : null;
};

const positiveInt = (value) => {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Math.round(n) : null;
};

function splitColorAndSize(variant, index) {
  const attrs = variant?.attrs && typeof variant.attrs === 'object' ? variant.attrs : null;
  let colour = '';
  let size = '';
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      const val = text(v);
      if (!val) continue;
      if (!colour && COLOR_KEY_RE.test(k)) colour = val;
      else if (!size && SIZE_KEY_RE.test(k)) size = val;
      else if (!colour) colour = val;
      else if (!size) size = val;
    }
  }
  if (!colour && !size) {
    const rawName = text(variant?.name || variant?.specText);
    const parts = rawName.split(/\s*[/|;；]\s*/u).map(text).filter(Boolean);
    colour = parts[0] || `款式 ${index + 1}`;
    size = parts.length >= 2 ? parts.slice(1).join(' / ') : '';
  }
  return { color_name_cn: colour || `款式 ${index + 1}`, size_name_cn: size };
}

/**
 * 将淘宝 / 天猫 / 拼多多采集结果归一化为精铺通道标准 product 形状。
 * 若 raw 已经是 1688 adapter1688 的标准形状（含 sku_matrix），原样返回。
 */
export function normalizeMarketplaceCapture(raw, { platform, productId, pageUrl }) {
  if (!raw || typeof raw !== 'object') throw new Error('商品页采集数据为空');
  if (Array.isArray(raw.sku_matrix) && raw.sku_matrix.length && raw.global_data) return raw;

  const title = text(raw.title || raw.goodsName || raw.productName);
  if (!title) throw new Error('未能从商品页读取商品标题');
  const images = uniqueUrls(raw.images || raw.gallery || raw.mainImages);
  const detailImages = uniqueUrls(raw.detailImages || raw.detail_images);
  const fallbackPrice = positiveNumber(raw.purchasePrice ?? raw.price ?? raw.minPrice);

  const weightG = positiveInt(raw.weightG ?? raw.weight_g ?? raw.packaging?.weight_g);
  const lengthMm = positiveInt(raw.lengthMm ?? raw.length_mm ?? raw.depthMm ?? raw.packaging?.length_mm);
  const widthMm = positiveInt(raw.widthMm ?? raw.width_mm ?? raw.packaging?.width_mm);
  const heightMm = positiveInt(raw.heightMm ?? raw.height_mm ?? raw.packaging?.height_mm);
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
      const amount = positiveNumber(variant?.price ?? variant?.purchasePrice) ?? fallbackPrice;
      const stockRaw = Number(variant?.stock ?? variant?.quantity);
      const stockQuantity = Number.isSafeInteger(stockRaw) && stockRaw >= 0 ? stockRaw : null;
      const skuImg = httpsUrl(variant?.imageUrl || variant?.image || variant?.thumbUrl || (Array.isArray(variant?.images) ? variant.images[0] : ''))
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
