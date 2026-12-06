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
  var SHOW_LEGACY_KEY = 'ss-erp:jingpu:show-legacy-workbench:v1';
  // 和 collect.js 的同名常量一致
  var PAGE_INFO_MESSAGE = 'ss-erp:jingpu-page-info';
  var CAPTURE_MESSAGE = 'ss-erp:jingpu-capture';
  // page-bridge.js 的协议；脚本节点的 id 和 collect-content-script.js 注入时用的一样，页面上只放一份
  var BRIDGE_ID = 'spb-self-hosted-page-bridge';
  var BRIDGE_REQUEST = 'spb-self-hosted:content';
  var BRIDGE_RESPONSE = 'spb-self-hosted:bridge';
  if (location.hostname !== 'detail.1688.com' || !/^\/offer\/[^/]+\.html$/u.test(location.pathname)) return;
  if (document.getElementById(TAB_ID)) return;

  var pageUrl = chrome.runtime.getURL('lanes/jingpu/workbench.html');
  var pageOrigin = new URL(pageUrl).origin;
  var frame = null;

  var tab = document.createElement('button');
  tab.id = TAB_ID;
  tab.type = 'button';
  tab.textContent = '精铺上架';
  tab.title = '打开精铺上架';
  tab.setAttribute('aria-label', '打开精铺上架');
  tab.addEventListener('click', function (event) {
    if (!event.isTrusted) return;
    if (!frame) {
      frame = document.createElement('iframe');
      frame.id = FRAME_ID;
      frame.title = '精铺上架';
      frame.src = pageUrl;
      document.documentElement.appendChild(frame);
    }
    frame.hidden = false;
    tab.hidden = true;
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

  // 返回 { pageUrl, bridgeUrl, product }，由通道页面的 collect.js 核对是不是这个商品
  function capture() {
    var strategies = window.SS_ERP_DONOR_STRATEGIES;
    var adapter = strategies && strategies.adapter1688;
    if (!adapter || typeof adapter.scrape !== 'function') return Promise.reject(new Error('1688 采集器没有载入'));
    return requestPageState().then(function (pageState) {
      return adapter.scrape({ pageState: pageState }).then(function (product) {
        return { pageUrl: location.href, bridgeUrl: pageState.location && pageState.location.href, product: product };
      });
    });
  }

  // 只回应本扩展的通道页面（workbench.html）发来的消息；别的消息留给其它内容脚本
  chrome.runtime.onMessage.addListener(function (message, sender, sendResponse) {
    var type = message && message.type;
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

  function applyLegacyButtonVisibility(show) {
    if (show) document.documentElement.dataset.ssErpLegacyWorkbench = '1';
    else delete document.documentElement.dataset.ssErpLegacyWorkbench;
  }

  if (chrome.storage && chrome.storage.local) {
    chrome.storage.local.get(SHOW_LEGACY_KEY, function (stored) {
      applyLegacyButtonVisibility(Boolean(stored && stored[SHOW_LEGACY_KEY]));
    });
    if (chrome.storage.onChanged) {
      chrome.storage.onChanged.addListener(function (changes, area) {
        if (area === 'local' && changes[SHOW_LEGACY_KEY]) {
          applyLegacyButtonVisibility(Boolean(changes[SHOW_LEGACY_KEY].newValue));
        }
      });
    }
  }

  document.documentElement.appendChild(tab);
}());
