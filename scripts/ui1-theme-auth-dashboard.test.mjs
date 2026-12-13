import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const repoRoot = process.cwd();
const read = (rel) => fs.readFileSync(path.join(repoRoot, rel), 'utf8');

test('UI-1a: middleware serves /admin/* directly on app host and consolidates legacy admin host onto app host', () => {
  const mw = read('apps/web/src/middleware.ts');
  assert.doesNotMatch(mw, /hostMatches\(host,\s*USER_HOSTNAME\)[\s\S]{0,260}redirectToHost\(request,\s*ADMIN_HOSTNAME/u);
  assert.match(mw, /hostMatches\(host,\s*ADMIN_HOSTNAME\)[\s\S]{0,260}redirectToHost\(request,\s*USER_HOSTNAME/u);
});

test('UI-1b: globals.css & sidebar use airy light modern palette (white sidebar + soft paper canvas + 3 selectable accents)', () => {
  const globals = read('apps/web/src/app/globals.css');
  const sidebar = read('apps/web/src/components/layout/sidebar.tsx');
  assert.match(globals, /--primary:\s*240 6% 10%;/u);
  assert.match(globals, /--background:\s*220 20% 97%;/u);
  assert.match(globals, /--sidebar:\s*0 0% 100%;/u);
  assert.doesNotMatch(globals, /247 82% 58%/u);
  assert.match(sidebar, /bg-\[hsl\(var\(--sidebar\)\)\]/u);
});

test('UI-1c: login, admin login, and selection-pool unify onto business slate-blue theme (zero beige/black-box/orange leftovers)', () => {
  const userLogin = read('apps/web/src/app/(auth)/login/page-client.tsx');
  const adminLogin = read('apps/web/src/app/(auth)/admin/login/page-client.tsx');
  const selectionPool = read('apps/web/src/app/(dashboard)/selection-pool/page.tsx');

  assert.doesNotMatch(userLogin, /bg-\[#fff7f0\]/u);
  assert.doesNotMatch(adminLogin, /from-slate-900 to-slate-700/u);
  assert.doesNotMatch(selectionPool, /border-orange-500|bg-orange-50\/40|text-orange-700|bg-orange-600/u);
});

test('UI-1d: dashboard homepage puts KPI cards, shop key banner, and OrderChart above the fold with collapsible onboarding', () => {
  const home = read('apps/web/src/app/(dashboard)/page.tsx');
  assert.match(home, /InvalidShopKeyBanner/u);
  assert.match(home, /<details\b/u);
  const chartIdx = home.indexOf('<OrderChart');
  const detailsIdx = home.indexOf('<details');
  assert.ok(chartIdx > 0 && detailsIdx > chartIdx, 'OrderChart should render above the collapsible onboarding guide');
});

test('UI-1e: topbar removes self-hosted balance clutter and labels the extension connection button', () => {
  const topbar = read('apps/web/src/components/layout/topbar.tsx');
  assert.doesNotMatch(topbar, /余额:\s*<span/u);
  assert.match(topbar, /连接扩展/u);
});
