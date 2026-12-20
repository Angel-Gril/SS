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

  function findPddGoodsObject(root) {
    if (!root || typeof root !== 'object') return null;
    var direct = (root.store && root.store.initDataObj && root.store.initDataObj.goods)
      || (root.initDataObj && root.initDataObj.goods)
      || root.goods
      || null;
    if (direct && typeof direct === 'object' && (direct.goodsID || direct.goodsId || direct.goodsName || Array.isArray(direct.skus))) {
      return direct;
    }
    var queue = [{ node: root, depth: 0 }];
    var seen = new WeakSet();
    while (queue.length) {
      var cur = queue.shift();
      var node = cur.node;
      if (!node || typeof node !== 'object' || cur.depth > 6 || seen.has(node)) continue;
      seen.add(node);
      if (!Array.isArray(node) && (node.goodsID || node.goodsId || node.goods_id) && (node.goodsName || node.goods_name || Array.isArray(node.skus))) {
        return node;
      }
      var keys = Array.isArray(node) ? node.slice(0, 20) : Object.keys(node).slice(0, 60);
      for (var i = 0; i < keys.length; i++) {
        var child = Array.isArray(node) ? keys[i] : node[keys[i]];
        if (child && typeof child === 'object') queue.push({ node: child, depth: cur.depth + 1 });
      }
    }
    return null;
  }

  function toPlainArray(val) {
    if (Array.isArray(val)) return val;
    if (val && typeof val === 'object' && typeof val.length === 'number' && val.length >= 0 && typeof val.slice === 'function') {
      try { return Array.from(val.slice()); } catch (_e) {}
    }
    return [];
  }

  function parsePddPriceToYuan(val, isCentsField) {
    if (val === null || val === undefined || val === '') return 0;
    if (typeof val === 'string') {
      var trimmed = val.trim();
      var numStr = Number(trimmed);
      if (!Number.isFinite(numStr) || numStr <= 0) return 0;
      // 拼多多 MobX/rawData 里的字符串价格（如 "1.66"、"7.58"、"100"）本身就是元，绝不再除以 100
      return isCentsField ? Math.round(numStr) / 100 : Math.round(numStr * 100) / 100;
    }
    if (typeof val === 'number' && Number.isFinite(val) && val > 0) {
      return isCentsField ? Math.round(val) / 100 : Math.round(val * 100) / 100;
    }
    return 0;
  }

  function findPddStoreFromReactFiber(doc) {
    if (!doc || typeof doc.querySelector !== 'function') return null;
    var rootEl = doc.querySelector('#main') || doc.querySelector('#root') || doc.querySelector('#app');
    if (!rootEl) return null;
    var reactKey = Object.keys(rootEl).find(function (k) {
      return k.indexOf('__reactContainer$') === 0 || k.indexOf('__reactFiber$') === 0;
    });
    if (!reactKey || !rootEl[reactKey]) return null;
    var queue = [rootEl[reactKey]];
    var seen = typeof Set === 'function' ? new Set() : null;
    var steps = 0;
    while (queue.length && steps < 4000) {
      steps += 1;
      var node = queue.shift();
      if (!node || typeof node !== 'object') continue;
      if (seen) {
        if (seen.has(node)) continue;
        seen.add(node);
      }
      var holders = [node.memoizedProps, node.memoizedState, node.stateNode];
      for (var i = 0; i < holders.length; i++) {
        var h = holders[i];
        if (!h || typeof h !== 'object') continue;
        var initObj = (h.store && h.store.initDataObj) || h.initDataObj || (h.props && h.props.store && h.props.store.initDataObj);
        if (initObj && initObj.goods && typeof initObj.goods === 'object' && (initObj.goods.goodsID || initObj.goods.goodsId || initObj.goods.goodsName)) {
          return { goods: initObj.goods, mall: initObj.mall || {} };
        }
      }
      if (node.child) queue.push(node.child);
      if (node.sibling) queue.push(node.sibling);
    }
    return null;
  }

  function extractPddGalleryUrls(goods) {
    var out = [];
    var seen = {};
    function pushUrl(raw) {
      var u = typeof raw === 'string' ? raw.trim() : (raw && typeof raw === 'object' ? String(raw.url || raw.imageUrl || raw.imgUrl || raw.hdThumbUrl || raw.thumbUrl || '').trim() : '');
      if (!u) return;
      if (u.indexOf('//') === 0) u = 'https:' + u;
      u = u.replace(/^http:\/\//i, 'https://');
      if (!/^https:\/\//i.test(u) || seen[u]) return;
      seen[u] = true;
      out.push(u);
    }
    pushUrl(goods.hdThumbUrl);
    pushUrl(goods.thumbUrl);
    var lists = [goods.topGallery, goods.gallery, goods.viewImageData, goods.detailGallery, goods.banner];
    for (var i = 0; i < lists.length; i++) {
      var arr = toPlainArray(lists[i]);
      for (var j = 0; j < arr.length; j++) pushUrl(arr[j]);
    }
    return out.slice(0, 24);
  }

  function readPddWindowRawData(win) {
    var w = win || globalThis;
    var stateKeys = ['rawData', '__PRELOADED_STATE__', '__INITIAL_STATE__', '__NEXT_DATA__', '__PDDPreRender', 'initDataObj', 'goodsData', 'pageData'];
    var goods = null;
    var rawRoot = null;
    var fiberMall = null;
    for (var k = 0; k < stateKeys.length; k++) {
      var candidate = null;
      try { candidate = w[stateKeys[k]]; } catch (_e) {}
      if (!candidate || typeof candidate !== 'object') continue;
      var found = findPddGoodsObject(candidate);
      // 跳过只有 goodsId、没有标题也没有 SKU 的空壳预渲染对象（如 __PDDPreRender），继续往 React fiber 里找完整商品树
      if (found && (found.goodsName || found.goods_name || toPlainArray(found.skus).length > 0)) {
        goods = found;
        rawRoot = candidate;
        break;
      }
    }
    if (!goods && w && w.document) {
      var fromFiber = findPddStoreFromReactFiber(w.document);
      if (fromFiber && fromFiber.goods) {
        goods = fromFiber.goods;
        fiberMall = fromFiber.mall || {};
      }
    }
    if (!goods) return null;
    var mall = fiberMall
      || (rawRoot && rawRoot.store && rawRoot.store.initDataObj && rawRoot.store.initDataObj.mall)
      || (rawRoot && rawRoot.initDataObj && rawRoot.initDataObj.mall)
      || goods.mall
      || {};
    var props = toPlainArray(goods.goodsProperty).map(function (p) {
      var vals = toPlainArray(p && p.values);
      return { name: String(p && (p.key || p.name) || ''), value: vals.length ? vals.join(' ') : String(p && p.value || '') };
    }).filter(function (p) { return p.name && p.value; });
    var rawSkus = toPlainArray(goods.skus);
    var minGroupYuan = parsePddPriceToYuan(goods.minGroupPrice, false)
      || parsePddPriceToYuan(goods.minOnSaleGroupPrice, true);
    var rawVideos = toPlainArray(goods.videoGallery).concat(goods.video ? [goods.video] : []);
    var videos = [];
    for (var vi = 0; vi < rawVideos.length; vi += 1) {
      var vEntry = rawVideos[vi];
      var vUrl = typeof vEntry === 'string' ? vEntry : String((vEntry && (vEntry.url || vEntry.videoUrl || vEntry.video_url || vEntry.src)) || '');
      vUrl = vUrl.trim().replace(/^\/\//, 'https://').replace(/^http:\/\//i, 'https://');
      if (/^https:\/\/[^\s]+\.mp4(?:$|[?#])/i.test(vUrl) && videos.indexOf(vUrl) < 0) videos.push(vUrl);
    }
    return {
      goodsId: String(goods.goodsID || goods.goodsId || goods.goods_id || ''),
      title: String(goods.goodsName || goods.goods_name || ''),
      mallName: String(mall.mallName || mall.name || goods.mallName || ''),
      description: String(goods.goodsDesc || goods.shareDesc || ''),
      minGroupPrice: minGroupYuan,
      images: extractPddGalleryUrls(goods),
      videos: videos,
      attributes: props,
      skus: rawSkus.map(function (s) {
        var specsArr = toPlainArray(s && s.specs);
        var priceYuan = parsePddPriceToYuan(s && s.groupPrice, false)
          || parsePddPriceToYuan(s && s.skuPrice, true)
          || parsePddPriceToYuan(s && s.normalPrice, false)
          || parsePddPriceToYuan(s && s.price, true);
        var thumb = String((s && (s.thumbUrl || s.hdThumbUrl)) || '').trim();
        if (thumb.indexOf('//') === 0) thumb = 'https:' + thumb;
        return {
          skuId: String((s && (s.skuID || s.skuId || s.sku_id)) || ''),
          price: priceYuan,
          groupPrice: priceYuan,
          quantity: Number((s && s.quantity) || 0),
          thumbUrl: thumb.replace(/^http:\/\//i, 'https://'),
          specs: specsArr.map(function (sp) { return (sp.spec_key || sp.key || '规格') + ':' + (sp.spec_value || sp.value || ''); }),
          specMap: specsArr.reduce(function (acc, sp) {
            var sk = String(sp && (sp.spec_key || sp.key) || '').trim();
            var sv = String(sp && (sp.spec_value || sp.value) || '').trim();
            if (sk && sv) acc[sk] = sv;
            return acc;
          }, {}),
        };
      }),
    };
  }

  function readCookieValue(name) {
    try {
      var m = String(document.cookie || '').match(new RegExp('(?:^|;\\s*)' + name + '=([^;]+)'));
      return m ? decodeURIComponent(m[1]) : '';
    } catch (_e) {
      return '';
    }
  }

  function fetchPddRenderSkuFallbackOnce() {
    try {
      var params = new URLSearchParams(window.location.search || '');
      var goodsId = params.get('goods_id') || '';
      var pdduid = readCookieValue('pdd_user_id') || readCookieValue('pdduid');
      if (!/^\d{6,20}$/.test(goodsId) || !pdduid) return Promise.resolve(null);
      var url = '/proxy/api/api/oak/integration/render/sku?pdduid=' + encodeURIComponent(pdduid);
      return window.fetch(url, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ goods_id: goodsId, page_version: 7, client_time: Date.now() }),
      }).then(function (r) { return r.ok ? r.json().catch(function () { return null; }) : null; })
        .then(function (json) {
          if (json && typeof json === 'object') lastCapturedSkuPayload = json;
          return json;
        })
        .catch(function () { return null; });
    } catch (_e) {
      return Promise.resolve(null);
    }
  }

  function installPassiveOrderObserver() {
    if (typeof window === 'undefined') return;
    var host = String((window.location && window.location.hostname) || '').toLowerCase();
    var pathname = String((window.location && window.location.pathname) || '').toLowerCase();

    // Always allow PDD goods page to respond to window.rawData queries
    window.addEventListener('message', function (event) {
      if (event.source !== window || !event.data) return;
      if (event.data.type === 'ss-erp:pdd-rawdata-request') {
        var reqId = event.data.requestId || '';
        var parsed = readPddWindowRawData(window);
        var hasSkus = Boolean(parsed && Array.isArray(parsed.skus) && parsed.skus.length > 0);
        if (!hasSkus && !lastCapturedSkuPayload && event.data.allowSkuFallback === true) {
          fetchPddRenderSkuFallbackOnce().then(function (skuJson) {
            window.postMessage({
              type: 'ss-erp:pdd-rawdata-response',
              requestId: reqId,
              data: parsed,
              skuPayload: skuJson || lastCapturedSkuPayload,
            }, window.location.origin);
          });
          return;
        }
        window.postMessage({
          type: 'ss-erp:pdd-rawdata-response',
          requestId: reqId,
          data: parsed,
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
