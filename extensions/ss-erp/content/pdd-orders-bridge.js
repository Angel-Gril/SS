/**
 * 拼多多订单页 ISOLATED 桥接脚本：展示轻量「同步采购单到 ERP」悬浮胶囊，
 * 从 MAIN 世界 pdd-orders-backfill.js 获取被动缓存的采购单，通过 service-worker 发往 POST /api/orders/purchase-backfill。
 */
(function () {
  'use strict';

  var BTN_ID = 'ss-erp-pdd-backfill-btn';
  if (typeof document === 'undefined' || document.getElementById(BTN_ID)) return;

  var cachedCount = 0;
  var btn = document.createElement('button');
  btn.id = BTN_ID;
  btn.type = 'button';
  btn.textContent = '同步采购单到 ERP';
  Object.assign(btn.style, {
    position: 'fixed',
    right: '16px',
    bottom: '84px',
    zIndex: '2147483640',
    padding: '9px 14px',
    borderRadius: '999px',
    border: '0',
    background: '#2563eb',
    color: '#ffffff',
    fontSize: '12px',
    fontWeight: '600',
    boxShadow: '0 6px 18px rgba(37, 99, 235, 0.28)',
    cursor: 'pointer',
  });

  function updateLabel(extra) {
    btn.textContent = extra || (cachedCount > 0 ? '同步采购单到 ERP (' + cachedCount + ')' : '同步采购单到 ERP');
  }

  window.addEventListener('message', function (event) {
    if (event.source !== window || !event.data) return;
    if (event.data.type === 'ss-erp:pdd-orders-cached-count') {
      cachedCount = Number(event.data.count || 0);
      updateLabel();
    }
  });

  function requestSnapshot() {
    return new Promise(function (resolve) {
      var reqId = 'pdd-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7);
      function onMsg(event) {
        if (event.source !== window || !event.data) return;
        if (event.data.type === 'ss-erp:pdd-orders-snapshot-response' && event.data.requestId === reqId) {
          window.removeEventListener('message', onMsg);
          resolve(Array.isArray(event.data.orders) ? event.data.orders : []);
        }
      }
      window.addEventListener('message', onMsg);
      window.postMessage({ type: 'ss-erp:pdd-orders-snapshot-request', requestId: reqId }, window.location.origin);
    });
  }

  btn.addEventListener('click', function () {
    btn.disabled = true;
    updateLabel('同步中...');
    requestSnapshot().then(function (orders) {
      if (!orders.length) {
        btn.disabled = false;
        updateLabel('请先下滑加载订单');
        return;
      }
      chrome.runtime.sendMessage({ type: 'ss-erp:pdd-purchase-backfill', items: orders }, function (resp) {
        btn.disabled = false;
        if (resp && resp.ok) {
          updateLabel('已回填 ' + (resp.updated || 0) + '/' + orders.length);
        } else {
          updateLabel((resp && resp.error) ? ('失败: ' + String(resp.error).slice(0, 18)) : '回填失败');
        }
      });
    });
  });

  document.documentElement.appendChild(btn);
})();
