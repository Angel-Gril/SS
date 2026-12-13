/**
 * 拼多多采购单静默拦截回填（仅运行于 mobile.pinduoduo.com / mobile.yangkeduo.com/orders.html）
 * + 拼多多商品页 window.rawData 直读工具。
 * 零模拟点击、零额外轮询请求，仅缓存页面自身拉取的 order_list_v4 响应供用户一键回传 ERP。
 */
(function () {
  'use strict';

  const ORDER_API_RE = /\/proxy\/api\/api\/aristotle\/order_list_v4/i;
  const cachedOrders = new Map();

  function normalizePddOrderRecord(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const orderSn = String(raw.order_sn || raw.orderSn || '').trim();
    if (!orderSn) return null;
    const trackingNumber = String(
      raw.tracking_number || raw.trackingNumber || raw.shipping?.tracking_number || '',
    ).trim();
    const carrier = String(
      raw.shipping_name || raw.shipping?.shipping_name || '其他',
    ).trim();
    const amountCents = Number(raw.display_amount ?? raw.order_amount ?? raw.pay_amount ?? 0);
    const amountCny = amountCents > 0 ? Math.round(amountCents) / 100 : 0;
    const goodsName = String(raw.order_goods?.[0]?.goods_name || raw.goods_name || '').trim();
    return {
      purchasePlatform: 'pinduoduo',
      purchaseOrderId: orderSn,
      domesticTrackingNumber: trackingNumber,
      domesticCarrier: carrier,
      purchaseAmount: amountCny > 0 ? amountCny : undefined,
      goodsName,
    };
  }

  function ingestOrderListPayload(payload) {
    const list = payload?.orders || payload?.order_list || payload?.data?.orders || [];
    if (!Array.isArray(list)) return 0;
    let added = 0;
    for (const raw of list) {
      const normalized = normalizePddOrderRecord(raw);
      if (normalized) {
        cachedOrders.set(normalized.purchaseOrderId, normalized);
        added++;
      }
    }
    return added;
  }

  function readPddWindowRawData(win) {
    const raw = (win || globalThis).rawData;
    if (!raw || typeof raw !== 'object') return null;
    const goods = raw.store?.initDataObj?.goods || raw.initDataObj?.goods || raw.goods || null;
    if (!goods) return null;
    return {
      goodsId: String(goods.goodsID || goods.goodsId || ''),
      title: String(goods.goodsName || ''),
      minGroupPrice: Number(goods.minGroupPrice || 0) / 100,
      skus: Array.isArray(goods.skus) ? goods.skus.map((s) => ({
        skuId: String(s.skuID || s.skuId || ''),
        price: Number(s.groupPrice || s.normalPrice || 0) / 100,
        quantity: Number(s.quantity || 0),
        thumbUrl: String(s.thumbUrl || ''),
        specs: Array.isArray(s.specs) ? s.specs.map((sp) => `${sp.spec_key}:${sp.spec_value}`) : [],
      })) : [],
    };
  }

  function installPassiveOrderObserver() {
    if (typeof window === 'undefined') return;
    const host = String(window.location?.hostname || '').toLowerCase();
    const pathname = String(window.location?.pathname || '').toLowerCase();
    if (!/^(?:mobile\.)?(?:pinduoduo|yangkeduo)\.com$/i.test(host) || !pathname.includes('orders')) return;

    const origFetch = window.fetch;
    if (typeof origFetch === 'function') {
      window.fetch = function patchedFetch(input, init) {
        const url = typeof input === 'string' ? input : (input && input.url) || '';
        const promise = origFetch.apply(this, arguments);
        if (ORDER_API_RE.test(url)) {
          promise.then((res) => res.clone().json().then(ingestOrderListPayload).catch(() => {})).catch(() => {});
        }
        return promise;
      };
    }

    window.addEventListener('message', (event) => {
      if (event.source !== window || !event.data || event.data.type !== 'ss-erp:pdd-orders-snapshot-request') return;
      window.postMessage({
        type: 'ss-erp:pdd-orders-snapshot-response',
        orders: Array.from(cachedOrders.values()),
      }, window.location.origin);
    });
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { normalizePddOrderRecord, ingestOrderListPayload, readPddWindowRawData };
  } else {
    installPassiveOrderObserver();
  }
})();
