// 统一的可信事件闸门
//
// 所有操作共用真实用户事件判断。自动化使用浏览器输入事件。
//
// 禁用按钮会拒绝事件，拦截信息只用于定位界面操作。
//
// 用法：
//   if (!SS_ERP_TRUST_GATE.ok(event, target)) return;
//   if (SS_ERP_TRUST_GATE.ok(event, target)) { ... }
//
// 注意：target 传按钮元素本身（或 event.currentTarget）。传 null 时只判 isTrusted。
(function () {
  'use strict';
  if (globalThis.SS_ERP_TRUST_GATE) return;

  var blocked = 0;

  function describe(target) {
    if (!target) return '(anonymous)';
    if (typeof target === 'string') return target;
    try {
      if (target.id) return '#' + target.id;
      var cls = typeof target.className === 'string' ? target.className.trim().split(/\s+/)[0] : '';
      var tag = target.tagName ? target.tagName.toLowerCase() : 'node';
      return cls ? tag + '.' + cls : tag;
    } catch (_e) {
      return '(node)';
    }
  }

  function ok(event, target) {
    // 禁用元素一律拦下（原实现中 `|| btn.disabled` 就写在这里）
    if (target && target.disabled === true) return false;
    if (event && event.isTrusted === true) return true;
    blocked++;
    try {
      console.warn('[SSERP] untrusted event BLOCKED:', describe(target));
    } catch (_e) {}
    return false;
  }

  function stats() {
    return Object.freeze({ blocked: blocked });
  }

  globalThis.SS_ERP_TRUST_GATE = Object.freeze({ ok: ok, stats: stats });
}());
