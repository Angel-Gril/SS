(function () {
  if (window.__SS_ERP_COLLECT_BRIDGE_BOOTSTRAPPED__) return;
  window.__SS_ERP_COLLECT_BRIDGE_BOOTSTRAPPED__ = true;

  var DIRECTION_TO_EXT = 'ss-erp:to-extension';
  var DIRECTION_FROM_EXT = 'ss-erp:from-extension';

  function isKnownLegacyErpOrigin() {
    var hostname = window.location.hostname;
    return (
      hostname === 'localhost' ||
      hostname === '127.0.0.1' ||
      hostname === 'staging.ss-erp.com' ||
      hostname === 'ss-erp.com' ||
      hostname.endsWith('.ss-erp.com') ||
      hostname === 'ss-erp.cn' ||
      hostname.endsWith('.ss-erp.cn')
    );
  }

  function isPackagedErpOrigin() {
    var defaults = globalThis.SS_ERP_DEPLOYMENT_DEFAULTS || {};
    var currentOrigin = String(window.location.origin || '').trim();
    if (!currentOrigin) return false;
    return [defaults.erpBaseUrl, defaults.erpAdminBaseUrl].some(function (value) {
      try {
        return new URL(String(value || '').trim()).origin === currentOrigin;
      } catch (_error) {
        return false;
      }
    });
  }

  function shouldActivate() {
    return isPackagedErpOrigin() || isKnownLegacyErpOrigin();
  }

  function activateBridge() {
    if (window.__SS_ERP_COLLECT_BRIDGE__) return;
    window.__SS_ERP_COLLECT_BRIDGE__ = true;

    window.addEventListener('message', function (event) {
      if (event.source !== window) return;
      if (!event.data || event.data.direction !== DIRECTION_TO_EXT || event.origin !== window.location.origin) return;

      var requestId = event.data.requestId;
      var message = event.data.message;
      if (!message || !message.type) return;

      var runtimeMessage = Object.assign({}, message, { requestId: requestId });
      var policy = globalThis.SS_ERP_RUNTIME_MESSAGE_POLICY || globalThis.SS_ERP_LEGACY_MESSAGE_POLICY;
      if (!policy || typeof policy.isAllowedRuntimeMessageSender !== 'function'
        || !policy.isAllowedRuntimeMessageSender(message.type, {
          id: chrome.runtime.id, frameId: 0, url: window.location.href,
          origin: window.location.origin, tab: { id: -1, url: window.location.href },
        }, chrome.runtime.id)) return;
      chrome.runtime.sendMessage(runtimeMessage, function (response) {
        var lastError = chrome.runtime.lastError;
        var safeResponse = response || { ok: false, error: 'no response' };
        if (lastError) {
          safeResponse = {
            ok: false,
            error: lastError.message || String(lastError),
          };
        }
        window.postMessage({
          direction: DIRECTION_FROM_EXT,
          requestId: requestId,
          response: safeResponse
        }, window.location.origin);
      });
    });

    // 接收 background 主动推的事件（如 popup/侧栏触发的采集完成通知），转发到 ERP 页面
    chrome.runtime.onMessage.addListener(function (msg, sender, sendResponse) {
      if (!msg || !msg.type) return;
      if (msg.type === 'ss-erp:erp-source-launch-current') {
        if (sender && sender.id === chrome.runtime.id && typeof sendResponse === 'function') {
          sendResponse({ ok: true, origin: window.location.origin });
        }
        return;
      }
      if (msg.type === 'ss-erp:collect-completed') {
        window.postMessage({
          direction: DIRECTION_FROM_EXT,
          broadcast: true,
          event: msg,
        }, '*');
      }
      if (msg.type === 'ss-erp:extension-progress') {
        window.postMessage({
          direction: DIRECTION_FROM_EXT,
          requestId: msg.requestId,
          progress: msg.progress || null,
        }, '*');
      }
    });

    document.documentElement.setAttribute('data-ss-erp-bridge', 'ready');
    if (typeof window.postMessage === 'function') {
      window.postMessage({
        direction: DIRECTION_FROM_EXT,
        broadcast: true,
        event: { type: 'ss-erp:extension-bridge-ready' },
      }, window.location.origin);
    }
  }

  if (shouldActivate()) {
    activateBridge();
  }
}());
