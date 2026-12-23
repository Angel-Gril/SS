'use client';

import { normalizeLoginReturnTo } from '@/lib/auth-return-to';
import { trackTelemetryEvent } from '@/lib/telemetry';

const LOCAL_API_PORT = '3001';
const CONFIGURED_USER_HOSTNAME = String(process.env.NEXT_PUBLIC_USER_HOSTNAME || '').trim().toLowerCase();
const CONFIGURED_ADMIN_HOSTNAME = String(process.env.NEXT_PUBLIC_ADMIN_HOSTNAME || '').trim().toLowerCase();
const OFFICIAL_WEB_ORIGINS = new Set([
  'https://app.ss-erp.com',
  'https://admin.ss-erp.com',
  'https://app.ss-erp.cn',
  'https://admin.ss-erp.cn',
]);

function trimTrailingSlash(value: string): string {
  return value.replace(/\/+$/, '');
}

function isLocalHost(hostname: string): boolean {
  return hostname === 'localhost' || hostname === '127.0.0.1';
}

function isLocalApiBase(value: string): boolean {
  try {
    return isLocalHost(new URL(value).hostname);
  } catch {
    return false;
  }
}

export function getApiBase(): string {
  const configured = process.env.NEXT_PUBLIC_API_BASE_URL;
  const trimmedConfigured = configured ? trimTrailingSlash(configured) : '';

  if (typeof window !== 'undefined') {
    const { hostname, origin, protocol } = window.location;
    if (!isLocalHost(hostname)) {
      if (trimmedConfigured && !isLocalApiBase(trimmedConfigured)) return trimmedConfigured;
      return origin;
    }
    if (trimmedConfigured && isLocalApiBase(trimmedConfigured)) {
      const url = new URL(trimmedConfigured);
      url.hostname = hostname;
      return trimTrailingSlash(url.toString());
    }
    if (!trimmedConfigured) {
      return `${protocol}//${hostname}:${LOCAL_API_PORT}`;
    }
  }

  if (trimmedConfigured) return trimmedConfigured;

  return `http://localhost:${LOCAL_API_PORT}`;
}

export function apiUrl(path: string): string {
  return `${getApiBase()}${path}`;
}

export function apiRequestUrl(path: string): string {
  const base = getApiBase();
  if (typeof window !== 'undefined') {
    const { hostname, origin } = window.location;
    // Use the existing regional Web proxy only for browser transport. Published
    // URLs and extension pairing still use getApiBase()/apiUrl() unchanged.
    const configuredCustomWebHost = window.location.protocol === 'https:'
      && window.location.port === ''
      && !OFFICIAL_WEB_ORIGINS.has(origin)
      && [CONFIGURED_USER_HOSTNAME, CONFIGURED_ADMIN_HOSTNAME]
        .filter(Boolean)
        .includes(hostname.toLowerCase());
    if (configuredCustomWebHost
      || ((['https://app.ss-erp.com', 'https://admin.ss-erp.com'].includes(origin)
      && base === 'https://ss-erp.com')
      || (['https://app.ss-erp.cn', 'https://admin.ss-erp.cn'].includes(origin)
        && base === 'https://ss-erp.cn'))) {
      return `${origin}${path}`;
    }
  }
  return `${base}${path}`;
}

export type ApiResponseCode = number | string;

export interface ApiResponse<T = unknown> {
  code: ApiResponseCode;
  msg: string;
  data?: T;
  meta?: unknown;
  maintenance?: boolean;
}

export const API_GET_TIMEOUT_MS = 30_000;

export interface ApiRequestOptions extends RequestInit {
  /** Covers both response headers and JSON decoding; writes have no default deadline. */
  timeoutMs?: number;
  /** Bypass the in-memory GET read cache and always hit the network. */
  noCache?: boolean;
  /** Allow public pages to probe a cookie session without clearing it or navigating. */
  noAuthRedirect?: boolean;
}

export class ApiRequestTimeoutError extends Error {
  readonly code = 'API_REQUEST_TIMEOUT';

  constructor(readonly timeoutMs: number) {
    super('服务器响应超时，请稍后重试');
    this.name = 'TimeoutError';
  }
}

async function withApiRequestDeadline<T>(
  options: ApiRequestOptions,
  request: (signal?: AbortSignal | null) => Promise<T>,
): Promise<T> {
  const timeoutMs = options.timeoutMs
    ?? ((options.method || 'GET').toUpperCase() === 'GET' ? API_GET_TIMEOUT_MS : undefined);
  if (timeoutMs !== undefined && (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 300_000)) {
    throw new RangeError('API timeoutMs must be an integer between 1 and 300000');
  }
  const callerSignal = options.signal;
  if (callerSignal?.aborted) throw callerSignal.reason;
  if (timeoutMs === undefined && !callerSignal) return request();

  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let rejectInterrupted: (reason: unknown) => void = () => {};
  const interrupted = new Promise<never>((_resolve, reject) => { rejectInterrupted = reject; });
  const interrupt = (reason: unknown) => {
    rejectInterrupted(reason);
    controller.abort(reason);
  };
  const onCallerAbort = () => interrupt(callerSignal?.reason);
  callerSignal?.addEventListener('abort', onCallerAbort, { once: true });
  if (timeoutMs !== undefined) {
    timer = setTimeout(() => interrupt(new ApiRequestTimeoutError(timeoutMs)), timeoutMs);
  }
  try {
    return await Promise.race([request(controller.signal), interrupted]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
    callerSignal?.removeEventListener('abort', onCallerAbort);
  }
}

const TOKEN_KEY = 'sserp.token';
const MAX_READ_CACHE_ENTRIES = 120;
const METADATA_CACHE_TTL_MS = 30_000;
const LIST_CACHE_TTL_MS = 8_000;

const METADATA_CACHE_PREFIXES = [
  '/api/shops',
  '/api/warehouses',
  '/api/orders/service-tags',
  '/api/user-color-tags',
  '/api/admin/service-tags',
  '/api/ozon-sync/shops',
  '/api/extensions/latest',
];

const LIST_CACHE_PREFIXES = [
  '/api/orders',
  '/api/products',
  '/api/dashboard',
  '/api/collect',
  '/api/supply',
  '/api/finance',
  '/api/inventory',
  '/api/selection-pool',
  '/api/ozon-sync/runs',
];

const NO_CACHE_FRAGMENTS = ['/api/auth/', '/unread-count', '/status', '/progress', '/jobs/', '/ready'];

const readCache = new Map<string, { expiresAt: number; value: ApiResponse<unknown> }>();
const inFlightGets = new Map<string, Promise<ApiResponse<unknown>>>();
let cacheEpoch = 0;

function getReadCacheTtlMs(path: string): number {
  if (typeof window === 'undefined') return 0;
  if (NO_CACHE_FRAGMENTS.some((frag) => path.includes(frag))) return 0;
  const pathname = path.split('?')[0] || '';
  if (METADATA_CACHE_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`))) {
    return METADATA_CACHE_TTL_MS;
  }
  if (LIST_CACHE_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`))) {
    return LIST_CACHE_TTL_MS;
  }
  return 0;
}

export function invalidateApiCache(prefix?: string) {
  cacheEpoch++;
  inFlightGets.clear();
  if (!prefix) {
    readCache.clear();
    return;
  }
  for (const key of readCache.keys()) {
    if (key.startsWith(prefix)) readCache.delete(key);
  }
}

export const tokenStore = {
  get(): string | null {
    if (typeof window === 'undefined') return null;
    return localStorage.getItem(TOKEN_KEY);
  },
  set(token: string) {
    invalidateApiCache();
    localStorage.setItem(TOKEN_KEY, token);
  },
  clear() {
    invalidateApiCache();
    localStorage.removeItem(TOKEN_KEY);
  },
};

function redirectToLoginForCurrentPath() {
  if (typeof window === 'undefined') return;

  const path = window.location.pathname;
  const isAdminArea = path.startsWith('/admin');
  const returnTo = isAdminArea
    ? ''
    : normalizeLoginReturnTo(`${path}${window.location.search}`);
  const loginPath = isAdminArea
    ? '/admin/login'
    : returnTo
      ? `/login?returnTo=${encodeURIComponent(returnTo)}`
      : '/login';
  if (path !== loginPath && !path.startsWith('/login') && !path.startsWith('/admin/login')) {
    window.location.href = loginPath;
  }
}

export async function apiFetch<T = unknown>(
  path: string,
  options: ApiRequestOptions = {},
): Promise<ApiResponse<T>> {
  const { timeoutMs: _timeoutMs, noCache, noAuthRedirect = false, ...requestOptions } = options;
  const method = (options.method || 'GET').toUpperCase();
  const isGet = method === 'GET';
  const cacheTtlMs = isGet && !noCache && !noAuthRedirect && options.cache !== 'no-store' && !options.signal
    ? getReadCacheTtlMs(path)
    : 0;

  if (!isGet) {
    invalidateApiCache();
  } else if (cacheTtlMs > 0) {
    const hit = readCache.get(path);
    if (hit && hit.expiresAt > Date.now()) {
      return hit.value as ApiResponse<T>;
    }
    if (hit) readCache.delete(path);
    const pending = inFlightGets.get(path);
    if (pending) return pending as Promise<ApiResponse<T>>;
  }

  const epoch = cacheEpoch;
  const headers = new Headers(options.headers);
  if (options.body) headers.set('Content-Type', 'application/json');

  const startedAt = Date.now();
  const isTelemetryPath = path.startsWith('/api/telemetry');

  const execute = withApiRequestDeadline(options, async (signal) => {
    let res: Response;
    try {
      res = await fetch(apiRequestUrl(path), {
        ...requestOptions,
        signal,
        headers,
        credentials: 'include',
      });
    } catch (err: any) {
      if (!signal?.aborted && !isTelemetryPath && !(err instanceof ApiRequestTimeoutError)) {
        trackTelemetryEvent({
          type: 'api_error',
          route: path,
          action: method,
          code: 'NETWORK',
          message: err?.message || '网络请求失败',
          durationMs: Date.now() - startedAt,
        });
      }
      throw err;
    }
    // A transport that settles after cancellation must not run stale auth side effects.
    if (signal?.aborted) throw signal.reason;

    if (res.status >= 500 && !isTelemetryPath) {
      trackTelemetryEvent({
        type: 'api_error',
        route: path,
        action: method,
        code: String(res.status),
        message: `HTTP ${res.status}`,
        durationMs: Date.now() - startedAt,
      });
    }

    if (res.status === 401 && !noAuthRedirect) {
      tokenStore.clear();
      redirectToLoginForCurrentPath();
    }

    if (res.status === 503) {
      try {
        const data = await res.json();
        if (data?.maintenance) {
          return { code: 0, msg: data.msg || '系统维护中，请稍后再试', maintenance: true } as ApiResponse<T>;
        }
        // Preserve service codes: unavailable transport is not a definitive business rejection.
        return {
          ...(data && typeof data === 'object' ? data : {}),
          code: typeof data?.code === 'string' || typeof data?.code === 'number' ? data.code : 0,
          msg: data?.msg || '服务暂不可用',
        } as ApiResponse<T>;
      } catch {
        if (signal?.aborted) throw signal.reason;
        return { code: 0, msg: '系统维护中，请稍后再试' } as ApiResponse<T>;
      }
    }

    try {
      const parsed = await res.json();
      if (signal?.aborted) throw signal.reason;
      if (cacheTtlMs > 0 && epoch === cacheEpoch && res.ok && parsed?.code === 1) {
        if (readCache.size >= MAX_READ_CACHE_ENTRIES) {
          const oldestKey = readCache.keys().next().value;
          if (oldestKey) readCache.delete(oldestKey);
        }
        readCache.set(path, { expiresAt: Date.now() + cacheTtlMs, value: parsed });
      }
      return parsed;
    } catch {
      if (signal?.aborted) throw signal.reason;
      return { code: 0, msg: `服务器错误 (${res.status})` } as ApiResponse<T>;
    } finally {
      // Reads started during a write may still reflect the previous state.
      if (!isGet && res.ok) invalidateApiCache();
    }
  });

  if (cacheTtlMs > 0) inFlightGets.set(path, execute);
  try {
    return await execute;
  } catch (err) {
    if (err instanceof ApiRequestTimeoutError && !options.signal?.aborted && !isTelemetryPath) {
      trackTelemetryEvent({
        type: 'api_error',
        route: path,
        action: method,
        code: 'TIMEOUT',
        message: err.message,
        durationMs: Date.now() - startedAt,
      });
    }
    throw err;
  } finally {
    if (inFlightGets.get(path) === execute) inFlightGets.delete(path);
  }
}

export async function apiDownload(
  path: string,
  filename: string,
  options: RequestInit = {},
): Promise<{ ok: true } | { ok: false; msg: string }> {
  const headers = new Headers(options.headers);

  const res = await fetch(apiRequestUrl(path), {
    ...options,
    headers,
    credentials: 'include',
  });

  if (res.status === 401) {
    tokenStore.clear();
    redirectToLoginForCurrentPath();
    return { ok: false, msg: '未登录' };
  }

  const contentType = res.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    const data = await res.json().catch(() => ({ msg: '下载失败' }));
    return { ok: false, msg: data.msg || '下载失败' };
  }

  if (!res.ok) return { ok: false, msg: `下载失败 (HTTP ${res.status})` };

  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  return { ok: true };
}

export const api = {
  get: <T = unknown>(path: string, options: ApiRequestOptions = {}) =>
    apiFetch<T>(path, { ...options, method: 'GET' }),
  post: <T = unknown>(path: string, body?: unknown, options: ApiRequestOptions = {}) =>
    apiFetch<T>(path, { ...options, method: 'POST', body: JSON.stringify(body ?? {}) }),
  put: <T = unknown>(path: string, body?: unknown, options: ApiRequestOptions = {}) =>
    apiFetch<T>(path, { ...options, method: 'PUT', body: JSON.stringify(body ?? {}) }),
  patch: <T = unknown>(path: string, body?: unknown, options: ApiRequestOptions = {}) =>
    apiFetch<T>(path, { ...options, method: 'PATCH', body: JSON.stringify(body ?? {}) }),
  delete: <T = unknown>(path: string, options: ApiRequestOptions = {}) =>
    apiFetch<T>(path, { ...options, method: 'DELETE' }),
  download: apiDownload,
  invalidateCache: invalidateApiCache,
  prefetch: (path: string) => {
    if (typeof window !== 'undefined' && getReadCacheTtlMs(path) > 0) {
      void apiFetch(path, { method: 'GET' }).catch(() => {});
    }
  },
};

export interface DirectUploadResult {
  ok: true;
  url: string;
  key: string;
}

export interface DirectUploadError {
  ok: false;
  msg: string;
}

interface PresignData {
  uploadUrl: string;
  finalUrl: string;
  key: string;
  objectKey: string;
  expiresIn: number;
  maxBytes: number;
  headers: Record<string, string>;
}

const DIRECT_UPLOAD_MAX_BYTES = 20 * 1024 * 1024;
const DIRECT_UPLOAD_ALLOWED_MIME = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);

export async function uploadDirect(file: File): Promise<DirectUploadResult | DirectUploadError> {
  const contentType = normalizeImageMime(file.type || guessImageMime(file.name));
  if (!DIRECT_UPLOAD_ALLOWED_MIME.has(contentType)) {
    return { ok: false, msg: `不支持的文件类型: ${contentType || 'unknown'}` };
  }
  if (!Number.isFinite(file.size) || file.size <= 0) {
    return { ok: false, msg: '文件为空，无法上传' };
  }
  if (file.size > DIRECT_UPLOAD_MAX_BYTES) {
    return { ok: false, msg: `图片超出 ${DIRECT_UPLOAD_MAX_BYTES / 1024 / 1024}MB 限制` };
  }

  const presign = await api.post<PresignData>('/api/images/presign', {
    filename: file.name,
    contentType,
    sizeBytes: file.size,
  });

  if (presign.code !== 1 || !presign.data) {
    return { ok: false, msg: presign.msg || '获取上传凭证失败' };
  }

  const { uploadUrl, finalUrl, key, headers, maxBytes } = presign.data;
  if (maxBytes && file.size > maxBytes) {
    return { ok: false, msg: `图片超出 ${maxBytes / 1024 / 1024}MB 限制` };
  }

  try {
    const res = await fetch(uploadUrl, {
      method: 'PUT',
      headers: { ...headers, 'Content-Type': contentType },
      body: file,
    });
    if (!res.ok) {
      return { ok: false, msg: `OSS 上传失败 (HTTP ${res.status})` };
    }
  } catch (e: any) {
    return { ok: false, msg: `网络错误: ${e?.message || 'unknown'}` };
  }

  return { ok: true, url: finalUrl, key };
}

function normalizeImageMime(value: string): string {
  return value.split(';')[0]!.trim().toLowerCase();
}

function guessImageMime(filename: string): string {
  const ext = filename.toLowerCase().split('.').pop();
  switch (ext) {
    case 'png': return 'image/png';
    case 'webp': return 'image/webp';
    case 'gif': return 'image/gif';
    case 'jpg':
    case 'jpeg':
    default:
      return 'image/jpeg';
  }
}
