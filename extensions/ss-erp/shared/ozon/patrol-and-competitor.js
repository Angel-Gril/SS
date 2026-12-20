/**
 * Ozon Follow-Sale Patrol & Competitor Shop Scanner (M18).
 * Runs through silent www.ozon.ru tab context (chrome.scripting.executeScript)
 * with SS_ERP_OZON_RISK_CONTROL_GUARD circuit-breaker/step-up protection and
 * folded other-sellers modal parsing to avoid Service Worker 403 WAF blocks.
 */
(function initOzonPatrolAndCompetitor(root) {
  'use strict';

  function getGuard() {
    return root && root.SS_ERP_OZON_RISK_CONTROL_GUARD ? root.SS_ERP_OZON_RISK_CONTROL_GUARD : null;
  }

  async function loadRiskContext() {
    const guard = getGuard();
    if (!guard || !root.chrome?.storage?.local) return { guard, riskState: null, hotConfig: null, customKeywords: undefined };
    const stored = await root.chrome.storage.local.get(['ozonRiskControlState', 'ss-erp:hot-config:v1']).catch(() => ({}));
    const riskState = stored.ozonRiskControlState || null;
    const hotConfig = stored['ss-erp:hot-config:v1'] ? stored['ss-erp:hot-config:v1'].data : null;
    const customKeywords = hotConfig?.ozonRiskControl && Array.isArray(hotConfig.ozonRiskControl.blockKeywords)
      ? hotConfig.ozonRiskControl.blockKeywords
      : undefined;
    return { guard, riskState, hotConfig, customKeywords };
  }

  async function fetchOzonJsonInTabOrSw(tabId, apiUrl) {
    if (tabId && root.chrome?.scripting?.executeScript) {
      try {
        const execRes = await root.chrome.scripting.executeScript({
          target: { tabId },
          world: 'MAIN',
          args: [apiUrl],
          func: async (url) => {
            try {
              const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
              const timer = ctrl ? setTimeout(() => ctrl.abort(), 18000) : null;
              const resp = await fetch(url, {
                credentials: 'include',
                headers: { Accept: 'application/json', 'x-o3-language': 'ru' },
                signal: ctrl ? ctrl.signal : undefined,
              });
              if (timer) clearTimeout(timer);
              const text = await resp.text();
              let json = null;
              try { json = JSON.parse(text); } catch { /* ignore */ }
              return {
                ok: resp.ok && Boolean(json),
                status: resp.status,
                json,
                sample: !resp.ok ? text.slice(0, 400) : '',
                pageTitle: document.title || '',
              };
            } catch (err) {
              return { ok: false, status: 0, error: String(err && err.message || err), sample: '', pageTitle: '' };
            }
          },
        });
        const payload = execRes && execRes[0] ? execRes[0].result : null;
        if (payload) return payload;
      } catch {
        /* fallback to SW fetch below */
      }
    }
    const resp = await fetch(apiUrl, {
      credentials: 'include',
      headers: { Accept: 'application/json', 'x-o3-language': 'ru' },
      signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(18000) : undefined,
    });
    const text = await resp.text();
    let json = null;
    try { json = JSON.parse(text); } catch { /* ignore */ }
    return {
      ok: resp.ok && Boolean(json),
      status: resp.status,
      json,
      sample: !resp.ok ? text.slice(0, 400) : '',
      pageTitle: '',
    };
  }

  async function recordRiskOutcome(ctx, res) {
    const { guard, riskState, hotConfig, customKeywords } = ctx;
    if (!guard) return { circuitOpen: false };
    if (res && res.ok) {
      if (riskState && Number(riskState.recoverAttempts) > 0) {
        const resetState = guard.resetOzonRiskControlRecover(riskState, Date.now());
        await root.chrome.storage.local.set({ ozonRiskControlState: resetState }).catch(() => {});
        await guard.clearOzonRecoveryRules().catch(() => {});
        ctx.riskState = resetState;
      }
      return { circuitOpen: false };
    }
    const sample = [res?.error || '', res?.sample || '', res?.pageTitle || ''].join('\n');
    const signal = typeof guard.detectOzonRiskControlSignal === 'function'
      ? guard.detectOzonRiskControlSignal(sample, customKeywords)
      : { blocked: false };
    const isHttpRisk = res?.status === 403 || res?.status === 429 || /\bHTTP (?:403|429)\b/.test(sample);
    if (signal.blocked || isHttpRisk) {
      const nextState = guard.recordOzonRiskControlHit(ctx.riskState, Date.now());
      ctx.riskState = nextState;
      await root.chrome.storage.local.set({ ozonRiskControlState: nextState }).catch(() => {});
      if (guard.shouldApplyTempUaRecovery(nextState)) {
        await guard.activateTempRecoveryUaRule(nextState.recoverAttempts, hotConfig).catch(() => false);
      }
      if (guard.isOzonRiskCircuitOpen(nextState, Date.now())) {
        return { circuitOpen: true };
      }
    }
    return { circuitOpen: false };
  }

  function extractOffersFromWidgetStates(ws) {
    let sellerCount = 1;
    const prices = [];
    const sellers = [];
    const modalLinks = [];
    for (const [k, raw] of Object.entries(ws || {})) {
      const txt = typeof raw === 'string' ? raw : JSON.stringify(raw || '');
      if (/webOtherOffers|otherSellers|sellerList|otherOffers/i.test(k)) {
        const cntMatch = txt.match(/(?:ещ[её]|други[ех]|предложен\w*|sellersCount["':\s]+)(\d{1,3})/iu);
        if (cntMatch) sellerCount = Math.max(sellerCount, Number(cntMatch[1]) + 1);
        const pm = txt.match(/(\d[\d\s\u00a0]{1,7})\s*₽/gu) || [];
        for (const p of pm) {
          const n = Number(p.replace(/[^\d]/g, ''));
          if (n > 0) prices.push(n);
        }
        const linkMatches = txt.match(/\/(?:modal\/otherOffersFromSellers|product\/[^"'\\]+\/other-offers)[^"'\\]*/gi) || [];
        for (const lnk of linkMatches) {
          if (!modalLinks.includes(lnk)) modalLinks.push(lnk);
        }
        try {
          const obj = typeof raw === 'string' ? JSON.parse(raw) : raw;
          const list = Array.isArray(obj?.sellers) ? obj.sellers : (Array.isArray(obj?.items) ? obj.items : []);
          if (list.length > 0) sellerCount = Math.max(sellerCount, list.length);
          for (const entry of list) {
            const name = String(entry?.name || entry?.sellerName || entry?.seller?.name || '').trim();
            if (name && !sellers.includes(name)) sellers.push(name);
          }
        } catch { /* ignore */ }
      }
      if (/webCurrentSeller|webSeller/i.test(k)) {
        try {
          const obj = typeof raw === 'string' ? JSON.parse(raw) : raw;
          const sname = String(obj?.name || obj?.seller?.name || '').trim();
          if (sname && !sellers.includes(sname)) sellers.push(sname);
        } catch { /* ignore */ }
      }
    }
    return { sellerCount, prices, sellers, modalLinks };
  }

  async function scanFollowPatrolBatch(rawSkus) {
    const skus = (Array.isArray(rawSkus) ? rawSkus : [])
      .map((s) => String(s || '').replace(/[^\d]/g, ''))
      .filter(Boolean)
      .slice(0, 20);
    if (!skus.length) return { ok: false, error: '缺少待巡查 SKU' };

    const ctx = await loadRiskContext();
    if (ctx.guard && typeof ctx.guard.isOzonRiskCircuitOpen === 'function' && ctx.guard.isOzonRiskCircuitOpen(ctx.riskState, Date.now())) {
      return { ok: false, riskCircuitOpen: true, error: 'Ozon 12 小时内已触发风控熔断，请稍后再试' };
    }

    let tabId = null;
    if (typeof root.getOzonPublicTab === 'function') {
      const tab = await root.getOzonPublicTab({ autoCreate: true }).catch(() => null);
      tabId = tab?.id || null;
    }

    const items = [];
    for (const sku of skus) {
      try {
        const apiUrl = `https://www.ozon.ru/api/entrypoint-api.bx/page/json/v2?url=${encodeURIComponent(`/product/${sku}/`)}`;
        const res = await fetchOzonJsonInTabOrSw(tabId, apiUrl);
        const riskOutcome = await recordRiskOutcome(ctx, res);
        if (riskOutcome.circuitOpen) {
          return { ok: false, riskCircuitOpen: true, items, error: 'Ozon 触发 12 小时风控熔断，已自动暂停剩余巡查' };
        }
        if (!res.ok) {
          items.push({ sku, ok: false, error: res.error || `HTTP ${res.status}` });
          continue;
        }
        const ws = res.json && res.json.widgetStates && typeof res.json.widgetStates === 'object' ? res.json.widgetStates : {};
        const parsed = extractOffersFromWidgetStates(ws);

        // If Ozon folded follow-sellers into a modal endpoint, fetch modal once to capture full seller list & prices
        if (parsed.modalLinks.length > 0) {
          const modalUrl = `https://www.ozon.ru/api/entrypoint-api.bx/page/json/v2?url=${encodeURIComponent(parsed.modalLinks[0])}`;
          const modalRes = await fetchOzonJsonInTabOrSw(tabId, modalUrl).catch(() => null);
          if (modalRes && modalRes.ok && modalRes.json?.widgetStates) {
            const modalParsed = extractOffersFromWidgetStates(modalRes.json.widgetStates);
            parsed.sellerCount = Math.max(parsed.sellerCount, modalParsed.sellerCount);
            parsed.prices.push(...modalParsed.prices);
            for (const s of modalParsed.sellers) {
              if (!parsed.sellers.includes(s)) parsed.sellers.push(s);
            }
          }
        }

        items.push({
          sku,
          ok: true,
          sellerCount: parsed.sellerCount,
          minFollowPriceRub: parsed.prices.length ? Math.min(...parsed.prices) : null,
          maxFollowPriceRub: parsed.prices.length ? Math.max(...parsed.prices) : null,
          sellerListText: parsed.sellers.slice(0, 8).join(', '),
        });
      } catch (e) {
        items.push({ sku, ok: false, error: String(e && e.message || e).slice(0, 120) });
      }
    }
    return { ok: true, items };
  }

  async function scanCompetitorShop(rawShopUrl) {
    const shopUrl = String(rawShopUrl || '').trim();
    let pathOnly = '';
    try {
      const u = new URL(shopUrl);
      if (!/ozon\.(ru|kz|by)$/i.test(u.hostname)) throw new Error('仅支持 Ozon 店铺链接');
      pathOnly = `${u.pathname}${u.search}`;
    } catch {
      return { ok: false, error: '竞品店铺链接格式无效' };
    }

    const ctx = await loadRiskContext();
    if (ctx.guard && typeof ctx.guard.isOzonRiskCircuitOpen === 'function' && ctx.guard.isOzonRiskCircuitOpen(ctx.riskState, Date.now())) {
      return { ok: false, riskCircuitOpen: true, error: 'Ozon 12 小时内已触发风控熔断，请稍后再试' };
    }

    let tabId = null;
    if (typeof root.getOzonPublicTab === 'function') {
      const tab = await root.getOzonPublicTab({ autoCreate: true }).catch(() => null);
      tabId = tab?.id || null;
    }

    const apiUrl = `https://www.ozon.ru/api/entrypoint-api.bx/page/json/v2?url=${encodeURIComponent(pathOnly)}`;
    const res = await fetchOzonJsonInTabOrSw(tabId, apiUrl);
    const riskOutcome = await recordRiskOutcome(ctx, res);
    if (riskOutcome.circuitOpen) {
      return { ok: false, riskCircuitOpen: true, error: 'Ozon 触发 12 小时风控熔断，请稍后再试' };
    }
    if (!res.ok) {
      return { ok: false, error: res.error || `抓取店铺失败 HTTP ${res.status}` };
    }

    const ws = res.json && res.json.widgetStates && typeof res.json.widgetStates === 'object' ? res.json.widgetStates : {};
    const prices = [];
    let productCount = 0;
    for (const [k, raw] of Object.entries(ws)) {
      const txt = typeof raw === 'string' ? raw : JSON.stringify(raw || '');
      if (/searchResultsV2|tileGrid/i.test(k)) {
        let parsed = null;
        try { parsed = typeof raw === 'string' ? JSON.parse(raw) : raw; } catch { continue; }
        const tiles = Array.isArray(parsed?.items) ? parsed.items : [];
        productCount = Math.max(productCount, tiles.length);
        for (const tile of tiles) {
          const pm = JSON.stringify(tile?.mainState || tile?.price || '').match(/(\d[\d\s\u00a0]{1,7})\s*₽/u);
          if (pm) {
            const n = Number(pm[1].replace(/[^\d]/g, ''));
            if (n > 0) prices.push(n);
          }
        }
      }
      const totalMatch = txt.match(/"totalFound"\s*:\s*(\d+)/i);
      if (totalMatch) productCount = Math.max(productCount, Number(totalMatch[1]));
    }
    const avgPriceRub = prices.length ? Math.round(prices.reduce((a, b) => a + b, 0) / prices.length) : 0;
    return { ok: true, productCount, avgPriceRub, sampledCount: prices.length };
  }

  function resolveListTools() {
    if (root && root.SS_ERP_OZON_LIST_TOOLS) return root.SS_ERP_OZON_LIST_TOOLS;
    if (typeof require === 'function') {
      try { return require('./list-filter-and-export.js'); } catch { return null; }
    }
    return null;
  }

  // M33：Ozon 店铺/列表分页全量采集（支持 nextPage 游标、SKU 去重、上限保护；遇 429/502/风控熔断立即停下并保留已抓商品）
  async function crawlOzonShopCatalog(rawShopUrl, options = {}) {
    const shopUrl = String(rawShopUrl || '').trim();
    let origin = 'https://www.ozon.ru';
    let currentPath = '';
    try {
      const u = new URL(shopUrl);
      if (!/ozon\.(ru|kz|by)$/i.test(u.hostname)) throw new Error('仅支持 Ozon 店铺或商品列表链接');
      origin = u.origin;
      currentPath = `${u.pathname}${u.search}`;
    } catch {
      return { ok: false, error: 'Ozon 链接格式无效', items: [] };
    }

    const tools = resolveListTools();
    if (!tools || typeof tools.extractShopTilesFromWidgetStates !== 'function') {
      return { ok: false, error: '列表解析模块未加载', items: [] };
    }

    const maxPages = Math.max(1, Math.min(30, Number(options.maxPages) || 15));
    const maxItems = Math.max(1, Math.min(1000, Number(options.maxItems) || 500));
    const customFetcher = typeof options.fetcher === 'function' ? options.fetcher : null;

    let ctx = null;
    let tabId = null;
    if (!customFetcher) {
      ctx = await loadRiskContext();
      if (ctx.guard && typeof ctx.guard.isOzonRiskCircuitOpen === 'function' && ctx.guard.isOzonRiskCircuitOpen(ctx.riskState, Date.now())) {
        return { ok: false, riskCircuitOpen: true, error: 'Ozon 12 小时内已触发风控熔断，请稍后再试', items: [] };
      }
      if (typeof root.getOzonPublicTab === 'function') {
        const tab = await root.getOzonPublicTab({ autoCreate: true }).catch(() => null);
        tabId = tab?.id || null;
      }
    }

    const items = [];
    const seenSkus = new Set();
    const visitedPaths = new Set();
    let pagesCrawled = 0;
    let totalFound = 0;
    let partial = false;
    let stoppedReason = '';

    while (currentPath && pagesCrawled < maxPages && items.length < maxItems) {
      if (visitedPaths.has(currentPath)) break;
      visitedPaths.add(currentPath);

      const apiUrl = `${origin}/api/entrypoint-api.bx/page/json/v2?url=${encodeURIComponent(currentPath)}`;
      const res = customFetcher
        ? await customFetcher(apiUrl)
        : await fetchOzonJsonInTabOrSw(tabId, apiUrl);

      if (ctx) {
        const riskOutcome = await recordRiskOutcome(ctx, res);
        if (riskOutcome.circuitOpen) {
          partial = items.length > 0;
          stoppedReason = 'Ozon 触发风控熔断，已自动停止并保留已抓取商品';
          return {
            ok: items.length > 0,
            partial,
            riskCircuitOpen: true,
            stoppedReason,
            error: items.length ? '' : stoppedReason,
            pagesCrawled,
            totalFound: Math.max(totalFound, items.length),
            items,
          };
        }
      }

      if (!res || !res.ok) {
        const errMsg = (res && (res.error || (res.status ? `HTTP ${res.status}` : ''))) || '抓取失败';
        partial = items.length > 0;
        stoppedReason = errMsg;
        return {
          ok: items.length > 0,
          partial,
          stoppedReason,
          error: items.length ? '' : errMsg,
          pagesCrawled,
          totalFound: Math.max(totalFound, items.length),
          items,
        };
      }

      pagesCrawled += 1;
      const ws = res.json && res.json.widgetStates && typeof res.json.widgetStates === 'object' ? res.json.widgetStates : {};
      const parsed = tools.extractShopTilesFromWidgetStates(ws);
      totalFound = Math.max(totalFound, Number(parsed.totalFound) || 0);

      let addedThisPage = 0;
      for (const item of parsed.items || []) {
        if (!item || !item.sku || seenSkus.has(item.sku)) continue;
        seenSkus.add(item.sku);
        items.push(item);
        addedThisPage += 1;
        if (items.length >= maxItems) break;
      }

      if (!parsed.nextPage || (addedThisPage === 0 && pagesCrawled > 1)) break;
      currentPath = parsed.nextPage.startsWith('http')
        ? (() => { try { const nu = new URL(parsed.nextPage); return `${nu.pathname}${nu.search}`; } catch { return ''; } })()
        : parsed.nextPage;
    }

    return {
      ok: true,
      partial,
      stoppedReason,
      pagesCrawled,
      totalFound: Math.max(totalFound, items.length),
      items,
    };
  }

  const exported = {
    scanFollowPatrolBatch,
    scanCompetitorShop,
    crawlOzonShopCatalog,
    extractOffersFromWidgetStates,
  };

  if (root) root.SS_ERP_OZON_PATROL_AND_COMPETITOR = exported;
  if (typeof module !== 'undefined' && module.exports) module.exports = exported;
})(typeof globalThis !== 'undefined' ? globalThis : self);
