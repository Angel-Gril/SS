import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const repoRoot = fileURLToPath(new URL('..', import.meta.url));
const read = (rel) => fs.readFileSync(path.join(repoRoot, rel), 'utf8');

test('M4-a: server registers business-insights routes covering diagnosis engine, auto-guard promotions, relist, and shop groups', () => {
  const routePath = path.join(repoRoot, 'apps/server/src/routes/business-insights.ts');
  assert.ok(fs.existsSync(routePath), 'business-insights.ts should exist');
  const route = fs.readFileSync(routePath, 'utf8');
  assert.match(route, /\/diagnoses/u);
  assert.match(route, /\/promotions\/auto-guard/u);
  assert.match(route, /\/relist/u);
  assert.match(route, /\/shop-groups/u);

  const serverIndex = read('apps/server/src/index.ts');
  assert.match(serverIndex, /businessInsightsRoutes/u);
  assert.match(serverIndex, /\/api\/business-insights/u);
});

test('M4-b: web exposes /business-insights and /promotions pages and sidebar links under 店铺与经营', () => {
  const biPath = path.join(repoRoot, 'apps/web/src/app/(dashboard)/business-insights/page.tsx');
  const promoPath = path.join(repoRoot, 'apps/web/src/app/(dashboard)/promotions/page.tsx');
  assert.ok(fs.existsSync(biPath), 'business-insights/page.tsx should exist');
  assert.ok(fs.existsSync(promoPath), 'promotions/page.tsx should exist');
  const bi = fs.readFileSync(biPath, 'utf8');
  const promo = fs.readFileSync(promoPath, 'utf8');
  assert.match(bi, /经营诊断/u);
  assert.match(bi, /下架重上/u);
  assert.match(bi, /店铺分组/u);
  assert.match(promo, /自动踢出亏本促销|亏本促销/u);
  assert.match(promo, /最低毛利率/u);

  const sidebar = read('apps/web/src/components/layout/sidebar.tsx');
  assert.match(sidebar, /\/business-insights/u);
  assert.match(sidebar, /\/promotions/u);
});
