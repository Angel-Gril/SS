import Fastify from 'fastify';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../lib/auth.js', () => ({
  authenticate: vi.fn(async (req: any) => { req.user = { userId: 'u-1', role: 'USER', tokenUse: 'account_session' }; }),
}));

import {
  getOpsTelemetrySnapshot,
  recordClientTelemetryEvents,
  recordHttpMetric,
  resetOpsTelemetry,
} from '../services/ops-metrics.js';
import { telemetryRoutes } from '../routes/telemetry.js';

describe('M50: Maintenance telemetry (HTTP slow/5xx ring buffer + client feature/error tracking)', () => {
  beforeEach(() => {
    resetOpsTelemetry();
  });

  it('M50-1: aggregates per-route HTTP metrics, P95 latency, slow requests & sanitized 5xx incidents', () => {
    recordHttpMetric({ method: 'GET', route: '/api/shops/:id/products', statusCode: 200, durationMs: 42, reqId: 'r-1' });
    recordHttpMetric({ method: 'GET', route: '/api/shops/:id/products', statusCode: 200, durationMs: 1850, reqId: 'r-2' });
    recordHttpMetric({ method: 'POST', route: '/api/products/batch-price', statusCode: 500, durationMs: 320, reqId: 'r-3', errorCode: 'OZON_TIMEOUT' });
    // Noise endpoints should be ignored
    recordHttpMetric({ method: 'GET', route: '/ready', statusCode: 200, durationMs: 2, reqId: 'r-ready' });
    recordHttpMetric({ method: 'GET', route: '/health', statusCode: 200, durationMs: 1, reqId: 'r-health' });

    const snap = getOpsTelemetrySnapshot();
    expect(snap.http.totalRequests).toBe(3);
    expect(snap.http.status2xx).toBe(2);
    expect(snap.http.status5xx).toBe(1);
    expect(snap.http.slowRequests).toBe(1);
    expect(snap.http.errorRatePct).toBeCloseTo(33.33, 1);
    expect(snap.http.topSlowRoutes[0]?.route).toBe('GET /api/shops/:id/products');
    expect(snap.http.topErrorRoutes[0]?.route).toBe('POST /api/products/batch-price');
    expect(snap.http.recentIncidents.length).toBe(2);
  });

  it('M50-2: sanitizes client telemetry events (masks emails/phones/tokens) and rejects invalid payloads', async () => {
    recordClientTelemetryEvents([
      { type: 'page_view', route: '/products', action: 'view' },
      { type: 'feature_use', route: '/products', action: 'anomaly_filter_toggle' },
      {
        type: 'client_error',
        route: '/orders',
        action: 'unhandledrejection',
        message: 'Failed for user test@example.com phone 13812345678 token sk-secret12345678',
      },
    ]);

    const snap = getOpsTelemetrySnapshot();
    expect(snap.client.totalEvents).toBe(3);
    expect(snap.client.errorCount).toBe(1);
    expect(snap.client.recentErrors[0]?.message).not.toContain('test@example.com');
    expect(snap.client.recentErrors[0]?.message).not.toContain('13812345678');
    expect(snap.client.recentErrors[0]?.message).not.toContain('sk-secret12345678');

    const app = Fastify();
    await app.register(telemetryRoutes, { prefix: '/api/telemetry' });
    await app.ready();

    const okRes = await app.inject({
      method: 'POST',
      url: '/api/telemetry/events',
      payload: {
        events: [{ type: 'feature_use', route: '/promotions', action: 'scan_unprofitable' }],
      },
    });
    expect(okRes.statusCode).toBe(200);
    expect(getOpsTelemetrySnapshot().client.totalEvents).toBe(4);

    const badRes = await app.inject({
      method: 'POST',
      url: '/api/telemetry/events',
      payload: { events: [{ type: 'evil_type', route: '/x' }] },
    });
    expect(badRes.statusCode).toBe(400);
    await app.close();
  });
});
