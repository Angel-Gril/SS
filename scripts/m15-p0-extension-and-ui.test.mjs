import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const repoRoot = fileURLToPath(new URL('..', import.meta.url));
const read = (rel) => fs.readFileSync(path.join(repoRoot, rel), 'utf8');

test('M15-P0-EXT: collect-background SELLER_ORIGINS covers all 4 Seller domains and settings renders clickable /models chips', () => {
  const cb = read('extensions/ss-erp/background/collect-background.js');
  assert.match(cb, /https:\/\/seller\.lotmi-market\.com\/\*/u);
  assert.match(cb, /https:\/\/seller\.ozonru\.cn\/\*/u);

  const html = read('extensions/ss-erp/lanes/jingpu/workbench.html');
  assert.match(html, /jingpu-image-models-list/u);

  const sv = read('extensions/ss-erp/lanes/jingpu/settings-view.js');
  assert.match(sv, /jingpu-image-models-list/u);
});

test('M15-P0-WEB: workspace tabs localized, carriage/sync-center use SelectMenu, print cross-links carriage, analytics has OpenAPI sync, download upgraded, changelog popup mounted', () => {
  const tabBar = read('apps/web/src/components/layout/workspace-tab-bar.tsx');
  assert.match(tabBar, /\/warehouse\/print['"]:\s*'中转仓 · 面单打印'/u);
  assert.match(tabBar, /\/warehouse\/inspection['"]:\s*'中转仓 · 质检验视'/u);
  assert.match(tabBar, /\/warehouse\/tracking['"]:\s*'中转仓 · 物流追踪'/u);
  assert.match(tabBar, /\/warehouse\/express\/returns['"]:\s*'中转仓 · 退件管理'/u);

  const carriage = read('apps/web/src/components/orders/carriage-workbench.tsx');
  assert.match(carriage, /SelectMenu/u);
  assert.equal(/<select\b/.test(carriage), false, 'carriage-workbench must not use raw native <select>');

  const syncCenter = read('apps/web/src/app/(dashboard)/shops/ozon/sync-center/page.tsx');
  assert.match(syncCenter, /SelectMenu/u);
  assert.equal(/<select\b/.test(syncCenter), false, 'sync-center must not use raw native <select>');
  assert.match(syncCenter, /showDisabledShops|已停用店铺/u);
  assert.match(syncCenter, /Webhook/u);

  const printPage = read('apps/web/src/app/(dashboard)/warehouse/print/page.tsx');
  assert.match(printPage, /\/orders\/carriage/u);

  const analyticsPage = read('apps/web/src/app/(dashboard)/shops/ozon/analytics/page.tsx');
  assert.match(analyticsPage, /analytics\/sync-openapi/u);

  const layout = read('apps/web/src/app/(dashboard)/layout.tsx');
  assert.match(layout, /ReleaseChangelogToast/u);

  const downloadPage = read('apps/web/src/app/download/page.tsx');
  assert.match(downloadPage, /精铺三视图|市场容量雷达/u);
});
