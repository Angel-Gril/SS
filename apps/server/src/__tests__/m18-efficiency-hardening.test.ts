import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const serverRoot = path.resolve(__dirname, '..');

describe('M18: server efficiency hardening (catalog snapshot pruning, hot/cold product sync, targeted product orders)', () => {
  it('P0-1: data-retention-cleanup prunes unreferenced superseded ozon_category_catalog snapshots safely', () => {
    const src = fs.readFileSync(path.join(serverRoot, 'workers/data-retention-cleanup.ts'), 'utf8');
    expect(src).toMatch(/ozon_category_catalog_snapshots/u);
    expect(src).toMatch(/is_current\s*=\s*false/iu);
    expect(src).toMatch(/ozon_publish_attempts/u);
    expect(src).toMatch(/DELETE\s+FROM\s+"?ozon_category_catalog"?/iu);
  });

  it('P0-2: product /:id/detail related orders query restricts to product.shopId and filters in DB instead of scanning all user shops', () => {
    const src = fs.readFileSync(path.join(serverRoot, 'routes/product.ts'), 'utf8');
    const detailIdx = src.indexOf("app.get('/:id/detail'");
    const nextIdx = src.indexOf("app.post('/sync-commissions'", detailIdx);
    const block = src.slice(detailIdx, nextIdx);
    expect(block).toMatch(/product\.shopId/u);
    expect(block).toMatch(/items::text|ILIKE|\$queryRaw/u);
  });

  it('P1-1: selectAttributeRefreshProductIds skips heavy getProductInfoAttributes for fresh existing SKUs (< 12h) and includes new/incomplete/stale SKUs', async () => {
    const mod = await import('../workers/product-sync.js');
    expect(typeof (mod as any).selectAttributeRefreshProductIds).toBe('function');

    const nowMs = Date.UTC(2026, 11, 17, 12, 0, 0);
    const twoHoursAgo = new Date(nowMs - 2 * 60 * 60 * 1000);
    const twentyHoursAgo = new Date(nowMs - 20 * 60 * 60 * 1000);

    const existingMap = new Map([
      ['101', { attributes: [{ id: 85 }], weight: 200, lastOzonSyncAt: twoHoursAgo }],
      ['102', { attributes: null, weight: 200, lastOzonSyncAt: twoHoursAgo }],
      ['103', { attributes: [{ id: 85 }], weight: 200, lastOzonSyncAt: twentyHoursAgo }],
    ]);

    const needRefresh: number[] = (mod as any).selectAttributeRefreshProductIds(
      [101, 102, 103, 104],
      existingMap,
      nowMs,
    );
    expect(needRefresh).toEqual([102, 103, 104]);
  });
});
