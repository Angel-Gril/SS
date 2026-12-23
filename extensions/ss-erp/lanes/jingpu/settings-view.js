// 「设置 → 直连密钥」（方案第 8 节 + P4c 多店铺切换与视觉开关）：
//   - Ozon 店铺：本地保存多组店铺（stores.js），切换时同步写入后台 ss-erp:direct-ozon-credentials-write；
//     支持填可选的 ERP shopId（用于第 9 阶段同步和本地 ERP 的 ozon-cdn 图床兜底）；
//   - 阿里云 API Key：文案和图片翻译共用；视觉分析默认关闭（P4c），可在勾选框里按需开启；
//   - 生图服务：地址、Key、模型（留空用 models.js 的默认值），经后台读写；
//   - 云端构建包把 https://*/* 放进 optional_host_permissions，保存阿里云和生图服务时在提交事件首个 await 前同步申请权限。
import {
  classifyAliyunModelRole, pickBestAliyunModels,
} from '../../shared/ozon/aliyun-model-picker.js';
import {
  exportDirectConfigBackup, importDirectConfigBackup, triggerJsonDownload,
} from '../../shared/ozon/config-backup.js';
import {
  renderAliyunSettings, renderErpSettings, renderImageSettings,
  renderOzonSettings, renderPricingSettings, setFormStatus,
} from '../../shared/ozon/settings-render.js';
import { ALIYUN_KEY, MODEL_DEFAULTS, aliyunSettings } from './models.js';
import { readPricing, writePricing } from './pricing.js';
import { createStorePicker } from './store-picker.js';
import {
  activeStoreOf, readErpConnectionState, readStoreState, removeStore, selectStore, upsertStore, writeStoreState,
} from './stores.js';

const errorText = (error) => String(error?.message || error || '未知错误').slice(0, 200);
const valueOf = (form, name) => String(form.elements[name]?.value ?? '').trim();
const checkedOf = (form, name) => Boolean(form.elements[name]?.checked);
const BUILTIN_HOST_RE = /(?:^|\.)(?:aliyuncs\.com|qianwenaiapi\.com|api-seller\.ozon\.ru|ss-erp\.com|ss-erp\.cn)$/iu;
const customOriginPattern = (url) => {
  try {
    const parsed = new URL(String(url || '').trim());
    if (parsed.protocol !== 'https:' || BUILTIN_HOST_RE.test(parsed.hostname)) return '';
    return `${parsed.origin}/*`;
  } catch {
    return '';
  }
};

/**
 * ui = { section, ozon, aliyun, image, badge?, storeSelect?, storeList? }。
 * send 见 messages.js，storage 见 run-store.js。
 */
export function createSettingsView({
  ui, send, storage, permissions = globalThis.chrome?.permissions, onStoreChange = null, onOpenSettings = null,
}) {
  const filled = { ozon: false, aliyun: false, image: false };
  const NAMES = Object.freeze({ ozon: 'Ozon 店铺', aliyun: '阿里云 API Key', image: '生图服务' });
  const missingHint = ui.section?.ownerDocument?.getElementById?.('jingpu-settings-missing') || null;
  let storeState = { activeClientId: '', stores: [] };
  let currentErpConnectUrl = '';

  const tabButtons = ui.section?.ownerDocument?.querySelectorAll?.('[data-settings-tab]') || [];
  const tabPanels = ui.section?.querySelectorAll?.('[data-settings-panel]') || [];
  const switchSettingsTab = (tabKey) => {
    tabButtons.forEach((btn) => {
      const active = btn.dataset.settingsTab === tabKey;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', active ? 'true' : 'false');
    });
    tabPanels.forEach((panel) => {
      panel.hidden = panel.dataset.settingsPanel !== tabKey;
    });
  };
  tabButtons.forEach((btn) => {
    btn.addEventListener('click', () => switchSettingsTab(btn.dataset.settingsTab));
  });
  if (tabButtons.length && tabPanels.length) switchSettingsTab('ozon');

  const storePicker = createStorePicker({
    root: ui.storePicker || null,
    onSelect: (chosen) => {
      if (!chosen || chosen === storeState.activeClientId) return;
      activateStore(chosen).catch((error) => setFormStatus(ui.ozon, `切换失败：${errorText(error)}`, true));
    },
    onManage: () => { if (typeof onOpenSettings === 'function') onOpenSettings(); },
  });

  const showMissing = () => {
    const missing = Object.keys(NAMES).filter((name) => !filled[name]).map((name) => NAMES[name]);
    if (missingHint) {
      missingHint.textContent = missing.length
        ? `待完善：${missing.join('、')}（全部仅存本机浏览器，不上传明文密钥）`
        : '全部直连配置已就绪，可直接在 1688/淘宝/拼多多 页一键精铺上架。';
    }
    if (ui.badge) {
      ui.badge.hidden = !missing.length;
      ui.badge.textContent = missing.length ? String(missing.length) : '';
    }
  };

  const showOzon = (credentials) => { filled.ozon = renderOzonSettings({ ui, storePicker, storeState, credentials }); };
  const showAliyun = (stored) => { filled.aliyun = renderAliyunSettings(ui.aliyun, stored); };
  const showErp = (state) => { currentErpConnectUrl = renderErpSettings(ui, state); };
  const showImage = (provider) => { filled.image = renderImageSettings(ui.image, provider); };
  const showPricing = (pricing) => renderPricingSettings(ui.pricing, pricing);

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

  function requestCustomOrigin(url) {
    const pattern = customOriginPattern(url);
    if (!pattern || typeof permissions?.request !== 'function') return Promise.resolve(true);
    try {
      return Promise.resolve(permissions.request({ origins: [pattern] })).then((granted) => Boolean(granted)).catch(() => false);
    } catch {
      return Promise.resolve(false);
    }
  }

  function onSave(form, save, urlOf = null) {
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      const permissionTask = urlOf ? requestCustomOrigin(urlOf()) : Promise.resolve(true);
      const button = form.querySelector('button[type="submit"]');
      button.disabled = true;
      setFormStatus(form, '保存中…');
      try {
        await save();
        const granted = await permissionTask;
        if (!granted) {
          setFormStatus(form, '已保存，但未授予该自定义域名访问权限，请求时会被浏览器拦截；请再点一次「保存」并在弹框点「允许」', true);
        }
        form.elements.apiKey.value = '';
        showMissing();
      } catch (error) {
        setFormStatus(form, `没保存：${errorText(error)}`, true);
      } finally {
        button.disabled = false;
      }
    });
  }

  if (ui.aliyun.elements.baseUrl) ui.aliyun.elements.baseUrl.placeholder = MODEL_DEFAULTS.aliyunBaseUrl;
  if (ui.aliyun.elements.visionModel) ui.aliyun.elements.visionModel.placeholder = MODEL_DEFAULTS.vision;
  if (ui.aliyun.elements.textModel) ui.aliyun.elements.textModel.placeholder = MODEL_DEFAULTS.text;
  if (ui.image.elements.model) ui.image.elements.model.placeholder = MODEL_DEFAULTS.image;

  const IMAGE_PRESETS = {
    'shinyapi-cdn': { baseUrl: 'https://shinyapi.com/v1', model: 'gpt-image-2.6-cdn' },
    shinyapi: { baseUrl: 'https://shinyapi.com/v1', model: 'gpt-image-2' },
    'gpt-best': { baseUrl: 'https://api.gpt-best.com/v1', model: 'gpt-image-2' },
    openai: { baseUrl: 'https://api.openai.com/v1', model: 'gpt-image-1' },
  };
  const renderImageProfileChips = (provider) => {
    const box = ui.image?.querySelector?.('#jingpu-image-profile-list');
    if (!box || typeof box.replaceChildren !== 'function') return;
    const list = Array.isArray(provider?.profiles) ? provider.profiles : [];
    const activeId = String(provider?.selectedProfileId || '');
    const doc = box.ownerDocument;
    if (!doc || !list.length) { box.replaceChildren(); return; }
    box.replaceChildren(...list.map((p) => {
      const chip = doc.createElement('span');
      chip.className = `jingpu-store-chip${p.id === activeId ? ' is-active' : ''}`;
      chip.textContent = `${p.name || p.model} `;
      const selBtn = doc.createElement('button');
      selBtn.type = 'button';
      selBtn.textContent = p.id === activeId ? '当前' : '切换';
      selBtn.disabled = p.id === activeId;
      selBtn.addEventListener('click', async () => {
        const next = await send('ss-erp:direct-image-provider-write', { action: 'select', profileId: p.id });
        showImage(next);
        renderImageProfileChips(next);
      });
      const delBtn = doc.createElement('button');
      delBtn.type = 'button';
      delBtn.textContent = '删';
      delBtn.addEventListener('click', async () => {
        const next = await send('ss-erp:direct-image-provider-write', { action: 'delete', profileId: p.id });
        showImage(next);
        renderImageProfileChips(next);
      });
      chip.append(selBtn, delBtn);
      return chip;
    }));
  };
  const showImageWithProfiles = (provider) => {
    showImage(provider);
    renderImageProfileChips(provider);
  };
  const presetSelect = ui.image?.querySelector?.('[data-image-preset]');
  if (typeof presetSelect?.addEventListener === 'function') {
    presetSelect.addEventListener('change', () => {
      const preset = IMAGE_PRESETS[presetSelect.value];
      if (!preset) return;
      if (ui.image.elements.baseUrl) ui.image.elements.baseUrl.value = preset.baseUrl;
      if (ui.image.elements.model) ui.image.elements.model.value = preset.model;
    });
  }
  const aliyunModelsBtn = ui.aliyun?.querySelector?.('#jingpu-aliyun-models-btn');
  if (typeof aliyunModelsBtn?.addEventListener === 'function') {
    aliyunModelsBtn.addEventListener('click', async () => {
      const typedBaseUrl = valueOf(ui.aliyun, 'baseUrl');
      const permissionTask = requestCustomOrigin(typedBaseUrl || MODEL_DEFAULTS.aliyunBaseUrl);
      aliyunModelsBtn.disabled = true;
      setFormStatus(ui.aliyun, '正在拉取并自动匹配阿里云最佳视觉与文案模型…');
      try {
        const granted = await permissionTask;
        if (!granted) throw new Error('未授予自定义接口域名访问权限，请在浏览器弹窗中点允许');
        const stored = await storage.get(ALIYUN_KEY);
        const apiKey = valueOf(ui.aliyun, 'apiKey') || String(stored?.apiKey || '');
        const baseUrl = typedBaseUrl || String(stored?.baseUrl || MODEL_DEFAULTS.aliyunBaseUrl);
        const res = await send('ss-erp:direct-ai-models', { apiKey, baseUrl });
        const rawList = Array.isArray(res?.models) ? res.models : [];
        const picked = pickBestAliyunModels(rawList);
        const list = picked.usableModels.slice(0, 18);
        if (picked.visionModel && ui.aliyun.elements.visionModel) ui.aliyun.elements.visionModel.value = picked.visionModel;
        if (picked.textModel && ui.aliyun.elements.textModel) ui.aliyun.elements.textModel.value = picked.textModel;
        const box = ui.aliyun?.querySelector?.('#jingpu-aliyun-models-list');
        if (box && typeof box.replaceChildren === 'function') {
          const doc = box.ownerDocument;
          box.replaceChildren(...(doc ? list.map((m) => {
            const role = classifyAliyunModelRole(m);
            const btn = doc.createElement('button');
            btn.type = 'button';
            btn.className = `jingpu-store-chip${(m === picked.visionModel || m === picked.textModel) ? ' is-active' : ''}`;
            btn.textContent = `${m} (${role === 'vision' ? '视觉' : '文案'})`;
            btn.addEventListener('click', () => {
              const target = role === 'vision' ? ui.aliyun.elements.visionModel : ui.aliyun.elements.textModel;
              if (target) target.value = String(m);
            });
            return btn;
          }) : []));
        }
        if (apiKey && (picked.visionModel || picked.textModel)) {
          const next = aliyunSettings({
            apiKey,
            baseUrl: typedBaseUrl || String(stored?.baseUrl || ''),
            visionModel: picked.visionModel || valueOf(ui.aliyun, 'visionModel'),
            textModel: picked.textModel || valueOf(ui.aliyun, 'textModel'),
            translateApiKey: valueOf(ui.aliyun, 'translateApiKey'),
            visionEnabled: ui.aliyun.elements.visionEnabled ? checkedOf(ui.aliyun, 'visionEnabled') : undefined,
          }, stored);
          await storage.set(ALIYUN_KEY, { ...next, savedAt: Date.now() });
          showAliyun(next);
          showMissing();
          setFormStatus(ui.aliyun, `已自动识别并启用最佳模型：视觉 ${picked.visionModel} · 文案 ${picked.textModel}（共 ${list.length} 个可用，点下方胶囊可微调）`);
        } else {
          setFormStatus(ui.aliyun, list.length ? `已拉取 ${list.length} 个可用模型` : '接口可达但未返回可用对话模型');
        }
      } catch (error) {
        setFormStatus(ui.aliyun, `拉取失败：${errorText(error)}`, true);
      } finally {
        aliyunModelsBtn.disabled = false;
      }
    });
  }
  const imageTestBtn = ui.image?.querySelector?.('#jingpu-image-test');
  if (typeof imageTestBtn?.addEventListener === 'function') {
    imageTestBtn.addEventListener('click', async () => {
      const baseUrl = valueOf(ui.image, 'baseUrl');
      const permissionTask = requestCustomOrigin(baseUrl);
      imageTestBtn.disabled = true;
      setFormStatus(ui.image, '正在检测生图服务连通性…');
      try {
        const granted = await permissionTask;
        if (!granted) throw new Error('未授予该生图域名访问权限，请在浏览器弹窗中点允许');
        const apiKey = valueOf(ui.image, 'apiKey');
        const model = valueOf(ui.image, 'model') || MODEL_DEFAULTS.image;
        const provider = (baseUrl && apiKey) ? { baseUrl, apiKey, model } : undefined;
        const res = await send('ss-erp:direct-image-probe', { provider });
        setFormStatus(ui.image, res?.message || (res?.ok ? '生图服务连通正常' : '检测失败'), !res?.ok);
        const modelsBox = ui.image?.querySelector?.('#jingpu-image-models-list');
        const list = Array.isArray(res?.models) ? res.models.slice(0, 18) : [];
        if (modelsBox && typeof modelsBox.replaceChildren === 'function') {
          const doc = modelsBox.ownerDocument;
          modelsBox.replaceChildren(...(doc ? list.map((m) => {
            const btn = doc.createElement('button');
            btn.type = 'button';
            btn.className = 'jingpu-store-chip';
            btn.textContent = String(m);
            btn.addEventListener('click', () => { if (ui.image.elements.model) ui.image.elements.model.value = String(m); });
            return btn;
          }) : []));
        }
      } catch (error) {
        setFormStatus(ui.image, `连通检测失败：${errorText(error)}`, true);
      } finally {
        imageTestBtn.disabled = false;
      }
    });
  }

  onSave(ui.ozon, async () => {
    const { state, entry } = upsertStore(storeState, {
      clientId: valueOf(ui.ozon, 'clientId'), apiKey: valueOf(ui.ozon, 'apiKey'),
      label: valueOf(ui.ozon, 'label'), erpShopId: valueOf(ui.ozon, 'erpShopId'),
      watermarkText: valueOf(ui.ozon, 'watermarkText'),
      watermarkLocked: checkedOf(ui.ozon, 'watermarkLocked'),
    });
    const written = await send('ss-erp:direct-ozon-credentials-write', {
      clientId: entry.clientId, apiKey: entry.apiKey, label: entry.label,
    });
    storeState = await writeStoreState(storage, state);
    showOzon(written);
    if (typeof onStoreChange === 'function') onStoreChange(entry);
  });

  onSave(ui.aliyun, async () => {
    const prev = await storage.get(ALIYUN_KEY);
    let visionModel = valueOf(ui.aliyun, 'visionModel');
    let textModel = valueOf(ui.aliyun, 'textModel');
    const typedBaseUrl = valueOf(ui.aliyun, 'baseUrl');
    const resolvedKey = valueOf(ui.aliyun, 'apiKey') || String(prev?.apiKey || '');
    const resolvedBase = typedBaseUrl || String(prev?.baseUrl || MODEL_DEFAULTS.aliyunBaseUrl);
    let autoPicked = false;
    // 若用户未手动填写模型名，保存时顺手探测 /models 自动匹配可用模型（防止套餐网关无 qwen3-max 导致 404）
    if (resolvedKey && (!visionModel || !textModel)) {
      try {
        const probe = await send('ss-erp:direct-ai-models', { apiKey: resolvedKey, baseUrl: resolvedBase });
        const rawList = Array.isArray(probe?.models) ? probe.models : [];
        if (rawList.length) {
          const picked = pickBestAliyunModels(rawList);
          if (!visionModel && picked.visionModel) { visionModel = picked.visionModel; autoPicked = true; }
          if (!textModel && picked.textModel) { textModel = picked.textModel; autoPicked = true; }
        }
      } catch { /* 探测失败时静默沿用默认模型，绝不阻断保存 */ }
    }
    const next = aliyunSettings({
      apiKey: valueOf(ui.aliyun, 'apiKey'), baseUrl: typedBaseUrl,
      visionModel, textModel,
      translateApiKey: valueOf(ui.aliyun, 'translateApiKey'),
      visionEnabled: ui.aliyun.elements.visionEnabled ? checkedOf(ui.aliyun, 'visionEnabled') : undefined,
    }, prev);
    await storage.set(ALIYUN_KEY, { ...next, savedAt: Date.now() });
    if (ui.aliyun.elements.translateApiKey) ui.aliyun.elements.translateApiKey.value = '';
    showAliyun(next);
    if (autoPicked) {
      setFormStatus(ui.aliyun, `已保存并自动匹配可用模型：视觉 ${next.visionModel} · 文案 ${next.textModel}`);
    }
  }, () => valueOf(ui.aliyun, 'baseUrl') || MODEL_DEFAULTS.aliyunBaseUrl);

  onSave(ui.image, async () => {
    showImageWithProfiles(await send('ss-erp:direct-image-provider-write', {
      baseUrl: valueOf(ui.image, 'baseUrl'), apiKey: valueOf(ui.image, 'apiKey'), model: valueOf(ui.image, 'model') || MODEL_DEFAULTS.image,
    }));
  }, () => valueOf(ui.image, 'baseUrl'));

  if (ui.pricing) {
    ui.pricing.addEventListener('submit', async (event) => {
      event.preventDefault();
      const button = ui.pricing.querySelector('button[type="submit"]');
      if (button) button.disabled = true;
      try {
        showPricing(await writePricing(storage, {
          mode: valueOf(ui.pricing, 'mode'),
          preferredMode: valueOf(ui.pricing, 'preferredMode'),
          sellPercent: valueOf(ui.pricing, 'sellPercent'),
          oldPricePercent: valueOf(ui.pricing, 'oldPricePercent'),
          commissionRate: valueOf(ui.pricing, 'commissionRate'),
          targetMarginRate: valueOf(ui.pricing, 'targetMarginRate'),
          minProfitCny: valueOf(ui.pricing, 'minProfitCny'),
          domesticFeeCny: valueOf(ui.pricing, 'domesticFeeCny'),
          otherRate: valueOf(ui.pricing, 'otherRate'),
          vatRate: valueOf(ui.pricing, 'vatRate'),
          frontDiscountRate: valueOf(ui.pricing, 'frontDiscountRate'),
        }));
      } catch (error) {
        setFormStatus(ui.pricing, `没保存：${errorText(error)}`, true);
      } finally {
        if (button) button.disabled = false;
      }
    });
  }

  ui.storeSelect?.addEventListener('change', () => {
    const chosen = String(ui.storeSelect.value || '').trim();
    if (!chosen || chosen === storeState.activeClientId) return;
    activateStore(chosen).catch((error) => setFormStatus(ui.ozon, `切换失败：${errorText(error)}`, true));
  });

  ui.storeList?.addEventListener('click', (event) => {
    const btn = event.target?.closest?.('button[data-action]');
    if (!btn) return;
    const { action, clientId } = btn.dataset;
    if (action === 'select') {
      activateStore(clientId).catch((error) => setFormStatus(ui.ozon, `切换失败：${errorText(error)}`, true));
    } else if (action === 'remove') {
      writeStoreState(storage, removeStore(storeState, clientId)).then(async (saved) => {
        storeState = saved;
        const active = activeStoreOf(storeState);
        if (active) {
          await send('ss-erp:direct-ozon-credentials-write', {
            clientId: active.clientId, apiKey: active.apiKey, label: active.label,
          });
        }
        showOzon(active ? { clientId: active.clientId, label: active.label } : null);
        showMissing();
      }).catch((error) => setFormStatus(ui.ozon, `删除失败：${errorText(error)}`, true));
    }
  });

  ui.erpRefresh?.addEventListener('click', () => loadOne(ui.erp, () => readErpConnectionState(storage), showErp));
  ui.erpLink?.addEventListener('click', () => {
    if (!currentErpConnectUrl) return;
    if (globalThis.chrome?.tabs?.create) globalThis.chrome.tabs.create({ url: currentErpConnectUrl });
    else globalThis.open?.(currentErpConnectUrl, '_blank', 'noopener');
  });

  async function loadOne(form, read, show) {
    try {
      show(await read());
    } catch (error) {
      setFormStatus(form, `读不到现在的设置：${errorText(error)}`, true);
    }
  }

  async function loadAll() {
    storeState = await readStoreState(storage);
    await Promise.all([
      loadOne(ui.ozon, () => send('ss-erp:direct-ozon-credentials-read'), showOzon),
      loadOne(ui.aliyun, () => storage.get(ALIYUN_KEY), showAliyun),
      loadOne(ui.image, () => send('ss-erp:direct-image-provider-read'), showImageWithProfiles),
      ...(ui.pricing ? [loadOne(ui.pricing, () => readPricing(storage), showPricing)] : []),
      ...(ui.erp ? [loadOne(ui.erp, () => readErpConnectionState(storage), showErp)] : []),
    ]);
    showMissing();
  }

  ui.configExport?.addEventListener('click', async () => {
    try {
      const backup = await exportDirectConfigBackup(storage);
      const stamp = new Date().toISOString().slice(0, 10);
      triggerJsonDownload(`${JSON.stringify(backup, null, 2)}\n`, `ss-erp-direct-config-${stamp}.json`);
      if (missingHint) missingHint.textContent = '已导出直连配置备份到本地 JSON（请妥善保存在本机，勿上传或分享）。';
    } catch (error) {
      if (missingHint) missingHint.textContent = `导出失败：${errorText(error)}`;
    }
  });

  ui.configRestore?.addEventListener('change', async () => {
    const file = ui.configRestore.files?.[0];
    ui.configRestore.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const result = await importDirectConfigBackup(storage, send, text);
      await loadAll();
      if (missingHint) missingHint.textContent = result.message;
    } catch (error) {
      if (missingHint) missingHint.textContent = `导入失败：${errorText(error)}`;
    }
  });

  return Object.freeze({
    async refreshErp() {
      if (ui.erp) await loadOne(ui.erp, () => readErpConnectionState(storage), showErp);
    },
    load: loadAll,
  });
}
