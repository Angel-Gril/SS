// SS ERP 统一悬浮入口（Ozon 商品页 / 列表页共用）。
//
// 纯事件驱动（不使用轮询定时器或程序点击）：
//   - 各模块通过 SS_ERP_DOCK.register(id, handler) 接入标签，并隐藏各自的悬浮按钮；
//   - 同一时间只展开一个面板（打开 B 自动关闭 A）；
//   - 面板打开或关闭时调用 SS_ERP_DOCK.notifyStateChange()，展开期间自动收起胶囊避免压住面板；
//   - 只响应真实点击（event.isTrusted === true）。
(function () {
  'use strict';
  if (globalThis.SS_ERP_DOCK || window.top !== window) return;

  var TABS = [
    { id: 'product', label: '商品信息', hint: '在 Ozon 商品页查看核心数据与跟卖' },
    { id: 'profit', label: '利润核价', hint: '查看 Ozon 售价、物流费与毛利' },
    { id: 'collect', label: '采集 / 跟卖', hint: '完整采集当前 Ozon 商品至 ERP' },
  ];
  var handlers = new Map();
  var actions = new Map();
  var host = null;
  var toggle = null;
  var menu = null;
  var list = null;
  var extra = null;
  var statusNode = null;
  var statusText = '';

  function make(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function safe(fn, fallback) {
    try {
      return fn();
    } catch (_error) {
      return fallback;
    }
  }

  function isOpen(id) {
    var h = handlers.get(id);
    return Boolean(h && typeof h.isOpen === 'function' && safe(h.isOpen, false));
  }

  function syncCovered() {
    if (!host) return;
    var covered = TABS.some(function (tab) { return isOpen(tab.id); });
    if (host.classList.contains('is-covered') !== covered) {
      host.classList.toggle('is-covered', covered);
    }
  }

  function setMenu(open) {
    if (!menu || !toggle) return;
    menu.hidden = !open;
    toggle.setAttribute('aria-expanded', String(open));
    if (open) render();
  }

  function setStatus(text) {
    statusText = String(text || '').slice(0, 120);
    if (menu && menu.hidden && toggle) {
      toggle.title = statusText ? 'SS ERP · ' + statusText : 'SS ERP';
    }
    render();
  }

  function activate(id) {
    var handler = handlers.get(id);
    if (!handler) return;
    if (isOpen(id) && typeof handler.close === 'function') {
      safe(handler.close);
      setMenu(false);
      syncCovered();
      return;
    }
    handlers.forEach(function (other, otherId) {
      if (otherId !== id && typeof other.close === 'function' && isOpen(otherId)) {
        safe(other.close);
      }
    });
    setMenu(false);
    Promise.resolve()
      .then(handler.open)
      .then(function () {
        syncCovered();
        render();
      })
      .catch(function (error) {
        setStatus(String((error && error.message) || error).slice(0, 80));
        setMenu(true);
        syncCovered();
      });
  }

  function render() {
    if (!host) return;
    list.replaceChildren.apply(list, TABS.map(function (tab) {
      var handler = handlers.get(tab.id);
      var button = make('button', 'ss-dock-tab', (handler && handler.label) || tab.label);
      button.type = 'button';
      button.dataset.dockTab = tab.id;
      button.hidden = !handler;
      button.disabled = !handler || Boolean(handler.isBusy && safe(handler.isBusy, false));
      button.title = handler ? (handler.title || tab.label) : '当前页面不适用：' + tab.hint;
      if (isOpen(tab.id)) button.classList.add('is-active');
      button.addEventListener('click', function (event) {
        if (event && event.isTrusted) activate(tab.id);
      });
      return button;
    }));
    list.hidden = !TABS.some(function (tab) { return handlers.has(tab.id); });
    extra.replaceChildren.apply(extra, Array.from(actions.entries()).map(function (entry) {
      var actionId = entry[0];
      var action = entry[1];
      var button = make('button', 'ss-dock-action', action.label);
      button.type = 'button';
      button.dataset.dockAction = actionId;
      button.disabled = Boolean(action.disabled);
      if (action.title) button.title = action.title;
      button.addEventListener('click', function (event) {
        if (event && event.isTrusted) {
          Promise.resolve()
            .then(action.run)
            .catch(function (error) {
              setStatus(String((error && error.message) || error).slice(0, 80));
            });
        }
      });
      return button;
    }));
    extra.hidden = actions.size === 0;
    statusNode.textContent = statusText;
    statusNode.hidden = !statusText;
    syncCovered();
  }

  function mount() {
    if (host || !document.documentElement) return;
    host = make('div');
    host.id = 'ss-erp-dock';
    host.classList.add('notranslate');
    host.setAttribute('translate', 'no');
    host.setAttribute('lang', 'zh-CN');

    toggle = make('button', 'ss-dock-toggle');
    toggle.type = 'button';
    toggle.setAttribute('aria-haspopup', 'true');
    toggle.setAttribute('aria-expanded', 'false');
    toggle.setAttribute('aria-controls', 'ss-erp-dock-menu');
    toggle.title = 'SS ERP';
    toggle.append(make('span', 'ss-dock-mark', 'SS'), make('span', 'ss-dock-name', 'ERP'));

    menu = make('div', 'ss-dock-menu');
    menu.id = 'ss-erp-dock-menu';
    menu.setAttribute('role', 'group');
    menu.setAttribute('aria-label', 'SS ERP 工具');
    list = make('div', 'ss-dock-tabs');
    extra = make('div', 'ss-dock-actions');
    statusNode = make('p', 'ss-dock-status');
    statusNode.setAttribute('role', 'status');
    menu.append(list, extra, statusNode);
    host.append(toggle, menu);
    document.documentElement.appendChild(host);
    setMenu(false);

    toggle.addEventListener('click', function (event) {
      if (event && event.isTrusted) setMenu(menu.hidden);
    });
    document.addEventListener('pointerdown', function (event) {
      if (!menu.hidden && !host.contains(event.target)) setMenu(false);
    }, true);
    document.addEventListener('keydown', function (event) {
      if (event.key === 'Escape' && !menu.hidden) setMenu(false);
    }, true);
  }

  globalThis.SS_ERP_DOCK = Object.freeze({
    register: function (id, handler) {
      if (!TABS.some(function (tab) { return tab.id === id; }) || !handler || typeof handler.open !== 'function') {
        return false;
      }
      handlers.set(id, handler);
      mount();
      render();
      return true;
    },
    unregister: function (id) {
      if (handlers.delete(id)) render();
    },
    update: function (id, patch) {
      var handler = handlers.get(id);
      if (!handler) return;
      handlers.set(id, Object.assign({}, handler, patch || {}));
      render();
    },
    addAction: function (id, action) {
      if (!action || typeof action.run !== 'function') return;
      actions.set(String(id), {
        label: String(action.label || id),
        title: action.title ? String(action.title) : '',
        disabled: Boolean(action.disabled),
        run: action.run,
      });
      mount();
      render();
    },
    removeAction: function (id) {
      if (actions.delete(String(id))) render();
    },
    notifyStateChange: function () {
      syncCovered();
      if (menu && !menu.hidden) render();
    },
    openTab: function (id) {
      activate(id);
    },
    setStatus: setStatus,
    tabs: function () {
      return TABS.map(function (tab) { return tab.id; });
    },
  });
}());
