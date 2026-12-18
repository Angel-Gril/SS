// 通用圆角磨砂自定义下拉选择器（替代原生 OS <select> 尖角蓝底弹窗）：
//   - 渐进增强，保留原 <select> DOM 与事件契约，外部脚本读写 .value / 监听 change 零破坏；
//   - 用 MutationObserver 自动同步异步填充的 <option>（如仓库列表）；
//   - 不用程序模拟点击，无计时器，点击外部或按 Escape 自动收起。

const ENHANCED = new WeakSet();

function syncValueProp(select, onSync) {
  const proto = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value');
  if (!proto || !proto.set || !proto.get) return;
  Object.defineProperty(select, 'value', {
    configurable: true,
    enumerable: true,
    get() {
      return proto.get.call(this);
    },
    set(next) {
      proto.set.call(this, next);
      onSync();
    },
  });
}

export function enhanceSelect(select) {
  if (!select || select.tagName !== 'SELECT' || ENHANCED.has(select)) return null;
  ENHANCED.add(select);

  const wrap = document.createElement('div');
  wrap.className = 'ss-cselect';
  if (select.id) wrap.dataset.forSelect = select.id;
  if (select.name) wrap.dataset.selectName = select.name;

  const trigger = document.createElement('button');
  trigger.type = 'button';
  trigger.className = 'ss-cselect-trigger';
  trigger.setAttribute('aria-haspopup', 'listbox');
  trigger.setAttribute('aria-expanded', 'false');

  const labelNode = document.createElement('span');
  labelNode.className = 'ss-cselect-label';
  const caret = document.createElement('span');
  caret.className = 'ss-cselect-caret';
  caret.setAttribute('aria-hidden', 'true');
  caret.textContent = '▾';
  trigger.append(labelNode, caret);

  const menu = document.createElement('div');
  menu.className = 'ss-cselect-menu';
  menu.setAttribute('role', 'listbox');
  menu.hidden = true;

  select.classList.add('ss-cselect-native');
  select.setAttribute('tabindex', '-1');
  select.setAttribute('aria-hidden', 'true');
  select.parentNode?.insertBefore(wrap, select);
  wrap.append(select, trigger, menu);

  let open = false;
  const setOpen = (next) => {
    open = Boolean(next) && !select.disabled;
    menu.hidden = !open;
    trigger.setAttribute('aria-expanded', open ? 'true' : 'false');
    wrap.classList.toggle('is-open', open);
    if (open) {
      const rect = trigger.getBoundingClientRect();
      const spaceBelow = window.innerHeight - rect.bottom;
      wrap.classList.toggle('is-dropup', spaceBelow < 220 && rect.top > spaceBelow);
    }
  };

  const render = () => {
    const options = Array.from(select.options || []);
    const selected = options[select.selectedIndex] || options.find((o) => o.value === select.value) || options[0] || null;
    labelNode.textContent = selected ? selected.textContent.trim() : '请选择';
    trigger.disabled = Boolean(select.disabled);
    wrap.classList.toggle('is-disabled', Boolean(select.disabled));

    menu.replaceChildren();
    if (!options.length) {
      const empty = document.createElement('div');
      empty.className = 'ss-cselect-empty';
      empty.textContent = '暂无可选项';
      menu.append(empty);
      return;
    }

    for (const opt of options) {
      const item = document.createElement('button');
      item.type = 'button';
      item.className = 'ss-cselect-item';
      item.setAttribute('role', 'option');
      const isSelected = opt.value === select.value && (!selected || opt === selected);
      if (isSelected) item.classList.add('is-selected');
      item.setAttribute('aria-selected', isSelected ? 'true' : 'false');
      item.disabled = Boolean(opt.disabled);
      item.dataset.value = opt.value;

      const textSpan = document.createElement('span');
      textSpan.className = 'ss-cselect-item-text';
      textSpan.textContent = opt.textContent.trim();

      const checkSpan = document.createElement('span');
      checkSpan.className = 'ss-cselect-item-check';
      checkSpan.textContent = isSelected ? '✓' : '';

      item.append(textSpan, checkSpan);
      menu.append(item);
    }
  };

  trigger.addEventListener('click', (event) => {
    event.preventDefault();
    event.stopPropagation();
    setOpen(!open);
  });

  menu.addEventListener('click', (event) => {
    const btn = event.target?.closest?.('button.ss-cselect-item');
    if (!btn || btn.disabled) return;
    event.preventDefault();
    event.stopPropagation();
    const nextValue = btn.dataset.value ?? '';
    const changed = select.value !== nextValue;
    select.value = nextValue;
    setOpen(false);
    render();
    if (changed) {
      select.dispatchEvent(new Event('change', { bubbles: true }));
    }
  });

  select.addEventListener('change', render);
  syncValueProp(select, render);

  const observer = new MutationObserver(render);
  observer.observe(select, { childList: true, subtree: true, attributes: true, attributeFilter: ['disabled', 'selected', 'label'] });

  document.addEventListener('click', (event) => {
    if (open && !wrap.contains(event.target)) setOpen(false);
  });
  document.addEventListener('keydown', (event) => {
    if (open && event.key === 'Escape') {
      event.stopPropagation();
      setOpen(false);
      trigger.focus();
    }
  });

  render();
  return Object.freeze({ render, setOpen });
}

export function enhanceCustomSelects(root = document) {
  if (!root || typeof root.querySelectorAll !== 'function') return [];
  return Array.from(root.querySelectorAll('select')).map((el) => enhanceSelect(el)).filter(Boolean);
}
