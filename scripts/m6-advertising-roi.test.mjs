import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const repoRoot = fileURLToPath(new URL('..', import.meta.url));
const read = (rel) => fs.readFileSync(path.join(repoRoot, rel), 'utf8');

test('M6-a: server registers Ozon Performance advertising routes (/api/advertising) with encrypted credentials & CTR/CPC/ROI/ACOS metrics', () => {
  const routePath = path.join(repoRoot, 'apps/server/src/routes/advertising.ts');
  assert.ok(fs.existsSync(routePath), 'advertising.ts should exist');
  const route = fs.readFileSync(routePath, 'utf8');
  assert.match(route, /api-performance\.ozon\.ru/u);
  assert.match(route, /computeAdPerformanceMetrics/u);
  assert.match(route, /\/credentials/u);
  assert.match(route, /\/sync/u);

  const serverIndex = read('apps/server/src/index.ts');
  assert.match(serverIndex, /advertisingRoutes/u);
  assert.match(serverIndex, /\/api\/advertising/u);
});

test('M6-b: web exposes /advertising page with Ozon Performance auth, ROI/ACOS metrics, and sidebar entry', () => {
  const pagePath = path.join(repoRoot, 'apps/web/src/app/(dashboard)/advertising/page.tsx');
  assert.ok(fs.existsSync(pagePath), 'advertising/page.tsx should exist');
  const page = fs.readFileSync(pagePath, 'utf8');
  assert.match(page, /ACOS/u);
  assert.match(page, /ROI/u);
  assert.match(page, /\/api\/advertising/u);

  const sidebar = read('apps/web/src/components/layout/sidebar.tsx');
  assert.match(sidebar, /\/advertising/u);
});
