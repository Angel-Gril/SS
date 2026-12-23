// 精铺设置弹窗纯状态回显与店铺选择器渲染器（抽至 shared/ozon/ 为 lanes/jingpu/ 保持体积缓冲）。
import { element } from '../../lanes/jingpu/dom.js';
import { aliyunConfig, isPlanKey } from '../../lanes/jingpu/models.js';
import { computePrice } from '../../lanes/jingpu/pricing.js';
import { activeStoreOf } from '../../lanes/jingpu/stores.js';

export const hostOf = (url) => {
  try {
    return new URL(url).host;
  } catch {
    return String(url || '');
  }
};

export const setFormStatus = (form, line, warn = false) => {
  const node = form?.querySelector?.('[data-status]');
  if (!node) return;
  node.textContent = line;
  node.classList.toggle('is-warn', warn);
};

export function renderStoreSelectors({ ui, storePicker, storeState, fallbackClientId = '' }) {
  const { stores, activeClientId } = storeState;
  storePicker.render({ stores, activeClientId, fallbackClientId });
  if (ui.storeSelect) {
    if (stores.length) {
      ui.storeSelect.replaceChildren(...stores.map((one) => element('option', {
        value: one.clientId, textContent: `${one.label} (${one.clientId})`, selected: one.clientId === activeClientId,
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

export function renderOzonSettings({ ui, storePicker, storeState, credentials }) {
  const active = activeStoreOf(storeState);
  const clientId = String(active?.clientId || credentials?.clientId || '').trim();
  const filled = Boolean(clientId);
  if (clientId) ui.ozon.elements.clientId.value = clientId;
  if (ui.ozon.elements.label) ui.ozon.elements.label.value = active?.label || String(credentials?.label || '');
  if (ui.ozon.elements.erpShopId) ui.ozon.elements.erpShopId.value = active?.erpShopId || '';
  ui.ozon.elements.apiKey.placeholder = filled ? '已保存；编辑此店可留空沿用，新店请填 Key' : '';
  const extra = active?.erpShopId ? `，ERP 店铺 ${active.erpShopId}` : '';
  setFormStatus(ui.ozon, filled ? `当前店铺：${active?.label || 'Ozon'}（Client-Id ${clientId}${extra}）` : '还没填');
  renderStoreSelectors({ ui, storePicker, storeState, fallbackClientId: clientId });
  return filled;
}

export function renderAliyunSettings(form, stored) {
  const config = aliyunConfig(stored);
  for (const name of ['baseUrl', 'visionModel', 'textModel']) {
    if (form.elements[name]) form.elements[name].value = String(stored?.[name] || '');
  }
  if (form.elements.visionEnabled) form.elements.visionEnabled.checked = Boolean(config?.visionEnabled);
  form.elements.apiKey.placeholder = config ? '已保存；不换就留空' : 'sk- 开头';
  if (form.elements.translateApiKey) {
    form.elements.translateApiKey.placeholder = config?.translateApiKey
      ? '已保存专用按量 Key；不换就留空'
      : '留空则沿用主 Key；套餐 Key 自动用生图服务兜底';
  }
  if (!config) {
    setFormStatus(form, '还没填：标题和描述用规则生成；如已配置生图服务则详情图自动兜底汉译俄');
    return false;
  }
  const where = stored.baseUrl ? `，地址 ${hostOf(config.baseUrl)}` : '';
  const visionText = config.visionEnabled ? `，视觉 ${config.visionModel}` : '（视觉默认关闭）';
  const transText = config.translateApiKey ? '，已配专用按量翻译 Key' : '';
  setFormStatus(form, isPlanKey(config.apiKey) && !config.translateApiKey
    ? `已保存（套餐 Key）：文案 ${config.textModel}${visionText}；图片翻译将自动使用生图服务兜底`
    : `已保存：文案 ${config.textModel}${visionText}${transText}${where}`);
  return true;
}

export function renderErpSettings(ui, state) {
  if (!ui.erp) return '';
  if (state?.status === 'paired') {
    const expireDay = state.expiresAt ? `，有效期至 ${state.expiresAt.slice(0, 10)}` : '';
    setFormStatus(ui.erp, `已连接 ${hostOf(state.erpOrigin)}${expireDay}（图床转存与上架同步可用）`);
    if (ui.erpLink) ui.erpLink.textContent = '管理 ERP 连接';
  } else if (state?.status === 'revoked') {
    setFormStatus(ui.erp, `与 ${hostOf(state.erpOrigin)} 的设备连接已失效，点右侧打开 ERP 后一键重连（无需手动复制配对码）`, true);
    if (ui.erpLink) ui.erpLink.textContent = '打开 ERP 一键重连';
  } else {
    setFormStatus(ui.erp, '未连接 ERP：生成图转存与上架同步需先连 ERP，点右侧打开 ERP 后一键连接', true);
    if (ui.erpLink) ui.erpLink.textContent = '打开 ERP 一键连接';
  }
  return state?.connectUrl || '';
}

export function renderImageSettings(form, provider) {
  const filled = Boolean(provider?.baseUrl);
  if (filled) {
    form.elements.baseUrl.value = String(provider.baseUrl);
    form.elements.model.value = String(provider.model || '');
  }
  form.elements.apiKey.placeholder = filled ? '已保存；要改就连 Key 一起重填' : '';
  setFormStatus(form, filled ? `已保存：${hostOf(provider.baseUrl)}，模型 ${provider.model}` : '还没填');
  return filled;
}

export function renderPricingSettings(form, pricing) {
  if (!form) return;
  const setVal = (name, val) => { if (form.elements[name] && val !== undefined) form.elements[name].value = String(val); };
  setVal('mode', pricing.mode || 'multiplier');
  setVal('preferredMode', pricing.preferredMode || 'auto');
  setVal('sellPercent', pricing.sellPercent);
  setVal('oldPricePercent', pricing.oldPricePercent);
  setVal('commissionRate', pricing.commissionRate);
  setVal('targetMarginRate', pricing.targetMarginRate);
  setVal('minProfitCny', pricing.minProfitCny);
  setVal('domesticFeeCny', pricing.domesticFeeCny);
  setVal('otherRate', pricing.otherRate);
  setVal('vatRate', pricing.vatRate ?? 0);
  setVal('frontDiscountRate', pricing.frontDiscountRate);
  const sample = computePrice(20, pricing, { weightG: 300, widthMm: 200, heightMm: 50, depthMm: 250 });
  if (pricing.mode === 'profit_template' && sample?.profitEstimate) {
    const pe = sample.profitEstimate;
    const vatText = pe.vatFeeCny > 0 ? `，含VAT ¥${pe.vatFeeCny.toFixed(2)}` : '';
    setFormStatus(form, `利润模板已生效：进价 ¥20 / 300g → 售价 ¥${sample.price.toFixed(2)} / 原价 ¥${sample.oldPrice.toFixed(2)}（预估毛利 ¥${pe.grossProfitCny.toFixed(2)} / ${pe.grossMarginRate}%，运费约 ¥${pe.crossBorderFeeCny.toFixed(2)}${vatText}）`);
  } else {
    setFormStatus(form, `固定倍率已生效：进价 ¥20 → 售价 ¥${sample.price.toFixed(2)} / 原价 ¥${sample.oldPrice.toFixed(2)}（${pricing.sellPercent}% / ${pricing.oldPricePercent}%）`);
  }
}
