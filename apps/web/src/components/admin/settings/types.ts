import type { ObjectStorageProvider } from 'shared/object-storage';

export interface SystemConfig {
  id: string;
  key: string;
  value: string;
  label: string | null;
  group: string;
  description: string | null;
  revision: number;
  updatedAt: string;
}

export function isMaskedSecretDisplay(value: string): boolean {
  return value === '***MASKED***' || /^.{4}\*{3}.{4}$/.test(value);
}

export function isSavedMaskedSecret(value: string, savedValue?: string): boolean {
  return Boolean(savedValue && value === savedValue && isMaskedSecretDisplay(savedValue));
}

export interface AiUsageSummary {
  requestCount: number;
  cacheHitCount: number;
  failureCount: number;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
}

export interface AiUsageDiagnostics {
  date: string;
  total: AiUsageSummary;
  byNamespace: Record<string, AiUsageSummary>;
}

export interface BackupStatus {
  available: boolean;
  message?: string;
  lastBackupAt?: string;
  lastLocalFile?: string;
  lastLocalPath?: string;
  lastLocalSize?: string;
  lastLocalSizeBytes?: number;
  remoteUploaded?: boolean;
  lastRemoteKey?: string;
  remoteSource?: string;
  remoteCleanupDeleted?: number;
  localDeleted?: number;
  warnings?: string[];
}

export type HumanChallengeProvider = 'disabled' | 'cloudflare-turnstile' | 'builtin-pow';
export type SmsProviderSelection = 'env' | 'console' | 'tencent' | 'aliyun';
export type AliyunSmsCredentialSource =
  | 'db_access_key'
  | 'sms_env_access_key'
  | 'mixed_access_key'
  | 'aliyun_env_access_key'
  | 'ecs_ram_role'
  | 'aliyun_default_chain';

export interface RuntimeSelections {
  runtimeMode: 'local' | 'cloud';
  humanChallenge: {
    savedProvider: HumanChallengeProvider;
    effectiveProvider: HumanChallengeProvider;
    source: 'env' | 'db' | 'mixed';
    configured: boolean;
    providerConfigValid: boolean;
    hostnameConfigValid?: boolean;
    overridden: boolean;
  };
  sms: {
    savedProvider: SmsProviderSelection;
    effectiveProvider: '' | 'console' | 'tencent' | 'aliyun';
    source: 'env' | 'db' | 'mixed';
    configured: boolean;
    overridden: boolean;
    credentialSource: AliyunSmsCredentialSource | null;
    warning: string | null;
  };
  uploadStorage: {
    savedBackend: 'env' | 'local' | 'oss' | 'ozon-cdn';
    savedProvider: ObjectStorageProvider;
    effectiveBackend: 'local' | 'oss' | 'ozon-cdn';
    effectiveProvider: ObjectStorageProvider | null;
    source: 'env' | 'db' | 'mixed';
    configured: boolean;
    overridden: boolean;
  };
}

export interface IntegrationStatusResponse {
  runtimeSelections: RuntimeSelections;
}

export type RuntimeSelectionsRequestState = 'loading' | 'ready' | 'error';
export type RuntimeState = 'loading' | 'active' | 'disabled' | 'not-ready' | 'invalid' | 'error';

export interface ConfigRefreshOptions {
  showInitialLoader?: boolean;
  savedDraftValues?: Record<string, string>;
  preserveEditing?: boolean;
}

export type SaveConfigsFn = (
  keys: string[],
  label: string,
  overrides?: Record<string, string>,
) => Promise<void>;

export const HUMAN_CHALLENGE_LABELS: Record<HumanChallengeProvider, string> = {
  disabled: '已关闭',
  'builtin-pow': '浏览器工作量证明',
  'cloudflare-turnstile': 'Cloudflare Turnstile',
};

export const SMS_PROVIDER_LABELS: Record<string, string> = {
  '': '未启用',
  env: '服务器环境',
  console: 'Console 测试',
  tencent: '腾讯云短信',
  aliyun: '阿里云短信',
};

export const ALIYUN_CREDENTIAL_SOURCE_LABELS: Record<AliyunSmsCredentialSource, string> = {
  db_access_key: '后台 AccessKey',
  sms_env_access_key: 'SMS_ALIYUN_* 环境凭证',
  mixed_access_key: '后台 + 环境 AccessKey',
  aliyun_env_access_key: '阿里云 SDK 环境凭证',
  ecs_ram_role: 'ECS RAM 角色',
  aliyun_default_chain: '阿里云 SDK 默认凭证链',
};

export const GROUP_LABELS: Record<string, string> = {
  feature: '功能开关',
  auth: '短信与人机验证',
  upload: '上传与对象存储',
  listing: '上架任务',
  sync: '自动同步',
  retention: '数据保留',
  backup: '备份策略',
  maintenance: '维护模式',
  version: '版本更新',
  randomize: '随机化（货号/尺寸/重量）',
  ai: 'AI 翻译与生成',
  general: '通用',
};

export const GROUP_ORDER = [
  'maintenance',
  'auth',
  'feature',
  'ai',
  'upload',
  'sync',
  'listing',
  'retention',
  'backup',
  'version',
  'randomize',
  'general',
];

export const VISIBLE_CONFIG_GROUPS = new Set(GROUP_ORDER);

export const HIDDEN_CONFIG_KEYS = new Set([
  'source_workflow_rollout_policy',
  'source_ozon_publisher_browser_one_click_stage',
  'source_ozon_publisher_collect_publish_stage',
  'source_ozon_publisher_extension_adapter_stage',
  'source_ozon_publisher_listing_batch_stage',
  'source_ozon_publisher_listing_import_by_sku_stage',
]);

export const REQUIRED_CONFIG_KEYS = [
  'sync_auto_orders_enabled',
  'sync_auto_orders_interval_minutes',
  'sync_auto_products_enabled',
  'sync_auto_products_interval_minutes',
  'upload_oss_provider',
  'ai_provider',
  'ai_image_provider',
  'feature_extension_hosted_ai',
  'feature_extension_byok_ai',
  'feature_extension_byok_ingest',
  'feature_extension_byok_publish',
  'extension_byok_admin_policy',
  'listing_task_refresh_interval_ms',
  'listing_task_refresh_batch_size',
  'listing_task_refresh_concurrency',
  'listing_task_refresh_lookback_hours',
  'listing_ozon_api_timeout_ms',
];

export function runtimeSourceLabel(source: 'env' | 'db' | 'mixed'): string {
  return source === 'db' ? '后台配置' : source === 'mixed' ? '后台 + 环境' : '环境变量';
}

export function resolveRuntimeState(
  requestState: RuntimeSelectionsRequestState,
  readiness: {
    configured: boolean | undefined;
    effectiveAvailable: boolean;
    providerConfigValid?: boolean;
    configurationValid?: boolean;
    disabled?: boolean;
  },
): RuntimeState {
  if (requestState === 'loading') return 'loading';
  if (requestState === 'error') return 'error';
  if (readiness.providerConfigValid === false || readiness.configurationValid === false) return 'invalid';
  if (readiness.disabled) return 'disabled';
  if (!readiness.configured || !readiness.effectiveAvailable) return 'not-ready';
  return 'active';
}

export function runtimeStateLabel(state: RuntimeState): string {
  if (state === 'active') return '已生效';
  if (state === 'disabled') return '已关闭';
  if (state === 'not-ready') return '未配置/未就绪';
  if (state === 'invalid') return '配置无效（失败关闭）';
  if (state === 'error') return '状态读取失败';
  return '状态读取中';
}

export function runtimeStateBadgeVariant(
  state: RuntimeState,
): 'success' | 'warning' | 'destructive' | 'secondary' {
  if (state === 'active') return 'success';
  if (state === 'not-ready') return 'warning';
  if (state === 'invalid' || state === 'error') return 'destructive';
  return 'secondary';
}

export const SETTINGS_REQUEST_TIMEOUT_MS = 15_000;
export const BACKUP_REQUEST_TIMEOUT_MS = 30 * 60 * 1000;

export function getResponseErrorCode(response: unknown): string | null {
  if (!response || typeof response !== 'object') return null;
  const errorCode = (response as { errorCode?: unknown }).errorCode;
  return typeof errorCode === 'string' ? errorCode : null;
}

export function withSettingsRequestTimeout<T>(
  request: Promise<T>,
  timeoutMs = SETTINGS_REQUEST_TIMEOUT_MS,
): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('settings request timed out')), timeoutMs);
    request.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

export function withAbortableSettingsRequest<T>(
  request: (signal: AbortSignal) => Promise<T>,
  timeoutMs = SETTINGS_REQUEST_TIMEOUT_MS,
): Promise<T> {
  const controller = new AbortController();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      controller.abort();
      reject(new Error('settings request timed out'));
    }, timeoutMs);
    request(controller.signal).then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}
