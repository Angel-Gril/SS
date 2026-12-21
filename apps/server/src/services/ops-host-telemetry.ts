import { X509Certificate } from 'node:crypto';
import { existsSync, readFileSync, statfsSync } from 'node:fs';
import tls from 'node:tls';

export type TelemetryStatus = 'ok' | 'warn' | 'error' | 'unknown';

export interface DiskTelemetry {
  status: TelemetryStatus;
  mount: string;
  totalBytes: number;
  usedBytes: number;
  freeBytes: number;
  usedPct: number;
  detail: string;
}

export interface BackupTelemetry {
  status: TelemetryStatus;
  available: boolean;
  lastRunAt: string | null;
  ageHours: number | null;
  filename: string;
  sizeHuman: string;
  detail: string;
}

export interface SslTelemetry {
  status: TelemetryStatus;
  host: string;
  validTo: string | null;
  daysRemaining: number | null;
  source: 'local_file' | 'tls_probe' | 'none';
  detail: string;
}

export interface HostTelemetry {
  disk: DiskTelemetry | null;
  backup: BackupTelemetry;
  ssl: SslTelemetry;
}

export function formatBytesHuman(bytes: number): string {
  const n = Number(bytes);
  if (!Number.isFinite(n) || n < 0) return '0 B';
  if (n >= 1024 ** 3) return `${(n / (1024 ** 3)).toFixed(1)} GB`;
  if (n >= 1024 ** 2) return `${(n / (1024 ** 2)).toFixed(1)} MB`;
  if (n >= 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${Math.round(n)} B`;
}

export function summarizeDiskStatfs(
  stat: { blocks: number | bigint; bfree: number | bigint; bavail: number | bigint; bsize: number | bigint },
  mount = '/',
): DiskTelemetry {
  const bsize = Number(stat.bsize || 0);
  const totalBytes = Number(stat.blocks || 0) * bsize;
  const freeBytes = Number(stat.bavail || stat.bfree || 0) * bsize;
  const usedBytes = Math.max(0, totalBytes - freeBytes);
  const usedPct = totalBytes > 0 ? Math.round((usedBytes / totalBytes) * 100) : 0;
  const status: TelemetryStatus = usedPct >= 85 ? 'error' : usedPct >= 70 ? 'warn' : 'ok';
  return {
    status,
    mount,
    totalBytes,
    usedBytes,
    freeBytes,
    usedPct,
    detail: `已用 ${formatBytesHuman(usedBytes)} / ${formatBytesHuman(totalBytes)}（${usedPct}%），剩余 ${formatBytesHuman(freeBytes)}`,
  };
}

export function readHostDiskTelemetry(mount = '/'): DiskTelemetry | null {
  try {
    const target = process.platform === 'win32' ? process.cwd() : mount;
    const st = statfsSync(target);
    return summarizeDiskStatfs(st as any, target);
  } catch {
    return null;
  }
}

export function summarizeBackupStatusPayload(raw: Record<string, unknown> | null, nowMs = Date.now()): BackupTelemetry {
  if (!raw || typeof raw !== 'object') {
    return {
      status: 'warn',
      available: false,
      lastRunAt: null,
      ageHours: null,
      filename: '',
      sizeHuman: '',
      detail: '未检测到本地备份状态文件',
    };
  }
  const tsRaw = String(raw.lastBackupAt || raw.timestamp || raw.completedAt || raw.lastSuccessAt || raw.updatedAt || '').trim();
  const tsMs = tsRaw ? Date.parse(tsRaw) : NaN;
  const ageHours = Number.isFinite(tsMs) ? Math.max(0, Math.round((nowMs - tsMs) / 3600000)) : null;
  const filename = String(raw.lastLocalFile || raw.filename || raw.file || '').trim();
  const sizeBytes = Number(raw.lastLocalBytes ?? raw.sizeBytes ?? raw.bytes ?? raw.lastSizeBytes ?? 0);
  const sizeHuman = sizeBytes > 0 ? formatBytesHuman(sizeBytes) : String(raw.lastLocalSize || raw.sizeHuman || '').trim();
  const okFlag = String(raw.status || 'ok').toLowerCase() === 'ok' || raw.ok === true;

  let status: TelemetryStatus = 'ok';
  if (!okFlag || (ageHours !== null && ageHours > 36)) status = 'error';
  else if (ageHours === null || ageHours > 26) status = 'warn';

  const parts = [
    ageHours !== null ? `${ageHours} 小时前` : '时间未知',
    sizeHuman || '',
    filename ? `(${filename})` : '',
  ].filter(Boolean);
  return {
    status,
    available: true,
    lastRunAt: Number.isFinite(tsMs) ? new Date(tsMs).toISOString() : null,
    ageHours,
    filename,
    sizeHuman,
    detail: okFlag ? `最近备份：${parts.join(' ')}` : `备份异常：${String(raw.error || raw.message || '请检查 backup.log')}`,
  };
}

export function readLatestBackupTelemetry(nowMs = Date.now()): BackupTelemetry {
  const candidates = [
    process.env.BACKUP_STATUS_PATH,
    '/var/backups/ss-erp-runtime/backup-status.json',
    '/var/backups/ss-erp/backup-status.json',
  ].filter((p): p is string => Boolean(p && p.trim()));

  let bestPayload: Record<string, unknown> | null = null;
  let bestTs = -1;
  for (const filePath of candidates) {
    if (!existsSync(filePath)) continue;
    try {
      const parsed = JSON.parse(readFileSync(filePath, 'utf-8')) as Record<string, unknown>;
      const t = Date.parse(String(parsed.lastBackupAt || parsed.timestamp || parsed.completedAt || parsed.lastSuccessAt || parsed.updatedAt || ''));
      const score = Number.isFinite(t) ? t : 0;
      if (!bestPayload || score >= bestTs) {
        bestPayload = parsed;
        bestTs = score;
      }
    } catch {
      /* ignore unreadable candidate */
    }
  }
  return summarizeBackupStatusPayload(bestPayload, nowMs);
}

export function summarizeSslExpiry(
  validToRaw: string | null,
  host: string,
  nowMs = Date.now(),
  source: SslTelemetry['source'] = 'local_file',
): SslTelemetry {
  const expiryMs = validToRaw ? Date.parse(validToRaw) : NaN;
  if (!Number.isFinite(expiryMs)) {
    return {
      status: 'unknown',
      host,
      validTo: null,
      daysRemaining: null,
      source: 'none',
      detail: '未检测到 SSL 证书信息',
    };
  }
  const daysRemaining = Math.ceil((expiryMs - nowMs) / 86400000);
  const status: TelemetryStatus = daysRemaining <= 7 ? 'error' : daysRemaining <= 21 ? 'warn' : 'ok';
  const isoDate = new Date(expiryMs).toISOString().slice(0, 10);
  return {
    status,
    host,
    validTo: new Date(expiryMs).toISOString(),
    daysRemaining,
    source,
    detail: `${host || '主域名'} 剩余 ${daysRemaining} 天（到期 ${isoDate}）`,
  };
}

let cachedTlsProbe: { host: string; expiresAt: number; telemetry: SslTelemetry } | null = null;

function resolvePrimaryPublicHost(): string {
  const explicit = String(process.env.NEXT_PUBLIC_USER_HOSTNAME || '').trim();
  if (explicit && !/localhost|127\.0\.0\.1/i.test(explicit)) return explicit;
  const cors = String(process.env.CORS_ORIGIN || '').split(',').map((s) => s.trim()).filter(Boolean);
  for (const origin of cors) {
    try {
      const u = new URL(origin);
      if (u.protocol === 'https:' && !/localhost|127\.0\.0\.1/i.test(u.hostname)) return u.hostname;
    } catch { /* ignore */ }
  }
  return '';
}

function probeTlsCertificate(host: string, timeoutMs = 3000): Promise<string | null> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (val: string | null) => {
      if (settled) return;
      settled = true;
      resolve(val);
    };
    try {
      const socket = tls.connect({ host, port: 443, servername: host, rejectUnauthorized: false }, () => {
        try {
          const cert = socket.getPeerCertificate();
          socket.end();
          finish(cert && cert.valid_to ? String(cert.valid_to) : null);
        } catch {
          socket.destroy();
          finish(null);
        }
      });
      socket.setTimeout(timeoutMs, () => {
        socket.destroy();
        finish(null);
      });
      socket.on('error', () => {
        socket.destroy();
        finish(null);
      });
    } catch {
      finish(null);
    }
  });
}

export async function readSslTelemetry(nowMs = Date.now()): Promise<SslTelemetry> {
  const primaryHost = resolvePrimaryPublicHost();
  const certPaths = [
    process.env.OPS_SSL_CERT_PATH,
    primaryHost ? `/etc/ssl/certs/${primaryHost}.fullchain.pem` : '',
    primaryHost ? `/etc/ssl/cloudflare/${primaryHost}.fullchain.crt` : '',
    '/etc/ssl/certs/ss-erp.cn.fullchain.pem',
    '/etc/ssl/cloudflare/ss-erp.com.fullchain.crt',
  ].filter((p): p is string => Boolean(p && p.trim()));

  for (const certPath of certPaths) {
    try {
      if (!existsSync(certPath)) continue;
      const pem = readFileSync(certPath, 'utf-8');
      const x509 = new X509Certificate(pem);
      const cnMatch = String(x509.subject || '').match(/CN=([^\n,/]+)/);
      const host = (cnMatch && cnMatch[1]) || primaryHost || 'local-cert';
      return summarizeSslExpiry(x509.validTo, host, nowMs, 'local_file');
    } catch {
      /* fall through to next candidate or live TLS probe */
    }
  }

  if (primaryHost) {
    if (cachedTlsProbe && cachedTlsProbe.host === primaryHost && cachedTlsProbe.expiresAt > nowMs) {
      return cachedTlsProbe.telemetry;
    }
    const validTo = await probeTlsCertificate(primaryHost, 3000);
    const telemetry = summarizeSslExpiry(validTo, primaryHost, nowMs, validTo ? 'tls_probe' : 'none');
    cachedTlsProbe = { host: primaryHost, expiresAt: nowMs + 15 * 60 * 1000, telemetry };
    return telemetry;
  }

  return summarizeSslExpiry(null, '', nowMs, 'none');
}

export async function collectHostTelemetry(nowMs = Date.now()): Promise<HostTelemetry> {
  const [ssl] = await Promise.all([readSslTelemetry(nowMs)]);
  return {
    disk: readHostDiskTelemetry('/'),
    backup: readLatestBackupTelemetry(nowMs),
    ssl,
  };
}
