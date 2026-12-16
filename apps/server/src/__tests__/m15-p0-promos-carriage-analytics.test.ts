import { describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const serverRoot = path.resolve(__dirname, '..');

describe('M15-P0: promotions unified-price error hint, carriage real error passthrough, and OpenAPI /v1/analytics/data', () => {
  it('P0-1: ozon-client formats unified-price 400 clearly and exposes getAnalyticsData (/v1/analytics/data)', async () => {
    const { OzonClient, formatOzonPromotionDeactivateError } = await import('../services/ozon-client.js');
    expect(typeof formatOzonPromotionDeactivateError).toBe('function');
    const hint = formatOzonPromotionDeactivateError(new Error('OZON API error 400 on /v2/actions/products/deactivate: unified price logic does not allow deactivation'));
    expect(hint).toMatch(/统一价格|自动入促|最低价/u);

    const mockFetch = vi.fn(async () => new Response(JSON.stringify({
      result: {
        data: [
          { dimensions: [{ id: '6696545723', name: 'Бюстгальтер' }], metrics: [120, 18, 9, 14500, 420] },
        ],
        totals: [120, 18, 9, 14500, 420],
      },
    }), { status: 200, headers: { 'content-type': 'application/json' } }));

    const client = new OzonClient({ clientId: '12345', apiKey: 'test-key-0000000000000000', requestFetch: mockFetch as any });
    const res = await client.getAnalyticsData({
      dateFrom: '2026-11-16',
      dateTo: '2026-12-16',
      dimension: ['sku'],
      metrics: ['session_view_pdp', 'hits_tocart_pdp', 'ordered_units', 'revenue', 'hits_view'],
    });
    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(String((mockFetch.mock.calls[0] as unknown[])[0])).toContain('/v1/analytics/data');
    expect(res.data.length).toBe(1);
  });

  it('P0-2: ozon-carriage formats real Ozon error message with 403/400 guidance instead of swallowing it', async () => {
    const mod = await import('../services/ozon-carriage.js');
    expect(typeof mod.formatCarriageRejectionMessage).toBe('function');
    const { OzonApiError } = await import('../services/ozon-client.js');

    const err403 = new OzonApiError(403, JSON.stringify({ message: 'Api-Key lacks CarriageContainer permission' }), '/v1/carriage/container/create');
    const msg403 = mod.formatCarriageRejectionMessage(err403);
    expect(msg403).toContain('CarriageContainer');
    expect(msg403).toMatch(/权限/u);

    const err400 = new OzonApiError(400, JSON.stringify({ message: 'warehouse does not support container carriage' }), '/v1/carriage/container/create');
    const msg400 = mod.formatCarriageRejectionMessage(err400);
    expect(msg400).toContain('warehouse does not support container carriage');
    expect(msg400).toMatch(/跨境|货位/u);
  });

  it('P0-3: shop route exposes POST /:id/analytics/sync-openapi and uses formatOzonPromotionDeactivateError', () => {
    const shopSrc = fs.readFileSync(path.join(serverRoot, 'routes/shop.ts'), 'utf8');
    expect(shopSrc).toContain('/:id/analytics/sync-openapi');
    expect(shopSrc).toContain('formatOzonPromotionDeactivateError');
  });
});
