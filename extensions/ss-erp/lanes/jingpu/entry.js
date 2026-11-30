// 精铺上架通道在 1688 商品页上的入口：悬浮标签「精铺上架」，点开后在同页全屏 iframe 里打开
// lanes/jingpu/workbench.html。iframe 在第一次点开时才创建，页面加载时不载入通道页面。
// 只响应真实点击：宿主页脚本模拟的点击（event.isTrusted 为 false）打不开。
(function () {
  'use strict';

  var TAB_ID = 'ss-erp-jingpu-tab';
  var FRAME_ID = 'ss-erp-jingpu-frame';
  var CLOSE_MESSAGE = 'ss-erp:jingpu-close';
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

  document.documentElement.appendChild(tab);
}());
