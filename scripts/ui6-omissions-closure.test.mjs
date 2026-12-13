import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const repoRoot = process.cwd();
const read = (rel) => fs.readFileSync(path.join(repoRoot, rel), 'utf8');

test('UI-6a: favicon and OrderChart use unified restrained primary color (zero hardcoded orange #f97316)', () => {
  const favicon = read('apps/web/src/app/favicon.ico/route.ts');
  const chart = read('apps/web/src/components/dashboard/order-chart.tsx');
  assert.doesNotMatch(favicon, /#f97316/iu);
  assert.match(favicon, /#2553c7/iu);
  assert.match(chart, /hsl\(var\(--primary\)\)/u);
  assert.doesNotMatch(chart, /hsl\(220,\s*90%,\s*56%\)/u);
});

test('UI-6b: monthly-summary converts non-CNY order revenue to CNY before computing estimatedGrossProfitCny', () => {
  const analytics = read('apps/server/src/routes/order/analytics.ts');
  assert.match(analytics, /currency:\s*true/u);
  assert.match(analytics, /validRevenueCny/u);
  assert.match(analytics, /rubToCnyRate/u);
});

test('UI-6c: dashboard cockpit surfaces overdue shipment & listing job alerts from /api/dashboard/stats', () => {
  const dashApi = read('apps/server/src/routes/dashboard.ts');
  const dashPage = read('apps/web/src/app/(dashboard)/page.tsx');
  assert.match(dashApi, /overdueOrders/u);
  assert.match(dashApi, /failedListingJobs/u);
  assert.match(dashPage, /overdueOrders/u);
  assert.match(dashPage, /failedListingJobs/u);
});

test('UI-6d: PlatformShopFilter uses mutually exclusive React popovers for both platform and shop (zero native select clash)', () => {
  const filter = read('apps/web/src/components/shops/platform-shop-filter.tsx');
  assert.doesNotMatch(filter, /<select\b/u);
  assert.match(filter, /platformOpen/u);
  assert.match(filter, /setPlatformOpen\(false\)/u);
});

test('UI-6e: SourceProductRow simplifies action buttons for jingpu-listed items while keeping workflow icons for unlisted items', () => {
  const row = read('apps/web/src/components/collect-source/source-product-row.tsx');
  assert.match(row, /directListing\.listed\s*\?/u);
  assert.match(row, /查看详情/u);
});
