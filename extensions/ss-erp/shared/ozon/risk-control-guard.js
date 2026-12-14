(function (root) {
  'use strict';

  var OZON_LOCALIZED_CSP_RULE_ID = 9001;
  var OZON_TEMP_UA_RECOVERY_RULE_ID = 9002;
  var OZON_RISK_WINDOW_MS = 12 * 60 * 60 * 1000;
  var OZON_RISK_CIRCUIT_MAX_HITS = 15;
  var DEFAULT_CSP_REGEX = '^https?://([^/]*\\.)?ozon\\.(ru|kz|by)/';
  var DEFAULT_RECOVERY_UAS = [
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36',
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/133.0.0.0 Safari/537.36',
  ];

  function buildPerturbedUserAgentProfile(baseUa, attemptSeed) {
    var ua = String(baseUa || (typeof navigator !== 'undefined' && navigator.userAgent) || DEFAULT_RECOVERY_UAS[0]);
    var seed = Math.abs(Number(attemptSeed) || 1);
    var m = ua.match(/Chrome\/(\d+)\.0\.(\d+)\.(\d+)/i);
    var major = m ? Math.max(120, Number(m[1]) - (seed % 3)) : 134;
    var perturbedUa = m
      ? ua.replace(/Chrome\/\d+\.0\.\d+\.\d+/i, 'Chrome/' + major + '.0.0.0')
      : DEFAULT_RECOVERY_UAS[seed % DEFAULT_RECOVERY_UAS.length];
    var isMac = /Macintosh|Mac OS X/i.test(perturbedUa);
    var isLinux = /Linux/i.test(perturbedUa) && !/Android/i.test(perturbedUa);
    var platform = isMac ? '"macOS"' : isLinux ? '"Linux"' : '"Windows"';
    var secChUa = '"Chromium";v="' + major + '", "Google Chrome";v="' + major + '", "Not-A.Brand";v="99"';
    return {
      userAgent: perturbedUa,
      secChUa: secChUa,
      secChUaMobile: '?0',
      secChUaPlatform: platform,
    };
  }

  function pruneRiskHits(hits, nowMs) {
    var cutoff = (Number(nowMs) || Date.now()) - OZON_RISK_WINDOW_MS;
    if (!Array.isArray(hits)) return [];
    return hits.filter(function (ts) { return Number(ts) >= cutoff; });
  }

  function recordOzonRiskControlHit(prevState, nowMs) {
    var now = Number(nowMs) || Date.now();
    var state = prevState && typeof prevState === 'object' ? prevState : {};
    var hits = pruneRiskHits(state.hits, now);
    hits.push(now);
    return {
      hits: hits,
      recoverAttempts: (Number(state.recoverAttempts) || 0) + 1,
      lastHitAt: now,
    };
  }

  function resetOzonRiskControlRecover(prevState, nowMs) {
    var now = Number(nowMs) || Date.now();
    var state = prevState && typeof prevState === 'object' ? prevState : {};
    return {
      hits: pruneRiskHits(state.hits, now),
      recoverAttempts: 0,
      lastHitAt: state.lastHitAt || 0,
    };
  }

  function shouldApplyTempUaRecovery(state) {
    return Boolean(state && Number(state.recoverAttempts) >= 2);
  }

  function isOzonRiskCircuitOpen(state, nowMs) {
    if (!state || typeof state !== 'object') return false;
    return pruneRiskHits(state.hits, nowMs).length >= OZON_RISK_CIRCUIT_MAX_HITS;
  }

  function buildOzonLocalizedCspRule(urlRegex) {
    return {
      id: OZON_LOCALIZED_CSP_RULE_ID,
      priority: 1,
      action: {
        type: 'modifyHeaders',
        responseHeaders: [
          { header: 'content-security-policy', operation: 'remove' },
        ],
      },
      condition: {
        regexFilter: String(urlRegex || DEFAULT_CSP_REGEX),
        resourceTypes: ['main_frame'],
      },
    };
  }

  function buildOzonTempRecoveryUaRule(userAgentOrProfile, secChUaPlatform, urlRegex) {
    var profile = userAgentOrProfile && typeof userAgentOrProfile === 'object'
      ? userAgentOrProfile
      : buildPerturbedUserAgentProfile(userAgentOrProfile || DEFAULT_RECOVERY_UAS[0], 1);
    var platform = String(secChUaPlatform || profile.secChUaPlatform || '"Windows"');
    return {
      id: OZON_TEMP_UA_RECOVERY_RULE_ID,
      priority: 2,
      action: {
        type: 'modifyHeaders',
        requestHeaders: [
          { header: 'User-Agent', operation: 'set', value: String(profile.userAgent) },
          { header: 'sec-ch-ua', operation: 'set', value: String(profile.secChUa) },
          { header: 'sec-ch-ua-mobile', operation: 'set', value: String(profile.secChUaMobile || '?0') },
          { header: 'sec-ch-ua-platform', operation: 'set', value: platform },
        ],
      },
      condition: {
        regexFilter: String(urlRegex || DEFAULT_CSP_REGEX),
        resourceTypes: ['main_frame', 'xmlhttprequest'],
      },
    };
  }

  function detectOzonRiskControlSignal(textOrHtml, customKeywords) {
    var s = String(textOrHtml || '');
    if (Array.isArray(customKeywords) && customKeywords.length) {
      for (var i = 0; i < customKeywords.length; i++) {
        var kw = String(customKeywords[i] || '').trim();
        if (kw && s.toLowerCase().indexOf(kw.toLowerCase()) >= 0) {
          return { blocked: true, reason: 'ozon_waf_keyword:' + kw };
        }
      }
    }
    if (/fab_nmk_|请关闭VPN|Доступ ограничен|Access restricted|antibot/i.test(s)) {
      return { blocked: true, reason: 'ozon_waf_fab_nmk' };
    }
    if (/captcha|подтвердите, что вы не робот/i.test(s)) {
      return { blocked: true, reason: 'ozon_captcha' };
    }
    return { blocked: false, reason: '' };
  }

  function applyLocalizedOzonCspRule(hotConfig, dnr) {
    var api = dnr || (typeof chrome !== 'undefined' && chrome.declarativeNetRequest);
    if (!api || typeof api.updateDynamicRules !== 'function') return Promise.resolve(false);
    var cspCfg = hotConfig && hotConfig.ozonLocalizedCsp ? hotConfig.ozonLocalizedCsp : { enabled: true };
    if (cspCfg.enabled === false) {
      return Promise.resolve(api.updateDynamicRules({ removeRuleIds: [OZON_LOCALIZED_CSP_RULE_ID] })).then(function () { return false; }).catch(function () { return false; });
    }
    var rule = buildOzonLocalizedCspRule(cspCfg.urlRegex);
    return Promise.resolve(api.updateDynamicRules({
      removeRuleIds: [OZON_LOCALIZED_CSP_RULE_ID],
      addRules: [rule],
    })).then(function () { return true; }).catch(function () { return false; });
  }

  function activateTempRecoveryUaRule(attemptIndex, hotConfig, dnr) {
    var api = dnr || (typeof chrome !== 'undefined' && chrome.declarativeNetRequest);
    if (!api || typeof api.updateDynamicRules !== 'function') return Promise.resolve(false);
    var netCfg = hotConfig && hotConfig.networkAndCsp ? hotConfig.networkAndCsp : {};
    var riskCfg = hotConfig && hotConfig.ozonRiskControl ? hotConfig.ozonRiskControl : {};
    var baseUa = (typeof navigator !== 'undefined' && navigator.userAgent)
      || (Array.isArray(netCfg.tempUserAgents) && netCfg.tempUserAgents[0])
      || DEFAULT_RECOVERY_UAS[0];
    var profile = buildPerturbedUserAgentProfile(baseUa, attemptIndex);
    var cspRegex = (netCfg.localizedCspUrlRegex) || (hotConfig && hotConfig.ozonLocalizedCsp && hotConfig.ozonLocalizedCsp.urlRegex);
    var rule = buildOzonTempRecoveryUaRule(profile, netCfg.secChUaPlatform || riskCfg.secChUaPlatform, cspRegex);
    return Promise.resolve(api.updateDynamicRules({
      removeRuleIds: [OZON_TEMP_UA_RECOVERY_RULE_ID],
      addRules: [rule],
    })).then(function () { return true; }).catch(function () { return false; });
  }

  function clearOzonRecoveryRules(dnr) {
    var api = dnr || (typeof chrome !== 'undefined' && chrome.declarativeNetRequest);
    if (!api || typeof api.updateDynamicRules !== 'function') return Promise.resolve();
    return Promise.resolve(api.updateDynamicRules({
      removeRuleIds: [OZON_TEMP_UA_RECOVERY_RULE_ID],
    })).catch(function () {});
  }

  var api = {
    OZON_LOCALIZED_CSP_RULE_ID: OZON_LOCALIZED_CSP_RULE_ID,
    OZON_TEMP_UA_RECOVERY_RULE_ID: OZON_TEMP_UA_RECOVERY_RULE_ID,
    OZON_RISK_WINDOW_MS: OZON_RISK_WINDOW_MS,
    OZON_RISK_CIRCUIT_MAX_HITS: OZON_RISK_CIRCUIT_MAX_HITS,
    buildPerturbedUserAgentProfile: buildPerturbedUserAgentProfile,
    recordOzonRiskControlHit: recordOzonRiskControlHit,
    resetOzonRiskControlRecover: resetOzonRiskControlRecover,
    shouldApplyTempUaRecovery: shouldApplyTempUaRecovery,
    isOzonRiskCircuitOpen: isOzonRiskCircuitOpen,
    buildOzonLocalizedCspRule: buildOzonLocalizedCspRule,
    buildOzonTempRecoveryUaRule: buildOzonTempRecoveryUaRule,
    detectOzonRiskControlSignal: detectOzonRiskControlSignal,
    applyLocalizedOzonCspRule: applyLocalizedOzonCspRule,
    activateTempRecoveryUaRule: activateTempRecoveryUaRule,
    clearOzonRecoveryRules: clearOzonRecoveryRules,
  };

  if (root) root.SS_ERP_OZON_RISK_CONTROL_GUARD = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : (typeof self !== 'undefined' ? self : this));
