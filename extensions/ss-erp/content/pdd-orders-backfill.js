/**
 * 拼多多采购单静默拦截回填（仅运行于 mobile.pinduoduo.com / mobile.yangkeduo.com/orders.html 的 MAIN 世界）
 * + 拼多多商品页 window.rawData 直读工具。
 * 同时被动监听 window.fetch 与 XMLHttpRequest（零模拟点击、零额外发包），缓存 order_list_v4 响应供一键回传 ERP。
 */
(function () {
  'use strict';

  var ORDER_API_RE = /\/proxy\/api\/api\/aristotle\/order_list_v4/i;
  var PDD_SKU_API_RE = /\/proxy\/api\/api\/oak\/integration\/render\/sku/i;
  var cachedOrders = new Map();
  var lastCapturedSkuPayload = null;
  var lastCursor = '';
  var cursorStallCount = 0;

  function normalizePddOrderRecord(raw) {
    if (!raw || typeof raw !== 'object') return null;
    var orderSn = String(raw.order_sn || raw.orderSn || '').trim();
    if (!orderSn) return null;
    var trackingNumber = String(
      raw.tracking_number || raw.trackingNumber || (raw.shipping && raw.shipping.tracking_number) || '',
    ).trim();
    var carrier = String(
      raw.shipping_name || (raw.shipping && raw.shipping.shipping_name) || '其他',
    ).trim();
    var amountCents = Number(raw.display_amount != null ? raw.display_amount : (raw.order_amount != null ? raw.order_amount : (raw.pay_amount || 0)));
    var amountCny = amountCents > 0 ? Math.round(amountCents) / 100 : 0;
    var goodsName = String((raw.order_goods && raw.order_goods[0] && raw.order_goods[0].goods_name) || raw.goods_name || '').trim();
    return {
      purchasePlatform: 'pinduoduo',
      purchaseOrderId: orderSn,
      domesticTrackingNumber: trackingNumber,
      domesticCarrier: carrier,
      purchaseAmount: amountCny > 0 ? amountCny : undefined,
      goodsName: goodsName,
    };
  }

  function notifyCachedCount() {
    if (typeof window === 'undefined' || !window.postMessage) return;
    try {
      window.postMessage({
        type: 'ss-erp:pdd-orders-cached-count',
        count: cachedOrders.size,
      }, window.location.origin);
    } catch (_e) {}
  }

  function ingestOrderListPayload(payload) {
    var nextCursor = String((payload && (payload.offset || payload.cursor || (payload.data && payload.data.offset))) || '');
    if (nextCursor && nextCursor === lastCursor) {
      cursorStallCount += 1;
    } else if (nextCursor) {
      lastCursor = nextCursor;
      cursorStallCount = 0;
    }
    var list = (payload && (payload.orders || payload.order_list || (payload.data && payload.data.orders))) || [];
    if (!Array.isArray(list)) return 0;
    var added = 0;
    for (var i = 0; i < list.length; i++) {
      var normalized = normalizePddOrderRecord(list[i]);
      if (normalized) {
        cachedOrders.set(normalized.purchaseOrderId, normalized);
        added++;
      }
    }
    if (added > 0) notifyCachedCount();
    return added;
  }

  function readPddWindowRawData(win) {
    var raw = (win || globalThis).rawData;
    if (!raw || typeof raw !== 'object') return null;
    var goods = (raw.store && raw.store.initDataObj && raw.store.initDataObj.goods)
      || (raw.initDataObj && raw.initDataObj.goods)
      || raw.goods
      || null;
    if (!goods) return null;
    return {
      goodsId: String(goods.goodsID || goods.goodsId || ''),
      title: String(goods.goodsName || ''),
      minGroupPrice: Number(goods.minGroupPrice || 0) / 100,
      skus: Array.isArray(goods.skus) ? goods.skus.map(function (s) {
        return {
          skuId: String(s.skuID || s.skuId || ''),
          price: Number(s.groupPrice || s.normalPrice || 0) / 100,
          quantity: Number(s.quantity || 0),
          thumbUrl: String(s.thumbUrl || ''),
          specs: Array.isArray(s.specs) ? s.specs.map(function (sp) { return sp.spec_key + ':' + sp.spec_value; }) : [],
        };
      }) : [],
    };
  }

  function installPassiveOrderObserver() {
    if (typeof window === 'undefined') return;
    var host = String((window.location && window.location.hostname) || '').toLowerCase();
    var pathname = String((window.location && window.location.pathname) || '').toLowerCase();

    // Always allow PDD goods page to respond to window.rawData queries
    window.addEventListener('message', function (event) {
      if (event.source !== window || !event.data) return;
      if (event.data.type === 'ss-erp:pdd-rawdata-request') {
        window.postMessage({
          type: 'ss-erp:pdd-rawdata-response',
          requestId: event.data.requestId || '',
          data: readPddWindowRawData(window),
          skuPayload: lastCapturedSkuPayload,
        }, window.location.origin);
        return;
      }
      if (event.data.type === 'ss-erp:pdd-orders-snapshot-request') {
        window.postMessage({
          type: 'ss-erp:pdd-orders-snapshot-response',
          requestId: event.data.requestId || '',
          orders: Array.from(cachedOrders.values()),
          cursor: lastCursor,
          stalled: cursorStallCount >= 2 ? 'CURSOR_STALLED' : '',
        }, window.location.origin);
      }
    });

    if (!/^(?:mobile\.)?(?:pinduoduo|yangkeduo)\.com$/i.test(host) || (pathname.indexOf('orders') < 0 && pathname.indexOf('goods') < 0)) return;

    // 1) Passive fetch interceptor
    var origFetch = window.fetch;
    if (typeof origFetch === 'function') {
      window.fetch = function patchedFetch(input, init) {
        var url = typeof input === 'string' ? input : (input && input.url) || '';
        var promise = origFetch.apply(this, arguments);
        if (ORDER_API_RE.test(url)) {
          promise.then(function (res) {
            return res.clone().json().then(ingestOrderListPayload).catch(function () {});
          }).catch(function () {});
        } else if (PDD_SKU_API_RE.test(url)) {
          promise.then(function (res) {
            return res.clone().json().then(function (d) { lastCapturedSkuPayload = d; }).catch(function () {});
          }).catch(function () {});
        }
        return promise;
      };
    }

    // 2) Passive XMLHttpRequest interceptor (WeakMap closure — zero properties attached to window/XHR instances)
    if (typeof XMLHttpRequest !== 'undefined' && XMLHttpRequest.prototype) {
      var origOpen = XMLHttpRequest.prototype.open;
      var origSend = XMLHttpRequest.prototype.send;
      var xhrUrlMap = new WeakMap();
      XMLHttpRequest.prototype.open = function patchedOpen(method, url) {
        xhrUrlMap.set(this, String(url || ''));
        return origOpen.apply(this, arguments);
      };
      XMLHttpRequest.prototype.send = function patchedSend() {
        var reqUrl = xhrUrlMap.get(this) || '';
        if (reqUrl && ORDER_API_RE.test(reqUrl)) {
          this.addEventListener('load', function () {
            try {
              var parsed = JSON.parse(this.responseText || '{}');
              ingestOrderListPayload(parsed);
            } catch (_e) {}
          });
        }
        return origSend.apply(this, arguments);
      };
    }
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { normalizePddOrderRecord: normalizePddOrderRecord, ingestOrderListPayload: ingestOrderListPayload, readPddWindowRawData: readPddWindowRawData };
  } else {
    installPassiveOrderObserver();
  }
})();
