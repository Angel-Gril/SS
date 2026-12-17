import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

describe('M20: Pickup points caching/speedup, 4-domain seller dropoffs, and hot-config logistics tariffs', () => {
  it('ozon-seller-dropoff-points supports dynamic 4-domain seller origin (lotmi + ozonru + ozon.ru)', async () => {
    const mod = await import('../services/ozon-seller-dropoff-points.js');
    expect(typeof (mod as any).resolveOzonSellerOrigin).toBe('function');
    expect((mod as any).resolveOzonSellerOrigin('https://seller.lotmi.cn')).toBe('https://seller.lotmi.cn');
    expect((mod as any).resolveOzonSellerOrigin('https://seller.lotmi-market.com')).toBe('https://seller.lotmi-market.com');
    expect((mod as any).resolveOzonSellerOrigin('https://seller.ozonru.cn')).toBe('https://seller.ozonru.cn');
    expect((mod as any).resolveOzonSellerOrigin('https://evil.example.com')).toBe('https://seller.ozon.ru');
  });

  it('routes/ozon-pickup-point.ts caches warehouse grouped queries with invalidation and exposes lastSyncedAt', () => {
    const routeText = fs.readFileSync(
      path.resolve(process.cwd(), 'src/routes/ozon-pickup-point.ts'),
      'utf8',
    );
    expect(routeText).toContain('invalidatePickupPointCache');
    expect(routeText).toContain('warehouseGroupCache');
    expect(routeText).toContain('lastSyncedAt');
  });

  it('routes/extension-config.ts hot-config includes logisticsTariffs for zero-HAR cloud distribution', async () => {
    const mod = await import('../routes/extension-config.js');
    expect((mod.DEFAULT_EXTENSION_HOT_CONFIG as any).logisticsTariffs).toBeDefined();
    expect(Array.isArray((mod.DEFAULT_EXTENSION_HOT_CONFIG as any).logisticsTariffs.services)).toBe(true);
    expect((mod.DEFAULT_EXTENSION_HOT_CONFIG as any).logisticsTariffs.services.length).toBeGreaterThanOrEqual(5);
  });
});
