(function (root) {
  'use strict';

  var OZON_LOCALIZED_CSP_RULE_ID = 9001;
  var OZON_TEMP_UA_RECOVERY_RULE_ID = 9002;
  var DEFAULT_CSP_REGEX = '^https?://([^/]*\\.)?ozon\\.(ru|kz|by)/';
  var DEFAULT_RECOVERY_UAS = [
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36',
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/133.0.0.0 Safari/537.36',
  ];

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

  function buildOzonTempRecoveryUaRule(userAgent, secChUaPlatform, urlRegex) {
    var ua = String(userAgent || DEFAULT_RECOVERY_UAS[0]);
    var platform = String(secChUaPlatform || '"Windows"');
    return {
      id: OZON_TEMP_UA_RECOVERY_RULE_ID,
      priority: 2,
      action: {
        type: 'modifyHeaders',
        requestHeaders: [
          { header: 'User-Agent', operation: 'set', value: ua },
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
    var riskCfg = hotConfig && hotConfig.ozonRiskControl ? hotConfig.ozonRiskControl : {};
    var pool = Array.isArray(riskCfg.tempUserAgents) && riskCfg.tempUserAgents.length ? riskCfg.tempUserAgents : DEFAULT_RECOVERY_UAS;
    var chosen = pool[Math.abs(Number(attemptIndex) || 0) % pool.length];
    var cspRegex = hotConfig && hotConfig.ozonLocalizedCsp && hotConfig.ozonLocalizedCsp.urlRegex;
    var rule = buildOzonTempRecoveryUaRule(chosen, riskCfg.secChUaPlatform, cspRegex);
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
