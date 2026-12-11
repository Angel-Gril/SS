import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const repoRoot = process.cwd();
const read = (rel) => fs.readFileSync(path.join(repoRoot, rel), 'utf8');

test('P1-1: ozon-panel detail quick actions (add-selection-pool & collect-to-erp) are mounted in always-visible computeCard before logistics-rule gating', () => {
  const panel = read('extensions/ss-erp/content/ozon-panel.js');
  const computeIdx = panel.indexOf("createCard('操作'");
  const resultIdx = panel.indexOf("createCard('核价结果'");
  assert.ok(computeIdx > 0 && resultIdx > computeIdx, 'computeCard should appear before resultCard');

  const computeSection = panel.slice(computeIdx, resultIdx);
  assert.match(computeSection, /data-action="add-selection-pool"/u, 'add-selection-pool should be mounted in always-visible computeCard');
  assert.match(computeSection, /data-action="collect-to-erp"/u, 'collect-to-erp should be mounted in always-visible computeCard');
});

test('P1-3: InvalidShopKeyBanner exists, detects expired/403 Ozon API keys, and is wired into /shops/ozon and /orders (<900 lines)', () => {
  const bannerPath = 'apps/web/src/components/shops/invalid-shop-key-banner.tsx';
  assert.equal(fs.existsSync(path.join(repoRoot, bannerPath)), true, 'InvalidShopKeyBanner component must exist');
  const banner = read(bannerPath);
  assert.match(banner, /export function detectInvalidKeyShops\s*(?:<[^>]+>)?\s*\(/u);
  assert.match(banner, /export function InvalidShopKeyBanner\s*\(/u);

  const shopsPage = read('apps/web/src/app/(dashboard)/shops/ozon/page.tsx');
  const ordersPage = read('apps/web/src/app/(dashboard)/orders/page.tsx');
  assert.match(shopsPage, /InvalidShopKeyBanner/u);
  assert.match(ordersPage, /InvalidShopKeyBanner/u);
  assert.ok(ordersPage.split(/\r?\n/).length < 900, 'orders/page.tsx must stay under 900 lines');
});
