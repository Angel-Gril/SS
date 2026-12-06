// 第 9 阶段「同步」（方案第 2 节，P4a）：上架做完后把结果记到 ERP。经后台的 ss-erp:direct-erp-sync（设备令牌，
// POST /api/extension-device/direct-listings）：ERP 按来源商品（平台 + 商品号）找货源商品记录，覆盖写它的 metadata.directListing
// （货号、Ozon 商品号、价格、图片、标题、类目），找不到就新建一条；不触发任何 Ozon 写入。
//   - 失败时记下错误、标为跳过（stages.js），不影响已经完成的上架；
//   - check 不查：ERP 按来源商品覆盖写，结果不确定时重发不会多出记录（ERP 也没有查询接口）；
//   - 不带 shopId：通道用的是「设置 → 直连密钥」里的 Ozon 店铺，不知道它在 ERP 里对应哪个店铺；
//   - 只同步第 8 阶段做完的货号，一次最多 100 个（ERP 的上限），多出来的不同步，写进产出的 notes。
// 载荷照 feat/extension-direct-unified 的 buildDirectListingSyncPayload（shared/publish/direct-workspace.js）：只带 ERP 收的字段，
// 图片只要 https、每个货号最多 15 张；标题用第一个货号上架时的标题。
import { activeErpShopId } from './stores.js';
import { isRunLost } from './workflow.js';

export const SYNC_MESSAGE = 'ss-erp:direct-erp-sync';
const MAX_ITEMS = 100;
const MAX_IMAGES = 15;

const text = (value) => String(value ?? '').trim();
const positiveId = (value) => (Number.isSafeInteger(Number(value)) && Number(value) > 0 ? Number(value) : null);
const httpsUrls = (list) => (Array.isArray(list) ? list : []).map(text)
  .filter((url) => /^https:\/\/\S+$/u.test(url) && url.length <= 2000).slice(0, MAX_IMAGES);

// 来源商品页的地址去掉查询串和锚点（1688 的地址后面常带推广参数）
function pageUrlOf(value) {
  try {
    const url = new URL(text(value));
    if (url.protocol !== 'https:' || url.username || url.password) return '';
    url.search = '';
    url.hash = '';
    return url.href.length <= 2000 ? url.href : '';
  } catch {
    return '';
  }
}

/** 第 1、3、7、8 阶段的产出 → { payload, notes }（不发请求）。platform、productId 是来源商品；shopId 可选。 */
export function planSync({ platform, productId, outputs, shopId = '' }) {
  const offers = Array.isArray(outputs.upload?.offers) ? outputs.upload.offers : [];
  if (!offers.length) throw new Error('第 8 阶段没有做完的货号，没有可同步的');
  const reviewed = new Map((outputs.review?.cards || []).flatMap((card) => card.items || []).map((item) => [item.offerId, item]));
  const items = offers.slice(0, MAX_ITEMS).map((offer) => {
    const item = reviewed.get(offer.offerId) || {};
    const id = positiveId(offer.productId);
    const price = text(item.price);
    const oldPrice = text(item.oldPrice);
    const currency = text(item.currency).toUpperCase();
    return {
      offerId: text(offer.offerId).slice(0, 200),
      ...(id ? { productId: String(id) } : {}),
      ...(price ? { price: price.slice(0, 40) } : {}),
      ...(oldPrice ? { oldPrice: oldPrice.slice(0, 40) } : {}),
      ...(currency.length >= 3 ? { currency: currency.slice(0, 8) } : {}),
      images: httpsUrls(item.images),
    };
  });
  const title = text(offers.map((offer) => reviewed.get(offer.offerId)?.name).find((name) => text(name))).slice(0, 500);
  if (!title) throw new Error('上架的货号没有标题，没有同步');
  const sourceUrl = pageUrlOf(outputs.collect?.sourceUrl);
  const categoryId = positiveId(outputs.category?.categoryId);
  const typeId = positiveId(outputs.category?.typeId);
  const cleanShopId = text(shopId);
  const payload = {
    sourcePlatform: text(platform).toLowerCase(),
    sourceProductId: text(productId),
    ...(cleanShopId ? { shopId: cleanShopId } : {}),
    ...(sourceUrl ? { sourceUrl } : {}),
    title,
    ...(categoryId ? { categoryId } : {}),
    ...(typeId ? { typeId } : {}),
    items,
  };
  const notes = offers.length > MAX_ITEMS ? [`ERP 一次最多收 ${MAX_ITEMS} 个货号，后面 ${offers.length - MAX_ITEMS} 个没有同步`] : [];
  return { payload, notes };
}

/** send 见 messages.js；storage 可选，用于读取当前 Ozon 店铺对应的 ERP shopId。 */
export function createSyncStage({ send, storage = null }) {
  if (typeof send !== 'function') throw new TypeError('createSyncStage 需要 send');
  return Object.freeze({
    run: async (ctx) => {
      const shopId = await activeErpShopId(storage);
      const { payload, notes } = planSync({ ...ctx, shopId });
      let result;
      try {
        result = await send(SYNC_MESSAGE, payload);
      } catch (error) {
        if (isRunLost(error)) throw error;
        throw new Error(`上架已经完成，结果没记到 ERP：${String(error?.message || error).slice(0, 200)}`);
      }
      return { supplyGoodsId: text(result?.supplyGoodsId), created: result?.created === true, itemCount: Number(result?.itemCount) || 0, notes };
    },
    check: async () => undefined,
  });
}
