'use client';

// 轻量前端运维埋点与异常上报器（防抖批量发送、绝不阻断 UI、前端本地先做隐私脱敏）

export type TelemetryEventType = 'page_view' | 'feature_use' | 'client_error' | 'api_error';

interface QueuedEvent {
  type: TelemetryEventType;
  route: string;
  action?: string;
  code?: string;
  message?: string;
  durationMs?: number;
}

const MAX_QUEUE = 20;
const FLUSH_DELAY_MS = 4000;
let queue: QueuedEvent[] = [];
let flushTimer: ReturnType<typeof setTimeout> | null = null;
let listenersBound = false;

function maskSensitive(text: string): string {
  return String(text || '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[email]')
    .replace(/\b1[3-9]\d{9}\b/g, '[phone]')
    .replace(/\b(?:sk|pk|eyJ)[A-Za-z0-9._-]{8,}\b/gi, '[secret]')
    .slice(0, 180);
}

function flushNow() {
  if (flushTimer) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }
  if (!queue.length || typeof window === 'undefined') return;
  const batch = queue.splice(0, MAX_QUEUE);
  try {
    void fetch('/api/telemetry/events', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      keepalive: true,
      body: JSON.stringify({ events: batch }),
    }).catch(() => undefined);
  } catch {
    /* telemetry must never throw */
  }
}

export function trackTelemetryEvent(event: QueuedEvent): void {
  if (typeof window === 'undefined') return;
  const route = (String(event.route || window.location.pathname || '/').split('?')[0] || '/').slice(0, 120);
  queue.push({
    type: event.type,
    route,
    ...(event.action ? { action: maskSensitive(event.action).slice(0, 64) } : {}),
    ...(event.code ? { code: maskSensitive(event.code).slice(0, 48) } : {}),
    ...(event.message ? { message: maskSensitive(event.message) } : {}),
    ...(typeof event.durationMs === 'number' && Number.isFinite(event.durationMs)
      ? { durationMs: Math.min(600_000, Math.max(0, Math.round(event.durationMs))) }
      : {}),
  });
  if (queue.length >= MAX_QUEUE || event.type === 'client_error') {
    flushNow();
    return;
  }
  if (!flushTimer) {
    flushTimer = setTimeout(flushNow, FLUSH_DELAY_MS);
  }
}

export function trackPageView(pathname: string): void {
  trackTelemetryEvent({ type: 'page_view', route: pathname, action: 'view' });
}

export function trackFeatureUse(action: string, route?: string): void {
  const path = route || (typeof window !== 'undefined' ? window.location.pathname : '/');
  trackTelemetryEvent({ type: 'feature_use', route: path, action });
}

export function bindGlobalErrorTelemetry(): () => void {
  if (typeof window === 'undefined' || listenersBound) return () => undefined;
  listenersBound = true;

  const onError = (event: ErrorEvent) => {
    const msg = event?.error?.message || event?.message || 'Runtime Error';
    if (/ResizeObserver loop/i.test(msg)) return;
    trackTelemetryEvent({
      type: 'client_error',
      route: window.location.pathname,
      action: 'window.error',
      message: msg,
    });
  };

  const onRejection = (event: PromiseRejectionEvent) => {
    const reason = event?.reason;
    const msg = reason instanceof Error ? reason.message : String(reason || 'Unhandled Rejection');
    if (/AbortError|cancelled/i.test(msg)) return;
    trackTelemetryEvent({
      type: 'client_error',
      route: window.location.pathname,
      action: 'unhandledrejection',
      message: msg,
    });
  };

  const onHide = () => {
    if (document.visibilityState === 'hidden') flushNow();
  };

  window.addEventListener('error', onError);
  window.addEventListener('unhandledrejection', onRejection);
  document.addEventListener('visibilitychange', onHide);

  return () => {
    listenersBound = false;
    window.removeEventListener('error', onError);
    window.removeEventListener('unhandledrejection', onRejection);
    document.removeEventListener('visibilitychange', onHide);
  };
}
