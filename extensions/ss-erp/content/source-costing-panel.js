(function () {
  'use strict';

  var PANEL_ID = 'ss-erp-source-costing-panel';
  var FAB_ID = 'ss-erp-source-costing-fab';
  var PANEL_POSITION_KEY = 'ss-erp:source-costing-panel-position';
  var SourceCosting = window.SS_ERP_SOURCE_COSTING_CORE;
  if (!SourceCosting) return;
  var SOURCE_PLATFORM = SourceCosting.detectSourcePlatform(location.href, location.hostname);
  var state = {
    context: null,
    product: null,
    calculatorStatus: null,
    inputs: {
      cost: 0,
      weightG: 0,
      priceRMB: 0,
      lenCm: 0,
      widCm: 0,
      hgtCm: 0,
      hasBattery: false,
      fxRate: 0.08,
      commissionPct: 12,
      vatPct: 22,
      packingFee: 0,
      customFees: []
    },
    result: null,
    unavailable: [],
    busy: false,
    collecting: false,
    autoComputing: false,
    initializedInputs: false,
    loaded: false,
    opened: false,
    panelTrigger: null,
    productRequestSeq: 0,
    sourcePageKey: '',
    refreshTimer: null,
    lastCostSignature: '',
    lastProductSignature: ''
  };
  if (window.__ssErpSourceCostingPanelLoaded) return;
  window.__ssErpSourceCostingPanelLoaded = true;

  if (!SOURCE_PLATFORM) return;

  renderShell();

  function platformLabel() {
    return SourceCosting.platformLabel(SOURCE_PLATFORM);
  }

  function sendRuntimeMessage(message) {
    return new Promise(function (resolve, reject) {
      try {
        chrome.runtime.sendMessage(message, function (response) {
          if (chrome.runtime.lastError) {
            reject(new Error(chrome.runtime.lastError.message || '扩展后台未响应'));
            return;
          }
          resolve(response || { ok: true });
        });
      } catch (error) {
        reject(error);
      }
    });
  }

  function collectCurrentSourceProduct() {
    return sendRuntimeMessage({ type: 'spb-self-hosted:collect-current-tab' }).catch(function (error) {
      return { ok: false, error: error && error.message ? error.message : String(error) };
    });
  }

  function pickFallbackDomMainImage() {
    try {
      var og = document.querySelector('meta[property="og:image"]');
      if (og && og.content && /^https?:\/\//i.test(og.content)) return og.content;
      var imgs = Array.from(document.querySelectorAll('img') || []);
      var best = '';
      var bestArea = 0;
      for (var i = 0; i < imgs.length && i < 120; i += 1) {
        var el = imgs[i];
        var raw = (el && (el.currentSrc || el.src || el.getAttribute('data-src') || el.getAttribute('data-lazy-src'))) || '';
        if (!raw) continue;
        if (raw.indexOf('//') === 0) raw = 'https:' + raw;
        if (!/^https?:\/\//i.test(raw)) continue;
        if (/(?:avatar|logo|icon|badge|sprite|placeholder|loading)/i.test(raw)) continue;
        var rect = typeof el.getBoundingClientRect === 'function' ? el.getBoundingClientRect() : null;
        var w = Math.max(Number(el.naturalWidth || 0), Number(rect && rect.width || 0));
        var h = Math.max(Number(el.naturalHeight || 0), Number(rect && rect.height || 0));
        if (w < 180 || h < 180) continue;
        var area = w * h;
        if (/(?:cbu01\.alicdn\.com|img\.alicdn\.com|pddpic\.com)/i.test(raw)) area *= 1.5;
        if (area > bestArea) {
          bestArea = area;
          best = raw.replace(/_(?:sum|small|middle|large|\d+x\d+)\.(?:jpe?g|png|webp)$/i, '.jpg');
        }
      }
      return best;
    } catch (_e) {
      return '';
    }
  }

  function resolveEffectiveCalculatorStatus() {
    var base = state.calculatorStatus && typeof state.calculatorStatus === 'object' ? state.calculatorStatus : {};
    if (window.OZON_CALC_DEFAULT_LOGISTICS && typeof window.OZON_CALC_DEFAULT_LOGISTICS.resolveEffectiveSnapshot === 'function') {
      var resolved = window.OZON_CALC_DEFAULT_LOGISTICS.resolveEffectiveSnapshot({
        snapshot: base.snapshot || null,
        logisticsStatus: base.logisticsStatus || null,
        hotConfig: state.hotConfig || null,
      });
      if (resolved && resolved.snapshot) {
        return Object.assign({}, base, {
          snapshot: resolved.snapshot,
          logisticsStatus: resolved.logisticsStatus || base.logisticsStatus || null,
        });
      }
    }
    return base;
  }

  function runOzonMarketRadar() {
    var panel = document.getElementById(PANEL_ID);
    if (!panel) return;
    var btn = panel.querySelector('[data-action="ozon-market-radar"]');
    var card = panel.querySelector('[data-role="radar-card"]');
    var img = (state.product && Array.isArray(state.product.images) && state.product.images[0])
      || (state.product && state.product.mainImage)
      || pickFallbackDomMainImage()
      || '';
    if (!img) {
      if (card) { card.hidden = false; card.textContent = '未找到商品主图，请先点右上角刷新采集后再测雷达。'; }
      return;
    }
    if (btn) { btn.disabled = true; btn.textContent = '雷达扫描中…'; }
    sendRuntimeMessage({
      type: 'ss-erp:source-ozon-market-radar',
      imageUrl: img,
      sourceCostCny: Number(state.inputs.cost || 0),
      fxRate: Number(state.inputs.fxRate || 0.08),
      commissionPct: Number(state.inputs.commissionPct || 15),
    }).then(function (resp) {
      if (!card) return;
      card.hidden = false;
      if (!resp || !resp.ok) {
        card.textContent = 'Ozon 市场雷达探测失败：' + escapeHtml((resp && resp.error) || '请检查 Ozon 网络连通性');
        return;
      }
      var r = resp.radar || {};
      var verdictText = r.verdict === 'RECOMMEND' ? '推荐精铺' : r.verdict === 'SKIP' ? '亏损风险·慎选' : r.verdict === 'CAUTION' ? '利润偏紧·谨慎评估' : '已生成同款搜图页';
      var painList = Array.isArray(resp.painPoints) ? resp.painPoints : [];
      var painHtml = painList.length
        ? '<div style="margin-top:4px;font-size:12px;color:#b45309;">竞品中差评痛点（精铺将自动反向背书）：' + escapeHtml(painList.map(function (p) { return p.zhSummary || p.bucket; }).join('、')) + '</div>'
        : '';
      card.innerHTML = [
        '<div><strong>Ozon 市场容量雷达 · ' + escapeHtml(verdictText) + '</strong></div>',
        r.avgPriceRub
          ? '<div style="margin-top:4px;font-size:12px;">同款采样 ' + Number(r.competitorCount || 0) + ' 款 · 均价 ' + Number(r.avgPriceRub) + ' ₽（≈¥' + Number(r.avgPriceCny || 0) + '）· 区间 ' + Number(r.minPriceRub || 0) + '~' + Number(r.maxPriceRub || 0) + ' ₽ · 预估净利 ¥' + Number(r.estimatedNetProfitCny || 0) + '（' + Number(r.estimatedMarginPct || 0) + '%）</div>'
          : '<div style="margin-top:4px;font-size:12px;">已完成 Ozon 以图搜图上传，点击下方链接直接查看同款竞品：</div>',
        painHtml,
        resp.searchUrl ? '<div style="margin-top:6px;"><a href="' + escapeHtml(resp.searchUrl) + '" target="_blank" rel="noopener noreferrer">在 Ozon 查看站内同款 →</a></div>' : '',
      ].join('');
    }).catch(function (err) {
      if (card) { card.hidden = false; card.textContent = 'Ozon 雷达异常：' + String(err && err.message || err); }
    }).finally(function () {
      if (btn) { btn.disabled = false; btn.textContent = 'Ozon 市场雷达'; }
    });
  }

  function renderShell() {
    if (document.getElementById(PANEL_ID)) return;

    var fab = document.createElement('button');
    fab.id = FAB_ID;
    fab.type = 'button';
    fab.textContent = '货源核价';
    fab.title = 'Ozon 计算器 · ' + platformLabel() + ' 货源核价';
    fab.setAttribute('aria-controls', PANEL_ID);
    fab.setAttribute('aria-expanded', 'false');

    var panel = document.createElement('aside');
    panel.id = PANEL_ID;
    // 与入口同层，窄屏下后插入的面板覆盖入口，避免遮挡核价明细。
    panel.style.zIndex = 'var(--ss-z-top, 2147483000)';
    panel.tabIndex = -1;
    panel.setAttribute('role', 'region');
    panel.setAttribute('aria-label', 'SS ERP 货源核价');
    panel.innerHTML = [
      '<div class="ss-erp-source-head">',
      '  <div class="ss-erp-source-mark">ERP</div>',
      '  <div class="ss-erp-source-title"><strong>SS ERP 货源核价</strong><span data-role="context-title">' + escapeHtml(platformLabel()) + '货源核价 · 读取关联...</span></div>',
      '  <button type="button" class="ss-erp-source-icon-btn" data-action="refresh" aria-label="刷新工作区" title="刷新">↻</button>',
      '  <button type="button" class="ss-erp-source-icon-btn" data-action="close" aria-label="关闭工作区" title="关闭">×</button>',
      '</div>',
      '<div class="ss-erp-source-body">',
      '  <section class="ss-erp-source-section" data-role="ozon-card"></section>',
      '  <section class="ss-erp-source-section" data-role="source-card"></section>',
      '  <div class="ss-erp-source-cost"><span>采购成本</span><strong data-role="cost">--</strong></div>',
      '  <section class="ss-erp-source-section" data-role="input-card"></section>',
      '  <section class="ss-erp-source-section" data-role="result-card"></section>',
      '  <section class="ss-erp-source-section" data-role="radar-card" hidden></section>',
      '  <div class="ss-erp-source-actions">',
      '    <button type="button" class="primary" data-action="run-costing">重新计算</button>',
      '    <button type="button" data-action="ozon-market-radar" title="用当前货源主图一键以图搜 Ozon 同款，评估均价带与毛利空间">Ozon 市场雷达</button>',
      '  </div>',
      '  <div class="ss-erp-source-status" data-role="status" role="status" aria-live="polite" aria-atomic="true"></div>',
      '</div>'
    ].join('');
    renderLoadingContent(panel);

    document.documentElement.appendChild(fab);
    document.documentElement.appendChild(panel);
    restorePanelPosition(panel);
    bindPanelDrag(panel);

    fab.addEventListener('click', function () {
      if (panel.classList.contains('open')) {
        closePanel(panel);
      } else {
        openPanel(panel, { trigger: fab });
      }
    });
    panel.querySelector('[data-action="close"]').addEventListener('click', function () {
      closePanel(panel);
    });
    panel.querySelector('[data-action="refresh"]').addEventListener('click', function () {
      ensureLoaded({ force: true });
    });
    panel.querySelector('[data-action="run-costing"]').addEventListener('click', runCosting);
    panel.querySelector('[data-action="ozon-market-radar"]').addEventListener('click', runOzonMarketRadar);
    panel.addEventListener('keydown', function (event) {
      if (event.key === 'Escape') {
        event.preventDefault();
        closePanel(panel);
        return;
      }
    });
    window.addEventListener('resize', function () {
      if (panel.classList.contains('open')) reclampPanelPosition(panel);
    });
  }

  function setPanelExpanded(expanded) {
    var trigger = document.getElementById(FAB_ID);
    if (trigger) trigger.setAttribute('aria-expanded', expanded ? 'true' : 'false');
  }

  function reclampPanelPosition(panel) {
    if (!panel) return;
    if (window.innerWidth <= 480) {
      panel.style.removeProperty('left');
      panel.style.removeProperty('right');
      panel.style.removeProperty('top');
      return;
    }
    if (!panel.style.left) return;
    var rect = panel.getBoundingClientRect();
    setPanelPosition(panel, rect.left, rect.top);
  }

  function openPanel(panel, options) {
    panel = panel || document.getElementById(PANEL_ID);
    if (!panel) return;
    options = options || {};
    state.panelTrigger = options.trigger || state.panelTrigger;
    restorePanelPosition(panel);
    panel.classList.add('open');
    setPanelExpanded(true);
    reclampPanelPosition(panel);
    state.opened = true;
    if (typeof panel.focus === 'function') panel.focus({ preventScroll: true });
    ensureLoaded();
    startAutoRefresh();
  }

  function closePanel(panel) {
    panel = panel || document.getElementById(PANEL_ID);
    if (!panel) return;
    panel.classList.remove('open');
    setPanelExpanded(false);
    state.opened = false;
    stopAutoRefresh();
    var trigger = state.panelTrigger;
    state.panelTrigger = null;
    if (trigger && typeof trigger.focus === 'function') {
      window.setTimeout(function () { trigger.focus({ preventScroll: true }); }, 0);
    }
  }

  function ensureLoaded(options) {
    options = options || {};
    if (!options.force && state.loaded) {
      refreshProductOnly({ auto: true });
      return;
    }
    state.loaded = true;
    refreshAll();
  }

  function startAutoRefresh() {
    if (state.refreshTimer) return;
    state.refreshTimer = window.setInterval(function () {
      if (!state.opened || costingInputsHaveFocus()) return;
      refreshProductOnly({ auto: true });
    }, 1000);
  }

  function costingInputsHaveFocus() {
    var panel = document.getElementById(PANEL_ID);
    var inputs = panel && panel.querySelector('[data-role="input-card"]');
    var active = document.activeElement;
    return Boolean(inputs && active && active.tagName === 'INPUT' && typeof inputs.contains === 'function'
      && inputs.contains(active));
  }

  function stopAutoRefresh() {
    if (!state.refreshTimer) return;
    window.clearInterval(state.refreshTimer);
    state.refreshTimer = null;
  }

  function restorePanelPosition(panel) {
    if (!panel || typeof chrome === 'undefined' || !chrome.storage || !chrome.storage.local) return;
    chrome.storage.local.get([PANEL_POSITION_KEY], function (result) {
      var position = result && result[PANEL_POSITION_KEY];
      if (!position || typeof position !== 'object') return;
      var left = Number(position.left);
      var top = Number(position.top);
      if (!Number.isFinite(left) || !Number.isFinite(top)) return;
      setPanelPosition(panel, left, top);
    });
  }

  function bindPanelDrag(panel) {
    var header = panel && panel.querySelector('.ss-erp-source-head');
    if (!header) return;
    var drag = null;
    header.addEventListener('pointerdown', function (event) {
      if (event.button !== 0
        || (event.target && event.target.closest && event.target.closest('button'))) return;
      var rect = panel.getBoundingClientRect();
      drag = {
        startX: event.clientX,
        startY: event.clientY,
        left: rect.left,
        top: rect.top
      };
      panel.classList.add('dragging');
      if (header.setPointerCapture) header.setPointerCapture(event.pointerId);
      event.preventDefault();
    });
    header.addEventListener('pointermove', function (event) {
      if (!drag) return;
      setPanelPosition(panel, drag.left + event.clientX - drag.startX, drag.top + event.clientY - drag.startY);
    });
    header.addEventListener('pointerup', function (event) {
      if (!drag) return;
      drag = null;
      panel.classList.remove('dragging');
      try { header.releasePointerCapture(event.pointerId); } catch {}
      persistPanelPosition(panel);
    });
    header.addEventListener('pointercancel', function () {
      drag = null;
      panel.classList.remove('dragging');
      persistPanelPosition(panel);
    });
  }

  function setPanelPosition(panel, left, top) {
    var rect = panel.getBoundingClientRect();
    var width = rect.width || 356;
    var height = Math.min(rect.height || 520, window.innerHeight - 24);
    var nextLeft = Math.max(8, Math.min(window.innerWidth - width - 8, left));
    var nextTop = Math.max(8, Math.min(window.innerHeight - height - 8, top));
    panel.style.left = Math.round(nextLeft) + 'px';
    panel.style.top = Math.round(nextTop) + 'px';
    panel.style.right = 'auto';
  }

  function persistPanelPosition(panel) {
    if (!panel || typeof chrome === 'undefined' || !chrome.storage || !chrome.storage.local) return;
    var rect = panel.getBoundingClientRect();
    chrome.storage.local.set({
      [PANEL_POSITION_KEY]: {
        left: Math.round(rect.left),
        top: Math.round(rect.top)
      }
    });
  }

  function currentSourcePageKey() {
    try {
      var url = new URL(location.href);
      url.hash = '';
      return url.href;
    } catch {
      return String(location.href || '');
    }
  }

  function resetSourceProductForPage(pageKey) {
    state.sourcePageKey = pageKey;
    state.product = null;
    state.lastProductSignature = '';
    state.lastCostSignature = '';
    state.initializedInputs = false;
    state.result = null;
    state.unavailable = [];
    state.inputs.cost = 0;
    state.inputs.weightG = 0;
    state.inputs.lenCm = 0;
    state.inputs.widCm = 0;
    state.inputs.hgtCm = 0;
  }

  async function refreshAll() {
    setStatus('读取 Ozon 关联和当前 ' + platformLabel() + ' 成本...', '');
    await Promise.all([refreshContext(), refreshCalculatorStatus(), refreshProductOnly()]);
    hydrateInputs();
    renderContent();
    tryAutoCosting();
  }

  async function refreshContext() {
    try {
      var response = await sendRuntimeMessage({ type: 'ss-erp:source-candidate-context-get' });
      state.context = response && response.ok ? response.context : null;
    } catch {
      state.context = null;
    }
  }

  async function refreshCalculatorStatus() {
    try {
      var response = await sendRuntimeMessage({ type: 'ozon-calculator:status' });
      state.calculatorStatus = response && response.ok ? response : null;
    } catch {
      state.calculatorStatus = null;
    }
  }

  async function refreshProductOnly(options) {
    options = options || {};
    var requestPageKey = currentSourcePageKey();
    if (state.sourcePageKey && requestPageKey !== state.sourcePageKey) {
      resetSourceProductForPage(requestPageKey);
      renderContent();
    } else if (!state.sourcePageKey) {
      state.sourcePageKey = requestPageKey;
    }
    if ((!options.force && state.busy) || state.collecting) return;
    var requestSeq = ++state.productRequestSeq;
    state.collecting = true;
    try {
      var response = await collectCurrentSourceProduct();
      if (requestSeq !== state.productRequestSeq || requestPageKey !== currentSourcePageKey()) return;
      if (response && response.ok) {
        var nextProduct = response.data || null;
        var nextSignature = buildProductSignature(nextProduct);
        var changed = nextSignature !== state.lastProductSignature;
        state.product = nextProduct;
        state.lastProductSignature = nextSignature;
        if (changed) state.result = null;
        if (changed || options.force) {
          hydrateInputs();
          renderContent();
        }
        if (changed && !options.skipAuto) tryAutoCosting();
        return;
      }
      resetSourceProductForPage(requestPageKey);
      renderContent();
      setStatus((response && response.error) || '读取当前 ' + platformLabel() + ' 商品失败', 'fail');
    } finally {
      if (requestSeq === state.productRequestSeq) {
        state.collecting = false;
        if (!state.product) renderContent();
      }
    }
  }

  function buildProductSignature(product) {
    return SourceCosting.buildProductSignature(product) + '|' + SourceCosting.supplierText(product);
  }

  function renderContent() {
    var panel = document.getElementById(PANEL_ID);
    if (!panel) return;
    if (!state.product && state.collecting) {
      renderLoadingContent(panel);
      return;
    }

    var ozon = state.context && state.context.ozon || null;
    var product = state.product || {};
    var titleNode = panel.querySelector('[data-role="context-title"]');
    var ozonCard = panel.querySelector('[data-role="ozon-card"]');
    var sourceCard = panel.querySelector('[data-role="source-card"]');
    var inputCard = panel.querySelector('[data-role="input-card"]');
    var resultCard = panel.querySelector('[data-role="result-card"]');
    var costNode = panel.querySelector('[data-role="cost"]');
    var runButton = panel.querySelector('[data-action="run-costing"]');
    var cost = Number(product.totalCostCny || product.priceCny || product.price) || 0;
    if (titleNode) {
      titleNode.textContent = ozon && (ozon.productId || ozon.title)
          ? (platformLabel() + '货源核价 · 关联 Ozon ' + (ozon.productId || String(ozon.title).slice(0, 18)))
          : (platformLabel() + '货源核价 · 未关联 Ozon 商品');
    }

    ozonCard.innerHTML = ozon ? [
      '<h3>Ozon 商品</h3>',
      '<div class="ss-erp-source-row"><span>SKU</span><b>' + escapeHtml(ozon.productId || '-') + '</b></div>',
      '<div class="ss-erp-source-row"><span>Ozon售价</span><b>' + formatOzonPrice(ozon) + '</b></div>',
      '<div class="ss-erp-source-row"><span>重量</span><b>' + (Number(ozon.weightG) > 0 ? formatMoney(ozon.weightG) + ' g' : '-') + '</b></div>',
      '<div class="ss-erp-source-muted">' + escapeHtml(ozon.title || ozon.url || '') + '</div>'
    ].join('') : '<div class="ss-erp-source-muted">未关联 Ozon 商品（可手动填售价/重量试算，或先在 Ozon 页点“核价找货源”）。</div>';

    var risk = ozon && ozon.title && state.product
      && (state.result ? state.result.quantityRisk : SourceCosting.analyzeProductRisk(ozon, product));
    sourceCard.innerHTML = [
      '<h3>当前 ' + escapeHtml(platformLabel()) + ' 货源</h3>',
      '<div class="ss-erp-source-row"><span>单价</span><b>¥ ' + formatMoney(product.priceCny || product.price) + '</b></div>',
      '<div class="ss-erp-source-row"><span>运费</span><b>¥ ' + formatMoney(product.shippingCny) + '</b></div>',
      '<div class="ss-erp-source-row"><span>SKU</span><b>' + escapeHtml((product.selectedSku && (product.selectedSku.specText || product.selectedSku.name || product.selectedSku.skuId)) || product.sku || product.productId || '-') + '</b></div>',
      '<div class="ss-erp-source-muted">' + escapeHtml(product.title || document.title || '') + '</div>',
      risk && risk.needsReview
        ? '<div role="alert" style="margin-top:6px;padding:7px 9px;border:1px solid #facc15;border-radius:6px;background:#fef9c3;color:#854d0e"><b>请核对件数和规格</b><br>' + escapeHtml(risk.reason) + '</div>'
        : ''
    ].join('');
    if (costNode) costNode.textContent = cost > 0 ? ('¥ ' + formatMoney(cost)) : '--';
    if (inputCard) inputCard.innerHTML = buildInputCardHtml();
    if (resultCard) resultCard.innerHTML = buildResultCardHtml();
    bindInputEvents(inputCard);
    if (runButton) runButton.disabled = state.busy;
  }

  function renderLoadingContent(panel) {
    if (!panel) return;
    var ozonCard = panel.querySelector('[data-role="ozon-card"]');
    var sourceCard = panel.querySelector('[data-role="source-card"]');
    var inputCard = panel.querySelector('[data-role="input-card"]');
    var resultCard = panel.querySelector('[data-role="result-card"]');
    var costNode = panel.querySelector('[data-role="cost"]');
    var runButton = panel.querySelector('[data-action="run-costing"]');

    if (ozonCard) {
      ozonCard.innerHTML = '<div class="ss-erp-source-loading"><b>读取 Ozon 关联</b><span>如果从 Ozon 商品页进入核价，这里会显示关联 SKU 和售价。</span></div>';
    }
    if (sourceCard) {
      sourceCard.innerHTML = '<div class="ss-erp-source-loading"><b>读取当前 ' + escapeHtml(platformLabel()) + ' 商品</b><span>正在读取标题、SKU、价格和运费。</span></div>';
    }
    if (inputCard) {
      inputCard.innerHTML = '<div class="ss-erp-source-loading compact"><b>核价输入准备中</b><span>读取完成后可调整重量、尺寸、汇率和佣金。</span></div>';
    }
    if (resultCard) {
      resultCard.innerHTML = '<div class="ss-erp-source-loading compact"><b>等待计算</b><span>读取成本后会自动尝试核价。</span></div>';
    }
    if (costNode) costNode.textContent = '--';
    if (runButton) runButton.disabled = true;
  }

  function hydrateInputs() {
    var status = state.calculatorStatus || {};
    var snapshot = status.snapshot || {};
    var formState = snapshot.formState || {};
    var ozon = state.context && state.context.ozon || {};
    var product = state.product || {};
    var cost = Number(product.totalCostCny || product.priceCny || product.price) || 0;
    var costSignature = [
      product.productId || product.sourceProductId || '',
      product.selectedSku && (product.selectedSku.skuId || product.selectedSku.name || product.selectedSku.specText) || product.sku || '',
      cost
    ].join('|');

    if (!state.initializedInputs) {
      state.inputs.fxRate = SourceCosting.toNumber(formState.fxRate, SourceCosting.getFxRateFromStatus(status, state.inputs.fxRate || 0.08));
      state.inputs.commissionPct = SourceCosting.toNumber(formState.commissionPct, state.inputs.commissionPct || 12);
      state.inputs.packingFee = SourceCosting.toNumber(formState.packingFee, state.inputs.packingFee || 0);
    }

    if (cost > 0 && costSignature !== state.lastCostSignature) {
      state.inputs.cost = cost;
      state.lastCostSignature = costSignature;
      state.result = null;
    }

    if (!state.initializedInputs) {
      state.inputs.priceRMB = readOzonPriceCny(ozon, state.inputs.fxRate);
      state.inputs.weightG = Number(ozon.weightG || product.grossWeightGrams || product.weightG) || 0;
      state.inputs.lenCm = SourceCosting.mmToCm(product.lengthMm);
      state.inputs.widCm = SourceCosting.mmToCm(product.widthMm);
      state.inputs.hgtCm = SourceCosting.mmToCm(product.heightMm);
      state.initializedInputs = true;
    }
  }

  function buildInputCardHtml() {
    return [
      '<h3>核价输入</h3>',
      '<div class="ss-erp-source-input-grid">',
      buildInput('Ozon售价', 'priceRMB', state.inputs.priceRMB, '¥'),
      buildInput('采购成本', 'cost', state.inputs.cost, '¥'),
      buildInput('重量', 'weightG', state.inputs.weightG, 'g'),
      buildInput('汇率', 'fxRate', state.inputs.fxRate, 'RUB¥'),
      buildInput('佣金率', 'commissionPct', state.inputs.commissionPct, '%'),
      buildInput('包装费', 'packingFee', state.inputs.packingFee, '¥'),
      buildInput('长', 'lenCm', state.inputs.lenCm, 'cm'),
      buildInput('宽', 'widCm', state.inputs.widCm, 'cm'),
      buildInput('高', 'hgtCm', state.inputs.hgtCm, 'cm'),
      '</div>',
      '<label class="ss-erp-source-check"><input type="checkbox" data-field="hasBattery"' + (state.inputs.hasBattery ? ' checked' : '') + '> 含电池</label>',
      '<div role="group" aria-label="VAT 税率" class="ss-erp-source-actions" style="margin-top:6px;grid-template-columns:auto repeat(3,1fr);align-items:center">',
      '<b>VAT</b>',
      [0, 5, 22].map(function (pct) {
        var selected = state.inputs.vatPct === pct;
        return '<button type="button" data-vat-pct="' + pct + '" aria-pressed="' + selected + '" class="' + (selected ? 'primary' : '') + '"' + (state.busy ? ' disabled' : '') + '>' + pct + '%</button>';
      }).join(''),
      '</div>'
    ].join('');
  }

  function buildInput(label, field, value, suffix) {
    return [
      '<label class="ss-erp-source-input">',
      '  <span>' + escapeHtml(label) + '<em>' + escapeHtml(suffix) + '</em></span>',
      '  <input type="number" step="0.01" data-field="' + escapeHtml(field) + '" value="' + escapeHtml(formatInputValue(value)) + '">',
      '</label>'
    ].join('');
  }

  function bindInputEvents(inputCard) {
    if (!inputCard) return;
    inputCard.querySelectorAll('input[data-field]').forEach(function (input) {
      input.addEventListener('input', function () {
        syncInputsFromDom(inputCard);
        state.result = null;
      });
    });
    inputCard.querySelectorAll('button[data-vat-pct]').forEach(function (button) {
      button.addEventListener('click', function () {
        var rate = Number(button.getAttribute('data-vat-pct'));
        if (![0, 5, 22].includes(rate)) return;
        syncInputsFromDom(inputCard);
        state.inputs.vatPct = rate;
        try {
          computeCosting();
          setStatus('已按 ' + state.inputs.vatPct + '% VAT 重新计算。', 'ok');
        } catch (error) {
          setStatus(error.message, 'fail');
        }
        renderContent();
        inputCard.querySelector('[data-vat-pct="' + state.inputs.vatPct + '"]').focus({ preventScroll: true });
      });
    });
  }

  function syncInputsFromDom(inputCard) {
    if (!inputCard) return;
    inputCard.querySelectorAll('input[data-field]').forEach(function (input) {
      var field = input.getAttribute('data-field');
      if (!field) return;
      if (input.type === 'checkbox') {
        state.inputs[field] = Boolean(input.checked);
        return;
      }
      state.inputs[field] = SourceCosting.toNumber(input.value, 0);
    });
  }

  async function runCosting() {
    if (state.busy) return;
    var panel = document.getElementById(PANEL_ID);
    syncInputsFromDom(panel && panel.querySelector('[data-role="input-card"]'));
    var hasManualPrice = Number(state.inputs.priceRMB) > 0;
    if ((!state.context || !state.context.ozon) && !hasManualPrice) {
      setStatus('请先填写 Ozon 售价，或从 Ozon 商品页点击“核价找货源”。', 'fail');
      return;
    }
    state.busy = true;
    renderContent();
    setStatus('读取当前 SKU 并重新计算...', '');
    try {
      await refreshCalculatorStatus();
      await refreshProductOnly({ force: true, skipAuto: true });
      panel = document.getElementById(PANEL_ID);
      syncInputsFromDom(panel && panel.querySelector('[data-role="input-card"]'));
      hydrateInputs();
      computeCosting();
      renderContent();
      setStatus('已按当前 ' + platformLabel() + ' 成本重新计算。', 'ok');
    } catch (error) {
      state.result = null;
      renderContent();
      setStatus(error && error.message ? error.message : String(error), 'fail');
    } finally {
      state.busy = false;
      renderContent();
    }
  }

  async function tryAutoCosting() {
    if (state.autoComputing || state.busy) return;
    if (!state.context || !state.context.ozon || !state.product) return;
    var cost = Number(state.product.totalCostCny || state.product.priceCny || state.product.price) || 0;
    if (!(cost > 0)) return;

    state.autoComputing = true;
    try {
      if (!state.calculatorStatus) await refreshCalculatorStatus();
      var effectiveStatus = resolveEffectiveCalculatorStatus();
      var snapshot = effectiveStatus.snapshot || {};
      var selectedServiceIds = snapshot.userConfig && Array.isArray(snapshot.userConfig.selectedServiceIds)
        ? snapshot.userConfig.selectedServiceIds
        : [];
      if (!selectedServiceIds.length) {
        setStatus('未同步 Ozon 物流配置，无法正式核价。', 'fail');
        return;
      }
      hydrateInputs();
      computeCosting();
      renderContent();
      setStatus('已随当前 ' + platformLabel() + ' SKU 自动刷新核价。', 'ok');
    } catch (error) {
      state.result = null;
      renderContent();
      setStatus(error && error.message ? error.message : String(error), 'fail');
    } finally {
      state.autoComputing = false;
    }
  }

  function computeCosting() {
    try {
      var computed = SourceCosting.computeCosting({
        status: resolveEffectiveCalculatorStatus(),
        inputs: state.inputs,
        ozon: state.context && state.context.ozon || {},
        product: state.product,
        sourcePlatform: SOURCE_PLATFORM,
        ruleEngine: window.OZON_CALC_RULE_ENGINE,
        profitEngine: window.OZON_CALC_PROFIT_ENGINE,
        commissionRates: window.OZON_CALC_COMMISSION_RATES
      });
      state.result = computed.result;
      state.unavailable = computed.unavailable;
    } catch (error) {
      state.result = null;
      state.unavailable = error && error.unavailable || [];
      throw error;
    }
  }

  function buildResultCardHtml() {
    if (!state.result || !state.result.best) {
      var unavailable = state.unavailable && state.unavailable.length ? ('<div class="ss-erp-source-muted">未命中原因：' + escapeHtml(state.unavailable[0].reason) + '</div>') : '';
      return '<h3>核价结果</h3><div class="ss-erp-source-muted">填写/确认售价、成本、重量后点击“重新计算”。</div>' + unavailable;
    }
    var best = state.result.best;
    var vat = state.result.vatComparison;
    var tone = vat.profitAfterVatCny >= 0 ? 'ok' : 'fail';
    return [
      '<h3>核价结果</h3>',
      '<div class="ss-erp-source-profit ' + tone + '">',
      '  <span>含税净利（VAT ' + state.result.vatPct + '%）</span><strong>¥ ' + formatMoney(vat.profitAfterVatCny) + '</strong><em>税后毛利率 ' + formatMoney(vat.marginAfterVatPct) + '%</em>',
      '</div>',
      '<div class="ss-erp-source-row"><span>税前利润</span><b>¥ ' + formatMoney(vat.profitBeforeVatCny) + ' / ' + formatMoney(vat.marginBeforeVatPct) + '%</b></div>',
      '<div class="ss-erp-source-row"><span>VAT 税额</span><b>¥ ' + formatMoney(vat.vatAmountCny) + '</b></div>',
      '<div class="ss-erp-source-row"><span>保原利润建议价</span><b>' + (vat.keepProfitAmountSellCny == null ? '--' : '¥ ' + formatMoney(vat.keepProfitAmountSellCny)) + '</b></div>',
      '<div class="ss-erp-source-row"><span>命中物流</span><b>' + escapeHtml(best.displayName || best.serviceId || '-') + '</b></div>',
      '<div class="ss-erp-source-row"><span>物流运费</span><b>¥ ' + formatMoney(best.shippingCost) + '</b></div>',
      '<div class="ss-erp-source-row"><span>平台佣金</span><b>¥ ' + formatMoney(best.commissionFee) + ' / ' + formatMoney(best.commissionPct) + '%</b></div>',
      '<div class="ss-erp-source-row"><span>税前总成本</span><b>¥ ' + formatMoney(best.totalCost) + '</b></div>',
      '<div class="ss-erp-source-muted">' + escapeHtml(best.summary || best.reason || '') + '</div>'
    ].join('');
  }

  function setStatus(message, type) {
    var node = document.querySelector('#' + PANEL_ID + ' [data-role="status"]');
    if (!node) return;
    node.textContent = message || '';
    node.className = 'ss-erp-source-status' + (type ? ' ' + type : '');
  }

  function formatMoney(value) {
    return SourceCosting.formatMoney(value);
  }

  function formatInputValue(value) {
    return SourceCosting.formatInputValue(value);
  }

  function readOzonPriceCny(ozon, fxRate) {
    return SourceCosting.readOzonPriceCny(
      ozon,
      fxRate,
      state.calculatorStatus && state.calculatorStatus.fxSnapshot,
      window.OZON_CALC_FX_RATES
    );
  }

  function formatOzonPrice(ozon) {
    return SourceCosting.formatOzonPrice(ozon);
  }

  function escapeHtml(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }
}());
