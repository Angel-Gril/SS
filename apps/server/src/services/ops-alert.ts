import { getConfig } from '../config/system-config-schema.js';

export type OpsAlertLevel = 'info' | 'warning' | 'error';

export interface OpsAlertEvent {
  key: string;
  level: OpsAlertLevel;
  title: string;
  detail: string;
}

export interface SendOpsAlertOptions {
  webhookUrlOverride?: string;
  fetchImpl?: typeof fetch;
  cooldownMs?: number;
  skipCooldown?: boolean;
}

export interface SendOpsAlertResult {
  sent: boolean;
  reason?: 'unconfigured' | 'invalid_url' | 'cooldown' | 'http_error' | 'network_error';
  status?: number;
  error?: string;
}

const DEFAULT_COOLDOWN_MS = 30 * 60 * 1000;
const lastSentByKey = new Map<string, number>();

const PRIVATE_HOST_RE = /^(?:localhost|127\.|10\.|192\.168\.|169\.254\.|0\.0\.0\.0|\[::1\]|172\.(?:1[6-9]|2\d|3[01])\.)/i;

export function isAllowedOpsAlertWebhookUrl(rawUrl: string): boolean {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed || trimmed.length > 2048) return false;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return false;
    if (!parsed.hostname || PRIVATE_HOST_RE.test(parsed.hostname)) return false;
    return true;
  } catch {
    return false;
  }
}

export function buildOpsAlertPayload(webhookUrl: string, event: OpsAlertEvent): Record<string, unknown> {
  const envTag = process.env.APP_URL || process.env.CORS_ORIGIN || process.env.NODE_ENV || 'ss-erp';
  const levelLabel = event.level === 'error' ? '严重告警' : event.level === 'warning' ? '警告' : '运维通知';
  const timestamp = new Date().toISOString();
  const plainText = `[SS ERP ${levelLabel}] ${event.title}\n来源: ${envTag}\n时间: ${timestamp}\n详情: ${event.detail}`;

  let host = '';
  try {
    host = new URL(webhookUrl).hostname.toLowerCase();
  } catch {
    host = '';
  }

  if (host.includes('qyapi.weixin.qq.com')) {
    return {
      msgtype: 'markdown',
      markdown: {
        content: `### [SS ERP ${levelLabel}] ${event.title}\n> 来源：${envTag}\n> 时间：${timestamp}\n> 详情：${event.detail}`,
      },
    };
  }
  if (host.includes('oapi.dingtalk.com')) {
    return {
      msgtype: 'markdown',
      markdown: {
        title: `[SS ERP ${levelLabel}] ${event.title}`,
        text: `### [SS ERP ${levelLabel}] ${event.title}\n- 来源：${envTag}\n- 时间：${timestamp}\n- 详情：${event.detail}`,
      },
    };
  }
  if (host.includes('open.feishu.cn') || host.includes('open.larksuite.com')) {
    return {
      msg_type: 'text',
      content: { text: plainText },
    };
  }
  return {
    text: plainText,
    service: 'ss-erp',
    level: event.level,
    title: event.title,
    detail: event.detail,
    timestamp,
  };
}

export async function sendOpsAlert(
  event: OpsAlertEvent,
  options: SendOpsAlertOptions = {},
): Promise<SendOpsAlertResult> {
  const webhookUrl = options.webhookUrlOverride !== undefined
    ? String(options.webhookUrlOverride || '').trim()
    : String((await getConfig('ops_alert_webhook_url').catch(() => '')) || '').trim();

  if (!webhookUrl) {
    return { sent: false, reason: 'unconfigured' };
  }
  if (!isAllowedOpsAlertWebhookUrl(webhookUrl)) {
    return { sent: false, reason: 'invalid_url', error: 'Webhook URL 必须为公网 https:// 地址' };
  }

  const cooldownMs = options.cooldownMs ?? DEFAULT_COOLDOWN_MS;
  const now = Date.now();
  if (!options.skipCooldown && cooldownMs > 0) {
    const prev = lastSentByKey.get(event.key) ?? 0;
    if (now - prev < cooldownMs) {
      return { sent: false, reason: 'cooldown' };
    }
  }

  const fetchImpl = options.fetchImpl ?? fetch;
  const payload = buildOpsAlertPayload(webhookUrl, event);

  try {
    const resp = await fetchImpl(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(8000),
    });
    if (!resp.ok) {
      return { sent: false, reason: 'http_error', status: resp.status, error: `HTTP ${resp.status}` };
    }
    if (!options.skipCooldown) {
      lastSentByKey.set(event.key, now);
    }
    return { sent: true, status: resp.status };
  } catch (err: any) {
    return { sent: false, reason: 'network_error', error: String(err?.message || err).slice(0, 200) };
  }
}
