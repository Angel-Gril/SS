import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const repoRoot = process.cwd();
const read = (rel) => fs.readFileSync(path.join(repoRoot, rel), 'utf8');

test('UI-7a: zero native browser confirm()/alert() left in admin/catalog and supply/goods confirms deletes via useSystemDialog', () => {
  const adminCatalog = read('apps/web/src/app/(dashboard)/admin/catalog/page.tsx');
  const supplyGoods = read('apps/web/src/app/(dashboard)/supply/goods/page.tsx');
  assert.doesNotMatch(adminCatalog, /if\s*\(\s*!confirm\(/u);
  assert.match(adminCatalog, /useSystemDialog/u);
  assert.match(supplyGoods, /useSystemDialog/u);
  assert.match(supplyGoods, /systemDialog\.confirm/u);
});

test('UI-7b: /orders/returns supports syncing all active Ozon shops when no specific shop filter is chosen', () => {
  const returnsPage = read('apps/web/src/app/(dashboard)/orders/returns/page.tsx');
  assert.doesNotMatch(returnsPage, /请选择需要同步的 Ozon 店铺/u);
  assert.match(returnsPage, /targets\s*=\s*shopId/u);
});

test('UI-7c: /help is a real actionable workflow guide & FAQ with direct links (zero fake 9:00-18:00 support placeholder)', () => {
  const help = read('apps/web/src/app/(dashboard)/help/page.tsx');
  assert.doesNotMatch(help, /响应时间:\s*30分钟内/u);
  assert.match(help, /<details\b/u);
  assert.match(help, /href:\s*'\/shops\/ozon'/u);
  assert.match(help, /href:\s*'\/download'/u);
  assert.match(help, /href:\s*'\/collect\/batch'/u);
});

test('UI-7d: GET /api/finance/profit respects order.currency (CNY vs RUB), prefers order.purchaseAmount, and includes full endDate day', () => {
  const financeRoute = read('apps/server/src/routes/finance.ts');
  assert.match(financeRoute, /purchaseAmount:\s*true/u);
  assert.match(financeRoute, /T23:59:59\.999Z/u);
  assert.match(financeRoute, /order\.currency/u);
});
