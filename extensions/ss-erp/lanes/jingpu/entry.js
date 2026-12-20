// 精铺上架通道在 1688 商品页上的入口：悬浮标签「精铺上架」，点开后在同页全屏 iframe 里打开
// lanes/jingpu/workbench.html。iframe 在第一次点开时才创建，页面加载时不载入通道页面。
// 只响应真实点击：宿主页脚本模拟的点击（event.isTrusted 为 false）打不开。
//
// 第 1 阶段「采集」也在这里做（见 collect.js）：通道页面发来 CAPTURE_MESSAGE 时，向 content/page-bridge.js
// 要按当前 offerId 隔离过的页面数据，交给 content/donor/adapter-1688.js（manifest 里排在本文件前面）解析后回给它。
// 等 page-bridge 回复不设超时：没有回复时那次运行停在「进行中」，由人在通道页面里放弃。
(function () {
  'use strict';

  var TAB_ID = 'ss-erp-jingpu-tab';
  var FRAME_ID = 'ss-erp-jingpu-frame';
  var CLOSE_MESSAGE = 'ss-erp:jingpu-close';
  var OPEN_MESSAGE = 'ss-erp:jingpu-open';
  // 和 collect.js 的同名常量一致
  var PAGE_INFO_MESSAGE = 'ss-erp:jingpu-page-info';
  var CAPTURE_MESSAGE = 'ss-erp:jingpu-capture';
  // page-bridge.js 的协议；脚本节点的 id 和 collect-content-script.js 注入时用的一样，页面上只放一份
  var BRIDGE_ID = 'spb-self-hosted-page-bridge';
  var BRIDGE_REQUEST = 'spb-self-hosted:content';
  var BRIDGE_RESPONSE = 'spb-self-hosted:bridge';

  function detectSupportedSource() {
    var host = location.hostname;
    var pathname = location.pathname;
    if (host === 'detail.1688.com' && /^\/offer\/\d{6,20}\.html$/u.test(pathname)) return '1688';
    var params = new URLSearchParams(location.search);
    if (host === 'item.taobao.com' && /^\/item\.htm$/iu.test(pathname) && /^\d{6,20}$/u.test(params.get('id') || '')) return 'taobao';
    if (host === 'detail.tmall.com' && /^\/item\.htm$/iu.test(pathname) && /^\d{6,20}$/u.test(params.get('id') || '')) return 'tmall';
    if (/^(?:(?:mobile|pifa|www)\.)?(?:yangkeduo|pinduoduo)\.com$/iu.test(host)) {
      var gid = params.get('goods_id') || (/^\/goods\/(\d{6,20})(?:[/?#]|$)/iu.exec(pathname) || [])[1] || '';
      if (/^\d{6,20}$/u.test(gid)) return 'pinduoduo';
    }
    return '';
  }

  var sourcePlatform = detectSupportedSource();
  if (!sourcePlatform) return;
  if (document.getElementById(TAB_ID)) return;

  var pageUrl = chrome.runtime.getURL('lanes/jingpu/workbench.html');
  var popupUrl = new URL('/pages/popup.html', pageUrl).href;
  var pageOrigin = new URL(pageUrl).origin;
  var frame = null;

  function openFrame() {
    if (!frame) {
      frame = document.createElement('iframe');
      frame.id = FRAME_ID;
      frame.title = '精铺上架';
      frame.src = pageUrl;
      document.documentElement.appendChild(frame);
    }
    frame.hidden = false;
    tab.hidden = true;
  }

  var tab = document.createElement('button');
  tab.id = TAB_ID;
  tab.type = 'button';
  tab.textContent = '精铺上架';
  tab.title = '打开精铺上架';
  tab.setAttribute('aria-label', '打开精铺上架');
  tab.addEventListener('click', function (event) {
    if (!event.isTrusted) return;
    openFrame();
  });

  // 通道页面里的「关闭」：只认本页 iframe、扩展自身来源发来的关闭消息
  window.addEventListener('message', function (event) {
    if (!frame || event.source !== frame.contentWindow || event.origin !== pageOrigin) return;
    if (!event.data || event.data.type !== CLOSE_MESSAGE) return;
    frame.hidden = true;
    tab.hidden = false;
  });

  // 向 page-bridge 要一次页面数据。page-bridge 还没载入时先注入；脚本节点已经在页面上但可能还没执行完，
  // 所以除了马上问一次，载入完成时再问一次（同一个 requestId，只收第一份回复）。
  function requestPageState() {
    var requestId = crypto.randomUUID();
    var script = document.getElementById(BRIDGE_ID);
    var inserted = !script;
    if (inserted) {
      script = document.createElement('script');
      script.id = BRIDGE_ID;
      script.src = chrome.runtime.getURL('content/page-bridge.js');
      script.async = false;
    }
    return new Promise(function (resolve, reject) {
      function ask() {
        window.postMessage({ direction: BRIDGE_REQUEST, requestId: requestId, type: 'GET_PAGE_STATE' }, location.origin);
      }
      function failed() {
        finish();
        reject(new Error('页面桥接脚本载入失败'));
      }
      function finish() {
        window.removeEventListener('message', onReply);
        script.removeEventListener('load', ask);
        script.removeEventListener('error', failed);
      }
      function onReply(event) {
        var data = event.data;
        if (event.source !== window || !data || data.direction !== BRIDGE_RESPONSE || data.requestId !== requestId) return;
        finish();
        if (data.ok === true && data.payload && typeof data.payload === 'object') resolve(data.payload);
        else reject(new Error(String(data.error || '页面桥接没有返回数据').slice(0, 300)));
      }
      window.addEventListener('message', onReply);
      script.addEventListener('load', ask);
      script.addEventListener('error', failed);
      if (inserted) (document.head || document.documentElement).appendChild(script);
      else ask();
    });
  }

  // 返回 { pageUrl, bridgeUrl, product }（1688）或 { pageUrl, bridgeUrl, rawMarketplace }（淘宝/天猫/拼多多），
  // 由通道页面的 collect.js 核对并归一化为统一 product 契约
  function captureMarketplaceFallback() {
    var titleEl = document.querySelector('h1, [class*="ItemHeader--mainTitle"], [class*="goods-name"], [class*="goodsName"], .tb-main-title');
    var title = (titleEl && titleEl.textContent || document.title || '').trim();
    var imgs = Array.from(document.querySelectorAll('img'))
      .map(function (el) { return el.getAttribute('src') || el.getAttribute('data-src') || ''; })
      .filter(function (src) { return /^(?:https?:)?\/\//i.test(src) && !/avatar|icon|logo|badge/i.test(src); })
      .map(function (src) { return src.startsWith('//') ? 'https:' + src : src.replace(/^http:\/\//i, 'https://'); });
    return { title: title, images: imgs.slice(0, 12), variants: [] };
  }

  function requestPddRawData() {
    if (sourcePlatform !== 'pinduoduo') return Promise.resolve(null);
    return new Promise(function (resolve) {
      var reqId = 'jingpu-pdd-' + crypto.randomUUID();
      var settled = false;
      var signal = typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
        ? AbortSignal.timeout(1500)
        : null;
      function done(payload) {
        if (settled) return;
        settled = true;
        window.removeEventListener('message', onMsg);
        if (signal) signal.removeEventListener('abort', onAbort);
        resolve(payload);
      }
      function onAbort() { done(null); }
      function onMsg(event) {
        if (event.source !== window || !event.data) return;
        if (event.data.type === 'ss-erp:pdd-rawdata-response' && event.data.requestId === reqId) {
          done({ data: event.data.data || null, skuPayload: event.data.skuPayload || null });
        }
      }
      window.addEventListener('message', onMsg);
      if (signal) signal.addEventListener('abort', onAbort, { once: true });
      window.postMessage({ type: 'ss-erp:pdd-rawdata-request', requestId: reqId, allowSkuFallback: true }, location.origin);
    });
  }

  function buildPddMarketplaceFromRawData(pddResp, fallback) {
    var d = pddResp && pddResp.data;
    var sp = pddResp && pddResp.skuPayload;
    var spGoods = (sp && sp.goods && typeof sp.goods === 'object') ? sp.goods : null;
    var spSkus = (sp && Array.isArray(sp.sku) && sp.sku.length) ? sp.sku : [];
    var hasDataSkus = Boolean(d && Array.isArray(d.skus) && d.skus.length);
    if (!hasDataSkus && !spSkus.length && (!d || !d.title) && (!spGoods || !spGoods.goods_name)) return null;
    var variants = hasDataSkus
      ? d.skus.map(function (s, idx) {
          var label = Array.isArray(s.specs) && s.specs.length ? s.specs.join(' / ') : ('规格' + (idx + 1));
          return {
            sku: s.skuId || ('sku-' + (idx + 1)),
            skuId: s.skuId || ('sku-' + (idx + 1)),
            name: label,
            label: label,
            specs: s.specs || [],
            attrs: s.specMap || {},
            price: s.price || d.minGroupPrice || '',
            groupPrice: s.groupPrice || s.price || d.minGroupPrice || '',
            stock: Number(s.quantity) > 0 ? Number(s.quantity) : 10,
            image: s.thumbUrl || '',
            images: s.thumbUrl ? [s.thumbUrl] : [],
          };
        })
      : spSkus.map(function (s, idx) {
          var specList = Array.isArray(s.specs) ? s.specs : [];
          var specMap = {};
          var labelParts = [];
          for (var j = 0; j < specList.length; j += 1) {
            var sk = String((specList[j] && specList[j].spec_key) || '').trim();
            var sv = String((specList[j] && specList[j].spec_value) || '').trim();
            if (sk && sv) { specMap[sk] = sv; labelParts.push(sk + ':' + sv); }
          }
          var cents = Number(s.group_price || s.direct_order_price || s.normal_price || s.price || 0);
          var yuan = cents > 0 ? Math.round(cents) / 100 : '';
          var thumb = String(s.thumb_url || '').replace(/^http:\/\//i, 'https://');
          return {
            sku: String(s.sku_id || ('sku-' + (idx + 1))),
            skuId: String(s.sku_id || ('sku-' + (idx + 1))),
            name: labelParts.join(' / ') || ('规格' + (idx + 1)),
            label: labelParts.join(' / ') || ('规格' + (idx + 1)),
            specs: specList,
            attrs: specMap,
            price: yuan,
            groupPrice: yuan,
            stock: Number(s.quantity) > 0 ? Number(s.quantity) : 10,
            image: thumb,
            images: thumb ? [thumb] : [],
          };
        });
    var imgs = (d && Array.isArray(d.images) && d.images.length)
      ? d.images
      : (spGoods && (spGoods.hd_thumb_url || spGoods.thumb_url)
          ? [spGoods.hd_thumb_url || spGoods.thumb_url].concat(fallback.images || [])
          : (fallback.images || []));
    var minPrice = (d && d.minGroupPrice > 0)
      ? d.minGroupPrice
      : (sp && sp.price && Number(sp.price.min_group_price) > 0 ? Math.round(Number(sp.price.min_group_price)) / 100 : null);
    return {
      platform: 'pinduoduo',
      sourcePlatform: 'pinduoduo',
      title: (d && d.title) || (spGoods && spGoods.goods_name) || fallback.title || '',
      shopName: (d && d.mallName) || '',
      description: (d && d.description) || (spGoods && spGoods.share_desc) || '',
      price: minPrice ? String(minPrice) : '',
      groupPrice: minPrice,
      images: imgs,
      videos: (d && Array.isArray(d.videos)) ? d.videos : [],
      attributes: (d && Array.isArray(d.attributes)) ? d.attributes : [],
      variants: variants,
      skuItems: variants,
    };
  }

  function collectPageStateSources(pageState, pddResp) {
    var list = [];
    if (pageState && pageState.knownGlobals && typeof pageState.knownGlobals === 'object') {
      var gKeys = Object.keys(pageState.knownGlobals);
      for (var i = 0; i < gKeys.length; i++) {
        var val = pageState.knownGlobals[gKeys[i]];
        if (val && typeof val === 'object') list.push(val);
      }
    }
    if (pageState && Array.isArray(pageState.targetedInlineEvidenceSources)) {
      for (var j = 0; j < pageState.targetedInlineEvidenceSources.length; j++) {
        var entry = pageState.targetedInlineEvidenceSources[j];
        if (entry && typeof entry === 'object') list.push(entry.data || entry.payload || entry);
      }
    }
    if (pddResp && pddResp.skuPayload && typeof pddResp.skuPayload === 'object') list.push(pddResp.skuPayload);
    if (pageState && pageState.initialData) list.push(pageState.initialData);
    if (pageState && pageState.state) list.push(pageState.state);
    if (pageState && pageState.rawData) list.push(pageState.rawData);
    if (pageState) list.push(pageState);
    return list;
  }

  function capture() {
    if (sourcePlatform === '1688') {
      var strategies = window.SS_ERP_DONOR_STRATEGIES;
      var adapter = strategies && strategies.adapter1688;
      if (!adapter || typeof adapter.scrape !== 'function') return Promise.reject(new Error('1688 采集器没有载入'));
      return requestPageState().then(function (pageState) {
        return adapter.scrape({ pageState: pageState }).then(function (product) {
          return { pageUrl: location.href, bridgeUrl: pageState.location && pageState.location.href, product: product };
        });
      });
    }
    return Promise.all([requestPageState(), requestPddRawData()]).then(function (pair) {
      var pageState = pair[0];
      var pddResp = pair[1];
      var fallback = captureMarketplaceFallback();
      var pageText = (document.body && document.body.innerText ? document.body.innerText : '').slice(0, 8000);
      var sources = collectPageStateSources(pageState, pddResp);
      var extracted = null;
      if (sourcePlatform === 'pinduoduo' && globalThis.SS_ERP_PDD_PRODUCT_COLLECTOR
        && typeof globalThis.SS_ERP_PDD_PRODUCT_COLLECTOR.extractPddProduct === 'function') {
        extracted = globalThis.SS_ERP_PDD_PRODUCT_COLLECTOR.extractPddProduct({
          sources: sources,
          url: location.href,
          host: location.hostname,
          documentTitle: document.title || '',
          pageText: pageText,
          domImages: fallback.images,
        });
      } else if (globalThis.SS_ERP_MARKETPLACE_PRODUCT_COLLECTOR
        && typeof globalThis.SS_ERP_MARKETPLACE_PRODUCT_COLLECTOR.extractMarketplaceProduct === 'function') {
        extracted = globalThis.SS_ERP_MARKETPLACE_PRODUCT_COLLECTOR.extractMarketplaceProduct({
          platform: sourcePlatform,
          sources: sources,
          url: location.href,
          host: location.hostname,
          documentTitle: document.title || '',
          pageText: pageText,
          domImages: fallback.images,
        });
      }
      var fromRaw = buildPddMarketplaceFromRawData(pddResp, fallback);
      var extractedHasSkus = extracted && Array.isArray(extracted.variants) && extracted.variants.length > 0;
      var rawMarketplace = extractedHasSkus
        ? extracted
        : (fromRaw && fromRaw.variants.length ? fromRaw : ((extracted && extracted.title) ? extracted : (fromRaw || fallback)));
      var iceDetail = pageState && pageState.knownGlobals && pageState.knownGlobals.__taobaoIceDetail;
      if (iceDetail && (sourcePlatform === 'taobao' || sourcePlatform === 'tmall')) {
        rawMarketplace = Object.assign({}, rawMarketplace, { taobaoIceDetail: iceDetail });
      }
      if (sourcePlatform === 'pinduoduo'
        && (!rawMarketplace.variants || !rawMarketplace.variants.length)
        && /请登录|微信登录|手机号登录|安全验证|滑块/u.test(pageText)) {
        throw new Error('拼多多当前页面需要登录或完成安全验证，请先在当前页登录/过验证并刷新后再采集');
      }
      return {
        pageUrl: location.href,
        bridgeUrl: (pageState && pageState.location && pageState.location.href) || location.href,
        rawMarketplace: rawMarketplace,
      };
    });
  }

  // 只回应本扩展的通道页面（workbench.html）或弹窗（popup.html）发来的消息；别的消息留给其它内容脚本
  chrome.runtime.onMessage.addListener(function (message, sender, sendResponse) {
    var type = message && message.type;
    if (type === OPEN_MESSAGE) {
      if (!sender || sender.id !== chrome.runtime.id || sender.url !== popupUrl) {
        sendResponse({ ok: false, error: '只回应扩展弹窗' });
        return false;
      }
      openFrame();
      sendResponse({ ok: true, state: 'WORKBENCH_OPENED' });
      return false;
    }
    if (type !== PAGE_INFO_MESSAGE && type !== CAPTURE_MESSAGE) return false;
    if (!sender || sender.id !== chrome.runtime.id || sender.url !== pageUrl) {
      sendResponse({ ok: false, error: '只回应精铺上架页面' });
      return false;
    }
    if (type === PAGE_INFO_MESSAGE) {
      sendResponse({ ok: true, pageUrl: location.href });
      return false;
    }
    capture().then(function (result) {
      sendResponse({ ok: true, capture: result });
    }, function (error) {
      sendResponse({ ok: false, error: String((error && error.message) || error).slice(0, 300) });
    });
    return true;
  });

  document.documentElement.appendChild(tab);
}());
