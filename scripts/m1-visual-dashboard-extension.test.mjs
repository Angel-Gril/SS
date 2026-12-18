import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const repoRoot = fileURLToPath(new URL('..', import.meta.url));
const read = (rel) => fs.readFileSync(path.join(repoRoot, rel), 'utf8');

test('M1-a: globals.css locks modern commercial light palette (#F5F7FB canvas + #2563EB business blue primary)', () => {
  const globals = read('apps/web/src/app/globals.css');
  assert.match(globals, /--primary:\s*221 83% 53%/u);
  assert.match(globals, /--background:\s*220 33% 97%/u);
});

test('M1-b: extension dialog removes retired BYOK scope, syncs topbar live status event, and fixes topbar wrapping', () => {
  const dialog = read('apps/web/src/components/extension-token-dialog.tsx');
  const topbar = read('apps/web/src/components/layout/topbar.tsx');
  const autoConnect = read('apps/web/src/components/extension-device-auto-connect.tsx');
  assert.doesNotMatch(dialog, /byok:media:ingest/u);
  assert.doesNotMatch(dialog, /BYOK 图片接收/u);
  assert.match(dialog, /ss-erp:extension-status-updated/u);
  assert.match(autoConnect, /ss-erp:extension-status-updated/u);
  assert.match(topbar, /ss-erp:extension-status-updated/u);
  assert.match(topbar, /whitespace-nowrap/u);
});

test('M1-c: dashboard exposes MoM KPIs, profit-ranking endpoint, dual-axis trend, todo center, and 5x2 Ozon ecosystem grid', () => {
  const route = read('apps/server/src/routes/dashboard.ts');
  const home = read('apps/web/src/app/(dashboard)/dashboard/page.tsx');
  const chart = read('apps/web/src/components/dashboard/order-chart.tsx');
  assert.match(route, /\/profit-ranking/u);
  assert.match(route, /monthRevenueCny/u);
  assert.match(route, /prevMonthOrderCount/u);
  assert.match(home, /今日待办/u);
  assert.match(home, /ProfitRankingCard/u);
  assert.match(home, /EcosystemGridCard/u);
  assert.match(chart, /天销售额|月销售额/u);
  assert.match(chart, /天客单价|月客单价/u);
  assert.ok(home.split(/\r?\n/).length < 600, `dashboard page.tsx should stay concise, got ${home.split(/\r?\n/).length}`);
});

test('M1-d: public landing page switches to bright commercial light theme, removes developer jargon, and includes comparison table + FAQ', () => {
  const landing = read('apps/web/src/app/landing/page.tsx');
  assert.doesNotMatch(landing, /Ed25519/u);
  assert.doesNotMatch(landing, /#060913/u);
  assert.match(landing, /#2563EB|bg-blue-600|text-blue-600/u);
  assert.match(landing, /常见问题|FAQ/u);
  assert.match(landing, /传统|对比/u);
  assert.match(landing, /<footer\b/u);
});
