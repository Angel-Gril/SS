import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const repoRoot = fileURLToPath(new URL('..', import.meta.url));
const read = (rel) => fs.readFileSync(path.join(repoRoot, rel), 'utf8');

test('M3-a: Jingpu settings-view fixes summary overwrite bug and upgrades modal layout with fixed head & compact buttons', () => {
  const settingsView = read('extensions/ss-erp/lanes/jingpu/settings-view.js');
  const html = read('extensions/ss-erp/lanes/jingpu/workbench.html');
  const css = read('extensions/ss-erp/lanes/jingpu/modals.css');
  // Must NOT overwrite Alibaba's <details><summary> via ui.section.querySelector('summary')
  assert.doesNotMatch(settingsView, /ui\.section\?\.querySelector\?\.\(['"]summary['"]\)/u);
  assert.match(html, /id="jingpu-settings-missing"/u);
  assert.match(html, /data-settings-tab/u);
  assert.match(css, /position:\s*sticky/u);
});

test('M3-b: Ozon segmented black/green price formula & VAT reverse calculator handle both < 1.06 and >= 1.06 subsidy bands', async () => {
  const modPath = path.join(repoRoot, 'extensions/ss-erp/shared/ozon/pricing-formula.js');
  assert.ok(fs.existsSync(modPath), 'pricing-formula.js should exist');
  const raw = await import('file://' + modPath.replace(/\\/g, '/'));
  const mod = raw.default || raw;
  // Low subsidy band: black < green * 1.06 => black - (black - green) * 0.525
  const low = mod.calculateOzonActualPrice(1040, 1000);
  assert.equal(Math.round(low), 1019);
  // High subsidy band: black >= green * 1.06 => black + (black - green) * 2.25
  const high = mod.calculateOzonActualPrice(1200, 1000);
  assert.equal(Math.round(high), 1650);
  // Single price fallback => price * 0.95
  const single = mod.calculateOzonActualPrice(1000, 0);
  assert.equal(Math.round(single), 950);
  // VAT post-tax comparison & reverse target prices
  const vat = mod.calculateVatProfitComparison({
    sellPriceCny: 100,
    costCny: 40,
    shippingCny: 15,
    commissionPct: 18,
    vatPct: 5,
  });
  assert.ok(vat.profitBeforeVatCny > vat.profitAfterVatCny);
  assert.ok(vat.keepProfitAmountSellCny > 100);
  assert.ok(vat.keepProfitMarginSellCny > 100);

  // Also ensure page-product.js uses the < 1.06 segmented formula
  const pageProduct = read('extensions/ss-erp/shared/ozon/page-product.js');
  assert.match(pageProduct, /1\.06/u);
  assert.match(pageProduct, /0\.525/u);
});

test('M3-c: ERP exposes HTTPS JSON hot-config endpoint, PDD/1688 purchase backfill endpoint, and Ozon localized CSP / risk-control helper', () => {
  const extCfg = read('apps/server/src/routes/extension-config.ts');
  const orderRoute = read('apps/server/src/routes/order.ts');
  const pddPath = path.join(repoRoot, 'extensions/ss-erp/content/pdd-orders-backfill.js');
  const riskPath = path.join(repoRoot, 'extensions/ss-erp/shared/ozon/risk-control-guard.js');
  assert.match(extCfg, /\/hot-config/u);
  assert.match(extCfg, /seller\.lotmi-market\.com/u);
  assert.match(extCfg, /seller\.ozonru\.cn/u);
  assert.match(orderRoute, /\/purchase-backfill/u);
  assert.ok(fs.existsSync(pddPath), 'pdd-orders-backfill.js should exist');
  assert.ok(fs.existsSync(riskPath), 'risk-control-guard.js should exist');
  const risk = fs.readFileSync(riskPath, 'utf8');
  assert.match(risk, /ozon\\+\.\(ru\|kz\|by\)/u);
  assert.match(risk, /removeRuleIds/u);
});
