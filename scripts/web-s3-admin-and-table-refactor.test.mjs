import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

function read(path) {
  return fs.readFileSync(path, 'utf8');
}

function lineCount(source) {
  return source.split(/\r?\n/).length;
}

test('admin sidebar groups 17 entries into daily top-level + collapsible drawers with zero broken links', () => {
  const sidebar = read('apps/web/src/components/layout/sidebar.tsx');

  // All 17 historical URLs must remain intact in sidebar and as real route files.
  const adminRoutes = [
    ['/admin/settings', 'apps/web/src/app/(dashboard)/admin/settings/page.tsx'],
    ['/admin/users', 'apps/web/src/app/(dashboard)/admin/users/page.tsx'],
    ['/admin/accounts', 'apps/web/src/app/(dashboard)/admin/accounts/page.tsx'],
    ['/admin/payments', 'apps/web/src/app/(dashboard)/admin/payments/page.tsx'],
    ['/admin/announcements', 'apps/web/src/app/(dashboard)/admin/announcements/page.tsx'],
    ['/admin/dashboard-content', 'apps/web/src/app/(dashboard)/admin/dashboard-content/page.tsx'],
    ['/admin/solo-billing', 'apps/web/src/app/(dashboard)/admin/solo-billing/page.tsx'],
    ['/admin/service-tags', 'apps/web/src/app/(dashboard)/admin/service-tags/page.tsx'],
    ['/admin/fee-templates', 'apps/web/src/app/(dashboard)/admin/fee-templates/page.tsx'],
    ['/admin/warehouse-templates', 'apps/web/src/app/(dashboard)/admin/warehouse-templates/page.tsx'],
    ['/admin/ozon-pickup-points', 'apps/web/src/app/(dashboard)/admin/ozon-pickup-points/page.tsx'],
    ['/domestic-addresses', 'apps/web/src/app/(dashboard)/domestic-addresses/page.tsx'],
    ['/admin/ops', 'apps/web/src/app/(dashboard)/admin/ops/page.tsx'],
    ['/admin/integrations', 'apps/web/src/app/(dashboard)/admin/integrations/page.tsx'],
    ['/admin/security', 'apps/web/src/app/(dashboard)/admin/security/page.tsx'],
    ['/admin/ozon-probe', 'apps/web/src/app/(dashboard)/admin/ozon-probe/page.tsx'],
    ['/admin/logistics-rules', 'apps/web/src/app/(dashboard)/admin/logistics-rules/page.tsx'],
  ];

  for (const [href, filePath] of adminRoutes) {
    assert.ok(sidebar.includes(`'${href}'`), `sidebar must retain route ${href}`);
    assert.ok(fs.existsSync(filePath), `route file must exist for zero broken links: ${filePath}`);
  }

  assert.match(sidebar, /collapsibleGroup:\s*'业务与物流配置'/);
  assert.match(sidebar, /collapsibleGroup:\s*'运维与诊断工具'/);
  assert.match(sidebar, /function CollapsibleSubGroup\(/);
  assert.match(sidebar, /if \(hasActiveChild\) setExpanded\(true\)/);
});

test('admin/settings converges to 1-screen daily switches + collapsed ops tools and stays slim', () => {
  const pageClient = read('apps/web/src/app/(dashboard)/admin/settings/page-client.tsx');
  const dailySwitches = read('apps/web/src/components/admin/settings/daily-quick-switches.tsx');
  const aiPanel = read('apps/web/src/components/admin/settings/ai-settings-panel.tsx');

  assert.ok(
    lineCount(pageClient) < 600,
    `admin/settings/page-client.tsx should be slim (<600 lines), got ${lineCount(pageClient)}`,
  );
  assert.match(pageClient, /<ExtensionSimpleQuotaControls\s*\/>/);
  assert.match(pageClient, /<DailyQuickSwitches/);
  assert.match(pageClient, /<OpsToolsQuickBar\s*\/>/);
  assert.match(pageClient, /<details id="settings-ops-tools-section" className="group/);
  assert.doesNotMatch(pageClient, /<details[^>]*\bopen\b/, 'ops section must stay collapsed by default');
  assert.doesNotMatch(aiPanel, /<details[^>]*\bopen\b/, 'AI panel must stay collapsed by default');

  assert.match(dailySwitches, /日常高频开关（1 屏速控）/);
  assert.match(dailySwitches, /maintenance_enabled/);
  assert.match(dailySwitches, /sync_auto_orders_enabled/);
  assert.match(dailySwitches, /sync_auto_products_enabled/);
  for (const href of ['/admin/ops', '/admin/integrations', '/admin/security', '/admin/ozon-probe']) {
    assert.ok(dailySwitches.includes(`'${href}'`), `ops quick bar should link to ${href}`);
  }
});

test('orders page isolates row and filter input state to prevent full-table re-renders', () => {
  const page = read('apps/web/src/app/(dashboard)/orders/page.tsx');
  const row = read('apps/web/src/components/orders/order-row.tsx');
  const filterBar = read('apps/web/src/components/orders/order-filter-bar.tsx');

  assert.ok(
    lineCount(page) < 900,
    `orders/page.tsx should be slim (<900 lines), got ${lineCount(page)}`,
  );
  assert.match(row, /export const OrderTableRow = memo\(/);
  assert.match(row, /userColorTagMap\.get\(/);
  assert.match(row, /serviceTagMap\.get\(/);
  assert.match(filterBar, /export const OrderFilterBar = memo\(/);
  assert.match(filterBar, /useState\(search\)/);
  assert.doesNotMatch(page, /const \[searchInput, setSearchInput\]/, 'searchInput must live inside OrderFilterBar');
  assert.doesNotMatch(page, /const \[savedFilterName, setSavedFilterName\]/, 'savedFilterName must live inside OrderFilterBar');
  assert.match(page, /new Map\(userColorTags\.map/);
  assert.match(page, /new Map\(serviceTags\.map/);
  assert.match(page, /\{detailOrderId && \(\s*<OrderDetailDialog/);
  assert.match(page, /\{batchTagDialogOpen && \(/);
});

test('products page isolates inline price/stock editing and search/pagination inputs per row/control', () => {
  const page = read('apps/web/src/app/(dashboard)/products/page.tsx');
  const row = read('apps/web/src/components/products/product-row.tsx');

  assert.ok(
    lineCount(page) < 850,
    `products/page.tsx should be slim (<850 lines), got ${lineCount(page)}`,
  );
  assert.match(row, /export const ProductTableRow = memo\(/);
  assert.match(row, /const \[editingPrice, setEditingPrice\] = useState\(false\)/);
  assert.match(row, /const \[priceForm, setPriceForm\] = useState<InlinePriceForm>/);
  assert.match(row, /const \[editingStock, setEditingStock\] = useState\(false\)/);
  assert.match(row, /const \[stockValue, setStockValue\] = useState\(''\)/);

  assert.doesNotMatch(page, /const \[editingPrice, setEditingPrice\]/, 'inline price editing must not live at page level');
  assert.doesNotMatch(page, /const \[priceForm, setPriceForm\]/, 'priceForm must not live at page level');
  assert.doesNotMatch(page, /const \[editingStock, setEditingStock\]/, 'inline stock editing must not live at page level');
  assert.doesNotMatch(page, /const \[stockValue, setStockValue\]/, 'stockValue must not live at page level');
  const filterBar = read('apps/web/src/components/products/product-filter-bar.tsx');
  assert.match(filterBar, /export const ProductSearchForm = memo\(/);
  assert.match(filterBar, /export const ProductPaginationBar = memo\(/);
  assert.match(filterBar, /export const ProductFilterCard = memo\(/);
  assert.match(page, /\{detailProductId && \(/);
  assert.match(page, /\{batchPriceOpen && \(/);
});
