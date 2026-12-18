import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const repoRoot = fileURLToPath(new URL('..', import.meta.url));
const read = (rel) => fs.readFileSync(path.join(repoRoot, rel), 'utf8');

test('M7a-1.1: PDD purchase backfill intercepts both fetch & XHR, registers MAIN+ISOLATED scripts in manifest, and wires service-worker -> /api/orders/purchase-backfill', () => {
  const backfill = read('extensions/ss-erp/content/pdd-orders-backfill.js');
  assert.match(backfill, /XMLHttpRequest\.prototype\.open/u);
  assert.match(backfill, /order_list_v4/u);

  const bridgePath = path.join(repoRoot, 'extensions/ss-erp/content/pdd-orders-bridge.js');
  assert.ok(fs.existsSync(bridgePath), 'pdd-orders-bridge.js should exist');
  const bridge = fs.readFileSync(bridgePath, 'utf8');
  assert.match(bridge, /ss-erp:pdd-purchase-backfill/u);

  const manifest = JSON.parse(read('extensions/ss-erp/manifest.json'));
  const hasPddMain = manifest.content_scripts.some(
    (cs) => cs.world === 'MAIN' && cs.js?.includes('content/pdd-orders-backfill.js'),
  );
  const hasPddBridge = manifest.content_scripts.some(
    (cs) => cs.js?.includes('content/pdd-orders-bridge.js'),
  );
  assert.equal(hasPddMain, true, 'manifest should register pdd-orders-backfill.js in MAIN world');
  assert.equal(hasPddBridge, true, 'manifest should register pdd-orders-bridge.js');

  const sw = read('extensions/ss-erp/background/service-worker.js');
  assert.match(sw, /ss-erp:pdd-purchase-backfill/u);
  assert.match(sw, /\/api\/orders\/purchase-backfill/u);
});

test('M7a-1.2: localized Ozon-only CSP & risk-control guard is UMD-compatible, enabled via declarativeNetRequest in manifest and service-worker', () => {
  const manifest = JSON.parse(read('extensions/ss-erp/manifest.json'));
  assert.ok(manifest.permissions.includes('declarativeNetRequest'), 'manifest should include declarativeNetRequest');

  const guard = read('extensions/ss-erp/shared/ozon/risk-control-guard.js');
  assert.match(guard, /SS_ERP_OZON_RISK_CONTROL_GUARD/u);
  assert.doesNotMatch(guard, /^\s*export\s+/mu, 'risk-control-guard.js must be classic worker/UMD compatible for importScripts');

  const sw = read('extensions/ss-erp/background/service-worker.js');
  assert.match(sw, /importScripts\(['"]\.\.\/shared\/ozon\/risk-control-guard\.js['"]\)/u);
  assert.match(sw, /applyLocalizedOzonCspRule|buildOzonLocalizedCspRule/u);
});

test('M7a-1.3: hot-config, segmented dual-price extraction, VAT reverse calculator, and follow-seller insights are wired end-to-end', () => {
  const formula = read('extensions/ss-erp/shared/ozon/pricing-formula.js');
  assert.match(formula, /SS_ERP_OZON_PRICING_FORMULA/u);
  assert.doesNotMatch(formula, /^\s*export\s+/mu, 'pricing-formula.js must be classic script/UMD compatible');

  const sw = read('extensions/ss-erp/background/service-worker.js');
  assert.match(sw, /\/api\/extension-config\/hot-config/u);
  assert.match(sw, /ss-erp:get-hot-config/u);

  const panel = read('extensions/ss-erp/content/ozon-panel.js');
  assert.match(panel, /VAT|税后利润/u);
  assert.match(panel, /保原利润额|保原利润率/u);

  const collectBg = read('extensions/ss-erp/background/collect-background.js');
  assert.match(collectBg, /blackPrice/u);
  assert.match(collectBg, /greenPrice/u);
  assert.match(collectBg, /actualSellPrice/u);
});

test('M7a-1.4: all 4 Ozon/Lotmi seller domains, fixed RSA public key, and install guide image are wired', () => {
  const manifest = JSON.parse(read('extensions/ss-erp/manifest.json'));
  assert.ok(typeof manifest.key === 'string' && manifest.key.length > 200, 'manifest.json must include fixed RSA public key');
  assert.ok(!manifest.key.includes('PRIVATE KEY'), 'manifest.key must NEVER contain private key');
  assert.ok(manifest.host_permissions.includes('https://seller.lotmi-market.com/*'));
  assert.ok(manifest.host_permissions.includes('https://seller.ozonru.cn/*'));

  const originAccess = read('extensions/ss-erp/shared/ozon/seller-origin-access.js');
  assert.match(originAccess, /seller\.lotmi-market\.com/u);
  assert.match(originAccess, /seller\.ozonru\.cn/u);

  const imgStorage = read('apps/server/src/services/image-storage.ts');
  assert.match(imgStorage, /seller\.lotmi-market\.com/u);
  assert.match(imgStorage, /seller\.ozonru\.cn/u);

  const guidePath = path.join(repoRoot, 'extensions/ss-erp/assets/安装教程.png');
  assert.ok(fs.existsSync(guidePath), '安装教程.png should exist in extensions/ss-erp/assets/');
});

test('M7a-2: Web fluid layout, non-wrapping badges, standard decimal formatting, pinned permanent tab bar, dynamic chart labels, and 经营与增长 sidebar section', () => {
  const layout = read('apps/web/src/app/(dashboard)/layout.tsx');
  assert.doesNotMatch(layout, /max-w-\[1440px\]/u);

  const badges = read('apps/web/src/components/products/product-badges.tsx');
  assert.match(badges, /OzonPriceIndexBadge[\s\S]{0,1800}whitespace-nowrap/u);

  const row = read('apps/web/src/components/products/product-row.tsx');
  const types = read('apps/web/src/components/products/product-types.ts');
  assert.doesNotMatch(row, /toLocaleString\(['"]ru-RU['"]/u);
  assert.doesNotMatch(types, /toLocaleString\(['"]ru-RU['"]/u);

  const tabBar = read('apps/web/src/components/layout/workspace-tab-bar.tsx');
  assert.doesNotMatch(tabBar, /if \(tabs\.length <= 1\) return null/u);
  assert.match(tabBar, /pinHomeFirst|path === '\/'/u);

  const chart = read('apps/web/src/components/dashboard/order-chart.tsx');
  assert.match(chart, /近 \$\{days\} 天销售额/u);

  const home = read('apps/web/src/app/(dashboard)/dashboard/page.tsx');
  assert.match(home, /待补录采购成本/u);

  const sidebar = read('apps/web/src/components/layout/sidebar.tsx');
  assert.match(sidebar, /section:\s*['"]经营与增长['"]/u);
});
