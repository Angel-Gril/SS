// 「设置 → 直连密钥」（方案第 8 节 + P4c 多店铺切换与视觉开关）：
//   - Ozon 店铺：本地保存多组店铺（stores.js），切换时同步写入后台 ss-erp:direct-ozon-credentials-write；
//     支持填可选的 ERP shopId（用于第 9 阶段同步和本地 ERP 的 ozon-cdn 图床兜底）；
//   - 阿里云 API Key：文案和图片翻译共用；视觉分析默认关闭（P4c），可在勾选框里按需开启；
//   - 生图服务：地址、Key、模型（留空用 models.js 的默认值），经后台读写；
//   - 云端构建包把 https://*/* 放进 optional_host_permissions，保存阿里云和生图服务时在提交事件首个 await 前同步申请权限。
import { element } from './dom.js';
import { ALIYUN_KEY, MODEL_DEFAULTS, aliyunConfig, aliyunSettings, isPlanKey } from './models.js';
import { computePrice, readPricing, writePricing } from './pricing.js';
import { createStorePicker } from './store-picker.js';
import {
  activeStoreOf, readErpConnectionState, readStoreState, removeStore, selectStore, upsertStore, writeStoreState,
} from './stores.js';

const errorText = (error) => String(error?.message || error || '未知错误').slice(0, 200);
const valueOf = (form, name) => String(form.elements[name]?.value ?? '').trim();
const checkedOf = (form, name) => Boolean(form.elements[name]?.checked);
const hostOf = (url) => {
  try {
    return new URL(url).host;
  } catch {
    return String(url || '');
  }
};
const originPattern = (url) => {
  try {
    const parsed = new URL(String(url || '').trim());
    return parsed.protocol === 'https:' ? `${parsed.origin}/*` : '';
  } catch {
    return '';
  }
};
const uniqueOrigins = (list) => [...new Set(list.filter(Boolean))];

/**
 * ui = { section, ozon, aliyun, image, badge?, storeSelect?, storeList? }。
 * send 见 messages.js，storage 见 run-store.js。
 */
export function createSettingsView({
  ui, send, storage, permissions = globalThis.chrome?.permissions, onStoreChange = null, onOpenSettings = null,
}) {
  const filled = { ozon: false, aliyun: false, image: false };
  const NAMES = Object.freeze({ ozon: 'Ozon 店铺', aliyun: '阿里云 API Key', image: '生图服务' });
  const summary = ui.section?.querySelector?.('summary') || null;
  let storeState = { activeClientId: '', stores: [] };
  const storePicker = createStorePicker({
    root: ui.storePicker || null,
    onSelect: (chosen) => {
      if (!chosen || chosen === storeState.activeClientId) return;
      activateStore(chosen).catch((error) => setStatus(ui.ozon, `切换失败：${errorText(error)}`, true));
    },
    onManage: () => { if (typeof onOpenSettings === 'function') onOpenSettings(); },
  });

  const setStatus = (form, line, warn = false) => {
    const node = form.querySelector('[data-status]');
    if (!node) return;
    node.textContent = line;
    node.classList.toggle('is-warn', warn);
  };

  const showMissing = () => {
    const missing = Object.keys(NAMES).filter((name) => !filled[name]).map((name) => NAMES[name]);
    if (summary) summary.textContent = `设置 → 直连密钥${missing.length ? `（还没填：${missing.join('、')}）` : ''}`;
    if (ui.badge) {
      ui.badge.hidden = !missing.length;
      ui.badge.textContent = missing.length ? String(missing.length) : '';
    }
  };

  function renderStoreSelectors(fallbackClientId = '') {
    const { stores, activeClientId } = storeState;
    storePicker.render({ stores, activeClientId, fallbackClientId });
    if (ui.storeSelect) {
      if (stores.length) {
        ui.storeSelect.replaceChildren(...stores.map((one) => element('option', {
          value: one.clientId,
          textContent: `${one.label} (${one.clientId})`,
          selected: one.clientId === activeClientId,
        })));
        ui.storeSelect.disabled = false;
      } else if (fallbackClientId) {
        ui.storeSelect.replaceChildren(element('option', {
          value: fallbackClientId, textContent: `店铺 (${fallbackClientId})`, selected: true,
        }));
        ui.storeSelect.disabled = true;
      } else {
        ui.storeSelect.replaceChildren(element('option', { value: '', textContent: '未配置 Ozon 店铺', selected: true }));
        ui.storeSelect.disabled = true;
      }
    }
    if (ui.storeList) {
      ui.storeList.replaceChildren(...stores.map((one) => {
        const active = one.clientId === activeClientId;
        const switchBtn = element('button', { type: 'button', textContent: active ? '当前' : '切换', disabled: active });
        switchBtn.dataset.action = 'select';
        switchBtn.dataset.clientId = one.clientId;
        const delBtn = element('button', { type: 'button', textContent: '删' });
        delBtn.dataset.action = 'remove';
        delBtn.dataset.clientId = one.clientId;
        const text = `${one.label} (${one.clientId})${one.erpShopId ? ' · 已绑 ERP' : ''}`;
        return element('span', { className: `jingpu-store-chip${active ? ' is-active' : ''}` }, [text, switchBtn, delBtn]);
      }));
    }
  }

  function showOzon(credentials) {
    const active = activeStoreOf(storeState);
    const clientId = String(active?.clientId || credentials?.clientId || '').trim();
    filled.ozon = Boolean(clientId);
    if (clientId) ui.ozon.elements.clientId.value = clientId;
    if (ui.ozon.elements.label) ui.ozon.elements.label.value = active?.label || String(credentials?.label || '');
    if (ui.ozon.elements.erpShopId) ui.ozon.elements.erpShopId.value = active?.erpShopId || '';
    ui.ozon.elements.apiKey.placeholder = filled.ozon ? '已保存；编辑此店可留空沿用，新店请填 Key' : '';
    const extra = active?.erpShopId ? `，ERP 店铺 ${active.erpShopId}` : '';
    setStatus(ui.ozon, filled.ozon ? `当前店铺：${active?.label || 'Ozon'}（Client-Id ${clientId}${extra}）` : '还没填');
    renderStoreSelectors(clientId);
  }

  function showAliyun(stored) {
    const config = aliyunConfig(stored);
    filled.aliyun = Boolean(config);
    for (const name of ['baseUrl', 'visionModel', 'textModel']) {
      if (ui.aliyun.elements[name]) ui.aliyun.elements[name].value = String(stored?.[name] || '');
    }
    if (ui.aliyun.elements.visionEnabled) ui.aliyun.elements.visionEnabled.checked = Boolean(config?.visionEnabled);
    ui.aliyun.elements.apiKey.placeholder = config ? '已保存；不换就留空' : 'sk- 开头';
    if (ui.aliyun.elements.translateApiKey) {
      ui.aliyun.elements.translateApiKey.placeholder = config?.translateApiKey
        ? '已保存专用按量 Key；不换就留空'
        : '留空则沿用主 Key；套餐 Key 自动用生图服务兜底';
    }
    if (!config) {
      setStatus(ui.aliyun, '还没填：标题和描述用规则生成；如已配置生图服务则详情图自动兜底汉译俄');
      return;
    }
    const where = stored.baseUrl ? `，地址 ${hostOf(config.baseUrl)}` : '';
    const visionText = config.visionEnabled ? `，视觉 ${config.visionModel}` : '（视觉默认关闭）';
    const transText = config.translateApiKey ? '，已配专用按量翻译 Key' : '';
    if (isPlanKey(config.apiKey) && !config.translateApiKey) {
      setStatus(ui.aliyun, `已保存（套餐 Key）：文案 ${config.textModel}${visionText}；图片翻译将自动使用生图服务兜底`);
    } else {
      setStatus(ui.aliyun, `已保存：文案 ${config.textModel}${visionText}${transText}${where}`);
    }
  }

  let currentErpConnectUrl = '';

  function showErp(state) {
    if (!ui.erp) return;
    currentErpConnectUrl = state?.connectUrl || '';
    if (state?.status === 'paired') {
      const expireDay = state.expiresAt ? `，有效期至 ${state.expiresAt.slice(0, 10)}` : '';
      setStatus(ui.erp, `已连接 ${hostOf(state.erpOrigin)}${expireDay}（图床转存与上架同步可用）`);
      if (ui.erpLink) ui.erpLink.textContent = '管理 ERP 连接';
    } else if (state?.status === 'revoked') {
      setStatus(ui.erp, `与 ${hostOf(state.erpOrigin)} 的设备连接已失效，点右侧打开 ERP 后一键重连（无需手动复制配对码）`, true);
      if (ui.erpLink) ui.erpLink.textContent = '打开 ERP 一键重连';
    } else {
      setStatus(ui.erp, '未连接 ERP：生成图转存与上架同步需先连 ERP，点右侧打开 ERP 后一键连接', true);
      if (ui.erpLink) ui.erpLink.textContent = '打开 ERP 一键连接';
    }
  }

  function showImage(provider) {
    filled.image = Boolean(provider?.baseUrl);
    if (filled.image) {
      ui.image.elements.baseUrl.value = String(provider.baseUrl);
      ui.image.elements.model.value = String(provider.model || '');
    }
    ui.image.elements.apiKey.placeholder = filled.image ? '已保存；要改就连 Key 一起重填' : '';
    setStatus(ui.image, filled.image ? `已保存：${hostOf(provider.baseUrl)}，模型 ${provider.model}` : '还没填');
  }

  function requestHostOrigins(origins) {
    const list = uniqueOrigins(origins);
    if (!list.length || typeof permissions?.request !== 'function') return Promise.resolve(true);
    try {
      const pending = permissions.request({ origins: list });
      return Promise.resolve(pending).then((granted) => Boolean(granted)).catch(() => false);
    } catch {
      return Promise.resolve(false);
    }
  }

  async function activateStore(clientId) {
    const { state, active } = selectStore(storeState, clientId);
    const written = await send('ss-erp:direct-ozon-credentials-write', {
      clientId: active.clientId, apiKey: active.apiKey, label: active.label,
    });
    storeState = await writeStoreState(storage, state);
    showOzon(written);
    showMissing();
    if (typeof onStoreChange === 'function') onStoreChange(active);
  }

  function onSave(form, save, originsOf) {
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      const permissionTask = originsOf ? requestHostOrigins(originsOf()) : Promise.resolve(true);
      const button = form.querySelector('button[type="submit"]');
      button.disabled = true;
      setStatus(form, '保存中…');
      try {
        await save();
        const granted = await permissionTask;
        if (!granted) {
          setStatus(form, '已保存，但未授予站点访问权限，请求时可能被浏览器拦截；请再点一次「保存」并在弹框里点「允许」', true);
        }
        form.elements.apiKey.value = '';
        showMissing();
      } catch (error) {
        setStatus(form, `没保存：${errorText(error)}`, true);
      } finally {
        button.disabled = false;
      }
    });
  }

  if (ui.aliyun.elements.baseUrl) ui.aliyun.elements.baseUrl.placeholder = MODEL_DEFAULTS.aliyunBaseUrl;
  if (ui.aliyun.elements.visionModel) ui.aliyun.elements.visionModel.placeholder = MODEL_DEFAULTS.vision;
  if (ui.aliyun.elements.textModel) ui.aliyun.elements.textModel.placeholder = MODEL_DEFAULTS.text;
  if (ui.image.elements.model) ui.image.elements.model.placeholder = MODEL_DEFAULTS.image;

  onSave(ui.ozon, async () => {
    const { state, entry } = upsertStore(storeState, {
      clientId: valueOf(ui.ozon, 'clientId'),
      apiKey: valueOf(ui.ozon, 'apiKey'),
      label: valueOf(ui.ozon, 'label'),
      erpShopId: valueOf(ui.ozon, 'erpShopId'),
    });
    const written = await send('ss-erp:direct-ozon-credentials-write', {
      clientId: entry.clientId, apiKey: entry.apiKey, label: entry.label,
    });
    storeState = await writeStoreState(storage, state);
    showOzon(written);
    if (typeof onStoreChange === 'function') onStoreChange(entry);
  });

  onSave(ui.aliyun, async () => {
    const next = aliyunSettings({
      apiKey: valueOf(ui.aliyun, 'apiKey'),
      baseUrl: valueOf(ui.aliyun, 'baseUrl'),
      visionModel: valueOf(ui.aliyun, 'visionModel'),
      textModel: valueOf(ui.aliyun, 'textModel'),
      translateApiKey: valueOf(ui.aliyun, 'translateApiKey'),
      visionEnabled: ui.aliyun.elements.visionEnabled ? checkedOf(ui.aliyun, 'visionEnabled') : undefined,
    }, await storage.get(ALIYUN_KEY));
    await storage.set(ALIYUN_KEY, { ...next, savedAt: Date.now() });
    if (ui.aliyun.elements.translateApiKey) ui.aliyun.elements.translateApiKey.value = '';
    showAliyun(next);
  }, () => [originPattern(valueOf(ui.aliyun, 'baseUrl') || MODEL_DEFAULTS.aliyunBaseUrl), 'https://*.aliyuncs.com/*']);

  function showPricing(pricing) {
    if (!ui.pricing) return;
    if (ui.pricing.elements.sellPercent) ui.pricing.elements.sellPercent.value = String(pricing.sellPercent);
    if (ui.pricing.elements.oldPricePercent) ui.pricing.elements.oldPricePercent.value = String(pricing.oldPricePercent);
    const sample = computePrice(20, pricing);
    setStatus(ui.pricing, `已生效：进价 ¥20 → 售价 ¥${sample.price.toFixed(2)} / 原价 ¥${sample.oldPrice.toFixed(2)}（${pricing.sellPercent}% / ${pricing.oldPricePercent}%）`);
  }

  onSave(ui.image, async () => {
    showImage(await send('ss-erp:direct-image-provider-write', {
      baseUrl: valueOf(ui.image, 'baseUrl'), apiKey: valueOf(ui.image, 'apiKey'), model: valueOf(ui.image, 'model') || MODEL_DEFAULTS.image,
    }));
  }, () => [originPattern(valueOf(ui.image, 'baseUrl')), 'https://*.alicdn.com/*', 'https://*/*']);

  if (ui.pricing) {
    ui.pricing.addEventListener('submit', async (event) => {
      event.preventDefault();
      const button = ui.pricing.querySelector('button[type="submit"]');
      if (button) button.disabled = true;
      try {
        const saved = await writePricing(storage, {
          sellPercent: valueOf(ui.pricing, 'sellPercent'),
          oldPricePercent: valueOf(ui.pricing, 'oldPricePercent'),
        });
        showPricing(saved);
      } catch (error) {
        setStatus(ui.pricing, `没保存：${errorText(error)}`, true);
      } finally {
        if (button) button.disabled = false;
      }
    });
  }

  ui.storeSelect?.addEventListener('change', () => {
    const chosen = String(ui.storeSelect.value || '').trim();
    if (!chosen || chosen === storeState.activeClientId) return;
    activateStore(chosen).catch((error) => setStatus(ui.ozon, `切换失败：${errorText(error)}`, true));
  });

  ui.storeList?.addEventListener('click', (event) => {
    const btn = event.target?.closest?.('button[data-action]');
    if (!btn) return;
    const { action, clientId } = btn.dataset;
    if (action === 'select') {
      activateStore(clientId).catch((error) => setStatus(ui.ozon, `切换失败：${errorText(error)}`, true));
    } else if (action === 'remove') {
      const next = removeStore(storeState, clientId);
      writeStoreState(storage, next).then(async (saved) => {
        storeState = saved;
        const active = activeStoreOf(storeState);
        if (active) {
          await send('ss-erp:direct-ozon-credentials-write', {
            clientId: active.clientId, apiKey: active.apiKey, label: active.label,
          });
        }
        showOzon(active ? { clientId: active.clientId, label: active.label } : null);
        showMissing();
      }).catch((error) => setStatus(ui.ozon, `删除失败：${errorText(error)}`, true));
    }
  });

  ui.erpRefresh?.addEventListener('click', () => {
    loadOne(ui.erp, () => readErpConnectionState(storage), showErp);
  });
  ui.erpLink?.addEventListener('click', () => {
    if (!currentErpConnectUrl) return;
    if (globalThis.chrome?.tabs?.create) {
      globalThis.chrome.tabs.create({ url: currentErpConnectUrl });
    } else {
      globalThis.open?.(currentErpConnectUrl, '_blank', 'noopener');
    }
  });

  async function loadOne(form, read, show) {
    try {
      show(await read());
    } catch (error) {
      setStatus(form, `读不到现在的设置：${errorText(error)}`, true);
    }
  }

  return Object.freeze({
    async refreshErp() {
      if (ui.erp) await loadOne(ui.erp, () => readErpConnectionState(storage), showErp);
    },
    async load() {
      storeState = await readStoreState(storage);
      await Promise.all([
        loadOne(ui.ozon, () => send('ss-erp:direct-ozon-credentials-read'), showOzon),
        loadOne(ui.aliyun, () => storage.get(ALIYUN_KEY), showAliyun),
        loadOne(ui.image, () => send('ss-erp:direct-image-provider-read'), showImage),
        ...(ui.pricing ? [loadOne(ui.pricing, () => readPricing(storage), showPricing)] : []),
        ...(ui.erp ? [loadOne(ui.erp, () => readErpConnectionState(storage), showErp)] : []),
      ]);
      showMissing();
    },
  });
}
