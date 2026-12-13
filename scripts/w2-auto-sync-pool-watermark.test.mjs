import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const repoRoot = fileURLToPath(new URL('..', import.meta.url));
const read = (rel) => fs.readFileSync(path.join(repoRoot, rel), 'utf8');

test('W2-a: Ozon shop create, test, and empty warehouse list auto-sync warehouses via shared service', () => {
  const servicePath = path.join(repoRoot, 'apps/server/src/services/ozon-warehouse-sync.ts');
  assert.ok(fs.existsSync(servicePath), 'ozon-warehouse-sync.ts service should exist');
  const service = fs.readFileSync(servicePath, 'utf8');
  assert.match(service, /export async function syncOzonShopWarehouses/u);
  assert.match(service, /client\.getWarehouseList\(\)/u);

  const shopRoute = read('apps/server/src/routes/shop.ts');
  assert.match(shopRoute, /syncOzonShopWarehouses/u);
  // POST / auto-syncs OZON shops
  const createBlock = shopRoute.slice(shopRoute.indexOf("app.post('/',"), shopRoute.indexOf("app.post('/:id/test'"));
  assert.match(createBlock, /syncOzonShopWarehouses/u);
  // POST /:id/test auto-syncs on success
  const testBlock = shopRoute.slice(shopRoute.indexOf("app.post('/:id/test'"), shopRoute.indexOf("app.put('/:id'"));
  assert.match(testBlock, /syncOzonShopWarehouses/u);
  // GET /:id/warehouses auto-syncs when empty for ACTIVE OZON shop
  const listWhBlock = shopRoute.slice(shopRoute.indexOf("app.get('/:id/warehouses'"), shopRoute.indexOf("app.get('/:id/delivery-points'"));
  assert.match(listWhBlock, /warehouses\.length === 0/u);
  assert.match(listWhBlock, /syncOzonShopWarehouses/u);
});

test('W2-b: watermark uses atomic temp-file rename and /watermarked 404 sets no-store headers against CDN caching', () => {
  const wm = read('apps/server/src/services/watermark.ts');
  assert.match(wm, /renameSync/u);
  assert.match(wm, /\.tmp\./u);

  const serverIndex = read('apps/server/src/index.ts');
  assert.match(serverIndex, /function setNoStoreHeaders/u);
  assert.match(serverIndex, /CDN-Cache-Control/u);
  assert.match(serverIndex, /Cloudflare-CDN-Cache-Control/u);
  const wmRoute = serverIndex.slice(serverIndex.indexOf("app.get('/watermarked/:filename'"), serverIndex.indexOf("app.get('/uploads/:filename'"));
  assert.match(wmRoute, /setNoStoreHeaders\(reply\)/u);
});

test('W2-c: selection pool is merged into /collect?tab=pool via SelectionPoolPanel while collect/page.tsx stays < 1000 lines', () => {
  const panelPath = path.join(repoRoot, 'apps/web/src/components/collect/selection-pool-panel.tsx');
  assert.ok(fs.existsSync(panelPath), 'selection-pool-panel.tsx should exist');
  const panel = fs.readFileSync(panelPath, 'utf8');
  assert.match(panel, /export function SelectionPoolPanel/u);
  assert.match(panel, /onHandoffToCollect/u);

  const collectPage = read('apps/web/src/app/(dashboard)/collect/page.tsx');
  assert.match(collectPage, /SelectionPoolPanel/u);
  assert.match(collectPage, /tab.*pool|activeTab/u);
  assert.ok(
    collectPage.split(/\r?\n/).length < 1000,
    `collect/page.tsx must stay < 1000 lines, got ${collectPage.split(/\r?\n/).length}`,
  );

  const tabs = read('apps/web/src/components/collect-workflow-tabs.tsx');
  assert.match(tabs, /href:\s*'\/collect\?tab=pool'/u);
});
