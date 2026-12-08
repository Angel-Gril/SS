// 第 1 阶段「采集」（方案第 2 节；第 10 节第 2 条：采集只信 page-bridge.js 按 offerId 隔离过的数据）。
// 数据在 1688 商品页上由入口（entry.js）采：入口向 content/page-bridge.js 要按当前 offerId 隔离过的页面数据，
// 交给 content/donor/adapter-1688.js 解析，再把结果回给本页。这里核对回来的数据确实是这个商品的，存进状态记录。
//
// 本页和入口之间的消息：本页用 chrome.tabs.sendMessage 发给所在标签页的顶层页面（frameId 0），入口只回应
// 来自本页地址的消息。宿主页脚本发不出也收不到这类消息。entry.js 是普通脚本，不能 import，那边各写了一份同名常量。
import { normalizeMarketplaceCapture } from '../../shared/ozon/source-adapters.js';

export const PAGE_INFO_MESSAGE = 'ss-erp:jingpu-page-info';
export const CAPTURE_MESSAGE = 'ss-erp:jingpu-capture';

const OFFER_1688_URL = /^https:\/\/detail\.1688\.com\/offer\/(\d{6,20})\.html(?:[?#]|$)/u;
const PDD_HOST = /^(?:(?:mobile|pifa|www)\.)?(?:yangkeduo|pinduoduo)\.com$/iu;
const ALLOWED_EXACT_ORIGINS = new Set([
  'https://detail.1688.com',
  'https://item.taobao.com',
  'https://detail.tmall.com',
]);

/** 判断父页 origin 是否属于精铺通道允许的 4 个货源平台（1688 / 淘宝 / 天猫 / 拼多多）。 */
export function isAllowedSourceOrigin(origin) {
  const raw = String(origin ?? '').trim();
  if (ALLOWED_EXACT_ORIGINS.has(raw)) return true;
  try {
    const u = new URL(raw);
    return u.protocol === 'https:' && PDD_HOST.test(u.hostname);
  } catch {
    return false;
  }
}

/** 解析 1688 / 淘宝 / 天猫 / 拼多多 商品详情页 URL → { platform, productId, origin, label }；非商品页返回 null。 */
export function parseSourcePage(url) {
  const raw = String(url ?? '').trim();
  const m1688 = OFFER_1688_URL.exec(raw);
  if (m1688) return { platform: '1688', productId: m1688[1], origin: 'https://detail.1688.com', label: '1688' };
  let parsed;
  try { parsed = new URL(raw); } catch { return null; }
  if (parsed.protocol !== 'https:') return null;
  if (parsed.hostname === 'item.taobao.com' && /^\/item\.htm$/iu.test(parsed.pathname)) {
    const id = parsed.searchParams.get('id') || '';
    if (/^\d{6,20}$/u.test(id)) return { platform: 'taobao', productId: id, origin: parsed.origin, label: '淘宝' };
  }
  if (parsed.hostname === 'detail.tmall.com' && /^\/item\.htm$/iu.test(parsed.pathname)) {
    const id = parsed.searchParams.get('id') || '';
    if (/^\d{6,20}$/u.test(id)) return { platform: 'tmall', productId: id, origin: parsed.origin, label: '天猫' };
  }
  if (PDD_HOST.test(parsed.hostname)) {
    const id = parsed.searchParams.get('goods_id') || /^\/goods\/(\d{6,20})(?:[/?#]|$)/iu.exec(parsed.pathname)?.[1] || '';
    if (/^\d{6,20}$/u.test(id)) return { platform: 'pinduoduo', productId: id, origin: parsed.origin, label: '拼多多' };
  }
  return null;
}

/** 兼容旧调用：1688 或其他支持平台的商品页商品号；不是商品页时返回空字符串。 */
export function offerIdOf(url) {
  return parseSourcePage(url)?.productId || '';
}

/**
 * 核对入口回来的采集结果 { pageUrl, bridgeUrl, product, rawMarketplace? }：采集前后商品页、page-bridge 看到的页面、
 * adapter 记下的来源地址都必须是 productId（且平台匹配）这个商品。返回第 1 阶段的产出 { offerId, sourceUrl, product }。
 */
export function checkCapture(capture, productId, expectedPlatform = '') {
  if (!capture || typeof capture !== 'object') throw new Error('商品页没有回采集结果');
  const pageInfo = parseSourcePage(capture.pageUrl);
  if (!pageInfo || pageInfo.productId !== productId || (expectedPlatform && pageInfo.platform !== expectedPlatform)) {
    throw new Error(`商品页已经不是这个商品（现在是 ${pageInfo?.productId || '别的页面'}），这次采集的数据不用`);
  }
  const bridgeInfo = parseSourcePage(capture.bridgeUrl);
  if (!bridgeInfo || bridgeInfo.productId !== productId || bridgeInfo.platform !== pageInfo.platform) {
    throw new Error('页面数据不是这个商品的，这次采集的数据不用');
  }
  const product = capture.product || (capture.rawMarketplace
    ? normalizeMarketplaceCapture(capture.rawMarketplace, { platform: pageInfo.platform, productId, pageUrl: capture.pageUrl })
    : null);
  const productInfo = parseSourcePage(product?.meta_info?.source_url);
  if (!product || typeof product !== 'object' || !productInfo || productInfo.productId !== productId) {
    throw new Error('采集结果不是这个商品的，这次采集的数据不用');
  }
  if (!Array.isArray(product.sku_matrix) || !product.sku_matrix.length) throw new Error('页面里没有读到 SKU');
  return { offerId: productId, sourceUrl: capture.pageUrl, product };
}

/** requestCapture() 向入口要一次采集结果（页面里是发 CAPTURE_MESSAGE）。 */
export function createCollectStage({ requestCapture }) {
  if (typeof requestCapture !== 'function') throw new TypeError('createCollectStage 需要 requestCapture');
  return Object.freeze({ run: async (ctx) => checkCapture(await requestCapture(), ctx.productId, ctx.platform) });
}
