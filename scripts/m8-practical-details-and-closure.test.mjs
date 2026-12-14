import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const repoRoot = fileURLToPath(new URL('..', import.meta.url));
const read = (rel) => fs.readFileSync(path.join(repoRoot, rel), 'utf8');

test('M8-A1: ozon-panel detects non-Russian Ozon storefront and offers 1-click switch via saveLocale', () => {
  const panel = read('extensions/ss-erp/content/ozon-panel.js');
  assert.match(panel, /_action\/saveLocale/u);
  assert.match(panel, /切换俄语|切回俄语/u);
});

test('M8-A2: risk-control-guard supports dynamic UA perturbation, 12h/15-hit rolling circuit breaker, and stepped recoverAttempts >= 2', async () => {
  const modPath = path.join(repoRoot, 'extensions/ss-erp/shared/ozon/risk-control-guard.js');
  const raw = await import('file://' + modPath.replace(/\\/g, '/'));
  const guard = raw.default || raw;

  assert.equal(typeof guard.buildPerturbedUserAgentProfile, 'function');
  const prof = guard.buildPerturbedUserAgentProfile(
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/135.0.7049.84 Safari/537.36',
    1,
  );
  assert.match(prof.userAgent, /Chrome\/\d+\.0\./u);
  assert.match(prof.secChUa, /Chromium/u);
  assert.equal(prof.secChUaMobile, '?0');
  assert.equal(prof.secChUaPlatform, '"Windows"');

  assert.equal(typeof guard.recordOzonRiskControlHit, 'function');
  assert.equal(typeof guard.isOzonRiskCircuitOpen, 'function');
  let state = { hits: [], recoverAttempts: 0 };
  const now = Date.now();
  state = guard.recordOzonRiskControlHit(state, now);
  assert.equal(state.recoverAttempts, 1);
  assert.equal(guard.shouldApplyTempUaRecovery(state), false, '1st hit should not mutate UA yet');
  state = guard.recordOzonRiskControlHit(state, now + 1000);
  assert.equal(state.recoverAttempts, 2);
  assert.equal(guard.shouldApplyTempUaRecovery(state), true, '2nd hit should activate stepped UA recovery');
  for (let i = 0; i < 13; i++) state = guard.recordOzonRiskControlHit(state, now + 2000 + i * 1000);
  assert.equal(guard.isOzonRiskCircuitOpen(state, now + 20000), true, '15 hits within 12h must trip circuit breaker');
});

test('M8-A3/A4/A5: Ozon in-site image search, PDD goods rawData/render/sku + 1688 backfill wiring, and 5-item popup health self-check card', () => {
  const panel = read('extensions/ss-erp/content/ozon-panel.js');
  assert.match(panel, /ozon-image-search/u);
  assert.match(panel, /站内查同款/u);

  const sw = read('extensions/ss-erp/background/service-worker.js');
  assert.match(sw, /ss-erp:ozon-image-search-upload/u);
  assert.match(sw, /searchByImageUpload/u);

  const pdd = read('extensions/ss-erp/content/pdd-orders-backfill.js');
  assert.match(pdd, /oak\\?\/integration\\?\/render\\?\/sku/u);

  const manifest = JSON.parse(read('extensions/ss-erp/manifest.json'));
  const hasPddGoods = manifest.content_scripts.some(
    (cs) => cs.js?.includes('content/pdd-orders-backfill.js') && cs.matches?.some((m) => m.includes('goods')),
  );
  assert.equal(hasPddGoods, true, 'manifest should include PDD goods*.html* for passive rawData/sku capture');

  const popupHtml = read('extensions/ss-erp/pages/popup.html');
  assert.match(popupHtml, /healthSelfCheck/u);
});

test('M8-B: scheduled advertising sync worker, purchase cost CSV batch import in /finance/profit, and enriched Ozon error hints in /listing-logs', () => {
  const workerEntry = read('apps/server/src/worker.ts');
  assert.match(workerEntry, /startAdvertisingSyncWorker/u);
  assert.ok(fs.existsSync(path.join(repoRoot, 'apps/server/src/workers/advertising-sync.ts')));

  const financeRoute = read('apps/server/src/routes/finance.ts');
  assert.match(financeRoute, /\/purchase-costs\/import/u);
  assert.match(financeRoute, /parsePurchaseCostCsvRows/u);

  const profitPage = read('apps/web/src/app/(dashboard)/finance/profit/page.tsx');
  assert.match(profitPage, /批量导入采购成本/u);

  const hints = read('packages/shared/src/ozon-error-hints.ts');
  assert.match(hints, /SPU_ALREADY_EXISTS_IN_ANOTHER_ACCOUNT/u);
  assert.match(hints, /PRODUCT_IS_NOT_CREATED/u);

  const logsPage = read('apps/web/src/app/(dashboard)/listing-logs/page.tsx');
  assert.match(logsPage, /explainOzonError/u);
});
