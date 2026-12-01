// 第 1 阶段「采集」（方案第 2 节；第 10 节第 2 条：采集只信 page-bridge.js 按 offerId 隔离过的数据）。
// 数据在 1688 商品页上由入口（entry.js）采：入口向 content/page-bridge.js 要按当前 offerId 隔离过的页面数据，
// 交给 content/donor/adapter-1688.js 解析，再把结果回给本页。这里核对回来的数据确实是这个商品的，存进状态记录。
//
// 本页和入口之间的消息：本页用 chrome.tabs.sendMessage 发给所在标签页的顶层页面（frameId 0），入口只回应
// 来自本页地址的消息。宿主页脚本发不出也收不到这类消息。entry.js 是普通脚本，不能 import，那边各写了一份同名常量。
export const PAGE_INFO_MESSAGE = 'ss-erp:jingpu-page-info';
export const CAPTURE_MESSAGE = 'ss-erp:jingpu-capture';

const OFFER_URL = /^https:\/\/detail\.1688\.com\/offer\/(\d{6,20})\.html(?:[?#]|$)/u;

/** 1688 商品页地址里的商品号；不是商品页时返回空字符串。 */
export function offerIdOf(url) {
  return OFFER_URL.exec(String(url ?? ''))?.[1] || '';
}

/**
 * 核对入口回来的采集结果 { pageUrl, bridgeUrl, product }：采集前后商品页、page-bridge 看到的页面、
 * adapter 记下的来源地址都必须是 productId 这个商品。返回第 1 阶段的产出 { offerId, sourceUrl, product }。
 */
export function checkCapture(capture, productId) {
  if (!capture || typeof capture !== 'object') throw new Error('商品页没有回采集结果');
  const pageOffer = offerIdOf(capture.pageUrl);
  if (pageOffer !== productId) {
    throw new Error(`商品页已经不是这个商品（现在是 ${pageOffer || '别的页面'}），这次采集的数据不用`);
  }
  if (offerIdOf(capture.bridgeUrl) !== productId) throw new Error('页面数据不是这个商品的，这次采集的数据不用');
  const product = capture.product;
  if (!product || typeof product !== 'object' || offerIdOf(product.meta_info?.source_url) !== productId) {
    throw new Error('采集结果不是这个商品的，这次采集的数据不用');
  }
  if (!Array.isArray(product.sku_matrix) || !product.sku_matrix.length) throw new Error('页面里没有读到 SKU');
  return { offerId: productId, sourceUrl: capture.pageUrl, product };
}

/** requestCapture() 向入口要一次采集结果（页面里是发 CAPTURE_MESSAGE）。 */
export function createCollectStage({ requestCapture }) {
  if (typeof requestCapture !== 'function') throw new TypeError('createCollectStage 需要 requestCapture');
  return Object.freeze({ run: async (ctx) => checkCapture(await requestCapture(), ctx.productId) });
}
