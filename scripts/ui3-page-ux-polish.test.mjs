import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const repoRoot = process.cwd();
const read = (rel) => fs.readFileSync(path.join(repoRoot, rel), 'utf8');

test('UI-3a: PlatformShopFilter hides redundant platform dropdown for single-platform sellers and uses opaque z-50 popover', () => {
  const filter = read('apps/web/src/components/shops/platform-shop-filter.tsx');
  assert.match(filter, /distinctPlatforms\.length > 1/u);
  assert.match(filter, /z-50[\s\S]{0,80}bg-card/u);
});

test('UI-3b: /shops/ozon replaces ambiguous icon-only actions with clear text buttons and flags invalid API keys in red', () => {
  const shops = read('apps/web/src/app/(dashboard)/shops/ozon/page.tsx');
  assert.match(shops, /detectInvalidKeyShops/u);
  assert.match(shops, /凭证异常/u);
  assert.match(shops, /编辑凭证/u);
  assert.match(shops, /测试连接/u);
  assert.match(shops, /同步/u);
});

test('UI-3c: /orders/stats provides batch recompute for uncomputed months and inline row calculate button', () => {
  const stats = read('apps/web/src/app/(dashboard)/orders/stats/page.tsx');
  assert.match(stats, /handleBatchRecompute/u);
  assert.match(stats, /一键核算/u);
  assert.match(stats, /点击核算/u);
});

test('UI-3d: /selection-pool hands off SKUs directly to /collect/batch and /collect/batch pre-fills poolSkus', () => {
  const pool = read('apps/web/src/components/collect/selection-pool-panel.tsx');
  const batch = read('apps/web/src/app/(dashboard)/collect/batch/page.tsx');
  assert.match(pool, /\/collect\/batch\?poolSkus=/u);
  assert.match(pool, /批量改款上架/u);
  assert.match(batch, /poolSkus/u);
  assert.ok(batch.split(/\r?\n/).length < 650, `collect/batch/page.tsx must stay < 650 lines, got ${batch.split(/\r?\n/).length}`);
});
