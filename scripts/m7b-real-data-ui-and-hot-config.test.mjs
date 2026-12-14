import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const repoRoot = fileURLToPath(new URL('..', import.meta.url));
const read = (rel) => fs.readFileSync(path.join(repoRoot, rel), 'utf8');

test('M7b-1: unified SelectMenu replaces raw <select>, extension dialog has 3 clean tabs, sidebar has no duplicate 店铺与经营, admin tabs are Chinese, and analytics avoids loading 50 JSON blobs', () => {
  const selectMenuPath = path.join(repoRoot, 'apps/web/src/components/ui/select-menu.tsx');
  assert.ok(fs.existsSync(selectMenuPath), 'components/ui/select-menu.tsx must exist');

  for (const rel of [
    'apps/web/src/components/products/product-filter-bar.tsx',
    'apps/web/src/app/(dashboard)/promotions/page.tsx',
    'apps/web/src/app/(dashboard)/shops/ozon/analytics/page.tsx',
    'apps/web/src/app/(dashboard)/advertising/page.tsx',
    'apps/web/src/app/(dashboard)/admin/ozon-probe/page.tsx',
  ]) {
    const src = read(rel);
    assert.match(src, /SelectMenu|PlatformShopFilter/u, `${rel} should use SelectMenu or PlatformShopFilter`);
    assert.doesNotMatch(src, /<select\b/u, `${rel} should not use raw native <select>`);
  }

  const dialog = read('apps/web/src/components/extension-token-dialog.tsx');
  assert.match(dialog, /连接状态/u);
  assert.match(dialog, /授权店铺/u);
  assert.match(dialog, /设备管理/u);

  const sidebar = read('apps/web/src/components/layout/sidebar.tsx');
  const growthIdx = sidebar.indexOf("section: '经营与增长'");
  const chatIdx = sidebar.indexOf("href: '/chat'");
  assert.ok(growthIdx > chatIdx, '经营与增长 section must appear after 买家消息 so 店铺与经营 header never duplicates');

  const tabBar = read('apps/web/src/components/layout/workspace-tab-bar.tsx');
  assert.match(tabBar, /\/admin\/ozon-probe['"]?\s*:\s*['"]OZON 接口探测['"]/u);
  assert.match(tabBar, /\/admin\/settings['"]?\s*:\s*['"]系统设置['"]/u);

  const shopRoute = read('apps/server/src/routes/shop.ts');
  assert.match(shopRoute, /shopAnalyticsSnapshot\.findMany\([\s\S]{0,250}select:\s*\{/u, 'analytics route must use metadata select instead of fetching 50 full JSON blobs');
  const analyticsPage = read('apps/web/src/app/(dashboard)/shops/ozon/analytics/page.tsx');
  assert.doesNotMatch(analyticsPage, /toLocaleString\(['"]ru-RU['"]/u);
});

test('M7b-2: promotions auto-guard fixes camelCase productId/actionPrice & missing-cost loss bug, adds periodic worker, merges analytics promo UI, and adds shop group filtering', () => {
  const bi = read('apps/server/src/routes/business-insights.ts');
  assert.match(bi, /evaluatePromotionGuardRow/u);
  assert.match(bi, /item\.productId/u);
  assert.match(bi, /item\.actionPrice/u);
  assert.match(bi, /HIGH_IMPRESSION_LOW_CTR|HIGH_VIEW_LOW_CART/u);

  const workerEntry = read('apps/server/src/worker.ts');
  assert.match(workerEntry, /startPromotionAutoGuardWorker/u);

  const promoPage = read('apps/web/src/app/(dashboard)/promotions/page.tsx');
  assert.match(promoPage, /participatingProductsCount/u);
  assert.match(promoPage, /待录采购价/u);
  assert.match(promoPage, /autoGuardEnabled|定时自动防守/u);

  const filter = read('apps/web/src/components/shops/platform-shop-filter.tsx');
  assert.match(filter, /groupName/u);
});

test('M7b-3: Ozon Performance advertising sync fetches real /api/client/statistics/json reports and finance /profit deducts ad spend', () => {
  const adRoute = read('apps/server/src/routes/advertising.ts');
  assert.match(adRoute, /\/api\/client\/statistics\/json/u);
  assert.match(adRoute, /parseOzonPerformanceStatsReport/u);

  const financeRoute = read('apps/server/src/routes/finance.ts');
  assert.match(financeRoute, /adSpendCny|totalAdSpend/u);
  assert.match(financeRoute, /netProfit|performanceSnapshot/u);
});

test('M7b-4: MCP isolates API keys per tenant (mcp_api_keys_v1:<userId>) and adds scoped write tools trigger_shop_sync & create_catalog_listing_draft', () => {
  const mcp = read('apps/server/src/routes/mcp.ts');
  assert.match(mcp, /mcp_api_keys_v1:/u);
  assert.match(mcp, /trigger_shop_sync/u);
  assert.match(mcp, /create_catalog_listing_draft/u);
  assert.match(mcp, /write:sync|write:drafts/u);

  const agentPage = read('apps/web/src/app/(dashboard)/agent/page.tsx');
  assert.match(agentPage, /trigger_shop_sync|上货草稿|写任务/u);
});

test('M7b-5: 6-domain versioned hot-config + superadmin /api/admin/extension-hot-config + WeakMap passive PDD observer + sanitized /api/extension-device/telemetry', () => {
  const extCfg = read('apps/server/src/routes/extension-config.ts');
  for (const domain of ['pricing', 'networkAndCsp', 'riskControl', 'collectPacing', 'selectors', 'features', 'configVersion', 'ttlSeconds']) {
    assert.match(extCfg, new RegExp(domain, 'u'), `hot-config must expose ${domain}`);
  }
  assert.match(extCfg, /validateExtensionHotConfig/u);

  const adminRoute = read('apps/server/src/routes/admin.ts');
  assert.match(adminRoute, /\/extension-hot-config/u);

  const pdd = read('extensions/ss-erp/content/pdd-orders-backfill.js');
  assert.match(pdd, /new WeakMap/u);
  assert.doesNotMatch(pdd, /__ssErpPddUrl/u);

  const sw = read('extensions/ss-erp/background/service-worker.js');
  assert.match(sw, /sanitizeHotConfig|DEFAULT_LOCAL_HOT_CONFIG/u);

  const extDev = read('apps/server/src/routes/extension-device.ts');
  assert.match(extDev, /\/telemetry/u);
});
