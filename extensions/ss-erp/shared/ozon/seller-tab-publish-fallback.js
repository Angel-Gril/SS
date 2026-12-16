// 跨 Tab 卖家后台登录态兜底发品辅助（POST /api/v1/item/create，EXPERIMENTAL 实验性降级通道）：
//   - 仅当官方 Seller API /v3/product/import 因凭证未配置/失效/401/403 权限不足被拒时触发实验性兜底；
//   - 普通校验错误（缺必填属性、价格越界、429 限流、502 网关抖动）绝不误走兜底，避免重复建品。
//   - 注意：卖家后台内部 /api/v1/item/create 契约随 Ozon 前端迭代可能变动，主发品仍严格以官方 Seller API 为准。
export const SELLER_TAB_FALLBACK_EXPERIMENTAL = true;

const FALLBACK_ELIGIBLE_RE = /(?:401|403|Api-Key|Client-Id|未配置\s*Ozon|凭证|权限|permission|unauthorized|unauthenticated|forbidden|company\s+is\s+blocked)/iu;
const NON_FALLBACK_RE = /\b(?:429|502|503|504)\b|missing_attribute|price_out_of_range|discount_for_low_price/iu;

export function isSellerApiFallbackEligibleError(errorOrMessage) {
  const msg = String((errorOrMessage && errorOrMessage.message) || errorOrMessage || '').trim();
  if (!msg || NON_FALLBACK_RE.test(msg)) return false;
  return FALLBACK_ELIGIBLE_RE.test(msg);
}

export function buildSellerTabItemCreatePayload(item, companyId = '') {
  const dims = (item && item.dimensions) || {};
  const images = (Array.isArray(item && item.images) ? item.images : [])
    .map((u) => String(u || '').trim())
    .filter((u) => /^https:\/\//u.test(u))
    .slice(0, 15);
  const attributes = (Array.isArray(item && item.attributes) ? item.attributes : [])
    .map((a) => ({
      id: Number(a && a.id),
      complex_id: 0,
      values: (Array.isArray(a && a.values) ? a.values : []).map((v) => (
        v && Number.isSafeInteger(Number(v.dictionary_value_id)) && Number(v.dictionary_value_id) > 0
          ? { dictionary_value_id: Number(v.dictionary_value_id), value: String(v.value || '') }
          : { value: String((v && v.value) || '') }
      )),
    }))
    .filter((a) => Number.isSafeInteger(a.id) && a.id > 0 && a.values.length);

  return {
    ...(String(companyId || '').trim() ? { company_id: String(companyId).trim() } : {}),
    offer_id: String((item && item.offerId) || '').trim(),
    name: String((item && item.name) || '').trim().slice(0, 200),
    description: String((item && item.description) || '').trim().slice(0, 6000),
    description_category_id: Number(item && item.categoryId) || 0,
    type_id: Number(item && item.typeId) || 0,
    price: String((item && item.price) || ''),
    ...(item && item.oldPrice ? { old_price: String(item.oldPrice) } : {}),
    currency_code: String((item && item.currency) || 'CNY').toUpperCase(),
    vat: String((item && item.vat) ?? '0'),
    weight: Number(item && item.weight) || 250,
    weight_unit: 'g',
    width: Number(dims.width) || 200,
    height: Number(dims.height) || 40,
    depth: Number(dims.depth) || 250,
    dimension_unit: 'mm',
    primary_image: images[0] || '',
    images,
    attributes,
  };
}

/** 仅官方 API 报凭证/401/403 错时尝试跨 Tab 卖家后台 Cookie 兜底发品，直接回写 offers 状态。 */
export async function trySellerTabFallbackImport({ send, pending, offers, apiErrorMessage }) {
  if (!isSellerApiFallbackEligibleError(apiErrorMessage)) return false;
  try {
    const fb = await send('ss-erp:direct-publish-seller-tab-fallback', { items: pending });
    if (!fb || !fb.ok || !Array.isArray(fb.items) || !fb.items.length) return false;
    const byOffer = new Map(fb.items.map((r) => [String(r.offerId), r]));
    for (const item of pending) {
      const hit = byOffer.get(item.offerId);
      if (hit && hit.ok) {
        Object.assign(offers[item.offerId], {
          state: hit.itemId > 0 ? 'created' : 'imported',
          productId: Number(hit.itemId) || offers[item.offerId].productId || 0,
          fallbackVia: 'seller-tab-cookie',
          errors: [],
        });
      } else {
        Object.assign(offers[item.offerId], { state: 'failed', errors: [`卖家后台兜底失败：${hit?.error || '未知原因'}`] });
      }
    }
    return true;
  } catch (fbErr) {
    const combined = `${apiErrorMessage}（卖家后台登录态兜底未成功：${String(fbErr?.message || fbErr).slice(0, 120)}）`;
    for (const item of pending) Object.assign(offers[item.offerId], { state: 'failed', errors: [combined] });
    return true;
  }
}
