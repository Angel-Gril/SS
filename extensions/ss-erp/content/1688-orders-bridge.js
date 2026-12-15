/**
 * 1688 采购单轻量被动提取与一键回填桥（ISOLATED 世界，运行于 trade.1688.com/*）
 * 保留原有 logistics-bridge.js 零破坏，新增一键推送至统一 POST /api/orders/purchase-backfill（purchasePlatform: '1688'）。
 */
(function () {
  'use strict';

  if (typeof window === 'undefined' || window.__SS_ERP_1688_BACKFILL_BRIDGE__) return;
  window.__SS_ERP_1688_BACKFILL_BRIDGE__ = true;

  function extractVisible1688Orders() {
    var results = [];
    var seen = new Set();
    var cards = document.querySelectorAll('[data-order-id], .order-item, .single-order, tr[data-id]');
    cards.forEach(function (card) {
      var text = String(card.innerText || '').trim();
      if (!text) return;
      var orderMatch = card.getAttribute('data-order-id')
        || (text.match(/(?:订单号|订单编号)[：:\s]*(\d{12,24})/) || [])[1]
        || (text.match(/\b(\d{16,22})\b/) || [])[1];
      if (!orderMatch || seen.has(orderMatch)) return;
      seen.add(orderMatch);

      var trackMatch = (text.match(/(?:运单号|物流单号|快递单号)[：:\s]*([A-Za-z0-9]{8,28})/) || [])[1] || '';
      var amountMatch = (text.match(/[¥￥]\s*(\d+(?:\.\d{1,2})?)/) || [])[1];
      var amount = amountMatch ? Number(amountMatch) : undefined;
      var carrierMatch = (text.match(/(顺丰|圆通|中通|申通|韵达|极兔|京东|邮政|EMS|德邦|菜鸟)/) || [])[1] || '1688物流';

      results.push({
        purchasePlatform: '1688',
        purchaseOrderId: String(orderMatch).trim(),
        domesticTrackingNumber: String(trackMatch).trim(),
        domesticCarrier: carrierMatch,
        purchaseAmount: Number.isFinite(amount) && amount > 0 ? amount : undefined,
      });
    });
    return results;
  }

  function mountFloatingPill() {
    if (!document.body || document.getElementById('ss-erp-1688-backfill-bar')) return;
    var bar = document.createElement('div');
    bar.id = 'ss-erp-1688-backfill-bar';
    bar.style.cssText = 'position:fixed;right:16px;bottom:76px;z-index:2147483000;display:flex;align-items:center;gap:8px;padding:8px 12px;border-radius:999px;background:#0f172a;color:#fff;font-size:12px;box-shadow:0 8px 24px rgba(15,23,42,.28);font-family:system-ui,-apple-system,sans-serif;';
    var label = document.createElement('span');
    label.textContent = '1688 采购单';
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = '同步到 SS ERP';
    btn.style.cssText = 'border:0;border-radius:999px;padding:4px 10px;background:#2563eb;color:#fff;font-size:12px;font-weight:600;cursor:pointer;';
    btn.addEventListener('click', function () {
      var items = extractVisible1688Orders();
      if (!items.length) {
        label.textContent = '当前页未识别到 1688 订单号';
        return;
      }
      btn.disabled = true;
      btn.textContent = '同步中...';
      chrome.runtime.sendMessage({ type: 'ss-erp:1688-purchase-backfill', items: items }, function (resp) {
        btn.disabled = false;
        btn.textContent = '同步到 SS ERP';
        if (chrome.runtime.lastError || !resp || !resp.ok) {
          label.textContent = (resp && resp.error) || '同步失败，请先登录 ERP';
          return;
        }
        label.textContent = '已回填 ' + (resp.matched || items.length) + ' 单';
      });
    });
    bar.appendChild(label);
    bar.appendChild(btn);
    document.body.appendChild(bar);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mountFloatingPill);
  } else {
    mountFloatingPill();
  }
})();
