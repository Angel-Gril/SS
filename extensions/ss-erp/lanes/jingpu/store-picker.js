// 顶栏自定义磨砂店铺选择器（替代原生 OS <select> 蓝底直角弹窗）：
//   - 触发按钮显示当前店铺名 + Client-Id 副标 + 轻量下拉箭头；
//   - 展开悬浮圆角磨砂菜单，展示所有已保存店铺（当前店带勾号、已绑 ERP 标徽），底部快捷入口直达「设置 → 店铺管理」；
//   - 点击菜单外或按 Escape 自动收起；不用程序模拟点击或计时器。
import { element } from './dom.js';

/**
 * root：包裹容器（内含 trigger button 与 menu div）。
 * onSelect(clientId)：选中不同店铺时回调；onManage()：点「管理/添加店铺」时回调。
 */
export function createStorePicker({ root, onSelect, onManage }) {
  if (!root) return Object.freeze({ render() {} });
  const trigger = root.querySelector('[data-store-trigger]');
  const labelNode = root.querySelector('[data-store-label]');
  const idNode = root.querySelector('[data-store-id]');
  const menu = root.querySelector('[data-store-menu]');
  if (!trigger || !menu) return Object.freeze({ render() {} });

  let open = false;
  const setOpen = (next) => {
    open = Boolean(next);
    menu.hidden = !open;
    trigger.setAttribute('aria-expanded', open ? 'true' : 'false');
    root.classList.toggle('is-open', open);
  };

  trigger.addEventListener('click', () => {
    if (!trigger.disabled) setOpen(!open);
  });

  menu.addEventListener('click', (event) => {
    const manageBtn = event.target?.closest?.('button[data-store-manage]');
    if (manageBtn) {
      setOpen(false);
      if (typeof onManage === 'function') onManage();
      return;
    }
    const opt = event.target?.closest?.('button[data-client-id]');
    if (!opt) return;
    const chosen = String(opt.dataset.clientId || '').trim();
    setOpen(false);
    if (chosen && typeof onSelect === 'function') onSelect(chosen);
  });

  document.addEventListener('click', (event) => {
    if (open && !root.contains(event.target)) setOpen(false);
  });
  document.addEventListener('keydown', (event) => {
    if (open && event.key === 'Escape') setOpen(false);
  });

  return Object.freeze({
    render({ stores = [], activeClientId = '', fallbackClientId = '' }) {
      const active = stores.find((one) => one.clientId === activeClientId) || stores[0] || null;
      if (active) {
        if (labelNode) labelNode.textContent = active.label || 'Ozon';
        if (idNode) idNode.textContent = active.clientId;
      } else if (fallbackClientId) {
        if (labelNode) labelNode.textContent = 'Ozon 店铺';
        if (idNode) idNode.textContent = fallbackClientId;
      } else {
        if (labelNode) labelNode.textContent = '未配置店铺';
        if (idNode) idNode.textContent = '';
      }
      if (idNode) idNode.hidden = !idNode.textContent;

      const items = stores.map((one) => {
        const isCurrent = one.clientId === activeClientId;
        const btn = element('button', {
          type: 'button',
          className: `jingpu-store-item${isCurrent ? ' is-active' : ''}`,
        }, [
          element('span', { className: 'jingpu-store-item-main' }, [
            element('span', { className: 'jingpu-store-item-name', textContent: one.label || 'Ozon' }),
            element('span', {
              className: 'jingpu-store-item-meta',
              textContent: `${one.clientId}${one.erpShopId ? ' · ERP' : ''}`,
            }),
          ]),
          element('span', { className: 'jingpu-store-item-check', textContent: isCurrent ? '✓' : '' }),
        ]);
        btn.setAttribute('role', 'option');
        btn.setAttribute('aria-selected', isCurrent ? 'true' : 'false');
        btn.dataset.clientId = one.clientId;
        return btn;
      });

      const empty = !items.length
        ? [element('p', { className: 'jingpu-store-empty', textContent: '尚未保存店铺，请先前往设置添加' })]
        : [];
      const manage = element('button', {
        type: 'button',
        className: 'jingpu-store-manage',
        textContent: '+ 添加 / 管理店铺',
      });
      manage.dataset.storeManage = '1';

      menu.replaceChildren(...items, ...empty, element('div', { className: 'jingpu-store-sep' }), manage);
    },
  });
}
