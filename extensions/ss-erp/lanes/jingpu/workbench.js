// 精铺上架页面（lanes/jingpu/workbench.html）。目前只有「关闭」：通知 1688 商品页上的入口收起本页。
// 关闭消息只发给嵌入本页的 1688 商品页；不是嵌在那里时（例如单独打开本页）隐藏按钮。
(function () {
  'use strict';

  var PARENT_ORIGIN = 'https://detail.1688.com';
  var closeButton = document.getElementById('jingpu-close');
  var ancestors = location.ancestorOrigins;
  if (window.parent === window || !ancestors || ancestors[0] !== PARENT_ORIGIN) {
    closeButton.hidden = true;
    return;
  }
  closeButton.addEventListener('click', function () {
    window.parent.postMessage({ type: 'ss-erp:jingpu-close' }, PARENT_ORIGIN);
  });
}());
