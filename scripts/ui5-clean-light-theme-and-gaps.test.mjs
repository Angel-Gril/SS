import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const repoRoot = process.cwd();
const read = (rel) => fs.readFileSync(path.join(repoRoot, rel), 'utf8');

test('UI-5a: light modern theme uses airy white sidebar (#FFFFFF), soft paper canvas, and selectable A/B/C accents (no pitch-black sidebar)', () => {
  const globals = read('apps/web/src/app/globals.css');
  const sidebar = read('apps/web/src/components/layout/sidebar.tsx');
  const landing = read('apps/web/src/app/landing/page.tsx');

  assert.match(globals, /--primary:\s*240 6% 10%;/u);
  assert.match(globals, /--primary:\s*221 68% 46%;/u);
  assert.match(globals, /--background:\s*220 20% 97%;/u);
  assert.match(globals, /--sidebar:\s*0 0% 100%;/u);
  assert.doesNotMatch(globals, /--sidebar:\s*222 47% 11%;/u);
  assert.doesNotMatch(sidebar, /border-slate-800/u);
  assert.doesNotMatch(landing, /bg-slate-900/u);
});

test('UI-5b: sidebar provides clean 运营工作台 / 系统管理 workspace switcher for ADMIN users', () => {
  const sidebar = read('apps/web/src/components/layout/sidebar.tsx');
  assert.match(sidebar, /运营工作台/u);
  assert.match(sidebar, /系统管理/u);
  assert.match(sidebar, /workspaceMode/u);
});

test('UI-5c: topbar displays live extension connection status pill (扩展已连 / 连接扩展)', () => {
  const topbar = read('apps/web/src/components/layout/topbar.tsx');
  assert.match(topbar, /ss-erp:extension-device-status/u);
  assert.match(topbar, /扩展已连/u);
  assert.match(topbar, /连接扩展/u);
});

test('UI-5d: zero stray hardcoded orange/purple/violet leftovers across active dashboard pages & components', () => {
  const files = [
    'apps/web/src/app/(dashboard)/listing/page.tsx',
    'apps/web/src/components/collect/collect-item-card.tsx',
    'apps/web/src/components/collect/collect-dialogs.tsx',
    'apps/web/src/components/collect-batch/batch-item-rows.tsx',
    'apps/web/src/components/orders/order-pipeline-bar.tsx',
    'apps/web/src/app/(dashboard)/orders/ship/page.tsx',
    'apps/web/src/app/(dashboard)/finance/page.tsx',
    'apps/web/src/app/(dashboard)/ozon-pickup-points/page.tsx',
    'apps/web/src/app/(dashboard)/domestic-addresses/page.tsx',
    'apps/web/src/app/(dashboard)/provider/page.tsx',
    'apps/web/src/app/(dashboard)/provider-invites/page.tsx',
    'apps/web/src/app/(dashboard)/user-color-tags/page.tsx',
    'apps/web/src/app/(dashboard)/warehouse/page.tsx',
    'apps/web/src/app/(dashboard)/warehouses/page.tsx',
    'apps/web/src/app/(dashboard)/warehouse-commands/page.tsx',
    'apps/web/src/app/(dashboard)/admin/warehouse-commands/page.tsx',
    'apps/web/src/app/(dashboard)/admin/warehouse-templates/page.tsx',
    'apps/web/src/app/(dashboard)/admin/solo-billing/page.tsx',
    'apps/web/src/components/legal-document-layout.tsx',
  ];
  const strayRe = /bg-orange-|text-orange-|border-orange-|bg-purple-|text-purple-|bg-violet-|text-violet-|bg-\[#fff/u;
  for (const rel of files) {
    assert.doesNotMatch(read(rel), strayRe, `${rel} should not contain stray orange/purple/violet/beige classes`);
  }
});

test('UI-5e: /shops/ozon offers one-click check-all credentials button and /orders/stats shows real-time estimated gross profit', () => {
  const shopsPage = read('apps/web/src/app/(dashboard)/shops/ozon/page.tsx');
  assert.match(shopsPage, /handleTestAll/u);
  assert.match(shopsPage, /检测全部凭证/u);

  const analyticsRoute = read('apps/server/src/routes/order/analytics.ts');
  assert.match(analyticsRoute, /purchaseCostCny/u);
  assert.match(analyticsRoute, /estimatedGrossProfitCny/u);

  const statsPage = read('apps/web/src/app/(dashboard)/orders/stats/page.tsx');
  assert.match(statsPage, /estimatedGrossProfitCny/u);
  assert.match(statsPage, /预估毛利/u);
});
