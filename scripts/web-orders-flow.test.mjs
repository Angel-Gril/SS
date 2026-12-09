import assert from 'node:assert/strict';
import fs from 'node:fs';

const ordersPage = [
  'apps/web/src/app/(dashboard)/orders/page.tsx',
  'apps/web/src/components/orders/order-types.ts',
  'apps/web/src/components/orders/order-filter-bar.tsx',
  'apps/web/src/components/orders/order-row.tsx',
].map((file) => fs.readFileSync(file, 'utf8')).join('\n');
const logisticsPage = fs.readFileSync('apps/web/src/app/(dashboard)/orders/logistics/page.tsx', 'utf8');

assert.match(
  ordersPage,
  /fulfillmentStage/,
  'orders page should send the selected fulfillment stage to the orders API',
);
assert.match(
  ordersPage,
  /warehouse_processing/,
  'orders page should expose the merged warehouse processing stage key',
);
assert.match(
  ordersPage,
  /仓库处理/,
  'orders page should display the merged warehouse processing stage label',
);
assert.match(
  ordersPage,
  /采购备货/,
  'orders page should rename purchased stage to purchase stocking',
);
for (const expected of [
  '高级筛选',
  '保存筛选',
  '已保存筛选',
  'purchaseState',
  'shippingMethod',
  'subStatus',
  'savedOrderFilters',
]) {
  assert.match(ordersPage, new RegExp(expected), `orders page should expose ${expected}`);
}
assert.doesNotMatch(
  ordersPage,
  /inspecting|awaiting_label|验视\/打包|采购下单/,
  'orders page should not use old split warehouse stage keys or labels',
);
assert.doesNotMatch(
  logisticsPage,
  /awaiting_label/,
  'logistics page should not depend on the removed awaiting_label stage key',
);
assert.doesNotMatch(
  ordersPage,
  /orders\.length === 0 \? \([\s\S]{0,180}<div[\s\S]{0,500}<Table/,
  'orders page should keep the table header visible when filters return no orders',
);
assert.doesNotMatch(
  logisticsPage,
  /orders\.length === 0 \? \([\s\S]{0,180}<div[\s\S]{0,500}<Table/,
  'orders logistics page should keep the table header visible when filters return no orders',
);
assert.match(
  ordersPage,
  /<TableCell colSpan=\{10\}/,
  'orders page should render empty results as a full-width table body row',
);
assert.match(
  logisticsPage,
  /<TableCell colSpan=\{7\}/,
  'orders logistics page should render empty results as a full-width table body row',
);

console.log('PASS web orders flow');
