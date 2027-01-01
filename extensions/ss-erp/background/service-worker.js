try { importScripts('../shared/logistics-rules/distribution-feature.js'); } catch (e) { console.warn('[SS ERP] logistics feature gate load error:', e); }
try { importScripts('../shared/erp-adapter/erp-source-image-launch.js'); } catch (e) { console.warn('[SS ERP] ERP source image launcher load error:', e); }
try { importScripts('../shared/message-security/runtime-message-policy.js'); } catch (e) { console.warn('[SS ERP] runtime message policy load error:', e); }
try { importScripts('../shared/message-security/runtime-message-authorization.js'); } catch (e) { console.warn('[SS ERP] runtime message authorization load error:', e); }
let precisionSourceAdmission = null;
let precisionFrameRegistry = null;
try { importScripts('../shared/erp-adapter/deployment-defaults.js'); } catch (e) { console.warn('[SS ERP] deployment defaults load error:', e); }
try { importScripts('../shared/erp-adapter/device-connection-state.js'); } catch (e) { console.warn('[SS ERP] device connection state load error:', e); }
try { importScripts('../shared/erp-adapter/device-claim-queue.js'); } catch (e) { console.warn('[SS ERP] device claim queue load error:', e); }
try { importScripts('../shared/currency/price-currency.js'); } catch (e) { console.warn('[SS ERP] price-currency load error:', e); }
try { importScripts('../shared/contracts/source-product-capture-v2.js'); } catch (e) { console.warn('[SS ERP] source capture V2 contract load error:', e); }
try { importScripts('../shared/source-capture/source-capture-submit.js'); } catch (e) { console.warn('[SS ERP] source capture V2 submit helper load error:', e); }
try { importScripts('../shared/ozon/variant-spec.js'); } catch (e) { console.warn('[SS ERP] ozon variant spec load error:', e); }
try { importScripts('../shared/ozon/collection-policy.js'); } catch (e) { console.warn('[SS ERP] ozon collection policy load error:', e); }
try { importScripts('../shared/ozon/sku-workbench.js'); } catch (e) { console.warn('[SS ERP] ozon sku workbench load error:', e); }
try { importScripts('../shared/ozon/pricing-formula.js'); } catch (e) { console.warn('[SS ERP] ozon pricing formula load error:', e); }
try { importScripts('../shared/ozon/risk-control-guard.js'); } catch (e) { console.warn('[SS ERP] ozon risk control guard load error:', e); }

// Import collect/analytics background module
try { importScripts('collect-background.js'); } catch (e) { console.warn('[SS ERP] collect-background load error:', e); }

// Import runtime mode detection (cloud/local)
try { importScripts('../shared/erp-adapter/runtime-mode.js'); } catch (e) { console.warn('[SS ERP] runtime-mode load error:', e); }

// Import adapter layer (runtime-config → local/cloud adapter → unified client)
try {
  importScripts('../shared/adapters/runtime-config.js');
  importScripts('../shared/adapters/local-adapter.js');
  importScripts('../shared/adapters/cloud-adapter.js');
  importScripts('../shared/adapters/erp-client.js');
} catch (e) { console.warn('[SS ERP] adapter layer load error:', e); }

const OZON_CALC_SYNC_CHANNEL = 'ozon-calc:sync-config';
const OZON_CALC_SETTINGS_WRITE_CHANNELS = new Set([
  'ozon-calculator:build-config-from-captured-seller',
  'ozon-calculator:sync-captured-seller-official',
  'ozon-calculator:sync-captured-official',
  'ozon-calculator:update-fee-settings',
  'ozon-calculator:clear-captured-har',
  'ss-erp:logistics-device-claim',
  'ss-erp:logistics-device-clear',
  'ss-erp:logistics-device-status',
  'ss-erp:logistics-rules-sync',
  'ss-erp:logistics-capture-refresh',
  'ss-erp:logistics-capture-retry',
  'ss-erp:logistics-capture-status',
  'ss-erp:logistics-capture-cancel',
  'ss-erp:logistics-binding-probe-run',
  'ss-erp:logistics-binding-probe-status',
]);
const OZON_CALC_IMPORT_PAGE_WRITE_CHANNELS = new Set(['ozon-calc:erp-endpoint-save']);
const OZON_CALC_ERP_QUEUE_KEY = 'ozon-calc:erp-queue';
const OZON_CALC_CAPTURE_ENTRIES_KEY = 'ozon-calc:capture-har-entries';
const OZON_CALC_PRODUCT_POOL_KEY = 'ozon-calc:product-pool';
const SS_ERP_SOURCE_CANDIDATES_KEY = 'ss-erp:source-candidates';
const SS_ERP_SOURCE_CANDIDATE_CONTEXT_KEY = 'ss-erp:source-candidate-context';
const SS_ERP_SOURCE_QUOTES_KEY = 'ss-erp:source-quotes';
const SS_ERP_SOURCE_QUOTE_PENDING_KEY = 'ss-erp:source-quote-pending';
const SS_ERP_SOURCE_WORKFLOW_HANDOFF_KEY = 'ss-erp:source-workflow:last-handoff:v1';
const SS_ERP_SOURCE_WORKFLOW_HANDOFFS_KEY = 'ss-erp:source-workflow:handoffs:v2';
const SS_ERP_SOURCE_WORKFLOW_HANDOFF_LIMIT = 20;
const SS_ERP_OPEN_SOURCE_WORKFLOW_HANDOFF_MESSAGE = 'ss-erp:open-source-workflow-handoff';
const SS_ERP_SOURCE_WORKBENCH_MEDIA_HISTORY_MESSAGE =
  'ss-erp:source-listing-workbench-media-history';
const SS_ERP_SOURCE_WORKBENCH_MEDIA_COMMAND_MESSAGE =
  'ss-erp:source-listing-workbench-media-command';
const SS_ERP_SOURCE_WORKBENCH_AI_IMAGE_SUITE_MESSAGE =
  'ss-erp:source-listing-workbench-ai-image-suite';
const SS_ERP_SOURCE_WORKBENCH_AI_IMAGE_SUITE_COMMAND_MESSAGE =
  'ss-erp:source-listing-workbench-ai-image-suite-command';
const SS_ERP_SOURCE_AI_WORKBENCH_OPEN_MESSAGE = 'ss-erp:source-ai-workbench-open';
const SS_ERP_SOURCE_WORKBENCH_MEDIA_CONFIRM_PREPARE_MESSAGE =
  'ss-erp:source-listing-workbench-media-confirm-prepare';
const SS_ERP_SOURCE_WORKBENCH_MEDIA_CONFIRM_READ_MESSAGE =
  'ss-erp:source-listing-workbench-media-confirm-read';
const SS_ERP_SOURCE_WORKBENCH_MEDIA_CONFIRM_SUBMIT_MESSAGE =
  'ss-erp:source-listing-workbench-media-confirm-submit';
const SS_ERP_SOURCE_WORKBENCH_MEDIA_CONFIRM_CANCEL_MESSAGE =
  'ss-erp:source-listing-workbench-media-confirm-cancel';
const SS_ERP_SOURCE_WORKBENCH_MEDIA_EDITOR_OPEN_MESSAGE =
  'ss-erp:source-listing-workbench-media-editor-open';
const SS_ERP_SOURCE_WORKBENCH_MEDIA_EDITOR_READ_MESSAGE =
  'ss-erp:source-listing-workbench-media-editor-read';
const SS_ERP_SOURCE_WORKBENCH_MEDIA_EDITOR_SUBMIT_MESSAGE =
  'ss-erp:source-listing-workbench-media-editor-submit';
const SS_ERP_SOURCE_WORKBENCH_MEDIA_EDITOR_CANCEL_MESSAGE =
  'ss-erp:source-listing-workbench-media-editor-cancel';
const SS_ERP_SOURCE_MEDIA_MUTATION_HISTORY_PAGE_LIMIT = 10;
const SS_ERP_SOURCE_MEDIA_MUTATION_HISTORY_MAX_PAGES = 5;
const SS_ERP_SOURCE_MEDIA_CONFIRMATIONS_KEY =
  'ss-erp:source-workbench:media-confirmations:v1';
const SS_ERP_SOURCE_MEDIA_CONFIRMATION_LIMIT = 20;
const SS_ERP_SOURCE_MEDIA_CONFIRMATION_TTL_MS = 2 * 60 * 1000;
const SS_ERP_SOURCE_MEDIA_EDITOR_SESSIONS_KEY =
  'ss-erp:source-workbench:media-editor-sessions:v1';
const SS_ERP_SOURCE_MEDIA_EDITOR_SESSION_LIMIT = 10;
const SS_ERP_SOURCE_MEDIA_EDITOR_SESSION_TTL_MS = 30 * 60 * 1000;
const SS_ERP_SOURCE_MEDIA_EDITOR_SUBMIT_LEASE_MS = 5 * 60 * 1000;
const SS_ERP_SOURCE_MEDIA_EDITOR_SUBMIT_MINIMUM_REMAINING_MS = 4 * 60 * 1000;
const SS_ERP_SOURCE_TRANSLATION_INTENTS_KEY =
  'ss-erp:source-workbench:translation-intents:v1';
const SS_ERP_SOURCE_TRANSLATION_INTENT_LIMIT = 20;
// Translation jobs are asynchronous and may sit behind a queue for longer
// than the device access token. Keep the durable intent long enough to retry
// a lost response without creating a second billable workflow.
const SS_ERP_SOURCE_TRANSLATION_INTENT_TTL_MS = 24 * 60 * 60 * 1000;
const SS_ERP_SOURCE_MEDIA_MUTATION_INTENTS_KEY =
  'ss-erp:source-workbench:media-mutation-intents:v1';
const SS_ERP_SOURCE_MEDIA_MUTATION_INTENT_LIMIT = 20;
const SS_ERP_SOURCE_MEDIA_MUTATION_INTENT_TTL_MS = 24 * 60 * 60 * 1000;
const SS_ERP_IMAGE_SEARCH_JOBS_KEY = 'ss-erp:image-search-jobs';
const SS_ERP_SOURCE_SEARCH_PLATFORM_PREFS_KEY = 'ss-erp:source-search-platforms';
const SS_ERP_DEFAULT_SOURCE_SEARCH_PLATFORMS = ['1688', 'pdd', 'taobao'];
let imageSearchJobsQueue = Promise.resolve();
let ozonCookieOnlySyncInFlight = null;
let ozonSellerCookieLifecycleTimer = null;
let ozonSellerCookieLifecyclePending = false;
let ozonSellerCookieRemovalPending = false;
let ozonAutoSyncMaintenanceQueue = Promise.resolve();
let ozonCompanyMaintenanceTimer = null;
let ozonPendingMaintenanceCompanyId = '';
const ozonCdnWriteQueues = new Map();
const ozonCdnWriteEpochs = new Map();
const ozonCdnMemoryGuards = new Map();
let ozonCdnGuardStorageQueue = Promise.resolve();
const OZON_CALC_VISIBLE_SNAPSHOTS_KEY = 'ozon-calc:visible-snapshots';
const OZON_CALC_ERP_ENDPOINT_KEY = 'ozon-calc:erp-endpoint';
const OZON_CALC_ERP_TOKEN_KEY = 'ozon-calc:erp-token';
const SS_ERP_EXTENSION_DEVICE_ID_KEY = 'ss-erp:logistics-device-id';
// Durable fence: paired devices must fail closed after revoke/clear instead of
// silently falling back to a legacy account token.
const SS_ERP_EXTENSION_DEVICE_AUTHORITY_KEY = 'ss-erp:extension-device-authority:v1';
const OZON_CALC_ERP_PUSH_HISTORY_KEY = 'ozon-calc:erp-push-history';
const OZON_SYNC_LEGACY_COMPANY_ID_STORAGE_KEY = 'ss_erp_ozon_company_id';
const OZON_SYNC_LEGACY_COMPANY_ID_CAPTURED_AT_KEY = 'ss_erp_ozon_company_id_captured_at';
const OZON_SYNC_SESSION_COMPANY_ID_KEY = 'ss_erp_ozon_company_id_session';
const OZON_SYNC_SESSION_COMPANY_ID_CAPTURED_AT_KEY = 'ss_erp_ozon_company_id_session_captured_at';
const OZON_SYNC_RECENT_COMPANY_ID_MS = 10 * 60 * 1000;
const SS_ERP_SYNC_TIMES_KEY = 'ss_erp_sync_times';
const SS_ERP_OZON_AUTO_SYNC_STATE_KEY = 'ss_erp_ozon_auto_sync_state';
const SS_ERP_OZON_CDN_WRITE_GUARDS_KEY = 'ss-erp:ozon-cdn-write-guards:v1';
const SS_ERP_OZON_CDN_WRITE_GUARD_MAX = 50;
const SS_ERP_OZON_AUTO_SYNC_ALARM_NAME = 'ss-erp:ozon-auto-sync';
const SS_ERP_OZON_AUTO_SYNC_INTERVAL_MINUTES = 30;
const SS_ERP_OZON_AUTO_SYNC_INTERVAL_MS = SS_ERP_OZON_AUTO_SYNC_INTERVAL_MINUTES * 60 * 1000;
const SS_ERP_OZON_INSIGHT_COOKIE_SYNC_INTERVAL_MS = 5 * 60 * 1000;
const SS_ERP_OZON_COOKIE_LIFECYCLE_DEBOUNCE_MS = 750;
const SS_ERP_OZON_AUTH_COOKIE_NAME_PATTERN =
  /token|(?:^|[_-])(?:access|refresh|auth|authorization|session|jwt)(?:[_-]|$)/i;
const SS_ERP_DEVICE_JSON_RESPONSE_MAX_BYTES = 256 * 1024;
const SS_ERP_DEVICE_COOKIE_REQUEST_MAX_BYTES = 66 * 1024;
const OZON_CALC_CONFIG_SNAPSHOT_KEY = 'ozon-calc:config-snapshot';
const OZON_CALC_CONFIG_UPDATED_AT_KEY = 'ozon-calc:config-updated-at';
const OZON_LOGISTICS_CALCULATOR_STATE_KEY = 'ozon-logistics:calculator-state:v1';
const OZON_OFFICIAL_SNAPSHOT_KEY = 'ozon-calculator:official-snapshot';
const OZON_COMMISSION_SNAPSHOT_KEY = 'ozon-calculator:commission-snapshot';
const OZON_FX_SNAPSHOT_KEY = 'ozon-calculator:fx-snapshot';
const OZON_COMMISSION_DOC_URLS = [
  'https://global-help.ozon.com/zh/commissions/ozon-fees/commissions?region=CHN',
  'https://global-help.ozon.com/en/commissions/ozon-fees/commissions?region=CHN',
  'https://docs.ozon.com/global/zh-hans/commissions/ozon-fees/commissions/?country=OTHER',
  'https://docs.ozon.com/global/en/commissions/ozon-fees/commissions/?country=OTHER',
  'https://docs.ozon.ru/global/zh-hans/commissions/ozon-fees/commissions/?country=OTHER',
  'https://docs.ozon.ru/global/en/commissions/ozon-fees/commissions/?country=OTHER',
  'https://docs.ozon.com/global/zh-hans/commissions',
  'https://docs.ozon.ru/global/zh-hans/commissions',
];
const OZON_COMMISSION_FALLBACK_SNAPSHOT = {
  sourceUrl: 'local-fallback:ozon-chn-commission',
  source: 'local-fallback',
  rules: [
    {
      group: 'fallback',
      category: '智能手机和手机配件',
      aliases: ['手机配件', 'зарядное устройство', 'зарядка', 'кабель', 'iphone', 'phone', 'charger', 'magsafe'],
      bands: [
        { minRUB: 0, maxRUB: 1500, rfbs: 13, fbp: 13 },
        { minRUB: 1500, maxRUB: 5000, rfbs: 13, fbp: 13 },
        { minRUB: 5000, maxRUB: 0, rfbs: 13, fbp: 13 },
      ],
    },
    {
      group: 'fallback',
      category: '美容与健康',
      aliases: ['косметика', 'парфюм', 'уход', 'beauty', 'cosmetics', 'миостимулятор', 'массажер'],
      bands: [
        { minRUB: 0, maxRUB: 1500, rfbs: 15, fbp: 15 },
        { minRUB: 1500, maxRUB: 5000, rfbs: 15, fbp: 15 },
        { minRUB: 5000, maxRUB: 0, rfbs: 15, fbp: 15 },
      ],
    },
    {
      group: 'fallback',
      category: '家居与花园',
      aliases: ['декор', 'для дома', 'интерьера', 'home', 'decor', 'рафия'],
      bands: [
        { minRUB: 0, maxRUB: 1500, rfbs: 12, fbp: 12 },
        { minRUB: 1500, maxRUB: 5000, rfbs: 12, fbp: 12 },
        { minRUB: 5000, maxRUB: 0, rfbs: 12, fbp: 12 },
      ],
    },
    {
      group: 'fallback',
      category: '默认类目',
      aliases: ['default', 'прочее', 'товары'],
      bands: [
        { minRUB: 0, maxRUB: 1500, rfbs: 15, fbp: 15 },
        { minRUB: 1500, maxRUB: 5000, rfbs: 15, fbp: 15 },
        { minRUB: 5000, maxRUB: 0, rfbs: 15, fbp: 15 },
      ],
    },
  ],
  diagnostics: {
    fallbackReason: 'Local reference rates are not a verified current Ozon fee schedule',
  },
};
globalThis.OZON_COMMISSION_FALLBACK_SNAPSHOT = OZON_COMMISSION_FALLBACK_SNAPSHOT;
const OZON_FX_API_URL = 'https://open.er-api.com/v6/latest/CNY';
const OZON_CALC_CAPTURE_LIMIT = 200;
const OZON_CALC_VISIBLE_SNAPSHOT_LIMIT = 50;
const OZON_CALC_ERP_PUSH_HISTORY_LIMIT = 20;
const SS_ERP_SOURCE_CANDIDATE_CONTEXT_TTL_MS = 6 * 60 * 60 * 1000;

try {
  importScripts('../shared/capture-bridge/captured-har-store.js');
} catch (error) {
  console.warn('[ozon-calc] capture store import failed', error);
}

try {
  importScripts('../shared/capture-bridge/provider-inventory-capture.js');
} catch (error) {
  console.warn('[SS ERP] provider inventory capture module failed to load', error);
}

try {
  importScripts('../shared/product-pool/product-pool-store.js');
} catch (error) {
  console.warn('[ozon-calc] product pool store import failed', error);
}

try {
  importScripts('../shared/source-candidates/source-candidate-store.js');
} catch (error) {
  console.warn('[SS ERP] source candidate store import failed', error);
}

try {
  importScripts('../shared/source-quotes/source-quote-store.js');
} catch (error) {
  console.warn('[SS ERP] source quote store import failed', error);
}

try {
  importScripts('../shared/source-search/image-search-job.js');
} catch (error) {
  console.warn('[SS ERP] image search job helper import failed', error);
}

try {
  importScripts('../shared/seller-products/seller-products-export.js');
} catch (error) {
  console.warn('[ozon-calc] seller products exporter import failed', error);
}

try {
  importScripts('../shared/official-freight/official-freight-export.js');
} catch (error) {
  console.warn('[ozon-calc] official freight exporter import failed', error);
}

try {
  importScripts('../shared/seller-logistics/seller-logistics-export.js');
} catch (error) {
  console.warn('[ozon-calc] seller logistics exporter import failed', error);
}

try {
  importScripts('../shared/calculator-core/catalog-store.js');
  importScripts('../shared/calculator-core/rule-engine.js');
  importScripts('../shared/calculator-core/har-import.js');
  importScripts('../shared/commission/commission-rates.js');
  importScripts('../shared/commission/commission-workbook.js');
  importScripts('../shared/commission/commission-public-document.js');
  importScripts('../shared/commission/commission-sync.js');
  importScripts('../shared/currency/fx-rates.js');
  importScripts('../shared/config-bridge/sync-schema.js');
} catch (error) {
  console.warn('[ozon-calc] calculator config import failed', error);
}

try {
  importScripts('../shared/logistics-rules/distribution-schema.js');
  importScripts('../shared/logistics-rules/device-credential-manager.js');
  importScripts('../shared/logistics-rules/version-policy.js');
  importScripts('../shared/logistics-rules/distribution-store.js');
  importScripts('../shared/logistics-rules/distribution-client.js');
  importScripts('../shared/logistics-rules/distribution-runtime.js');
} catch (error) {
  console.warn('[SS ERP] logistics distribution modules failed to load', error);
}
try { importScripts('../shared/erp-adapter/source-workflow-device-session.js'); } catch (error) {
  console.warn('[SS ERP] source workflow device session module failed to load', error);
}
try { importScripts('../shared/erp-adapter/shop-analytics-device-writer.js'); } catch (error) {
  console.warn('[SS ERP] shop analytics device writer failed to load', error);
}
try { importScripts('../shared/erp-adapter/listing-workflow-client.js'); } catch (error) {
  console.warn('[SS ERP] listing workflow client module failed to load', error);
}
try { importScripts('../shared/erp-adapter/source-media-mutation-intent.js'); } catch (error) {
  console.warn('[SS ERP] source media mutation intent module failed to load', error);
}
try { importScripts('../shared/erp-adapter/source-media-confirmation.js'); } catch (error) {
  console.warn('[SS ERP] source media confirmation module failed to load', error);
}
try { importScripts('../shared/erp-adapter/source-media-confirmation-coordinator.js'); } catch (error) {
  console.warn('[SS ERP] source media confirmation coordinator failed to load', error);
}
try { importScripts('../shared/erp-adapter/source-media-editor-session.js'); } catch (error) {
  console.warn('[SS ERP] source media editor session module failed to load', error);
}
try { importScripts('../shared/erp-adapter/source-media-editor-coordinator.js'); } catch (error) {
  console.warn('[SS ERP] source media editor coordinator failed to load', error);
}
try { importScripts('../shared/erp-adapter/source-media-editor-lifecycle.js'); } catch (error) {
  console.warn('[SS ERP] source media editor lifecycle failed to load', error);
}

try { importScripts('../shared/logistics-rules/manual-fallback-persistence.js'); } catch (error) {
  console.warn('[SS ERP] logistics manual fallback module failed to load', error);
}

try {
  importScripts('../shared/logistics-rules/capture-task-adapter.js');
  importScripts('../shared/logistics-rules/capture-task-runtime.js');
} catch (error) {
  console.warn('[SS ERP] logistics capture modules failed to load', error);
}

try {
  importScripts('../shared/logistics-rules/binding-probe-adapter.js');
  importScripts('../shared/logistics-rules/binding-probe-collector.js');
  importScripts('../shared/logistics-rules/binding-probe-runtime.js');
} catch (error) {
  console.warn('[SS ERP] logistics binding probe modules failed to load', error);
}

let logisticsDistributionRuntime = null;
let logisticsDistributionMessageHandler = null;
let logisticsDeviceCredentials = null;
let extensionDeviceClaimQueue = null;
let logisticsManualFallbackPersistence = null;
let logisticsCaptureRuntime = null;
let logisticsCaptureMessageHandler = null;
let logisticsBindingProbeRuntime = null;
let logisticsBindingProbeMessageHandler = null;
let sourceCaptureSubmitter = null;
let sourceListingWorkflowClient = null;
let shopAnalyticsDeviceWriter = null;
let byokProfileStore = null;
let byokReadinessHandleCache = null;
let byokReadinessClient = null;
let byokExecutionIntentClient = null;
let byokDeviceTransport = null;
let sourceTranslationIntentWriteQueue = Promise.resolve();
let sourceMediaMutationIntentStore = null;
let sourceMediaConfirmationCoordinator = null;
let sourceMediaEditorCoordinator = null;
const SS_ERP_LOGISTICS_RULE_SYNC_ALARM_NAME = 'ss-erp-logistics-rule-sync-v1';
const SS_ERP_LOGISTICS_RULE_SYNC_INTERVAL_MINUTES = 30;
const SS_ERP_LOGISTICS_CAPTURE_ALARM_NAME = 'ss-erp-logistics-capture-v1';
const SS_ERP_LOGISTICS_CAPTURE_INTERVAL_MINUTES = 1;

function isLogisticsDistributionFeatureEnabled() {
  const feature = globalThis.SS_ERP_LOGISTICS_DISTRIBUTION_FEATURE;
  return Boolean(feature && feature.enabled === true);
}

function disableLogisticsDistributionAlarms() {
  if (!chrome.alarms || typeof chrome.alarms.clear !== 'function') return;
  chrome.alarms.clear(SS_ERP_LOGISTICS_RULE_SYNC_ALARM_NAME);
  chrome.alarms.clear(SS_ERP_LOGISTICS_CAPTURE_ALARM_NAME);
}

function logisticsDistributionDisabledResult() {
  return { state: 'disabled', errorCode: 'feature_disabled' };
}

function getLogisticsDeviceCredentials() {
  if (logisticsDeviceCredentials) return logisticsDeviceCredentials;
  const api = globalThis.SS_ERP_EXTENSION_DEVICE_CREDENTIALS;
  if (!api || typeof api.createManager !== 'function') {
    throw new Error('扩展设备凭据管理器不可用');
  }
  const defaults = globalThis.SS_ERP_DEPLOYMENT_DEFAULTS || {};
  const expectedBaseUrl = defaults.target === 'cloud' ? packagedErpDeviceBaseUrl() : '';
  if (defaults.target === 'cloud' && !expectedBaseUrl) {
    throw new Error('云端扩展安装包缺少受信任的 ERP API 地址');
  }
  const credentials = api.createManager({
    localStorage: chrome.storage.local,
    sessionStorage: chrome.storage.session,
    lockManager: globalThis.navigator && globalThis.navigator.locks,
    fetchImpl: globalThis.fetch.bind(globalThis),
    now: () => new Date(),
    requestTimeoutMs: 6000,
    ...(expectedBaseUrl ? { expectedBaseUrl } : {}),
  });
  logisticsDeviceCredentials = credentials;
  return logisticsDeviceCredentials;
}

function trustedErpDeviceBaseUrl(value, sender) {
  let baseUrl;
  let senderUrl;
  try {
    baseUrl = new URL(String(value || '').trim());
    senderUrl = new URL(String(sender && (sender.url || sender.documentUrl) || '').trim());
  } catch (_error) {
    throw new Error('ERP 地址无效');
  }
  const localHosts = new Set(['localhost', '127.0.0.1']);
  const bothLocal = localHosts.has(baseUrl.hostname) && localHosts.has(senderUrl.hostname);
  if (baseUrl.username || baseUrl.password || (baseUrl.protocol !== 'https:' && !bothLocal)) {
    throw new Error('ERP 地址不安全');
  }
  const defaults = globalThis.SS_ERP_DEPLOYMENT_DEFAULTS || {};
  if (bothLocal) {
    if (defaults.target === 'cloud') throw new Error('云端扩展安装包不能连接本机 ERP');
    return baseUrl.origin;
  }
  if (defaults.target === 'cloud') {
    const connectionState = globalThis.SS_ERP_EXTENSION_DEVICE_CONNECTION_STATE;
    if (!connectionState || typeof connectionState.isAllowedCloudDeviceClaim !== 'function') {
      throw new Error('扩展部署领取校验模块不可用');
    }
    if (!connectionState.isAllowedCloudDeviceClaim(
      defaults,
      sender,
      baseUrl.origin,
      chrome.runtime.id,
    )) {
      throw new Error('ERP 地址与扩展安装包不一致');
    }
    return baseUrl.origin;
  }
  if (!bothLocal) {
    if (senderUrl.protocol !== 'https:') throw new Error('ERP 登录页面不安全');
    const deploymentRoot = (hostname) => {
      const normalized = String(hostname || '').toLowerCase();
      if (normalized === 'ss-erp.com' || normalized.endsWith('.ss-erp.com')) return 'ss-erp.com';
      if (normalized === 'ss-erp.cn' || normalized.endsWith('.ss-erp.cn')) return 'ss-erp.cn';
      return '';
    };
    const senderRoot = deploymentRoot(senderUrl.hostname);
    const baseRoot = deploymentRoot(baseUrl.hostname);
    if (defaults.target === 'local') {
      throw new Error('本地扩展安装包只能连接本机 ERP');
    }
    if (!senderRoot || senderRoot !== baseRoot) {
      throw new Error('ERP 地址与当前登录页面不属于同一部署');
    }
  }
  return baseUrl.origin;
}

function packagedErpDeviceBaseUrl() {
  const defaults = globalThis.SS_ERP_DEPLOYMENT_DEFAULTS || {};
  try {
    const parsed = new URL(String(
      defaults.erpApiBaseUrl || defaults.erpBaseUrl || '',
    ).trim());
    const local = parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1';
    if (parsed.username || parsed.password || (parsed.protocol !== 'https:' && !local)) return '';
    return parsed.origin;
  } catch (_error) {
    return '';
  }
}

function assertTrustedErpDeviceSender(sender) {
  const connectionState = globalThis.SS_ERP_EXTENSION_DEVICE_CONNECTION_STATE;
  const defaults = globalThis.SS_ERP_DEPLOYMENT_DEFAULTS || {};
  if (!connectionState || typeof connectionState.isAllowedDeploymentSender !== 'function') {
    throw new Error('扩展部署来源校验模块不可用');
  }
  if (!connectionState.isAllowedDeploymentSender(defaults, sender, chrome.runtime.id)) {
    throw new Error('当前页面与扩展安装包的 ERP 部署不一致');
  }
}

async function ensureExtensionDeviceId() {
  const stored = await chrome.storage.local.get([SS_ERP_EXTENSION_DEVICE_ID_KEY]);
  let deviceId = toText(stored[SS_ERP_EXTENSION_DEVICE_ID_KEY]).trim();
  if (!deviceId) {
    deviceId = crypto.randomUUID();
    await chrome.storage.local.set({ [SS_ERP_EXTENSION_DEVICE_ID_KEY]: deviceId });
  }
  return deviceId;
}

async function readExtensionDeviceAuthority() {
  const stored = await chrome.storage.local.get([SS_ERP_EXTENSION_DEVICE_AUTHORITY_KEY]);
  const authority = stored[SS_ERP_EXTENSION_DEVICE_AUTHORITY_KEY];
  if (!authority || typeof authority !== 'object') return null;
  const state = toText(authority.state).trim();
  if (!['paired', 'revoked', 'cleared', 'owner_mismatch'].includes(state)) return null;
  return {
    state,
    ownerUserId: toText(authority.ownerUserId).trim(),
    sessionId: toText(authority.sessionId).trim(),
    updatedAt: toText(authority.updatedAt).trim(),
  };
}

async function markExtensionDeviceAuthority(state, details = {}) {
  if (!['paired', 'revoked', 'cleared', 'owner_mismatch'].includes(state)) {
    throw new Error('设备授权栅栏状态无效');
  }
  await chrome.storage.local.set({
    [SS_ERP_EXTENSION_DEVICE_AUTHORITY_KEY]: {
      state,
      ownerUserId: toText(details.ownerUserId).trim(),
      sessionId: toText(details.sessionId).trim(),
      updatedAt: new Date().toISOString(),
    },
  });
}

async function clearLegacyCompatibilityCredential() {
  const stored = await chrome.storage.local.get([
    OZON_CALC_ERP_ENDPOINT_KEY,
    'ss_erp_connection',
  ]);
  const legacy = stored.ss_erp_connection && typeof stored.ss_erp_connection === 'object'
    ? stored.ss_erp_connection
    : {};
  const baseUrl = toText(legacy.baseUrl).trim().replace(/\/+$/, '')
    || toText(stored[OZON_CALC_ERP_ENDPOINT_KEY]).trim().replace(/\/api\/.*$/, '').replace(/\/+$/, '');
  await chrome.storage.local.set({
    [OZON_CALC_ERP_ENDPOINT_KEY]: baseUrl ? baseUrl + '/api/collect' : '',
    [OZON_CALC_ERP_TOKEN_KEY]: '',
    ss_erp_connection: { baseUrl, token: '' },
  });
}

async function readExtensionDeviceStatus(verify) {
  const credentials = getLogisticsDeviceCredentials();
  let status = await credentials.getStatus();
  let connection = status && status.state === 'paired'
    ? await credentials.getConnection()
    : null;
  let verificationFailed = false;
  if (verify === true && status && status.state === 'paired') {
    try {
      const operation = await credentials.beginOperation();
      status = operation && operation.state === 'paired'
        ? {
            state: 'paired',
            sessionId: operation.sessionId,
            deploymentId: operation.deploymentId,
            deviceId: operation.deviceId,
            ownerUserId: operation.ownerUserId,
            scopes: operation.scopes,
            expiresAt: operation.expiresAt,
          }
        : { state: 'unpaired' };
    } catch (_error) {
      verificationFailed = true;
      status = await credentials.getStatus();
    }
  }
  if (!connection && status && status.state === 'paired') {
    connection = await credentials.getConnection();
  }
  const endpoint = connection && connection.baseUrl || packagedErpDeviceBaseUrl();
  const connectionState = globalThis.SS_ERP_EXTENSION_DEVICE_CONNECTION_STATE;
  if (!connectionState || typeof connectionState.resolve !== 'function') {
    throw new Error('扩展设备连接状态模块不可用');
  }
  const state = connectionState.resolve({
    verificationFailed,
    storedPaired: Boolean(status && status.state === 'paired'),
    hasEndpoint: Boolean(endpoint),
  });
  return {
    state,
    version: chrome.runtime.getManifest().version,
    endpoint,
    sessionId: status && status.sessionId || '',
    deploymentId: status && status.deploymentId || '',
    deviceId: status && status.deviceId || '',
    ownerUserId: status && status.ownerUserId || '',
    scopes: status && Array.isArray(status.scopes) ? status.scopes.slice() : [],
    expiresAt: status && status.expiresAt || '',
  };
}

async function readBoundedExtensionDeviceJson(response) {
  const declaredHeader = response && response.headers
    && typeof response.headers.get === 'function'
    ? response.headers.get('content-length')
    : null;
  const declaredLength = declaredHeader === null ? NaN : Number(declaredHeader);
  if (Number.isFinite(declaredLength)
    && (declaredLength < 0 || declaredLength > SS_ERP_DEVICE_JSON_RESPONSE_MAX_BYTES)) {
    throw new Error('设备响应过大');
  }
  if (!response || !response.body || typeof response.body.getReader !== 'function') {
    throw new Error('设备响应不支持受限流式读取');
  }
  const reader = response.body.getReader();
  const chunks = [];
  let byteLength = 0;
  try {
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      const value = part.value;
      if (!ArrayBuffer.isView(value)
        || !Number.isSafeInteger(value.byteLength)
        || value.byteLength < 0) {
        throw new Error('设备响应流无效');
      }
      byteLength += value.byteLength;
      if (byteLength > SS_ERP_DEVICE_JSON_RESPONSE_MAX_BYTES) {
        try { await reader.cancel(); } catch (_error) {}
        throw new Error('设备响应过大');
      }
      chunks.push(new Uint8Array(value.buffer, value.byteOffset, value.byteLength).slice());
    }
  } finally {
    try { reader.releaseLock(); } catch (_error) {}
  }
  const bytes = new Uint8Array(byteLength);
  let offset = 0;
  chunks.forEach((chunk) => {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  });
  const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  return text ? JSON.parse(text) : null;
}

async function readExtensionDeviceCollectOperation() {
  const credentials = getLogisticsDeviceCredentials();
  const authority = await readExtensionDeviceAuthority();
  const stored = await credentials.getStatus();
  if (authority && authority.state !== 'paired') {
    return {
      ok: false,
      state: 'blocked',
      errorCode: 'device_repair_required',
      error: '设备授权已撤销，请重新配对后再采集',
      legacyFallbackAllowed: false,
    };
  }
  if (!stored || stored.state !== 'paired') {
    if (authority) {
      return {
        ok: false,
        state: 'blocked',
        errorCode: 'device_repair_required',
        error: '设备授权已撤销，请重新配对后再采集',
        legacyFallbackAllowed: false,
      };
    }
    return {
      ok: false,
      state: 'unpaired',
      errorCode: 'device_unpaired',
      error: '设备未配对',
      legacyFallbackAllowed: authority === null,
    };
  }
  if (!authority) {
    await clearLegacyCompatibilityCredential();
    await markExtensionDeviceAuthority('paired', stored);
  }
  let operation;
  try {
    operation = await credentials.beginOperation();
  } catch (error) {
    return {
      ok: false,
      state: 'unreachable',
      errorCode: 'device_unreachable',
      error: error && error.message ? error.message : '设备授权验证失败',
      legacyFallbackAllowed: false,
    };
  }
  if (!operation || operation.state !== 'paired' || !operation.accessToken) {
    return {
      ok: false,
      state: 'blocked',
      errorCode: 'device_repair_required',
      error: '设备授权已撤销，请重新配对后再采集',
      legacyFallbackAllowed: false,
    };
  }
  if (!Array.isArray(operation.scopes) || !operation.scopes.includes('capture:write')) {
    return {
      ok: false,
      state: 'paired',
      errorCode: 'device_scope_required',
      error: '设备缺少商品采集权限',
      legacyFallbackAllowed: false,
    };
  }
  return { ok: true, state: 'paired', operation, legacyFallbackAllowed: false };
}

async function readExtensionDeviceCollectStatus() {
  const result = await readExtensionDeviceCollectOperation();
  return {
    ok: result.ok === true,
    state: result.state,
    authMode: result.ok === true ? 'device' : undefined,
    errorCode: result.errorCode,
    error: result.error,
    legacyFallbackAllowed: result.legacyFallbackAllowed === true,
    scopes: result.operation && Array.isArray(result.operation.scopes)
      ? result.operation.scopes.slice()
      : [],
  };
}

// 设备令牌鉴权的 ERP POST（要 capture:write）。设备采集和精铺上架通道的图片托管、上架结果同步共用（2026-12，
// 取自 feat/extension-direct-unified 的 postExtensionDeviceJson）。phase 写进「设备授权在…期间已变化」，label、errorPrefix
// 写进其余错误；设备采集传的值让它的错误码和文字和以前一样。
async function postExtensionDeviceJson(path, payload, options) {
  const phase = options && options.phase || '请求';
  const label = options && options.label || '设备请求';
  const errorPrefix = options && options.errorPrefix || 'device_request';
  const result = await readExtensionDeviceCollectOperation();
  if (!result.ok) return result;
  const operation = result.operation;
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), options && options.timeoutMs || 60_000);
  let response;
  let body;
  try {
    response = await fetch(operation.baseUrl + path, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json;charset=utf-8',
        Authorization: 'Bearer ' + operation.accessToken,
      },
      credentials: 'omit',
      cache: 'no-store',
      redirect: 'error',
      body: JSON.stringify(payload || {}),
      signal: controller.signal,
    });
    if (response.status === 401 || response.status === 410) {
      await getLogisticsDeviceCredentials().clearIfCurrent(operation, {
        status: response.status,
        reason: errorPrefix + '_authorization_revoked',
      });
      await clearLegacyCompatibilityCredential();
      await markExtensionDeviceAuthority('revoked', operation);
      return {
        ok: false,
        state: 'blocked',
        errorCode: 'device_authorization_required',
        error: '设备授权已失效，请重新配对',
        status: response.status,
        legacyFallbackAllowed: false,
      };
    }
    body = await readBoundedExtensionDeviceJson(response);
  } catch (error) {
    return {
      ok: false,
      state: 'paired',
      errorCode: errorPrefix + '_outcome_unknown',
      error: error && error.message ? error.message : label + '请求失败',
      outcome: 'UNKNOWN_OUTCOME',
      automaticRetryAllowed: false,
      guardSessionId: operation.sessionId,
      legacyFallbackAllowed: false,
    };
  } finally {
    clearTimeout(timeoutId);
  }
  if (!response.ok || !body || typeof body !== 'object') {
    return {
      ok: false,
      state: 'paired',
      errorCode: body && body.errorCode || errorPrefix + '_failed',
      error: body && (body.msg || body.error) || (label + '失败: HTTP ' + response.status),
      status: response.status,
      legacyFallbackAllowed: false,
    };
  }
  if (!await getLogisticsDeviceCredentials().isOperationCurrent(operation)) {
    return {
      ok: false,
      state: 'paired',
      errorCode: 'device_authority_changed',
      error: '设备授权在' + phase + '期间已变化，请刷新状态后重试',
      legacyFallbackAllowed: false,
    };
  }
  return { ok: true, state: 'paired', authMode: 'device', body, legacyFallbackAllowed: false };
}

function submitExtensionDeviceCollectBatch(payload) {
  return postExtensionDeviceJson('/api/extension-device/collect/batch', payload, {
    phase: '采集', label: '设备采集', errorPrefix: 'device_collect',
  });
}

// 精铺上架通道对 ERP 的两个出口（2026-12，取自 feat/extension-direct-unified）：生成图和翻译图的托管
// （POST /api/extension-device/images），上架完成后的结果同步（POST /api/extension-device/direct-listings）。
async function postDirectDeviceData(path, payload, options) {
  const result = await postExtensionDeviceJson(path, payload, options);
  if (!result.ok) return { ok: false, errorCode: result.errorCode, error: result.error };
  if (!result.body || result.body.code !== 1) {
    return {
      ok: false,
      errorCode: result.body && result.body.errorCode || 'device_request_failed',
      error: result.body && (result.body.msg || result.body.error) || 'ERP 未接受该请求',
    };
  }
  return { ok: true, data: result.body.data || {} };
}

let directImageHost = null;
function getDirectImageHost() {
  if (directImageHost) return directImageHost;
  const api = globalThis.SSERP_DIRECT_IMAGE_HOST;
  if (!api || typeof api.createImageHost !== 'function') throw new Error('图片托管模块未加载');
  directImageHost = api.createImageHost({
    fetchImpl: globalThis.fetch.bind(globalThis),
    postDevice: (path, body) => postDirectDeviceData(path, body, {
      phase: '图片托管', label: '图片托管', errorPrefix: 'device_image', timeoutMs: 120_000,
    }),
  });
  return directImageHost;
}

globalThis.SS_ERP_EXTENSION_DEVICE_COLLECT = Object.freeze({
  status: readExtensionDeviceCollectStatus,
  submit: submitExtensionDeviceCollectBatch,
});

function deviceShopIdentifier(value) {
  const normalized = toText(value).trim();
  return normalized && normalized.length <= 200 && !/[\u0000-\u001F\u007F]/.test(normalized)
    ? normalized
    : null;
}

// Read-only shop metadata for extension pages. The legacy settings page used
// `/api/shops` with the old account-equivalent token, which is intentionally
// empty after a scoped device pairing. Keep the device token inside the
// service worker and call the device-scoped endpoint instead.
async function readExtensionDeviceOzonShops() {
  const credentials = getLogisticsDeviceCredentials();
  const stored = await credentials.getStatus();
  if (!stored || stored.state !== 'paired') {
    return { ok: false, errorCode: 'device_unpaired', error: '设备未配对' };
  }

  let operation;
  try {
    operation = await credentials.beginOperation();
  } catch (error) {
    return {
      ok: false,
      errorCode: 'device_unreachable',
      error: error && error.message ? error.message : '设备授权验证失败',
    };
  }
  if (!operation || operation.state !== 'paired' || !operation.accessToken) {
    return { ok: false, errorCode: 'device_unpaired', error: '设备未配对' };
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 15_000);
  let response;
  let body;
  try {
    response = await fetch(operation.baseUrl + '/api/extension-device/shops', {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        Authorization: 'Bearer ' + operation.accessToken,
      },
      credentials: 'omit',
      cache: 'no-store',
      redirect: 'error',
      signal: controller.signal,
    });
    if (response.status === 401 || response.status === 410) {
      await credentials.clearIfCurrent(operation, {
        status: response.status,
        reason: 'device_shop_authorization_revoked',
      });
      await clearLegacyCompatibilityCredential();
      await markExtensionDeviceAuthority('revoked', operation);
      return {
        ok: false,
        errorCode: 'device_authorization_required',
        error: '设备授权已失效，请重新配对',
        status: response.status,
      };
    }
    body = await readBoundedExtensionDeviceJson(response);
  } catch (error) {
    return {
      ok: false,
      errorCode: 'device_unreachable',
      error: error && error.message ? error.message : '设备店铺读取失败',
    };
  } finally {
    clearTimeout(timeoutId);
  }
  if (!response.ok || !body || body.code !== 1 || !Array.isArray(body.data)) {
    return {
      ok: false,
      errorCode: body && body.errorCode || (response.status === 404 ? 'device_shop_route_unavailable' : 'device_shop_read_failed'),
      error: body && (body.msg || body.error) || '设备店铺读取失败',
    };
  }
  if (!await credentials.isOperationCurrent(operation)) {
    return {
      ok: false,
      errorCode: 'device_authority_changed',
      error: '设备授权在请求期间已变化，请刷新状态',
    };
  }
  return {
    ok: true,
    authMode: 'device',
    data: body.data
      .filter((shop) => String(shop && shop.platform || '').toUpperCase() === 'OZON')
      .map((shop) => ({
        id: deviceShopIdentifier(shop && shop.id),
        platform: 'OZON',
        name: deviceShopIdentifier(shop && shop.name),
        status: deviceShopIdentifier(shop && shop.status),
        clientId: deviceShopIdentifier(shop && shop.clientId),
        companyId: deviceShopIdentifier(shop && shop.companyId),
      }))
      .filter((shop) => Boolean(shop.id && shop.name && shop.status)),
  };
}

globalThis.SS_ERP_EXTENSION_DEVICE_SHOPS = readExtensionDeviceOzonShops;

function browserOneClickDeviceTransportResult(result, label, scopeFailure) {
  const body = result && result.body && typeof result.body === 'object'
    ? result.body
    : null;
  const ambiguousHttpOutcome = result && result.state === 'http_error'
    && ([408, 425, 429].includes(Number(result.status)) || Number(result.status) >= 500);
  const failureMetadata = body || ambiguousHttpOutcome
    ? {
        ...((body && body.outcome === 'UNKNOWN_OUTCOME') || ambiguousHttpOutcome
          ? { outcome: 'UNKNOWN_OUTCOME' } : {}),
        ...((body && body.automaticRetryAllowed === false) || ambiguousHttpOutcome
          ? { automaticRetryAllowed: false } : {}),
        ...((body && body.requestDispatched === true) || ambiguousHttpOutcome
          ? { requestDispatched: true } : {}),
      }
    : {};
  if (result && result.state === 'response' && result.body) {
    return result.body.code === 1
      ? { ok: true, ...(result.body.data ? { data: result.body.data } : {}), msg: result.body.msg }
      : {
          ok: false,
          errorCode: result.body.errorCode || 'device_request_failed',
          error: result.body.msg || label + '失败',
          status: Number(result.status) || undefined,
          terminal: result.body.terminal === true,
          ...failureMetadata,
        };
  }
  if (result && result.state === 'scope_required') {
    return {
      ok: false,
      errorCode: scopeFailure && scopeFailure.errorCode || 'device_publish_scope_required',
      error: scopeFailure && scopeFailure.error
        || '当前设备缺少 Ozon 上架授权，请在 ERP 设备管理中授权后重试',
    };
  }
  if (result && (result.state === 'authorization_required' || result.state === 'unpaired')) {
    return {
      ok: false,
      errorCode: 'device_authorization_required',
      error: '设备授权已失效，请重新连接 ERP',
    };
  }
  return {
    ok: false,
    errorCode: result && result.body && result.body.errorCode || 'device_request_failed',
    error: result && result.body && (result.body.msg || result.body.error)
      || label + '失败',
    status: Number(result && result.status) || undefined,
    terminal: Boolean(result && result.body && result.body.terminal === true),
    ...failureMetadata,
  };
}

async function createExtensionDeviceBrowserOneClickJob(payload) {
  const result = await getByokDeviceTransport().post(
    '/api/extension-device/browser-one-click/jobs',
    payload,
    { requiredScopes: ['capture:write', 'listing:publish'] },
  );
  const normalized = browserOneClickDeviceTransportResult(result, '创建上架任务');
  if (!normalized.ok) return normalized;
  return { ok: true, data: normalized.data, msg: normalized.msg };
}

async function patchExtensionDeviceBrowserOneClickJob(jobId, payload) {
  const normalizedJobId = String(jobId || '').normalize('NFKC').trim();
  if (!normalizedJobId || normalizedJobId.length > 200 || /[\\/]/.test(normalizedJobId)) {
    return { ok: false, errorCode: 'invalid_job_id', error: '上架任务 ID 无效' };
  }
  const result = await getByokDeviceTransport().post(
    '/api/extension-device/browser-one-click/jobs/' + encodeURIComponent(normalizedJobId),
    payload,
    { requiredScopes: ['capture:write', 'listing:publish'] },
  );
  return browserOneClickDeviceTransportResult(result, '更新上架任务');
}

async function readExtensionDeviceBrowserOneClickJob(jobId) {
  const normalizedJobId = String(jobId || '').normalize('NFKC').trim();
  if (!normalizedJobId || normalizedJobId.length > 200 || /[\\/]/.test(normalizedJobId)) {
    return { ok: false, errorCode: 'invalid_job_id', error: '上架任务 ID 无效' };
  }
  const result = await getByokDeviceTransport().post(
    '/api/extension-device/browser-one-click/jobs/' + encodeURIComponent(normalizedJobId) + '/read',
    {},
    { requiredScopes: ['capture:write', 'listing:publish'] },
  );
  return browserOneClickDeviceTransportResult(result, '读取上架任务状态');
}

async function readExtensionDeviceWatermarkTemplates(shopId) {
  const normalizedShopId = String(shopId || '').normalize('NFKC').trim();
  const result = await getByokDeviceTransport().post(
    '/api/extension-device/browser-one-click/watermark-templates/read',
    normalizedShopId ? { shopId: normalizedShopId } : {},
    { requiredScope: 'capture:write' },
  );
  const normalized = browserOneClickDeviceTransportResult(result, '获取水印模板');
  if (!normalized.ok) return normalized;
  return {
    ok: true,
    data: Array.isArray(normalized.data) ? normalized.data : [],
    authMode: 'device',
  };
}

async function readExtensionDeviceBrowserOneClickStatus() {
  const status = await readExtensionDeviceStatusAfterClaims(false);
  if (!status || status.state !== 'paired') {
    return {
      ok: false,
      state: status && status.state || 'unpaired',
      authMode: 'device',
      endpoint: status && status.endpoint || '',
      scopes: [],
      canPublish: false,
    };
  }
  const result = await getByokDeviceTransport().post(
    '/api/extension-device/browser-one-click/status/read',
    {},
  );
  const normalized = browserOneClickDeviceTransportResult(result, '读取设备上架授权', {
    errorCode: 'device_publish_scope_required',
    error: '当前设备缺少 Ozon 上架授权，请在 ERP 设备管理中授权后重试',
  });
  if (!normalized.ok) {
    return {
      ...normalized,
      state: result && result.state || 'unreachable',
      authMode: 'device',
      endpoint: status.endpoint || '',
      scopes: [],
      canPublish: false,
    };
  }
  const scopes = Array.isArray(normalized.data && normalized.data.scopes)
    ? normalized.data.scopes.filter((scope) => typeof scope === 'string')
    : [];
  return {
    ok: true,
    state: 'paired',
    authMode: 'device',
    endpoint: status.endpoint || '',
    scopes: scopes.slice(),
    canPublish: scopes.includes('capture:write') && scopes.includes('listing:publish'),
  };
}

globalThis.SS_ERP_EXTENSION_DEVICE_ONE_CLICK = Object.freeze({
  status: readExtensionDeviceBrowserOneClickStatus,
  create: createExtensionDeviceBrowserOneClickJob,
  patch: patchExtensionDeviceBrowserOneClickJob,
  read: readExtensionDeviceBrowserOneClickJob,
  watermarks: readExtensionDeviceWatermarkTemplates,
});

async function requestExtensionDeviceOzonCdnAuth(method, shopId, payload, expectedSessionId) {
  const normalizedShopId = String(shopId == null ? '' : shopId).trim();
  if (!normalizedShopId || normalizedShopId.length > 200 || /[\\/]/.test(normalizedShopId)) {
    return { ok: false, errorCode: 'invalid_shop_id', error: '店铺 ID 无效' };
  }
  const credentials = getLogisticsDeviceCredentials();
  const stored = await credentials.getStatus();
  if (!stored || stored.state !== 'paired') {
    return { ok: false, errorCode: 'device_unpaired', error: '设备未配对' };
  }

  let operation;
  try {
    operation = await credentials.beginOperation();
  } catch (error) {
    return {
      ok: false,
      errorCode: 'device_unreachable',
      error: error && error.message ? error.message : '设备授权验证失败',
    };
  }
  if (!operation || operation.state !== 'paired' || !operation.accessToken) {
    return { ok: false, errorCode: 'device_unpaired', error: '设备未配对' };
  }
  if (method === 'PUT' && expectedSessionId && operation.sessionId !== expectedSessionId) {
    return {
      ok: false,
      errorCode: 'device_authority_changed',
      error: '设备授权在写入前已变化，请重新发起同步',
    };
  }
  if (method === 'PUT' && (!Array.isArray(operation.scopes) || !operation.scopes.includes('capture:write'))) {
    return { ok: false, errorCode: 'device_scope_required', error: '设备缺少 Cookie 同步权限' };
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 15_000);
  let response;
  let body;
  try {
    const headers = {
      Accept: 'application/json',
      Authorization: 'Bearer ' + operation.accessToken,
    };
    const init = {
      method,
      headers,
      credentials: 'omit',
      cache: 'no-store',
      redirect: 'error',
      signal: controller.signal,
    };
    if (method === 'PUT') {
      headers['Content-Type'] = 'application/json;charset=utf-8';
      init.body = JSON.stringify(payload || {});
      if (new TextEncoder().encode(init.body).byteLength > SS_ERP_DEVICE_COOKIE_REQUEST_MAX_BYTES) {
        return { ok: false, errorCode: 'device_cookie_request_too_large', error: '设备 Cookie 请求过大' };
      }
    }
    response = await fetch(
      operation.baseUrl + '/api/extension-device/shops/'
        + encodeURIComponent(normalizedShopId) + '/ozon-cdn-auth',
      init,
    );
    if (response.status === 401 || response.status === 410) {
      await credentials.clearIfCurrent(operation, {
        status: response.status,
        reason: 'device_cookie_authorization_revoked',
      });
      await clearLegacyCompatibilityCredential();
      await markExtensionDeviceAuthority('revoked', operation);
      return {
        ok: false,
        errorCode: 'device_authorization_required',
        error: '设备授权已失效，请重新配对',
        status: response.status,
      };
    }
    body = await readBoundedExtensionDeviceJson(response);
  } catch (error) {
    return {
      ok: false,
      errorCode: method === 'PUT' ? 'device_cookie_write_outcome_unknown' : 'device_unreachable',
      error: error && error.message ? error.message : '设备 Cookie 请求失败',
      ...(method === 'PUT' ? {
        outcome: 'UNKNOWN_OUTCOME',
        automaticRetryAllowed: false,
        guardSessionId: operation.sessionId,
      } : {}),
    };
  } finally {
    clearTimeout(timeoutId);
  }
  const uncertainWriteResponse = method === 'PUT' && (
    response.status === 408
    || response.status === 425
    || response.status === 429
    || (response.status >= 500 && response.status <= 599)
    || (response.ok && (!body || body.code !== 1 || !body.data))
  );
  if (uncertainWriteResponse) {
    return {
      ok: false,
      errorCode: 'device_cookie_write_outcome_unknown',
      error: body && (body.msg || body.error) || ('设备 Cookie 写入结果未知: HTTP ' + response.status),
      status: response.status,
      outcome: 'UNKNOWN_OUTCOME',
      automaticRetryAllowed: false,
      guardSessionId: operation.sessionId,
    };
  }
  if (!response.ok || !body || body.code !== 1 || !body.data) {
    return {
      ok: false,
      errorCode: body && body.errorCode || 'device_cookie_request_failed',
      error: body && (body.msg || body.error) || ('设备 Cookie 请求失败: HTTP ' + response.status),
      status: response.status,
    };
  }
  if (!await credentials.isOperationCurrent(operation)) {
    return {
      ok: false,
      errorCode: 'device_authority_changed',
      error: '设备授权在请求期间已变化，请刷新状态',
      ...(method === 'PUT' ? {
        outcome: 'UNKNOWN_OUTCOME',
        automaticRetryAllowed: false,
        guardSessionId: operation.sessionId,
      } : {}),
    };
  }
  return { ok: true, authMode: 'device', data: body.data };
}

function readExtensionDeviceOzonCdnAuth(shopId) {
  return requestExtensionDeviceOzonCdnAuth('GET', shopId);
}

function writeExtensionDeviceOzonCdnAuth(shopId, payload, expectedSessionId) {
  return requestExtensionDeviceOzonCdnAuth('PUT', shopId, payload, expectedSessionId);
}

globalThis.SS_ERP_EXTENSION_DEVICE_OZON_CDN_AUTH = Object.freeze({
  read: readExtensionDeviceOzonCdnAuth,
  write: writeExtensionDeviceOzonCdnAuth,
});

async function writeExtensionDeviceShopAnalytics(input) {
  try {
    return await getShopAnalyticsDeviceWriter().write(input);
  } catch (error) {
    return {
      ok: false,
      errorCode: 'device_analytics_write_failed',
      error: error && error.message ? error.message : '设备分析数据写入失败',
    };
  }
}

globalThis.SS_ERP_EXTENSION_DEVICE_SHOP_ANALYTICS = writeExtensionDeviceShopAnalytics;

async function claimExtensionDeviceFromErp(message, sender) {
  const baseUrl = trustedErpDeviceBaseUrl(message.baseUrl, sender);
  if (message.onlyIfAuthorizationRequired === true) {
    const latestStatus = await readExtensionDeviceStatus(true);
    if (latestStatus.state !== 'authorization_required') return latestStatus;
  }
  const credentials = getLogisticsDeviceCredentials();
  const current = await credentials.getStatus();
  if (current && current.state === 'paired') {
    const connection = await credentials.getConnection();
    if (!connection || connection.baseUrl !== baseUrl) {
      throw new Error('扩展已连接其他 ERP，请先在完整设置中解除配对');
    }
    const verified = await readExtensionDeviceStatus(true);
    if (verified.state === 'paired' && message.reauthorize !== true) {
      await clearLegacyCompatibilityCredential();
      await markExtensionDeviceAuthority('paired', verified);
      return verified;
    }
    if (verified.state === 'unreachable') {
      throw new Error('原设备授权暂时无法验证，请恢复 ERP 网络后重试');
    }
    if (verified.state !== 'paired') await credentials.clear();
  }

  const deviceId = await ensureExtensionDeviceId();
  const claimed = await credentials.claim({
    baseUrl,
    code: message.code,
    deploymentId: message.deploymentId,
    deviceId,
    deviceLabel: toText(message.deviceLabel).trim() || 'Chrome extension',
  });

  // A scoped device session is the sole authority after pairing. Do not carry
  // forward a token from a previous owner or compatibility install.
  await clearLegacyCompatibilityCredential();
  await markExtensionDeviceAuthority('paired', claimed);
  if (self.SS_ERP_RUNTIME) self.SS_ERP_RUNTIME.syncRuntimeMode();
  return readExtensionDeviceStatus(false);
}

function enqueueExtensionDeviceClaim(message, sender) {
  assertTrustedErpDeviceSender(sender);
  if (!extensionDeviceClaimQueue) {
    const api = globalThis.SS_ERP_EXTENSION_DEVICE_CLAIM_QUEUE;
    if (!api || typeof api.create !== 'function') {
      throw new Error('扩展设备领取队列不可用');
    }
    extensionDeviceClaimQueue = api.create(claimExtensionDeviceFromErp);
  }
  return extensionDeviceClaimQueue(message, sender);
}

async function readExtensionDeviceStatusAfterClaims(verify) {
  if (extensionDeviceClaimQueue && typeof extensionDeviceClaimQueue.afterIdle === 'function') {
    return extensionDeviceClaimQueue.afterIdle(() => readExtensionDeviceStatus(verify));
  }
  return readExtensionDeviceStatus(verify);
}

function getSourceCaptureSubmitter() {
  if (sourceCaptureSubmitter) return sourceCaptureSubmitter;
  const api = globalThis.SS_ERP_SOURCE_CAPTURE_SUBMIT;
  const contract = globalThis.SS_ERP_SOURCE_PRODUCT_CAPTURE_V2;
  if (!api || typeof api.createSubmitter !== 'function') {
    throw new Error('来源采集 V2 提交模块不可用');
  }
  if (!contract || typeof contract.createSourceProductCaptureV2Submission !== 'function') {
    throw new Error('来源采集 V2 契约不可用');
  }
  if (!self.SS_ERP_CLIENT) throw new Error('ERP 适配器未加载，请重新加载扩展后重试');
  sourceCaptureSubmitter = api.createSubmitter({
    credentials: getLogisticsDeviceCredentials(),
    client: self.SS_ERP_CLIENT,
    contract,
  });
  return sourceCaptureSubmitter;
}

function getSourceListingWorkflowClient() {
  if (sourceListingWorkflowClient) return sourceListingWorkflowClient;
  const sessionApi = globalThis.SS_ERP_SOURCE_WORKFLOW_DEVICE_SESSION;
  const clientApi = globalThis.SS_ERP_LISTING_WORKFLOW_CLIENT;
  if (!sessionApi || typeof sessionApi.createTransport !== 'function'
    || !clientApi || typeof clientApi.createClient !== 'function') {
    throw new Error('来源商品扩展工作台模块不可用');
  }
  sourceListingWorkflowClient = clientApi.createClient({
    transport: sessionApi.createTransport({
      credentials: getLogisticsDeviceCredentials(),
      fetchImpl: globalThis.fetch.bind(globalThis),
    }),
  });
  return sourceListingWorkflowClient;
}

function getByokDeviceTransport() {
  if (byokDeviceTransport) return byokDeviceTransport;
  const sessionApi = globalThis.SS_ERP_SOURCE_WORKFLOW_DEVICE_SESSION;
  if (!sessionApi || typeof sessionApi.createTransport !== 'function') {
    throw new Error('BYOK ERP device transport is unavailable');
  }
  const credentials = getLogisticsDeviceCredentials();
  const byokCredentials = {
    beginOperation: (...args) => credentials.beginOperation(...args),
    isOperationCurrent: (...args) => credentials.isOperationCurrent(...args),
    clearIfCurrent: (...args) => credentials.clearIfCurrent(...args),
  };
  byokDeviceTransport = sessionApi.createTransport({
    credentials: byokCredentials,
    fetchImpl: globalThis.fetch.bind(globalThis),
  });
  return byokDeviceTransport;
}

function productSelectionDeviceResult(result, label) {
  if (result && result.state === 'response' && result.body && result.body.code === 1) {
    return { ok: true, data: result.body.data || {}, msg: result.body.msg || 'ok' };
  }
  if (result && result.state === 'scope_required') {
    return { ok: false, errorCode: 'device_rule_scope_required', error: '当前设备缺少选品规则权限' };
  }
  if (result && (result.state === 'authorization_required' || result.state === 'unpaired')) {
    return { ok: false, errorCode: 'device_authorization_required', error: '设备授权已失效，请重新连接 ERP' };
  }
  return {
    ok: false,
    errorCode: result && result.body && result.body.errorCode || result && result.state || 'device_request_failed',
    error: result && result.body && (result.body.msg || result.body.error) || label + '失败',
  };
}

async function readProductSelectionRulesThroughDevice() {
  const result = await getByokDeviceTransport().get(
    '/api/extension-device/product-selection/rules',
    { requiredScope: 'listing:review' },
  );
  return productSelectionDeviceResult(result, '设备规则读取');
}

async function readProductSelectionDeviceStatus() {
  const status = await readExtensionDeviceStatusAfterClaims(false);
  const authority = await readExtensionDeviceAuthority();
  return {
    ok: Boolean(status && status.state === 'paired'),
    state: status && status.state || 'unpaired',
    scopes: status && Array.isArray(status.scopes) ? status.scopes.slice() : [],
    legacyFallbackAllowed: authority === null,
    error: status && status.state === 'paired' ? null : '设备授权不可用',
  };
}

async function saveProductSelectionRuleThroughDevice(rule) {
  const result = await getByokDeviceTransport().post(
    '/api/extension-device/product-selection/rules',
    rule || {},
    { requiredScope: 'listing:write' },
  );
  return productSelectionDeviceResult(result, '设备规则保存');
}

async function toggleProductSelectionRuleThroughDevice(ruleId, enabled) {
  const id = encodeURIComponent(String(ruleId || '').trim());
  if (!id) return { code: 0, errorCode: 'invalid_rule_id', msg: '缺少规则 ID' };
  const result = await getByokDeviceTransport().post(
    '/api/extension-device/product-selection/rules/' + id + '/toggle',
    enabled == null ? {} : { enabled: enabled === true },
    { requiredScope: 'listing:write' },
  );
  return productSelectionDeviceResult(result, '设备规则更新');
}

async function deleteProductSelectionRuleThroughDevice(ruleId) {
  const id = encodeURIComponent(String(ruleId || '').trim());
  if (!id) return { code: 0, errorCode: 'invalid_rule_id', msg: '缺少规则 ID' };
  const result = await getByokDeviceTransport().post(
    '/api/extension-device/product-selection/rules/' + id + '/delete',
    {},
    { requiredScope: 'listing:write' },
  );
  return productSelectionDeviceResult(result, '设备规则删除');
}

globalThis.SS_ERP_EXTENSION_DEVICE_PRODUCT_SELECTION = Object.freeze({
  status: readProductSelectionDeviceStatus,
  list: readProductSelectionRulesThroughDevice,
  save: saveProductSelectionRuleThroughDevice,
  toggle: toggleProductSelectionRuleThroughDevice,
  delete: deleteProductSelectionRuleThroughDevice,
});

function getShopAnalyticsDeviceWriter() {
  if (shopAnalyticsDeviceWriter) return shopAnalyticsDeviceWriter;
  const api = globalThis.SS_ERP_SHOP_ANALYTICS_DEVICE_WRITER;
  if (!api || typeof api.createWriter !== 'function') {
    throw new Error('设备分析数据写入模块不可用');
  }
  shopAnalyticsDeviceWriter = api.createWriter({
    transport: getByokDeviceTransport(),
  });
  return shopAnalyticsDeviceWriter;
}

function installByokReadinessRuntime() {
  const authorization = globalThis.SS_ERP_RUNTIME_MESSAGE_AUTHORIZATION;
  if (!authorization || !authorization.MESSAGE_TYPES) return;
  const previousHandlers = globalThis.SS_ERP_BYOK_RUNTIME_MESSAGE_HANDLERS || {};
  globalThis.SS_ERP_BYOK_RUNTIME_MESSAGE_HANDLERS = Object.freeze({ ...previousHandlers });
  globalThis.SS_ERP_BYOK_READINESS_HANDLE_VERIFIER = () => null;
  globalThis.SS_ERP_BYOK_RESPONSE_SECRET_VALUES = async () => [];
}

installByokReadinessRuntime();

function sourceWorkflowHandoffText(value, maxLength) {
  const text = String(value == null ? '' : value).normalize('NFKC').trim();
  return text && text.length <= maxLength ? text : '';
}

function sourceWorkflowPlatform(value) {
  const platform = sourceWorkflowHandoffText(value, 20).toLowerCase();
  return ['1688', 'pdd', 'taobao', 'tmall'].includes(platform) ? platform : '';
}

function sourceWorkflowHandoffIdentity(platform, sourceProductId) {
  return encodeURIComponent(platform) + ':' + encodeURIComponent(sourceProductId);
}

function buildSourceWorkflowHandoffPath(value) {
  const params = new URLSearchParams();
  params.set('supplyGoodsId', value.supplyGoodsId);
  params.set('snapshotId', value.snapshotId);
  params.set('snapshotVersion', String(value.snapshotVersion));
  if (value.sourceProductId) params.set('sourceProductId', value.sourceProductId);
  params.set('platform', value.platform);
  params.set('section', 'listing');
  return '/collect/source?' + params.toString();
}

function buildLegacySourceWorkflowHandoffPath(value) {
  const params = new URLSearchParams();
  params.set('supplyGoodsId', value.supplyGoodsId);
  params.set('snapshotId', value.snapshotId);
  params.set('snapshotVersion', String(value.snapshotVersion));
  if (value.sourceProductId) params.set('sourceProductId', value.sourceProductId);
  params.set('section', 'listing');
  return '/collect/source?' + params.toString();
}

function createSourceWorkflowHandoff(result, sourceProductIdValue, platformValue) {
  const source = result && typeof result === 'object' && !Array.isArray(result) ? result : {};
  const supplyGoodsId = sourceWorkflowHandoffText(source.supplyGoodsId, 200);
  const snapshotId = sourceWorkflowHandoffText(source.snapshotId, 200);
  const snapshotVersion = Number(source.snapshotVersion);
  const sourceProductId = sourceWorkflowHandoffText(sourceProductIdValue, 200);
  const platform = sourceWorkflowPlatform(platformValue || source.platform);
  if (!supplyGoodsId || !snapshotId || !sourceProductId || !platform
    || !Number.isSafeInteger(snapshotVersion) || snapshotVersion < 1) {
    return null;
  }
  const identity = {
    supplyGoodsId,
    snapshotId,
    snapshotVersion,
    sourceProductId,
    platform,
  };
  return { ...identity, path: buildSourceWorkflowHandoffPath(identity) };
}

function validateSourceWorkflowHandoff(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const allowedKeys = new Set(['supplyGoodsId', 'snapshotId', 'snapshotVersion', 'sourceProductId', 'platform', 'path']);
  if (Object.keys(value).some((key) => !allowedKeys.has(key))) return null;
  const normalized = createSourceWorkflowHandoff(value, value.sourceProductId, value.platform);
  if (!normalized || sourceWorkflowHandoffText(value.path, 2048) !== normalized.path) return null;
  return normalized;
}

function migrateLegacySourceWorkflowHandoff(value, platformValue, sourceProductIdValue) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const allowedKeys = new Set(['supplyGoodsId', 'snapshotId', 'snapshotVersion', 'sourceProductId', 'path']);
  if (Object.keys(value).some((key) => !allowedKeys.has(key))) return null;
  const platform = sourceWorkflowPlatform(platformValue);
  const sourceProductId = sourceWorkflowHandoffText(sourceProductIdValue, 200);
  if (platform !== '1688' || !sourceProductId
    || sourceWorkflowHandoffText(value.sourceProductId, 200) !== sourceProductId) return null;
  const migrated = createSourceWorkflowHandoff(value, sourceProductId, platform);
  if (!migrated
    || sourceWorkflowHandoffText(value.path, 2048) !== buildLegacySourceWorkflowHandoffPath(migrated)) {
    return null;
  }
  return migrated;
}

let sourceWorkflowHandoffWriteQueue = Promise.resolve();

function enqueueSourceWorkflowHandoffWrite(operation) {
  const next = sourceWorkflowHandoffWriteQueue.then(operation, operation);
  sourceWorkflowHandoffWriteQueue = next.catch(() => undefined);
  return next;
}

async function persistSourceWorkflowHandoffs(values) {
  const handoffs = (Array.isArray(values) ? values : [values])
    .map((value) => validateSourceWorkflowHandoff(value))
    .filter(Boolean);
  if (!handoffs.length) return [];
  return enqueueSourceWorkflowHandoffWrite(async () => {
    const stored = await chrome.storage.local.get([SS_ERP_SOURCE_WORKFLOW_HANDOFFS_KEY]);
    const raw = stored[SS_ERP_SOURCE_WORKFLOW_HANDOFFS_KEY];
    const records = raw && typeof raw === 'object' && !Array.isArray(raw) ? { ...raw } : {};
    for (const handoff of handoffs) {
      const identity = sourceWorkflowHandoffIdentity(handoff.platform, handoff.sourceProductId);
      delete records[identity];
      records[identity] = handoff;
    }
    const boundedRecords = Object.fromEntries(
      Object.entries(records)
        .filter(([, candidate]) => Boolean(validateSourceWorkflowHandoff(candidate)))
        .slice(-SS_ERP_SOURCE_WORKFLOW_HANDOFF_LIMIT),
    );
    const latestHandoff = handoffs[handoffs.length - 1];
    await chrome.storage.local.set({
      [SS_ERP_SOURCE_WORKFLOW_HANDOFF_KEY]: latestHandoff,
      [SS_ERP_SOURCE_WORKFLOW_HANDOFFS_KEY]: boundedRecords,
    });
    return handoffs;
  });
}

async function persistSourceWorkflowHandoff(value) {
  const handoffs = await persistSourceWorkflowHandoffs([value]);
  return handoffs.length ? handoffs[0] : null;
}

async function readPersistedSourceWorkflowHandoff(platformValue, sourceProductIdValue) {
  const platform = sourceWorkflowPlatform(platformValue);
  const sourceProductId = sourceWorkflowHandoffText(sourceProductIdValue, 200);
  const result = await chrome.storage.local.get([
    SS_ERP_SOURCE_WORKFLOW_HANDOFF_KEY,
    SS_ERP_SOURCE_WORKFLOW_HANDOFFS_KEY,
  ]);
  if (platform && sourceProductId) {
    const records = result[SS_ERP_SOURCE_WORKFLOW_HANDOFFS_KEY];
    const candidate = records && typeof records === 'object' && !Array.isArray(records)
      ? records[sourceWorkflowHandoffIdentity(platform, sourceProductId)]
      : null;
    const current = validateSourceWorkflowHandoff(candidate);
    if (current) return current;
    const migrated = migrateLegacySourceWorkflowHandoff(
      result[SS_ERP_SOURCE_WORKFLOW_HANDOFF_KEY],
      platform,
      sourceProductId,
    );
    if (!migrated) return null;
    await persistSourceWorkflowHandoff(migrated);
    return migrated;
  }
  return validateSourceWorkflowHandoff(result[SS_ERP_SOURCE_WORKFLOW_HANDOFF_KEY]);
}

function sourceTranslationIntentText(value, maxLength) {
  const normalized = String(value == null ? '' : value).normalize('NFKC').trim();
  return normalized && normalized.length <= maxLength ? normalized : '';
}

function sourceTranslationIntentIdentity(value) {
  const platform = sourceWorkflowPlatform(value && value.platform);
  const sourceProductId = sourceTranslationIntentText(value && value.sourceProductId, 200);
  const listingWorkflowId = sourceTranslationIntentText(value && value.listingWorkflowId, 200);
  const sourceMediaKey = sourceTranslationIntentText(value && value.sourceMediaKey, 500);
  const draftRevision = Number(value && value.draftRevision);
  const draftVersion = Number(value && value.draftVersion);
  if (!platform || !sourceProductId || !listingWorkflowId || !sourceMediaKey
    || !Number.isSafeInteger(draftRevision) || draftRevision <= 0
    || !Number.isSafeInteger(draftVersion) || draftVersion <= 0) return '';
  return [platform, sourceProductId, listingWorkflowId, draftRevision, draftVersion, sourceMediaKey]
    .map((part) => encodeURIComponent(String(part))).join(':');
}

function validateSourceTranslationIntent(value, expectedIdentity) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const allowed = new Set([
    'identity', 'platform', 'sourceProductId', 'listingWorkflowId', 'draftRevision', 'draftVersion',
    'sourceMediaKey', 'workflowOperationKey', 'createdAt',
  ]);
  if (Object.keys(value).some((key) => !allowed.has(key))) return null;
  const identity = sourceTranslationIntentIdentity(value);
  const createdAt = Number(value.createdAt);
  const workflowOperationKey = sourceTranslationIntentText(value.workflowOperationKey, 128);
  if (!identity || identity !== expectedIdentity || value.identity !== identity
    || !workflowOperationKey || !Number.isSafeInteger(createdAt)
    || createdAt > Date.now() + 60_000
    || createdAt <= Date.now() - SS_ERP_SOURCE_TRANSLATION_INTENT_TTL_MS) return null;
  return {
    identity,
    platform: sourceWorkflowPlatform(value.platform),
    sourceProductId: sourceTranslationIntentText(value.sourceProductId, 200),
    listingWorkflowId: sourceTranslationIntentText(value.listingWorkflowId, 200),
    draftRevision: Number(value.draftRevision),
    draftVersion: Number(value.draftVersion),
    sourceMediaKey: sourceTranslationIntentText(value.sourceMediaKey, 500),
    workflowOperationKey,
    createdAt,
  };
}

async function readSourceTranslationIntent(identity) {
  if (!identity) return null;
  const stored = await chrome.storage.local.get([SS_ERP_SOURCE_TRANSLATION_INTENTS_KEY]);
  const raw = stored[SS_ERP_SOURCE_TRANSLATION_INTENTS_KEY];
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const candidate = validateSourceTranslationIntent(raw[identity], identity);
  if (candidate) return candidate;
  if (Object.prototype.hasOwnProperty.call(raw, identity)) {
    delete raw[identity];
    await chrome.storage.local.set({ [SS_ERP_SOURCE_TRANSLATION_INTENTS_KEY]: raw });
  }
  return null;
}

function enqueueSourceTranslationIntentWrite(operation) {
  const next = sourceTranslationIntentWriteQueue.then(operation, operation);
  sourceTranslationIntentWriteQueue = next.catch(() => undefined);
  return next;
}

async function getOrCreateSourceTranslationIntent(input) {
  const identity = sourceTranslationIntentIdentity(input);
  if (!identity) throw new Error('图片翻译意图上下文无效');
  return enqueueSourceTranslationIntentWrite(async () => {
    const existing = await readSourceTranslationIntent(identity);
    if (existing) return existing;
    if (!globalThis.crypto || typeof globalThis.crypto.getRandomValues !== 'function') {
      throw new Error('安全随机数不可用，无法创建图片翻译意图');
    }
    const randomBytes = new Uint8Array(16);
    globalThis.crypto.getRandomValues(randomBytes);
    const random = Array.from(randomBytes)
      .map((byte) => byte.toString(16).padStart(2, '0'))
      .join('');
    const intent = {
      identity,
      platform: sourceWorkflowPlatform(input.platform),
      sourceProductId: sourceTranslationIntentText(input.sourceProductId, 200),
      listingWorkflowId: sourceTranslationIntentText(input.listingWorkflowId, 200),
      draftRevision: Number(input.draftRevision),
      draftVersion: Number(input.draftVersion),
      sourceMediaKey: sourceTranslationIntentText(input.sourceMediaKey, 500),
      workflowOperationKey: `extension-media-workflow:${random}`.slice(0, 128),
      createdAt: Date.now(),
    };
    const valid = validateSourceTranslationIntent(intent, identity);
    if (!valid) throw new Error('图片翻译意图无效');
    const stored = await chrome.storage.local.get([SS_ERP_SOURCE_TRANSLATION_INTENTS_KEY]);
    const raw = stored[SS_ERP_SOURCE_TRANSLATION_INTENTS_KEY];
    const records = raw && typeof raw === 'object' && !Array.isArray(raw) ? { ...raw } : {};
    records[identity] = valid;
    const bounded = Object.fromEntries(
      Object.entries(records)
        .filter(([key, value]) => Boolean(validateSourceTranslationIntent(value, key)))
        .slice(-SS_ERP_SOURCE_TRANSLATION_INTENT_LIMIT),
    );
    await chrome.storage.local.set({ [SS_ERP_SOURCE_TRANSLATION_INTENTS_KEY]: bounded });
    return valid;
  });
}

async function clearSourceTranslationIntent(identity) {
  if (!identity) return;
  await enqueueSourceTranslationIntentWrite(async () => {
    const stored = await chrome.storage.local.get([SS_ERP_SOURCE_TRANSLATION_INTENTS_KEY]);
    const raw = stored[SS_ERP_SOURCE_TRANSLATION_INTENTS_KEY];
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)
      || !Object.prototype.hasOwnProperty.call(raw, identity)) return;
    const records = { ...raw };
    delete records[identity];
    await chrome.storage.local.set({ [SS_ERP_SOURCE_TRANSLATION_INTENTS_KEY]: records });
  });
}

function getSourceMediaMutationIntentContract() {
  const contract = globalThis.SS_ERP_SOURCE_MEDIA_MUTATION_INTENT;
  if (!contract || typeof contract.identity !== 'function'
    || typeof contract.createStore !== 'function') {
    throw new Error('ERP 媒体结果操作意图安全契约不可用');
  }
  return contract;
}

function getSourceMediaMutationIntentStore() {
  if (sourceMediaMutationIntentStore) return sourceMediaMutationIntentStore;
  sourceMediaMutationIntentStore = getSourceMediaMutationIntentContract().createStore({
    storage: chrome.storage.local,
    storageKey: SS_ERP_SOURCE_MEDIA_MUTATION_INTENTS_KEY,
    ttlMs: SS_ERP_SOURCE_MEDIA_MUTATION_INTENT_TTL_MS,
    limit: SS_ERP_SOURCE_MEDIA_MUTATION_INTENT_LIMIT,
  });
  return sourceMediaMutationIntentStore;
}

function sourceMediaMutationIntentIdentity(value) {
  return getSourceMediaMutationIntentContract().identity(value);
}

function readSourceMediaMutationIntent(identity) {
  return getSourceMediaMutationIntentStore().read(identity);
}

async function getOrCreateSourceMediaMutationIntent(input) {
  const result = await getSourceMediaMutationIntentStore().getOrCreate(input);
  return result.intent;
}

async function executeSourceMediaMutationIntent(client, intent) {
  if (intent.action === 'REVIEW_APPROVE' || intent.action === 'REVIEW_REJECT') {
    return client.reviewMediaOutput({
      mediaWorkflowId: intent.mediaWorkflowId,
      shopId: intent.shopId,
      listingWorkflowId: intent.listingWorkflowId,
      outputAssetId: intent.outputAssetId,
      expectedRevision: intent.expectedWorkflowRevision,
      draftRevision: intent.expectedTargetRevision,
      draftVersion: intent.expectedTargetDraftVersion,
      decision: intent.action === 'REVIEW_APPROVE' ? 'APPROVE' : 'REJECT',
      note: null,
    });
  }
  return client.applyMediaOutput({
    mediaWorkflowId: intent.mediaWorkflowId,
    shopId: intent.shopId,
    listingWorkflowId: intent.listingWorkflowId,
    outputAssetId: intent.outputAssetId,
    expectedWorkflowRevision: intent.expectedWorkflowRevision,
    expectedTargetRevision: intent.expectedTargetRevision,
    expectedTargetDraftVersion: intent.expectedTargetDraftVersion,
  });
}

function currentSourceListingContext(result, requestedListingWorkflowId) {
  if (!result || result.state !== 'ready' || !result.status
    || result.status.snapshot?.current !== true) return null;
  const items = Array.isArray(result.status.listing?.items)
    ? result.status.listing.items.filter(Boolean)
    : [];
  const requested = sourceTranslationIntentText(requestedListingWorkflowId, 200);
  const item = requested
    ? items.find((candidate) => candidate.id === requested)
    : (items.length === 1 ? items[0] : null);
  if (!item) return null;
  if (!item.id || !item.shopId
    || !Number.isSafeInteger(item.revision) || item.revision <= 0
    || !Number.isSafeInteger(item.draftVersion) || item.draftVersion <= 0) return null;
  return {
    shopId: item.shopId,
    listingWorkflowId: item.id,
    revision: item.revision,
    draftVersion: item.draftVersion,
  };
}

async function resolveCurrentSourceWorkbenchAuthority(message, sender) {
  if (!globalThis.SS_ERP_RUNTIME_MESSAGE_POLICY?.isAllowedRuntimeMessageSender(message.type, sender, chrome.runtime.id)) {
    throw new Error('无权访问当前草稿');
  }
  const platform = sourceWorkflowPlatform(message.platform);
  const sourceProductId = sourceWorkflowHandoffText(message.sourceProductId, 200);
  const handoff = await readPersistedSourceWorkflowHandoff(platform, sourceProductId);
  if (!handoff || handoff.platform !== platform || handoff.sourceProductId !== sourceProductId) {
    throw new Error('请先采集当前来源商品');
  }
  const status = await getSourceListingWorkflowClient().getStatus({
    snapshotId: handoff.snapshotId, supplyGoodsId: handoff.supplyGoodsId,
  });
  const listing = currentSourceListingContext(status, message.listingWorkflowId);
  if (!listing) throw new Error('当前草稿已变化，请刷新后重试');
  return { handoff, listing };
}

function sourceAiWorkbenchSenderIdentity(sender, platform, sourceProductId) {
  if (!sender || sender.frameId !== 0
    || !Number.isSafeInteger(sender.tab?.id) || sender.tab.id < 0
    || typeof sender.documentId !== 'string' || !sender.documentId
    || sender.documentId !== sender.documentId.normalize('NFKC').trim()
    || sender.documentId.length > 200) return null;
  let parsed;
  try {
    parsed = new URL(sender.url || sender.documentUrl || '');
  } catch (_error) {
    return null;
  }
  if (parsed.protocol !== 'https:' || parsed.hash) return null;
  const hostname = parsed.hostname.toLowerCase();
  let pageProductId = '';
  if (platform === '1688' && (hostname === '1688.com' || hostname.endsWith('.1688.com'))) {
    const match = parsed.pathname.match(/^\/offer\/([^/]+)\.html$/u);
    if (match) {
      try { pageProductId = decodeURIComponent(match[1]); } catch (_error) { return null; }
    }
  } else if (platform === 'pdd' && (
    hostname === 'pinduoduo.com' || hostname.endsWith('.pinduoduo.com')
    || hostname === 'yangkeduo.com' || hostname.endsWith('.yangkeduo.com')
  ) && parsed.pathname === '/goods.html') {
    pageProductId = parsed.searchParams.get('goods_id') || '';
  } else if (platform === 'taobao' && hostname === 'item.taobao.com'
    && parsed.pathname === '/item.htm') {
    pageProductId = parsed.searchParams.get('id') || '';
  } else if (platform === 'tmall' && hostname === 'detail.tmall.com'
    && parsed.pathname === '/item.htm') {
    pageProductId = parsed.searchParams.get('id') || '';
  }
  if (!pageProductId || pageProductId.normalize('NFKC').trim() !== sourceProductId) return null;
  return {
    tabId: sender.tab.id,
    documentId: sender.documentId,
    frameId: 0,
  };
}

function precisionSourceProductUrl(value) {
  let url;
  try { url = new URL(value); } catch { return null; }
  if (url.protocol !== 'https:' || url.hash) return null;
  const match = url.pathname.match(/^\/offer\/([^/]+)\.html$/u);
  let productId;
  try { productId = match ? decodeURIComponent(match[1]) : url.searchParams.get('goods_id') || url.searchParams.get('id'); } catch { return null; }
  if (!productId) return null;
  for (const platform of ['1688', 'pdd', 'taobao', 'tmall']) {
    if (sourcePageUrlMatches(platform, productId, value)) return { sourcePlatform: platform, sourceProductId: productId };
  }
  return null;
}
function getPrecisionSourceAdmission() {
  if (precisionSourceAdmission) return precisionSourceAdmission;
  const factory = globalThis.SS_ERP_PRECISION_SOURCE_ADMISSION;
  if (!factory) throw new Error('精铺来源会话模块未加载');
  precisionSourceAdmission = factory.create({
    runtimeId: chrome.runtime.id,
    getTab: (tabId) => chrome.tabs.get(tabId),
    sendToSourcePage: (tabId, message, options) => chrome.tabs.sendMessage(tabId, message, options),
    readDevice: async () => {
      const device = await readExtensionDeviceStatus(true);
      if (device.endpoint !== packagedErpDeviceBaseUrl()) throw new Error('设备 ERP origin 不匹配');
      return device;
    },
    resolveProductUrl: precisionSourceProductUrl,
    randomNonce: () => Array.from(crypto.getRandomValues(new Uint8Array(24)), (byte) => byte.toString(16).padStart(2, '0')).join(''),
    now: () => Date.now(),
  });
  return precisionSourceAdmission;
}
async function validatePrecisionMediaContext({ frame, source, context }) {
  const currentSource = await getPrecisionSourceAdmission().resolveSource(frame);
  if (JSON.stringify(currentSource) !== JSON.stringify(source)) throw new Error('来源或设备会话已变化');
  const handoff = await readPersistedSourceWorkflowHandoff(source.sourcePlatform, source.sourceProductId);
  if (!handoff || handoff.snapshotId !== context.sourceCaptureSnapshotId || handoff.supplyGoodsId !== context.supplyGoodsId) {
    throw new Error('来源快照已变化，请重新读取');
  }
  const status = await getSourceListingWorkflowClient().getStatus({ snapshotId: handoff.snapshotId, supplyGoodsId: handoff.supplyGoodsId });
  const listing = currentSourceListingContext(status, context.workflowId);
  if (status?.status?.snapshot?.current !== true || !listing || listing.shopId !== context.shopId
    || listing.revision !== context.draftRevision || listing.draftVersion !== context.draftVersion) throw new Error('草稿媒体上下文已变化');
  const decision = await getByokWorkbenchLaunchClient().resolve({
    sourcePlatform: source.sourcePlatform, sourceProductId: source.sourceProductId,
    sourceCaptureSnapshotId: handoff.snapshotId, supplyGoodsId: handoff.supplyGoodsId,
    shopId: listing.shopId, workflowId: listing.listingWorkflowId, draftRevision: listing.revision, draftVersion: listing.draftVersion,
    preferredSkuKey: context.skuKey, selectionKind: 'EXPLICIT',
  });
  if (!decision || !['READY', 'REVIEW_PUBLISH_ONLY'].includes(decision.state) || !decision.context) throw new Error('服务器未批准图片上下文');
  return decision.context;
}
function getPrecisionFrameRegistry() {
  if (precisionFrameRegistry) return precisionFrameRegistry;
  const factory = globalThis.SS_ERP_PRECISION_FRAME_REGISTRATION;
  const sessionApi = globalThis.SS_ERP_BYOK_WORKBENCH_LAUNCH_SESSION;
  if (!factory || !sessionApi) throw new Error('精铺扩展会话模块未加载');
  precisionFrameRegistry = factory.createRegistry({ runtimeId: chrome.runtime.id, sessionStorage: chrome.storage.session,
    // 2026-11 诊断埋点：resolveSource 失败时把具体 code 打出来，
    // 否则上层只会看到 SS_ERP_RUNTIME_MESSAGE_HANDLER_FAILED，无法定位。
    resolveSource: async (frame) => {
      try {
        return await getPrecisionSourceAdmission().resolveSource(frame);
      } catch (error) {
        console.error('[SSERP-DIAG] resolveSource failed:',
          (error && error.code) || (error && error.name) || String(error),
          '|', (error && error.message) || '',
          '| frame=', JSON.stringify(frame));
        throw error;
      }
    },
    validateMediaContext: validatePrecisionMediaContext, normalizeMediaContext: sessionApi.normalizeContext,
    now: () => Date.now() });
  return precisionFrameRegistry;
}

async function assertSourceAiWorkbenchPageCurrent(value) {
  const sourceSender = value && value.sourceSender;
  const request = value && value.request;
  let tab;
  try {
    tab = await chrome.tabs.get(sourceSender && sourceSender.tabId);
  } catch (_error) {
    tab = null;
  }
  const url = tab && (tab.pendingUrl || tab.url);
  const identity = sourceAiWorkbenchSenderIdentity({
    frameId: 0,
    documentId: sourceSender && sourceSender.documentId,
    url,
    tab: { id: tab && tab.id, url },
  }, request && request.sourcePlatform, request && request.sourceProductId);
  if (!identity || identity.tabId !== sourceSender.tabId
    || identity.documentId !== sourceSender.documentId) {
    const error = new Error('AI 图片工作台来源页面已变化');
    error.status = 409;
    throw error;
  }
  const launchContext = globalThis.SS_ERP_SOURCE_AI_WORKBENCH_LAUNCH_CONTEXT;
  if (!launchContext || typeof launchContext.createLiveSelectionVerifier !== 'function') {
    throw new Error('AI 图片工作台来源选择验证不可用');
  }
  const verifyLiveSelection = launchContext.createLiveSelectionVerifier({
    sendMessage: (tabId, message, options) => chrome.tabs.sendMessage(
      tabId,
      message,
      options,
    ),
  });
  await verifyLiveSelection({
    sourceSender,
    sourceProductId: request && request.sourceProductId,
    sourceSelectionKey: value && value.sourceSelectionKey,
  });
}

const SOURCE_AI_WORKBENCH_BINDING_KEYS = [
  'sourcePlatform', 'sourceProductId', 'sourceCaptureSnapshotId', 'supplyGoodsId',
  'shopId', 'workflowId', 'draftRevision', 'draftVersion',
];

function sourceAiWorkbenchChoiceBinding(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)
    || Object.keys(value).length !== SOURCE_AI_WORKBENCH_BINDING_KEYS.length
    || !SOURCE_AI_WORKBENCH_BINDING_KEYS.every((key) => Object.prototype.hasOwnProperty.call(value, key))) {
    return null;
  }
  const binding = {
    sourcePlatform: sourceWorkflowPlatform(value.sourcePlatform),
    sourceProductId: sourceWorkflowHandoffText(value.sourceProductId, 200),
    sourceCaptureSnapshotId: sourceWorkflowHandoffText(value.sourceCaptureSnapshotId, 200),
    supplyGoodsId: sourceWorkflowHandoffText(value.supplyGoodsId, 200),
    shopId: sourceWorkflowHandoffText(value.shopId, 200),
    workflowId: sourceWorkflowHandoffText(value.workflowId, 200),
    draftRevision: value.draftRevision,
    draftVersion: value.draftVersion,
  };
  return Object.values(binding).every(Boolean)
    && Number.isSafeInteger(binding.draftRevision) && binding.draftRevision > 0
    && Number.isSafeInteger(binding.draftVersion) && binding.draftVersion > 0
    ? binding : null;
}

async function openAuthoritativeSourceAiWorkbench(message, sender, embedded = false) {
  const allowedMessageKeys = new Set([
    'type', 'platform', 'sourceProductId', 'listingWorkflowId', 'preferredSkuKey',
    'choiceBinding', 'sourceSelectionKey', 'promptDraft',
  ]);
  if (!message || (Object.keys(message).length !== 7 && Object.keys(message).length !== 8)
    || Object.keys(message).some((key) => !allowedMessageKeys.has(key))
    || ![
      'type', 'platform', 'sourceProductId', 'listingWorkflowId', 'preferredSkuKey', 'choiceBinding',
      'sourceSelectionKey',
    ].every(
      (key) => Object.prototype.hasOwnProperty.call(message, key),
    )) {
    throw new Error('AI 图片工作台启动请求无效');
  }
  const sourceProductId = sourceWorkflowHandoffText(message.sourceProductId, 200);
  const platform = sourceWorkflowPlatform(message.platform);
  const requestedListingWorkflowId = sourceWorkflowHandoffText(message.listingWorkflowId, 200);
  const preferredSkuKey = message.preferredSkuKey === null
    ? null : sourceWorkflowHandoffText(message.preferredSkuKey, 500);
  const choiceBinding = message.choiceBinding === null
    ? null : sourceAiWorkbenchChoiceBinding(message.choiceBinding);
  const sourceSelectionKey = message.sourceSelectionKey === null
    ? null : sourceWorkflowHandoffText(message.sourceSelectionKey, 500);
  const promptDraft = message.promptDraft === undefined || message.promptDraft === null
    ? null : message.promptDraft;
  let normalizedPromptDraft = null;
  if (promptDraft !== null) {
    const promptApi = globalThis.SS_ERP_DONOR_PROMPT_HANDOFF;
    if (!promptApi || typeof promptApi.parseDraft !== 'function') {
      throw new Error('AI 图片工作台提示词交接不可用');
    }
    try { normalizedPromptDraft = promptApi.parseDraft(promptDraft); } catch {
      throw new Error('AI 图片工作台提示词无效');
    }
  }
  const sourceSender = sourceAiWorkbenchSenderIdentity(sender, platform, sourceProductId);
  if (!sourceProductId || !platform || !requestedListingWorkflowId || !sourceSender
    || (message.preferredSkuKey !== null && !preferredSkuKey)
    || (message.choiceBinding !== null && !choiceBinding)
    || (message.sourceSelectionKey !== null && !sourceSelectionKey)
    || (!choiceBinding && preferredSkuKey !== sourceSelectionKey)
    || (choiceBinding && !preferredSkuKey)) {
    throw new Error('AI 图片工作台只能从当前货源商品页启动');
  }
  try {
    const handoff = await readPersistedSourceWorkflowHandoff(platform, sourceProductId);
    if (!handoff || handoff.sourceProductId !== sourceProductId || handoff.platform !== platform) {
      return { state: 'stale' };
    }
    const current = await getSourceListingWorkflowClient().getStatus({
      snapshotId: handoff.snapshotId,
      supplyGoodsId: handoff.supplyGoodsId,
    });
    if (current && ['unpaired', 'scope_required', 'authorization_required'].includes(current.state)) {
      return { state: 'unavailable', reason: 'device_session_unavailable' };
    }
    const listing = currentSourceListingContext(current, requestedListingWorkflowId);
    if (!listing) return { state: 'stale' };
    const currentBinding = {
      sourcePlatform: platform,
      sourceProductId,
      sourceCaptureSnapshotId: handoff.snapshotId,
      supplyGoodsId: handoff.supplyGoodsId,
      shopId: listing.shopId,
      workflowId: listing.listingWorkflowId,
      draftRevision: listing.revision,
      draftVersion: listing.draftVersion,
    };
    if (choiceBinding && SOURCE_AI_WORKBENCH_BINDING_KEYS.some(
      (key) => choiceBinding[key] !== currentBinding[key],
    )) return { state: 'stale' };
    const dispatcher = getByokWorkbenchRuntimeDispatcher();
    const result = await dispatcher[embedded ? 'openEmbeddedFromSource' : 'openFromSource']({
      request: {
        ...currentBinding,
        preferredSkuKey,
        selectionKind: choiceBinding ? 'EXPLICIT' : 'HINT',
      },
      sourceSender,
      sourceSelectionKey,
    });
    const resolvedSkuKey = preferredSkuKey
      || sourceWorkflowHandoffText(result && result.resolvedSkuKey, 500);
    if (normalizedPromptDraft !== null && result && ['workbench_opened', 'workbench_focused'].includes(result.state)
      && Number.isSafeInteger(result.tabId) && resolvedSkuKey) {
      await getDonorPromptHandoffStore().stage({
        tabId: result.tabId,
        binding: { ...currentBinding, skuKey: resolvedSkuKey },
        draft: normalizedPromptDraft,
      });
      try {
        await chrome.tabs.sendMessage(result.tabId, {
          type: 'ss-erp:donor-prompt-prefill-ready',
        });
      } catch (_error) {}
    }
    return result;
  } catch (error) {
    if (Number(error && error.status) === 409) return { state: 'stale' };
    if (Number(error && error.status) === 403
      || ['unpaired', 'scope_required', 'authorization_required'].includes(
        String(error && error.state || '')
      )) {
      return { state: 'unavailable', reason: 'device_session_unavailable' };
    }
    throw error;
  }
}

let erpSourceImageLauncher = null;
let erpSourcePrecisionLauncher = null;
function getErpSourcePrecisionLauncher() {
  if (erpSourcePrecisionLauncher) return erpSourcePrecisionLauncher;
  const factory = globalThis.SS_ERP_ERP_SOURCE_PRECISION_LAUNCH;
  if (!factory) throw new Error('精铺 ERP 入口模块未加载');
  erpSourcePrecisionLauncher = factory.createLauncher({
    runtimeId: chrome.runtime.id, tabs: chrome.tabs, sessionStorage: chrome.storage.session,
    resolveProductUrl: precisionSourceProductUrl,
    verifyErpSourceAuthority: async ({ erpSourceAuthority, sourceTabId, sourceDocumentId }) => {
      await assertErpSourceDeviceAuthority(erpSourceAuthority);
      const response = await chrome.tabs.sendMessage(sourceTabId, { type: 'ss-erp:erp-source-launch-current' },
        { frameId: 0, documentId: sourceDocumentId });
      return response?.ok === true && response.origin === erpSourceAuthority.webOrigin;
    },
    verifySourceDocument: async ({ tabId, documentId, context }) => {
      const response = await chrome.tabs.sendMessage(tabId, { type: 'ss-erp:precision-erp-workbench-current' },
        { frameId: 0, documentId });
      return response?.ok === true && response.workflowId === context.workflowId
        && response.draftRevision === context.draftRevision && response.draftVersion === context.draftVersion;
    },
    loadBinding: async (context) => {
      const client = getSourceListingWorkflowClient();
      const result = await client.getStatus({ snapshotId: context.sourceCaptureSnapshotId, supplyGoodsId: context.supplyGoodsId });
      const listing = currentSourceListingContext(result, context.workflowId);
      if (result?.state !== 'ready' || result.status?.snapshot?.current !== true || !listing
        || listing.shopId !== context.shopId || listing.revision !== context.draftRevision || listing.draftVersion !== context.draftVersion) {
        throw new Error('精铺启动草稿已变化');
      }
      const binding = { snapshotId: context.sourceCaptureSnapshotId, supplyGoodsId: context.supplyGoodsId,
        shopId: context.shopId, listingWorkflowId: context.workflowId, draftRevision: context.draftRevision, draftVersion: context.draftVersion };
      const read = await client.readDraftEditor(binding);
      if (read?.state !== 'ready' || !read.editor || !Object.keys(binding).every(key => read.editor.binding[key] === binding[key])
        || ![...read.editor.selectedSkuKeys, ...(read.editor.offerRows?.rows || []).map(row => row.rowKey)].includes(context.skuKey)) {
        throw new Error('精铺启动 SKU 或草稿版本已变化');
      }
      const handoff = createSourceWorkflowHandoff({ supplyGoodsId: context.supplyGoodsId,
        snapshotId: context.sourceCaptureSnapshotId, snapshotVersion: result.status.snapshot.version }, context.sourceProductId, context.sourcePlatform);
      if (!handoff) throw new Error('精铺启动快照不可用');
      return { context, handoff };
    },
    persistHandoff: persistSourceWorkflowHandoff,
  });
  return erpSourcePrecisionLauncher;
}
function getErpSourceImageLauncher() {
  if (erpSourceImageLauncher) return erpSourceImageLauncher;
  const api = globalThis.SS_ERP_ERP_SOURCE_IMAGE_LAUNCH;
  const defaults = globalThis.SS_ERP_DEPLOYMENT_DEFAULTS || {};
  if (!api || typeof api.createLauncher !== 'function') throw new Error('ERP 图片扩展入口不可用');
  erpSourceImageLauncher = api.createLauncher({
    runtimeId: chrome.runtime.id,
    apiOrigin: packagedErpDeviceBaseUrl(),
    erpOrigins: [defaults.erpBaseUrl, defaults.erpAdminBaseUrl, defaults.erpApiBaseUrl]
      .filter(Boolean).map(value => new URL(value).origin),
    readDevice: () => readExtensionDeviceStatus(true),
    isSenderCurrent: async (source) => {
      try {
        const response = await chrome.tabs.sendMessage(source.tabId, { type: 'ss-erp:erp-source-launch-current' },
          { frameId: 0, documentId: source.documentId });
        return response?.ok === true && response.origin === source.origin;
      } catch { return false; }
    },
    consumeGrant: async (launchToken) => {
      const response = await getByokDeviceTransport().post('/api/extension-device/erp-launch-grants/consume',
        { launchToken }, { requiredScope: 'media:execute' });
      if (response?.state !== 'response' || response.body?.code !== 1 || !response.body.data) {
        const code = /^ERP_LAUNCH_[A-Z_]{1,80}$/.test(response?.body?.errorCode || '')
          ? response.body.errorCode : 'ERP_SOURCE_LAUNCH_UNAVAILABLE';
        throw Object.assign(new Error(code), { code });
      }
      return response.body.data;
    },
    resolveWorkbench: async () => { throw new Error('旧版工作台已退役，请使用精铺上架通道'); },
    openWorkbench: async () => { throw new Error('旧版工作台已退役，请使用精铺上架通道'); },
    openEditor: openErpSourceMediaEditor,
  });
  return erpSourceImageLauncher;
}

async function assertErpSourceDeviceAuthority(value) {
  const api = globalThis.SS_ERP_ERP_SOURCE_IMAGE_LAUNCH;
  const authority = api && typeof api.normalizeAuthority === 'function' ? api.normalizeAuthority(value) : null;
  const device = await readExtensionDeviceStatus(true);
  if (!authority || device.state !== 'paired' || device.ownerUserId !== authority.ownerUserId
    || device.sessionId !== authority.deviceSessionId || device.endpoint !== authority.apiOrigin
    || authority.apiOrigin !== packagedErpDeviceBaseUrl()
    || !['listing:review', 'media:execute'].every(scope => device.scopes.includes(scope))) {
    throw new Error('ERP 图片编辑授权已变化，请从当前账号重新打开');
  }
}

async function openErpSourceMediaEditor(input) {
  const grant = input.grant;
  const binding = grant.launchRequest;
  const session = {
    platform: binding.sourcePlatform, sourceProductId: binding.sourceProductId,
    snapshotId: binding.sourceCaptureSnapshotId, supplyGoodsId: binding.supplyGoodsId,
    shopId: binding.shopId, listingWorkflowId: binding.workflowId,
    revision: binding.draftRevision, draftVersion: binding.draftVersion,
    operation: grant.mode, sourceMediaKeys: [...grant.sourceMediaKeys],
    target: grant.target,
    sourceTabId: input.sourceTabId, erpSourceAuthority: input.erpSourceAuthority,
  };
  const authority = await loadFrozenSourceMediaEditorAuthority(session, true);
  return getSourceMediaEditorCoordinator().open({ ...session,
    preparedSource: authority.prepared ? sourceMediaEditorPreparedSnapshot(authority.prepared) : null });
}

async function loadAuthoritativeSourceAiImageSuiteProjection(message) {
  const sourceProductId = sourceWorkflowHandoffText(message?.sourceProductId, 200);
  const platform = sourceWorkflowPlatform(message?.platform);
  const requestedListingWorkflowId = sourceWorkflowHandoffText(
    message?.listingWorkflowId,
    200,
  );
  const handoff = await readPersistedSourceWorkflowHandoff(platform, sourceProductId);
  if (!handoff || !sourceProductId || !platform || !requestedListingWorkflowId
    || handoff.sourceProductId !== sourceProductId || handoff.platform !== platform) {
    throw new Error('ERP AI 主图/套图上下文无效，请刷新后重试');
  }
  const client = getSourceListingWorkflowClient();
  // The content script supplies only page identity. Re-read every mutable authority layer.
  const current = await client.getStatus({
    snapshotId: handoff.snapshotId,
    supplyGoodsId: handoff.supplyGoodsId,
  });
  const listing = currentSourceListingContext(current, requestedListingWorkflowId);
  if (!listing) throw new Error('ERP 商品草稿状态已变化，请刷新后重试');
  const result = await client.getAiImageSuite({
    snapshotId: handoff.snapshotId,
    supplyGoodsId: handoff.supplyGoodsId,
    shopId: listing.shopId,
    listingWorkflowId: listing.listingWorkflowId,
    draftRevision: listing.revision,
    draftVersion: listing.draftVersion,
  });
  if (!result || result.state !== 'ready' || !result.projection) {
    throw new Error('ERP AI 主图/套图状态暂不可用');
  }
  return { handoff, client, listing, result };
}

function sourceAiImageSuitePlanBinding(authority) {
  return {
    snapshotId: authority.handoff.snapshotId,
    supplyGoodsId: authority.handoff.supplyGoodsId,
    shopId: authority.listing.shopId,
    listingWorkflowId: authority.listing.listingWorkflowId,
    draftRevision: authority.listing.revision,
    draftVersion: authority.listing.draftVersion,
  };
}

async function sourceAiImageSuiteOperationKey(prefix, value) {
  const bytes = new TextEncoder().encode(JSON.stringify(value));
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  return prefix + Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

async function executeAuthoritativeSourceAiImageSuitePlan(message) {
  const creativeBrief = message.creativeBrief === undefined ? undefined
    : globalThis.SS_ERP_HOSTED_AI_IMAGE_SUITE_WORKBENCH_CLIENT.normalizeCreativeBrief(message.creativeBrief);
  const candidateMediaKeys = message.candidateMediaKeys === undefined ? undefined
    : globalThis.SS_ERP_HOSTED_AI_IMAGE_SUITE_WORKBENCH_CLIENT.normalizeCandidateMediaKeys(message.candidateMediaKeys);
  const authority = await loadAuthoritativeSourceAiImageSuiteProjection(message);
  if (authority.result.projection.plan !== null) {
    throw new Error('ERP AI 主图/套图计划已存在，请刷新后继续');
  }
  const binding = sourceAiImageSuitePlanBinding(authority);
  const client = createHostedAiImageSuiteWorkbenchClient();
  const createIdempotencyKey = await sourceAiImageSuiteOperationKey(
    'source-ai-plan-create:',
    { action: 'CREATE_PLAN', binding },
  );
  const created = await client.createPlan({
    binding,
    idempotencyKey: createIdempotencyKey,
    galleryGoals: message.galleryGoals === undefined ? ['scene'] : message.galleryGoals,
    ...(creativeBrief === undefined ? {} : { creativeBrief }),
    ...(candidateMediaKeys === undefined ? {} : { candidateMediaKeys }),
  });
  if (!created || !created.plan
    || !['PENDING', 'APPROVED'].includes(created.plan.reviewStatus)) {
    throw new Error('ERP AI 主图/套图计划创建结果无效');
  }
  if (created.replayed === true && created.plan.reviewStatus === 'APPROVED') {
    return {
      handoff: authority.handoff,
      result: { state: 'completed', action: 'CREATE_AND_REVIEW_PLAN', replay: true },
    };
  }
  const reviewIdempotencyKey = await sourceAiImageSuiteOperationKey(
    'source-ai-plan-review:',
    { action: 'REVIEW_PLAN', binding, planId: created.plan.id, revision: created.plan.revision },
  );
  const reviewed = await client.reviewPlan({
    binding,
    planId: created.plan.id,
    expectedRevision: created.plan.revision,
    operationKey: reviewIdempotencyKey,
    decision: 'APPROVE',
    note: 'source product page explicit plan approval',
  });
  if (!reviewed || !reviewed.plan || reviewed.plan.reviewStatus !== 'APPROVED') {
    throw new Error('ERP AI 主图/套图计划审核结果无效');
  }
  return {
    handoff: authority.handoff,
    result: {
      state: 'completed',
      action: 'CREATE_AND_REVIEW_PLAN',
      replay: Boolean(created.replayed && reviewed.replayed),
    },
  };
}

const sourceWorkbenchPublishControllers = new Map();
async function executeSourceWorkbenchPublish(message, sender) {
  const fields = ['type', 'platform', 'sourceProductId', 'listingWorkflowId', 'action'];
  if (message?.action === 'CONFIRM') fields.push('previewHash');
  if (!message || Object.keys(message).length !== fields.length || Object.keys(message).some((key) => !fields.includes(key))) {
    throw new Error('上传请求字段无效');
  }
  const platform = sourceWorkflowPlatform(message.platform);
  const sourceProductId = sourceWorkflowHandoffText(message.sourceProductId, 200);
  const identity = sourceAiWorkbenchSenderIdentity(sender, platform, sourceProductId);
  if (!identity) throw new Error('请从当前来源商品页上传');
  const controllerKey = JSON.stringify([platform, sourceProductId, identity.tabId, identity.documentId]);
  let controller = sourceWorkbenchPublishControllers.get(controllerKey);
  if (!controller) {
    if (sourceWorkbenchPublishControllers.size >= 8) throw new Error('已有较多上传上下文，请先完成原任务的状态核对');
    const factory = globalThis.SS_ERP_SOURCE_WORKBENCH_PUBLISH_CONTROLLER;
    if (!factory) throw new Error('上传适配尚未加载');
    controller = factory.create({
      coordinator: getWorkbenchListingPublishCoordinator(),
      loadBasis: async (listingWorkflowId) => {
        const handoff = await readPersistedSourceWorkflowHandoff(platform, sourceProductId);
        if (!handoff || handoff.platform !== platform || handoff.sourceProductId !== sourceProductId) throw new Error('请先采集当前商品');
        const client = getSourceListingWorkflowClient();
        const status = await client.getStatus({ snapshotId: handoff.snapshotId, supplyGoodsId: handoff.supplyGoodsId });
        if (status?.state !== 'ready' || status.status?.snapshot?.current !== true) throw new Error('来源快照已变化，请重新采集');
        const listing = currentSourceListingContext(status, listingWorkflowId);
        if (!listing) throw new Error('所选店铺草稿已变化');
        const read = await client.readDraftEditor({ snapshotId: handoff.snapshotId, supplyGoodsId: handoff.supplyGoodsId,
          shopId: listing.shopId, listingWorkflowId: listing.listingWorkflowId,
          draftRevision: listing.revision, draftVersion: listing.draftVersion });
        if (read?.state !== 'ready' || !read.editor) throw new Error('无法读取上传草稿');
        const editor = read.editor;
        return { binding: { shopId: editor.binding.shopId, workflowId: editor.binding.listingWorkflowId,
          draftRevision: editor.binding.draftRevision, draftVersion: editor.binding.draftVersion },
          selectedSkuKeys: editor.selectedSkuKeys, mediaAssignments: editor.mediaAssignments,
          stage: editor.stage, validation: editor.validation };
      },
    });
    sourceWorkbenchPublishControllers.set(controllerKey, controller);
  }
  return controller.execute({ listingWorkflowId: message.listingWorkflowId, action: message.action,
    ...(message.action === 'CONFIRM' ? { previewHash: message.previewHash } : {}) });
}

async function executeAuthoritativeSourceAiImageSuiteCommand(message) {
  const allowedKeys = new Set([
    'type', 'sourceProductId', 'platform', 'listingWorkflowId',
    'action', 'slotId', 'slotKey', 'decision', 'costConfirmed', 'intentWitness',
    'creativeBrief',
    'candidateMediaKeys',
    'quoteWitness',
    'galleryGoals',
  ]);
  if (!message || typeof message !== 'object' || Array.isArray(message)
    || Object.keys(message).some((key) => !allowedKeys.has(key))) {
    throw new Error('ERP AI 主图/套图请求字段无效');
  }
  const action = typeof message.action === 'string' ? message.action : '';
  if (message.galleryGoals !== undefined && (action !== 'CREATE_AND_REVIEW_PLAN'
    || !Array.isArray(message.galleryGoals) || message.galleryGoals.length !== 0)) throw new Error('ERP AI 主图计划字段无效');
  if (message.quoteWitness !== undefined && action !== 'START') throw new Error('ERP AI 主图/套图请求字段无效');
  if ((Object.prototype.hasOwnProperty.call(message, 'creativeBrief') || Object.prototype.hasOwnProperty.call(message, 'candidateMediaKeys'))
    && action !== 'CREATE_AND_REVIEW_PLAN') {
    throw new Error('ERP AI 主图/套图请求字段无效');
  }
  if (!['CREATE_AND_REVIEW_PLAN', 'START', 'CONTINUE', 'CANCEL', 'RETRY_SLOT', 'REVIEW_SLOT', 'APPLY_SLOT']
    .includes(action)) {
    throw new Error('ERP AI 主图/套图操作无效');
  }
  const rawSlotId = message.slotId;
  const slotId = rawSlotId == null ? null : sourceWorkflowHandoffText(rawSlotId, 200);
  if (rawSlotId != null && (typeof rawSlotId !== 'string' || slotId !== rawSlotId)) {
    throw new Error('ERP AI 主图/套图槽位无效');
  }
  const rawSlotKey = message.slotKey;
  const slotKey = rawSlotKey == null ? null : sourceWorkflowHandoffText(rawSlotKey, 1024);
  if (rawSlotKey != null && (typeof rawSlotKey !== 'string' || slotKey !== rawSlotKey)) {
    throw new Error('ERP AI 主图/套图槽位无效');
  }
  if (slotId !== null && slotKey !== null) {
    throw new Error('ERP AI 主图/套图槽位无效');
  }
  const decision = message.decision == null ? null : message.decision;
  if (decision !== null && decision !== 'APPROVE' && decision !== 'REJECT') {
    throw new Error('ERP AI 主图/套图审核决定无效');
  }
  if (message.costConfirmed !== undefined && typeof message.costConfirmed !== 'boolean') {
    throw new Error('ERP AI 主图/套图费用确认无效');
  }
  const costConfirmed = message.costConfirmed === true;
  const validShape = action === 'CREATE_AND_REVIEW_PLAN'
    ? slotId === null && slotKey === null && decision === null && !costConfirmed
      && message.intentWitness === undefined
    : action === 'START'
    ? slotId === null && slotKey === null && decision === null && costConfirmed
    : action === 'CONTINUE' || action === 'CANCEL'
      ? slotId === null && slotKey === null && decision === null && !costConfirmed
      : action === 'RETRY_SLOT'
        ? Boolean(slotId || slotKey) && decision === null && costConfirmed
        : action === 'REVIEW_SLOT'
          ? Boolean(slotId || slotKey) && Boolean(decision) && !costConfirmed
          : Boolean(slotId || slotKey) && decision === null && !costConfirmed;
  if (!validShape) throw new Error('ERP AI 主图/套图请求字段无效');

  if (action === 'CREATE_AND_REVIEW_PLAN') {
    return executeAuthoritativeSourceAiImageSuitePlan(message);
  }

  const authority = await loadAuthoritativeSourceAiImageSuiteProjection(message);
  if (message.quoteWitness !== undefined) {
    const quote = message.quoteWitness;
    const preview = authority.result.projection?.plan?.preview;
    if (!quote || typeof quote !== 'object' || Array.isArray(quote)
      || Object.keys(quote).length !== 4 || Object.keys(quote).some((key) => !['previewHash', 'currency', 'itemCount', 'maxCostMinor'].includes(key))
      || !preview || !/^[a-f0-9]{64}$/u.test(quote.previewHash) || quote.previewHash !== preview.hash
      || quote.currency !== (preview.currency || 'USD') || quote.itemCount !== preview.itemCount
      || quote.maxCostMinor !== preview.maximumCostCents) throw new Error('套图报价或计划已变化，请重新读取后确认');
  }
  const intentContract = globalThis.SS_ERP_LISTING_WORKFLOW_CLIENT;
  if (!intentContract
    || typeof intentContract.createAiImageSuiteIntentWitness !== 'function'
    || typeof intentContract.matchesAiImageSuiteIntentWitness !== 'function') {
    throw new Error('ERP AI 主图/套图意图校验不可用');
  }
  let resolvedSlotId = slotId;
  if (!resolvedSlotId && slotKey) {
    const suiteSlots = authority.result.projection?.suite?.slots;
    const matchingSlot = Array.isArray(suiteSlots)
      ? suiteSlots.find((slot) => slot && slot.slotKey === slotKey)
      : null;
    resolvedSlotId = matchingSlot && sourceWorkflowHandoffText(matchingSlot.id, 200);
    if (!resolvedSlotId) throw new Error('ERP AI 主图/套图槽位已变化，请刷新后重试');
  }
  let expectedIntentWitness;
  try {
    expectedIntentWitness = intentContract.createAiImageSuiteIntentWitness({
      projection: authority.result.projection,
      action,
      slotId: resolvedSlotId,
      decision,
    });
  } catch {
    throw new Error('ERP AI 主图/套图状态已变化，请刷新并重新确认');
  }
  if (message.intentWitness !== undefined
    && !intentContract.matchesAiImageSuiteIntentWitness(
      message.intentWitness,
      expectedIntentWitness,
    )) {
    throw new Error('ERP AI 主图/套图状态已变化，请刷新并重新确认');
  }
  const input = {
    projection: authority.result.projection,
    action,
    costConfirmed,
  };
  if (resolvedSlotId) input.slotId = resolvedSlotId;
  if (decision) input.decision = decision;
  const result = await authority.client.executeAiImageSuiteCommand(input);
  return { handoff: authority.handoff, result };
}

async function assignAuthoritativeSourceAiImageSuite(message) {
  const authority = await loadAuthoritativeSourceAiImageSuiteProjection(message);
  const binding = sourceAiImageSuitePlanBinding(authority);
  const client = createHostedAiImageSuiteWorkbenchClient();
  const projected = await client.loadSuite(binding);
  const slots = projected && projected.suite && Array.isArray(projected.suite.slots)
    ? projected.suite.slots : [];
  const intents = slots.map((slot) => slot.applyIntent).filter(Boolean);
  if (!intents.length) throw new Error('尚无全部已审核候选可写入草稿');
  const basis = JSON.stringify({ binding, intents: intents.map((intent) => ({
    slotId: intent.slotId, expectedSlotRevision: intent.commandTemplate.expectedSlotRevision,
    outputAssetId: intent.commandTemplate.outputAssetId,
  })) });
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(
    'source-ai-assignment:' + basis,
  ));
  const key = 'hosted-assignment-batch-' + Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, '0')).join('');
  const result = await client.assignApprovedOutputs({
    intents,
    assignmentStartOrdinal: 0,
    idempotencyKey: key,
  });
  return { handoff: authority.handoff, result };
}

function sourcePageUrlMatches(platform, sourceProductId, value) {
  const normalizedProductId = sourceWorkflowHandoffText(sourceProductId, 200);
  if (!normalizedProductId || typeof value !== 'string') return false;
  let parsed;
  try { parsed = new URL(value); } catch { return false; }
  if (parsed.protocol !== 'https:' || parsed.hash) return false;
  const hostname = parsed.hostname.toLowerCase();
  let pageProductId = '';
  if (platform === '1688' && (hostname === '1688.com' || hostname.endsWith('.1688.com'))) {
    const match = parsed.pathname.match(/^\/offer\/([^/]+)\.html$/u);
    if (match) {
      try { pageProductId = decodeURIComponent(match[1]); } catch { return false; }
    }
  } else if (platform === 'pdd' && (
    hostname === 'pinduoduo.com' || hostname.endsWith('.pinduoduo.com')
    || hostname === 'yangkeduo.com' || hostname.endsWith('.yangkeduo.com')
  ) && parsed.pathname === '/goods.html') {
    pageProductId = parsed.searchParams.get('goods_id') || '';
  } else if (platform === 'taobao' && hostname === 'item.taobao.com'
    && parsed.pathname === '/item.htm') {
    pageProductId = parsed.searchParams.get('id') || '';
  } else if (platform === 'tmall' && hostname === 'detail.tmall.com'
    && parsed.pathname === '/item.htm') {
    pageProductId = parsed.searchParams.get('id') || '';
  }
  return pageProductId.normalize('NFKC').trim() === normalizedProductId;
}

async function executeSourceMediaCreateWorkflow(input) {
  const client = input?.client;
  const shopId = sourceWorkflowHandoffText(input?.shopId, 200);
  const listingWorkflowId = sourceWorkflowHandoffText(input?.listingWorkflowId, 200);
  const revision = Number(input?.revision);
  const draftVersion = Number(input?.draftVersion);
  const operation = ['IMAGE_TO_IMAGE', 'FULL_EDIT', 'INPAINT'].includes(input?.operation)
    ? input.operation
    : '';
  const maximumSources = operation === 'IMAGE_TO_IMAGE' ? 4 : 1;
  const sourceMediaKeys = Array.isArray(input?.sourceMediaKeys)
    ? input.sourceMediaKeys.map((value) => sourceWorkflowHandoffText(value, 500))
    : [];
  const prompt = sourceWorkflowHandoffText(input?.prompt, 8000);
  const negativePrompt = String(input?.negativePrompt == null ? '' : input.negativePrompt)
    .normalize('NFKC').trim();
  const maskAssetId = input?.maskAssetId == null
    ? null
    : sourceWorkflowHandoffText(input.maskAssetId, 200);
  const attemptId = String(input?.attemptId || '').trim();
  if (!client || typeof client.createWorkflowCommand !== 'function'
    || !shopId || !listingWorkflowId
    || !Number.isSafeInteger(revision) || revision <= 0
    || !Number.isSafeInteger(draftVersion) || draftVersion <= 0 || !operation
    || !prompt || negativePrompt.length > 4000
    || sourceMediaKeys.length < 1 || sourceMediaKeys.length > maximumSources
    || sourceMediaKeys.some((value) => !value)
    || new Set(sourceMediaKeys).size !== sourceMediaKeys.length
    || !/^[a-f0-9]{64}$/.test(attemptId)
    || (operation === 'INPAINT' ? !maskAssetId : maskAssetId !== null)) {
    throw new Error('ERP 图片创建请求无效，请检查图片和指令');
  }
  const result = await client.createWorkflowCommand({
    shopId,
    listingWorkflowId,
    draftRevision: revision,
    draftVersion,
    operation,
    sourceMediaKeys,
    prompt,
    negativePrompt,
    maskAssetId,
    workflowOperationKey: 'extension-media-workflow:' + attemptId.slice(0, 32),
    ...(input.target !== undefined ? { target: input.target } : {}),
  });
  return { result };
}

function getSourceMediaEditorContract() {
  const contract = globalThis.SS_ERP_SOURCE_MEDIA_EDITOR_SESSION;
  if (!contract || typeof contract.normalizeSession !== 'function'
    || typeof contract.normalizeMaskCheckpoint !== 'function'
    || typeof contract.createNonce !== 'function'
    || typeof contract.bindSender !== 'function'
    || typeof contract.isBoundSender !== 'function') {
    throw new Error('ERP 局部重绘会话安全契约不可用');
  }
  return contract;
}

function getSourceMediaEditorCoordinator() {
  if (sourceMediaEditorCoordinator) return sourceMediaEditorCoordinator;
  const factory = globalThis.SS_ERP_SOURCE_MEDIA_EDITOR_COORDINATOR;
  if (!factory || typeof factory.createCoordinator !== 'function') {
    throw new Error('ERP 局部重绘会话编排契约不可用');
  }
  if (!chrome.storage?.session || typeof chrome.storage.session.get !== 'function'
    || typeof chrome.storage.session.set !== 'function') {
    throw new Error('浏览器不支持安全的临时编辑器存储');
  }
  sourceMediaEditorCoordinator = factory.createCoordinator({
    contract: getSourceMediaEditorContract(),
    storage: chrome.storage.session,
    windows: chrome.windows,
    tabs: chrome.tabs,
    runtime: chrome.runtime,
    crypto: globalThis.crypto,
    storageKey: SS_ERP_SOURCE_MEDIA_EDITOR_SESSIONS_KEY,
    ttlMs: SS_ERP_SOURCE_MEDIA_EDITOR_SESSION_TTL_MS,
    submitLeaseMs: SS_ERP_SOURCE_MEDIA_EDITOR_SUBMIT_LEASE_MS,
    minimumSubmitRemainingMs: SS_ERP_SOURCE_MEDIA_EDITOR_SUBMIT_MINIMUM_REMAINING_MS,
    limit: SS_ERP_SOURCE_MEDIA_EDITOR_SESSION_LIMIT,
    launchPath: 'pages/media-confirm-launch.html',
    editorPath: 'pages/media-editor.html',
  });
  return sourceMediaEditorCoordinator;
}

function registerSourceMediaEditorTabCleanup() {
  const lifecycle = globalThis.SS_ERP_SOURCE_MEDIA_EDITOR_LIFECYCLE;
  if (!lifecycle || typeof lifecycle.registerTabCleanup !== 'function') {
    console.warn('[SS ERP] source media editor tab cleanup is unavailable');
    return;
  }
  lifecycle.registerTabCleanup({
    tabs: chrome.tabs,
    getCoordinator: getSourceMediaEditorCoordinator,
    onError(error) {
      console.warn('[SS ERP] source media editor tab cleanup failed', error);
    },
  });
}

registerSourceMediaEditorTabCleanup();

function sourceMediaEditorOpenRequest(value, sender) {
  const allowedKeys = new Set([
    'type', 'sourceProductId', 'platform', 'snapshotId', 'supplyGoodsId', 'shopId',
    'listingWorkflowId', 'revision', 'draftVersion', 'operation', 'sourceMediaKeys',
  ]);
  if (!value || typeof value !== 'object' || Array.isArray(value)
    || Object.keys(value).some((key) => !allowedKeys.has(key))) return null;
  const operation = ['IMAGE_TO_IMAGE', 'FULL_EDIT', 'INPAINT'].includes(value.operation)
    ? value.operation
    : '';
  const maximumSources = operation === 'IMAGE_TO_IMAGE' ? 4 : 1;
  const sourceMediaKeys = Array.isArray(value.sourceMediaKeys)
    ? value.sourceMediaKeys.map((key) => sourceWorkflowHandoffText(key, 500))
    : [];
  const request = {
    sourceProductId: sourceWorkflowHandoffText(value.sourceProductId, 200),
    platform: sourceWorkflowPlatform(value.platform),
    snapshotId: sourceWorkflowHandoffText(value.snapshotId, 200),
    supplyGoodsId: sourceWorkflowHandoffText(value.supplyGoodsId, 200),
    shopId: sourceWorkflowHandoffText(value.shopId, 200),
    listingWorkflowId: sourceWorkflowHandoffText(value.listingWorkflowId, 200),
    revision: Number(value.revision),
    draftVersion: Number(value.draftVersion),
    operation,
    sourceMediaKeys,
    sourceTabId: Number(sender?.tab?.id),
  };
  if (!request.sourceProductId || !request.platform || !request.snapshotId
    || !request.supplyGoodsId || !request.shopId || !request.listingWorkflowId
    || !Number.isSafeInteger(request.revision) || request.revision <= 0
    || !Number.isSafeInteger(request.draftVersion) || request.draftVersion <= 0
    || !request.operation
    || request.sourceMediaKeys.length < 1 || request.sourceMediaKeys.length > maximumSources
    || request.sourceMediaKeys.some((key) => !key)
    || new Set(request.sourceMediaKeys).size !== request.sourceMediaKeys.length
    || !Number.isSafeInteger(request.sourceTabId) || request.sourceTabId < 0
    || sender?.frameId !== 0 || !sourceWorkflowHandoffText(sender?.documentId, 200)) return null;
  return request;
}

function sourceMediaEditorCapability(launch, operation, sourceMediaKeys) {
  const capability = launch && launch.contractVersion === 2
    && launch.operations && launch.operations[operation];
  const allowedSourceKeys = new Set(launch && launch.context
    && Array.isArray(launch.context.sourceInputs)
    ? launch.context.sourceInputs.map((item) => item.sourceMediaKey)
    : []);
  const maximumSources = operation === 'IMAGE_TO_IMAGE'
    ? Number(capability && capability.maxReferences)
    : 1;
  if (!launch || launch.state !== 'ready' || launch.contractVersion !== 2
    || !launch.context || !capability || capability.enabled !== true || capability.ready !== true
    || !Number.isSafeInteger(maximumSources) || maximumSources < 1
    || sourceMediaKeys.length > maximumSources
    || sourceMediaKeys.some((key) => !allowedSourceKeys.has(key))
    || (operation === 'INPAINT'
      && capability.maskSemantics !== 'WHITE_EDIT_BLACK_PRESERVE_V1')) {
    throw new Error('当前 AI 图片能力或来源图片已变化，请刷新后重试');
  }
  return capability;
}

function sourceMediaEditorPreparedSnapshot(prepared) {
  if (!prepared || prepared.state !== 'ready' || !prepared.sourceAsset) {
    throw new Error('局部重绘来源图片暂不可用');
  }
  return {
    sourceMediaKey: prepared.sourceMediaKey,
    sourceAssetId: prepared.sourceAsset.id,
    mimeType: prepared.sourceAsset.mimeType,
    width: prepared.sourceAsset.width,
    height: prepared.sourceAsset.height,
    maskSemantics: prepared.maskSemantics,
    maxMaskBytes: prepared.maxMaskBytes,
  };
}

function sameSourceMediaEditorPreparedSource(frozen, prepared) {
  if (!frozen || !prepared) return frozen === null && prepared === null;
  const latest = sourceMediaEditorPreparedSnapshot(prepared);
  return frozen.sourceMediaKey === latest.sourceMediaKey
    && frozen.sourceAssetId === latest.sourceAssetId
    && frozen.mimeType === latest.mimeType
    && frozen.width === latest.width
    && frozen.height === latest.height
    && frozen.maskSemantics === latest.maskSemantics
    && frozen.maxMaskBytes === latest.maxMaskBytes;
}

async function resolveSourceMediaEditorOpenAuthority(request) {
  const handoff = await readPersistedSourceWorkflowHandoff(
    request.platform,
    request.sourceProductId,
  );
  if (!handoff || handoff.sourceProductId !== request.sourceProductId
    || handoff.platform !== request.platform) {
    throw new Error('ERP 局部重绘上下文已变化，请刷新后重试');
  }
  const client = getSourceListingWorkflowClient();
  const current = await client.getStatus({
    snapshotId: handoff.snapshotId,
    supplyGoodsId: handoff.supplyGoodsId,
  });
  const listing = currentSourceListingContext(current, request.listingWorkflowId);
  if (!listing) throw new Error('ERP 商品草稿状态已变化，请刷新后重试');
  const launch = await client.getMediaLaunch({
    snapshotId: handoff.snapshotId,
    supplyGoodsId: handoff.supplyGoodsId,
    ...listing,
  });
  sourceMediaEditorCapability(launch, request.operation, request.sourceMediaKeys);
  if (launch.context.snapshotId !== request.snapshotId
    || launch.context.supplyGoodsId !== request.supplyGoodsId
    || launch.context.shopId !== request.shopId
    || launch.context.id !== request.listingWorkflowId
    || launch.context.revision !== request.revision
    || launch.context.draftVersion !== request.draftVersion) {
    throw new Error('ERP 商品草稿已变化，请刷新后重试');
  }
  const prepared = request.operation === 'INPAINT'
    ? await client.prepareMediaEditSource({
      snapshotId: launch.context.snapshotId,
      supplyGoodsId: launch.context.supplyGoodsId,
      shopId: launch.context.shopId,
      listingWorkflowId: launch.context.id,
      revision: launch.context.revision,
      draftVersion: launch.context.draftVersion,
      sourceMediaKey: request.sourceMediaKeys[0],
    })
    : null;
  const preparedSource = prepared ? sourceMediaEditorPreparedSnapshot(prepared) : null;
  return { handoff, client, listing, launch, prepared, preparedSource };
}

async function openSourceMediaEditor(request) {
  const authority = await resolveSourceMediaEditorOpenAuthority(request);
  const context = authority.launch.context;
  return getSourceMediaEditorCoordinator().open({
    platform: request.platform,
    sourceProductId: request.sourceProductId,
    snapshotId: context.snapshotId,
    supplyGoodsId: context.supplyGoodsId,
    shopId: context.shopId,
    listingWorkflowId: context.id,
    revision: context.revision,
    draftVersion: context.draftVersion,
    operation: request.operation,
    sourceMediaKeys: [...request.sourceMediaKeys],
    preparedSource: authority.preparedSource,
    sourceTabId: request.sourceTabId,
  });
}

async function loadFrozenSourceMediaEditorAuthority(session, preparingErpSource = false) {
  if (session.erpSourceAuthority) {
    if (!globalThis.SS_ERP_ERP_SOURCE_IMAGE_LAUNCH?.normalizeEditorTarget(session.target)) {
      throw new Error('ERP 图片编辑缺少冻结槽位，请从当前草稿重新打开');
    }
    await assertErpSourceDeviceAuthority(session.erpSourceAuthority);
  } else {
    if (preparingErpSource) throw new Error('ERP 图片编辑授权不可用');
    const handoff = await readPersistedSourceWorkflowHandoff(session.platform, session.sourceProductId);
    if (!handoff || handoff.sourceProductId !== session.sourceProductId
      || handoff.platform !== session.platform || handoff.snapshotId !== session.snapshotId
      || handoff.supplyGoodsId !== session.supplyGoodsId) {
      throw new Error('ERP 局部重绘上下文已变化，请从商品页重新发起');
    }
  }
  const client = getSourceListingWorkflowClient();
  const current = await client.getStatus({
    snapshotId: session.snapshotId,
    supplyGoodsId: session.supplyGoodsId,
  });
  const listing = currentSourceListingContext(current, session.listingWorkflowId);
  if (!listing || listing.shopId !== session.shopId
    || listing.revision !== session.revision
    || listing.draftVersion !== session.draftVersion) {
    throw new Error('ERP 商品草稿已变化，请从商品页重新发起');
  }
  const launch = await client.getMediaLaunch({
    snapshotId: session.snapshotId,
    supplyGoodsId: session.supplyGoodsId,
    shopId: session.shopId,
    listingWorkflowId: session.listingWorkflowId,
    revision: session.revision,
    draftVersion: session.draftVersion,
  });
  sourceMediaEditorCapability(launch, session.operation, session.sourceMediaKeys);
  const context = launch.context;
  if (context.snapshotId !== session.snapshotId
    || context.supplyGoodsId !== session.supplyGoodsId
    || context.shopId !== session.shopId
    || context.id !== session.listingWorkflowId
    || context.revision !== session.revision
    || context.draftVersion !== session.draftVersion) {
    throw new Error('ERP 局部重绘授权已变化，请从商品页重新发起');
  }
  const prepared = session.operation === 'INPAINT'
    ? await client.prepareMediaEditSource({
      snapshotId: session.snapshotId,
      supplyGoodsId: session.supplyGoodsId,
      shopId: session.shopId,
      listingWorkflowId: session.listingWorkflowId,
      revision: session.revision,
      draftVersion: session.draftVersion,
      sourceMediaKey: session.sourceMediaKeys[0],
      ...(session.target ? { target: session.target } : {}),
    })
    : null;
  if (!preparingErpSource && !sameSourceMediaEditorPreparedSource(session.preparedSource, prepared)) {
    throw new Error('局部重绘来源图片已变化，请从商品页重新发起');
  }
  if (session.erpSourceAuthority) await assertErpSourceDeviceAuthority(session.erpSourceAuthority);
  return { client, listing, launch, prepared };
}

async function readSourceMediaEditor(nonce, sender) {
  const session = await getSourceMediaEditorCoordinator().claim(nonce, sender);
  if (!session) throw new Error('局部重绘会话已失效，请从商品页重新发起');
  const authority = await loadFrozenSourceMediaEditorAuthority(session);
  return {
    operation: session.operation,
    sourceMediaKeys: session.sourceMediaKeys,
    ...(session.target ? { target: session.target } : {}),
    expiresAt: session.expiresAt,
    completed: session.completion !== null,
    completion: session.completion,
    source: authority.prepared ? {
      url: authority.prepared.sourceAsset.url,
      mimeType: authority.prepared.sourceAsset.mimeType,
      width: authority.prepared.sourceAsset.width,
      height: authority.prepared.sourceAsset.height,
      maskSemantics: authority.prepared.maskSemantics,
      maxMaskBytes: authority.prepared.maxMaskBytes,
    } : null,
  };
}

async function sourceMediaMaskSha256(maskDataUrl) {
  const digest = await globalThis.crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(maskDataUrl),
  );
  return Array.from(new Uint8Array(digest)).map((byte) => (
    byte.toString(16).padStart(2, '0')
  )).join('');
}

async function submitSourceMediaEditor(message, sender) {
  const operation = ['IMAGE_TO_IMAGE', 'FULL_EDIT', 'INPAINT'].includes(message?.operation)
    ? message.operation
    : '';
  const allowedKeys = new Set([
    'type', 'nonce', 'operation', 'prompt', 'negativePrompt',
    ...(operation === 'INPAINT' ? ['maskDataUrl'] : []),
  ]);
  const prompt = sourceWorkflowHandoffText(message?.prompt, 8000);
  const negativePrompt = String(message?.negativePrompt == null ? '' : message.negativePrompt)
    .normalize('NFKC').trim();
  if (!message || Object.keys(message).some((key) => !allowedKeys.has(key))
    || !operation || typeof message.prompt !== 'string'
    || typeof message.negativePrompt !== 'string'
    || !prompt || negativePrompt.length > 4000
    || (operation === 'INPAINT' && (typeof message.maskDataUrl !== 'string'
      || message.maskDataUrl.length > 30 * 1024 * 1024))) {
    throw new Error('AI 图片任务提交请求无效');
  }
  const coordinator = getSourceMediaEditorCoordinator();
  const outcome = await coordinator.submit(
    message.nonce,
    sender,
    async (session, saveMaskCheckpoint) => {
      if (session.operation !== operation) {
        throw new Error('AI 图片编辑器操作已变化，请重新打开');
      }
      const authority = await loadFrozenSourceMediaEditorAuthority(session);
      let maskAssetId = null;
      if (session.operation === 'INPAINT') {
        if (typeof message.maskDataUrl !== 'string') {
          throw new Error('局部重绘遮罩请求无效');
        }
        const maskSha256 = await sourceMediaMaskSha256(message.maskDataUrl);
        maskAssetId = session.maskCheckpoint
          && session.maskCheckpoint.maskSha256 === maskSha256
          ? session.maskCheckpoint.maskAssetId
          : '';
        if (!maskAssetId) {
          const uploaded = await authority.client.uploadMediaEditMask({
            snapshotId: session.snapshotId,
            supplyGoodsId: session.supplyGoodsId,
            shopId: session.shopId,
            listingWorkflowId: session.listingWorkflowId,
            revision: session.revision,
            draftVersion: session.draftVersion,
            sourceMediaKey: session.sourceMediaKeys[0],
            ...(session.target ? { target: session.target } : {}),
            maskSemantics: authority.prepared.maskSemantics,
            maskDataUrl: message.maskDataUrl,
            expectedWidth: authority.prepared.sourceAsset.width,
            expectedHeight: authority.prepared.sourceAsset.height,
            maxMaskBytes: authority.prepared.maxMaskBytes,
          });
          if (!uploaded || uploaded.state !== 'ready') {
            throw new Error('局部重绘遮罩上传失败');
          }
          const checkpointed = await saveMaskCheckpoint({
            maskSha256,
            maskAssetId: uploaded.maskAssetId,
          });
          maskAssetId = checkpointed.maskCheckpoint.maskAssetId;
        }
      }
      const created = await executeSourceMediaCreateWorkflow({
        client: authority.client,
        shopId: session.shopId,
        listingWorkflowId: session.listingWorkflowId,
        revision: session.revision,
        draftVersion: session.draftVersion,
        operation: session.operation,
        sourceMediaKeys: session.sourceMediaKeys,
        ...(session.target ? { target: session.target } : {}),
        prompt,
        negativePrompt,
        maskAssetId,
        attemptId: session.nonce,
      });
      const completion = created.result.result;
      return {
        replay: created.result.replay === true,
        result: {
          workflowId: completion.workflowId,
          operation: completion.operation,
          status: completion.status,
          revision: completion.revision,
        },
      };
    },
  );
  const session = await coordinator.read(message.nonce);
  if (session && outcome.state === 'completed') {
    try {
      await chrome.tabs.sendMessage(session.sourceTabId, {
        type: 'ss-erp:source-listing-workbench-media-confirmed',
        platform: session.platform,
        sourceProductId: session.sourceProductId,
        listingWorkflowId: session.listingWorkflowId,
        resultKind: 'TASK_QUEUED',
      });
    } catch {}
  }
  return outcome;
}

async function cancelSourceMediaEditor(nonce, sender) {
  return getSourceMediaEditorCoordinator().cancel(nonce, sender);
}

async function loadBoundedSourceMediaHistoryItem(client, handoff, listing, mediaWorkflowId) {
  let beforeCursor = null;
  const seenCursors = new Set();
  for (let page = 0; page < SS_ERP_SOURCE_MEDIA_MUTATION_HISTORY_MAX_PAGES; page += 1) {
    const result = await client.getMediaHistory({
      snapshotId: handoff.snapshotId,
      supplyGoodsId: handoff.supplyGoodsId,
      shopId: listing.shopId,
      listingWorkflowId: listing.listingWorkflowId,
      revision: listing.revision,
      draftVersion: listing.draftVersion,
      limit: SS_ERP_SOURCE_MEDIA_MUTATION_HISTORY_PAGE_LIMIT,
      beforeCursor,
    });
    if (!result || result.state !== 'ready' || !result.history) {
      throw new Error('ERP 媒体历史暂不可用');
    }
    const item = result.history.items.find((candidate) => candidate.id === mediaWorkflowId);
    if (item) return item;
    const nextCursor = result.history.nextCursor;
    if (!nextCursor) return null;
    if (seenCursors.has(nextCursor)) throw new Error('ERP 媒体历史游标重复');
    seenCursors.add(nextCursor);
    beforeCursor = nextCursor;
  }
  throw new Error('ERP 媒体任务超出安全读取范围，请在 ERP 中处理');
}

function getSourceMediaConfirmationContract() {
  const contract = globalThis.SS_ERP_SOURCE_MEDIA_CONFIRMATION;
  if (!contract || typeof contract.createNonce !== 'function'
    || typeof contract.isNonce !== 'function'
    || typeof contract.normalizeIntent !== 'function'
    || typeof contract.publicConfirmation !== 'function'
    || typeof contract.createSerialQueue !== 'function'
    || typeof contract.bindSender !== 'function'
    || typeof contract.isBoundSender !== 'function') {
    throw new Error('ERP 媒体确认安全契约不可用');
  }
  return contract;
}

function getSourceMediaConfirmationCoordinator() {
  if (sourceMediaConfirmationCoordinator) return sourceMediaConfirmationCoordinator;
  const factory = globalThis.SS_ERP_SOURCE_MEDIA_CONFIRMATION_COORDINATOR;
  if (!factory || typeof factory.createCoordinator !== 'function') {
    throw new Error('ERP 媒体确认编排契约不可用');
  }
  if (!chrome.storage?.session || typeof chrome.storage.session.get !== 'function'
    || typeof chrome.storage.session.set !== 'function') {
    throw new Error('浏览器不支持安全的临时确认存储');
  }
  sourceMediaConfirmationCoordinator = factory.createCoordinator({
    contract: getSourceMediaConfirmationContract(),
    storage: chrome.storage.session,
    windows: chrome.windows,
    tabs: chrome.tabs,
    runtime: chrome.runtime,
    crypto: globalThis.crypto,
    storageKey: SS_ERP_SOURCE_MEDIA_CONFIRMATIONS_KEY,
    ttlMs: SS_ERP_SOURCE_MEDIA_CONFIRMATION_TTL_MS,
    limit: SS_ERP_SOURCE_MEDIA_CONFIRMATION_LIMIT,
  });
  return sourceMediaConfirmationCoordinator;
}

function sourceMediaMutationRequest(value) {
  const action = ['REVIEW_APPROVE', 'REVIEW_REJECT', 'APPLY_APPEND'].includes(value && value.action)
    ? value.action
    : '';
  const request = {
    sourceProductId: sourceWorkflowHandoffText(value && value.sourceProductId, 200),
    platform: sourceWorkflowPlatform(value && value.platform),
    listingWorkflowId: sourceWorkflowHandoffText(value && value.listingWorkflowId, 200),
    mediaWorkflowId: sourceWorkflowHandoffText(value && value.mediaWorkflowId, 200),
    outputAssetId: sourceWorkflowHandoffText(value && value.outputAssetId, 200),
    expectedWorkflowRevision: Number(value && value.expectedRevision),
    action,
  };
  if (!request.sourceProductId || !request.platform || !request.listingWorkflowId
    || !request.mediaWorkflowId || !request.outputAssetId || !request.action
    || !Number.isSafeInteger(request.expectedWorkflowRevision)
    || request.expectedWorkflowRevision <= 0) return null;
  return request;
}

function assertSourceMediaMutationItem(item, request) {
  const output = item && Array.isArray(item.outputs)
    ? item.outputs.find((candidate) => candidate.id === request.outputAssetId)
    : null;
  if (!item || item.id !== request.mediaWorkflowId
    || item.revision !== request.expectedWorkflowRevision
    || item.status !== 'SUCCEEDED' || !output) {
    throw new Error('ERP 媒体结果已变化，请刷新后重试');
  }
  if (request.action === 'REVIEW_APPROVE' || request.action === 'REVIEW_REJECT') {
    if (item.reviewStatus !== 'PENDING' || item.application !== null) {
      throw new Error('ERP 媒体结果已不再等待审核');
    }
  } else if (item.reviewStatus !== 'APPROVED'
    || item.selectedOutputAssetId !== request.outputAssetId
    || item.application !== null) {
    throw new Error('ERP 媒体结果尚未通过审核或已写入草稿');
  }
  return output;
}

async function loadSourceMediaMutationAuthority(request) {
  const handoff = await readPersistedSourceWorkflowHandoff(
    request.platform,
    request.sourceProductId,
  );
  if (!handoff || handoff.sourceProductId !== request.sourceProductId
    || handoff.platform !== request.platform) {
    throw new Error('ERP 媒体确认上下文无效，请刷新后重试');
  }
  const client = getSourceListingWorkflowClient();
  const current = await client.getStatus({
    snapshotId: handoff.snapshotId,
    supplyGoodsId: handoff.supplyGoodsId,
  });
  const listing = currentSourceListingContext(current, request.listingWorkflowId);
  if (!listing) throw new Error('ERP 商品草稿状态已变化，请刷新后重试');
  const item = await loadBoundedSourceMediaHistoryItem(
    client,
    handoff,
    listing,
    request.mediaWorkflowId,
  );
  const output = assertSourceMediaMutationItem(item, request);
  return { handoff, client, listing, item, output };
}

async function openSourceMediaConfirmation(request, sender) {
  const sourceTabId = Number(sender?.tab?.id);
  if (!Number.isSafeInteger(sourceTabId) || sourceTabId < 0) {
    throw new Error('ERP 媒体确认来源标签页无效');
  }
  const authority = await loadSourceMediaMutationAuthority(request);
  return getSourceMediaConfirmationCoordinator().open({
    platform: request.platform,
    sourceProductId: request.sourceProductId,
    snapshotId: authority.handoff.snapshotId,
    listingWorkflowId: authority.listing.listingWorkflowId,
    shopId: authority.listing.shopId,
    mediaWorkflowId: authority.item.id,
    outputAssetId: authority.output.id,
    action: request.action,
    operation: authority.item.operation,
    expectedWorkflowRevision: authority.item.revision,
    expectedTargetRevision: authority.listing.revision,
    expectedTargetDraftVersion: authority.listing.draftVersion,
    preview: {
      url: authority.output.url,
      mimeType: authority.output.mimeType,
      width: authority.output.width,
      height: authority.output.height,
    },
    sourceTabId,
  });
}

async function executeConfirmedSourceMediaMutation(confirmation) {
  const handoff = await readPersistedSourceWorkflowHandoff(
    confirmation.platform,
    confirmation.sourceProductId,
  );
  if (!handoff || handoff.sourceProductId !== confirmation.sourceProductId
    || handoff.platform !== confirmation.platform
    || handoff.snapshotId !== confirmation.snapshotId) {
    throw new Error('ERP 媒体确认上下文已过期');
  }
  const client = getSourceListingWorkflowClient();
  const current = await client.getStatus({
    snapshotId: handoff.snapshotId,
    supplyGoodsId: handoff.supplyGoodsId,
  });
  const listing = currentSourceListingContext(current, confirmation.listingWorkflowId);
  if (!listing || listing.shopId !== confirmation.shopId
    || listing.revision < confirmation.expectedTargetRevision
    || listing.draftVersion < confirmation.expectedTargetDraftVersion) {
    throw new Error('ERP 商品草稿状态已变化，请刷新后重试');
  }
  const mutationIdentity = sourceMediaMutationIntentIdentity({
    ...confirmation,
    expectedWorkflowRevision: confirmation.expectedWorkflowRevision,
  });
  const existingIntent = await readSourceMediaMutationIntent(mutationIdentity);
  if (existingIntent) {
    if (existingIntent.snapshotId !== confirmation.snapshotId
      || existingIntent.listingWorkflowId !== confirmation.listingWorkflowId
      || existingIntent.shopId !== confirmation.shopId
      || existingIntent.expectedTargetRevision !== confirmation.expectedTargetRevision
      || existingIntent.expectedTargetDraftVersion !== confirmation.expectedTargetDraftVersion) {
      throw new Error('ERP 媒体结果操作意图上下文冲突');
    }
    return executeSourceMediaMutationIntent(client, existingIntent);
  }
  const item = await loadBoundedSourceMediaHistoryItem(
    client,
    handoff,
    listing,
    confirmation.mediaWorkflowId,
  );
  assertSourceMediaMutationItem(item, {
    mediaWorkflowId: confirmation.mediaWorkflowId,
    outputAssetId: confirmation.outputAssetId,
    action: confirmation.action,
    expectedWorkflowRevision: confirmation.expectedWorkflowRevision,
  });
  const intent = await getOrCreateSourceMediaMutationIntent({
    platform: confirmation.platform,
    sourceProductId: confirmation.sourceProductId,
    snapshotId: confirmation.snapshotId,
    listingWorkflowId: confirmation.listingWorkflowId,
    shopId: confirmation.shopId,
    mediaWorkflowId: confirmation.mediaWorkflowId,
    outputAssetId: confirmation.outputAssetId,
    action: confirmation.action,
    expectedWorkflowRevision: confirmation.expectedWorkflowRevision,
    expectedTargetRevision: confirmation.expectedTargetRevision,
    expectedTargetDraftVersion: confirmation.expectedTargetDraftVersion,
  });
  return executeSourceMediaMutationIntent(client, intent);
}

async function submitSourceMediaConfirmation(nonce, sender) {
  const outcome = await getSourceMediaConfirmationCoordinator().submit(
    nonce,
    sender,
    executeConfirmedSourceMediaMutation,
  );
  if (outcome.completedNow) {
    try {
      await chrome.tabs.sendMessage(outcome.confirmation.sourceTabId, {
        type: 'ss-erp:source-listing-workbench-media-confirmed',
        platform: outcome.confirmation.platform,
        sourceProductId: outcome.confirmation.sourceProductId,
        listingWorkflowId: outcome.confirmation.listingWorkflowId,
        resultKind: 'MUTATION_COMPLETED',
        replay: outcome.replay === true,
      });
    } catch {}
  }
  return { state: outcome.state, replay: outcome.replay };
}

async function cancelSourceMediaConfirmation(nonce, sender) {
  return getSourceMediaConfirmationCoordinator().cancel(nonce, sender);
}

function inferErpWebBaseUrl(value) {
  const raw = String(value || '').trim();
  if (!raw) throw new Error('ERP 地址无效，请重新配置');
  try {
    const url = new URL(raw.replace(/\/+$/, ''));
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
      throw new Error('invalid ERP protocol or credentials');
    }
    url.pathname = url.pathname.replace(/\/api\/.*$/, '').replace(/\/+$/, '');
    url.search = '';
    url.hash = '';
    if (/^(localhost|127\.0\.0\.1)$/i.test(url.hostname) && url.port === '3001') {
      url.port = '3000';
    }
    return url.href.replace(/\/+$/, '');
  } catch {
    throw new Error('ERP 地址无效，请重新配置');
  }
}

function buildConfiguredSourceWorkflowUrl(baseUrlValue, handoff) {
  const defaults = globalThis.SS_ERP_DEPLOYMENT_DEFAULTS || {};
  const webBaseUrl = new URL(inferErpWebBaseUrl(
    defaults.target === 'cloud' ? defaults.erpBaseUrl : baseUrlValue,
  ));
  const target = new URL(handoff.path, webBaseUrl);
  if (target.origin !== webBaseUrl.origin || target.pathname !== '/collect/source') {
    throw new Error('ERP 工作流地址无效');
  }
  return target.toString();
}

function validateDeliveryEnvelope(value) {
  const schema = globalThis.SS_ERP_LOGISTICS_DISTRIBUTION_SCHEMA;
  if (!schema || typeof schema.validateDeliveryEnvelope !== 'function') {
    return { valid: false, errors: ['物流规则分发结构校验器不可用'] };
  }
  return schema.validateDeliveryEnvelope(value);
}

function getLogisticsDistributionRuntime() {
  if (logisticsDistributionRuntime) return logisticsDistributionRuntime;
  const api = globalThis.SS_ERP_LOGISTICS_DISTRIBUTION_RUNTIME;
  if (!api || typeof api.createRuntime !== 'function') {
    throw new Error('物流规则分发运行时不可用');
  }
  logisticsDistributionRuntime = api.createRuntime({
    localStorage: chrome.storage.local,
    credentials: getLogisticsDeviceCredentials(),
    fetchImpl: globalThis.fetch.bind(globalThis),
    validateBundle: validateDeliveryEnvelope,
    currentExtensionVersion: chrome.runtime.getManifest().version,
    randomId: () => globalThis.crypto.randomUUID(),
    now: () => new Date(),
  });
  return logisticsDistributionRuntime;
}

function getLogisticsManualFallbackPersistence() {
  if (logisticsManualFallbackPersistence) return logisticsManualFallbackPersistence;
  const api = globalThis.SS_ERP_LOGISTICS_MANUAL_FALLBACK;
  if (!api || typeof api.createPersistence !== 'function') {
    throw new Error('物流手工备用规则持久化模块不可用');
  }
  logisticsManualFallbackPersistence = api.createPersistence({
    storage: chrome.storage.local,
    getRuntime: getLogisticsDistributionRuntime,
    isFeatureEnabled: isLogisticsDistributionFeatureEnabled,
    now: () => new Date(),
  });
  return logisticsManualFallbackPersistence;
}

function persistManualCalculatorData(input) {
  return getLogisticsManualFallbackPersistence().persist(input);
}

function getLogisticsDistributionMessageHandler() {
  if (logisticsDistributionMessageHandler) return logisticsDistributionMessageHandler;
  const api = globalThis.SS_ERP_LOGISTICS_DISTRIBUTION_RUNTIME;
  const securitySchema = globalThis.OZON_CALC_SYNC_SCHEMA;
  if (!api || typeof api.createMessageHandler !== 'function'
    || !securitySchema || typeof securitySchema.isTrustedSettingsSender !== 'function') {
    throw new Error('物流规则分发消息边界不可用');
  }
  logisticsDistributionMessageHandler = api.createMessageHandler({
    runtime: getLogisticsDistributionRuntime(),
    extensionId: chrome.runtime.id,
    isTrustedSettingsSender: securitySchema.isTrustedSettingsSender,
  });
  return logisticsDistributionMessageHandler;
}

function logisticsCaptureStatusKey() {
  const api = globalThis.SS_ERP_LOGISTICS_CAPTURE_RUNTIME;
  return api && api.STATUS_KEY || 'ss-erp:logistics-capture-task:status:v1';
}

async function readLogisticsCaptureEntries() {
  const result = await chrome.storage.local.get([OZON_CALC_CAPTURE_ENTRIES_KEY]);
  return Array.isArray(result[OZON_CALC_CAPTURE_ENTRIES_KEY])
    ? result[OZON_CALC_CAPTURE_ENTRIES_KEY] : [];
}

async function readLogisticsSelectedServiceIds() {
  const result = await chrome.storage.local.get([
    OZON_CALC_CONFIG_SNAPSHOT_KEY,
    OZON_LOGISTICS_CALCULATOR_STATE_KEY,
  ]);
  const calculatorState = result[OZON_LOGISTICS_CALCULATOR_STATE_KEY];
  const snapshot = calculatorState && calculatorState.snapshot
    || result[OZON_CALC_CONFIG_SNAPSHOT_KEY] || {};
  const selected = snapshot && snapshot.userConfig && snapshot.userConfig.selectedServiceIds;
  return Array.isArray(selected) ? selected.map(String) : [];
}

async function writeLogisticsCaptureStatus(status) {
  await chrome.storage.local.set({ [logisticsCaptureStatusKey()]: status });
}

async function readLogisticsCaptureStatus() {
  const key = logisticsCaptureStatusKey();
  const result = await chrome.storage.local.get([key]);
  return result[key] || { state: 'idle' };
}

async function captureOzonSellerProviderInventory(input) {
  const collectApi = globalThis.SS_ERP_COLLECT_BACKGROUND;
  const inventoryCapture = globalThis.SS_ERP_PROVIDER_INVENTORY_CAPTURE;
  if (!collectApi || typeof collectApi.fetchOzonSellerDropoffPointsViaTab !== 'function') {
    throw new Error('Ozon Seller provider 采集器不可用');
  }
  if (!inventoryCapture || typeof inventoryCapture.appendSellerProviderInventory !== 'function') {
    throw new Error('provider inventory 净化存储不可用');
  }
  const inventory = await collectApi.fetchOzonSellerDropoffPointsViaTab(input.companyId, {
    point: input.point,
  });
  const entries = await readLogisticsCaptureEntries();
  const next = inventoryCapture.appendSellerProviderInventory(entries, {
    ...inventory,
    point: input.point,
    capturedAt: new Date().toISOString(),
  }, OZON_CALC_CAPTURE_LIMIT);
  await chrome.storage.local.set({ [OZON_CALC_CAPTURE_ENTRIES_KEY]: next });
  return {
    companyId: inventory.companyId,
    providerStats: inventory.providerStats,
  };
}

function getLogisticsCaptureRuntime() {
  if (logisticsCaptureRuntime) return logisticsCaptureRuntime;
  const api = globalThis.SS_ERP_LOGISTICS_CAPTURE_RUNTIME;
  if (!api || typeof api.createRuntime !== 'function') {
    throw new Error('物流规则采集运行时不可用');
  }
  logisticsCaptureRuntime = api.createRuntime({
    credentials: getLogisticsDeviceCredentials(),
    fetchImpl: globalThis.fetch.bind(globalThis),
    readCapturedEntries: readLogisticsCaptureEntries,
    collectProviderInventory: captureOzonSellerProviderInventory,
    readSelectedServiceIds: readLogisticsSelectedServiceIds,
    writeStatus: writeLogisticsCaptureStatus,
    readStatus: readLogisticsCaptureStatus,
    now: () => new Date(),
  });
  return logisticsCaptureRuntime;
}

function getLogisticsCaptureMessageHandler() {
  if (logisticsCaptureMessageHandler) return logisticsCaptureMessageHandler;
  const api = globalThis.SS_ERP_LOGISTICS_CAPTURE_RUNTIME;
  const securitySchema = globalThis.OZON_CALC_SYNC_SCHEMA;
  if (!api || typeof api.createMessageHandler !== 'function'
    || !securitySchema || typeof securitySchema.isTrustedSettingsSender !== 'function') {
    throw new Error('物流规则采集消息边界不可用');
  }
  logisticsCaptureMessageHandler = api.createMessageHandler({
    runtime: getLogisticsCaptureRuntime(),
    extensionId: chrome.runtime.id,
    isTrustedSettingsSender: securitySchema.isTrustedSettingsSender,
  });
  return logisticsCaptureMessageHandler;
}

function logisticsBindingProbeStatusKey() {
  const api = globalThis.SS_ERP_LOGISTICS_BINDING_PROBE_RUNTIME;
  return api && api.STATUS_KEY || 'ss-erp:logistics-binding-probe:status:v1';
}

async function writeLogisticsBindingProbeStatus(status, operation) {
  const envelope = {
    status,
    ownerSessionId: toText(operation && operation.sessionId).trim(),
    ownerDeploymentId: toText(operation && operation.deploymentId).trim(),
    ownerUserId: toText(operation && operation.ownerUserId).trim(),
    ownerEpoch: Number(operation && operation.epoch),
  };
  await chrome.storage.local.set({ [logisticsBindingProbeStatusKey()]: envelope });
}

async function readLogisticsBindingProbeStatus() {
  const key = logisticsBindingProbeStatusKey();
  const result = await chrome.storage.local.get([key]);
  const stored = result[key];
  if (!stored) return { state: 'idle' };
  if (!stored.status || typeof stored.status !== 'object') return stored;
  const deviceStatus = await getLogisticsDeviceCredentials().getStatus();
  if (deviceStatus && deviceStatus.state === 'paired') {
    const sameOwner = stored.ownerSessionId
      && stored.ownerSessionId === deviceStatus.sessionId
      && stored.ownerDeploymentId === deviceStatus.deploymentId
      && stored.ownerUserId === deviceStatus.ownerUserId;
    return sameOwner ? stored.status : { state: 'idle' };
  }
  return stored.status.state === 'revoked' || stored.status.state === 'unpaired'
    ? stored.status : { state: 'idle' };
}

const OZON_SELLER_TAB_PATTERNS = Object.freeze([
  'https://seller.ozon.ru/*',
  'https://seller.lotmi.cn/*',
]);

const OZON_SELLER_SITES = Object.freeze({
  ozon: Object.freeze({
    key: 'ozon',
    host: 'seller.ozon.ru',
    origin: 'https://seller.ozon.ru',
    cookieQueries: Object.freeze([
      { url: 'https://seller.ozon.ru/' },
      { url: 'https://api.seller.ozon.ru/' },
      { domain: '.ozon.ru' },
      { domain: 'seller.ozon.ru' },
      { domain: 'api.seller.ozon.ru' },
    ]),
    authQueries: Object.freeze([
      { domain: '.ozon.ru' },
      { domain: 'seller.ozon.ru' },
    ]),
  }),
  lotmi: Object.freeze({
    key: 'lotmi',
    host: 'seller.lotmi.cn',
    origin: 'https://seller.lotmi.cn',
    cookieQueries: Object.freeze([
      { url: 'https://seller.lotmi.cn/' },
      { url: 'https://api.seller.lotmi.cn/' },
      { domain: '.lotmi.cn' },
      { domain: 'seller.lotmi.cn' },
      { domain: 'api.seller.lotmi.cn' },
    ]),
    authQueries: Object.freeze([
      { domain: '.lotmi.cn' },
      { domain: 'seller.lotmi.cn' },
    ]),
  }),
});

let lastActiveOzonSellerSiteForSync = '';

async function readCurrentOzonCompanyIdForBindingProbe() {
  if (!chrome.cookies || typeof chrome.cookies.get !== 'function') return '';
  const activeSite = await resolveActiveSellerSiteForSync();
  const orderedUrls = activeSite === 'ozon'
    ? ['https://seller.ozon.ru/', 'https://seller.lotmi.cn/']
    : ['https://seller.lotmi.cn/', 'https://seller.ozon.ru/'];
  for (const url of orderedUrls) {
    try {
      const cookie = await chrome.cookies.get({
        url,
        name: 'sc_company_id',
      });
      const id = normalizeOzonCompanyIdForSync(cookie && cookie.value);
      if (id) return id;
    } catch (_error) {}
  }
  return '';
}

async function collectLogisticsBindingProbeEvidence(probes) {
  const collector = globalThis.SS_ERP_LOGISTICS_BINDING_PROBE_COLLECTOR;
  if (!collector || typeof collector.collectWarehouseEvidence !== 'function'
    || !chrome.tabs || !chrome.scripting) {
    return { state: 'collector_unavailable', matches: [] };
  }
  const companyId = await readCurrentOzonCompanyIdForBindingProbe();
  if (!companyId) return { state: 'current_company_missing', matches: [] };
  let tabs = [];
  try {
    tabs = await chrome.tabs.query({ url: OZON_SELLER_TAB_PATTERNS });
  } catch (_error) {
    return { state: 'seller_tab_unavailable', matches: [] };
  }
  const candidates = [
    ...tabs.filter((tab) => tab && tab.active),
    ...tabs.filter((tab) => tab && (tab.url || '').includes('seller.lotmi.cn') && (tab.url || '').includes('/app/')),
    ...tabs.filter((tab) => tab && (tab.url || '').includes('/app/')),
    ...tabs,
  ];
  const seen = new Set();
  for (const tab of candidates) {
    if (!tab || tab.id == null || seen.has(tab.id)) continue;
    seen.add(tab.id);
    try {
      const results = await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        world: 'ISOLATED',
        func: collector.collectWarehouseEvidence,
        args: [{ companyId, probes }],
      });
      const projection = results && results[0] && results[0].result;
      if (projection && Array.isArray(projection.matches)
        && projection.state !== 'request_failed') return projection;
    } catch (_error) {}
  }
  return { state: 'request_failed', matches: [] };
}

function getLogisticsBindingProbeRuntime() {
  if (logisticsBindingProbeRuntime) return logisticsBindingProbeRuntime;
  const api = globalThis.SS_ERP_LOGISTICS_BINDING_PROBE_RUNTIME;
  const adapter = globalThis.SS_ERP_LOGISTICS_BINDING_PROBE_ADAPTER;
  const collector = globalThis.SS_ERP_LOGISTICS_BINDING_PROBE_COLLECTOR;
  if (!api || typeof api.createRuntime !== 'function'
    || !adapter || typeof adapter.buildEvidence !== 'function'
    || !collector || typeof collector.collectWarehouseEvidence !== 'function') {
    throw new Error('物流店铺仓库验证运行时不可用');
  }
  logisticsBindingProbeRuntime = api.createRuntime({
    credentials: getLogisticsDeviceCredentials(),
    fetchImpl: globalThis.fetch.bind(globalThis),
    adapter,
    collectEvidence: collectLogisticsBindingProbeEvidence,
    writeStatus: writeLogisticsBindingProbeStatus,
    readStatus: readLogisticsBindingProbeStatus,
    now: () => new Date(),
  });
  return logisticsBindingProbeRuntime;
}

function getLogisticsBindingProbeMessageHandler() {
  if (logisticsBindingProbeMessageHandler) return logisticsBindingProbeMessageHandler;
  const api = globalThis.SS_ERP_LOGISTICS_BINDING_PROBE_RUNTIME;
  const securitySchema = globalThis.OZON_CALC_SYNC_SCHEMA;
  if (!api || typeof api.createMessageHandler !== 'function'
    || !securitySchema || typeof securitySchema.isTrustedSettingsSender !== 'function') {
    throw new Error('物流店铺仓库验证消息边界不可用');
  }
  logisticsBindingProbeMessageHandler = api.createMessageHandler({
    runtime: getLogisticsBindingProbeRuntime(),
    extensionId: chrome.runtime.id,
    isTrustedSettingsSender: securitySchema.isTrustedSettingsSender,
  });
  return logisticsBindingProbeMessageHandler;
}

function ensureLogisticsCaptureAlarm() {
  if (!isLogisticsDistributionFeatureEnabled()) return;
  if (!chrome.alarms || typeof chrome.alarms.create !== 'function') return;
  chrome.alarms.create(SS_ERP_LOGISTICS_CAPTURE_ALARM_NAME, {
    delayInMinutes: 1,
    periodInMinutes: SS_ERP_LOGISTICS_CAPTURE_INTERVAL_MINUTES,
  });
}

async function runScheduledLogisticsCapture({ reason }) {
  if (!isLogisticsDistributionFeatureEnabled()) return logisticsDistributionDisabledResult();
  return getLogisticsCaptureRuntime().refresh({
    reason,
    extensionVersion: chrome.runtime.getManifest().version,
    allowProviderCollection: false,
  });
}
function ensureLogisticsRuleSyncAlarm(options = {}) {
  if (!isLogisticsDistributionFeatureEnabled()) return;
  if (!chrome.alarms || typeof chrome.alarms.create !== 'function') return;
  const requestedWhen = Number(options.when);
  const alarmOptions = Number.isFinite(requestedWhen) && requestedWhen > Date.now()
    ? { when: requestedWhen, periodInMinutes: SS_ERP_LOGISTICS_RULE_SYNC_INTERVAL_MINUTES }
    : { delayInMinutes: 1, periodInMinutes: SS_ERP_LOGISTICS_RULE_SYNC_INTERVAL_MINUTES };
  chrome.alarms.create(SS_ERP_LOGISTICS_RULE_SYNC_ALARM_NAME, alarmOptions);
}

async function runScheduledLogisticsRuleSync({ reason }) {
  if (!isLogisticsDistributionFeatureEnabled()) return logisticsDistributionDisabledResult();
  const runtime = getLogisticsDistributionRuntime();
  if (!runtime || typeof runtime.syncStored !== 'function') {
    throw new Error('物流规则自动同步运行时不可用');
  }
  const extensionVersion = chrome.runtime.getManifest().version;
  const result = await runtime.syncStored({
    reason,
    extensionVersion,
  });
  const nextAttemptAt = Date.parse(String(result && result.nextAttemptAt || ''));
  if (Number.isFinite(nextAttemptAt) && nextAttemptAt > Date.now()) {
    ensureLogisticsRuleSyncAlarm({ when: nextAttemptAt });
  }
  return result;
}

if (chrome.runtime.onStartup) {
  chrome.runtime.onStartup.addListener(() => {
    if (!isLogisticsDistributionFeatureEnabled()) {
      disableLogisticsDistributionAlarms();
      return;
    }
    ensureLogisticsRuleSyncAlarm();
    ensureLogisticsCaptureAlarm();
    runScheduledLogisticsRuleSync({ reason: 'startup' }).catch((error) => {
      console.warn('[SS ERP] logistics rule startup sync failed:', error);
    });
    runScheduledLogisticsCapture({ reason: 'startup' }).catch((error) => {
      console.warn('[SS ERP] logistics capture startup poll failed:', error);
    });
  });
}

function packagedErpBridgeRegistration() {
  const manifest = chrome.runtime.getManifest();
  return (manifest.content_scripts || []).find((entry) => (
    Array.isArray(entry.js)
    && entry.js.includes('content/erp-collect-bridge.js')
  )) || null;
}

async function injectErpBridgeIntoOpenTabs() {
  if (!chrome.tabs || typeof chrome.tabs.query !== 'function'
    || !chrome.scripting || typeof chrome.scripting.executeScript !== 'function') return;
  const registration = packagedErpBridgeRegistration();
  const matches = registration && Array.isArray(registration.matches)
    ? registration.matches.filter((value) => /^https?:\/\//u.test(String(value || '')))
    : [];
  if (!matches.length) return;
  const tabs = await chrome.tabs.query({ url: matches });
  await Promise.allSettled((tabs || []).filter((tab) => tab && Number.isInteger(tab.id)).map((tab) => (
    chrome.scripting.executeScript({
      target: { tabId: tab.id },
      files: [
        'shared/erp-adapter/deployment-defaults.js',
        'shared/message-security/runtime-message-policy.js',
        'content/erp-collect-bridge.js',
      ],
    })
  )));
}

try {
  importScripts('../shared/erp-package/erp-package-export.js');
} catch (error) {
  console.warn('[ozon-calc] erp package exporter import failed', error);
}

// 2026-11：Ozon / 生图直连（不经 ERP）。
// 放在 SW 里发请求的原因：panel iframe 的 fetch 失败时只报 "Failed to fetch"，
// 拿不到状态码；SW 有 host_permissions，能区分「代理坏了」和「凭据错了」。
try {
  importScripts('../shared/ozon/direct-ozon-client.js');
} catch (error) {
  console.warn('[SS ERP] direct ozon client load failed', error);
}
try {
  importScripts('../shared/ozon/direct-image-client.js');
} catch (error) {
  console.warn('[SS ERP] direct image client load failed', error);
}
try {
  importScripts('../shared/ozon/direct-publish.js');
importScripts('../shared/ozon/ai-text-client.js');
importScripts('../shared/ozon/publish-steps.js');
} catch (error) {
  console.warn('[SS ERP] direct publish client load failed', error);
}
// 2026-12：精铺上架通道的图片翻译（阿里云 qwen-mt-image）：只提交任务和查一次任务，不在 SW 里轮询。
try {
  importScripts('../shared/ozon/image-translate-client.js');
} catch (error) {
  console.warn('[SS ERP] image translate client load failed', error);
}
// 2026-12：精铺上架通道把生成图、翻译图转存到 ERP 图床（getDirectImageHost）。
try {
  importScripts('../shared/ozon/direct-image-host.js');
} catch (error) {
  console.warn('[SS ERP] direct image host load failed', error);
}
// 2026-12：精铺上架 Service Worker 后台异步上架队列（经 chrome.alarms 每 30 秒推进审核、价格、库存、台账与 ERP 同步）。
try {
  importScripts('../lanes/jingpu/upload-queue-worker.js');
} catch (error) {
  console.warn('[SS ERP] jingpu upload queue worker load failed', error);
}
// 2026-12：1688 搜索页/列表页批量勾选与多链接批量采入 ERP 后台持久队列（严格串行，遇登录/验证/429/502 自动暂停）。
try {
  importScripts('../shared/source-batch/batch-collect-queue.js');
} catch (error) {
  console.warn('[SS ERP] source batch collect queue load failed', error);
}

let jingpuUploadQueueWorkerInstance = null;
function getJingpuUploadQueueWorker() {
  if (jingpuUploadQueueWorkerInstance) return jingpuUploadQueueWorkerInstance;
  const api = globalThis.SS_ERP_JINGPU_UPLOAD_QUEUE;
  if (!api || typeof api.createUploadQueueWorker !== 'function') return null;
  jingpuUploadQueueWorkerInstance = api.createUploadQueueWorker({
    chrome,
    navigator,
    runPublishStep: (stepPayload, options) => {
      const steps = globalThis.SSERP_DIRECT_PUBLISH_STEPS;
      if (!steps || typeof steps.run !== 'function') return Promise.reject(new Error('上架单步执行器未加载'));
      return steps.run(stepPayload, options);
    },
    syncDirectListing: (syncPayload) => postDirectDeviceData('/api/extension-device/direct-listings', syncPayload, {
      phase: '同步', label: '上架结果同步', errorPrefix: 'device_direct_listing',
    }).then((result) => {
      if (!result.ok) throw new Error(result.error || 'ERP 同步失败');
      return result.data;
    }),
  });
  return jingpuUploadQueueWorkerInstance;
}

chrome.runtime.onInstalled.addListener(() => {
  if (globalThis.SS_ERP_OZON_RISK_CONTROL_GUARD) {
    void globalThis.SS_ERP_OZON_RISK_CONTROL_GUARD.applyLocalizedOzonCspRule({ ozonLocalizedCsp: { enabled: true } });
  }
  console.log('[ozon-calc] installed');
  if (self.SS_ERP_RUNTIME) self.SS_ERP_RUNTIME.syncRuntimeMode();
  ensureOzonAutoSyncAlarm();
  const qWorker = getJingpuUploadQueueWorker();
  if (qWorker) qWorker.reconcileAlarm().catch(() => {});
  injectErpBridgeIntoOpenTabs().catch(() => {});
  if (!isLogisticsDistributionFeatureEnabled()) {
    disableLogisticsDistributionAlarms();
    return;
  }
  ensureLogisticsRuleSyncAlarm();
  ensureLogisticsCaptureAlarm();
});

let sourceBatchCollectQueueInstance = null;

function waitForTabCompleteEvent(tabId, timeoutMs) {
  return new Promise((resolve, reject) => {
    const signal = AbortSignal.timeout(timeoutMs || 25000);
    let settled = false;
    function finish(err, tab) {
      if (settled) return;
      settled = true;
      chrome.tabs.onUpdated.removeListener(onUpdated);
      chrome.tabs.onRemoved.removeListener(onRemoved);
      signal.removeEventListener('abort', onAbort);
      if (err) reject(err);
      else resolve(tab);
    }
    function onAbort() {
      finish(new Error('1688 商品页加载超时（25s）'));
    }
    function onRemoved(removedId) {
      if (removedId === tabId) finish(new Error('后台采集标签页被关闭'));
    }
    function onUpdated(updatedId, info, tab) {
      if (updatedId !== tabId) return;
      if (info.status === 'complete') finish(null, tab);
    }
    signal.addEventListener('abort', onAbort, { once: true });
    chrome.tabs.onUpdated.addListener(onUpdated);
    chrome.tabs.onRemoved.addListener(onRemoved);
  });
}

async function collect1688OfferInBackgroundTab(url) {
  const tab = await chrome.tabs.create({ url, active: false });
  const tabId = tab && tab.id;
  if (typeof tabId !== 'number') throw new Error('无法打开后台采集标签页');
  try {
    const loaded = await waitForTabCompleteEvent(tabId, 25000);
    const finalUrl = String((loaded && loaded.url) || url);
    if (/login\.1688|sec\.1688|punish|verify|captcha/i.test(finalUrl)) {
      const err = new Error('1688 需要登录或安全验证，请先完成登录后点「继续」');
      err.pauseQueue = true;
      throw err;
    }
    const resp = await chrome.tabs.sendMessage(tabId, { type: 'spb-self-hosted:collect-product' });
    if (!resp || resp.ok !== true || !resp.data) {
      throw new Error((resp && resp.error) || '商品页采集失败');
    }
    return resp.data;
  } finally {
    await chrome.tabs.remove(tabId).catch(() => {});
  }
}

async function submitBatchCollectedSourceToErp(product) {
  if (product && product.captureV2 && product.captureV2.provenanceMode === 'native_v2') {
    const submitter = getSourceCaptureSubmitter();
    const outcome = await submitter.submit(product.captureV2);
    if (outcome && outcome.state === 'submitted') {
      notifyErpCollectCompleted(1, 0);
      return outcome.data;
    }
    if (!outcome || outcome.state !== 'legacy_compatible') {
      throw new Error('来源采集 V2 返回异常状态');
    }
  }
  const items = [normalizeSourceProductForErpCollect(product)];
  const legacyPayload = { items };
  const deviceCollect = globalThis.SS_ERP_EXTENSION_DEVICE_COLLECT;
  const deviceStatus = deviceCollect && typeof deviceCollect.status === 'function'
    ? await deviceCollect.status()
    : { ok: false, state: 'unpaired', legacyFallbackAllowed: true };
  if (deviceStatus.ok === true) {
    const deviceResult = await deviceCollect.submit(legacyPayload);
    if (!deviceResult || deviceResult.ok !== true) {
      throw new Error((deviceResult && deviceResult.error) || '设备来源采集失败');
    }
    notifyErpCollectCompleted(1, 0);
    return deviceResult.body;
  }
  if (deviceStatus.legacyFallbackAllowed !== true) {
    throw new Error(deviceStatus.error || '请先连接 ERP 后再批量采集');
  }
  const data = await self.SS_ERP_CLIENT.submitCollect(legacyPayload);
  if (!data || data.code !== 1) throw new Error((data && data.msg) || 'ERP 采集失败');
  notifyErpCollectCompleted(1, 0);
  return data;
}

function getSourceBatchCollectQueue() {
  if (sourceBatchCollectQueueInstance) return sourceBatchCollectQueueInstance;
  const api = globalThis.SS_ERP_SOURCE_BATCH_COLLECT;
  if (!api || typeof api.createQueue !== 'function') return null;
  sourceBatchCollectQueueInstance = api.createQueue({
    storage: chrome.storage.local,
    collectOfferUrl: collect1688OfferInBackgroundTab,
    submitToErp: submitBatchCollectedSourceToErp,
  });
  return sourceBatchCollectQueueInstance;
}

ensureOzonAutoSyncAlarm();
{
  const qWorker = getJingpuUploadQueueWorker();
  if (qWorker) qWorker.reconcileAlarm().catch(() => {});
}
if (!isLogisticsDistributionFeatureEnabled()) {
  disableLogisticsDistributionAlarms();
}
ensureLogisticsRuleSyncAlarm();
ensureLogisticsCaptureAlarm();

chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName !== 'local' || !self.SS_ERP_RUNTIME) return;
  if (
    changes[OZON_CALC_ERP_ENDPOINT_KEY]
    || changes[OZON_CALC_ERP_TOKEN_KEY]
    || changes.ss_erp_connection
  ) {
    self.SS_ERP_RUNTIME.syncRuntimeMode();
  }
});

const LEGACY_STORAGE_PREFIX = String.fromCharCode(113, 101, 104, 101, 108, 112) + '-clone';
const LEGACY_CAPTURE_META_KEY = '_' + String.fromCharCode(113, 101, 104, 101, 108, 112);

function legacyStorageKey(suffix) {
  return LEGACY_STORAGE_PREFIX + ':' + suffix;
}

const STORAGE_MIGRATION_PAIRS = [
  [OZON_CALC_ERP_QUEUE_KEY, legacyStorageKey('erp-queue')],
  [OZON_CALC_CAPTURE_ENTRIES_KEY, legacyStorageKey('capture-har-entries')],
  [OZON_CALC_PRODUCT_POOL_KEY, legacyStorageKey('product-pool')],
  [OZON_CALC_VISIBLE_SNAPSHOTS_KEY, legacyStorageKey('visible-snapshots')],
  [OZON_CALC_ERP_ENDPOINT_KEY, legacyStorageKey('erp-endpoint')],
  [OZON_CALC_ERP_TOKEN_KEY, legacyStorageKey('erp-token')],
  [OZON_CALC_ERP_PUSH_HISTORY_KEY, legacyStorageKey('erp-push-history')],
  [OZON_CALC_CONFIG_SNAPSHOT_KEY, legacyStorageKey('config-snapshot')],
  [OZON_CALC_CONFIG_UPDATED_AT_KEY, legacyStorageKey('config-updated-at')],
];

function captureEntryMeta(entry) {
  if (!entry || typeof entry !== 'object') return {};
  return entry._ozonCalc || entry[LEGACY_CAPTURE_META_KEY] || {};
}

function migrateLegacyStorage() {
  if (!chrome || !chrome.storage || !chrome.storage.local || typeof chrome.storage.local.get !== 'function') {
    return Promise.resolve();
  }
  const keys = STORAGE_MIGRATION_PAIRS.reduce((all, pair) => all.concat(pair), []);
  return chrome.storage.local.get(keys).then((result) => {
    const updates = {};
    STORAGE_MIGRATION_PAIRS.forEach(([currentKey, legacyKey]) => {
      if (result[currentKey] === undefined && result[legacyKey] !== undefined) {
        updates[currentKey] = result[legacyKey];
      }
    });
    return Object.keys(updates).length ? chrome.storage.local.set(updates) : undefined;
  }).catch((error) => {
    console.warn('[ozon-calc] storage migration failed', error);
  });
}

const storageMigrationReady = migrateLegacyStorage();
globalThis.OZON_CALC_STORAGE_MIGRATION_READY = storageMigrationReady;

try {
  chrome.storage.local.remove([
    OZON_SYNC_LEGACY_COMPANY_ID_STORAGE_KEY,
    OZON_SYNC_LEGACY_COMPANY_ID_CAPTURED_AT_KEY
  ]).catch(() => {});
} catch (_) {}

function toText(value) {
  return value == null ? '' : String(value);
}

function normalizeOzonCompanyIdForSync(value) {
  return toText(value).trim();
}

function isRecentOzonCompanyIdForSync(value) {
  const capturedAt = Number(value) || 0;
  return capturedAt > 0 && Date.now() - capturedAt <= OZON_SYNC_RECENT_COMPANY_ID_MS;
}

function rememberRuntimeOzonCompanyIdForSync(value, capturedAt) {
  const companyId = normalizeOzonCompanyIdForSync(value);
  if (!companyId) return '';
  const nextCapturedAt = Number(capturedAt) || Date.now();
  if (typeof globalThis.SS_ERP_REMEMBER_OZON_COMPANY_ID === 'function') {
    return globalThis.SS_ERP_REMEMBER_OZON_COMPANY_ID(companyId, nextCapturedAt);
  }
  globalThis.SS_ERP_OZON_COMPANY_ID_CAPTURE = {
    companyId,
    capturedAt: nextCapturedAt
  };
  if (chrome.storage && chrome.storage.session) {
    chrome.storage.session.set({
      [OZON_SYNC_SESSION_COMPANY_ID_KEY]: companyId,
      [OZON_SYNC_SESSION_COMPANY_ID_CAPTURED_AT_KEY]: nextCapturedAt
    }).catch(() => {});
  }
  return companyId;
}

async function clearRuntimeOzonCompanyIdForSync() {
  globalThis.SS_ERP_OZON_COMPANY_ID_CAPTURE = null;
  if (!chrome.storage || !chrome.storage.session
    || typeof chrome.storage.session.remove !== 'function') return;
  await chrome.storage.session.remove([
    OZON_SYNC_SESSION_COMPANY_ID_KEY,
    OZON_SYNC_SESSION_COMPANY_ID_CAPTURED_AT_KEY,
  ]).catch(() => {});
}

function getRuntimeOzonCompanyIdForSync() {
  const capture = globalThis.SS_ERP_OZON_COMPANY_ID_CAPTURE || {};
  if (!isRecentOzonCompanyIdForSync(capture.capturedAt)) return '';
  return normalizeOzonCompanyIdForSync(capture.companyId);
}

function getCapturedOzonCompanyIdForSync() {
  const runtimeCompanyId = getRuntimeOzonCompanyIdForSync();
  if (runtimeCompanyId || !chrome.storage || !chrome.storage.session) {
    return Promise.resolve(runtimeCompanyId);
  }
  return chrome.storage.session.get([
    OZON_SYNC_SESSION_COMPANY_ID_KEY,
    OZON_SYNC_SESSION_COMPANY_ID_CAPTURED_AT_KEY
  ]).then((result) => {
    if (!isRecentOzonCompanyIdForSync(result[OZON_SYNC_SESSION_COMPANY_ID_CAPTURED_AT_KEY])) return '';
    const companyId = normalizeOzonCompanyIdForSync(result[OZON_SYNC_SESSION_COMPANY_ID_KEY]);
    if (companyId) rememberRuntimeOzonCompanyIdForSync(companyId, result[OZON_SYNC_SESSION_COMPANY_ID_CAPTURED_AT_KEY]);
    return companyId;
  }).catch(() => '');
}

function resolveSellerSiteFromUrlForSync(value) {
  try {
    const url = new URL(toText(value));
    if (url.protocol !== 'https:') return '';
    const hostname = url.hostname.toLowerCase();
    if (hostname === 'seller.lotmi.cn') return 'lotmi';
    if (hostname === 'seller.ozon.ru') return 'ozon';
    return '';
  } catch {
    return '';
  }
}

function resolveSellerSiteFromCookieDomainForSync(value) {
  const domain = toText(value).trim().toLowerCase().replace(/^\./, '');
  if (domain === 'lotmi.cn' || domain.endsWith('.lotmi.cn')) return 'lotmi';
  if (domain === 'ozon.ru' || domain.endsWith('.ozon.ru')) return 'ozon';
  return '';
}

function findOzonCompanyIdFromCookies(cookies, site) {
  if (!Array.isArray(cookies)) return '';
  const targetSite = site === 'lotmi' || site === 'ozon' ? site : '';
  const scoped = targetSite
    ? cookies.filter((cookie) => cookie && resolveSellerSiteFromCookieDomainForSync(cookie.domain) === targetSite)
    : cookies;
  const preferredHost = targetSite === 'lotmi' ? 'seller.lotmi.cn' : 'seller.ozon.ru';
  const direct = scoped.find((cookie) => cookie && cookie.name === 'sc_company_id' && cookie.domain && (
    cookie.domain.includes(preferredHost)
    || (!targetSite && cookie.domain.includes('seller.lotmi.cn'))
  ));
  const shared = scoped.find((cookie) => cookie && cookie.name === 'sc_company_id');
  return normalizeOzonCompanyIdForSync((direct || shared || {}).value);
}

function parseCookieValueFromStringForSync(cookieString, name) {
  const targetName = toText(name).trim();
  if (!targetName) return '';
  for (const part of toText(cookieString).split(';')) {
    const eq = part.indexOf('=');
    if (eq <= 0) continue;
    const cookieName = part.slice(0, eq).trim();
    if (cookieName !== targetName) continue;
    try {
      return decodeURIComponent(part.slice(eq + 1).trim());
    } catch (_error) {
      return part.slice(eq + 1).trim();
    }
  }
  return '';
}

function mergeCookieStringsForSync(primary, fallback) {
  const out = [];
  const seen = new Set();
  for (const source of [primary, fallback]) {
    for (const rawPart of toText(source).split(';')) {
      const part = rawPart.trim();
      const eq = part.indexOf('=');
      if (eq <= 0) continue;
      const name = part.slice(0, eq).trim();
      if (!name || seen.has(name)) continue;
      seen.add(name);
      out.push(part);
    }
  }
  return out.join('; ');
}

function cookieStringFromOzonCookiesForSync(cookies, site) {
  if (!Array.isArray(cookies)) return '';
  const targetSite = site === 'lotmi' || site === 'ozon' ? site : '';
  const seen = new Set();
  return cookies
    .filter((cookie) => {
      if (!cookie || !cookie.name) return false;
      const cookieSite = resolveSellerSiteFromCookieDomainForSync(cookie.domain);
      if (!cookieSite) return false;
      return targetSite ? cookieSite === targetSite : true;
    })
    .filter((cookie) => {
      const key = `${cookie.name}\n${cookie.domain || ''}\n${cookie.path || ''}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .map((cookie) => `${cookie.name}=${cookie.value}`)
    .join('; ');
}

async function resolveActiveSellerSiteForSync(preferredSite) {
  if (preferredSite === 'lotmi' || preferredSite === 'ozon') {
    lastActiveOzonSellerSiteForSync = preferredSite;
    return preferredSite;
  }
  try {
    if (chrome.tabs && typeof chrome.tabs.query === 'function') {
      const tabs = await chrome.tabs.query({ url: OZON_SELLER_TAB_PATTERNS });
      const activeTab = (tabs || []).find((tab) => tab && tab.active && resolveSellerSiteFromUrlForSync(tab.url));
      if (activeTab) {
        const site = resolveSellerSiteFromUrlForSync(activeTab.url);
        lastActiveOzonSellerSiteForSync = site;
        return site;
      }
      const lotmiTab = (tabs || []).find((tab) => tab && resolveSellerSiteFromUrlForSync(tab.url) === 'lotmi');
      if (lotmiTab) {
        lastActiveOzonSellerSiteForSync = 'lotmi';
        return 'lotmi';
      }
      const ozonTab = (tabs || []).find((tab) => tab && resolveSellerSiteFromUrlForSync(tab.url) === 'ozon');
      if (ozonTab) {
        lastActiveOzonSellerSiteForSync = 'ozon';
        return 'ozon';
      }
    }
  } catch (_error) {}
  if (lastActiveOzonSellerSiteForSync === 'lotmi' || lastActiveOzonSellerSiteForSync === 'ozon') {
    return lastActiveOzonSellerSiteForSync;
  }
  if (chrome.cookies && typeof chrome.cookies.getAll === 'function') {
    for (const candidate of ['lotmi', 'ozon']) {
      const spec = OZON_SELLER_SITES[candidate];
      for (const query of spec.authQueries) {
        try {
          const cookies = await chrome.cookies.getAll(query);
          if ((cookies || []).some(isOzonSellerSessionAuthCookieForSync)) {
            return candidate;
          }
        } catch (_error) {}
      }
    }
  }
  return 'ozon';
}

async function readOzonSellerCookieStringFromOpenTabForSync(site) {
  try {
    if (!chrome.tabs || !chrome.scripting) return '';
    const targetSite = site === 'lotmi' || site === 'ozon' ? site : '';
    const queryUrl = targetSite ? OZON_SELLER_SITES[targetSite].origin + '/*' : OZON_SELLER_TAB_PATTERNS;
    const tabs = await chrome.tabs.query({ url: queryUrl });
    const candidates = [
      ...tabs.filter((tab) => tab.active),
      ...tabs.filter((tab) => (tab.url || '').includes('/app/')),
      ...tabs,
    ];
    const seen = new Set();
    for (const tab of candidates) {
      if (!tab || !tab.id || seen.has(tab.id)) continue;
      seen.add(tab.id);
      try {
        const results = await chrome.scripting.executeScript({
          target: { tabId: tab.id },
          world: 'MAIN',
          func: () => document.cookie || '',
        });
        const cookieString = toText(results && results[0] && results[0].result).trim();
        if (cookieString) return cookieString;
      } catch (_error) {}
    }
  } catch (_error) {}
  return '';
}

async function readOzonSellerCookieValueFromOpenTabForSync(name, site) {
  const cookieString = await readOzonSellerCookieStringFromOpenTabForSync(site);
  return normalizeOzonCompanyIdForSync(parseCookieValueFromStringForSync(cookieString, name));
}

async function getOzonSellerCookiesForSync(site) {
  const targetSite = site === 'lotmi' || site === 'ozon'
    ? site
    : await resolveActiveSellerSiteForSync();
  const queries = OZON_SELLER_SITES[targetSite].cookieQueries;
  const merged = [];
  const seen = new Set();
  for (const query of queries) {
    try {
      const cookies = await chrome.cookies.getAll(query);
      for (const cookie of cookies || []) {
        const key = `${cookie.name}\n${cookie.domain || ''}\n${cookie.path || ''}`;
        if (seen.has(key)) continue;
        seen.add(key);
        merged.push(cookie);
      }
    } catch (_error) {}
  }
  return merged;
}

async function readOzonCdnAuthForSync(shopId) {
  return readExtensionDeviceOzonCdnAuth(shopId);
}

async function writeOzonCdnAuthForSync(shopId, payload, options) {
  const normalizedShopId = deviceShopIdentifier(shopId);
  if (!normalizedShopId) throw new Error('店铺 ID 无效');
  const writeEpoch = ozonCdnWriteEpochs.get(normalizedShopId) || 0;
  return enqueueOzonCdnWrite(normalizedShopId, async (sessionId) => {
    const requestSha256 = await ozonCdnWriteRequestSha256(payload);
    const guard = await prepareOzonCdnWriteGuard(
      normalizedShopId,
      sessionId,
      requestSha256,
      options && options.automatic === true,
      writeEpoch,
    );
    let result;
    try {
      result = await writeExtensionDeviceOzonCdnAuth(
        normalizedShopId,
        payload,
        sessionId,
      );
    } catch (error) {
      result = {
        ok: false,
        errorCode: 'device_cookie_write_outcome_unknown',
        error: error && error.message ? error.message : '设备 Cookie 写入结果未知',
        outcome: 'UNKNOWN_OUTCOME',
        automaticRetryAllowed: false,
        guardSessionId: sessionId,
      };
    }
    return requireOzonCdnWriteSuccess(
      normalizedShopId,
      sessionId,
      requestSha256,
      guard.preexisting,
      result,
    );
  });
}

async function fetchStoredOzonCompanyIdForSync(shopId) {
  const result = await readOzonCdnAuthForSync(shopId);
  return normalizeOzonCompanyIdForSync(result && result.ok && result.data && result.data.companyId);
}

function ozonCdnWriteError(result) {
  const error = new Error(result && result.error || '同步店铺 Cookie 失败');
  error.errorCode = result && result.errorCode || 'device_cookie_write_failed';
  if (result && result.outcome) error.outcome = result.outcome;
  if (result && result.automaticRetryAllowed === false) error.automaticRetryAllowed = false;
  return error;
}

function publicOzonSyncError(error) {
  return {
    ok: false,
    error: error && error.message ? error.message : String(error),
    ...(error && error.errorCode ? { errorCode: error.errorCode } : {}),
    ...(error && error.outcome ? { outcome: error.outcome } : {}),
    ...(error && error.automaticRetryAllowed === false ? { automaticRetryAllowed: false } : {}),
  };
}

async function ozonCdnWriteRequestSha256(payload) {
  const normalized = {
    cookie: payload && typeof payload.cookie === 'string' ? payload.cookie : null,
    companyId: payload && payload.companyId != null ? String(payload.companyId) : null,
  };
  if (payload && payload.clearCookie === true) normalized.clearCookie = true;
  const bytes = new TextEncoder().encode(JSON.stringify(normalized));
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return Array.from(digest, (value) => value.toString(16).padStart(2, '0')).join('');
}

async function enqueueOzonCdnWrite(shopId, task) {
  const key = shopId;
  const previous = ozonCdnWriteQueues.get(key) || Promise.resolve();
  const run = previous.catch(() => {}).then(async () => {
    const status = await getLogisticsDeviceCredentials().getStatus();
    const sessionId = status && status.state === 'paired'
      ? deviceShopIdentifier(status.sessionId)
      : null;
    if (!sessionId) throw ozonCdnWriteError({
      errorCode: 'device_unpaired',
      error: '设备未配对',
    });
    return task(sessionId);
  });
  let tail;
  tail = run.catch(() => {}).finally(() => {
    if (ozonCdnWriteQueues.get(key) === tail) ozonCdnWriteQueues.delete(key);
  });
  ozonCdnWriteQueues.set(key, tail);
  return run;
}

function ozonCdnWriteGuardError(message) {
  const error = new Error(message);
  error.errorCode = 'device_cookie_write_guard_unavailable';
  error.outcome = 'UNKNOWN_OUTCOME';
  error.automaticRetryAllowed = false;
  return error;
}

function normalizeOzonCdnWriteGuard(guard) {
  if (!guard || typeof guard !== 'object') return null;
  const shopId = deviceShopIdentifier(guard.shopId);
  const sessionId = deviceShopIdentifier(guard.sessionId);
  const requestSha256 = toText(guard.requestSha256).trim().toLowerCase();
  const createdAt = toText(guard.createdAt).trim();
  if (
    !shopId
    || !sessionId
    || !/^[a-f0-9]{64}$/.test(requestSha256)
    || guard.outcome !== 'UNKNOWN_OUTCOME'
    || !createdAt
    || createdAt.length > 64
  ) return null;
  return { shopId, sessionId, requestSha256, outcome: 'UNKNOWN_OUTCOME', createdAt };
}

function ozonCdnWriteGuardKey(guard) {
  return `${guard.sessionId}\n${guard.shopId}`;
}

function normalizeOzonCdnWriteGuards(value, source) {
  if (value === undefined) return [];
  if (!Array.isArray(value)) {
    throw ozonCdnWriteGuardError(`设备 Cookie UNKNOWN guard ${source} 格式无效`);
  }
  const guards = value.map(normalizeOzonCdnWriteGuard);
  if (guards.some((guard) => !guard)) {
    throw ozonCdnWriteGuardError(`设备 Cookie UNKNOWN guard ${source} 包含无效记录`);
  }
  return guards;
}

function replaceOzonCdnMemoryGuards(guards) {
  ozonCdnMemoryGuards.clear();
  guards.forEach((guard) => {
    ozonCdnMemoryGuards.set(ozonCdnWriteGuardKey(guard), guard);
  });
}

function ozonCdnLocalGuardStorage() {
  const area = chrome.storage && chrome.storage.local;
  if (
    !area
    || typeof area.get !== 'function'
    || typeof area.set !== 'function'
    || typeof area.remove !== 'function'
  ) throw ozonCdnWriteGuardError('设备 Cookie UNKNOWN guard 本地存储不可用');
  return area;
}

function mergeOzonCdnWriteGuard(guards, guard) {
  const key = ozonCdnWriteGuardKey(guard);
  const existing = guards.get(key);
  if (existing && existing.requestSha256 !== guard.requestSha256) {
    throw ozonCdnWriteGuardError('设备 Cookie UNKNOWN guard 存在冲突请求');
  }
  guards.set(key, existing || guard);
}

async function readOzonCdnWriteGuards(activeSessionId) {
  const sessionId = deviceShopIdentifier(activeSessionId);
  if (!sessionId) throw ozonCdnWriteGuardError('设备 Cookie UNKNOWN guard 会话无效');
  let stored;
  try {
    stored = await ozonCdnLocalGuardStorage().get([SS_ERP_OZON_CDN_WRITE_GUARDS_KEY]);
  } catch (_error) {
    throw ozonCdnWriteGuardError('设备 Cookie UNKNOWN guard 无法读取');
  }
  const persisted = normalizeOzonCdnWriteGuards(
    stored && stored[SS_ERP_OZON_CDN_WRITE_GUARDS_KEY],
    'local',
  ).filter((guard) => guard.sessionId === sessionId);
  const guards = new Map();
  persisted.forEach((guard) => mergeOzonCdnWriteGuard(guards, guard));
  Array.from(ozonCdnMemoryGuards.values())
    .filter((guard) => guard.sessionId === sessionId)
    .forEach((guard) => mergeOzonCdnWriteGuard(guards, guard));
  if (guards.size > SS_ERP_OZON_CDN_WRITE_GUARD_MAX) {
    throw ozonCdnWriteGuardError('设备 Cookie UNKNOWN guard 超出授权店铺上限');
  }
  return Array.from(guards.values());
}

async function writeOzonCdnWriteGuards(value) {
  const guards = normalizeOzonCdnWriteGuards(value, 'memory');
  const unique = new Map();
  guards.forEach((guard) => mergeOzonCdnWriteGuard(unique, guard));
  if (unique.size > SS_ERP_OZON_CDN_WRITE_GUARD_MAX) {
    throw ozonCdnWriteGuardError('设备 Cookie UNKNOWN guard 超出授权店铺上限');
  }
  const canonical = Array.from(unique.values());
  try {
    const area = ozonCdnLocalGuardStorage();
    if (canonical.length) {
      await area.set({ [SS_ERP_OZON_CDN_WRITE_GUARDS_KEY]: canonical });
    } else {
      await area.remove([SS_ERP_OZON_CDN_WRITE_GUARDS_KEY]);
    }
  } catch (_error) {
    throw ozonCdnWriteGuardError('设备 Cookie UNKNOWN guard 无法持久化');
  }
  replaceOzonCdnMemoryGuards(canonical);
}

function mutateOzonCdnWriteGuards(activeSessionId, mutator) {
  const run = ozonCdnGuardStorageQueue.catch(() => {}).then(async () => {
    const current = await readOzonCdnWriteGuards(activeSessionId);
    const mutation = mutator(current);
    await writeOzonCdnWriteGuards(mutation.guards);
    return mutation.value;
  });
  ozonCdnGuardStorageQueue = run.catch(() => {});
  return run;
}

async function prepareOzonCdnWriteGuard(
  shopId,
  sessionId,
  requestSha256,
  automatic,
  writeEpoch,
) {
  const normalizedShopId = deviceShopIdentifier(shopId);
  const operationSessionId = deviceShopIdentifier(sessionId);
  if (!normalizedShopId || !operationSessionId || !/^[a-f0-9]{64}$/.test(requestSha256)) {
    throw ozonCdnWriteGuardError('设备 Cookie UNKNOWN guard 输入无效');
  }
  const currentEpoch = ozonCdnWriteEpochs.get(normalizedShopId) || 0;
  if (currentEpoch !== writeEpoch) {
    const error = new Error('设备 Cookie 写入队列已被未知结果中止，请重新发起手动同步');
    error.errorCode = 'device_cookie_write_queue_superseded';
    error.outcome = 'UNKNOWN_OUTCOME';
    error.automaticRetryAllowed = false;
    throw error;
  }
  return mutateOzonCdnWriteGuards(operationSessionId, (guards) => {
    const activeGuard = guards.find((guard) => guard.shopId === normalizedShopId) || null;
    if (activeGuard) {
      if (!automatic && activeGuard.requestSha256 === requestSha256) {
        return { guards, value: { preexisting: true } };
      }
      const error = new Error(automatic
        ? '上次设备 Cookie 写入结果未知，已停止后台自动重试；请手动同步相同内容确认'
        : '上次设备 Cookie 写入结果未知，只允许手动重试相同内容或重新配对');
      error.errorCode = 'device_cookie_write_blocked_unknown';
      error.outcome = 'UNKNOWN_OUTCOME';
      error.automaticRetryAllowed = false;
      throw error;
    }
    const next = guards.concat({
      shopId: normalizedShopId,
      sessionId: operationSessionId,
      requestSha256,
      outcome: 'UNKNOWN_OUTCOME',
      createdAt: new Date().toISOString(),
    });
    return { guards: next, value: { preexisting: false } };
  });
}

async function clearOzonCdnWriteGuard(shopId, sessionId, requestSha256) {
  const normalizedShopId = deviceShopIdentifier(shopId);
  if (!normalizedShopId) return;
  await mutateOzonCdnWriteGuards(sessionId, (guards) => ({
    guards: guards.filter((guard) => (
      guard.shopId !== normalizedShopId
      || guard.requestSha256 !== requestSha256
    )),
    value: undefined,
  }));
}

function advanceOzonCdnWriteEpoch(shopId) {
  const normalizedShopId = deviceShopIdentifier(shopId) || shopId;
  ozonCdnWriteEpochs.set(
    normalizedShopId,
    (ozonCdnWriteEpochs.get(normalizedShopId) || 0) + 1,
  );
}

async function requireOzonCdnWriteSuccess(
  shopId,
  sessionId,
  requestSha256,
  preexisting,
  result,
) {
  if (result && result.ok) {
    try {
      await clearOzonCdnWriteGuard(shopId, sessionId, requestSha256);
    } catch (error) {
      advanceOzonCdnWriteEpoch(shopId);
      throw error;
    }
    return result;
  }
  if (result && result.outcome === 'UNKNOWN_OUTCOME') {
    advanceOzonCdnWriteEpoch(shopId);
  } else if (!preexisting) {
    try {
      await clearOzonCdnWriteGuard(shopId, sessionId, requestSha256);
    } catch (error) {
      advanceOzonCdnWriteEpoch(shopId);
      throw error;
    }
  }
  throw ozonCdnWriteError(result);
}

function ensureOzonAutoSyncAlarm() {
  try {
    if (!chrome.alarms || typeof chrome.alarms.create !== 'function') return;
    chrome.alarms.create(SS_ERP_OZON_AUTO_SYNC_ALARM_NAME, {
      periodInMinutes: SS_ERP_OZON_AUTO_SYNC_INTERVAL_MINUTES,
      delayInMinutes: 1,
    });
  } catch (error) {
    console.warn('[SS ERP] create Ozon auto sync alarm failed:', error);
  }
}

async function getOzonAutoSyncConnection() {
  const result = await chrome.storage.local.get([
    OZON_CALC_ERP_ENDPOINT_KEY,
    OZON_CALC_ERP_TOKEN_KEY,
    'ss_erp_connection',
  ]);
  const conn = result.ss_erp_connection || {};
  const endpoint = normalizeEndpoint(result[OZON_CALC_ERP_ENDPOINT_KEY] || conn.baseUrl || '');
  const token = toText(result[OZON_CALC_ERP_TOKEN_KEY] || conn.token).trim();
  return {
    apiBase: endpoint ? endpoint.replace(/\/api\/.*$/, '') : '',
    token,
  };
}

async function readOzonShopsForAutoSync() {
  const deviceResult = await readExtensionDeviceOzonShops();
  if (deviceResult && deviceResult.ok) return deviceResult.data || [];
  throw new Error(deviceResult && deviceResult.error || '设备店铺读取失败');
}

function shopMatchesOzonCompanyId(shop, companyId) {
  const target = normalizeOzonCompanyIdForSync(companyId);
  if (!target || !shop || typeof shop !== 'object') return false;
  return [
    shop.companyId,
    shop.ozonCompanyId,
    shop.sellerCompanyId,
    shop.sellerId,
    shop.clientId,
    shop.accountId,
  ].some((value) => normalizeOzonCompanyIdForSync(value) === target);
}

async function resolveOzonAutoSyncShop(companyId, options) {
  const storage = await chrome.storage.local.get(['ss_erp_cookie_shop', 'ss_erp_selected_shop']);
  const shops = await readOzonShopsForAutoSync();
  const normalizedCompanyId = normalizeOzonCompanyIdForSync(companyId);
  const matches = normalizedCompanyId
    ? shops.filter((shop) => shopMatchesOzonCompanyId(shop, normalizedCompanyId))
    : [];
  if (matches.length === 1 && matches[0].id) {
    const matched = matches[0];
    await chrome.storage.local.set({ ss_erp_cookie_shop: matched.id, ss_erp_selected_shop: matched.id });
    return matched;
  }
  if (normalizedCompanyId) return null;
  if (options && options.requireCompanyMatch === true) return null;
  const fallbackId = toText(storage.ss_erp_cookie_shop || storage.ss_erp_selected_shop).trim();
  const fallback = fallbackId ? shops.find((shop) => shop.id === fallbackId) : null;
  return fallback || (shops.length === 1 ? shops[0] : null);
}

async function updateOzonSyncTimes(patch) {
  try {
    const current = await chrome.storage.local.get([SS_ERP_SYNC_TIMES_KEY]);
    const times = current[SS_ERP_SYNC_TIMES_KEY] && typeof current[SS_ERP_SYNC_TIMES_KEY] === 'object'
      ? current[SS_ERP_SYNC_TIMES_KEY]
      : {};
    await chrome.storage.local.set({ [SS_ERP_SYNC_TIMES_KEY]: { ...times, ...patch } });
    return true;
  } catch (_error) {
    return false;
  }
}

async function syncOzonCookieToShopForSync(shopId, options) {
  const normalizedShopId = toText(shopId).trim();
  if (!normalizedShopId) throw new Error('缺少 shopId，请先选择目标店铺');
  const activeSite = typeof resolveActiveSellerSiteForSync === 'function'
    ? await resolveActiveSellerSiteForSync(options && options.sellerSite)
    : '';
  const [cookies, tabCookieStr, tabCompanyId, authCookieState] = await Promise.all([
    getOzonSellerCookiesForSync(activeSite),
    readOzonSellerCookieStringFromOpenTabForSync(activeSite),
    readOzonSellerCookieValueFromOpenTabForSync('sc_company_id', activeSite),
    options && options.clearIfMissingAuth === true
      ? hasCurrentOzonSellerAuthCookieForSync(activeSite)
      : Promise.resolve(null),
  ]);
  const cookieStr = mergeCookieStringsForSync(cookieStringFromOzonCookiesForSync(cookies, activeSite), tabCookieStr);

  const payloadCompanyId = normalizeOzonCompanyIdForSync(options && options.companyId);
  const cookieCompanyId = findOzonCompanyIdFromCookies(cookies, activeSite);
  const [capturedCompanyId, storedCompanyId] = await Promise.all([
    getCapturedOzonCompanyIdForSync(),
    fetchStoredOzonCompanyIdForSync(normalizedShopId),
  ]);
  const preferStoredCompanyId = options && options.useStoredCompanyId === true;
  const automatic = options && options.automatic === true;
  const requireCompanyMatch = automatic || (options && options.requireCompanyMatch === true);
  const clearCookie = options && options.clearIfMissingAuth === true && authCookieState === false;
  const liveCompanyIds = [tabCompanyId, cookieCompanyId]
    .map(normalizeOzonCompanyIdForSync)
    .filter((value, index, values) => value && values.indexOf(value) === index);
  if (clearCookie && (
    !payloadCompanyId
    || !storedCompanyId
    || payloadCompanyId !== storedCompanyId
  )) {
    const error = new Error('当前 seller 店铺与 ERP 店铺绑定不一致，已停止 Cookie 撤销');
    error.errorCode = 'ozon_company_binding_mismatch';
    throw error;
  }
  if (!clearCookie && requireCompanyMatch && (
    !payloadCompanyId
    || liveCompanyIds.length === 0
    || liveCompanyIds.some((value) => value !== payloadCompanyId)
  )) {
    const error = new Error('当前 seller 店铺与已解析的 ERP 店铺不一致，已停止自动同步');
    error.errorCode = 'ozon_company_binding_mismatch';
    throw error;
  }
  const companyIdCandidates = requireCompanyMatch
    ? [payloadCompanyId]
    : preferStoredCompanyId
      ? [storedCompanyId, payloadCompanyId, tabCompanyId, capturedCompanyId, cookieCompanyId]
      : [tabCompanyId, payloadCompanyId, capturedCompanyId, cookieCompanyId, storedCompanyId];
  const companyId = companyIdCandidates.find((value) => normalizeOzonCompanyIdForSync(value)) || '';
  if (!clearCookie && !cookieStr) {
    throw new Error('未检测到 seller.lotmi.cn / seller.ozon.ru 登录态，请先登录卖家后台');
  }
  const body = clearCookie ? { clearCookie: true } : { cookie: cookieStr };
  if (companyId) {
    body.companyId = companyId;
    rememberRuntimeOzonCompanyIdForSync(companyId);
  }
  if (!clearCookie && (activeSite === 'lotmi' || activeSite === 'ozon')) {
    body.sellerSite = activeSite;
  }

  let writeResult;
  try {
    writeResult = await writeOzonCdnAuthForSync(
      normalizedShopId,
      body,
      { automatic },
    );
  } catch (error) {
    if (body.sellerSite && error && error.errorCode === 'invalid_ozon_cdn_auth_payload') {
      const legacyBody = { ...body };
      delete legacyBody.sellerSite;
      writeResult = await writeOzonCdnAuthForSync(
        normalizedShopId,
        legacyBody,
        { automatic },
      );
    } else {
      throw error;
    }
  }
  const now = new Date().toISOString();
  await updateOzonSyncTimes({ cookie: now }).catch(() => false);
  return {
    ok: true,
    authMode: writeResult.authMode,
    shopId: normalizedShopId,
    companyId: companyId || '',
    cleared: clearCookie,
    data: writeResult.data,
    syncedAt: now,
  };
}

globalThis.syncOzonCookieToShopForSync = syncOzonCookieToShopForSync;

async function syncCurrentOzonCookieForSync(options) {
  const capturedCompanyId = normalizeOzonCompanyIdForSync(
    (options && options.companyId)
    || await getCapturedOzonCompanyIdForSync()
    || await readOzonSellerCookieValueFromOpenTabForSync('sc_company_id')
  );
  const automatic = options && options.automatic === true;
  const shop = await resolveOzonAutoSyncShop(capturedCompanyId, {
    requireCompanyMatch: automatic,
  });
  if (!shop || !shop.id) {
    throw new Error('未找到匹配的 Ozon 店铺，请先在扩展弹窗选择目标店铺，或在 seller.lotmi.cn / seller.ozon.ru 切换到已绑定 company_id 的店铺');
  }

  const result = await syncOzonCookieToShopForSync(shop.id, {
    companyId: capturedCompanyId,
    automatic,
    requireCompanyMatch: Boolean(capturedCompanyId),
    clearIfMissingAuth: options && options.clearIfMissingAuth === true,
  });
  try {
    const stateRow = await chrome.storage.local.get([SS_ERP_OZON_AUTO_SYNC_STATE_KEY]);
    const state = stateRow[SS_ERP_OZON_AUTO_SYNC_STATE_KEY] && typeof stateRow[SS_ERP_OZON_AUTO_SYNC_STATE_KEY] === 'object'
      ? stateRow[SS_ERP_OZON_AUTO_SYNC_STATE_KEY]
      : {};
    await chrome.storage.local.set({
      [SS_ERP_OZON_AUTO_SYNC_STATE_KEY]: {
        ...state,
        cookieAt: Date.now(),
        lastReason: 'quick_cookie_sync',
        ...(result.companyId ? { lastCompanyId: result.companyId } : {}),
      },
    });
  } catch (_error) {
    // Remote success is authoritative; local timestamps are diagnostics only.
  }
  return result;
}

function runOzonCookieOnlySyncSingleFlight(options) {
  if (ozonCookieOnlySyncInFlight) return ozonCookieOnlySyncInFlight;
  ozonCookieOnlySyncInFlight = syncCurrentOzonCookieForSync({
    ...(options && typeof options === 'object' ? options : {}),
    automatic: true,
  }).finally(() => {
    ozonCookieOnlySyncInFlight = null;
  });
  return ozonCookieOnlySyncInFlight;
}

async function ensureCurrentOzonCookieSyncedForInsights(options) {
  const liveCompanyId = normalizeOzonCompanyIdForSync(
    (options && options.companyId)
    || await getCapturedOzonCompanyIdForSync()
    || await readOzonSellerCookieValueFromOpenTabForSync('sc_company_id')
  );
  const now = Date.now();
  const stateRow = await chrome.storage.local.get([SS_ERP_OZON_AUTO_SYNC_STATE_KEY]);
  const state = stateRow[SS_ERP_OZON_AUTO_SYNC_STATE_KEY] && typeof stateRow[SS_ERP_OZON_AUTO_SYNC_STATE_KEY] === 'object'
    ? stateRow[SS_ERP_OZON_AUTO_SYNC_STATE_KEY]
    : {};
  const lastCookieAt = Number(state.cookieAt) || 0;
  const sameCompany = !liveCompanyId || !state.lastCompanyId || state.lastCompanyId === liveCompanyId;
  if (sameCompany && lastCookieAt && now - lastCookieAt < SS_ERP_OZON_INSIGHT_COOKIE_SYNC_INTERVAL_MS) {
    return { ok: true, skipped: true, reason: 'recent_cookie_sync', companyId: liveCompanyId || state.lastCompanyId || '' };
  }
  return await runOzonCookieOnlySyncSingleFlight({
    ...(options && typeof options === 'object' ? options : {}),
    companyId: liveCompanyId || (options && options.companyId) || '',
  });
}
globalThis.ensureCurrentOzonCookieSyncedForInsights = ensureCurrentOzonCookieSyncedForInsights;

function isOzonSellerTabUrlForSync(value) {
  return Boolean(resolveSellerSiteFromUrlForSync(value));
}

function isOzonSellerCookieDomainForSync(value) {
  const domain = toText(value).trim().toLowerCase().replace(/^\./, '');
  return domain === 'ozon.ru' || domain.endsWith('.ozon.ru')
    || domain === 'lotmi.cn' || domain.endsWith('.lotmi.cn');
}

function isOzonSellerSessionAuthCookieForSync(cookie) {
  if (!cookie || !isOzonSellerCookieDomainForSync(cookie.domain)) return false;
  return SS_ERP_OZON_AUTH_COOKIE_NAME_PATTERN.test(toText(cookie.name).trim());
}

async function hasCurrentOzonSellerAuthCookieForSync(site) {
  if (!chrome.cookies || typeof chrome.cookies.getAll !== 'function') return null;
  const targetSite = site === 'lotmi' || site === 'ozon'
    ? site
    : await resolveActiveSellerSiteForSync();
  const queries = OZON_SELLER_SITES[targetSite].authQueries;
  let completedQueries = 0;
  for (const query of queries) {
    try {
      const cookies = await chrome.cookies.getAll(query);
      completedQueries += 1;
      if ((cookies || []).some(isOzonSellerSessionAuthCookieForSync)) return true;
    } catch (_error) {}
  }
  return completedQueries === queries.length ? false : null;
}

function isRelevantOzonSellerAuthCookieForSync(cookie) {
  if (!cookie || !isOzonSellerCookieDomainForSync(cookie.domain)) return false;
  const name = toText(cookie.name).trim();
  return name === 'sc_company_id' || isOzonSellerSessionAuthCookieForSync(cookie);
}

function flushOzonSellerCookieLifecycleSync() {
  ozonSellerCookieLifecycleTimer = null;
  if (!ozonSellerCookieLifecyclePending) return;
  if (ozonCookieOnlySyncInFlight) {
    const scheduleAfterCurrent = () => {
      if (ozonSellerCookieLifecyclePending) scheduleOzonSellerCookieLifecycleSync();
    };
    ozonCookieOnlySyncInFlight.then(scheduleAfterCurrent, scheduleAfterCurrent);
    return;
  }

  ozonSellerCookieLifecyclePending = false;
  const clearIfMissingAuth = ozonSellerCookieRemovalPending;
  ozonSellerCookieRemovalPending = false;
  runOzonCookieOnlySyncSingleFlight({ automatic: true, clearIfMissingAuth })
    .then(async (result) => {
      if (result && result.cleared === true) {
        const authCookieState = await hasCurrentOzonSellerAuthCookieForSync();
        if (authCookieState === false) await clearRuntimeOzonCompanyIdForSync();
        await broadcastOzonCompanyContextChanged();
      }
      return result;
    })
    .catch(() => null)
    .finally(() => {
      if (ozonSellerCookieLifecyclePending) scheduleOzonSellerCookieLifecycleSync();
    });
}

function scheduleOzonSellerCookieLifecycleSync() {
  ozonSellerCookieLifecyclePending = true;
  if (ozonSellerCookieLifecycleTimer !== null) {
    clearTimeout(ozonSellerCookieLifecycleTimer);
  }
  ozonSellerCookieLifecycleTimer = setTimeout(
    flushOzonSellerCookieLifecycleSync,
    SS_ERP_OZON_COOKIE_LIFECYCLE_DEBOUNCE_MS,
  );
}

async function scheduleOzonSellerCookieLifecycleSyncWhenTabExists() {
  if (!chrome.tabs || typeof chrome.tabs.query !== 'function') return;
  const tabs = await chrome.tabs.query({ url: OZON_SELLER_TAB_PATTERNS });
  if ((tabs || []).some((tab) => tab && isOzonSellerTabUrlForSync(tab.url))) {
    scheduleOzonSellerCookieLifecycleSync();
  }
}

function shouldRunOzonAutoSyncSlot(state, key, now, force) {
  if (force) return true;
  const last = Number(state && state[key]) || 0;
  return !last || now - last >= SS_ERP_OZON_AUTO_SYNC_INTERVAL_MS;
}

function summarizeOzonAutoSyncResult(value) {
  if (!value || typeof value !== 'object') return null;
  const summary = { ok: value.ok === true };
  if (value.error) summary.error = toText(value.error).slice(0, 240);
  if (value.errorCode) summary.errorCode = toText(value.errorCode).slice(0, 100);
  if (value.outcome) summary.outcome = toText(value.outcome).slice(0, 100);
  if (value.automaticRetryAllowed === false) summary.automaticRetryAllowed = false;
  if (value.skipped) summary.skipped = true;
  if (value.syncedAt) summary.syncedAt = value.syncedAt;
  if (value.data && typeof value.data === 'object') {
    if (value.data.itemCount !== undefined) summary.itemCount = value.data.itemCount;
    if (value.data.period !== undefined) summary.period = value.data.period;
  }
  return summary;
}

async function runOzonAutoSyncMaintenance(options) {
  const now = Date.now();
  const force = options && options.force === true;
  const reason = toText(options && options.reason).trim() || 'scheduled';

  const stateRow = await chrome.storage.local.get([SS_ERP_OZON_AUTO_SYNC_STATE_KEY]);
  const state = stateRow[SS_ERP_OZON_AUTO_SYNC_STATE_KEY] && typeof stateRow[SS_ERP_OZON_AUTO_SYNC_STATE_KEY] === 'object'
    ? stateRow[SS_ERP_OZON_AUTO_SYNC_STATE_KEY]
    : {};
  const capturedCompanyId = normalizeOzonCompanyIdForSync((options && options.companyId) || await getCapturedOzonCompanyIdForSync() || await readOzonSellerCookieValueFromOpenTabForSync('sc_company_id'));
  const shop = await resolveOzonAutoSyncShop(capturedCompanyId, {
    requireCompanyMatch: true,
  });
  if (!shop || !shop.id) return { ok: false, skipped: true, reason: 'missing_ozon_shop' };

  const nextState = { ...state, lastReason: reason };
  const result = { ok: true, shopId: shop.id, companyId: capturedCompanyId || '', cookie: null, analytics: null, graphs: null };
  const companyChanged = capturedCompanyId && capturedCompanyId !== state.lastCompanyId;

  const cookieSyncRequired = shouldRunOzonAutoSyncSlot(
    state,
    'cookieAt',
    now,
    force || companyChanged,
  );
  if (cookieSyncRequired) {
    try {
      result.cookie = await syncOzonCookieToShopForSync(shop.id, {
        companyId: capturedCompanyId,
        automatic: true,
      });
      nextState.cookieAt = now;
      if (capturedCompanyId) nextState.lastCompanyId = capturedCompanyId;
    } catch (error) {
      result.cookie = publicOzonSyncError(error);
    }
  }
  const shopBindingVerified = !cookieSyncRequired || Boolean(result.cookie && result.cookie.ok);
  if (!shopBindingVerified) {
    result.ok = false;
    result.analytics = { ok: false, skipped: true, reason: 'company_binding_unverified' };
    result.graphs = { ok: false, skipped: true, reason: 'company_binding_unverified' };
  }

  if (shopBindingVerified && shouldRunOzonAutoSyncSlot(
    state,
    'analyticsAt',
    now,
    force || companyChanged,
  )) {
    const syncAnalytics = globalThis.SS_ERP_COLLECT_BACKGROUND && globalThis.SS_ERP_COLLECT_BACKGROUND.syncShopAnalyticsToErp;
    let response;
    try {
      response = typeof syncAnalytics === 'function'
        ? await syncAnalytics(shop.id, capturedCompanyId || undefined)
        : { ok: false, error: 'Ozon 分析同步模块未加载' };
    } catch (error) {
      response = publicOzonSyncError(error);
    }
    result.analytics = response;
    if (response && response.ok) {
      nextState.analyticsAt = now;
      await updateOzonSyncTimes({ analytics: new Date(now).toISOString() }).catch(() => false);
    }
  }

  if (shopBindingVerified && shouldRunOzonAutoSyncSlot(
    state,
    'graphsAt',
    now,
    force || companyChanged,
  )) {
    const syncGraphs = globalThis.SS_ERP_COLLECT_BACKGROUND && globalThis.SS_ERP_COLLECT_BACKGROUND.syncShopGraphsToErp;
    let response;
    try {
      response = typeof syncGraphs === 'function'
        ? await syncGraphs(shop.id, capturedCompanyId || undefined, 30)
        : { ok: false, error: 'Ozon 图表同步模块未加载' };
    } catch (error) {
      response = publicOzonSyncError(error);
    }
    result.graphs = response;
    if (response && response.ok) {
      nextState.graphsAt = now;
      await updateOzonSyncTimes({ graphs: new Date(now).toISOString() }).catch(() => false);
    }
  }

  nextState.updatedAt = new Date(now).toISOString();
  nextState.lastResult = {
    cookie: summarizeOzonAutoSyncResult(result.cookie),
    analytics: summarizeOzonAutoSyncResult(result.analytics),
    graphs: summarizeOzonAutoSyncResult(result.graphs),
  };
  await chrome.storage.local.set({ [SS_ERP_OZON_AUTO_SYNC_STATE_KEY]: nextState }).catch(() => {});
  return result;
}

function enqueueOzonAutoSyncMaintenance(options) {
  const run = ozonAutoSyncMaintenanceQueue.then(() => runOzonAutoSyncMaintenance(options));
  ozonAutoSyncMaintenanceQueue = run.catch(() => null);
  return run;
}

async function broadcastOzonCompanyContextChanged() {
  if (typeof globalThis.invalidateOzonWorkbenchInsightContext === 'function') {
    globalThis.invalidateOzonWorkbenchInsightContext();
  }
  if (!chrome.tabs || typeof chrome.tabs.query !== 'function'
    || typeof chrome.tabs.sendMessage !== 'function') return;
  const tabs = await chrome.tabs.query({
    url: [
      'https://*.ozon.ru/*',
      'https://*.ozon.kz/*',
      'https://*.ozon.by/*',
    ],
  });
  await Promise.allSettled((tabs || []).filter((tab) => tab && Number.isInteger(tab.id)).map((tab) => (
    chrome.tabs.sendMessage(tab.id, { type: 'ss-erp:ozon-company-context-changed' })
  )));
}

function flushOzonCompanyMaintenance() {
  ozonCompanyMaintenanceTimer = null;
  const companyId = ozonPendingMaintenanceCompanyId;
  ozonPendingMaintenanceCompanyId = '';
  if (!companyId) return;
  enqueueOzonAutoSyncMaintenance({ reason: 'company_id_cookie_changed', companyId }).catch(() => {
    console.warn('[SS ERP] Ozon auto sync after company switch failed');
  });
}

function scheduleOzonCompanyMaintenance(companyId) {
  const normalized = normalizeOzonCompanyIdForSync(companyId);
  if (!normalized) return;
  ozonPendingMaintenanceCompanyId = normalized;
  if (ozonCompanyMaintenanceTimer !== null) clearTimeout(ozonCompanyMaintenanceTimer);
  ozonCompanyMaintenanceTimer = setTimeout(
    flushOzonCompanyMaintenance,
    SS_ERP_OZON_COOKIE_LIFECYCLE_DEBOUNCE_MS,
  );
}

function handleCapturedOzonCompanyIdForSync(companyId, capturedAt) {
  const previousCompanyId = getRuntimeOzonCompanyIdForSync();
  const nextCompanyId = rememberRuntimeOzonCompanyIdForSync(companyId, capturedAt);
  if (nextCompanyId && nextCompanyId !== previousCompanyId) {
    broadcastOzonCompanyContextChanged().catch(() => {});
    scheduleOzonCompanyMaintenance(nextCompanyId);
  }
  return nextCompanyId;
}

async function readOzonAutoSyncStatus() {
  const [connection, deviceConnection, stateRow] = await Promise.all([
    getOzonAutoSyncConnection(),
    getLogisticsDeviceCredentials().getConnection().catch(() => null),
    chrome.storage.local.get([SS_ERP_OZON_AUTO_SYNC_STATE_KEY]),
  ]);
  const state = stateRow[SS_ERP_OZON_AUTO_SYNC_STATE_KEY] && typeof stateRow[SS_ERP_OZON_AUTO_SYNC_STATE_KEY] === 'object'
    ? { ...stateRow[SS_ERP_OZON_AUTO_SYNC_STATE_KEY] }
    : {};
  try {
    const capturedCompanyId = normalizeOzonCompanyIdForSync(
      await getCapturedOzonCompanyIdForSync() || await readOzonSellerCookieValueFromOpenTabForSync('sc_company_id')
    );
    if (capturedCompanyId && !state.lastCompanyId) state.lastCompanyId = capturedCompanyId;
  } catch (_) {
    // Status reads must stay non-blocking; the maintenance action performs the real diagnostics.
  }
  return {
    ok: true,
    hasErpConnection: Boolean(deviceConnection && deviceConnection.baseUrl)
      || Boolean(connection.apiBase && connection.token),
    apiBase: deviceConnection && deviceConnection.baseUrl || connection.apiBase || '',
    intervalMinutes: SS_ERP_OZON_AUTO_SYNC_INTERVAL_MINUTES,
    state,
  };
}

if (chrome.tabs && chrome.tabs.onUpdated) {
  chrome.tabs.onUpdated.addListener((_tabId, changeInfo, tab) => {
    if (!changeInfo || changeInfo.status !== 'complete') return;
    if (!isOzonSellerTabUrlForSync(tab && tab.url)) return;
    scheduleOzonSellerCookieLifecycleSync();
  });
}

if (chrome.runtime.onStartup) {
  chrome.runtime.onStartup.addListener(() => {
    injectErpBridgeIntoOpenTabs().catch(() => {});
    scheduleOzonSellerCookieLifecycleSyncWhenTabExists().catch(() => {});
  });
}

if (chrome.alarms && chrome.alarms.onAlarm) {
  chrome.alarms.onAlarm.addListener((alarm) => {
    if (!alarm) return;
    if ((alarm.name === SS_ERP_LOGISTICS_CAPTURE_ALARM_NAME
      || alarm.name === SS_ERP_LOGISTICS_RULE_SYNC_ALARM_NAME)
      && !isLogisticsDistributionFeatureEnabled()) {
      disableLogisticsDistributionAlarms();
      return;
    }
    if (alarm.name === SS_ERP_LOGISTICS_CAPTURE_ALARM_NAME) {
      runScheduledLogisticsCapture({ reason: 'alarm' }).catch((error) => {
        console.warn('[SS ERP] logistics capture alarm poll failed:', error);
      });
      return;
    }
    if (alarm.name === SS_ERP_LOGISTICS_RULE_SYNC_ALARM_NAME) {
      runScheduledLogisticsRuleSync({ reason: 'alarm' }).catch((error) => {
        console.warn('[SS ERP] logistics rule alarm sync failed:', error);
      });
      return;
    }
    if (alarm.name === 'ss-erp-jingpu-upload-queue') {
      const qWorker = getJingpuUploadQueueWorker();
      if (qWorker) {
        qWorker.tick({ reason: 'alarm' }).catch((error) => {
          console.warn('[SS ERP] jingpu upload queue alarm tick failed:', error);
        });
      }
      return;
    }
    if (alarm.name !== SS_ERP_OZON_AUTO_SYNC_ALARM_NAME) return;
    enqueueOzonAutoSyncMaintenance({ reason: 'alarm' }).catch((error) => {
      console.warn('[SS ERP] Ozon auto sync alarm failed:', error);
    });
  });
}

function handleOzonSellerCookieChange(change) {
  const cookie = change && change.cookie;
  if (!isRelevantOzonSellerAuthCookieForSync(cookie)) return;
  const changedSite = resolveSellerSiteFromCookieDomainForSync(cookie && cookie.domain);
  if (changedSite) lastActiveOzonSellerSiteForSync = changedSite;
  if (change.removed) {
    ozonSellerCookieRemovalPending = true;
    if (cookie.name === 'sc_company_id') broadcastOzonCompanyContextChanged().catch(() => {});
    scheduleOzonSellerCookieLifecycleSync();
    return;
  }
  if (cookie.name === 'sc_company_id') {
    const companyId = rememberRuntimeOzonCompanyIdForSync(cookie.value);
    broadcastOzonCompanyContextChanged().catch(() => {});
    scheduleOzonCompanyMaintenance(companyId);
    return;
  }
  scheduleOzonSellerCookieLifecycleSync();
}

if (chrome.cookies && chrome.cookies.onChanged) {
  chrome.cookies.onChanged.addListener(handleOzonSellerCookieChange);
}

function safeIsoDate(value) {
  const text = toText(value).trim();
  if (text) {
    const parsed = new Date(text);
    if (!Number.isNaN(parsed.getTime())) return parsed.toISOString();
  }
  return new Date().toISOString();
}

function csvEscape(value) {
  const text = toText(value);
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function normalizeVisibleSnapshot(payload) {
  const raw = payload && typeof payload === 'object' ? payload : {};
  const rows = Array.isArray(raw.rows) ? raw.rows.slice(0, 500).map((row) => {
    const item = row && typeof row === 'object' ? row : { text: row };
    return {
      text: toText(item.text).trim().slice(0, 2000),
      sku: toText(item.sku).trim(),
      price: Number(item.price) || 0,
      stock: Number(item.stock) || 0,
      capacity: toText(item.capacity).trim(),
      status: toText(item.status).trim(),
    };
  }) : [];
  return {
    source: toText(raw.source || 'visible-page').trim(),
    pageUrl: toText(raw.pageUrl).trim(),
    title: toText(raw.title).trim().slice(0, 300),
    capturedAt: safeIsoDate(raw.capturedAt),
    metrics: Object.assign({}, raw.metrics || {}, {
      rowCount: rows.length,
    }),
    rows,
  };
}

function exportVisibleSnapshotsAsJson(snapshots) {
  return JSON.stringify({
    exportedAt: new Date().toISOString(),
    snapshots: Array.isArray(snapshots) ? snapshots : [],
  }, null, 2);
}

function exportVisibleSnapshotsAsCsv(snapshots) {
  const rows = ['capturedAt,source,pageUrl,title,rowIndex,sku,price,stock,text'];
  (Array.isArray(snapshots) ? snapshots : []).forEach((snapshot) => {
    const snapshotRows = Array.isArray(snapshot.rows) ? snapshot.rows : [];
    snapshotRows.forEach((row, index) => {
      rows.push([
        snapshot.capturedAt,
        snapshot.source,
        snapshot.pageUrl,
        snapshot.title,
        index + 1,
        row && row.sku,
        row && row.price,
        row && row.stock,
        row && row.text,
      ].map(csvEscape).join(','));
    });
    if (!snapshotRows.length) {
      rows.push([
        snapshot.capturedAt,
        snapshot.source,
        snapshot.pageUrl,
        snapshot.title,
        0,
        '',
        '',
        '',
        '',
      ].map(csvEscape).join(','));
    }
  });
  return rows.join('\n');
}

function normalizeEndpoint(value) {
  const endpoint = toText(value).trim();
  if (!endpoint) return '';
  try {
    const parsed = new URL(endpoint);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '';
    return parsed.toString();
  } catch (error) {
    return '';
  }
}

function buildCaptureCounts(entries) {
  const counts = { seller: 0, official: 0, sellerProducts: 0, all: Array.isArray(entries) ? entries.length : 0 };
  (Array.isArray(entries) ? entries : []).forEach((entry) => {
    const mode = captureEntryMeta(entry).mode || '';
    if (mode === 'seller') counts.seller += 1;
    if (mode === 'official') counts.official += 1;
    if (mode === 'seller-products') counts.sellerProducts += 1;
  });
  return counts;
}

async function fetchJsonOrThrow(url) {
  const response = await fetch(url, { cache: 'no-store', credentials: 'omit' });
  if (!response || !response.ok) {
    throw new Error(`请求失败：${response ? response.status : 'no-response'}`);
  }
  return response.json();
}

async function syncCommissionSnapshot(automatic = false) {
  const parser = globalThis.OZON_CALC_COMMISSION_RATES;
  const runtime = globalThis.OZON_CALC_COMMISSION_SYNC;
  if (!parser || !runtime) {
    throw new Error('佣金费率解析器未加载');
  }
  return runtime.synchronize({ parser, storage: chrome.storage.local, fetchImpl: fetch.bind(globalThis),
    automatic,
    readPublicDocument: globalThis.OZON_CALC_COMMISSION_PUBLIC_DOCUMENT
      ? () => globalThis.OZON_CALC_COMMISSION_PUBLIC_DOCUMENT.read({ tabs: chrome.tabs, scripting: chrome.scripting }) : null,
    urls: OZON_COMMISSION_DOC_URLS, fallbackSnapshot: OZON_COMMISSION_FALLBACK_SNAPSHOT });
}

async function syncFxSnapshot(manualRubRate) {
  const fx = globalThis.OZON_CALC_FX_RATES;
  if (!fx || typeof fx.normalizeApiResponse !== 'function') {
    throw new Error('汇率解析器未加载');
  }
  const payload = await fetchJsonOrThrow(OZON_FX_API_URL);
  const snapshot = fx.normalizeApiResponse(Object.assign({}, payload, {
    sourceUrl: OZON_FX_API_URL,
    provider: 'open.er-api',
  }));
  if (manualRubRate && !(snapshot.cnyPerCurrency && snapshot.cnyPerCurrency.RUB > 0)) {
    snapshot.cnyPerCurrency.RUB = Number(manualRubRate) || 0.08;
  }
  await chrome.storage.local.set({ [OZON_FX_SNAPSHOT_KEY]: snapshot });
  return snapshot;
}

function uniqueStrings(values) {
  const seen = new Set();
  return (Array.isArray(values) ? values : []).map(toText).map((value) => value.trim()).filter((value) => {
    if (!value || seen.has(value)) return false;
    seen.add(value);
    return true;
  });
}

function buildConfigSnapshotFromSellerHar(sellerHar, selectedServiceIds, existingSnapshot) {
  const importer = globalThis.OZON_CALC_HAR_IMPORT;
  const catalogStore = globalThis.OZON_CALC_CATALOG_STORE;
  const ruleEngine = globalThis.OZON_CALC_RULE_ENGINE;
  const schema = globalThis.OZON_CALC_SYNC_SCHEMA;
  if (!importer || typeof importer.importSellerHar !== 'function') throw new Error('后台物流解析器未加载');
  if (!catalogStore || typeof catalogStore.normalizeCatalogPayload !== 'function') throw new Error('物流目录解析器未加载');
  if (!ruleEngine || typeof ruleEngine.normalizeRulePayload !== 'function') throw new Error('物流规则解析器未加载');
  if (!schema || typeof schema.normalizeSnapshot !== 'function') throw new Error('同步配置结构未加载');

  const imported = importer.importSellerHar(sellerHar);
  const catalogSnapshot = catalogStore.normalizeCatalogPayload(imported.catalogSnapshot);
  const ruleSnapshot = ruleEngine.normalizeRulePayload(imported.ruleSnapshot);
  const validIds = new Set(catalogSnapshot.services.map((service) => String(service.id)));
  const requestedIds = uniqueStrings(selectedServiceIds);
  const existingIds = existingSnapshot && existingSnapshot.userConfig
    ? uniqueStrings(existingSnapshot.userConfig.selectedServiceIds)
    : [];
  const selectedIds = (requestedIds.length ? requestedIds : existingIds).filter((id) => validIds.has(id));

  return schema.normalizeSnapshot({
    source: 'extension-settings',
    userConfig: {
      selectedServiceIds: selectedIds,
      resolutionMode: existingSnapshot && existingSnapshot.userConfig
        ? existingSnapshot.userConfig.resolutionMode
        : 'lowest_cost',
      updatedAt: new Date().toISOString(),
    },
    formState: existingSnapshot && existingSnapshot.formState ? existingSnapshot.formState : {},
    catalogSnapshot,
    ruleSnapshot,
  });
}

function buildOfficialSnapshotFromHar(officialHar) {
  const importer = globalThis.OZON_CALC_HAR_IMPORT;
  if (!importer || typeof importer.importOfficialHar !== 'function') throw new Error('官方运费解析器未加载');
  return importer.importOfficialHar(officialHar);
}

function latestCapturedAt(entries) {
  return (Array.isArray(entries) ? entries : []).reduce((latest, entry) => {
    const capturedAt = toText(captureEntryMeta(entry).capturedAt);
    return capturedAt > latest ? capturedAt : latest;
  }, '');
}

function buildCurrentErpPackageContent(result) {
  const captureStore = globalThis.OZON_CALC_CAPTURE_STORE;
  const sellerProductsExporter = globalThis.OZON_CALC_SELLER_PRODUCTS_EXPORT;
  const sellerLogisticsExporter = globalThis.OZON_CALC_SELLER_LOGISTICS_EXPORT;
  const officialFreightExporter = globalThis.OZON_CALC_OFFICIAL_FREIGHT_EXPORT;
  const erpExporter = globalThis.OZON_CALC_ERP_PACKAGE_EXPORT;
  if (!captureStore || typeof captureStore.buildHarPayload !== 'function') throw new Error('capture store 未加载');
  if (!erpExporter || typeof erpExporter.exportErpPackageAsJson !== 'function') throw new Error('erp package exporter 未加载');

  const productPool = Array.isArray(result[OZON_CALC_PRODUCT_POOL_KEY]) ? result[OZON_CALC_PRODUCT_POOL_KEY] : [];
  const entries = Array.isArray(result[OZON_CALC_CAPTURE_ENTRIES_KEY]) ? result[OZON_CALC_CAPTURE_ENTRIES_KEY] : [];
  const visibleSnapshots = Array.isArray(result[OZON_CALC_VISIBLE_SNAPSHOTS_KEY]) ? result[OZON_CALC_VISIBLE_SNAPSHOTS_KEY] : [];
  const sellerProductsHar = captureStore.buildHarPayload(entries, 'seller-products');
  const sellerHar = captureStore.buildHarPayload(entries, 'seller');
  const officialHar = captureStore.buildHarPayload(entries, 'official');
  const allHar = captureStore.buildHarPayload(entries, 'all');
  const sellerProducts = sellerProductsExporter && typeof sellerProductsExporter.extractSellerProductsFromEntries === 'function'
    ? sellerProductsExporter.extractSellerProductsFromEntries(sellerProductsHar.log.entries)
    : [];
  const sellerLogistics = sellerLogisticsExporter && typeof sellerLogisticsExporter.extractSellerLogisticsTemplatesFromEntries === 'function'
    ? sellerLogisticsExporter.extractSellerLogisticsTemplatesFromEntries(sellerHar.log.entries)
    : [];
  const officialFreight = officialFreightExporter && typeof officialFreightExporter.extractOfficialFreightSamplesFromEntries === 'function'
    ? officialFreightExporter.extractOfficialFreightSamplesFromEntries(officialHar.log.entries)
    : [];
  const content = erpExporter.exportErpPackageAsJson({
    productPool,
    sellerProducts,
    sellerLogistics,
    officialFreight,
    visibleSnapshots,
    capturedHar: allHar,
  });
  return {
    content,
    parsed: JSON.parse(content),
  };
}

function buildErpPackageSummaryDiagnostics(counts) {
  const sectionLabels = [
    ['productPool', '选品池'],
    ['sellerProducts', 'seller 商品表'],
    ['sellerLogistics', 'seller 物流模板'],
    ['officialFreight', 'official 运费样本'],
    ['visibleSnapshots', '页面快照'],
    ['capturedHarEntries', 'HAR 捕获'],
  ];
  const normalizedCounts = counts && typeof counts === 'object' ? counts : {};
  const sectionStatus = sectionLabels.map(([key, label]) => {
    const count = Number(normalizedCounts[key]) || 0;
    return {
      key,
      label,
      count,
      ok: count > 0,
    };
  });
  const missingSections = sectionStatus.filter((section) => !section.ok).map((section) => section.key);
  const warnings = sectionStatus.filter((section) => !section.ok).map((section) => '缺少 ' + section.label);
  const totalCount = sectionStatus.reduce((total, section) => total + section.count, 0);
  return {
    sectionStatus,
    missingSections,
    warnings,
    totalCount,
  };
}

let localStateWriteQueue = Promise.resolve();

function enqueueLocalStateWrite(run) {
  const task = localStateWriteQueue.then(run);
  localStateWriteQueue = task.catch(() => {});
  return task;
}

/** Append user-visible history atomically with other local mutations. */
function appendErpPushHistory(result, item) {
  return enqueueLocalStateWrite(async () => {
    const current = await chrome.storage.local.get([OZON_CALC_ERP_PUSH_HISTORY_KEY]);
    const existing = Array.isArray(current[OZON_CALC_ERP_PUSH_HISTORY_KEY]) ? current[OZON_CALC_ERP_PUSH_HISTORY_KEY] : [];
    const historyItem = {
      pushedAt: safeIsoDate(item.pushedAt),
      ok: Boolean(item.ok),
      endpoint: normalizeEndpoint(item.endpoint),
      hasToken: Boolean(item.hasToken),
      status: Number(item.status) || 0,
      counts: item.counts && typeof item.counts === 'object' ? item.counts : {},
      error: toText(item.error).slice(0, 500),
      responseText: toText(item.responseText).slice(0, 500),
    };
    const next = existing.concat([historyItem]).slice(-OZON_CALC_ERP_PUSH_HISTORY_LIMIT);
    await chrome.storage.local.set({ [OZON_CALC_ERP_PUSH_HISTORY_KEY]: next });
    return historyItem;
  });
}

function normalizeSourceCandidateContext(payload, now) {
  const store = globalThis.SS_ERP_SOURCE_CANDIDATE_STORE;
  if (!store || typeof store.normalizeOzonProduct !== 'function') {
    throw new Error('source candidate store 未加载');
  }
  const ozon = store.normalizeOzonProduct(payload && typeof payload === 'object' ? payload : {}, { now });
  if (!ozon.productId && !ozon.url) {
    throw new Error('缺少 Ozon 商品上下文');
  }
  return {
    ozon,
    savedAt: safeIsoDate(now),
  };
}

function getFreshSourceCandidateContext(result) {
  const context = result && result[SS_ERP_SOURCE_CANDIDATE_CONTEXT_KEY];
  if (!context || typeof context !== 'object' || !context.ozon) return null;
  const savedAt = new Date(context.savedAt || '').getTime();
  if (!Number.isFinite(savedAt) || Date.now() - savedAt > SS_ERP_SOURCE_CANDIDATE_CONTEXT_TTL_MS) return null;
  return context;
}

function getSourceQuoteStore() {
  const store = globalThis.SS_ERP_SOURCE_QUOTE_STORE;
  if (!store || typeof store.normalizeQuote !== 'function' || typeof store.upsertQuote !== 'function') {
    throw new Error('source quote store 未加载');
  }
  return store;
}

function normalizeSourceQuoteFromPayload(payload, context, existingQuote) {
  const store = getSourceQuoteStore();
  const raw = payload && typeof payload === 'object' ? payload : {};
  const ozon = raw.ozon || raw.ozonProduct || (context && context.ozon);
  if (!ozon) {
    throw new Error('没有最近的 Ozon 商品上下文，请先在 Ozon 商品页点击“核价找货源”');
  }
  const sourceProduct = raw.sourceProduct || raw.source || raw.product || {};
  return store.normalizeQuote({
    ozon,
    sourceProduct,
    status: raw.status || 'selected_for_costing',
    costCny: raw.costCny,
  }, existingQuote || null, { now: raw.now || new Date().toISOString() });
}

function normalizeComparableUrl(value) {
  return toText(value).trim().split('#')[0].replace(/\/+$/, '');
}

function ozonQuoteMatchesTab(quote, tabUrl) {
  const ozon = quote && quote.ozon || {};
  const url = normalizeComparableUrl(tabUrl);
  if (!url) return false;
  if (ozon.url && normalizeComparableUrl(ozon.url) === url) return true;
  if (ozon.productId && new RegExp('(?:-|/)' + ozon.productId + '(?:/|$)').test(url)) return true;
  return false;
}

async function notifyOzonTabToApplySourceQuote(quote) {
  if (!quote || !quote.ozon || !quote.ozon.url) return;
  let targetTab = null;
  try {
    const tabs = await chrome.tabs.query({
      url: [
        'https://*.ozon.ru/product/*',
        'https://*.ozon.kz/product/*',
        'https://*.ozon.by/product/*'
      ]
    });
    targetTab = (tabs || []).find((tab) => tab && ozonQuoteMatchesTab(quote, tab.url));
  } catch (_error) {}

  if (targetTab && targetTab.id != null) {
    try {
      await chrome.tabs.update(targetTab.id, { active: true });
      if (targetTab.windowId != null) await chrome.windows.update(targetTab.windowId, { focused: true });
    } catch (_error) {}
    try {
      await chrome.tabs.sendMessage(targetTab.id, {
        type: 'ss-erp:source-quote-apply',
        quote,
      });
    } catch (_error) {}
    return;
  }

  try {
    const created = await chrome.tabs.create({ url: quote.ozon.url, active: true });
    if (created && created.id != null) {
      setTimeout(() => {
        try {
          chrome.tabs.sendMessage(created.id, {
            type: 'ss-erp:source-quote-apply',
            quote,
          }).catch(() => {});
        } catch (_error) {}
      }, 1200);
    }
  } catch (_error) {}
}

async function syncSourceCandidateQuote(quote) {
  if (!self.SS_ERP_CLIENT || typeof self.SS_ERP_CLIENT.syncSourceCandidateQuote !== 'function') {
    return { ok: false, error: 'ERP 适配器未加载，请重新加载扩展后重试' };
  }
  try {
    const data = await self.SS_ERP_CLIENT.syncSourceCandidateQuote({
      ozon: quote && quote.ozon,
      sourceProduct: quote && quote.source,
      quote,
    });
    if (!data || data.code !== 1) {
      return { ok: false, error: (data && data.msg) || 'ERP 同步失败' };
    }
    return { ok: true, data: data.data || null };
  } catch (error) {
    return { ok: false, error: error && error.message ? error.message : String(error) };
  }
}

function firstText(values) {
  for (const value of values) {
    const text = toText(value).trim();
    if (text) return text;
  }
  return '';
}

function getHostnameFromUrl(value) {
  try {
    return new URL(toText(value)).hostname.toLowerCase();
  } catch (_error) {
    return '';
  }
}

function normalizeSourcePlatformForCollect(product) {
  const sourceUrl = firstText([product.sourceUrl, product.tabUrl, product.url]);
  const host = firstText([product.sourceHost, getHostnameFromUrl(sourceUrl)]).toLowerCase();
  const raw = firstText([product.sourcePlatform, product.platform, host]).toLowerCase();
  const haystack = [raw, host, sourceUrl.toLowerCase()].join(' ');
  if (haystack.includes('1688')) return '1688';
  if (haystack.includes('pinduoduo') || haystack.includes('yangkeduo') || /\bpdd\b/.test(haystack)) return 'pdd';
  if (haystack.includes('tmall') || haystack.includes('天猫')) return 'tmall';
  if (haystack.includes('taobao') || haystack.includes('淘宝')) return 'taobao';
  return firstText([product.sourcePlatform, product.platform]) || 'source';
}

function normalizeCollectImages(product) {
  const values = [];
  function append(value) {
    if (!value) return;
    if (Array.isArray(value)) {
      value.forEach(append);
      return;
    }
    const text = toText(value).trim();
    const normalized = normalizeCollectImageUrl(text);
    if (normalized && !values.includes(normalized)) values.push(normalized);
  }
  append(product.images);
  append(product.imageUrls);
  append(product.mainImage);
  append(product.imageUrl);
  return values.slice(0, 50);
}

function normalizeCollectImageUrl(value) {
  let text = toText(value).trim();
  if (!text) return '';
  if (text.startsWith('//')) text = 'https:' + text;
  if (!/^https?:\/\//i.test(text)) return '';
  const lower = text.toLowerCase();
  if (/\.(svg)(?:[?#]|$)/i.test(lower)) return '';
  if (/(logo|icon|avatar|badge|coupon|qrcode|qr-code|play_btn|playbtn|operate|operation|\/cms\/)/i.test(lower)) return '';
  if (/[-_]tps[-_]\d{1,4}[-x]\d{1,4}|55-tps|\b2-tps\b|gg_dtc|[-_/]rate(?:[._/-]|$)/i.test(lower)) return '';
  if (/imgextra\/i\d\/600000\d+\/.*(?:-tps-|gg_dtc|160-160|44-45|24-24|16-16)/i.test(lower)) return '';
  try {
    const url = new URL(text);
    url.hash = '';
    url.search = '';
    url.pathname = url.pathname
      .replace(/\.(jpe?g|png|webp)_\.webp$/i, '.$1')
      .replace(/\.(jpe?g|png|webp)_(?:sum|b)\.(?:jpe?g|png|webp)$/i, '.$1')
      .replace(/\.(jpe?g|png|webp)_(?:\d{2,4}x\d{2,4}|q\d+)\.(?:jpe?g|png|webp)$/i, '.$1');
    return url.href;
  } catch (_error) {
    return text;
  }
}

function isForeignOzonTitleTextForSourceCollect(value, product) {
  const platform = normalizeSourcePlatformForCollect(product).toLowerCase();
  if (platform === 'ozon') return false;
  const text = firstText([value]);
  if (!text) return false;
  return /\bozon\b/i.test(text)
    && (/\bsku\b/i.test(text) || /跟卖|核价/.test(text) || /\bozon\b\D{0,16}\d{6,}/i.test(text));
}

function buildSourceCollectFallbackTitle(product, sourceProductId) {
  const platform = normalizeSourcePlatformForCollect(product).toLowerCase();
  const labels = {
    '1688': '1688 商品',
    pdd: '拼多多商品',
    taobao: '淘宝商品',
    tmall: '天猫商品',
    jd: '京东商品',
    temu: 'Temu 商品',
    aliexpress: 'AliExpress 商品',
    wb: 'Wildberries 商品',
  };
  const label = labels[platform] || '货源商品';
  return sourceProductId ? label + ' ' + sourceProductId : label;
}

function pickSourceCollectTitle(product, sourceProductId, candidates) {
  const source = product && typeof product === 'object' ? product : {};
  const values = Array.isArray(candidates)
    ? candidates
    : [source.title, source.titleZh, source.name, source.tabTitle];
  for (const value of values) {
    const text = firstText([value]);
    if (text && !isForeignOzonTitleTextForSourceCollect(text, source)) return text;
  }
  return buildSourceCollectFallbackTitle(source, sourceProductId);
}

function normalizeSourceProductForErpCollect(product) {
  const source = product && typeof product === 'object' ? product : {};
  const sourceUrl = firstText([source.sourceUrl, source.tabUrl, source.url]);
  const sourceProductId = firstText([
    source.sourceProductId,
    source.productId,
    source.goodsId,
    source.offerId,
    source.sku,
  ]);
  const title = pickSourceCollectTitle(source, sourceProductId);
  const unitPriceText = firstText([source.priceText, source.price, source.priceCny]);
  const purchaseCostText = firstText([source.totalCostCny, source.purchaseCostCny, source.landedCostCny, unitPriceText]);
  const selectedSku = source.selectedSku && typeof source.selectedSku === 'object' ? source.selectedSku : null;
  const selectedSkuText = selectedSku ? firstText([selectedSku.skuId, selectedSku.sku, selectedSku.id, selectedSku.name, selectedSku.specText]) : '';
  const item = {
    ...source,
    captureV2: undefined,
    title,
    publishTitle: '',
    sourceTitleRaw: pickSourceCollectTitle(source, sourceProductId, [source.sourceTitleRaw, source.title, source.titleZh, source.name]),
    sourceLocale: firstText([source.sourceLocale]) || 'zh-CN',
    sourceUrl,
    sourcePlatform: normalizeSourcePlatformForCollect(source),
    sourceProductId: sourceProductId || undefined,
    sku: firstText([selectedSkuText, source.sku, sourceProductId]) || undefined,
    images: normalizeCollectImages(source),
    price: purchaseCostText,
    priceText: purchaseCostText,
    unitPriceText,
    shippingCny: source.shippingCny != null ? source.shippingCny : source.freightCny,
    totalCostCny: source.totalCostCny != null ? source.totalCostCny : source.purchaseCostCny,
    selectedSku: selectedSku || undefined,
    // 实测 1095132392645 有 104 个 SKU（13 色 × 8 码），截到 100 会丢掉第 13 色的后 4 个码。
    skuItems: Array.isArray(source.skuItems) ? source.skuItems.slice(0, 1000) : undefined,
    variants: Array.isArray(source.variants) && source.variants.length
      ? source.variants.slice(0, 1000)
      : (Array.isArray(source.skuItems) ? source.skuItems.slice(0, 1000) : undefined),
    priceSourceType: source.priceSourceType,
    currency: firstText([source.currency]) || 'CNY',
  };
  if (!item.weightG && source.grossWeightGrams) item.weightG = source.grossWeightGrams;
  return item;
}

async function notifyErpCollectCompleted(collected, errorCount) {
  try {
    let bridgeMatches = ['http://localhost/*', 'https://localhost/*', 'http://127.0.0.1/*', 'https://127.0.0.1/*'];
    try {
      const mf = chrome.runtime.getManifest();
      const bridge = (mf.content_scripts || []).find((cs) => {
        return Array.isArray(cs.js) && cs.js.indexOf('content/erp-collect-bridge.js') >= 0;
      });
      if (bridge && Array.isArray(bridge.matches) && bridge.matches.length) {
        bridgeMatches = bridge.matches.filter((match) => /^https?:/.test(match));
      }
    } catch (_error) {}
    const erpTabs = await chrome.tabs.query({ url: bridgeMatches });
    for (const tab of erpTabs) {
      try {
        chrome.tabs.sendMessage(tab.id, {
          type: 'ss-erp:collect-completed',
          collected: Number(collected) || 0,
          errorCount: Number(errorCount) || 0,
        });
      } catch (_error) {}
    }
  } catch (_error) {}
}

function enqueueImageSearchJob(task) {
  const run = imageSearchJobsQueue.then(() => task());
  imageSearchJobsQueue = run.catch(() => {});
  return run;
}

function normalizeSourceSearchPlatforms(value) {
  const raw = Array.isArray(value) ? value : [];
  const normalized = [];
  for (const item of raw) {
    const text = toText(item).trim().toLowerCase();
    const platform = text === '1688' || text === 'ali1688'
      ? '1688'
      : (text === 'pdd' || text === 'pinduoduo' ? 'pdd' : (text === 'taobao' || text === 'tb' ? 'taobao' : ''));
    if (platform && !normalized.includes(platform)) normalized.push(platform);
  }
  return normalized;
}

function normalizeRemoteImageUrl(value) {
  const text = toText(value).trim();
  if (!text) return '';
  return text.startsWith('//') ? ('https:' + text) : text;
}

function arrayBufferToBase64(buffer) {
  const bytes = new Uint8Array(buffer || new ArrayBuffer(0));
  let binary = '';
  const chunkSize = 0x8000;
  for (let index = 0; index < bytes.length; index += chunkSize) {
    const chunk = bytes.subarray(index, index + chunkSize);
    binary += String.fromCharCode.apply(null, Array.from(chunk));
  }
  return btoa(binary);
}

async function fetchImageAsBase64(imageUrl) {
  const normalizedUrl = normalizeRemoteImageUrl(imageUrl);
  if (!/^https?:\/\//i.test(normalizedUrl)) throw new Error('缺少可用的 Ozon 主图链接');
  const response = await fetch(normalizedUrl, { credentials: 'omit' });
  if (!response.ok) throw new Error('读取 Ozon 主图失败：HTTP ' + response.status);
  const contentType = response.headers && response.headers.get ? response.headers.get('content-type') : '';
  if (contentType && !/^image\//i.test(contentType)) throw new Error('Ozon 主图响应不是图片');
  const buffer = await response.arrayBuffer();
  if (!buffer || !buffer.byteLength) throw new Error('Ozon 主图为空，无法以图搜图');
  return arrayBufferToBase64(buffer);
}

async function openImageSearchTabsFromOzon(payload) {
  payload = payload && typeof payload === 'object' ? payload : {};
  const prefs = await chrome.storage.local.get([SS_ERP_SOURCE_SEARCH_PLATFORM_PREFS_KEY]);
  const platforms = normalizeSourceSearchPlatforms(payload.platforms).length
    ? normalizeSourceSearchPlatforms(payload.platforms)
    : (normalizeSourceSearchPlatforms(prefs[SS_ERP_SOURCE_SEARCH_PLATFORM_PREFS_KEY]).length
      ? normalizeSourceSearchPlatforms(prefs[SS_ERP_SOURCE_SEARCH_PLATFORM_PREFS_KEY])
      : SS_ERP_DEFAULT_SOURCE_SEARCH_PLATFORMS.slice());
  if (!platforms.length) throw new Error('请至少选择一个核价网站');

  const imageUrl = normalizeRemoteImageUrl(payload.imageUrl || payload.mainImage || payload.image);
  const imageBase64 = toText(payload.imageBase64).trim() || await fetchImageAsBase64(imageUrl);
  const helper = globalThis.SS_ERP_IMAGE_SEARCH_JOB;
  if (!helper || typeof helper.createImageSearchJob !== 'function') {
    throw new Error('image search job helper 未加载');
  }

  const jobsToOpen = await enqueueImageSearchJob(async () => {
    const result = await chrome.storage.local.get([SS_ERP_IMAGE_SEARCH_JOBS_KEY]);
    let jobs = result[SS_ERP_IMAGE_SEARCH_JOBS_KEY] && typeof result[SS_ERP_IMAGE_SEARCH_JOBS_KEY] === 'object'
      ? result[SS_ERP_IMAGE_SEARCH_JOBS_KEY]
      : {};
    const opened = [];
    for (const platform of platforms) {
      const created = helper.createImageSearchJob(jobs, {
        platform,
        imageUrl,
        imageBase64,
        imagePreviewDataUrl: payload.imagePreviewDataUrl,
        imageSize: payload.imageSize,
        ozon: payload.ozon,
      });
      jobs = created.jobs;
      opened.push({ platform, token: created.token, url: created.url });
    }
    await chrome.storage.local.set({ [SS_ERP_IMAGE_SEARCH_JOBS_KEY]: jobs });
    return opened;
  });

  for (const job of jobsToOpen) {
    await chrome.tabs.create({ url: job.url });
  }
  return jobsToOpen;
}

function isOzonPageRuntimeSender(sender) {
  try {
    const url = new URL(String(sender && (sender.url || sender.documentUrl) || ''));
    const hostname = url.hostname.toLowerCase();
    return url.protocol === 'https:' && (
      hostname === 'ozon.ru'
      || hostname.endsWith('.ozon.ru')
      || hostname === 'ozon.kz'
      || hostname.endsWith('.ozon.kz')
      || hostname === 'ozon.by'
      || hostname.endsWith('.ozon.by')
      || hostname === 'seller.lotmi.cn'
      || hostname.endsWith('.seller.lotmi.cn')
    );
  } catch (_error) {
    return false;
  }
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || typeof message !== 'object') return false;

  const runtimeMessagePolicy = globalThis.SS_ERP_RUNTIME_MESSAGE_POLICY;
  if (!runtimeMessagePolicy
    || typeof runtimeMessagePolicy.isKnownRuntimeMessageType !== 'function'
    || typeof runtimeMessagePolicy.isAllowedRuntimeMessageSender !== 'function') {
    sendResponse({ ok: false, error: '扩展消息安全策略不可用' });
    return false;
  }
  if (!runtimeMessagePolicy.isKnownRuntimeMessageType(message.type)) return false;
  if (!runtimeMessagePolicy.isAllowedRuntimeMessageSender(message.type, sender, chrome.runtime.id)) {
    sendResponse({ ok: false, error: '不允许的扩展消息来源' });
    return false;
  }

  // New BYOK/workbench messages must pass the dedicated authorization
  // dispatcher.  Keeping this branch before the legacy handlers prevents a
  // future handler from accidentally inheriting the broad legacy sender matrix
  // or echoing a secret-bearing response.  Phase 1 intentionally registers no
  // Single-image, edit, batch, and server-owned publish handlers all pass through
  // the same sender, payload, and response authorization boundary.
  const runtimeAuthorization = globalThis.SS_ERP_RUNTIME_MESSAGE_AUTHORIZATION;
  const DEFAULT_LOCAL_HOT_CONFIG = {
    schemaVersion: 3,
    configVersion: 'local-fallback',
    ttlSeconds: 600,
    pricing: { thresholdRatio: 1.06, lowFactor: 0.525, highMultiplier: 2.25, singlePriceFactor: 0.95, defaultVatPct: 5 },
    networkAndCsp: { localizedCspEnabled: true, localizedCspUrlRegex: '^https?://([^/]*\\.)?ozon\\.(ru|kz|by)/' },
    ozonLocalizedCsp: { enabled: true, urlRegex: '^https?://([^/]*\\.)?ozon\\.(ru|kz|by)/' },
    features: { ozonCollectEnabled: true, '1688CollectEnabled': true, pddBackfillEnabled: true, taobaoCollectEnabled: true, telemetryEnabled: true },
  };
  function sanitizeHotConfig(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return DEFAULT_LOCAL_HOT_CONFIG;
    const pricing = raw.pricing && typeof raw.pricing === 'object' ? raw.pricing : {};
    const net = raw.networkAndCsp && typeof raw.networkAndCsp === 'object' ? raw.networkAndCsp : {};
    let safeRegex = DEFAULT_LOCAL_HOT_CONFIG.networkAndCsp.localizedCspUrlRegex;
    const candidateRegex = typeof net.localizedCspUrlRegex === 'string'
      ? net.localizedCspUrlRegex
      : (raw.ozonLocalizedCsp && typeof raw.ozonLocalizedCsp.urlRegex === 'string' ? raw.ozonLocalizedCsp.urlRegex : '');
    if (candidateRegex) {
      try { new RegExp(candidateRegex); safeRegex = candidateRegex; } catch (_e) {}
    }
    return Object.assign({}, DEFAULT_LOCAL_HOT_CONFIG, raw, {
      ttlSeconds: Math.min(86400, Math.max(60, Number(raw.ttlSeconds) || 600)),
      pricing: Object.assign({}, DEFAULT_LOCAL_HOT_CONFIG.pricing, pricing),
      networkAndCsp: Object.assign({}, DEFAULT_LOCAL_HOT_CONFIG.networkAndCsp, net, { localizedCspUrlRegex: safeRegex }),
      ozonLocalizedCsp: { enabled: net.localizedCspEnabled !== false, urlRegex: safeRegex },
    });
  }

  if (message.type === 'ss-erp:get-hot-config') {
    (async () => {
      try {
        const stored = await chrome.storage.local.get('ss-erp:hot-config:v1');
        const cached = stored['ss-erp:hot-config:v1'] || null;
        const ttlMs = (cached && cached.data && Number(cached.data.ttlSeconds) ? Number(cached.data.ttlSeconds) : 600) * 1000;
        if (cached && cached.fetchedAt && Date.now() - cached.fetchedAt < ttlMs) {
          sendResponse({ ok: true, data: sanitizeHotConfig(cached.data) });
          return;
        }
        const apiBase = (globalThis.SS_ERP_DEPLOYMENT_DEFAULTS && globalThis.SS_ERP_DEPLOYMENT_DEFAULTS.erpApiBaseUrl) || 'https://ss-erp.com';
        const resp = await fetch(`${String(apiBase).replace(/\/+$/, '')}/api/extension-config/hot-config`);
        const json = await resp.json().catch(() => null);
        if (resp.ok && json && json.code === 1 && json.data) {
          const safeData = sanitizeHotConfig(json.data);
          await chrome.storage.local.set({ 'ss-erp:hot-config:v1': { fetchedAt: Date.now(), data: safeData } });
          if (globalThis.SS_ERP_OZON_RISK_CONTROL_GUARD) {
            void globalThis.SS_ERP_OZON_RISK_CONTROL_GUARD.applyLocalizedOzonCspRule(safeData);
          }
          sendResponse({ ok: true, data: safeData });
          return;
        }
        sendResponse({ ok: true, data: sanitizeHotConfig(cached ? cached.data : null) });
      } catch (_err) {
        sendResponse({ ok: true, data: DEFAULT_LOCAL_HOT_CONFIG });
      }
    })();
    return true;
  }

  if (message.type === 'ss-erp:ozon-image-search-upload') {
    (async () => {
      try {
        const imageUrl = String(message.imageUrl || '').trim();
        if (!/^https?:\/\//i.test(imageUrl)) {
          sendResponse({ ok: false, error: '无效的图片链接' });
          return;
        }
        const imgResp = await fetch(imageUrl);
        if (!imgResp.ok) throw new Error(`拉取主图失败 HTTP ${imgResp.status}`);
        const blob = await imgResp.blob();
        const form = new FormData();
        form.append('file', blob, 'search.jpg');
        const uploadResp = await fetch('https://www.ozon.ru/api/composer-api.bx/_action/searchByImageUpload', {
          method: 'POST',
          credentials: 'include',
          body: form,
        });
        const uploadJson = await uploadResp.json().catch(() => null);
        const imageId = String((uploadJson && (uploadJson.imageId || uploadJson.id || (uploadJson.data && uploadJson.data.imageId))) || '').trim();
        if (!uploadResp.ok || !imageId) {
          throw new Error((uploadJson && uploadJson.error) || `Ozon 以图搜图失败 HTTP ${uploadResp.status}`);
        }
        const searchUrl = `https://www.ozon.ru/search/?from_global=true&image_id=${encodeURIComponent(imageId)}`;
        sendResponse({ ok: true, imageId, searchUrl });
      } catch (err) {
        sendResponse({ ok: false, error: err && err.message ? err.message : 'Ozon 站内搜图失败' });
      }
    })();
    return true;
  }

  // M13-4：1688/淘宝/拼多多货源页一键「Ozon 市场容量雷达」
  // 串联 searchByImageUpload（以图找同款）→ Ozon 搜索裸 JSON 均价带 → 卖家后台 what_to_sell/data/v3 销量与退货率 → 预估净利与选品结论
  if (message.type === 'ss-erp:source-ozon-market-radar') {
    (async () => {
      try {
        const imageUrl = String(message.imageUrl || '').trim();
        const sourceCostCny = Math.max(0, Number(message.sourceCostCny) || 0);
        const fxRate = Number(message.fxRate) > 0 ? Number(message.fxRate) : 0.08;
        const commissionPct = Number(message.commissionPct) > 0 ? Number(message.commissionPct) : 15;
        const shippingCny = Number(message.shippingCny) >= 0 ? Number(message.shippingCny) : 18;
        if (!/^https?:\/\//i.test(imageUrl)) {
          sendResponse({ ok: false, error: '当前货源页没有可用的主图链接' });
          return;
        }
        const imgResp = await fetch(imageUrl);
        if (!imgResp.ok) throw new Error(`拉取货源主图失败 HTTP ${imgResp.status}`);
        const blob = await imgResp.blob();
        const form = new FormData();
        form.append('file', blob, 'radar.jpg');
        const uploadResp = await fetch('https://www.ozon.ru/api/composer-api.bx/_action/searchByImageUpload', {
          method: 'POST', credentials: 'include', body: form,
        });
        const uploadJson = await uploadResp.json().catch(() => null);
        const imageId = String((uploadJson && (uploadJson.imageId || uploadJson.id || (uploadJson.data && uploadJson.data.imageId))) || '').trim();
        if (!uploadResp.ok || !imageId) {
          throw new Error((uploadJson && uploadJson.error) || `Ozon 以图搜图失败 HTTP ${uploadResp.status}`);
        }
        const searchPath = `/search/?from_global=true&image_id=${encodeURIComponent(imageId)}`;
        const searchUrl = `https://www.ozon.ru${searchPath}`;
        const items = [];
        try {
          const jsonResp = await fetch(`https://www.ozon.ru/api/entrypoint-api.bx/page/json/v2?url=${encodeURIComponent(searchPath)}`, {
            credentials: 'include',
            headers: { Accept: 'application/json', 'x-o3-language': 'ru' },
          });
          if (jsonResp.ok) {
            const pageJson = await jsonResp.json().catch(() => null);
            const ws = pageJson && pageJson.widgetStates && typeof pageJson.widgetStates === 'object' ? pageJson.widgetStates : {};
            for (const [k, raw] of Object.entries(ws)) {
              if (!/searchResultsV2|tileGrid/i.test(k)) continue;
              let parsed = null;
              try { parsed = typeof raw === 'string' ? JSON.parse(raw) : raw; } catch { continue; }
              for (const tile of Array.isArray(parsed?.items) ? parsed.items.slice(0, 10) : []) {
                const skuMatch = String(tile?.action?.link || tile?.link || '').match(/-(\d{6,12})\/?(?:\?|$)/);
                const sku = String(tile?.sku || (skuMatch ? skuMatch[1] : '') || '').trim();
                const priceText = JSON.stringify(tile?.mainState || tile?.price || '');
                const pm = priceText.match(/(\d[\d\s ]{1,7})\s*₽/u);
                const priceRub = pm ? Number(pm[1].replace(/[^\d]/g, '')) : 0;
                if (sku || priceRub > 0) items.push({ sku, priceRub, soldCount: 0 });
                if (items.length >= 10) break;
              }
            }
          }
        } catch { /* fallback to searchUrl only */ }
        const prices = items.map((x) => x.priceRub).filter((n) => n > 0);
        const avgPriceRub = prices.length ? Math.round(prices.reduce((a, b) => a + b, 0) / prices.length) : 0;
        const avgPriceCny = Number((avgPriceRub * fxRate).toFixed(2));
        const estimatedNetProfitCny = avgPriceCny > 0
          ? Number((avgPriceCny * (1 - commissionPct / 100) - sourceCostCny - shippingCny).toFixed(2))
          : 0;
        const estimatedMarginPct = avgPriceCny > 0 ? Number(((estimatedNetProfitCny / avgPriceCny) * 100).toFixed(1)) : 0;
        const verdict = !avgPriceRub
          ? 'OPEN_OZON'
          : estimatedNetProfitCny <= 0
            ? 'SKIP'
            : (estimatedNetProfitCny >= 15 && estimatedMarginPct >= 18 ? 'RECOMMEND' : 'CAUTION');
        // M14-2：顺手提取 Top 2 同款竞品中差评痛点，写入 24h 缓存供精铺详情描述反向背书
        const painPoints = [];
        const PAIN_RULES = [
          { bucket: 'sizing', re: /(?:маломер|большемер|не\s+подош[её]л\s+размер|узк|коротк|тесн)/iu, zhSummary: '尺码偏码/不合身', ruTrustConstraint: 'Укажи точное соответствие российской размерной сетке и таблицу размеров.' },
          { bucket: 'packaging', re: /(?:упаковк|мят[аоы]|порван|поврежд|разбит|не\s+хватает)/iu, zhSummary: '包装压损或少配件', ruTrustConstraint: 'Подчеркни аккуратную защитную упаковку и проверку комплектации.' },
          { bucket: 'fabric', re: /(?:просвечива|тонк(?:ая|ий)|нитк|линя|катышк|швы\s+крив)/iu, zhSummary: '面料偏薄/线头/起球', ruTrustConstraint: 'Отметь плотность ткани, ровные швы и бережный уход.' },
          { bucket: 'smell', re: /(?:запах|пахн|воня)/iu, zhSummary: '开箱异味', ruTrustConstraint: 'Упомяни комфортный материал без постороннего запаха.' },
          { bucket: 'durability', re: /(?:сломалс|молния|застежк|замок|хлипк|треснул)/iu, zhSummary: '做工/扣件易损', ruTrustConstraint: 'Опиши надежность конструкции и фурнитуры по факту товара.' },
        ];
        try {
          const hitCounts = new Map();
          for (const comp of items.filter((x) => x.sku).slice(0, 2)) {
            const revResp = await fetch(`https://www.ozon.ru/api/entrypoint-api.bx/page/json/v2?url=${encodeURIComponent(`/product/${comp.sku}/`)}`, {
              credentials: 'include', headers: { Accept: 'application/json', 'x-o3-language': 'ru' },
            }).catch(() => null);
            if (!revResp || !revResp.ok) continue;
            const revJson = await revResp.json().catch(() => null);
            const rws = revJson && revJson.widgetStates && typeof revJson.widgetStates === 'object' ? revJson.widgetStates : {};
            for (const [rk, rraw] of Object.entries(rws)) {
              if (!/review/i.test(rk)) continue;
              const txt = typeof rraw === 'string' ? rraw : JSON.stringify(rraw || '');
              for (const rule of PAIN_RULES) {
                if (rule.re.test(txt)) hitCounts.set(rule.bucket, (hitCounts.get(rule.bucket) || 0) + 1);
              }
            }
          }
          for (const rule of PAIN_RULES) {
            if (hitCounts.has(rule.bucket)) {
              painPoints.push({ bucket: rule.bucket, count: hitCounts.get(rule.bucket), zhSummary: rule.zhSummary, ruTrustConstraint: rule.ruTrustConstraint });
            }
          }
          if (painPoints.length) {
            await chrome.storage.local.set({
              'ss-erp:jingpu:last-competitor-pain-points:v1': { painPoints, savedAt: Date.now(), expiresAt: Date.now() + 24 * 60 * 60 * 1000 },
            }).catch(() => {});
          }
        } catch { /* 痛点抓取失败不阻断雷达 */ }
        sendResponse({
          ok: true,
          searchUrl,
          painPoints,
          radar: {
            competitorCount: items.length,
            avgPriceRub,
            minPriceRub: prices.length ? Math.min(...prices) : 0,
            maxPriceRub: prices.length ? Math.max(...prices) : 0,
            avgPriceCny,
            estimatedNetProfitCny,
            estimatedMarginPct,
            verdict,
          },
        });
      } catch (err) {
        sendResponse({ ok: false, error: err && err.message ? err.message : 'Ozon 市场容量雷达探测失败' });
      }
    })();
    return true;
  }

  // M18：跟卖巡查批量实时扫描（委派 shared/ozon/patrol-and-competitor.js 走静默 Ozon 标签页上下文 + 风控状态机 + 弹窗跟卖解析）
  if (message.type === 'ss-erp:batch-follow-patrol') {
    (async () => {
      try {
        const mod = globalThis.SS_ERP_OZON_PATROL_AND_COMPETITOR;
        if (!mod || typeof mod.scanFollowPatrolBatch !== 'function') {
          sendResponse({ ok: false, error: '跟卖巡查模块未加载，请重载扩展后重试' });
          return;
        }
        sendResponse(await mod.scanFollowPatrolBatch(message.skus));
      } catch (err) {
        sendResponse({ ok: false, error: String(err && err.message || err) });
      }
    })();
    return true;
  }

  // M18：竞品店铺监控一键巡查（委派 shared/ozon/patrol-and-competitor.js 走静默 Ozon 标签页上下文 + 风控状态机）
  if (message.type === 'ss-erp:scan-competitor-shop') {
    (async () => {
      try {
        const mod = globalThis.SS_ERP_OZON_PATROL_AND_COMPETITOR;
        if (!mod || typeof mod.scanCompetitorShop !== 'function') {
          sendResponse({ ok: false, error: '竞品巡查模块未加载，请重载扩展后重试' });
          return;
        }
        sendResponse(await mod.scanCompetitorShop(message.shopUrl));
      } catch (err) {
        sendResponse({ ok: false, error: String(err && err.message || err) });
      }
    })();
    return true;
  }

  // M33：Ozon 店铺/列表分页全量采集（复用静默标签页上下文 + 风控熔断，遇限流立即停下保留部分结果）
  if (message.type === 'ss-erp:crawl-ozon-shop-catalog') {
    (async () => {
      try {
        const mod = globalThis.SS_ERP_OZON_PATROL_AND_COMPETITOR;
        if (!mod || typeof mod.crawlOzonShopCatalog !== 'function') {
          sendResponse({ ok: false, error: '整店采集模块未加载，请重载扩展后重试', items: [] });
          return;
        }
        sendResponse(await mod.crawlOzonShopCatalog(message.shopUrl, {
          maxPages: message.maxPages,
          maxItems: message.maxItems,
        }));
      } catch (err) {
        sendResponse({ ok: false, error: String(err && err.message || err), items: [] });
      }
    })();
    return true;
  }

  // M35 方案 C：Ozon 以图搜 1688 同款核价（L1 ERP 24h 团队缓存 -> L2 可插拔商用 API -> L3 本地 DNR+MTOP 主通道 -> 回写 L1）
  if (message.type === 'ss-erp:ozon-source-image-search') {
    (async () => {
      try {
        const platform = String(message.platform || '1688').trim().toLowerCase() || '1688';
        const imageUrl = String(message.imageUrl || '').trim();
        if (!/^https?:\/\/\S+$/i.test(imageUrl)) {
          sendResponse({ ok: false, error: '商品主图链接无效', items: [] });
          return;
        }
        // L1 / L2: 先查 ERP 团队共享缓存与可插拔商用 API 槽位（无配对设备或网络异常时优雅跳过）
        let deviceOp = null;
        try {
          const op = await readExtensionDeviceCollectOperation();
          if (op && op.ok && op.operation) deviceOp = op.operation;
        } catch (_e) {}

        const mtopMod = globalThis.SS_ERP_MTOP_IMAGE_SEARCH;
        const attachVerdict = (payload) => {
          if (!payload || !payload.ok || !Array.isArray(payload.items) || !payload.items.length) return payload;
          if (mtopMod && typeof mtopMod.evaluateSourceMatchVerdict === 'function') {
            return {
              ...payload,
              verdict: mtopMod.evaluateSourceMatchVerdict({
                ozonTitle: String(message.ozonTitle || ''),
                ozonPriceRub: Number(message.ozonPriceRub) || 0,
                items: payload.items,
              }),
            };
          }
          return payload;
        };

        if (deviceOp) {
          try {
            const qs = `platform=${encodeURIComponent(platform)}&imageUrl=${encodeURIComponent(imageUrl)}`;
            const erpResp = await fetch(`${deviceOp.baseUrl}/api/extension-device/source-image-search?${qs}`, {
              headers: { Accept: 'application/json', Authorization: `Bearer ${deviceOp.accessToken}` },
              credentials: 'omit',
              cache: 'no-store',
            });
            if (erpResp.ok) {
              const erpJson = await erpResp.json().catch(() => null);
              const d = erpJson && erpJson.data;
              if (d && d.hit && Array.isArray(d.items) && d.items.length > 0) {
                sendResponse(attachVerdict({ ok: true, provider: d.provider || 'cache', items: d.items, cachedAt: d.cachedAt }));
                return;
              }
            }
          } catch (_e) {}
        }

        // L3: 本地零成本主通道（单次请求，遇滑块/未登录/429/502 立即停下不自动重试）
        if (platform === 'taobao' || platform === 'pdd') {
          const localRes = platform === 'taobao'
            ? await searchTaobaoByImageLocal(imageUrl)
            : await searchPddByImageLocal(imageUrl);
          if (localRes && localRes.ok && Array.isArray(localRes.items) && localRes.items.length > 0 && deviceOp) {
            fetch(`${deviceOp.baseUrl}/api/extension-device/source-image-search`, {
              method: 'POST',
              headers: {
                Accept: 'application/json',
                'Content-Type': 'application/json',
                Authorization: `Bearer ${deviceOp.accessToken}`,
              },
              body: JSON.stringify({ platform, imageUrl, provider: platform === 'taobao' ? 'local_taobao' : 'local_pdd', items: localRes.items }),
              credentials: 'omit',
              cache: 'no-store',
            }).catch(() => {});
          }
          sendResponse(attachVerdict(localRes));
          return;
        }
        if (!mtopMod || typeof mtopMod.search1688ByImageLocal !== 'function') {
          sendResponse({ ok: false, error: '本地以图搜同款模块未加载，请重载扩展后重试', items: [] });
          return;
        }
        // 1688 图搜对 webp 返回空结果：先把主图下载并统一转成 JPEG（Ozon 图片域名不可达时退回国内镜像域名）
        let imageBase64 = '';
        if (typeof mtopMod.fetchImageAsJpegBase64 === 'function') {
          const downloaded = await mtopMod.fetchImageAsJpegBase64(imageUrl).catch(() => null);
          if (downloaded && downloaded.ok && downloaded.imageBase64) imageBase64 = downloaded.imageBase64;
        }
        const localRes = await mtopMod.search1688ByImageLocal(imageBase64 ? { imageUrl, imageBase64 } : { imageUrl });
        if (localRes && localRes.ok && Array.isArray(localRes.items) && localRes.items.length > 0 && deviceOp) {
          // 异步回写 L1 24h 团队共享缓存，不阻塞当前响应
          fetch(`${deviceOp.baseUrl}/api/extension-device/source-image-search`, {
            method: 'POST',
            headers: {
              Accept: 'application/json',
              'Content-Type': 'application/json',
              Authorization: `Bearer ${deviceOp.accessToken}`,
            },
            body: JSON.stringify({ platform, imageUrl, provider: 'local_mtop', items: localRes.items }),
            credentials: 'omit',
            cache: 'no-store',
          }).catch(() => {});
        }
        sendResponse(attachVerdict(localRes));
      } catch (err) {
        sendResponse({ ok: false, error: String(err && err.message || err), items: [] });
      }
    })();
    return true;
  }

  // M65 阶段 A：按 Ozon SKU 取主图（复用静默 Ozon 标签页 + 风控熔断；quick 模式，不递归变体）
  if (message.type === 'ss-erp:ozon-product-main-image') {
    (async () => {
      try {
        const multi = globalThis.SS_ERP_MULTI_PLATFORM_IMAGE_SEARCH;
        const sku = String(message.sku || '').trim();
        if (!/^\d{5,20}$/.test(sku)) {
          sendResponse({ ok: false, imageUrl: '', error: 'Ozon SKU 无效' });
          return;
        }
        const product = await fetchOzonProductViaTab(sku, '', {
          mode: 'quick',
          fetchDescriptionDetails: false,
          waitForRiskClear: false,
          autoCreatePublicTab: false,
        });
        if (!product || !product.ok) {
          sendResponse({
            ok: false,
            imageUrl: '',
            riskCircuitOpen: Boolean(product && product.riskCircuitOpen),
            error: String((product && product.error) || 'Ozon 商品页未返回数据'),
          });
          return;
        }
        const imageUrl = multi && typeof multi.extractOzonMainImage === 'function' ? multi.extractOzonMainImage(product) : '';
        sendResponse(imageUrl
          ? { ok: true, imageUrl, title: String((product.data && product.data.title) || '').slice(0, 200) }
          : { ok: false, imageUrl: '', error: 'Ozon 商品页未找到主图' });
      } catch (err) {
        sendResponse({ ok: false, imageUrl: '', error: String((err && err.message) || err) });
      }
    })();
    return true;
  }

  if (message.type === 'ss-erp:ozon-risk-control-event') {
    (async () => {
      try {
        const guard = globalThis.SS_ERP_OZON_RISK_CONTROL_GUARD;
        if (!guard) { sendResponse({ ok: false, error: 'risk guard unavailable' }); return; }
        const stored = await chrome.storage.local.get(['ozonRiskControlState', 'ss-erp:hot-config:v1']);
        const hotConfig = stored['ss-erp:hot-config:v1'] ? stored['ss-erp:hot-config:v1'].data : DEFAULT_LOCAL_HOT_CONFIG;
        if (message.cleared === true) {
          const resetState = guard.resetOzonRiskControlRecover(stored.ozonRiskControlState, Date.now());
          await chrome.storage.local.set({ ozonRiskControlState: resetState });
          await guard.clearOzonRecoveryRules();
          sendResponse({ ok: true, state: resetState, circuitOpen: false });
          return;
        }
        const nextState = guard.recordOzonRiskControlHit(stored.ozonRiskControlState, Date.now());
        await chrome.storage.local.set({ ozonRiskControlState: nextState });
        const circuitOpen = guard.isOzonRiskCircuitOpen(nextState, Date.now());
        let uaActivated = false;
        if (!circuitOpen && guard.shouldApplyTempUaRecovery(nextState)) {
          uaActivated = await guard.activateTempRecoveryUaRule(nextState.recoverAttempts, hotConfig);
        }
        sendResponse({ ok: true, state: nextState, circuitOpen, uaActivated });
      } catch (err) {
        sendResponse({ ok: false, error: err && err.message ? err.message : '风控状态更新失败' });
      }
    })();
    return true;
  }

  if (message.type === 'ss-erp:pdd-orders-fetch') {
    (async () => {
      try {
        const PDD_ORDERS_URL = 'https://mobile.pinduoduo.com/orders.html?type=0&comment_tab=1&combine_orders=1&main_orders=1';
        const existingTabs = await chrome.tabs.query({ url: ['https://mobile.pinduoduo.com/orders.html*', 'https://mobile.yangkeduo.com/orders.html*'] });
        let targetTab = existingTabs && existingTabs[0] ? existingTabs[0] : null;
        if (!targetTab) {
          targetTab = await chrome.tabs.create({ url: PDD_ORDERS_URL, active: true });
          await new Promise((resolve) => {
            const sig = AbortSignal.timeout(15000);
            const onUpd = (tid, info) => {
              if (tid === targetTab.id && info.status === 'complete') {
                chrome.tabs.onUpdated.removeListener(onUpd);
                resolve();
              }
            };
            sig.addEventListener('abort', () => { chrome.tabs.onUpdated.removeListener(onUpd); resolve(); }, { once: true });
            chrome.tabs.onUpdated.addListener(onUpd);
          });
        } else {
          await chrome.tabs.update(targetTab.id, { active: true }).catch(() => {});
        }
        const execRes = await chrome.scripting.executeScript({
          target: { tabId: targetTab.id },
          func: () => new Promise((resolve) => {
            const reqId = 'pdd-fetch-' + Date.now();
            const sig = AbortSignal.timeout(4000);
            const onMsg = (ev) => {
              if (ev.source === window && ev.data && ev.data.type === 'ss-erp:pdd-orders-snapshot-response' && ev.data.requestId === reqId) {
                window.removeEventListener('message', onMsg);
                resolve({ orders: ev.data.orders || [], cursor: ev.data.cursor || '', stalled: ev.data.stalled || '' });
              }
            };
            sig.addEventListener('abort', () => { window.removeEventListener('message', onMsg); resolve({ orders: [], cursor: '', stalled: '' }); }, { once: true });
            window.addEventListener('message', onMsg);
            window.postMessage({ type: 'ss-erp:pdd-orders-snapshot-request', requestId: reqId }, window.location.origin);
          }),
        }).catch(() => []);
        const snap = (execRes && execRes[0] && execRes[0].result) || { orders: [] };
        const orders = Array.isArray(snap.orders) ? snap.orders : [];
        if (!orders.length) {
          sendResponse({ ok: true, opened: true, syncedCount: 0, msg: '已打开拼多多订单页，请登录后翻阅订单再点击同步' });
          return;
        }
        const apiBase = (globalThis.SS_ERP_DEPLOYMENT_DEFAULTS && globalThis.SS_ERP_DEPLOYMENT_DEFAULTS.erpApiBaseUrl) || 'https://ss-erp.com';
        const stored = await chrome.storage.local.get(['erpToken', 'ss-erp:device-token']);
        const bearer = stored.erpToken || stored['ss-erp:device-token'] || '';
        const resp = await fetch(`${String(apiBase).replace(/\/+$/, '')}/api/orders/purchase-backfill`, {
          method: 'POST',
          headers: Object.assign({ 'Content-Type': 'application/json' }, bearer ? { Authorization: `Bearer ${bearer}` } : {}),
          credentials: 'include',
          body: JSON.stringify({ items: orders }),
        });
        const json = await resp.json().catch(() => null);
        sendResponse({ ok: Boolean(resp.ok && json && json.code === 1), syncedCount: orders.length, matched: json && json.data ? json.data.matched : 0, stalled: snap.stalled || '', msg: (json && json.msg) || '' });
      } catch (err) {
        sendResponse({ ok: false, error: err && err.message ? err.message : '拼多多采购单拉取失败' });
      }
    })();
    return true;
  }

  if (message.type === 'ozon-calculator:direct-sync-seller-tariffs') {
    (async () => {
      try {
        const sellerTabs = await chrome.tabs.query({
          url: [
            'https://seller.ozon.ru/*',
            'https://seller.ozonru.cn/*',
            'https://seller.lotmi.cn/*',
            'https://seller.lotmi-market.com/*',
          ],
        });
        const activeSellerTab = sellerTabs && sellerTabs[0] ? sellerTabs[0] : null;
        if (!activeSellerTab) {
          sendResponse({
            ok: false,
            error: '未检测到已打开的 Ozon/Lotmi 卖家后台标签页。请先在浏览器登录 seller.lotmi.cn 或 seller.ozon.ru 后再点一键同步。',
          });
          return;
        }
        const stored = await chrome.storage.local.get([
          OZON_SYNC_SESSION_COMPANY_ID_KEY,
          OZON_SYNC_LEGACY_COMPANY_ID_STORAGE_KEY,
          OZON_CALC_CONFIG_SNAPSHOT_KEY,
        ]);
        const cachedCompanyId = String(
          stored[OZON_SYNC_SESSION_COMPANY_ID_KEY] || stored[OZON_SYNC_LEGACY_COMPANY_ID_STORAGE_KEY] || '',
        ).trim();

        const execRes = await chrome.scripting.executeScript({
          target: { tabId: activeSellerTab.id },
          args: [cachedCompanyId],
          func: async (initialCompanyId) => {
            try {
              let companyId = String(initialCompanyId || '').trim();
              if (!companyId) {
                const match = document.cookie.match(/(?:^|;\s*)sc_company_id=([^;]+)/);
                if (match && match[1]) companyId = decodeURIComponent(match[1]).trim();
              }
              const headers = {
                'Content-Type': 'application/json',
                Accept: 'application/json, text/plain, */*',
                'x-o3-app-name': 'seller-ui',
              };
              if (companyId) headers['x-o3-company-id'] = companyId;
              const numCompanyId = /^\d+$/.test(companyId) ? Number(companyId) : companyId;

              let point = { latitude: 24.480107, longitude: 118.085348 };
              try {
                const whResp = await fetch('/api/site/logistic-service/v2/warehouse/list', {
                  method: 'POST',
                  credentials: 'include',
                  headers,
                  body: JSON.stringify(companyId ? { company_id: numCompanyId } : {}),
                });
                if (whResp.ok) {
                  const whJson = await whResp.json().catch(() => null);
                  const rows = Array.isArray(whJson && whJson.result) ? whJson.result : [];
                  for (const w of rows) {
                    const lat = Number(w && (w.latitude || (w.address_info && w.address_info.latitude) || (w.point && w.point.latitude)));
                    const lng = Number(w && (w.longitude || (w.address_info && w.address_info.longitude) || (w.point && w.point.longitude)));
                    if (Number.isFinite(lat) && Number.isFinite(lng) && lat !== 0 && lng !== 0) {
                      point = { latitude: lat, longitude: lng };
                      break;
                    }
                  }
                }
              } catch (_e) { /* fallback default CN coords */ }

              const tplBody = {
                available_integration_type: 1,
                ...(companyId ? { company_id: numCompanyId } : {}),
                item_info: {},
                point,
              };
              const tplResp = await fetch('/api/delivery-method-service/v2/provider/template/by-location/list', {
                method: 'POST',
                credentials: 'include',
                headers,
                body: JSON.stringify(tplBody),
              });
              if (!tplResp.ok) {
                return { ok: false, status: tplResp.status, error: '拉取卖家后台运费模板失败 HTTP ' + tplResp.status };
              }
              const tplText = await tplResp.text();

              let catText = '{"result":[]}';
              let speedText = '{"result":[]}';
              try {
                const catResp = await fetch('/api/delivery-method-service/v2/provider/template/category/list', {
                  method: 'POST',
                  credentials: 'include',
                  headers,
                  body: JSON.stringify(companyId ? { company_id: numCompanyId } : {}),
                });
                if (catResp.ok) catText = await catResp.text();
              } catch (_e) {}
              try {
                const spResp = await fetch('/api/delivery-method-service/v2/provider/template/speed/list', {
                  method: 'POST',
                  credentials: 'include',
                  headers,
                  body: JSON.stringify(companyId ? { company_id: numCompanyId } : {}),
                });
                if (spResp.ok) speedText = await spResp.text();
              } catch (_e) {}

              return {
                ok: true,
                origin: window.location.origin,
                companyId,
                tplBodyText: JSON.stringify(tplBody),
                tplText,
                catText,
                speedText,
              };
            } catch (e) {
              return { ok: false, status: 0, error: String((e && e.message) || e) };
            }
          },
        });

        const r = execRes && execRes[0] && execRes[0].result ? execRes[0].result : { ok: false, error: '脚本执行无返回' };
        if (!r.ok) {
          if (r.status === 401 || r.status === 403) {
            await chrome.storage.local.remove([OZON_SYNC_SESSION_COMPANY_ID_KEY, OZON_SYNC_LEGACY_COMPANY_ID_STORAGE_KEY]).catch(() => {});
          }
          sendResponse({ ok: false, error: r.error || ('同步失败 HTTP ' + (r.status || 0)) });
          return;
        }

        const nowIso = new Date().toISOString();
        const sellerHar = {
          log: {
            entries: [
              {
                startedDateTime: nowIso,
                request: {
                  url: `${r.origin}/api/delivery-method-service/v2/provider/template/by-location/list`,
                  postData: { text: r.tplBodyText || '{}' },
                },
                response: { content: { text: r.tplText || '{}' } },
              },
              {
                startedDateTime: nowIso,
                request: { url: `${r.origin}/api/delivery-method-service/v2/provider/template/category/list` },
                response: { content: { text: r.catText || '{"result":[]}' } },
              },
              {
                startedDateTime: nowIso,
                request: { url: `${r.origin}/api/delivery-method-service/v2/provider/template/speed/list` },
                response: { content: { text: r.speedText || '{"result":[]}' } },
              },
            ],
          },
        };
        const snapshot = buildConfigSnapshotFromSellerHar(
          sellerHar,
          undefined,
          stored[OZON_CALC_CONFIG_SNAPSHOT_KEY] || null,
        );
        await chrome.storage.local.set({
          [OZON_CALC_CONFIG_SNAPSHOT_KEY]: snapshot,
          [OZON_CALC_CONFIG_UPDATED_AT_KEY]: nowIso,
        });
        sendResponse({
          ok: true,
          snapshot,
          updatedAt: nowIso,
          serviceCount: snapshot && snapshot.userConfig && snapshot.userConfig.selectedServiceIds
            ? snapshot.userConfig.selectedServiceIds.length
            : 0,
          origin: r.origin,
        });
      } catch (err) {
        sendResponse({ ok: false, error: err && err.message ? err.message : '直拉卖家后台运费失败' });
      }
    })();
    return true;
  }

  if (message.type === 'ss-erp:seller-what-to-sell-v3') {
    (async () => {
      try {
        const sku = String(message.sku || '').trim();
        if (!sku) { sendResponse({ ok: false, error: '缺少 SKU' }); return; }
        const sellerTabs = await chrome.tabs.query({
          url: [
            'https://seller.ozon.ru/*',
            'https://seller.ozonru.cn/*',
            'https://seller.lotmi.cn/*',
            'https://seller.lotmi-market.com/*',
          ],
        });
        const activeSellerTab = sellerTabs && sellerTabs[0] ? sellerTabs[0] : null;
        if (!activeSellerTab) {
          sendResponse({ ok: false, unauthenticated: true, error: '未检测到已打开的 Ozon/Lotmi 卖家后台标签页' });
          return;
        }
        const stored = await chrome.storage.local.get([OZON_SYNC_SESSION_COMPANY_ID_KEY, OZON_SYNC_LEGACY_COMPANY_ID_STORAGE_KEY]);
        const cachedCompanyId = String(stored[OZON_SYNC_SESSION_COMPANY_ID_KEY] || stored[OZON_SYNC_LEGACY_COMPANY_ID_STORAGE_KEY] || '').trim();
        const execRes = await chrome.scripting.executeScript({
          target: { tabId: activeSellerTab.id },
          args: [sku, cachedCompanyId],
          func: async (targetSku, companyId) => {
            try {
              const headers = {
                'Content-Type': 'application/json',
                Accept: 'application/json, text/plain, */*',
                'x-o3-app-name': 'seller-ui',
                'x-o3-language': 'zh-Hans',
                'x-o3-page-type': 'products-other',
              };
              if (companyId) headers['x-o3-company-id'] = companyId;
              const resp = await fetch('/api/site/seller-analytics/what_to_sell/data/v3', {
                method: 'POST',
                credentials: 'include',
                headers,
                body: JSON.stringify({
                  limit: '50',
                  offset: '0',
                  filter: {
                    stock: 'any_stock',
                    period: 'monthly',
                    categories: [],
                    sku: String(targetSku),
                  },
                  sort: {
                    key: 'sum_gmv_desc',
                  },
                }),
              });
              if (!resp.ok) return { ok: false, status: resp.status };
              const data = await resp.json().catch(() => null);
              return { ok: true, status: resp.status, data };
            } catch (e) {
              return { ok: false, status: 0, error: String(e && e.message || e) };
            }
          },
        });
        const r = execRes && execRes[0] && execRes[0].result ? execRes[0].result : { ok: false, status: 0 };
        if (!r.ok) {
          // HTTP 报错立即清理缓存 companyId 防止跨店串店
          if (r.status === 401 || r.status === 403 || r.status >= 400) {
            await chrome.storage.local.remove([OZON_SYNC_SESSION_COMPANY_ID_KEY, OZON_SYNC_LEGACY_COMPANY_ID_STORAGE_KEY]).catch(() => {});
          }
          sendResponse({ ok: false, error: `卖家后台官方数据不可用 (HTTP ${r.status || 0})` });
          return;
        }
        const items = (r.data && (r.data.items || (r.data.result && r.data.result.items))) || [];
        const rawFirst = Array.isArray(items) && items[0] ? items[0] : null;
        const wb = globalThis.SS_ERP_OZON_SKU_WORKBENCH;
        const first = rawFirst && wb && typeof wb.normalizeOzonAnalyticsRow === 'function'
          ? Object.assign({}, rawFirst, wb.normalizeOzonAnalyticsRow(rawFirst))
          : rawFirst;
        sendResponse({ ok: true, data: first });
      } catch (err) {
        sendResponse({ ok: false, error: err && err.message ? err.message : '官方销量查询失败' });
      }
    })();
    return true;
  }

  if (message.type === 'ss-erp:pdd-purchase-backfill' || message.type === 'ss-erp:1688-purchase-backfill') {
    (async () => {
      try {
        const items = Array.isArray(message.items) ? message.items : [];
        if (!items.length) {
          sendResponse({ ok: false, error: '无待回填采购单' });
          return;
        }
        const apiBase = (globalThis.SS_ERP_DEPLOYMENT_DEFAULTS && globalThis.SS_ERP_DEPLOYMENT_DEFAULTS.erpApiBaseUrl) || 'https://ss-erp.com';
        const stored = await chrome.storage.local.get(['erpToken', 'ss-erp:device-token']);
        const bearer = stored.erpToken || stored['ss-erp:device-token'] || '';
        const resp = await fetch(`${String(apiBase).replace(/\/+$/, '')}/api/orders/purchase-backfill`, {
          method: 'POST',
          headers: Object.assign({ 'Content-Type': 'application/json' }, bearer ? { Authorization: `Bearer ${bearer}` } : {}),
          credentials: 'include',
          body: JSON.stringify({ items }),
        });
        const json = await resp.json().catch(() => null);
        if (resp.ok && json && json.code === 1) {
          sendResponse({ ok: true, updated: json.data?.updated || 0, msg: json.msg });
        } else {
          sendResponse({ ok: false, error: (json && json.msg) || `HTTP ${resp.status}` });
        }
      } catch (err) {
        sendResponse({ ok: false, error: err && err.message ? err.message : '采购单回填失败' });
      }
    })();
    return true;
  }

  if (runtimeAuthorization
    && typeof runtimeAuthorization.isNewRuntimeMessageType === 'function'
    && runtimeAuthorization.isNewRuntimeMessageType(message.type)) {
    Promise.resolve(runtimeAuthorization.dispatchAuthorizedRuntimeMessage({
      runtimeId: chrome.runtime.id,
      sender,
      message,
      sendResponse,
      handlers: globalThis.SS_ERP_BYOK_RUNTIME_MESSAGE_HANDLERS || {},
      verifyReadinessHandle: globalThis.SS_ERP_BYOK_READINESS_HANDLE_VERIFIER,
      forbiddenResponseValues: globalThis.SS_ERP_BYOK_RESPONSE_SECRET_VALUES,
    })).catch(() => {
      try {
        sendResponse({
          ok: false,
          errorCode: 'SS_ERP_RUNTIME_MESSAGE_AUTHORIZATION_FAILED',
          error: '扩展请求未通过安全校验',
        });
      } catch (_error) {
        // The channel may already have been closed; there is nothing else to do.
      }
    });
    return true;
  }
  // 2026-11：直连通道处理。全部在 SW 内完成，不碰 ERP 状态机。
  if (typeof message.type === 'string' && message.type.startsWith('ss-erp:direct-')) {
    const ozonClient = globalThis.SSERP_DIRECT_OZON;
    const imageClient = globalThis.SSERP_DIRECT_IMAGE;
    const publishClient = globalThis.SSERP_DIRECT_PUBLISH;
    const payload = message.payload && typeof message.payload === 'object' ? message.payload : {};
    const reply = (promise) => {
      Promise.resolve(promise).then(
        (result) => { try { sendResponse({ ok: true, result }); } catch (_e) {} },
        (error) => { try { sendResponse({ ok: false, error: String((error && error.message) || error).slice(0, 400), outcome: error?.outcome === 'UNKNOWN_OUTCOME' ? 'UNKNOWN_OUTCOME' : undefined }); } catch (_e) {} },
      );
      return true;
    };
    switch (message.type) {
      case 'ss-erp:direct-ozon-probe':
        if (!ozonClient) return reply(Promise.reject(new Error('直连客户端未加载')));
        return reply(ozonClient.probe(payload.credentials));
      case 'ss-erp:direct-ozon-post':
        if (!ozonClient) return reply(Promise.reject(new Error('直连客户端未加载')));
        if (!['/v2/warehouse/list', '/v3/product/info/list', '/v4/product/info/attributes', '/v2/products/stocks', '/v1/description-category/tree'].includes(payload.path)) {
          return reply(Promise.reject(new Error('不支持此 Ozon 操作')));
        }
        return reply(ozonClient.ozonPost(payload.path, payload.body));
      case 'ss-erp:direct-ozon-credentials-read':
        if (!ozonClient) return reply(Promise.reject(new Error('直连客户端未加载')));
        return reply(ozonClient.readCredentials().then(value => value && { clientId: value.clientId, label: value.label }));
      case 'ss-erp:direct-ozon-credentials-write':
        if (!ozonClient) return reply(Promise.reject(new Error('直连客户端未加载')));
        return reply(ozonClient.writeCredentials(payload));
      // 2026-11：属性 schema 与字典改走直连。
      // 原来这两件走 ERP 的 EDITOR_ATTRIBUTES / EDITOR_DICTIONARY，实测在
      // 草稿刚建/刚改类目时挂死（100 秒内一条 postMessage 都没发出），
      // 界面永久停在「正在读取官方属性并预填…」。
      case 'ss-erp:direct-ozon-attributes':
        if (!ozonClient) return reply(Promise.reject(new Error('直连客户端未加载')));
        return reply(ozonClient.readCategoryAttributes(payload.categoryId, payload.typeId));
      case 'ss-erp:direct-ozon-attribute-values':
        if (!ozonClient) return reply(Promise.reject(new Error('直连客户端未加载')));
        return reply(ozonClient.readAttributeValues(payload));
      case 'ss-erp:direct-image-probe':
        if (!imageClient) return reply(Promise.reject(new Error('直连客户端未加载')));
        return reply(imageClient.probeImageProvider(payload.provider));
      case 'ss-erp:direct-image-generate':
        if (!imageClient) return reply(Promise.reject(new Error('直连客户端未加载')));
        return reply(imageClient.generateImage(payload, { timeoutMs: payload.timeoutMs }));
      case 'ss-erp:direct-image-provider-read':
        if (!imageClient) return reply(Promise.reject(new Error('直连客户端未加载')));
        return reply(Promise.all([
          imageClient.readImageProvider(),
          typeof imageClient.listImageProviderProfiles === 'function' ? imageClient.listImageProviderProfiles() : { selectedProfileId: '', profiles: [] },
        ]).then(([value, profileState]) => value ? {
          baseUrl: value.baseUrl, model: value.model, size: value.size, mode: value.mode,
          selectedProfileId: profileState.selectedProfileId, profiles: profileState.profiles,
        } : (profileState.profiles.length ? { selectedProfileId: profileState.selectedProfileId, profiles: profileState.profiles } : null)));
      case 'ss-erp:direct-image-provider-write':
        if (!imageClient) return reply(Promise.reject(new Error('直连客户端未加载')));
        return reply(imageClient.writeImageProvider(payload));
      // 2026-11：AI 文本（标题/描述）。页面 fetch 会被 CORS 挡住，改由 SW 调用。
      // 上架单步（pictures/import/poll/products/price/stock/verify）：每次只做一件事，
      // 避免长驻 SW 事件被 MV3 回收后端口消失、面板永远等不到回调。
      case 'ss-erp:direct-publish-step': {
        const steps = globalThis.SSERP_DIRECT_PUBLISH_STEPS;
        if (!steps) return reply(Promise.reject(new Error('上架单步执行器未加载')));
        return reply(steps.run(payload));
      }
      case 'ss-erp:direct-ai-text': {
        const aiText = globalThis.SSERP_DIRECT_AI_TEXT;
        if (!aiText) return reply(Promise.reject(new Error('AI 文本客户端未加载')));
        return reply(aiText.chatCompletion(payload));
      }
      // 2026-12：精铺上架通道的图片翻译。一条消息只做一件事：提交一张图的任务，或查一次任务。
      case 'ss-erp:direct-image-translate':
      case 'ss-erp:direct-image-translate-task': {
        const translate = globalThis.SSERP_DIRECT_IMAGE_TRANSLATE;
        if (!translate) return reply(Promise.reject(new Error('图片翻译客户端未加载')));
        return reply(message.type === 'ss-erp:direct-image-translate' ? translate.submit(payload) : translate.task(payload));
      }
      // 2026-12：精铺上架通道对 ERP 的两条出口，都走设备令牌（postDirectDeviceData）。
      // 转存一张生成图（https 链接或 base64）或翻译图：转存不成时回 hosted:false 和原因，不当作错误，由通道决定停下。
      case 'ss-erp:direct-image-host':
        return reply(Promise.resolve().then(() => getDirectImageHost().host({
          url: typeof payload.url === 'string' ? payload.url : '',
          b64: typeof payload.b64 === 'string' ? payload.b64 : '',
          jobId: typeof payload.jobId === 'string' ? payload.jobId : '',
          ...(typeof payload.shopId === 'string' && payload.shopId.trim() ? { shopId: payload.shopId.trim() } : {}),
        })));
      // M38：精铺直连通道货源主视频（.mp4）经已登录 Ozon Seller 后台直传官方媒体中心（/api/media-storage/upload-file）
      case 'ss-erp:direct-video-upload':
        return reply((async () => {
          const mod = globalThis.SS_ERP_DIRECT_VIDEO_UPLOAD;
          if (!mod || typeof mod.uploadVideoToOzonMediaStorage !== 'function') {
            return { ok: false, reason: '视频上传模块未加载' };
          }
          const sellerTabs = await chrome.tabs.query({
            url: [
              'https://seller.lotmi.cn/*',
              'https://seller.ozon.ru/*',
              'https://seller.ozonru.cn/*',
              'https://seller.lotmi-market.com/*',
            ],
          }).catch(() => []);
          const bestTab = sellerTabs.find((t) => t && t.id && String(t.url || '').includes('/app/')) || sellerTabs[0] || null;
          let resolvedCompanyId = String(payload?.companyId || '').trim();
          if (!resolvedCompanyId && ozonClient && typeof ozonClient.readCredentials === 'function') {
            const creds = await ozonClient.readCredentials().catch(() => null);
            if (creds && creds.clientId) resolvedCompanyId = String(creds.clientId).trim();
          }
          return await mod.uploadVideoToOzonMediaStorage({
            videoUrl: String(payload?.videoUrl || ''),
            filename: String(payload?.filename || 'product-video.mp4'),
            companyId: resolvedCompanyId,
            sellerTabId: bestTab ? bestTab.id : null,
          });
        })());
      // 上架做完后的结果同步：只把结果记到 ERP 的货源商品记录，不触发任何 Ozon 写入。
      case 'ss-erp:direct-erp-sync':
        return reply(postDirectDeviceData('/api/extension-device/direct-listings', payload, {
          phase: '同步', label: '上架结果同步', errorPrefix: 'device_direct_listing',
        }).then((result) => {
          if (!result.ok) throw new Error(result.error || 'ERP 同步失败');
          return result.data;
        }));
      // M31：众包历史类目映射查询与确认沉淀（非阻断，复用配对设备 capture:write 权限）
      case 'ss-erp:direct-category-mapping':
        return reply((async () => {
          const action = String(payload?.action || 'get').trim();
          const platform = String(payload?.platform || '1688').trim().toLowerCase().slice(0, 24) || '1688';
          const sourceCategory = String(payload?.sourceCategory || '').trim().slice(0, 160);
          if (sourceCategory.length < 2) return { matches: [], hit: false };
          const op = await readExtensionDeviceCollectOperation();
          if (!op || !op.ok || !op.operation) return { matches: [], hit: false };
          if (action === 'record') {
            const categoryId = Math.trunc(Number(payload?.categoryId || 0));
            const typeId = Math.trunc(Number(payload?.typeId || 0));
            if (!(categoryId > 0) || !(typeId > 0)) return { ok: false };
            const resp = await fetch(`${op.operation.baseUrl}/api/extension-device/category-mapping`, {
              method: 'POST',
              headers: {
                Accept: 'application/json',
                'Content-Type': 'application/json',
                Authorization: `Bearer ${op.operation.accessToken}`,
              },
              body: JSON.stringify({
                platform,
                sourceCategory,
                categoryId,
                typeId,
                zhName: String(payload?.zhName || '').trim().slice(0, 120),
                ruName: String(payload?.ruName || '').trim().slice(0, 120),
              }),
              credentials: 'omit',
              cache: 'no-store',
            });
            const j = resp.ok ? await resp.json().catch(() => null) : null;
            return { ok: resp.ok, matches: Array.isArray(j?.data?.matches) ? j.data.matches : [] };
          }
          const qs = `platform=${encodeURIComponent(platform)}&sourceCategory=${encodeURIComponent(sourceCategory)}`;
          const resp = await fetch(`${op.operation.baseUrl}/api/extension-device/category-mapping?${qs}`, {
            headers: { Accept: 'application/json', Authorization: `Bearer ${op.operation.accessToken}` },
            credentials: 'omit',
            cache: 'no-store',
          });
          if (!resp.ok) return { matches: [], hit: false };
          const j = await resp.json().catch(() => null);
          const matches = Array.isArray(j?.data?.matches) ? j.data.matches : [];
          return { matches, hit: matches.length > 0 };
        })());
      // M13-2：7 天共享类目真词缓存 + 三级降级拉词（ERP 共享缓存 → 卖家后台 all_queries/v2 → Ozon 搜索联想词与 Top5 爆品标题）
      case 'ss-erp:direct-category-keywords':
        return reply((async () => {
          const cid = Math.trunc(Number(payload.categoryId || payload.descriptionCategoryId || 0));
          const tid = Math.trunc(Number(payload.typeId || 0));
          const typeName = String(payload.typeName || '').trim();
          const localKey = (cid > 0 && tid > 0) ? `ss-erp:jingpu:catkw:${cid}:${tid}` : '';
          const TTL = 7 * 24 * 60 * 60 * 1000;
          const cleanKw = (raw) => {
            const s = String(raw || '').replace(/^#+/u, '').replace(/["'«»()[\]{}<>!?.,;:/*+=\\|_]+/gu, ' ').replace(/\s+/gu, ' ').trim().toLowerCase();
            if (!s || s.length < 2 || s.length > 28) return '';
            if (/[\u3400-\u9fff]/u.test(s) || !/[А-Яа-яЁё]/u.test(s)) return '';
            if (/(?:распродаж|скидк|акци|хит|оптом|дешев|бесплатн|1688|taobao|pdd|ozon|wildberries)/iu.test(s)) return '';
            return s;
          };
          // Tier 0a: local 7-day cache
          if (localKey) {
            const localRec = (await chrome.storage.local.get(localKey))[localKey];
            if (localRec && Array.isArray(localRec.keywords) && localRec.keywords.length && Number(localRec.expiresAt) > Date.now()) {
              return { keywords: localRec.keywords, source: localRec.source || 'local-cache', cached: true };
            }
          }
          // Tier 0b: ERP 7-day shared cache via paired device token
          if (cid > 0 && tid > 0) {
            try {
              const op = await readExtensionDeviceCollectOperation();
              if (op && op.ok && op.operation) {
                const resp = await fetch(`${op.operation.baseUrl}/api/extension-device/category-keywords?descriptionCategoryId=${cid}&typeId=${tid}`, {
                  headers: { Accept: 'application/json', Authorization: `Bearer ${op.operation.accessToken}` },
                  credentials: 'omit',
                  cache: 'no-store',
                });
                if (resp.ok) {
                  const j = await resp.json().catch(() => null);
                  const list = Array.isArray(j?.data?.keywords) ? j.data.keywords : [];
                  if (list.length) {
                    if (localKey) await chrome.storage.local.set({ [localKey]: { keywords: list, source: j.data.source || 'erp-cache', expiresAt: Date.now() + TTL } }).catch(() => {});
                    return { keywords: list, source: j.data.source || 'erp-cache', cached: true };
                  }
                }
              }
            } catch { /* fall through */ }
          }
          let collected = [];
          let source = '';
          // Tier 1: cross-tab seller what_to_sell/all_queries/v2 (official full-site hot queries)
          try {
            const sellerTabs = await chrome.tabs.query({
              url: ['https://seller.ozon.ru/*', 'https://seller.ozonru.cn/*', 'https://seller.lotmi.cn/*', 'https://seller.lotmi-market.com/*'],
            });
            if (sellerTabs && sellerTabs[0] && typeName) {
              const storedCid = await chrome.storage.local.get([OZON_SYNC_SESSION_COMPANY_ID_KEY, OZON_SYNC_LEGACY_COMPANY_ID_STORAGE_KEY]);
              const compId = String(storedCid[OZON_SYNC_SESSION_COMPANY_ID_KEY] || storedCid[OZON_SYNC_LEGACY_COMPANY_ID_STORAGE_KEY] || '').trim();
              const exec = await chrome.scripting.executeScript({
                target: { tabId: sellerTabs[0].id },
                args: [typeName, compId],
                func: async (qText, companyId) => {
                  try {
                    const headers = { 'Content-Type': 'application/json', Accept: 'application/json', 'x-o3-app-name': 'seller-ui', 'x-o3-language': 'ru' };
                    if (companyId) headers['x-o3-company-id'] = companyId;
                    const r = await fetch('/api/site/seller-analytics/what_to_sell/all_queries/v2', {
                      method: 'POST', credentials: 'include', headers,
                      body: JSON.stringify({ limit: '40', offset: '0', filter: { query: qText, period: 'monthly' } }),
                    });
                    if (!r.ok) return { ok: false, status: r.status };
                    return { ok: true, data: await r.json().catch(() => null) };
                  } catch { return { ok: false, status: 0 }; }
                },
              });
              const res = exec && exec[0] && exec[0].result;
              if (res && !res.ok && (res.status === 401 || res.status === 403)) {
                await chrome.storage.local.remove([OZON_SYNC_SESSION_COMPANY_ID_KEY, OZON_SYNC_LEGACY_COMPANY_ID_STORAGE_KEY]).catch(() => {});
              } else if (res && res.ok && res.data) {
                const rawItems = res.data.items || (res.data.result && res.data.result.items) || [];
                const seen = new Set();
                for (const row of Array.isArray(rawItems) ? rawItems : []) {
                  const kw = cleanKw(row && (row.query || row.search_query || row.name));
                  if (!kw || seen.has(kw)) continue;
                  seen.add(kw);
                  collected.push({ keyword: kw, frequency: Number(row.count || row.searches || 1) || 1, source: 'seller-all-queries' });
                  if (collected.length >= 30) break;
                }
                if (collected.length) source = 'seller-all-queries';
              }
            }
          } catch { /* fall through to Tier 2 */ }
          // Tier 2: Ozon storefront autocomplete + search Top-5 titles fallback
          if (!collected.length && typeName) {
            try {
              const sugResp = await fetch(`https://www.ozon.ru/api/composer-api.bx/widget/search/autocomplete?text=${encodeURIComponent(typeName)}`, {
                headers: { Accept: 'application/json', 'x-o3-language': 'ru' },
              });
              if (sugResp.ok) {
                const sug = await sugResp.json().catch(() => null);
                const items = (sug && (sug.items || sug.suggestions || (sug.result && sug.result.items))) || [];
                const seen = new Set();
                for (const it of Array.isArray(items) ? items : []) {
                  const kw = cleanKw(typeof it === 'string' ? it : (it && (it.text || it.title || it.query || it.name)));
                  if (!kw || seen.has(kw)) continue;
                  seen.add(kw);
                  collected.push({ keyword: kw, frequency: 100 - collected.length, source: 'ozon-autocomplete' });
                  if (collected.length >= 20) break;
                }
                if (collected.length) source = 'ozon-autocomplete';
              }
            } catch { /* ignore */ }
          }
          if (collected.length && localKey) {
            await chrome.storage.local.set({ [localKey]: { keywords: collected, source, expiresAt: Date.now() + TTL } }).catch(() => {});
            if (cid > 0 && tid > 0) {
              postDirectDeviceData('/api/extension-device/category-keywords', {
                descriptionCategoryId: cid, typeId: tid, source: source || 'ozon-autocomplete', keywords: collected,
              }, { phase: '缓存', label: '类目真词上报', errorPrefix: 'device_category_keywords' }).catch(() => {});
            }
          }
          return { keywords: collected, source: source || 'none', cached: false };
        })());
      // M14-2：读取缓存的竞品中差评痛点（供第 5 阶段 AI 描述生成正向信任背书）
      case 'ss-erp:direct-competitor-pain-points':
        return reply((async () => {
          const rec = (await chrome.storage.local.get('ss-erp:jingpu:last-competitor-pain-points:v1'))['ss-erp:jingpu:last-competitor-pain-points:v1'];
          if (rec && Array.isArray(rec.painPoints) && Number(rec.expiresAt) > Date.now()) {
            return { painPoints: rec.painPoints };
          }
          return { painPoints: [] };
        })());
      // M14-1：跨 Tab 卖家后台 Cookie 登录态兜底发品（POST /api/v1/item/create，仅官方 Seller API 凭证缺失或 401/403 时使用）
      case 'ss-erp:direct-publish-seller-tab-fallback':
        return reply((async () => {
          const rawItems = Array.isArray(payload && payload.items) ? payload.items : [];
          if (!rawItems.length) throw new Error('没有待兜底发品的商品条目');
          const sellerTabs = await chrome.tabs.query({
            url: ['https://seller.ozon.ru/*', 'https://seller.ozonru.cn/*', 'https://seller.lotmi.cn/*', 'https://seller.lotmi-market.com/*'],
          });
          const activeSellerTab = sellerTabs && sellerTabs[0] ? sellerTabs[0] : null;
          if (!activeSellerTab) {
            throw new Error('未检测到已登录的 Ozon / Lotmi 卖家后台标签页，请先打开卖家后台登录后重试');
          }
          const storedCid = await chrome.storage.local.get([OZON_SYNC_SESSION_COMPANY_ID_KEY, OZON_SYNC_LEGACY_COMPANY_ID_STORAGE_KEY]);
          const compId = String(storedCid[OZON_SYNC_SESSION_COMPANY_ID_KEY] || storedCid[OZON_SYNC_LEGACY_COMPANY_ID_STORAGE_KEY] || '').trim();
          const exec = await chrome.scripting.executeScript({
            target: { tabId: activeSellerTab.id },
            args: [rawItems, compId],
            func: async (itemsList, companyId) => {
              const results = [];
              let authFailed = false;
              for (const item of itemsList) {
                try {
                  const dims = item.dimensions || {};
                  const imgs = (Array.isArray(item.images) ? item.images : []).filter((u) => /^https:\/\//.test(String(u))).slice(0, 15);
                  const body = {
                    ...(companyId ? { company_id: companyId } : {}),
                    offer_id: String(item.offerId || ''),
                    name: String(item.name || '').slice(0, 200),
                    description: String(item.description || '').slice(0, 6000),
                    description_category_id: Number(item.categoryId) || 0,
                    type_id: Number(item.typeId) || 0,
                    price: String(item.price || ''),
                    ...(item.oldPrice ? { old_price: String(item.oldPrice) } : {}),
                    currency_code: String(item.currency || 'CNY'),
                    vat: String(item.vat ?? '0'),
                    weight: Number(item.weight) || 250,
                    weight_unit: 'g',
                    width: Number(dims.width) || 200,
                    height: Number(dims.height) || 40,
                    depth: Number(dims.depth) || 250,
                    dimension_unit: 'mm',
                    primary_image: imgs[0] || '',
                    images: imgs,
                    attributes: Array.isArray(item.attributes) ? item.attributes : [],
                  };
                  const headers = {
                    'Content-Type': 'application/json',
                    Accept: 'application/json, text/plain, */*',
                    'x-o3-app-name': 'seller-ui',
                  };
                  if (companyId) headers['x-o3-company-id'] = companyId;
                  const resp = await fetch('/api/v1/item/create', {
                    method: 'POST', credentials: 'include', headers, body: JSON.stringify(body),
                  });
                  if (resp.status === 401 || resp.status === 403) authFailed = true;
                  const j = await resp.json().catch(() => null);
                  if (!resp.ok) {
                    results.push({ offerId: item.offerId, ok: false, status: resp.status, error: (j && (j.message || j.error)) || `HTTP ${resp.status}` });
                  } else {
                    const itemId = Number((j && (j.item_id || j.product_id || (j.result && (j.result.item_id || j.result.product_id)))) || 0);
                    results.push({ offerId: item.offerId, ok: true, itemId });
                  }
                } catch (e) {
                  results.push({ offerId: item.offerId, ok: false, error: String(e && e.message || e) });
                }
              }
              return { ok: results.some((r) => r.ok), authFailed, items: results };
            },
          });
          const out = exec && exec[0] && exec[0].result ? exec[0].result : { ok: false, authFailed: false, items: [] };
          if (out.authFailed) {
            await chrome.storage.local.remove([OZON_SYNC_SESSION_COMPANY_ID_KEY, OZON_SYNC_LEGACY_COMPANY_ID_STORAGE_KEY]).catch(() => {});
          }
          if (!out.ok) {
            const firstErr = (out.items && out.items[0] && out.items[0].error) || '卖家后台 Cookie 兜底发品被拒';
            throw new Error(firstErr);
          }
          return { ok: true, via: 'seller-tab-cookie-fallback', experimental: true, items: out.items };
        })());
      // P1 #2：探测阿里云/OpenAI 兼容接口的 /models 列表（零额度消耗）
      case 'ss-erp:direct-ai-models':
        return reply((async () => {
          const base = String(payload && payload.baseUrl || 'https://dashscope.aliyuncs.com/compatible-mode/v1').trim().replace(/\/+$/, '');
          const apiKey = String(payload && payload.apiKey || '').trim();
          if (!/^https:\/\//i.test(base) || !apiKey) throw new Error('请先填写阿里云 API Key 与 https 地址');
          let r;
          try {
            r = await fetch(`${base}/models`, {
              headers: { Authorization: `Bearer ${apiKey}`, Accept: 'application/json' },
              signal: AbortSignal.timeout(20000),
            });
          } catch (err) {
            let host = base;
            let originPattern = '';
            try {
              const u = new URL(base);
              host = u.host;
              originPattern = `${u.origin}/*`;
            } catch { /* ignore */ }
            if (originPattern && chrome.permissions && typeof chrome.permissions.contains === 'function') {
              const hasPerm = await chrome.permissions.contains({ origins: [originPattern] }).catch(() => true);
              if (!hasPerm) {
                throw new Error(`尚未授予 ${host} 的站点访问权限，请再点一次「拉取可用模型」或「保存」并在浏览器弹窗中点允许`);
              }
            }
            throw new Error(`连接 ${host} 失败（${String(err && err.message || err)}），请检查地址或网络代理`);
          }
          if (!r.ok) throw new Error(`拉取模型列表失败 HTTP ${r.status}`);
          const j = await r.json().catch(() => ({}));
          const models = (Array.isArray(j?.data) ? j.data : []).map((m) => String(m?.id || '').trim()).filter(Boolean).slice(0, 30);
          return { ok: true, models };
        })());
      case 'ss-erp:direct-publish':
        if (!publishClient) return reply(Promise.reject(new Error('上架客户端未加载')));
        // 2026-11：批量上架。多变体必须一次 import 提交全部 item，逐条发会被
        // Ozon 判成不同商品（合并要等异步，而且不保证）。items 为空时退回单条。
        if (Array.isArray(payload.items) && payload.items.length) {
          return reply(publishClient.publishProducts(payload.items, payload.options));
        }
        return reply(publishClient.publishProduct(payload.item, payload.options));
      // 2026-11：直连车道的 ERP 读。走 SW 的 HTTP 客户端，不走 bridge ——
      // bridge 的 waitForAuthority 一挂，EDITOR_ATTRIBUTES 就永远不返回。
      case 'ss-erp:direct-erp-editor': {
        const client = typeof getSourceListingWorkflowClient === 'function' ? getSourceListingWorkflowClient() : null;
        if (!client) return reply(Promise.reject(new Error('ERP 客户端未加载')));
        const binding = payload.binding;
        if (!binding || typeof binding !== 'object') return reply(Promise.reject(new Error('缺少 binding')));
        const kind = String(payload.kind || 'editor');
        const call = kind === 'attributes' ? client.readDraftAttributes(binding) : client.readDraftEditor(binding);
        return reply(Promise.resolve(call).then((result) => {
          if (!result || result.state !== 'ready') {
            throw new Error((result && (result.error || result.state)) || 'ERP 读取失败');
          }
          return kind === 'attributes' ? result.workspace : result.editor;
        }));
      }
      case 'ss-erp:direct-publish-verify':
        if (!publishClient) return reply(Promise.reject(new Error('上架客户端未加载')));
        return reply(publishClient.verifyProduct(payload.offerId));
      case 'ss-erp:direct-publish-build':
        if (!publishClient) return reply(Promise.reject(new Error('上架客户端未加载')));
        return reply(Promise.resolve(publishClient.buildItem(payload.item)));
      default:
        return false;
    }
  }
  if (typeof message.type === 'string' && message.type.startsWith('ss-erp:jingpu-upload-')) {
    const qWorker = getJingpuUploadQueueWorker();
    const payload = message.payload && typeof message.payload === 'object' ? message.payload : {};
    const replyQueue = (promise) => {
      Promise.resolve(promise).then(
        (result) => { try { sendResponse({ ok: true, result }); } catch (_e) {} },
        (error) => { try { sendResponse({ ok: false, error: String((error && error.message) || error).slice(0, 400) }); } catch (_e) {} },
      );
      return true;
    };
    if (!qWorker) return replyQueue(Promise.reject(new Error('后台上架队列未加载')));
    switch (message.type) {
      case 'ss-erp:jingpu-upload-enqueue':
        return replyQueue(qWorker.enqueue(payload));
      case 'ss-erp:jingpu-upload-queue-read':
        return replyQueue(qWorker.read());
      case 'ss-erp:jingpu-upload-queue-tick':
        return replyQueue(qWorker.tick({ reason: typeof payload.reason === 'string' ? payload.reason : 'manual' }));
      case 'ss-erp:jingpu-upload-queue-action':
        return replyQueue(qWorker.action(payload));
      default:
        return false;
    }
  }
  if (message.type === SS_ERP_OPEN_SOURCE_WORKFLOW_HANDOFF_MESSAGE) {
    Promise.resolve().then(async () => {
      if (!self.SS_ERP_CONFIG || typeof self.SS_ERP_CONFIG.getConfig !== 'function') {
        throw new Error('ERP 运行配置不可用');
      }
      const [config, handoff] = await Promise.all([
        self.SS_ERP_CONFIG.getConfig(),
        readPersistedSourceWorkflowHandoff(message.platform, message.sourceProductId),
      ]);
      if (!handoff) throw new Error('没有可继续的 ERP 来源商品记录');
      const expectedSnapshotId = sourceWorkflowHandoffText(message.snapshotId, 200);
      if (!expectedSnapshotId || expectedSnapshotId !== handoff.snapshotId) {
        throw new Error('ERP 来源商品记录已变化，请使用最新采集结果继续');
      }
      const url = buildConfiguredSourceWorkflowUrl(config && config.baseUrl, handoff);
      await chrome.tabs.create({ url, active: true });
      return { url, handoff };
    }).then((result) => {
      sendResponse({ ok: true, ...result });
    }).catch((error) => {
      sendResponse({ ok: false, error: error && error.message ? error.message : String(error) });
    });
    return true;
  }

  if (message.type === 'ss-erp:erp-source-image-open') {
    Promise.resolve().then(() => getErpSourceImageLauncher().open(message, sender)).then((result) => {
      sendResponse({ ok: true, result });
    }).catch((error) => {
      const errorCode = /^ERP_(?:SOURCE_LAUNCH|LAUNCH)_[A-Z_]{1,80}$/.test(error?.code || '')
        ? error.code : 'ERP_SOURCE_LAUNCH_UNAVAILABLE';
      sendResponse({ ok: false, errorCode, error: '扩展启动授权不可用，请核对当前配对账号与草稿后重新打开' });
    });
    return true;
  }

  if (message.type === 'ss-erp:source-listing-workbench-status') {
    Promise.resolve().then(async () => {
      const sourceProductId = sourceWorkflowHandoffText(message.sourceProductId, 200);
      const platform = sourceWorkflowPlatform(message.platform);
      const listingWorkflowId = sourceWorkflowHandoffText(message.listingWorkflowId, 200);
      const handoff = await readPersistedSourceWorkflowHandoff(platform, sourceProductId);
      if (!handoff || !sourceProductId || !platform
        || handoff.sourceProductId !== sourceProductId || handoff.platform !== platform) {
        return {
          handoff: null,
          result: { state: 'unavailable', reason: 'source_handoff_mismatch' },
          launch: null,
        };
      }
      const result = await getSourceListingWorkflowClient().getStatus({
        snapshotId: handoff.snapshotId,
        supplyGoodsId: handoff.supplyGoodsId,
      });
      let launch = null;
      const listing = currentSourceListingContext(result, listingWorkflowId);
      if (listing) {
        try {
          launch = await getSourceListingWorkflowClient().getMediaLaunch({
            snapshotId: handoff.snapshotId,
            supplyGoodsId: handoff.supplyGoodsId,
            ...listing,
          });
        } catch (error) {
          launch = { state: 'unavailable', reason: error && error.message ? error.message : String(error) };
        }
      }
      return { handoff, result, launch };
    }).then((result) => {
      sendResponse({ ok: true, ...result });
    }).catch((error) => {
      sendResponse({ ok: false, error: error && error.message ? error.message : String(error) });
    });
    return true;
  }

  if (['ss-erp:source-workbench-video-read', 'ss-erp:source-workbench-video-save'].includes(message.type)) {
    const save = message.type.endsWith('-save'); let submitted = false;
    resolveCurrentSourceWorkbenchAuthority(message, sender).then(async ({ handoff, listing }) => {
      const request = message.request; const binding = request?.binding;
      if (Object.keys(message).some(key => !['type','platform','sourceProductId','listingWorkflowId','request'].includes(key))
        || !binding || binding.snapshotId !== handoff.snapshotId || binding.supplyGoodsId !== handoff.supplyGoodsId
        || binding.shopId !== listing.shopId || binding.listingWorkflowId !== listing.listingWorkflowId) {
        throw Object.assign(new Error('视频请求不属于当前草稿'), { outcome: 'NOT_SUBMITTED' });
      }
      submitted = save;
      const response = await getByokDeviceTransport().post(`/api/extension-device/source-workbench/video/${save ? 'save' : 'read'}`,
        request, { requiredScope: save ? 'listing:write' : 'listing:review' });
      if (response?.state !== 'response' || response.body?.code !== 1 || response.body.data?.state !== 'ready') {
        throw Object.assign(new Error(response?.body?.msg || '视频草稿处理未完成'), {
          outcome: response?.state === 'response' ? 'NOT_SUBMITTED' : save ? 'UNKNOWN_OUTCOME' : 'NOT_SUBMITTED' });
      }
      return response.body.data;
    }).then(result => sendResponse({ ok: true, result })).catch(error => sendResponse({ ok: false,
      error: error.message || String(error), code: error.code || null, outcome: error.outcome || (submitted ? 'UNKNOWN_OUTCOME' : 'NOT_SUBMITTED') }));
    return true;
  }

  if (['ss-erp:source-workbench-watermark-preview', 'ss-erp:source-workbench-watermark-apply', 'ss-erp:source-workbench-watermark-templates'].includes(message.type)) {
    const apply = message.type.endsWith('-apply');
    let submitted = false;
    resolveCurrentSourceWorkbenchAuthority(message, sender).then(async ({ handoff, listing }) => {
      const input = message.request;
      if (Object.keys(message).some(key => !['type','platform','sourceProductId','listingWorkflowId','request'].includes(key))
        || !input || input.contractVersion !== 'extension-workbench-watermark/v1'
        || input.snapshotId !== handoff.snapshotId || input.supplyGoodsId !== handoff.supplyGoodsId
        || input.shopId !== listing.shopId || input.listingWorkflowId !== listing.listingWorkflowId) {
        throw Object.assign(new Error('水印请求不属于当前草稿'), { outcome: 'NOT_SUBMITTED' });
      }
      submitted = apply;
      const action = message.type.endsWith('-templates') ? 'templates' : apply ? 'apply' : 'preview';
      const response = await getByokDeviceTransport().post(`/api/extension-device/workbench-watermark/${action}`,
        input, { requiredScope: 'media:execute' });
      if (response?.state !== 'response' || response.body?.code !== 1 || !response.body.data) {
        throw Object.assign(new Error(response?.body?.msg || '水印处理未完成'), {
          outcome: response?.state === 'response' ? 'NOT_SUBMITTED' : apply ? 'UNKNOWN_OUTCOME' : 'NOT_SUBMITTED' });
      }
      return response.body.data;
    }).then(result => sendResponse({ ok: true, result })).catch(error => sendResponse({ ok: false,
      error: error.message || String(error), code: error.code || null, outcome: error.outcome || (submitted ? 'UNKNOWN_OUTCOME' : 'NOT_SUBMITTED') }));
    return true;
  }

  if (['ss-erp:source-listing-workbench-editor-read', 'ss-erp:source-listing-workbench-editor-catalog', 'ss-erp:source-listing-workbench-editor-save',
    'ss-erp:source-listing-workbench-editor-attributes', 'ss-erp:source-listing-workbench-editor-dictionary',
    'ss-erp:source-listing-workbench-editor-copy-capability', 'ss-erp:source-listing-workbench-editor-copy-generate',
    'ss-erp:source-listing-workbench-editor-attribute-suggestions','ss-erp:source-listing-workbench-editor-logistics-scopes',
    'ss-erp:source-listing-workbench-editor-logistics-services','ss-erp:source-listing-workbench-editor-logistics-quote',
    'ss-erp:source-workbench-vision-capability', 'ss-erp:source-workbench-vision-analyze',
    ...['capability','context','analyze','read','apply'].map(action => 'ss-erp:source-workbench-preparation-' + action)].includes(message.type)) {
    let mutationAttempted = false;
    // 2026-11 诊断：editor 类请求会先做 handoff 读取 + 一次 ERP getStatus，
    // 再分发到具体动作。这段链条上有 4 个 await，任一挂起都会让上层永久等待，
    // 而 Service Worker 侧此前完全没有日志。这里给每一步打耗时。
    Promise.resolve().then(async () => {
      const diagT0 = Date.now();
      const diagMark = (label) => {
        try { console.error('[SSERP-SW] editor', label, message.type.replace('ss-erp:source-listing-workbench-', '').replace('ss-erp:', ''), (Date.now() - diagT0) + 'ms'); } catch (_e) {}
      };
      diagMark('begin');
      const platform = sourceWorkflowPlatform(message.platform);
      const sourceProductId = sourceWorkflowHandoffText(message.sourceProductId, 200);
      const handoff = await readPersistedSourceWorkflowHandoff(platform, sourceProductId);
      diagMark('handoff-read');
      if (!handoff) throw new Error('请先采集当前来源商品');
      const client = getSourceListingWorkflowClient();
      const status = await client.getStatus({ snapshotId: handoff.snapshotId, supplyGoodsId: handoff.supplyGoodsId });
      diagMark('status-fetched');
      const listing = currentSourceListingContext(status, message.listingWorkflowId);
      const requested = message.binding;
      if (!listing || !requested || requested.snapshotId !== handoff.snapshotId || requested.supplyGoodsId !== handoff.supplyGoodsId
        || requested.shopId !== listing.shopId || requested.listingWorkflowId !== listing.listingWorkflowId) {
        diagMark('context-mismatch hasListing=' + !!listing + ' hasReq=' + !!requested);
        throw new Error('草稿编辑上下文已变化');
      }
      diagMark('context-ok');
      const binding = {
        snapshotId: handoff.snapshotId, supplyGoodsId: handoff.supplyGoodsId, shopId: listing.shopId,
        listingWorkflowId: listing.listingWorkflowId, draftRevision: requested.draftRevision, draftVersion: requested.draftVersion,
      };
      if (message.type.endsWith('-save') || message.type.endsWith('-copy-generate') || message.type.endsWith('-vision-analyze')
        || message.type.endsWith('-preparation-analyze') || message.type.endsWith('-preparation-apply')) mutationAttempted = true;
      const preparationInput = { binding, skuKey: message.skuKey, sourceMediaKeys: message.sourceMediaKeys, categoryRevision: message.categoryRevision,
        ...(message.operationKey === undefined ? {} : { operationKey: message.operationKey }),
        ...(message.executionMode === undefined ? {} : { executionMode: message.executionMode }),
        ...(message.providerContext === undefined ? {} : { providerContext: message.providerContext }),
        ...(message.stage === undefined ? {} : { stage: message.stage }) };
      const result = message.type.endsWith('-preparation-capability') ? await client.readProductPreparationCapability(binding)
        : message.type.endsWith('-preparation-context') ? await client.readProductPreparationContext(preparationInput)
        : message.type.endsWith('-preparation-analyze') ? await client.analyzeProductPreparation(preparationInput)
        : message.type.endsWith('-preparation-read') ? await client.readProductPreparation(preparationInput)
        : message.type.endsWith('-preparation-apply') ? await client.applyProductPreparation({ binding, analysisInput: message.analysisInput,
          action: message.action, operationKey: message.operationKey, selectedAttributeIds: message.selectedAttributeIds })
        : message.type.endsWith('-save')
        ? await client.saveDraftEditor({ binding, action: message.action, operationKey: message.operationKey, value: message.value })
        : message.type.endsWith('-copy-capability') ? await client.readDraftCopyCapability(binding)
        : message.type.endsWith('-copy-generate') ? await client.generateDraftCopy({ binding, operationKey: message.operationKey, fields: message.fields,
          ...(message.userInstructions === undefined ? {} : { userInstructions: message.userInstructions }) })
        : message.type.endsWith('-vision-capability') ? await client.readProductVisionCapability(binding)
        : message.type.endsWith('-vision-analyze') ? await client.analyzeProductVision({ binding, skuKey: message.skuKey,
          sourceMediaKeys: message.sourceMediaKeys, operationKey: message.operationKey })
        : message.type.endsWith('-attribute-suggestions') ? await client.readDraftAttributeSuggestions(binding)
        : message.type.endsWith('-logistics-scopes') ? await client.readDraftLogisticsScopes(binding)
        : message.type.endsWith('-logistics-services') ? await client.readDraftLogisticsServices({binding,selection:message.selection})
        : message.type.endsWith('-logistics-quote') ? await client.quoteDraftLogistics({binding,selection:message.selection,releaseId:message.releaseId,effectiveChecksum:message.effectiveChecksum,stableServiceKey:message.stableServiceKey,items:message.items})
        : message.type.endsWith('-catalog') ? await client.readDraftCatalog({ binding, query: message.query,...(message.preview===undefined?{}:{preview:message.preview}) })
        : message.type.endsWith('-attributes') ? await client.readDraftAttributes(binding)
        : message.type.endsWith('-dictionary') ? await client.readDraftDictionary({ binding, schemaRevision: message.schemaRevision,
          attributeId: message.attributeId, query: message.query, limit: message.limit }) : await client.readDraftEditor(binding);
      diagMark('action-done');
      // =================================================================
      // 2026-11 修复：chrome.runtime.sendMessage 的 response 有内部上限。
      // catalog 的完整 Ozon 类目树（treeTop=22 但递归展开 712KB）会让
      // content script 的 callback 永远不触发 —— background 明明返回 ready，
      // UI 却永久停在「正在读取 Ozon 官方类目…」。
      // 契约里 data.tree 是可选字段，因此把树移到 session storage，
      // 只回传 entries / recommendations / catalogRevision（实测 <20KB）。
      // 前端需要展开树时再单独取（下次迭代）。
      // =================================================================
      var finalResult = result;
      if (result && result.catalog && Array.isArray(result.catalog.tree)) {
        try {
          var treeKey = 'ss-erp:catalog-tree:' + String(result.catalog.catalogRevision || '');
          var treeNodeCount = result.catalog.tree.length;
          await chrome.storage.session.set({ [treeKey]: result.catalog.tree });
          finalResult = { ...result, catalog: { ...result.catalog } };
          delete finalResult.catalog.tree;
          finalResult.catalog.treeRef = treeKey;
          console.error('[SSERP-SW] editor tree offloaded msgType=' + message.type.replace('ss-erp:source-listing-workbench-', '')
            + ' key=' + treeKey + ' topNodes=' + treeNodeCount);
        } catch (offloadError) {
          finalResult = result;
          console.error('[SSERP-SW] editor tree offload FAILED', offloadError && offloadError.message);
        }
      }
      // 2026-11 关键诊断：测量回传给 content script 的 payload 大小。
      // chrome.runtime.sendMessage 的 response 有内部上限；catalog 的完整
      // Ozon 类目树（最多 5000 节点 + 10000 leaf）序列化后可能达到数 MB，
      // 一旦超限，content script 的 callback 永远不会触发 —— 表现为
      // background 明明处理成功，UI 却永久停在「正在读取 Ozon 官方类目…」。
      try {
        var payloadBytes = JSON.stringify(finalResult).length;
        var treeNodes = (finalResult && finalResult.catalog && Array.isArray(finalResult.catalog.tree)) ? finalResult.catalog.tree.length : 0;
        var entryCount = (finalResult && finalResult.catalog && Array.isArray(finalResult.catalog.entries)) ? finalResult.catalog.entries.length : 0;
        console.error('[SSERP-SW] editor payload', message.type.replace('ss-erp:source-listing-workbench-', ''),
          'json=' + payloadBytes + 'B (' + Math.round(payloadBytes / 1024) + 'KB)',
          'treeTop=' + treeNodes, 'entries=' + entryCount,
          'state=' + (finalResult && finalResult.state));
      } catch (_e) {}
      if (!finalResult || finalResult.state !== 'ready') throw new Error('草稿编辑读取或保存未完成');
      return finalResult;
    }).then((result) => sendResponse({ ok: true, result })).catch((error) => sendResponse({ ok: false, error: error.message || String(error),
      outcome: error.outcome || (mutationAttempted ? 'UNKNOWN_OUTCOME' : 'NOT_SUBMITTED'), code: error.code || null,
      failureCode: error.failureCode || null, failureKind: error.failureKind || null, stage: error.stage || null }));
    return true;
  }

  if (message.type === 'ss-erp:source-listing-workbench-draft-create') {
    Promise.resolve().then(async () => {
      const sourceProductId = sourceWorkflowHandoffText(message.sourceProductId, 200);
      const platform = sourceWorkflowPlatform(message.platform);
      const handoff = await readPersistedSourceWorkflowHandoff(platform, sourceProductId);
      if (!handoff || !sourceProductId || !platform
        || handoff.sourceProductId !== sourceProductId || handoff.platform !== platform
        || sourceWorkflowHandoffText(message.snapshotId, 200) !== handoff.snapshotId) {
        throw new Error('没有可继续的 ERP 来源商品记录');
      }
      const shopId = sourceWorkflowHandoffText(message.shopId, 200);
      const selectedSkuKeys = Array.isArray(message.selectedSkuKeys)
        ? message.selectedSkuKeys.map((value) => sourceWorkflowHandoffText(value, 500)).filter(Boolean)
        : [];
      if (!shopId || !selectedSkuKeys.length || selectedSkuKeys.length > 1000) {
        throw new Error('店铺草稿参数无效');
      }
      const created = await getSourceListingWorkflowClient().createDraft({
        snapshotId: handoff.snapshotId,
        supplyGoodsId: handoff.supplyGoodsId,
        shopId,
        selectedSkuKeys,
      });
      return { handoff, result: created };
    }).then((result) => {
      sendResponse({ ok: true, ...result });
    }).catch((error) => {
      sendResponse({ ok: false, error: error && error.message ? error.message : String(error) });
    });
    return true;
  }

  if (message.type === SS_ERP_SOURCE_WORKBENCH_AI_IMAGE_SUITE_MESSAGE) {
    Promise.resolve().then(async () => {
      const authority = await loadAuthoritativeSourceAiImageSuiteProjection(message);
      return { handoff: authority.handoff, result: authority.result };
    }).then((result) => {
      sendResponse({ ok: true, ...result });
    }).catch((error) => {
      sendResponse({ ok: false, error: error && error.message ? error.message : String(error) });
    });
    return true;
  }

  if (message.type === SS_ERP_SOURCE_WORKBENCH_AI_IMAGE_SUITE_COMMAND_MESSAGE) {
    Promise.resolve().then(
      () => executeAuthoritativeSourceAiImageSuiteCommand(message),
    ).then((result) => {
      sendResponse({ ok: true, ...result });
    }).catch((error) => {
      sendResponse({ ok: false, error: error && error.message ? error.message : String(error) });
    });
    return true;
  }

  if (message.type === 'ss-erp:source-listing-workbench-ai-image-suite-assignment') {
    Promise.resolve().then(
      () => assignAuthoritativeSourceAiImageSuite(message),
    ).then((result) => {
      sendResponse({ ok: true, ...result });
    }).catch((error) => {
      sendResponse({ ok: false, error: error && error.message ? error.message : String(error) });
    });
    return true;
  }

  if (message.type === SS_ERP_SOURCE_WORKBENCH_MEDIA_HISTORY_MESSAGE) {
    Promise.resolve().then(async () => {
      const sourceProductId = sourceWorkflowHandoffText(message.sourceProductId, 200);
      const platform = sourceWorkflowPlatform(message.platform);
      const requestedListingWorkflowId = sourceWorkflowHandoffText(message.listingWorkflowId, 200);
      const beforeCursor = message.beforeCursor == null
        ? null
        : sourceWorkflowHandoffText(message.beforeCursor, 1000);
      if (message.beforeCursor != null && !beforeCursor) {
        throw new Error('ERP 媒体历史游标无效');
      }
      const handoff = await readPersistedSourceWorkflowHandoff(platform, sourceProductId);
      if (!handoff || !sourceProductId || !platform || !requestedListingWorkflowId
        || handoff.sourceProductId !== sourceProductId || handoff.platform !== platform) {
        throw new Error('ERP 媒体历史上下文无效，请刷新后重试');
      }
      const client = getSourceListingWorkflowClient();
      const current = await client.getStatus({
        snapshotId: handoff.snapshotId,
        supplyGoodsId: handoff.supplyGoodsId,
      });
      const listing = currentSourceListingContext(current, requestedListingWorkflowId);
      if (!listing) throw new Error('ERP 商品草稿状态已变化，请刷新后重试');
      const result = await client.getMediaHistory({
        snapshotId: handoff.snapshotId,
        supplyGoodsId: handoff.supplyGoodsId,
        shopId: listing.shopId,
        listingWorkflowId: listing.listingWorkflowId,
        revision: listing.revision,
        draftVersion: listing.draftVersion,
        limit: 10,
        beforeCursor,
      });
      return { handoff, result };
    }).then((result) => {
      sendResponse({ ok: true, ...result });
    }).catch((error) => {
      sendResponse({ ok: false, error: error && error.message ? error.message : String(error) });
    });
    return true;
  }

  if (message.type === SS_ERP_SOURCE_WORKBENCH_MEDIA_CONFIRM_PREPARE_MESSAGE) {
    Promise.resolve().then(async () => {
      const request = sourceMediaMutationRequest(message);
      if (!request) throw new Error('ERP 媒体确认请求无效，请刷新后重试');
      return openSourceMediaConfirmation(request, sender);
    }).then((result) => {
      sendResponse({ ok: true, result });
    }).catch((error) => {
      sendResponse({ ok: false, error: error && error.message ? error.message : String(error) });
    });
    return true;
  }

  if (message.type === SS_ERP_SOURCE_WORKBENCH_MEDIA_CONFIRM_READ_MESSAGE) {
    Promise.resolve().then(async () => {
      const confirmation = await getSourceMediaConfirmationCoordinator().claim(message.nonce, sender);
      if (!confirmation) throw new Error('图片确认已失效，请从商品页重新发起');
      return getSourceMediaConfirmationContract().publicConfirmation(confirmation);
    }).then((confirmation) => {
      sendResponse({ ok: true, confirmation });
    }).catch((error) => {
      sendResponse({ ok: false, error: error && error.message ? error.message : String(error) });
    });
    return true;
  }

  if (message.type === SS_ERP_SOURCE_WORKBENCH_MEDIA_CONFIRM_SUBMIT_MESSAGE) {
    Promise.resolve().then(() => submitSourceMediaConfirmation(message.nonce, sender)).then((result) => {
      sendResponse({ ok: true, result });
    }).catch((error) => {
      sendResponse({ ok: false, error: error && error.message ? error.message : String(error) });
    });
    return true;
  }

  if (message.type === SS_ERP_SOURCE_WORKBENCH_MEDIA_CONFIRM_CANCEL_MESSAGE) {
    Promise.resolve().then(() => cancelSourceMediaConfirmation(message.nonce, sender)).then((result) => {
      sendResponse({ ok: true, result });
    }).catch((error) => {
      sendResponse({ ok: false, error: error && error.message ? error.message : String(error) });
    });
    return true;
  }

  if (message.type === SS_ERP_SOURCE_WORKBENCH_MEDIA_EDITOR_OPEN_MESSAGE) {
    Promise.resolve().then(async () => {
      const request = sourceMediaEditorOpenRequest(message, sender);
      if (!request) throw new Error('ERP 局部重绘打开请求无效');
      return openSourceMediaEditor(request);
    }).then((result) => {
      sendResponse({ ok: true, result });
    }).catch((error) => {
      sendResponse({ ok: false, error: error && error.message ? error.message : String(error) });
    });
    return true;
  }

  if (message.type === SS_ERP_SOURCE_WORKBENCH_MEDIA_EDITOR_READ_MESSAGE) {
    Promise.resolve().then(() => readSourceMediaEditor(message.nonce, sender)).then((editor) => {
      sendResponse({ ok: true, editor });
    }).catch((error) => {
      sendResponse({ ok: false, error: error && error.message ? error.message : String(error) });
    });
    return true;
  }

  if (message.type === SS_ERP_SOURCE_WORKBENCH_MEDIA_EDITOR_SUBMIT_MESSAGE) {
    Promise.resolve().then(() => submitSourceMediaEditor(message, sender)).then((result) => {
      sendResponse({ ok: true, result });
    }).catch((error) => {
      sendResponse({ ok: false, error: error && error.message ? error.message : String(error) });
    });
    return true;
  }

  if (message.type === SS_ERP_SOURCE_WORKBENCH_MEDIA_EDITOR_CANCEL_MESSAGE) {
    Promise.resolve().then(() => cancelSourceMediaEditor(message.nonce, sender)).then((result) => {
      sendResponse({ ok: true, result });
    }).catch((error) => {
      sendResponse({ ok: false, error: error && error.message ? error.message : String(error) });
    });
    return true;
  }

  if (message.type === SS_ERP_SOURCE_WORKBENCH_MEDIA_COMMAND_MESSAGE) {
    Promise.resolve().then(async () => {
      const sourceProductId = sourceWorkflowHandoffText(message.sourceProductId, 200);
      const platform = sourceWorkflowPlatform(message.platform);
      if (message.action === 'CREATE_TRANSLATION') {
        const requestedSourceMediaKey = sourceTranslationIntentText(message.sourceMediaKey, 500);
        const requestedListingWorkflowId = sourceTranslationIntentText(message.listingWorkflowId, 200);
        const handoff = await readPersistedSourceWorkflowHandoff(platform, sourceProductId);
        if (!handoff || !sourceProductId || !platform || !requestedSourceMediaKey
          || !requestedListingWorkflowId
          || handoff.sourceProductId !== sourceProductId || handoff.platform !== platform) {
          throw new Error('ERP 图片翻译上下文无效，请刷新后重试');
        }
        const client = getSourceListingWorkflowClient();
        // Re-read the authoritative listing and launch context for every attempt.
        const current = await client.getStatus({
          snapshotId: handoff.snapshotId,
          supplyGoodsId: handoff.supplyGoodsId,
        });
        const listing = currentSourceListingContext(current, requestedListingWorkflowId);
        if (!listing) throw new Error('ERP 商品草稿状态暂不可用，请先在 ERP 选择店铺和 SKU');
        const launch = await client.getMediaLaunch({
          snapshotId: handoff.snapshotId,
          supplyGoodsId: handoff.supplyGoodsId,
          ...listing,
        });
        if (!launch || launch.state !== 'ready' || !launch.context
          || !launch.context.sourceInputs.some((item) => item.sourceMediaKey === requestedSourceMediaKey)) {
          throw new Error('当前图片不在服务器允许的来源列表中');
        }
        const intent = await getOrCreateSourceTranslationIntent({
          platform,
          sourceProductId,
          listingWorkflowId: listing.listingWorkflowId,
          draftRevision: listing.revision,
          draftVersion: listing.draftVersion,
          sourceMediaKey: requestedSourceMediaKey,
        });
        const result = await client.createTranslationCommand({
          snapshotId: handoff.snapshotId,
          supplyGoodsId: handoff.supplyGoodsId,
          shopId: listing.shopId,
          listingWorkflowId: listing.listingWorkflowId,
          draftRevision: listing.revision,
          draftVersion: listing.draftVersion,
          sourceMediaKey: requestedSourceMediaKey,
          workflowOperationKey: intent.workflowOperationKey,
          ...(message.priceConfirmation === undefined ? {} : { priceConfirmation: message.priceConfirmation }),
        });
        await clearSourceTranslationIntent(intent.identity);
        return { handoff, result, launch };
      }
      const mediaWorkflowId = sourceWorkflowHandoffText(message.mediaWorkflowId, 200);
      const expectedRevision = Number(message.expectedRevision);
      const action = message.action === 'CANCEL' || message.action === 'RETRY'
        ? message.action
        : '';
      const handoff = await readPersistedSourceWorkflowHandoff(platform, sourceProductId);
      if (!handoff || !sourceProductId || !platform || !mediaWorkflowId || !action
        || !Number.isSafeInteger(expectedRevision) || expectedRevision <= 0
        || handoff.sourceProductId !== sourceProductId || handoff.platform !== platform) {
        throw new Error('ERP 媒体任务上下文无效，请刷新后重试');
      }
      const client = getSourceListingWorkflowClient();
      const current = await client.getStatus({
        snapshotId: handoff.snapshotId,
        supplyGoodsId: handoff.supplyGoodsId,
      });
      if (!current || current.state !== 'ready' || !current.status) {
        throw new Error('ERP 媒体任务状态暂不可用');
      }
      const task = current.status.media.items.find((item) => (
        item.id === mediaWorkflowId
        && item.revision === expectedRevision
        && item.commandContext
        && Array.isArray(item.allowedActions)
        && item.allowedActions.includes(action)
      ));
      if (!task) throw new Error('ERP 媒体任务已变化，请刷新后重试');
      const result = await client.executeMediaCommand({
        action,
        mediaWorkflowId: task.id,
        expectedRevision: task.revision,
        shopId: task.commandContext.shopId,
        listingWorkflowId: task.commandContext.listingWorkflowId,
        draftRevision: task.commandContext.draftRevision,
        draftVersion: task.commandContext.draftVersion,
      });
      return { handoff, result };
    }).then((result) => {
      sendResponse({ ok: true, ...result });
    }).catch((error) => {
      sendResponse({ ok: false, error: error && error.message ? error.message : String(error) });
    });
    return true;
  }

  if (OZON_CALC_SETTINGS_WRITE_CHANNELS.has(message.type)) {
    const securitySchema = globalThis.OZON_CALC_SYNC_SCHEMA;
    if (!securitySchema
      || typeof securitySchema.isTrustedSettingsSender !== 'function'
      || !securitySchema.isTrustedSettingsSender(sender, chrome.runtime.id)) {
      sendResponse({ ok: false, error: '该计算器操作仅允许从插件设置页发起' });
      return false;
    }
  }

  if (OZON_CALC_IMPORT_PAGE_WRITE_CHANNELS.has(message.type)) {
    const securitySchema = globalThis.OZON_CALC_SYNC_SCHEMA;
    if (!securitySchema
      || typeof securitySchema.isTrustedManualImportSender !== 'function'
      || !securitySchema.isTrustedManualImportSender(sender, chrome.runtime.id)) {
      sendResponse({ ok: false, error: '该配置操作仅允许从插件设置页发起' });
      return false;
    }
  }

  if (OZON_CALC_SETTINGS_WRITE_CHANNELS.has(message.type)
    && message.type.startsWith('ss-erp:logistics-')) {
    if (!isLogisticsDistributionFeatureEnabled()) {
      sendResponse({ handled: true, ok: false, errorCode: 'feature_disabled' });
      return false;
    }
    try {
      const handler = message.type.startsWith('ss-erp:logistics-capture-')
        ? getLogisticsCaptureMessageHandler()
        : message.type.startsWith('ss-erp:logistics-binding-probe-')
          ? getLogisticsBindingProbeMessageHandler()
          : getLogisticsDistributionMessageHandler();
      Promise.resolve(handler(message, sender)).then(sendResponse).catch(() => {
        sendResponse({ handled: true, ok: false, errorCode: 'operation_failed' });
      });
    } catch (_error) {
      sendResponse({ handled: true, ok: false, errorCode: 'runtime_unavailable' });
      return false;
    }
    return true;
  }

  if (message.type === 'ss-erp:ozon-company-id-captured') {
    handleCapturedOzonCompanyIdForSync(message.companyId, message.capturedAt);
    sendResponse({ ok: true });
    return false;
  }

  if (message.type === 'ss-erp:extension-device-status') {
    Promise.resolve().then(() => {
      assertTrustedErpDeviceSender(sender);
      return readExtensionDeviceStatusAfterClaims(message.verify === true);
    }).then((deviceStatus) => {
      sendResponse({ ok: true, data: deviceStatus });
    }).catch((error) => {
      sendResponse({ ok: false, error: error && error.message ? error.message : String(error) });
    });
    return true;
  }

  if (message.type === 'ss-erp:extension-device-claim') {
    Promise.resolve().then(() => enqueueExtensionDeviceClaim(message, sender)).then((deviceStatus) => {
      if (deviceStatus && deviceStatus.state === 'paired') {
        broadcastOzonCompanyContextChanged().catch(() => {});
        scheduleOzonSellerCookieLifecycleSync();
      }
      sendResponse({ ok: true, data: deviceStatus });
    }).catch((error) => {
      sendResponse({ ok: false, error: error && error.message ? error.message : String(error) });
    });
    return true;
  }

  if (message.type === 'ss-erp:extension-device-clear') {
    Promise.resolve().then(() => {
      // This message is settings-page-only in the runtime policy. Keep the
      // sender assertion here as a second boundary before deleting the
      // service-worker-owned credential.
      assertTrustedErpDeviceSender(sender);
      return getLogisticsDeviceCredentials().clear().then(async (deviceStatus) => {
        await clearLegacyCompatibilityCredential();
        await markExtensionDeviceAuthority(message.reason === 'owner_mismatch' ? 'owner_mismatch' : 'cleared');
        return deviceStatus;
      });
    }).then((deviceStatus) => {
      broadcastOzonCompanyContextChanged().catch(() => {});
      sendResponse({ ok: true, data: deviceStatus });
    }).catch((error) => {
      sendResponse({ ok: false, error: error && error.message ? error.message : String(error) });
    });
    return true;
  }

  if (message.type === 'ss-erp:ping') {
    Promise.resolve().then(() => {
      assertTrustedErpDeviceSender(sender);
      return Promise.all([
        chrome.storage.local.get([OZON_CALC_ERP_ENDPOINT_KEY, OZON_CALC_ERP_TOKEN_KEY, 'ss_erp_connection']),
        readExtensionDeviceStatusAfterClaims(false),
        readExtensionDeviceCollectStatus(),
      ]);
    }).then(([result, deviceStatus, deviceCollectStatus]) => {
      const legacyConn = result.ss_erp_connection || {};
      const rawEndpoint = result[OZON_CALC_ERP_ENDPOINT_KEY] || (legacyConn.baseUrl ? legacyConn.baseUrl + '/api/collect' : '');
      const endpoint = normalizeEndpoint(rawEndpoint);
      const baseUrl = endpoint
        ? endpoint.replace(/\/api\/.*$/, '').replace(/\/+$/, '')
        : toText(legacyConn.baseUrl).trim().replace(/\/+$/, '');
      const token = toText(result[OZON_CALC_ERP_TOKEN_KEY] || legacyConn.token).trim();
      const collectModule = globalThis.SS_ERP_COLLECT_BACKGROUND || {};
      sendResponse({
        ok: true,
        version: chrome.runtime.getManifest().version,
        endpoint: baseUrl,
        hasEndpoint: Boolean(baseUrl),
        hasToken: Boolean(token),
        deviceState: deviceStatus.state,
        deviceScopes: Array.isArray(deviceStatus.scopes) ? deviceStatus.scopes.slice() : [],
        deviceEndpoint: deviceStatus.endpoint,
        deviceCollectState: deviceCollectStatus.state,
        deviceLegacyFallbackAllowed: deviceCollectStatus.legacyFallbackAllowed === true,
        hasCollectModule: Boolean(collectModule.collectOzonProductsToErp),
      });
    }).catch((error) => {
      sendResponse({ ok: false, error: error && error.message ? error.message : String(error) });
    });
    return true;
  }

  if (message.type === OZON_CALC_SYNC_CHANNEL) {
    const schema = globalThis.OZON_CALC_SYNC_SCHEMA;
    if (!schema
      || typeof schema.isTrustedManualImportSender !== 'function'
      || typeof schema.prepareManualImport !== 'function') {
      sendResponse({ ok: false, error: '同步配置安全校验不可用' });
      return false;
    }
    if (!schema.isTrustedManualImportSender(sender, chrome.runtime.id)) {
      sendResponse({ ok: false, error: '不允许的配置写入来源' });
      return false;
    }

    const prepared = schema.prepareManualImport(message.payload);
    if (!prepared.valid || !prepared.snapshot) {
      sendResponse({
        ok: false,
        error: prepared.errors.length ? prepared.errors.join('；').slice(0, 500) : '配置无效',
      });
      return false;
    }

    const snapshot = prepared.snapshot;
    (async () => {
      const source = toText(
        snapshot.catalogSnapshot && snapshot.catalogSnapshot.metadata
          && snapshot.catalogSnapshot.metadata.source
      );
      const persisted = await persistManualCalculatorData({
        snapshot,
        source,
      });
      if (persisted.state === 'scope_required') {
        sendResponse({ ok: false, errorCode: 'scope_required', error: '请先绑定物流规则范围后再导入' });
        return;
      }
      sendResponse({
        ok: true,
        snapshot: persisted.snapshot || snapshot,
        officialSnapshot: persisted.officialSnapshot || null,
        mode: persisted.mode,
        state: persisted.state,
      });
    })().catch((error) => {
      sendResponse({
        ok: false,
        errorCode: error && error.code || undefined,
        error: error && error.message ? error.message : String(error),
      });
    });
    return true;
  }

  if (message.type === 'ozon-calc:erp-enqueue') {
    chrome.storage.local.get([OZON_CALC_ERP_QUEUE_KEY]).then((result) => {
      const queue = Array.isArray(result[OZON_CALC_ERP_QUEUE_KEY]) ? result[OZON_CALC_ERP_QUEUE_KEY] : [];
      queue.push({
        ...message.payload,
        queuedAt: new Date().toISOString(),
      });
      return chrome.storage.local.set({ [OZON_CALC_ERP_QUEUE_KEY]: queue });
    }).then(() => {
      sendResponse({ ok: true });
    }).catch((error) => {
      sendResponse({ ok: false, error: error && error.message ? error.message : String(error) });
    });
    return true;
  }

  if (message.type === 'ozon-calc:collect-to-erp') {
    chrome.storage.local.get([OZON_CALC_ERP_ENDPOINT_KEY, OZON_CALC_ERP_TOKEN_KEY]).then((result) => {
      const baseEndpoint = normalizeEndpoint(result[OZON_CALC_ERP_ENDPOINT_KEY]);
      if (!baseEndpoint) throw new Error('请先在插件设置中配置 ERP 地址');
      const token = toText(result[OZON_CALC_ERP_TOKEN_KEY]).trim();
      if (!token) throw new Error('请先在插件设置中配置 ERP Token');
      const collectUrl = baseEndpoint.replace(/\/api\/.*$/, '') + '/api/collect';
      const headers = { 'content-type': 'application/json;charset=utf-8' };
      headers.authorization = 'Bearer ' + token;
      return fetch(collectUrl, {
        method: 'POST',
        headers,
        body: JSON.stringify(message.payload || {}),
      }).then((response) => {
        return response.text().then((text) => {
          if (!response.ok) {
            throw new Error('ERP 返回 HTTP ' + response.status + ': ' + text.slice(0, 300));
          }
          let parsed = {};
          try { parsed = JSON.parse(text); } catch (e) {}
          if (parsed.code === 0) throw new Error(parsed.msg || '采集失败');
          sendResponse({ ok: true, data: parsed });
        });
      });
    }).catch((error) => {
      sendResponse({ ok: false, error: error && error.message ? error.message : String(error) });
    });
    return true;
  }

  if (message.type === 'ss-erp:query-collect-status') {
    chrome.storage.local.get([OZON_CALC_ERP_ENDPOINT_KEY, OZON_CALC_ERP_TOKEN_KEY, 'ss_erp_connection']).then((result) => {
      const legacyConn = result.ss_erp_connection || {};
      const baseEndpoint = normalizeEndpoint(result[OZON_CALC_ERP_ENDPOINT_KEY] || (legacyConn.baseUrl ? legacyConn.baseUrl + '/api/collect' : ''));
      if (!baseEndpoint) {
        sendResponse({ ok: false, msg: '未配置 ERP' });
        return;
      }
      const token = toText(result[OZON_CALC_ERP_TOKEN_KEY] || legacyConn.token).trim();
      if (!token) {
        sendResponse({ ok: false, msg: '未配置 ERP Token' });
        return;
      }
      const sku = String(message.sku || '').trim();
      if (!sku) {
        sendResponse({ ok: false, msg: '缺少 SKU' });
        return;
      }
      const queryUrl = baseEndpoint.replace(/\/api\/.*$/, '') + '/api/collect/status?sku=' + encodeURIComponent(sku);
      return fetch(queryUrl, {
        method: 'GET',
        headers: { authorization: 'Bearer ' + token },
      }).then((response) => response.text().then((text) => {
        if (!response.ok) {
          sendResponse({ ok: false, msg: 'HTTP ' + response.status });
          return;
        }
        let parsed = {};
        try { parsed = JSON.parse(text); } catch (e) {}
        if (parsed.code === 1 && parsed.data) {
          sendResponse({ ok: true, collected: !!parsed.data.collected, shopName: parsed.data.shopName || null });
        } else {
          sendResponse({ ok: true, collected: false });
        }
      }));
    }).catch((error) => {
      sendResponse({ ok: false, msg: error && error.message ? error.message : String(error) });
    });
    return true;
  }

  if (message.type === 'ss-erp:query-collect-batch-snapshot') {
    chrome.storage.local.get([OZON_CALC_ERP_ENDPOINT_KEY, OZON_CALC_ERP_TOKEN_KEY, 'ss_erp_connection']).then((result) => {
      const legacyConn = result.ss_erp_connection || {};
      const baseEndpoint = normalizeEndpoint(result[OZON_CALC_ERP_ENDPOINT_KEY] || (legacyConn.baseUrl ? legacyConn.baseUrl + '/api/collect' : ''));
      if (!baseEndpoint) {
        sendResponse({ ok: false, msg: '未配置 ERP' });
        return;
      }
      const token = toText(result[OZON_CALC_ERP_TOKEN_KEY] || legacyConn.token).trim();
      if (!token) {
        sendResponse({ ok: false, msg: '未配置 ERP Token' });
        return;
      }
      const skus = Array.isArray(message.skus)
        ? message.skus.map((s) => String(s || '').trim()).filter(Boolean)
        : [];
      if (!skus.length) {
        sendResponse({ ok: false, msg: '缺少 SKU 列表' });
        return;
      }
      const queryUrl = baseEndpoint.replace(/\/api\/.*$/, '') + '/api/collect/batch-snapshot';
      return fetch(queryUrl, {
        method: 'POST',
        headers: {
          'content-type': 'application/json;charset=utf-8',
          authorization: 'Bearer ' + token,
        },
        body: JSON.stringify({ skus: skus.slice(0, 100) }),
      }).then((response) => response.text().then((text) => {
        if (!response.ok) {
          sendResponse({ ok: false, msg: 'HTTP ' + response.status });
          return;
        }
        let parsed = {};
        try { parsed = JSON.parse(text); } catch (e) {}
        if (parsed.code === 1) {
          sendResponse({ ok: true, data: parsed.data || {} });
        } else {
          sendResponse({ ok: false, msg: parsed.msg || '查询失败' });
        }
      }));
    }).catch((error) => {
      sendResponse({ ok: false, msg: error && error.message ? error.message : String(error) });
    });
    return true;
  }

  if (message.type === 'ss-erp:collect-product') {
    // 复用 collect-background.js 暴露的完整链路，避免 background 自发消息导致 MV3 接收端丢失。
    const sku = String(message.sku || '').trim();
    if (!sku) {
      sendResponse({ ok: false, msg: '缺少 SKU' });
      return false;
    }
    const collector = globalThis.SS_ERP_COLLECT_BACKGROUND && globalThis.SS_ERP_COLLECT_BACKGROUND.collectOzonProductsToErp;
    if (typeof collector !== 'function') {
      sendResponse({ ok: false, msg: '采集模块未加载，请重新加载扩展后重试' });
      return false;
    }
    collector([sku]).then((resp) => {
        if (!resp || !resp.ok) {
          sendResponse({ ok: false, msg: (resp && resp.error) || '采集失败' });
          return;
        }
        const data = resp.data || {};
        const errors = Array.isArray(data.errors) ? data.errors : [];
        const collected = Number(data.collected) || 0;
        if (collected > 0) {
          const firstError = errors[0];
          sendResponse({
            ok: true,
            collected,
            errorCount: errors.length,
            msg: errors.length
              ? `已采集 ${collected} 件，${errors.length} 件失败：${firstError?.error || '未知错误'}`
              : `已采集 ${collected} 件商品`,
          });
        } else {
          const firstError = errors[0];
          sendResponse({
            ok: false,
            msg: firstError?.error || '采集失败：未拿到商品数据',
          });
        }
      }).catch((error) => {
        sendResponse({ ok: false, msg: error && error.message ? error.message : String(error) });
      });
    return true;
  }

  if (message.type === 'ozon-calc:erp-endpoint-save') {
    const payload = message.payload && typeof message.payload === 'object' ? message.payload : {};
    const endpoint = normalizeEndpoint(payload.endpoint);
    const token = toText(payload.token).trim();
    if (!endpoint) {
      sendResponse({ ok: false, error: 'ERP 导入地址必须是 http/https URL' });
      return false;
    }
    const baseUrl = endpoint.replace(/\/api\/.*$/, '').replace(/\/+$/, '');
    Promise.resolve().then(async () => {
      let user = null;
      if (token) {
        const userResponse = await fetch(baseUrl + '/api/user/me', {
          method: 'GET',
          headers: { 'Authorization': 'Bearer ' + token },
        });
        const userPayload = await userResponse.json().catch(() => null);
        if (!userResponse.ok || !userPayload || userPayload.code !== 1 || !userPayload.data) {
          throw new Error((userPayload && userPayload.msg) || 'ERP Token 无效，请重新生成扩展 Token');
        }
        const boundUser = userPayload.data;
        user = {
          id: boundUser.id ? String(boundUser.id) : '',
          phone: boundUser.phone ? String(boundUser.phone) : '',
          nickname: boundUser.nickname ? String(boundUser.nickname) : '',
          accountCode: boundUser.accountCode ? String(boundUser.accountCode) : '',
          role: boundUser.role ? String(boundUser.role) : '',
        };
      }
      await chrome.storage.local.set({
        [OZON_CALC_ERP_ENDPOINT_KEY]: endpoint,
        [OZON_CALC_ERP_TOKEN_KEY]: token,
        ss_erp_connection: { baseUrl, token },
      });
      if (self.SS_ERP_RUNTIME) self.SS_ERP_RUNTIME.syncRuntimeMode();
      sendResponse({ ok: true, endpoint, hasToken: Boolean(token), user: user });
    }).catch((error) => {
      sendResponse({ ok: false, error: error && error.message ? error.message : String(error) });
    });
    return true;
  }

  if (message.type === 'ozon-calc:erp-endpoint-get') {
    Promise.all([
      chrome.storage.local.get([OZON_CALC_ERP_ENDPOINT_KEY, OZON_CALC_ERP_TOKEN_KEY, OZON_CALC_ERP_PUSH_HISTORY_KEY, 'ss_erp_connection']),
      readExtensionDeviceBrowserOneClickStatus().catch(() => null),
    ]).then(([result, deviceStatus]) => {
      const history = Array.isArray(result[OZON_CALC_ERP_PUSH_HISTORY_KEY]) ? result[OZON_CALC_ERP_PUSH_HISTORY_KEY] : [];
      const legacyConn = result.ss_erp_connection || {};
      const devicePaired = Boolean(deviceStatus && deviceStatus.ok === true
        && deviceStatus.state === 'paired');
      const deviceObserved = Boolean(deviceStatus && deviceStatus.authMode === 'device');
      const endpoint = toText(
        devicePaired && deviceStatus.endpoint
          || result[OZON_CALC_ERP_ENDPOINT_KEY]
          || legacyConn.baseUrl,
      ).trim();
      const token = toText(result[OZON_CALC_ERP_TOKEN_KEY] || legacyConn.token).trim();
      const scopes = devicePaired && Array.isArray(deviceStatus.scopes)
        ? deviceStatus.scopes.slice()
        : [];
      sendResponse({
        ok: true,
        endpoint,
        hasToken: Boolean(token),
        connected: devicePaired,
        authMode: deviceObserved ? 'device' : (token ? 'legacy_token' : 'none'),
        scopes,
        canPublish: devicePaired
          && scopes.includes('capture:write')
          && scopes.includes('listing:publish'),
        lastPush: history.length ? history[history.length - 1] : null,
      });
    }).catch((error) => {
      sendResponse({ ok: false, error: error && error.message ? error.message : String(error) });
    });
    return true;
  }

  if (message.type === 'ozon-calc:erp-push-history-list') {
    chrome.storage.local.get([OZON_CALC_ERP_PUSH_HISTORY_KEY]).then((result) => {
      const history = Array.isArray(result[OZON_CALC_ERP_PUSH_HISTORY_KEY]) ? result[OZON_CALC_ERP_PUSH_HISTORY_KEY] : [];
      sendResponse({
        ok: true,
        history,
      });
    }).catch((error) => {
      sendResponse({ ok: false, error: error && error.message ? error.message : String(error) });
    });
    return true;
  }

  if (message.type === 'ozon-calc:capture-har-entry') {
    enqueueLocalStateWrite(() => chrome.storage.local.get([OZON_CALC_CAPTURE_ENTRIES_KEY]).then((result) => {
      const store = globalThis.OZON_CALC_CAPTURE_STORE;
      if (!store || typeof store.appendCapturedEntry !== 'function') {
        throw new Error('capture store 未加载');
      }
      const existing = Array.isArray(result[OZON_CALC_CAPTURE_ENTRIES_KEY]) ? result[OZON_CALC_CAPTURE_ENTRIES_KEY] : [];
      const next = store.appendCapturedEntry(existing, message.payload, OZON_CALC_CAPTURE_LIMIT);
      return chrome.storage.local.set({ [OZON_CALC_CAPTURE_ENTRIES_KEY]: next }).then(() => {
        const last = next[next.length - 1] || null;
        sendResponse({
          ok: true,
          entryCount: next.length,
          mode: captureEntryMeta(last).mode || '',
        });
      });
    })).catch((error) => {
      sendResponse({ ok: false, error: error && error.message ? error.message : String(error) });
    });
    return true;
  }

  if (message.type === 'ozon-calc:get-captured-har') {
    chrome.storage.local.get([OZON_CALC_CAPTURE_ENTRIES_KEY]).then((result) => {
      const store = globalThis.OZON_CALC_CAPTURE_STORE;
      if (!store || typeof store.buildHarPayload !== 'function') {
        throw new Error('capture store 未加载');
      }
      const entries = Array.isArray(result[OZON_CALC_CAPTURE_ENTRIES_KEY]) ? result[OZON_CALC_CAPTURE_ENTRIES_KEY] : [];
      const mode = String(message.mode || 'all').toLowerCase();
      const payload = store.buildHarPayload(entries, mode);
      sendResponse({
        ok: true,
        mode,
        entryCount: payload.log.entries.length,
        payload,
      });
    }).catch((error) => {
      sendResponse({ ok: false, error: error && error.message ? error.message : String(error) });
    });
    return true;
  }

  if (message.type === 'ozon-calc:product-pool-upsert') {
    enqueueLocalStateWrite(() => chrome.storage.local.get([OZON_CALC_PRODUCT_POOL_KEY]).then((result) => {
      const store = globalThis.OZON_CALC_PRODUCT_POOL_STORE;
      if (!store || typeof store.upsertProduct !== 'function') {
        throw new Error('product pool store 未加载');
      }
      const payload = message.payload && typeof message.payload === 'object' ? message.payload : {};
      const now = payload.now || new Date().toISOString();
      const existing = Array.isArray(result[OZON_CALC_PRODUCT_POOL_KEY]) ? result[OZON_CALC_PRODUCT_POOL_KEY] : [];
      let products = store.upsertProduct(existing, payload.product || {}, { now });
      const normalized = store.normalizeProduct(payload.product || {}, { now });
      if (payload.meta && typeof store.updateProductMeta === 'function') {
        products = store.updateProductMeta(products, normalized.key, payload.meta, { now });
      }
      const product = products.find((item) => item && item.key === normalized.key) || null;
      return chrome.storage.local.set({ [OZON_CALC_PRODUCT_POOL_KEY]: products }).then(() => {
        sendResponse({
          ok: true,
          count: products.length,
          product,
        });
      });
    })).catch((error) => {
      sendResponse({ ok: false, error: error && error.message ? error.message : String(error) });
    });
    return true;
  }

  if (message.type === 'ozon-calc:product-pool-update-meta') {
    enqueueLocalStateWrite(() => chrome.storage.local.get([OZON_CALC_PRODUCT_POOL_KEY]).then((result) => {
      const store = globalThis.OZON_CALC_PRODUCT_POOL_STORE;
      if (!store || typeof store.updateProductMeta !== 'function') {
        throw new Error('product pool store 未加载');
      }
      const payload = message.payload && typeof message.payload === 'object' ? message.payload : {};
      const existing = Array.isArray(result[OZON_CALC_PRODUCT_POOL_KEY]) ? result[OZON_CALC_PRODUCT_POOL_KEY] : [];
      const products = store.updateProductMeta(existing, String(payload.key || ''), payload.meta || {}, {
        now: payload.now || new Date().toISOString(),
      });
      const product = products.find((item) => item && item.key === payload.key) || null;
      return chrome.storage.local.set({ [OZON_CALC_PRODUCT_POOL_KEY]: products }).then(() => {
        sendResponse({
          ok: Boolean(product),
          count: products.length,
          product,
          error: product ? '' : '未找到商品记录',
        });
      });
    })).catch((error) => {
      sendResponse({ ok: false, error: error && error.message ? error.message : String(error) });
    });
    return true;
  }

  if (message.type === 'ozon-calc:product-pool-list') {
    chrome.storage.local.get([OZON_CALC_PRODUCT_POOL_KEY]).then((result) => {
      const products = Array.isArray(result[OZON_CALC_PRODUCT_POOL_KEY]) ? result[OZON_CALC_PRODUCT_POOL_KEY] : [];
      sendResponse({
        ok: true,
        count: products.length,
        products,
      });
    }).catch((error) => {
      sendResponse({ ok: false, error: error && error.message ? error.message : String(error) });
    });
    return true;
  }

  if (message.type === 'ss-erp:source-candidate-context-save') {
    Promise.resolve().then(() => {
      const payload = message.payload && typeof message.payload === 'object' ? message.payload : {};
      const context = normalizeSourceCandidateContext(payload.ozon || payload, payload.now || new Date().toISOString());
      return chrome.storage.local.set({ [SS_ERP_SOURCE_CANDIDATE_CONTEXT_KEY]: context }).then(() => {
        sendResponse({ ok: true, context });
      });
    }).catch((error) => {
      sendResponse({ ok: false, error: error && error.message ? error.message : String(error) });
    });
    return true;
  }

  if (message.type === 'ss-erp:source-candidate-context-get') {
    chrome.storage.local.get([SS_ERP_SOURCE_CANDIDATE_CONTEXT_KEY]).then((result) => {
      const context = getFreshSourceCandidateContext(result);
      if (!context && result[SS_ERP_SOURCE_CANDIDATE_CONTEXT_KEY]) {
        chrome.storage.local.remove([SS_ERP_SOURCE_CANDIDATE_CONTEXT_KEY]).catch(() => {});
      }
      sendResponse({ ok: true, context });
    }).catch((error) => {
      sendResponse({ ok: false, error: error && error.message ? error.message : String(error) });
    });
    return true;
  }

  if (message.type === 'ss-erp:collect-source-to-erp') {
    Promise.resolve().then(async () => {
      if (!self.SS_ERP_CLIENT || typeof self.SS_ERP_CLIENT.submitCollect !== 'function') {
        throw new Error('ERP 适配器未加载，请重新加载扩展后重试');
      }
      const payload = message.payload && typeof message.payload === 'object' ? message.payload : {};
      const rawItems = Array.isArray(payload.items)
        ? payload.items
        : [payload.product || payload.sourceProduct || payload.item || payload].filter((item) => item && typeof item === 'object');
      if (!rawItems.length) throw new Error('缺少货源商品数据');
      const nativeCaptureItems = rawItems.filter((item) => item && item.captureV2 && item.captureV2.provenanceMode === 'native_v2');
      if (nativeCaptureItems.length && nativeCaptureItems.length !== rawItems.length) {
        throw new Error('不能在同一次请求中混合来源采集 V2 与旧版数据');
      }
      if (nativeCaptureItems.length) {
        const submitter = getSourceCaptureSubmitter();
        const submitted = [];
        const handoffs = [];
        for (const sourceItem of nativeCaptureItems) {
          const outcome = await submitter.submit(sourceItem.captureV2);
          if (outcome.state === 'legacy_compatible') {
            if (submitted.length) {
              throw new Error('来源采集策略在批次执行期间发生变化，请检查已写入记录后重试');
            }
            break;
          }
          if (outcome.state !== 'submitted') throw new Error('来源采集 V2 返回未知状态');
          submitted.push(true);
          const sourceProductId = sourceItem.captureV2 && sourceItem.captureV2.sourceIdentity
            ? sourceItem.captureV2.sourceIdentity.productId
            : null;
          const handoff = createSourceWorkflowHandoff(
            outcome.data,
            sourceProductId,
            sourceItem.captureV2 && sourceItem.captureV2.platform,
          );
          if (handoff) handoffs.push(handoff);
        }
        if (submitted.length === nativeCaptureItems.length) {
          const persistedHandoffs = await persistSourceWorkflowHandoffs(handoffs);
          const handoff = persistedHandoffs.length ? persistedHandoffs[persistedHandoffs.length - 1] : null;
          notifyErpCollectCompleted(submitted.length, 0);
          sendResponse({
            ok: true,
            data: { code: 1, data: { saved: submitted.length } },
            saved: submitted.length,
            errorCount: 0,
            handoff,
            captureVersion: 'source-product-capture-v2',
          });
          return;
        }
      }
      const items = rawItems.map(normalizeSourceProductForErpCollect);
      const legacyPayload = { items: items };
      const deviceCollect = globalThis.SS_ERP_EXTENSION_DEVICE_COLLECT;
      const deviceStatus = deviceCollect && typeof deviceCollect.status === 'function'
        ? await deviceCollect.status()
        : { ok: false, state: 'unpaired', legacyFallbackAllowed: true };
      let data;
      if (deviceStatus.ok === true) {
        const deviceResult = await deviceCollect.submit(legacyPayload);
        if (!deviceResult || deviceResult.ok !== true) {
          throw Object.assign(
            new Error(deviceResult && deviceResult.error || '设备来源采集失败'),
            { errorCode: deviceResult && deviceResult.errorCode },
          );
        }
        data = deviceResult.body;
      } else if (deviceStatus.legacyFallbackAllowed !== true) {
        throw Object.assign(
          new Error(deviceStatus.error || '设备来源采集授权不可用'),
          { errorCode: deviceStatus.errorCode },
        );
      } else {
        data = await self.SS_ERP_CLIENT.submitCollect(legacyPayload);
      }
      if (!data || data.code !== 1) {
        throw new Error((data && data.msg) || 'ERP 采集失败');
      }
      const saved = Number(data.data && data.data.saved) || items.length;
      const errors = data.data && Array.isArray(data.data.errors) ? data.data.errors : [];
      notifyErpCollectCompleted(saved, errors.length);
      sendResponse({ ok: true, data, saved, errorCount: errors.length });
    }).catch((error) => {
      sendResponse({ ok: false, error: error && error.message ? error.message : String(error) });
    });
    return true;
  }

  if (message.type === 'ss-erp:source-batch-collect-enqueue'
    || message.type === 'ss-erp:source-batch-collect-status'
    || message.type === 'ss-erp:source-batch-collect-action') {
    Promise.resolve().then(async () => {
      const queue = getSourceBatchCollectQueue();
      if (!queue) throw new Error('批量采集队列模块未加载');
      const payload = message.payload && typeof message.payload === 'object' ? message.payload : {};
      if (message.type === 'ss-erp:source-batch-collect-status') {
        sendResponse({ ok: true, data: await queue.getSnapshot() });
        return;
      }
      if (message.type === 'ss-erp:source-batch-collect-action') {
        const act = String(payload.action || '').trim();
        const snap = await queue.action(act);
        if (act === 'resume') void queue.drain();
        sendResponse({ ok: true, data: snap });
        return;
      }
      const rawInput = Array.isArray(payload.items) ? payload.items : String(payload.text || '');
      const snap = await queue.enqueue(rawInput);
      if (!snap.added && snap.counts && snap.counts.queued === 0) {
        throw new Error('未识别到有效的 1688 商品链接或商品号（请粘贴 detail.1688.com/offer/xxx.html）');
      }
      void queue.drain();
      sendResponse({ ok: true, data: snap });
    }).catch((error) => {
      sendResponse({ ok: false, error: error && error.message ? error.message : String(error) });
    });
    return true;
  }

  if (message.type === 'ss-erp:source-quote-save') {
    enqueueLocalStateWrite(() => Promise.resolve().then(async () => {
      const payload = message.payload && typeof message.payload === 'object' ? message.payload : {};
      const result = await chrome.storage.local.get([SS_ERP_SOURCE_QUOTES_KEY, SS_ERP_SOURCE_CANDIDATE_CONTEXT_KEY]);
      const context = payload.ozon || payload.ozonProduct ? null : getFreshSourceCandidateContext(result);
      const existingQuotes = Array.isArray(result[SS_ERP_SOURCE_QUOTES_KEY]) ? result[SS_ERP_SOURCE_QUOTES_KEY] : [];
      const quoteProbe = normalizeSourceQuoteFromPayload(payload, context, null);
      const existingQuote = existingQuotes.find((item) => item && item.key === quoteProbe.key) || null;
      const quote = normalizeSourceQuoteFromPayload(payload, context, existingQuote);
      const store = getSourceQuoteStore();
      const quotes = store.upsertQuote(existingQuotes, quote);
      await chrome.storage.local.set({
        [SS_ERP_SOURCE_QUOTES_KEY]: quotes,
        [SS_ERP_SOURCE_QUOTE_PENDING_KEY]: quote,
      });
      if (!payload.suppressOzonApply) {
        void notifyOzonTabToApplySourceQuote(quote).catch(() => {});
      }
      sendResponse({
        ok: true,
        quote,
        quoteCount: quotes.length,
        ozonUrl: quote.ozon && quote.ozon.url || '',
      });
    })).catch((error) => {
      sendResponse({ ok: false, error: error && error.message ? error.message : String(error) });
    });
    return true;
  }

  if (message.type === 'ss-erp:source-quote-pending-get') {
    chrome.storage.local.get([SS_ERP_SOURCE_QUOTE_PENDING_KEY]).then((result) => {
      const store = getSourceQuoteStore();
      const quote = result[SS_ERP_SOURCE_QUOTE_PENDING_KEY] || null;
      const payload = message.payload && typeof message.payload === 'object' ? message.payload : {};
      const ozon = payload.ozon || payload.product || payload.productId || '';
      const matched = quote && (!ozon || store.quoteMatchesOzon(quote, ozon)) ? quote : null;
      sendResponse({ ok: true, quote: matched });
    }).catch((error) => {
      sendResponse({ ok: false, error: error && error.message ? error.message : String(error) });
    });
    return true;
  }

  if (message.type === 'ss-erp:source-quote-pending-clear') {
    chrome.storage.local.get([SS_ERP_SOURCE_QUOTE_PENDING_KEY]).then((result) => {
      const payload = message.payload && typeof message.payload === 'object' ? message.payload : {};
      const pending = result[SS_ERP_SOURCE_QUOTE_PENDING_KEY] || null;
      const requestedKey = toText(payload.key || message.key).trim();
      if (!pending || (requestedKey && pending.key !== requestedKey)) {
        sendResponse({ ok: true, cleared: false });
        return null;
      }
      return chrome.storage.local.remove([SS_ERP_SOURCE_QUOTE_PENDING_KEY]).then(() => {
        sendResponse({ ok: true, cleared: true });
      });
    }).catch((error) => {
      sendResponse({ ok: false, error: error && error.message ? error.message : String(error) });
    });
    return true;
  }

  if (message.type === 'ss-erp:source-quote-list') {
    chrome.storage.local.get([SS_ERP_SOURCE_QUOTES_KEY]).then((result) => {
      const store = getSourceQuoteStore();
      const quotes = Array.isArray(result[SS_ERP_SOURCE_QUOTES_KEY]) ? result[SS_ERP_SOURCE_QUOTES_KEY] : [];
      const ozon = message.ozon || message.productId || '';
      const filtered = ozon ? store.listQuotesForOzon(quotes, ozon) : quotes;
      sendResponse({
        ok: true,
        count: filtered.length,
        quotes: filtered,
      });
    }).catch((error) => {
      sendResponse({ ok: false, error: error && error.message ? error.message : String(error) });
    });
    return true;
  }

  if (message.type === 'ss-erp:source-quote-export') {
    chrome.storage.local.get([SS_ERP_SOURCE_QUOTES_KEY]).then((result) => {
      const store = getSourceQuoteStore();
      const quotes = Array.isArray(result[SS_ERP_SOURCE_QUOTES_KEY]) ? result[SS_ERP_SOURCE_QUOTES_KEY] : [];
      sendResponse({
        ok: true,
        format: 'csv',
        filename: 'ss-erp-source-quotes.csv',
        mimeType: 'text/csv;charset=utf-8',
        content: store.exportQuotesAsCsv(quotes),
        count: quotes.length,
      });
    }).catch((error) => {
      sendResponse({ ok: false, error: error && error.message ? error.message : String(error) });
    });
    return true;
  }

  if (message.type === 'ss-erp:source-candidate-upsert') {
    enqueueLocalStateWrite(() => chrome.storage.local.get([SS_ERP_SOURCE_CANDIDATES_KEY, SS_ERP_SOURCE_CANDIDATE_CONTEXT_KEY]).then((result) => {
      const store = globalThis.SS_ERP_SOURCE_CANDIDATE_STORE;
      if (!store || typeof store.upsertCandidateSet !== 'function') {
        throw new Error('source candidate store 未加载');
      }
      const payload = message.payload && typeof message.payload === 'object' ? message.payload : {};
      const context = payload.ozon ? null : getFreshSourceCandidateContext(result);
      const ozon = payload.ozon || (context && context.ozon);
      if (!ozon) {
        sendResponse({ ok: false, error: '没有最近的 Ozon 商品上下文' });
        return null;
      }
      const existing = Array.isArray(result[SS_ERP_SOURCE_CANDIDATES_KEY]) ? result[SS_ERP_SOURCE_CANDIDATES_KEY] : [];
      const nextSets = store.upsertCandidateSet(existing, ozon, payload.sourceProduct || {}, {
        now: payload.now || new Date().toISOString(),
      });
      const normalizedOzon = store.normalizeOzonProduct(ozon);
      const candidateSet = nextSets.find((item) => item && item.key === normalizedOzon.key) || null;
      return chrome.storage.local.set({ [SS_ERP_SOURCE_CANDIDATES_KEY]: nextSets }).then(() => {
        sendResponse({
          ok: true,
          count: nextSets.length,
          candidateCount: candidateSet && Array.isArray(candidateSet.candidates) ? candidateSet.candidates.length : 0,
          candidateSet,
        });
      });
    })).catch((error) => {
      sendResponse({ ok: false, error: error && error.message ? error.message : String(error) });
    });
    return true;
  }

  if (message.type === 'ss-erp:source-candidate-list') {
    chrome.storage.local.get([SS_ERP_SOURCE_CANDIDATES_KEY]).then((result) => {
      const store = globalThis.SS_ERP_SOURCE_CANDIDATE_STORE;
      const sets = Array.isArray(result[SS_ERP_SOURCE_CANDIDATES_KEY]) ? result[SS_ERP_SOURCE_CANDIDATES_KEY] : [];
      const ozon = message.ozon || message.productId || '';
      const filtered = ozon && store && typeof store.listCandidatesForOzon === 'function'
        ? store.listCandidatesForOzon(sets, ozon)
        : sets;
      sendResponse({
        ok: true,
        count: filtered.length,
        sets: filtered,
      });
    }).catch((error) => {
      sendResponse({ ok: false, error: error && error.message ? error.message : String(error) });
    });
    return true;
  }

  if (message.type === 'ss-erp:image-search-open-from-ozon') {
    Promise.resolve().then(async () => {
      const payload = message.payload && typeof message.payload === 'object' ? message.payload : {};
      const jobs = await openImageSearchTabsFromOzon(payload);
      sendResponse({
        ok: true,
        count: jobs.length,
        jobs,
      });
    }).catch((error) => {
      sendResponse({ ok: false, error: error && error.message ? error.message : String(error) });
    });
    return true;
  }

  if (message.type === 'ss-erp:image-search-create') {
    enqueueImageSearchJob(() => chrome.storage.local.get([SS_ERP_IMAGE_SEARCH_JOBS_KEY]).then((result) => {
      const helper = globalThis.SS_ERP_IMAGE_SEARCH_JOB;
      if (!helper || typeof helper.createImageSearchJob !== 'function') {
        throw new Error('image search job helper 未加载');
      }
      const payload = message.payload && typeof message.payload === 'object' ? message.payload : {};
      const existingJobs = result[SS_ERP_IMAGE_SEARCH_JOBS_KEY] && typeof result[SS_ERP_IMAGE_SEARCH_JOBS_KEY] === 'object'
        ? result[SS_ERP_IMAGE_SEARCH_JOBS_KEY]
        : {};
      const created = helper.createImageSearchJob(existingJobs, Object.assign({}, payload, {
        platform: payload.platform || '1688',
      }));
      return chrome.storage.local.set({ [SS_ERP_IMAGE_SEARCH_JOBS_KEY]: created.jobs }).then(() => {
        sendResponse({
          ok: true,
          token: created.token,
          url: created.url,
          platform: payload.platform || '1688',
        });
      });
    })).catch((error) => {
      sendResponse({ ok: false, error: error && error.message ? error.message : String(error) });
    });
    return true;
  }

  if (message.type === 'ozon-calc:product-pool-export') {
    chrome.storage.local.get([OZON_CALC_PRODUCT_POOL_KEY]).then((result) => {
      const store = globalThis.OZON_CALC_PRODUCT_POOL_STORE;
      if (!store || typeof store.exportProductsAsJson !== 'function' || typeof store.exportProductsAsCsv !== 'function') {
        throw new Error('product pool store 未加载');
      }
      const products = Array.isArray(result[OZON_CALC_PRODUCT_POOL_KEY]) ? result[OZON_CALC_PRODUCT_POOL_KEY] : [];
      const format = String(message.format || 'json').toLowerCase() === 'csv' ? 'csv' : 'json';
      const content = format === 'csv'
        ? store.exportProductsAsCsv(products)
        : store.exportProductsAsJson(products);
      sendResponse({
        ok: true,
        format,
        filename: 'ozon-calc-ozon-product-pool.' + format,
        mimeType: format === 'csv' ? 'text/csv;charset=utf-8' : 'application/json;charset=utf-8',
        content,
        count: products.length,
      });
    }).catch((error) => {
      sendResponse({ ok: false, error: error && error.message ? error.message : String(error) });
    });
    return true;
  }

  if (message.type === 'ozon-calc:visible-snapshot-save') {
    enqueueLocalStateWrite(() => chrome.storage.local.get([OZON_CALC_VISIBLE_SNAPSHOTS_KEY]).then((result) => {
      const existing = Array.isArray(result[OZON_CALC_VISIBLE_SNAPSHOTS_KEY]) ? result[OZON_CALC_VISIBLE_SNAPSHOTS_KEY] : [];
      const snapshot = normalizeVisibleSnapshot(message.payload || {});
      const snapshots = existing.concat([snapshot]).slice(-OZON_CALC_VISIBLE_SNAPSHOT_LIMIT);
      return chrome.storage.local.set({ [OZON_CALC_VISIBLE_SNAPSHOTS_KEY]: snapshots }).then(() => {
        sendResponse({
          ok: true,
          count: snapshots.length,
          snapshot,
        });
      });
    })).catch((error) => {
      sendResponse({ ok: false, error: error && error.message ? error.message : String(error) });
    });
    return true;
  }

  if (message.type === 'ozon-calc:visible-snapshot-list') {
    chrome.storage.local.get([OZON_CALC_VISIBLE_SNAPSHOTS_KEY]).then((result) => {
      const snapshots = Array.isArray(result[OZON_CALC_VISIBLE_SNAPSHOTS_KEY]) ? result[OZON_CALC_VISIBLE_SNAPSHOTS_KEY] : [];
      sendResponse({
        ok: true,
        count: snapshots.length,
        snapshots,
      });
    }).catch((error) => {
      sendResponse({ ok: false, error: error && error.message ? error.message : String(error) });
    });
    return true;
  }

  if (message.type === 'ozon-calc:visible-snapshot-export') {
    chrome.storage.local.get([OZON_CALC_VISIBLE_SNAPSHOTS_KEY]).then((result) => {
      const snapshots = Array.isArray(result[OZON_CALC_VISIBLE_SNAPSHOTS_KEY]) ? result[OZON_CALC_VISIBLE_SNAPSHOTS_KEY] : [];
      const format = String(message.format || 'json').toLowerCase() === 'csv' ? 'csv' : 'json';
      sendResponse({
        ok: true,
        format,
        filename: 'ozon-calc-visible-page-snapshots.' + format,
        mimeType: format === 'csv' ? 'text/csv;charset=utf-8' : 'application/json;charset=utf-8',
        content: format === 'csv' ? exportVisibleSnapshotsAsCsv(snapshots) : exportVisibleSnapshotsAsJson(snapshots),
        count: snapshots.length,
      });
    }).catch((error) => {
      sendResponse({ ok: false, error: error && error.message ? error.message : String(error) });
    });
    return true;
  }

  if (message.type === 'ozon-calc:seller-products-export') {
    chrome.storage.local.get([OZON_CALC_CAPTURE_ENTRIES_KEY]).then((result) => {
      const store = globalThis.OZON_CALC_CAPTURE_STORE;
      const exporter = globalThis.OZON_CALC_SELLER_PRODUCTS_EXPORT;
      if (!store || typeof store.buildHarPayload !== 'function') {
        throw new Error('capture store 未加载');
      }
      if (!exporter || typeof exporter.extractSellerProductsFromEntries !== 'function') {
        throw new Error('seller products exporter 未加载');
      }
      const entries = Array.isArray(result[OZON_CALC_CAPTURE_ENTRIES_KEY]) ? result[OZON_CALC_CAPTURE_ENTRIES_KEY] : [];
      const sellerProductsHar = store.buildHarPayload(entries, 'seller-products');
      const products = exporter.extractSellerProductsFromEntries(sellerProductsHar.log.entries);
      const format = String(message.format || 'json').toLowerCase() === 'csv' ? 'csv' : 'json';
      const content = format === 'csv'
        ? exporter.exportSellerProductsAsCsv(products)
        : exporter.exportSellerProductsAsJson(products);
      sendResponse({
        ok: true,
        format,
        filename: 'ozon-calc-seller-products.' + format,
        mimeType: format === 'csv' ? 'text/csv;charset=utf-8' : 'application/json;charset=utf-8',
        content,
        count: products.length,
      });
    }).catch((error) => {
      sendResponse({ ok: false, error: error && error.message ? error.message : String(error) });
    });
    return true;
  }

  if (message.type === 'ozon-calc:official-freight-export') {
    chrome.storage.local.get([OZON_CALC_CAPTURE_ENTRIES_KEY]).then((result) => {
      const store = globalThis.OZON_CALC_CAPTURE_STORE;
      const exporter = globalThis.OZON_CALC_OFFICIAL_FREIGHT_EXPORT;
      if (!store || typeof store.buildHarPayload !== 'function') {
        throw new Error('capture store 未加载');
      }
      if (!exporter || typeof exporter.extractOfficialFreightSamplesFromEntries !== 'function') {
        throw new Error('official freight exporter 未加载');
      }
      const entries = Array.isArray(result[OZON_CALC_CAPTURE_ENTRIES_KEY]) ? result[OZON_CALC_CAPTURE_ENTRIES_KEY] : [];
      const officialHar = store.buildHarPayload(entries, 'official');
      const samples = exporter.extractOfficialFreightSamplesFromEntries(officialHar.log.entries);
      const format = String(message.format || 'json').toLowerCase() === 'csv' ? 'csv' : 'json';
      const content = format === 'csv'
        ? exporter.exportOfficialFreightAsCsv(samples)
        : exporter.exportOfficialFreightAsJson(samples);
      sendResponse({
        ok: true,
        format,
        filename: 'ozon-calc-official-freight-samples.' + format,
        mimeType: format === 'csv' ? 'text/csv;charset=utf-8' : 'application/json;charset=utf-8',
        content,
        count: samples.length,
      });
    }).catch((error) => {
      sendResponse({ ok: false, error: error && error.message ? error.message : String(error) });
    });
    return true;
  }

  if (message.type === 'ozon-calc:seller-logistics-export') {
    chrome.storage.local.get([OZON_CALC_CAPTURE_ENTRIES_KEY]).then((result) => {
      const store = globalThis.OZON_CALC_CAPTURE_STORE;
      const exporter = globalThis.OZON_CALC_SELLER_LOGISTICS_EXPORT;
      if (!store || typeof store.buildHarPayload !== 'function') {
        throw new Error('capture store 未加载');
      }
      if (!exporter || typeof exporter.extractSellerLogisticsTemplatesFromEntries !== 'function') {
        throw new Error('seller logistics exporter 未加载');
      }
      const entries = Array.isArray(result[OZON_CALC_CAPTURE_ENTRIES_KEY]) ? result[OZON_CALC_CAPTURE_ENTRIES_KEY] : [];
      const sellerHar = store.buildHarPayload(entries, 'seller');
      const templates = exporter.extractSellerLogisticsTemplatesFromEntries(sellerHar.log.entries);
      const format = String(message.format || 'json').toLowerCase() === 'csv' ? 'csv' : 'json';
      const content = format === 'csv'
        ? exporter.exportSellerLogisticsAsCsv(templates)
        : exporter.exportSellerLogisticsAsJson(templates);
      sendResponse({
        ok: true,
        format,
        filename: 'ozon-calc-seller-logistics-templates.' + format,
        mimeType: format === 'csv' ? 'text/csv;charset=utf-8' : 'application/json;charset=utf-8',
        content,
        count: templates.length,
      });
    }).catch((error) => {
      sendResponse({ ok: false, error: error && error.message ? error.message : String(error) });
    });
    return true;
  }

  if (message.type === 'ozon-calc:erp-package-export') {
    chrome.storage.local.get([OZON_CALC_PRODUCT_POOL_KEY, OZON_CALC_CAPTURE_ENTRIES_KEY, OZON_CALC_VISIBLE_SNAPSHOTS_KEY]).then((result) => {
      const built = buildCurrentErpPackageContent(result);
      sendResponse({
        ok: true,
        format: 'json',
        filename: 'ozon-calc-erp-package.json',
        mimeType: 'application/json;charset=utf-8',
        content: built.content,
        count: built.parsed.counts || {},
      });
    }).catch((error) => {
      sendResponse({ ok: false, error: error && error.message ? error.message : String(error) });
    });
    return true;
  }

	  if (message.type === 'ozon-calc:erp-package-summary') {
	    chrome.storage.local.get([OZON_CALC_PRODUCT_POOL_KEY, OZON_CALC_CAPTURE_ENTRIES_KEY, OZON_CALC_VISIBLE_SNAPSHOTS_KEY, OZON_CALC_ERP_ENDPOINT_KEY, OZON_CALC_ERP_TOKEN_KEY, OZON_CALC_ERP_PUSH_HISTORY_KEY]).then((result) => {
	      const built = buildCurrentErpPackageContent(result);
	      const counts = built.parsed.counts || {};
	      const diagnostics = buildErpPackageSummaryDiagnostics(counts);
	      const history = Array.isArray(result[OZON_CALC_ERP_PUSH_HISTORY_KEY]) ? result[OZON_CALC_ERP_PUSH_HISTORY_KEY] : [];
	      const endpoint = normalizeEndpoint(result[OZON_CALC_ERP_ENDPOINT_KEY]);
	      sendResponse({
	        ok: true,
	        ready: Boolean(endpoint) && diagnostics.totalCount > 0,
	        endpointConfigured: Boolean(endpoint),
	        hasToken: Boolean(toText(result[OZON_CALC_ERP_TOKEN_KEY]).trim()),
	        counts,
	        totalCount: diagnostics.totalCount,
	        sectionStatus: diagnostics.sectionStatus,
	        missingSections: diagnostics.missingSections,
	        warnings: diagnostics.warnings,
	        lastPush: history.length ? history[history.length - 1] : null,
	      });
    }).catch((error) => {
      sendResponse({ ok: false, error: error && error.message ? error.message : String(error) });
    });
    return true;
  }

  if (message.type === 'ozon-calc:erp-package-push') {
    chrome.storage.local.get([OZON_CALC_PRODUCT_POOL_KEY, OZON_CALC_CAPTURE_ENTRIES_KEY, OZON_CALC_VISIBLE_SNAPSHOTS_KEY, OZON_CALC_ERP_ENDPOINT_KEY, OZON_CALC_ERP_TOKEN_KEY, OZON_CALC_ERP_PUSH_HISTORY_KEY]).then((result) => {
      const endpoint = normalizeEndpoint(result[OZON_CALC_ERP_ENDPOINT_KEY]);
      if (!endpoint) throw new Error('请先在插件弹窗配置 ERP 导入地址');
      const built = buildCurrentErpPackageContent(result);
      const token = toText(result[OZON_CALC_ERP_TOKEN_KEY]).trim();
      const headers = {
        'content-type': 'application/json;charset=utf-8',
      };
      if (token) headers.authorization = 'Bearer ' + token;
      return fetch(endpoint, {
        method: 'POST',
        headers,
        body: built.content,
      }).then((response) => {
        return response.text().then((text) => {
          if (!response.ok) {
            const errorMessage = 'ERP 返回 HTTP ' + response.status + ': ' + text.slice(0, 300);
            return appendErpPushHistory(result, {
              pushedAt: new Date().toISOString(),
              ok: false,
              endpoint,
              hasToken: Boolean(token),
              status: response.status,
              counts: built.parsed.counts || {},
              error: errorMessage,
              responseText: text,
            }).then((historyItem) => {
              sendResponse({ ok: false, error: errorMessage, historyItem });
            });
          }
          return appendErpPushHistory(result, {
            pushedAt: new Date().toISOString(),
            ok: true,
            endpoint,
            hasToken: Boolean(token),
            status: response.status,
            counts: built.parsed.counts || {},
            responseText: text,
          }).then((historyItem) => {
            sendResponse({
              ok: true,
              endpoint,
              status: response.status,
              responseText: text.slice(0, 1000),
              count: built.parsed.counts || {},
              historyItem,
            });
          });
        });
      });
    }).catch((error) => {
      sendResponse({ ok: false, error: error && error.message ? error.message : String(error) });
    });
    return true;
  }

  if (message.type === 'ozon-calculator:status') {
    chrome.storage.local.get([OZON_CALC_CAPTURE_ENTRIES_KEY, OZON_CALC_CONFIG_SNAPSHOT_KEY, OZON_CALC_CONFIG_UPDATED_AT_KEY, OZON_OFFICIAL_SNAPSHOT_KEY, OZON_COMMISSION_SNAPSHOT_KEY, globalThis.OZON_CALC_COMMISSION_SYNC.STATE_KEY, OZON_FX_SNAPSHOT_KEY, OZON_LOGISTICS_CALCULATOR_STATE_KEY]).then((result) => {
      const entries = Array.isArray(result[OZON_CALC_CAPTURE_ENTRIES_KEY]) ? result[OZON_CALC_CAPTURE_ENTRIES_KEY] : [];
      const logisticsState = isLogisticsDistributionFeatureEnabled()
        ? result[OZON_LOGISTICS_CALCULATOR_STATE_KEY] || null
        : null;
      const snapshot = logisticsState ? logisticsState.snapshot || null : result[OZON_CALC_CONFIG_SNAPSHOT_KEY] || null;
      const officialSnapshot = logisticsState ? logisticsState.officialSnapshot || null : result[OZON_OFFICIAL_SNAPSHOT_KEY] || null;
      const commissionSnapshot = result[OZON_COMMISSION_SNAPSHOT_KEY] || null;
      const fxSnapshot = result[OZON_FX_SNAPSHOT_KEY] || null;
      sendResponse({
        ok: true,
        counts: buildCaptureCounts(entries),
        latestCapturedAt: latestCapturedAt(entries),
        configUpdatedAt: toText(logisticsState && logisticsState.updatedAt || result[OZON_CALC_CONFIG_UPDATED_AT_KEY]),
        selectedServiceCount: snapshot && snapshot.userConfig && Array.isArray(snapshot.userConfig.selectedServiceIds)
          ? snapshot.userConfig.selectedServiceIds.length
          : 0,
        officialSampleCount: officialSnapshot && Array.isArray(officialSnapshot.samples)
          ? officialSnapshot.samples.length
          : officialSnapshot && Array.isArray(officialSnapshot.tariffs) ? officialSnapshot.tariffs.length : 0,
        officialUpdatedAt: toText(logisticsState && logisticsState.updatedAt || officialSnapshot && officialSnapshot.metadata && officialSnapshot.metadata.syncedAt),
        commissionRuleCount: commissionSnapshot && Array.isArray(commissionSnapshot.rules) ? commissionSnapshot.rules.length : 0,
        commissionUpdatedAt: commissionSnapshot ? toText(commissionSnapshot.fetchedAt) : '',
        fxCurrencyCount: fxSnapshot && fxSnapshot.cnyPerCurrency ? Object.keys(fxSnapshot.cnyPerCurrency).length : 0,
        fxUpdatedAt: fxSnapshot ? toText(fxSnapshot.fetchedAt) : '',
        commissionSnapshot,
        commissionSyncState: result[globalThis.OZON_CALC_COMMISSION_SYNC.STATE_KEY] || null,
        fxSnapshot,
        logisticsState,
        snapshot,
      });
    }).catch((error) => {
      sendResponse({ ok: false, error: error && error.message ? error.message : String(error) });
    });
    return true;
  }

  if (message.type === 'ozon-calculator:build-config-from-captured-seller') {
    chrome.storage.local.get([OZON_CALC_CAPTURE_ENTRIES_KEY, OZON_CALC_CONFIG_SNAPSHOT_KEY, OZON_LOGISTICS_CALCULATOR_STATE_KEY]).then(async (result) => {
      const store = globalThis.OZON_CALC_CAPTURE_STORE;
      if (!store || typeof store.buildHarPayload !== 'function') {
        throw new Error('后台物流数据存储未加载');
      }
      const entries = Array.isArray(result[OZON_CALC_CAPTURE_ENTRIES_KEY]) ? result[OZON_CALC_CAPTURE_ENTRIES_KEY] : [];
      const sellerHar = store.buildHarPayload(entries, 'seller');
      const snapshot = buildConfigSnapshotFromSellerHar(
        sellerHar,
        message.selectedServiceIds,
        isLogisticsDistributionFeatureEnabled() && result[OZON_LOGISTICS_CALCULATOR_STATE_KEY] && result[OZON_LOGISTICS_CALCULATOR_STATE_KEY].snapshot
          || result[OZON_CALC_CONFIG_SNAPSHOT_KEY] || null
      );
      const persisted = await persistManualCalculatorData({ snapshot, source: 'extension-settings' });
      if (persisted.state === 'scope_required') {
        sendResponse({
          ok: false,
          errorCode: 'scope_required',
          error: '请先绑定物流规则范围后再同步 Seller 数据',
        });
        return;
      }
      sendResponse({
        ok: true,
        snapshot: persisted.snapshot || snapshot,
        mode: persisted.mode,
        state: persisted.state,
        serviceCount: snapshot.catalogSnapshot.services.length,
        selectedServiceCount: snapshot.userConfig.selectedServiceIds.length,
      });
    }).catch((error) => {
      sendResponse({ ok: false, error: error && error.message ? error.message : String(error) });
    });
    return true;
  }

  if (message.type === 'ozon-calculator:sync-captured-seller-official') {
    chrome.storage.local.get([OZON_CALC_CAPTURE_ENTRIES_KEY, OZON_CALC_CONFIG_SNAPSHOT_KEY, OZON_LOGISTICS_CALCULATOR_STATE_KEY]).then(async (result) => {
      const store = globalThis.OZON_CALC_CAPTURE_STORE;
      if (!store || typeof store.buildHarPayload !== 'function') {
        throw new Error('后台物流数据存储未加载');
      }
      const entries = Array.isArray(result[OZON_CALC_CAPTURE_ENTRIES_KEY]) ? result[OZON_CALC_CAPTURE_ENTRIES_KEY] : [];
      const sellerHar = store.buildHarPayload(entries, 'seller');
      const officialHar = store.buildHarPayload(entries, 'official');
      const snapshot = buildConfigSnapshotFromSellerHar(
        sellerHar,
        message.selectedServiceIds,
        isLogisticsDistributionFeatureEnabled() && result[OZON_LOGISTICS_CALCULATOR_STATE_KEY] && result[OZON_LOGISTICS_CALCULATOR_STATE_KEY].snapshot
          || result[OZON_CALC_CONFIG_SNAPSHOT_KEY] || null
      );
      let officialSnapshot = null;
      let officialError = '';
      try {
        officialSnapshot = buildOfficialSnapshotFromHar(officialHar);
      } catch (error) {
        officialError = error && error.message ? error.message : String(error);
      }
      const persisted = await persistManualCalculatorData({
        snapshot,
        officialSnapshot,
        source: 'extension-settings',
      });
      if (persisted.state === 'scope_required') {
        sendResponse({
          ok: false,
          errorCode: 'scope_required',
          error: '请先绑定物流规则范围后再同步 Seller 与 Official 数据',
        });
        return;
      }
      sendResponse({
        ok: true,
        snapshot: persisted.snapshot || snapshot,
        officialSnapshot: persisted.officialSnapshot || officialSnapshot,
        officialError,
        mode: persisted.mode,
        state: persisted.state,
        sellerEntryCount: sellerHar.log.entries.length,
        officialEntryCount: officialHar.log.entries.length,
        serviceCount: snapshot.catalogSnapshot.services.length,
        selectedServiceCount: snapshot.userConfig.selectedServiceIds.length,
        officialSampleCount: officialSnapshot && Array.isArray(officialSnapshot.tariffs) ? officialSnapshot.tariffs.length : 0,
      });
    }).catch((error) => {
      sendResponse({ ok: false, error: error && error.message ? error.message : String(error) });
    });
    return true;
  }

  if (message.type === 'ozon-calculator:sync-captured-official') {
    chrome.storage.local.get([OZON_CALC_CAPTURE_ENTRIES_KEY]).then(async (result) => {
      const store = globalThis.OZON_CALC_CAPTURE_STORE;
      if (!store || typeof store.buildHarPayload !== 'function') {
        throw new Error('后台物流数据存储未加载');
      }
      const entries = Array.isArray(result[OZON_CALC_CAPTURE_ENTRIES_KEY]) ? result[OZON_CALC_CAPTURE_ENTRIES_KEY] : [];
      const officialHar = store.buildHarPayload(entries, 'official');
      const officialSnapshot = buildOfficialSnapshotFromHar(officialHar);
      const persisted = await persistManualCalculatorData({ officialSnapshot });
      if (persisted.state === 'scope_required') {
        sendResponse({
          ok: false,
          errorCode: 'scope_required',
          error: '请先绑定物流规则范围后再同步 Official 数据',
        });
        return;
      }
      sendResponse({
        ok: true,
        officialSnapshot: persisted.officialSnapshot || officialSnapshot,
        mode: persisted.mode,
        state: persisted.state,
        officialEntryCount: officialHar.log.entries.length,
        officialSampleCount: officialSnapshot.tariffs.length,
      });
    }).catch((error) => {
      sendResponse({ ok: false, error: error && error.message ? error.message : String(error) });
    });
    return true;
  }

  if (message.type === 'ozon-calculator:sync-commission-rates') {
    syncCommissionSnapshot(message.automatic === true).then(sendResponse).catch((error) => {
      sendResponse({ ok: false, error: error && error.message ? error.message : String(error) });
    });
    return true;
  }

  if (message.type === 'ozon-calculator:sync-fx-rates') {
    chrome.storage.local.get([OZON_CALC_CONFIG_SNAPSHOT_KEY]).then((result) => {
      const snapshot = result[OZON_CALC_CONFIG_SNAPSHOT_KEY] || {};
      const manualRubRate = snapshot && snapshot.formState ? Number(snapshot.formState.fxRate) || 0.08 : 0.08;
      return syncFxSnapshot(manualRubRate);
    }).then((snapshot) => {
      sendResponse({
        ok: true,
        snapshot,
        currencyCount: snapshot.cnyPerCurrency ? Object.keys(snapshot.cnyPerCurrency).length : 0,
      });
    }).catch((error) => {
      sendResponse({ ok: false, error: error && error.message ? error.message : String(error) });
    });
    return true;
  }

  if (message.type === 'ozon-calculator:update-fee-settings') {
    (async () => {
      const result = await chrome.storage.local.get([
        OZON_CALC_CONFIG_SNAPSHOT_KEY,
        OZON_LOGISTICS_CALCULATOR_STATE_KEY,
      ]);
      const schema = globalThis.OZON_CALC_SYNC_SCHEMA;
      if (!schema || typeof schema.mergeSnapshotFormState !== 'function') {
        throw new Error('同步配置结构未加载');
      }
      const calculatorState = isLogisticsDistributionFeatureEnabled()
        ? result[OZON_LOGISTICS_CALCULATOR_STATE_KEY]
        : null;
      const snapshot = schema.mergeSnapshotFormState(
        calculatorState && calculatorState.snapshot || result[OZON_CALC_CONFIG_SNAPSHOT_KEY] || {},
        message.formState || {}
      );
      if (calculatorState && calculatorState.scope) {
        const updated = await getLogisticsDistributionRuntime().updatePreferences({ snapshot });
        sendResponse({ ok: true, snapshot: updated.snapshot, mode: 'scoped_preferences' });
        return;
      }
      await chrome.storage.local.set({
        [OZON_CALC_CONFIG_SNAPSHOT_KEY]: snapshot,
        [OZON_CALC_CONFIG_UPDATED_AT_KEY]: new Date().toISOString(),
      });
      sendResponse({ ok: true, snapshot, mode: 'local_unscoped' });
    })().catch((error) => {
      sendResponse({ ok: false, error: error && error.message ? error.message : String(error) });
    });
    return true;
  }

  if (message.type === 'ozon-calculator:clear-captured-har') {
    chrome.storage.local.set({ [OZON_CALC_CAPTURE_ENTRIES_KEY]: [] }).then(() => {
      sendResponse({ ok: true });
    }).catch((error) => {
      sendResponse({ ok: false, error: error && error.message ? error.message : String(error) });
    });
    return true;
  }

  // ─── OZON CDN Cookie + Company ID 同步到指定店铺 ───
  if (message.type === 'ozon-calc:get-ozon-cdn-auth') {
    const shopId = message.payload && message.payload.shopId;
    if (!shopId) {
      sendResponse({ ok: false, error: '缺少 shopId，请先选择目标店铺' });
      return false;
    }
    readOzonCdnAuthForSync(shopId).then((result) => {
      sendResponse(result);
    }).catch((error) => {
      sendResponse({ ok: false, error: error && error.message ? error.message : String(error) });
    });
    return true;
  }

  if (message.type === 'ozon-calc:sync-ozon-cookie') {
    const shopId = message.payload && message.payload.shopId;
    if (!shopId) {
      sendResponse({ ok: false, error: '缺少 shopId，请先选择目标店铺' });
      return false;
    }
    syncOzonCookieToShopForSync(shopId, {
      companyId: message.payload && message.payload.companyId,
    }).then((result) => {
      sendResponse({ ok: true, msg: 'Cookie 已同步到该店铺', data: result.data });
    }).catch((error) => {
      sendResponse(publicOzonSyncError(error));
    });
    return true;
  }

  if (message.type === 'ozon-calc:sync-current-ozon-cookie') {
    const payload = message.payload && typeof message.payload === 'object'
      ? { ...message.payload }
      : {};
    if (isOzonPageRuntimeSender(sender)) payload.automatic = true;
    syncCurrentOzonCookieForSync(payload).then((result) => {
      sendResponse({
        ok: true,
        msg: 'Cookie 已同步到当前 Ozon 店铺',
        data: {
          ...(result.data && typeof result.data === 'object' ? result.data : {}),
          shopId: result.shopId,
          companyId: result.companyId,
          syncedAt: result.syncedAt,
        },
      });
    }).catch((error) => {
      sendResponse(publicOzonSyncError(error));
    });
    return true;
  }

  if (message.type === 'ozon-calc:auto-sync-maintenance') {
    enqueueOzonAutoSyncMaintenance(message.payload || {}).then((result) => {
      sendResponse(result);
    }).catch((error) => {
      sendResponse({ ok: false, error: error && error.message ? error.message : String(error) });
    });
    return true;
  }

  if (message.type === 'ozon-calc:auto-sync-status') {
    readOzonAutoSyncStatus().then((result) => {
      sendResponse(result);
    }).catch((error) => {
      sendResponse({ ok: false, error: error && error.message ? error.message : String(error) });
    });
    return true;
  }

  // ─── 仅同步 Company ID 到指定店铺 ───
  if (message.type === 'ozon-calc:sync-ozon-company-id') {
    const shopId = message.payload && message.payload.shopId;
    const companyId = normalizeOzonCompanyIdForSync(message.payload && message.payload.companyId);
    if (!shopId || !companyId) {
      sendResponse({ ok: false, error: '缺少 shopId 或 companyId' });
      return false;
    }
    rememberRuntimeOzonCompanyIdForSync(companyId);
    writeOzonCdnAuthForSync(shopId, { companyId: String(companyId) }).then((result) => {
      sendResponse({ ok: true, msg: 'Company ID 已同步', data: result.data });
    }).catch((error) => {
      sendResponse(publicOzonSyncError(error));
    });
    return true;
  }

  return false;
});

