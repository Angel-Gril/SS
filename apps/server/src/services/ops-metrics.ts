// 轻量级零落库维护埋点引擎（有界内存环形缓冲，供 /admin/ops 实时排查慢接口、5xx 与前端异常）

export interface HttpMetricInput {
  method: string;
  route: string;
  statusCode: number;
  durationMs: number;
  reqId?: string;
  errorCode?: string;
}

export interface ClientTelemetryEventInput {
  type: 'page_view' | 'feature_use' | 'client_error' | 'api_error';
  route: string;
  action?: string;
  code?: string;
  message?: string;
  durationMs?: number;
}

interface RouteBucket {
  route: string;
  count: number;
  status2xx: number;
  status4xx: number;
  status5xx: number;
  slowCount: number;
  totalMs: number;
  maxMs: number;
  samples: number[];
}

export interface HttpIncidentItem {
  at: string;
  kind: 'error_5xx' | 'slow';
  method: string;
  route: string;
  statusCode: number;
  durationMs: number;
  reqId: string;
  errorCode: string;
}

export interface ClientErrorItem {
  at: string;
  type: 'client_error' | 'api_error';
  route: string;
  action: string;
  code: string;
  message: string;
}

export interface OpsTelemetrySnapshot {
  startedAt: string;
  http: {
    totalRequests: number;
    status2xx: number;
    status4xx: number;
    status5xx: number;
    slowRequests: number;
    errorRatePct: number;
    topSlowRoutes: Array<{ route: string; count: number; avgMs: number; p95Ms: number; maxMs: number; status5xx: number }>;
    topErrorRoutes: Array<{ route: string; count: number; status5xx: number; status4xx: number }>;
    recentIncidents: HttpIncidentItem[];
  };
  client: {
    totalEvents: number;
    errorCount: number;
    topFeatures: Array<{ key: string; count: number }>;
    recentErrors: ClientErrorItem[];
  };
}

const SLOW_THRESHOLD_MS = 1500;
const MAX_ROUTES = 200;
const MAX_SAMPLES_PER_ROUTE = 60;
const MAX_INCIDENTS = 30;
const MAX_FEATURE_KEYS = 150;
const MAX_CLIENT_ERRORS = 30;

const IGNORED_ROUTES = new Set(['/health', '/ready', '/api/telemetry/events']);

let startedAtIso = new Date().toISOString();
let totalRequests = 0;
let total2xx = 0;
let total4xx = 0;
let total5xx = 0;
let totalSlow = 0;
const routeBuckets = new Map<string, RouteBucket>();
const recentIncidents: HttpIncidentItem[] = [];

let clientTotalEvents = 0;
let clientErrorCount = 0;
const featureCounters = new Map<string, number>();
const recentClientErrors: ClientErrorItem[] = [];

export function sanitizeTelemetryText(value: unknown, maxLen = 180): string {
  const raw = String(value ?? '').replace(/\s+/g, ' ').trim();
  if (!raw) return '';
  return raw
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[email]')
    .replace(/\b1[3-9]\d{9}\b/g, '[phone]')
    .replace(/\b(?:sk|pk|eyJ|Bearer\s+)[A-Za-z0-9._-]{8,}\b/gi, '[secret]')
    .slice(0, maxLen);
}

function normalizeRoutePath(rawRoute: string): string {
  const clean = (String(rawRoute || '/').split('?')[0] ?? '/').trim() || '/';
  // Collapse raw CUID/UUID/numeric segments when routeOptions.url isn't available
  return clean
    .replace(/\/c[a-z0-9]{20,30}(?=\/|$)/gi, '/:id')
    .replace(/\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(?=\/|$)/gi, '/:uuid')
    .replace(/\/\d{5,}(?=\/|$)/g, '/:num')
    .slice(0, 120);
}

function computeP95(samples: number[]): number {
  if (!samples.length) return 0;
  const sorted = [...samples].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil(sorted.length * 0.95) - 1));
  return Math.round(sorted[idx]!);
}

export function recordHttpMetric(input: HttpMetricInput): void {
  const routePath = normalizeRoutePath(input.route);
  if (IGNORED_ROUTES.has(routePath)) return;

  const method = String(input.method || 'GET').toUpperCase().slice(0, 10);
  const status = Math.trunc(Number(input.statusCode) || 0);
  const durationMs = Math.max(0, Math.round(Number(input.durationMs) || 0));
  const key = `${method} ${routePath}`;

  totalRequests += 1;
  if (status >= 500) total5xx += 1;
  else if (status >= 400) total4xx += 1;
  else if (status >= 200 && status < 400) total2xx += 1;
  const isSlow = durationMs >= SLOW_THRESHOLD_MS;
  if (isSlow) totalSlow += 1;

  let bucket = routeBuckets.get(key);
  if (!bucket && routeBuckets.size < MAX_ROUTES) {
    bucket = {
      route: key,
      count: 0,
      status2xx: 0,
      status4xx: 0,
      status5xx: 0,
      slowCount: 0,
      totalMs: 0,
      maxMs: 0,
      samples: [],
    };
    routeBuckets.set(key, bucket);
  }
  if (bucket) {
    bucket.count += 1;
    if (status >= 500) bucket.status5xx += 1;
    else if (status >= 400) bucket.status4xx += 1;
    else if (status >= 200 && status < 400) bucket.status2xx += 1;
    if (isSlow) bucket.slowCount += 1;
    bucket.totalMs += durationMs;
    if (durationMs > bucket.maxMs) bucket.maxMs = durationMs;
    if (bucket.samples.length >= MAX_SAMPLES_PER_ROUTE) bucket.samples.shift();
    bucket.samples.push(durationMs);
  }

  if (status >= 500 || isSlow) {
    recentIncidents.unshift({
      at: new Date().toISOString(),
      kind: status >= 500 ? 'error_5xx' : 'slow',
      method,
      route: routePath,
      statusCode: status,
      durationMs,
      reqId: sanitizeTelemetryText(input.reqId, 40),
      errorCode: sanitizeTelemetryText(input.errorCode, 60),
    });
    if (recentIncidents.length > MAX_INCIDENTS) recentIncidents.length = MAX_INCIDENTS;
  }
}

export function recordClientTelemetryEvents(events: ClientTelemetryEventInput[]): number {
  let accepted = 0;
  for (const ev of Array.isArray(events) ? events.slice(0, 20) : []) {
    if (!ev || typeof ev !== 'object') continue;
    const route = normalizeRoutePath(ev.route || '/');
    const action = sanitizeTelemetryText(ev.action || ev.type, 64) || ev.type;
    clientTotalEvents += 1;
    accepted += 1;

    if (ev.type === 'page_view' || ev.type === 'feature_use') {
      const counterKey = ev.type === 'page_view' ? `页面:${route}` : `功能:${route}#${action}`;
      if (featureCounters.has(counterKey) || featureCounters.size < MAX_FEATURE_KEYS) {
        featureCounters.set(counterKey, (featureCounters.get(counterKey) || 0) + 1);
      }
    } else if (ev.type === 'client_error' || ev.type === 'api_error') {
      clientErrorCount += 1;
      recentClientErrors.unshift({
        at: new Date().toISOString(),
        type: ev.type,
        route,
        action,
        code: sanitizeTelemetryText(ev.code, 48),
        message: sanitizeTelemetryText(ev.message, 180),
      });
      if (recentClientErrors.length > MAX_CLIENT_ERRORS) recentClientErrors.length = MAX_CLIENT_ERRORS;
    }
  }
  return accepted;
}

export function getOpsTelemetrySnapshot(): OpsTelemetrySnapshot {
  const buckets = [...routeBuckets.values()];
  const topSlowRoutes = buckets
    .map((b) => ({
      route: b.route,
      count: b.count,
      avgMs: b.count > 0 ? Math.round(b.totalMs / b.count) : 0,
      p95Ms: computeP95(b.samples),
      maxMs: b.maxMs,
      status5xx: b.status5xx,
    }))
    .sort((a, b) => b.p95Ms - a.p95Ms || b.maxMs - a.maxMs)
    .slice(0, 8);

  const topErrorRoutes = buckets
    .filter((b) => b.status5xx > 0 || b.status4xx > 0)
    .map((b) => ({ route: b.route, count: b.count, status5xx: b.status5xx, status4xx: b.status4xx }))
    .sort((a, b) => b.status5xx - a.status5xx || b.status4xx - a.status4xx)
    .slice(0, 8);

  const topFeatures = [...featureCounters.entries()]
    .map(([key, count]) => ({ key, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 12);

  return {
    startedAt: startedAtIso,
    http: {
      totalRequests,
      status2xx: total2xx,
      status4xx: total4xx,
      status5xx: total5xx,
      slowRequests: totalSlow,
      errorRatePct: totalRequests > 0 ? Math.round((total5xx / totalRequests) * 10000) / 100 : 0,
      topSlowRoutes,
      topErrorRoutes,
      recentIncidents: recentIncidents.slice(0, 15),
    },
    client: {
      totalEvents: clientTotalEvents,
      errorCount: clientErrorCount,
      topFeatures,
      recentErrors: recentClientErrors.slice(0, 15),
    },
  };
}

export function resetOpsTelemetry(): void {
  startedAtIso = new Date().toISOString();
  totalRequests = 0;
  total2xx = 0;
  total4xx = 0;
  total5xx = 0;
  totalSlow = 0;
  routeBuckets.clear();
  recentIncidents.length = 0;
  clientTotalEvents = 0;
  clientErrorCount = 0;
  featureCounters.clear();
  recentClientErrors.length = 0;
}
