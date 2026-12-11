import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const repoRoot = process.cwd();
const read = (rel) => fs.readFileSync(path.join(repoRoot, rel), 'utf8');

test('orders/stats page wires 12-month monthly summary trend, shop filter, and safe CSV export', () => {
  const src = read('apps/web/src/app/(dashboard)/orders/stats/page.tsx');
  assert.match(src, /\/api\/orders\/analytics\/monthly-summary/);
  assert.match(src, /downloadMonthlyCsv/);
  assert.match(src, /\^\[=\+\\-@\\t\\r\]/);
  assert.match(src, /<Fragment key=\{shop\.shopId\}>/);
});

test('supply/domestic page uses full-dataset summary returned by /api/supply instead of current-page slice only', () => {
  const src = read('apps/web/src/app/(dashboard)/supply/domestic/page.tsx');
  assert.match(src, /summary\?\.|summary \? summary\.totalPurchaseCost/);
  assert.match(src, /summary\.unpricedCount/);
});

test('orders page exposes batch stock-ready and cross-shop merged PDF label download in filter bar', () => {
  const pageSrc = read('apps/web/src/app/(dashboard)/orders/page.tsx');
  const helperSrc = read('apps/web/src/components/orders/order-batch-actions.ts');
  const barSrc = read('apps/web/src/components/orders/order-filter-bar.tsx');
  assert.match(helperSrc, /\/api\/orders\/labels/);
  assert.match(helperSrc, /\/api\/orders\/batch-ship/);
  assert.match(pageSrc, /downloadMergedOrderLabelsPdf/);
  assert.match(pageSrc, /runBatchShipOrders/);
  assert.ok(pageSrc.split(/\r?\n/).length < 900, 'orders/page.tsx stays under 900 lines');
  assert.match(barSrc, /onBatchDownloadLabels/);
  assert.match(barSrc, /onBatchShip/);
});
