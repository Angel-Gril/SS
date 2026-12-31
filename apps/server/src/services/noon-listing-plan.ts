
import { publicImageCandidate } from 'shared/catalog-workspace';
import { noonMarkets, type NoonAttributeWireValue, type NoonListingInput, type NoonListingPlan } from 'shared/noon-listing';
import type { NoonRequirements, NoonMode } from 'shared/noon';

type Rule = NoonRequirements['required'][number];
export type NoonCategoryRules = { source: NoonMode; category: string; attributes: Rule[] };

const lang = { en: 'LANGUAGE_EN', ar: 'LANGUAGE_AR' } as const;
const attributeTypes = new Set([
  'ATTRIBUTE_TYPE_TEXT', 'ATTRIBUTE_TYPE_SELECT', 'ATTRIBUTE_TYPE_NUMERIC', 'ATTRIBUTE_TYPE_METRIC',
  'ATTRIBUTE_TYPE_BOOL', 'ATTRIBUTE_TYPE_DATETIME',
]);
const safeAttrName = /^[a-z][a-z0-9_]{0,119}$/u;
const validCode = (code: string) => safeAttrName.test(code) && !['constructor', 'prototype'].includes(code);
const textLooksLike = (value: string, language: 'en' | 'ar') => language === 'en' ? /[A-Za-z]/u.test(value) : /\p{Script=Arabic}/u.test(value);

function valueIssue(rule: Rule, value: string | number | boolean, unit?: string) {
  const type = rule.attribute_type;
  if (!attributeTypes.has(type)) return '此属性类型暂需在官方后台核对';
  if (type !== 'ATTRIBUTE_TYPE_METRIC' && unit) return '该属性不接受计量单位';
  if (type === 'ATTRIBUTE_TYPE_BOOL') return typeof value === 'boolean' ? null : '请选择布尔值';
  if (type === 'ATTRIBUTE_TYPE_SELECT') return typeof value === 'string' && rule.attribute_options.includes(value) ? null : '请选择官方枚举值，区分大小写';
  if (type === 'ATTRIBUTE_TYPE_NUMERIC' || type === 'ATTRIBUTE_TYPE_METRIC') {
    if (typeof value !== 'number' || !Number.isFinite(value)) return '请输入数字';
    if (value < 0 && rule.is_negative_allowed !== true) return '该属性不接受负数';
    if ((rule.number_min != null && value < rule.number_min) || (rule.number_max != null && value > rule.number_max)) return '超出官方数值范围';
    if (type === 'ATTRIBUTE_TYPE_METRIC' && (!unit || !rule.attribute_metric_units.includes(unit))) return '请选择官方允许的计量单位';
    return null;
  }
  if (typeof value !== 'string' || !value.trim() || /<\/?[a-z!][^>]*>/iu.test(value)) return '请输入纯文本';
  if (type === 'ATTRIBUTE_TYPE_DATETIME') {
    const ms = Date.parse(value);
    if (!Number.isFinite(ms) || !/^\d{4}-\d{2}-\d{2}T\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/u.test(value)
      || new Date(ms).toISOString().slice(0, 19) !== value.slice(0, 19)) return '请输入有效的 UTC 日期时间';
    if ((rule.date_min && ms < Date.parse(rule.date_min)) || (rule.date_max && ms > Date.parse(rule.date_max))) return '超出官方日期范围';
    return null;
  }
  const n = Array.from(value).length;
  if ((rule.min_characters != null && n < rule.min_characters) || (rule.max_characters != null && n > rule.max_characters)) return '文字长度不符合类目要求';
  // The third-party contract can contain arbitrary patterns. Do not execute those in the ERP.
  if (rule.additional_validation_regex) return '该属性有额外格式规则，请在 Noon 后台核对';
  return null;
}

export function buildNoonListingPlan(input: NoonListingInput, supplied: NoonCategoryRules | null): NoonListingPlan {
  const result: NoonListingPlan = {
    market: input.market, currency: input.businessModel === 'global' ? 'USD' : noonMarkets[input.market].currency,
    rules: 'unverified', blocking: [], contentRequest: null, packagingRequest: null, pricingRequest: null, stockRequest: null,
    notes: [
      '本页生成请求示例。没有发送、开售、锁定库存或验证店铺权限。',
      '已有卖家 SKU 可能覆盖平台原商品，正式提交前须核对该项目全部 SKU 和父商品归属。',
      '关键词保留在草稿供文案审核。只有官方类目明确支持的属性才会生成请求字段。',
    ],
  };
  const add = (field: string, message: string) => {
    if (!result.blocking.some(issue => issue.field === field && issue.message === message)) result.blocking.push({ field, message });
  };
  const targetSkus = new Set<string>();
  input.variants.forEach((sku, index) => {
    if (!sku.partnerSku || targetSkus.has(sku.partnerSku)) add('variants.' + index + '.partnerSku', '卖家 SKU 不能为空或在此商品内重复');
    else targetSkus.add(sku.partnerSku);
    if (input.variants.length > 1 && !sku.size) add('variants.' + index + '.size', '多变体商品需要明确填写每个变体的尺码');
    if (sku.size && input.variants.slice(0, index).some(row => row.size === sku.size)) add('variants.' + index + '.size', '同一父商品内的尺码不能重复。不同颜色请分别建草稿并核对分组');
  });
  const skuValid = !result.blocking.some(issue => issue.field.startsWith('variants.'));
  const priceItems: Array<Record<string, unknown>> = [];
  let priceOk = skuValid;
  const priced = new Set<string>();
  input.pricing.forEach((row, index) => {
    const amount = Number(row.amount);
    const msrp = row.msrp ? Number(row.msrp) : null;
    if (!targetSkus.has(row.partnerSku) || priced.has(row.partnerSku) || !row.amount || !Number.isFinite(amount) || amount <= 0
      || (msrp !== null && (!Number.isFinite(msrp) || msrp < amount))) {
      priceOk = false;
      add('pricing.' + index, '请选择本草稿的变体，售价需要大于零，建议零售价不得低于售价或供货价');
    } else {
      priced.add(row.partnerSku);
      priceItems.push(input.businessModel === 'global'
        ? { partner_sku: row.partnerSku, transfer_price_usd: amount, ...(msrp !== null ? { msrp_usd: msrp } : {}) }
        : { partner_sku: row.partnerSku, country_code: input.market, price: amount, ...(msrp !== null ? { msrp } : {}) });
    }
  });
  if (priceOk && priceItems.length) result.pricingRequest = {
    method: 'POST',
    path: input.businessModel === 'global' ? '/xborder-pricing/v1/transfer-price/upsert' : '/pricing/v1/pricing/upsert',
    body: { items: priceItems },
  };

  let stockOk = skuValid;
  const stocked = new Set<string>();
  const stockItems: Array<Record<string, unknown>> = [];
  input.stock.forEach((row, index) => {
    const key = JSON.stringify([row.partnerSku, row.warehouseCode]);
    if (!targetSkus.has(row.partnerSku) || stocked.has(key) || !row.warehouseCode || row.quantity == null
      || !Number.isSafeInteger(row.quantity) || row.quantity < 0 || row.quantity > 2_147_483_647) {
      stockOk = false;
      add('stock.' + index, '请填本草稿的变体、仓库代码和可售绝对数量。同仓同 SKU 只填一次');
    } else {
      stocked.add(key);
      stockItems.push({ partner_sku: row.partnerSku, warehouse_code: row.warehouseCode, qty: row.quantity });
    }
  });
  if (stockOk && stockItems.length) result.stockRequest = {
    method: 'POST', path: '/stock/v1/stock-update', body: { items: stockItems },
  };

  if (input.businessModel === 'global') {
    const items = input.variants.flatMap((row, index) => {
      const pack = row.packaging;
      if (pack?.lengthMm == null || pack.widthMm == null || pack.heightMm == null || pack.weightG == null) {
        add('variants.' + index + '.packaging', 'Global 商品需核对每个 SKU 的实测包裹长宽高和重量');
        return [];
      }
      return [{
        partner_sku: row.partnerSku,
        dimensions_cm: { length: pack.lengthMm / 10, width: pack.widthMm / 10, height: pack.heightMm / 10 },
        actual_weight_kg: pack.weightG / 1000,
        ...(row.hsCode ? { hs_code: row.hsCode } : {}),
      }];
    });
    if (skuValid && items.length === input.variants.length) result.packagingRequest = { method: 'POST',
      path: '/xborder-pricing/v1/product/upsert', body: { items } };
  }

  const operationsIssues = result.blocking.length;
  if (!input.brand) add('brand', '填品牌，并在正式刊登前核对品牌权属');
  const images = input.images.flatMap(raw => {
    const item = publicImageCandidate(raw);
    return item ? [item] : [];
  });
  if (!images.length || images.length !== input.images.length || new Set(images).size !== images.length || !input.mediaReviewed) {
    add('images', '请核对图片使用权、格式、公开免登录访问和主图顺序，移除重复或带签名的地址');
  }
  for (const language of ['en', 'ar'] as const) {
    const copy = input.content[language];
    for (const name of ['title', 'description'] as const) {
      const text = copy[name];
      if (!textLooksLike(text, language) || /<\/?[a-z!][^>]*>|https?:\/\/|www\.|[\w.+-]+@[\w.-]+\.[a-z]{2,}/iu.test(text)) {
        add('content.' + language + '.' + name, '内容须使用目标语言的纯文本，避免网址、邮箱及 HTML');
      }
    }
    if (new Set(copy.keywords.map(word => word.normalize('NFKC').toLowerCase())).size !== copy.keywords.length) {
      result.notes.push((language === 'en' ? '英文' : '阿语') + '搜索短语有重复，请在文案审核时去重。');
    }
  }
  if (!input.category) add('category', '请选择目标站点类目，不能直接套用来源类目编号');
  if (!supplied || supplied.category !== input.category || !supplied.attributes.length) {
    add('category', '需要获取此类目的官方属性要求，当前只完成离线检查');
    return result;
  }
  result.rules = supplied.source;
  if (supplied.source === 'sandbox') result.notes.push('官方静态沙箱返回模拟数据，不能用于证明实际类目准入。');
  const ruleByCode = new Map(supplied.attributes.map(row => [row.attribute_code, row]));
  const entries = new Map<string, NoonListingInput['attributes'][number]['values']>();
  const textCodes = new Map<string, 'title' | 'description'>([['product_title', 'title'], ['long_description', 'description']]);
  for (const row of input.attributes) {
    if (!validCode(row.code) || !ruleByCode.has(row.code) || entries.has(row.code) || textCodes.has(row.code)
      || (row.code.endsWith('_unit') && ruleByCode.get(row.code.slice(0, -5))?.attribute_type === 'ATTRIBUTE_TYPE_METRIC')) {
      add('attributes.' + row.code, '属性代码无效、重复或需要通过对应专用字段编辑');
      continue;
    }
    entries.set(row.code, row.values);
  }
  for (const [code, field] of textCodes) {
    const rule = ruleByCode.get(code);
    if (rule?.is_localizable === true) entries.set(code, (['en', 'ar'] as const).flatMap(language => {
      const value = input.content[language][field];
      return value ? [{ value, language }] : [];
    }));
    else if (code === 'product_title') add('category', '官方类目未提供可本地化的 product_title，不能生成标题报文');
    else {
      if (rule?.is_mandatory) add('category', '官方描述规则与双语草稿不兼容，请在平台核对');
      else result.notes.push('此类目未列出可本地化的 long_description，描述暂保留在草稿。');
    }
  }
  const attributes: NoonContentAttributes = Object.create(null) as NoonContentAttributes;
  const validMetricUnits = new Set<string>();
  for (const rule of supplied.attributes) {
    const code = rule.attribute_code;
    if (code.endsWith('_unit') && ruleByCode.get(code.slice(0, -5))?.attribute_type === 'ATTRIBUTE_TYPE_METRIC') continue;
    const values = entries.get(code) ?? [];
    const field = 'attributes.' + code;
    if (!validCode(code)) {
      if (rule.is_mandatory) add('category', '官方类目包含当前不支持的必填属性编码');
      continue;
    }
    if (rule.is_mandatory && !values.length) {
      add(field, '缺少类目必填项');
      continue;
    }
    if (!values.length) continue;
    const messages = new Set<string>();
    const byLang = { en: 0, ar: 0, common: 0 };
    const attrValues: NoonAttributeWireValue[] = [];
    const units: NoonAttributeWireValue[] = [];
    for (const row of values) {
      if (rule.is_localizable !== Boolean(row.language)) {
        messages.add(rule.is_localizable ? '该属性须按英语和阿语填写' : '该属性使用统一值，无需语言标识');
        continue;
      }
      const order = ++byLang[row.language ?? 'common'];
      const max = rule.is_multivalued ? Math.min(rule.max_values ?? 16, 16) : 1;
      if (order > max) messages.add('属性值数量超过官方限制');
      const issue = valueIssue(rule, row.value, row.unit);
      if (issue) messages.add(issue);
      const metadata = {
        ...(row.language ? { language: lang[row.language] } : {}),
        ...(rule.is_multivalued ? { sort: order } : {}),
      };
      attrValues.push({ value: row.value, ...metadata });
      if (rule.attribute_type === 'ATTRIBUTE_TYPE_METRIC' && row.unit) units.push({ value: row.unit, ...metadata });
    }
    if (rule.is_mandatory && rule.is_localizable && (!byLang.en || !byLang.ar)) messages.add('两种语言分别填写必填属性');
    for (const message of messages) add(field, message);
    if (messages.size === 0) {
      attributes[code] = { values: attrValues };
      if (units.length) {
        validMetricUnits.add(code + '_unit');
        attributes[code + '_unit'] = { values: units };
      }
    }
  }
  for (const rule of supplied.attributes) {
    const code = rule.attribute_code;
    if (rule.is_mandatory && code.endsWith('_unit') && ruleByCode.get(code.slice(0, -5))?.attribute_type === 'ATTRIBUTE_TYPE_METRIC' && !validMetricUnits.has(code)) {
      add('attributes.' + code, '缺少配对的官方计量单位');
    }
  }
  if (skuValid && result.blocking.length === operationsIssues) result.contentRequest = {
    skus: input.variants.map(row => ({ partner_sku: row.partnerSku, ...(row.size ? { size: row.size } : {}) })),
    brand: input.brand, category: input.category, images: images.map((url, index) => ({ url, sort: index + 1 })), attributes,
  };
  return result;
}

type NoonContentAttributes = NonNullable<NoonListingPlan['contentRequest']>['attributes'];
