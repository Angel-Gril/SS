import { describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const serverRoot = path.resolve(__dirname, '..');

describe('M16: unified-price promo stop-loss fallback and smart shop-auto-sync backoff', () => {
  it('P0-1: deactivateOrProtectPromotionProducts falls back to /v1/product/import/prices disabling auto_action_enabled when Ozon returns unified price logic 400', async () => {
    const { OzonClient } = await import('../services/ozon-client.js');
    const calls: Array<{ url: string; body: any }> = [];
    const mockFetch = vi.fn(async (url: any, init: any) => {
      const parsedBody = init?.body ? JSON.parse(String(init.body)) : null;
      calls.push({ url: String(url), body: parsedBody });
      if (String(url).includes('/v2/actions/products/deactivate')) {
        return new Response(JSON.stringify({ code: 3, message: 'unified price logic does not allow product deactivation' }), {
          status: 400,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (String(url).includes('/v1/product/import/prices')) {
        return new Response(JSON.stringify({ result: [{ product_id: 9001, updated: true, errors: [] }] }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response('{}', { status: 200 });
    });

    const client = new OzonClient({ clientId: '12345', apiKey: 'test-key-0000000000000000', requestFetch: mockFetch as any });
    const res = await client.deactivateOrProtectPromotionProducts(555, [
      { productId: 9001, price: '120.00', oldPrice: '180.00', minPrice: '115.00', currencyCode: 'CNY' },
    ]);

    expect(res.mode).toBe('unified_price_protection');
    expect(res.protectedCount).toBe(1);
    expect(calls.some((c) => c.url.includes('/v1/product/import/prices'))).toBe(true);
    const priceCall = calls.find((c) => c.url.includes('/v1/product/import/prices'))!;
    expect(priceCall.body.prices[0].auto_action_enabled).toBe('DISABLED');
    expect(priceCall.body.prices[0].auto_add_to_ozon_actions_list_enabled).toBeUndefined();
    expect(priceCall.body.prices[0].min_price).toBe('115.00');
  });

  it('P0-1b: deactivateOrProtectPromotionProducts gracefully retries with min_price-only when Ozon returns 403 PermissionDenied on auto_action_enabled', async () => {
    const { OzonClient } = await import('../services/ozon-client.js');
    let priceAttempts = 0;
    const seenBodies: any[] = [];
    const mockFetch = vi.fn(async (url: any, init: any) => {
      const parsedBody = init?.body ? JSON.parse(String(init.body)) : null;
      if (String(url).includes('/v2/actions/products/deactivate')) {
        return new Response(JSON.stringify({ code: 3, message: 'unified price logic does not allow product deactivation' }), {
          status: 400,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (String(url).includes('/v1/product/import/prices')) {
        priceAttempts += 1;
        seenBodies.push(parsedBody);
        if (priceAttempts === 1) {
          return new Response(JSON.stringify({ code: 7, message: 'company permission check failed: you cannot use auto_action_enabled' }), {
            status: 403,
            headers: { 'content-type': 'application/json' },
          });
        }
        return new Response(JSON.stringify({ result: [{ product_id: 9001, updated: true, errors: [] }] }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response('{}', { status: 200 });
    });

    const client = new OzonClient({ clientId: '12345', apiKey: 'test-key-0000000000000000', requestFetch: mockFetch as any });
    const res = await client.deactivateOrProtectPromotionProducts(555, [
      { productId: 9001, price: '120.00', oldPrice: '180.00', minPrice: '115.00', currencyCode: 'CNY' },
    ]);

    expect(res.mode).toBe('unified_price_protection');
    expect(res.protectedCount).toBe(1);
    expect(priceAttempts).toBe(2);
    expect(seenBodies[0].prices[0].auto_action_enabled).toBe('DISABLED');
    expect(seenBodies[1].prices[0].auto_action_enabled).toBeUndefined();
    expect(seenBodies[1].prices[0].min_price).toBe('115.00');
  });

  it('AUTO-SYNC: default product sync interval is 30 min (not 5 min), and dispatchShopAutoSync applies failure cooldown and webhook order backoff', async () => {
    const schemaSrc = fs.readFileSync(path.join(serverRoot, 'config/system-config-schema.ts'), 'utf8');
    expect(schemaSrc).toMatch(/sync_auto_products_interval_minutes:\s*z\.number\(\)\.int\(\)\.min\(5\)\.max\(1440\)\.default\(30\)/u);

    const autoSyncSrc = fs.readFileSync(path.join(serverRoot, 'services/shop-auto-sync.ts'), 'utf8');
    expect(autoSyncSrc).toMatch(/FAILED/u);
    expect(autoSyncSrc).toMatch(/ozonNotification|webhook/iu);
  });
});
