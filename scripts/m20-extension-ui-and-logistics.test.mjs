import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import test from 'node:test';

const REPO = process.cwd();

test('M20-1: default-logistics-snapshot builds valid Ozon cross-border rules that quote 150g/600g/2500g directly', () => {
  const snapshotFile = path.join(REPO, 'extensions/ss-erp/shared/calculator-core/default-logistics-snapshot.js');
  assert.ok(fs.existsSync(snapshotFile), 'missing default-logistics-snapshot.js');

  const ctx = { window: {}, globalThis: {} };
  ctx.window = ctx;
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  for (const rel of [
    'extensions/ss-erp/shared/calculator-core/profit-engine.js',
    'extensions/ss-erp/shared/calculator-core/rule-engine.js',
    'extensions/ss-erp/shared/calculator-core/default-logistics-snapshot.js',
  ]) {
    vm.runInContext(fs.readFileSync(path.join(REPO, rel), 'utf8'), ctx, { filename: rel });
  }

  const api = ctx.OZON_CALC_DEFAULT_LOGISTICS;
  assert.ok(api && typeof api.buildDefaultSnapshot === 'function', 'OZON_CALC_DEFAULT_LOGISTICS.buildDefaultSnapshot missing');
  const snap = api.buildDefaultSnapshot();
  assert.ok(snap.userConfig.selectedServiceIds.length >= 5, 'should ship >=5 standard Ozon cross-border services');

  const serviceMap = new Map(snap.catalogSnapshot.services.map((s) => [s.id, s]));
  const ruleMap = new Map();
  for (const r of snap.ruleSnapshot.services) {
    if (!ruleMap.has(r.serviceId)) ruleMap.set(r.serviceId, []);
    ruleMap.get(r.serviceId).push(r);
  }

  for (const sample of [
    { priceRMB: 45, cost: 12, weightG: 150, fxRate: 0.08, commissionPct: 12 },
    { priceRMB: 180, cost: 60, weightG: 600, fxRate: 0.08, commissionPct: 14 },
    { priceRMB: 650, cost: 220, weightG: 2500, fxRate: 0.08, commissionPct: 15 },
  ]) {
    const quotes = [];
    for (const sid of snap.userConfig.selectedServiceIds) {
      const verdict = ctx.OZON_CALC_RULE_ENGINE.buildServiceQuote(serviceMap.get(sid), ruleMap.get(sid) || [], sample);
      if (verdict.available) quotes.push(ctx.OZON_CALC_PROFIT_ENGINE.enrichQuote(verdict.matchedRule, sample));
    }
    assert.ok(quotes.length > 0, `weight=${sample.weightG}g price=${sample.priceRMB} should produce >=1 quote`);
    assert.ok(quotes[0].shippingCost > 0, 'shippingCost should be positive');
    assert.ok(Number.isFinite(quotes[0].profit), 'profit should be finite');
  }
});

test('M20-2: extension tokens.css uses business blue #2563eb aligned with ERP main site', () => {
  const tokens = fs.readFileSync(path.join(REPO, 'extensions/ss-erp/shared/ui/tokens.css'), 'utf8');
  assert.match(tokens, /--ss-brand:\s*#2563eb/iu);
});

test('M20-3: ss-dock hides unavailable tabs on current page instead of showing disabled grey buttons', () => {
  const dock = fs.readFileSync(path.join(REPO, 'extensions/ss-erp/content/ss-dock.js'), 'utf8');
  assert.match(dock, /button\.hidden\s*=\s*!handler/u);
});

test('M20-4: ozon-panel mounts inline product summary bar, uses default/hot-config fallback tariffs, and exposes direct seller tariff sync', () => {
  const panel = fs.readFileSync(path.join(REPO, 'extensions/ss-erp/content/ozon-panel.js'), 'utf8');
  const panelCss = fs.readFileSync(path.join(REPO, 'extensions/ss-erp/content/ozon-panel.css'), 'utf8');
  assert.match(panel, /ss-erp-inline-summary-bar/u);
  assert.match(panel, /OZON_CALC_DEFAULT_LOGISTICS/u);
  assert.match(panel, /ozon-calculator:direct-sync-seller-tariffs/u);
  assert.match(panelCss, /ss-erp-inline-summary-bar/u);
});

test('M20-5: ozon-list-overlay replaces raw Premium text with friendly indicator and renders SKU/CNY bar', () => {
  const overlay = fs.readFileSync(path.join(REPO, 'extensions/ss-erp/content/ozon-list-overlay.js'), 'utf8');
  assert.doesNotMatch(overlay, /pickSales\(p\)\s*==\s*null\s*\?\s*'Premium'/u);
  assert.match(overlay, /ss-erp-card-quick-sku/u);
});

test('M20-6: /ozon-pickup-points defaults to 30/page with quick city chips and faster geolocation timeout', () => {
  const page = fs.readFileSync(path.join(REPO, 'apps/web/src/app/(dashboard)/ozon-pickup-points/page.tsx'), 'utf8');
  assert.match(page, /const\s+DEFAULT_PAGE_SIZE\s*=\s*30/u);
  assert.match(page, /深圳.*义乌.*广州/u);
});
