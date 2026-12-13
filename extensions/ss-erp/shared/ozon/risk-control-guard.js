export const OZON_LOCALIZED_CSP_RULE_ID = 9001;
export const OZON_TEMP_UA_RECOVERY_RULE_ID = 9002;

/**
 * 精准局部去 CSP 规则：仅限定在 Ozon 前台（ozon.ru / ozon.kz / ozon.by）的 main_frame，
 * 绝不 <all_urls> 全网移除 CSP，确保网银/邮箱等外部站点安全不受影响。
 */
export function buildOzonLocalizedCspRule() {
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
      regexFilter: '^https?://([^/]*\\.)?ozon\\.(ru|kz|by)/',
      resourceTypes: ['main_frame'],
    },
  };
}

/**
 * 连续命中风控时的临时 UA 恢复规则，脱离风控后立即 removeRuleIds 卸除。
 */
export function buildOzonTempRecoveryUaRule(userAgent) {
  const ua = String(userAgent || 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36');
  return {
    id: OZON_TEMP_UA_RECOVERY_RULE_ID,
    priority: 2,
    action: {
      type: 'modifyHeaders',
      requestHeaders: [
        { header: 'User-Agent', operation: 'set', value: ua },
        { header: 'sec-ch-ua-platform', operation: 'set', value: '"Windows"' },
      ],
    },
    condition: {
      regexFilter: '^https?://([^/]*\\.)?ozon\\.(ru|kz|by)/',
      resourceTypes: ['main_frame', 'xmlhttprequest'],
    },
  };
}

export function detectOzonRiskControlSignal(textOrHtml) {
  const s = String(textOrHtml || '');
  if (/fab_nmk_|请关闭VPN|Доступ ограничен|Access restricted|antibot/i.test(s)) {
    return { blocked: true, reason: 'ozon_waf_fab_nmk' };
  }
  if (/captcha|подтвердите, что вы не робот/i.test(s)) {
    return { blocked: true, reason: 'ozon_captcha' };
  }
  return { blocked: false, reason: '' };
}

export async function clearOzonRecoveryRules(dnr = globalThis.chrome?.declarativeNetRequest) {
  if (!dnr || typeof dnr.updateDynamicRules !== 'function') return;
  await dnr.updateDynamicRules({
    removeRuleIds: [OZON_TEMP_UA_RECOVERY_RULE_ID],
  });
}
