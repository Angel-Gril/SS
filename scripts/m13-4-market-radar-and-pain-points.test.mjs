import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const repoRoot = fileURLToPath(new URL('..', import.meta.url));
const read = (rel) => fs.readFileSync(path.join(repoRoot, rel), 'utf8');

test('M13-4A: market-radar-and-reviews computes Ozon market capacity radar summary & margin verdict accurately', async () => {
  const modPath = path.join(repoRoot, 'extensions/ss-erp/shared/ozon/market-radar-and-reviews.js');
  assert.equal(fs.existsSync(modPath), true, 'shared/ozon/market-radar-and-reviews.js must exist');
  const mod = await import('file://' + modPath.replace(/\\/g, '/'));

  const radar = mod.summarizeOzonMarketRadar({
    items: [
      { sku: '1001', title: 'Бюстгальтер бесшовный', priceRub: 1200, soldCount: 420, returnRatePct: 6 },
      { sku: '1002', title: 'Топ женский', priceRub: 950, soldCount: 180, returnRatePct: 8 },
      { sku: '1003', title: 'Бюстгальтер мягкий', priceRub: 1450, soldCount: 310, returnRatePct: 5 },
    ],
    sourceCostCny: 24,
    fxRate: 0.08,
    commissionPct: 15,
    shippingCny: 18,
  });
  assert.equal(radar.competitorCount, 3);
  assert.equal(radar.maxMonthlySales, 420);
  assert.equal(radar.avgPriceRub, 1200);
  assert.ok(radar.estimatedNetProfitCny > 20, 'healthy margin must be positive');
  assert.equal(radar.verdict, 'RECOMMEND');

  const skipRadar = mod.summarizeOzonMarketRadar({
    items: [{ sku: '2001', priceRub: 300, soldCount: 10, returnRatePct: 35 }],
    sourceCostCny: 40,
    fxRate: 0.08,
    commissionPct: 15,
    shippingCny: 18,
  });
  assert.equal(skipRadar.verdict, 'SKIP');
});

test('M13-4B: extractReviewPainPoints detects negative Russian review complaints and converts them into trust constraints for description & Rich Content', async () => {
  const mod = await import('file://' + path.join(repoRoot, 'extensions/ss-erp/shared/ozon/market-radar-and-reviews.js').replace(/\\/g, '/'));
  const extracted = mod.extractReviewPainPoints([
    { score: 2, text: 'Маломерит на два размера, пришлось вернуть' },
    { score: 1, text: 'Очень маломерит! И упаковка пришла вся мятая и рваная' },
    { score: 3, text: 'Ткань тонкая и просвечивает, торчат нитки' },
    { score: 5, text: 'Отличный товар, всё супер!' },
  ]);
  assert.ok(extracted.painPoints.some((p) => p.bucket === 'sizing'));
  assert.ok(extracted.painPoints.some((p) => p.bucket === 'packaging'));
  assert.ok(extracted.painPoints.some((p) => p.bucket === 'fabric'));
  assert.match(extracted.promptBlock, /размер|упаковк|ткан/iu);
});

test('M13-4C: source-costing-panel, service-worker, runtime-message-policy, and title-ai wire Ozon Market Radar and review pain points', () => {
  const panel = read('extensions/ss-erp/content/source-costing-panel.js');
  assert.match(panel, /data-action="ozon-market-radar"/u);
  assert.match(panel, /ss-erp:source-ozon-market-radar/u);

  const sw = read('extensions/ss-erp/background/service-worker.js');
  assert.match(sw, /ss-erp:source-ozon-market-radar/u);

  const titleAi = read('extensions/ss-erp/shared/ozon/title-ai.js');
  assert.match(titleAi, /painPoints/u);

  const ctx = vm.createContext({ URL, Set, Map });
  vm.runInContext(read('extensions/ss-erp/shared/message-security/runtime-message-policy.js'), ctx);
  vm.runInContext(read('extensions/ss-erp/shared/message-security/runtime-message-authorization.js'), ctx);
  const policy = ctx.SS_ERP_RUNTIME_MESSAGE_POLICY;
  const runtimeId = 'lcfdojipalddoddjbmhimhojkamdagag';
  assert.equal(
    policy.isAllowedRuntimeMessageSender('ss-erp:source-ozon-market-radar', {
      id: runtimeId,
      url: 'https://detail.1688.com/offer/897041161673.html',
      origin: 'https://detail.1688.com',
      frameId: 0,
      documentId: 'doc-1688',
      tab: { id: 12, url: 'https://detail.1688.com/offer/897041161673.html' },
    }, runtimeId),
    true,
    '1688 source page must be allowed to trigger ss-erp:source-ozon-market-radar',
  );
});
