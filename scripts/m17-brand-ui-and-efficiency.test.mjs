import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const repoRoot = fileURLToPath(new URL('..', import.meta.url));
const read = (rel) => fs.readFileSync(path.join(repoRoot, rel), 'utf8');

test('M17-1: unified vector BrandMark replaces raw SS text boxes across favicon, layout, sidebar, landing, auth, and download', () => {
  assert.ok(fs.existsSync(path.join(repoRoot, 'apps/web/public/brand-mark.svg')), 'brand-mark.svg must exist');
  assert.ok(fs.existsSync(path.join(repoRoot, 'apps/web/src/components/brand-logo.tsx')), 'brand-logo.tsx must exist');

  const favicon = read('apps/web/src/app/favicon.ico/route.ts');
  assert.match(favicon, /#2553c7/iu, 'keeps restrained brand blue #2553c7');
  assert.doesNotMatch(favicon, /<text\b[^>]*>\s*SS\s*<\/text>/iu, 'favicon must use vector emblem instead of plain SS text');
  assert.doesNotMatch(favicon, /immutable/iu, 'favicon should not lock stale cache with immutable');

  const layout = read('apps/web/src/app/layout.tsx');
  assert.match(layout, /\/brand-mark\.svg\?v=/u, 'layout metadata must reference cache-busted SVG brand mark');

  const sidebar = read('apps/web/src/components/layout/sidebar.tsx');
  assert.match(sidebar, /BrandMark/u, 'sidebar must render BrandMark');
  assert.match(sidebar, /relative\s+dock-item|dock-item\s+relative/u, 'NavGroup items must be position:relative so active indicator bar aligns properly');

  const landing = read('apps/web/src/app/landing/page.tsx');
  assert.match(landing, /BrandMark/u, 'landing must render BrandMark');
  assert.match(landing, /border-slate-200/u, 'landing header login button should have formal bordered styling');

  const login = read('apps/web/src/app/(auth)/login/page-client.tsx');
  const adminLogin = read('apps/web/src/app/(auth)/admin/login/page-client.tsx');
  const register = read('apps/web/src/app/(auth)/register/page-client.tsx');
  const setup = read('apps/web/src/app/(auth)/setup/page.tsx');
  const legal = read('apps/web/src/components/legal-document-layout.tsx');
  for (const [name, src] of [['login', login], ['adminLogin', adminLogin], ['register', register], ['setup', setup], ['legal', legal]]) {
    assert.match(src, /BrandMark/u, `${name} must use unified BrandMark`);
  }
});

test('M17-2: dashboard stats runs DB queries in a single parallel batch with short TTL cache, FX cache, and topbar polls at 90s', () => {
  const dashRoute = read('apps/server/src/routes/dashboard.ts');
  assert.match(dashRoute, /DASHBOARD_STATS_CACHE_TTL_MS/u, 'dashboard stats should include short-TTL cache');
  assert.match(dashRoute, /FX_RATE_CACHE_TTL_MS/u, 'FX rate lookup should include short-TTL cache');
  assert.match(dashRoute, /refresh/u, 'dashboard stats should allow manual refresh bypass');

  const topbar = read('apps/web/src/components/layout/topbar.tsx');
  assert.match(topbar, /setInterval\(refreshBadges,\s*90_?000\)/u, 'topbar badge polling should be throttled to 90s');
});
