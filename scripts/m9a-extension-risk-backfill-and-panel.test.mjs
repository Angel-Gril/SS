import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const repoRoot = fileURLToPath(new URL('..', import.meta.url));
const read = (rel) => fs.readFileSync(path.join(repoRoot, rel), 'utf8');

test('M9a-1: Rule 9002 covers all 8 resourceTypes, waitForRiskControlClear is event-driven, SW persists ozonRiskControlState, and manifest includes bare ozon.(ru|kz|by) domains', async () => {
  const modPath = path.join(repoRoot, 'extensions/ss-erp/shared/ozon/risk-control-guard.js');
  const raw = await import('file://' + modPath.replace(/\\/g, '/'));
  const guard = raw.default || raw;

  const rule = guard.buildOzonTempRecoveryUaRule('Mozilla/5.0 Chrome/135.0.0.0');
  const expectedTypes = ['main_frame', 'sub_frame', 'xmlhttprequest', 'script', 'stylesheet', 'image', 'font', 'other'];
  assert.deepEqual(rule.condition.resourceTypes, expectedTypes, 'Rule 9002 must cover all 8 resourceTypes to avoid UA fingerprint split');
  assert.equal(typeof guard.waitForRiskControlClear, 'function', 'waitForRiskControlClear must be exported');

  const sw = read('extensions/ss-erp/background/service-worker.js');
  assert.match(sw, /ozonRiskControlState/u);
  assert.match(sw, /recordOzonRiskControlHit/u);
  assert.match(sw, /isOzonRiskCircuitOpen/u);
  assert.match(sw, /shouldApplyTempUaRecovery/u);

  const manifest = JSON.parse(read('extensions/ss-erp/manifest.json'));
  assert.ok(manifest.host_permissions.includes('https://ozon.ru/*'), 'manifest must include bare https://ozon.ru/*');
  assert.ok(manifest.host_permissions.includes('https://ozon.kz/*'), 'manifest must include bare https://ozon.kz/*');
  assert.ok(manifest.host_permissions.includes('https://ozon.by/*'), 'manifest must include bare https://ozon.by/*');
});

test('M9a-2: PDD active popup fetch (ss-erp:pdd-orders-fetch with anti-stall cursor) and 1688 trade.1688.com passive backfill bridge are wired to /api/orders/purchase-backfill', () => {
  const sw = read('extensions/ss-erp/background/service-worker.js');
  assert.match(sw, /ss-erp:pdd-orders-fetch/u);
  assert.match(sw, /mobile\.pinduoduo\.com\/orders\.html/u);

  const policy = read('extensions/ss-erp/shared/message-security/runtime-message-policy.js');
  assert.match(policy, /ss-erp:pdd-orders-fetch/u);
  assert.match(policy, /ss-erp:1688-purchase-backfill/u);

  const pdd = read('extensions/ss-erp/content/pdd-orders-backfill.js');
  assert.match(pdd, /CURSOR_STALLED|lastCursor/u);

  const bridge1688Path = path.join(repoRoot, 'extensions/ss-erp/content/1688-orders-bridge.js');
  assert.ok(fs.existsSync(bridge1688Path), 'content/1688-orders-bridge.js must exist');
  const bridge1688 = fs.readFileSync(bridge1688Path, 'utf8');
  assert.match(bridge1688, /ss-erp:1688-purchase-backfill/u);

  const manifest = JSON.parse(read('extensions/ss-erp/manifest.json'));
  const has1688Bridge = manifest.content_scripts.some(
    (cs) => cs.js?.includes('content/1688-orders-bridge.js') && cs.matches?.some((m) => m.includes('trade.1688.com')),
  );
  assert.equal(has1688Bridge, true, 'manifest must register content/1688-orders-bridge.js on trade.1688.com/*');
});

test('M9a-3: ozon-panel wires cross-tab what_to_sell/data/v3 official stats, copy main image, video URL extraction, and custom offer-id rule generator', () => {
  const sw = read('extensions/ss-erp/background/service-worker.js');
  assert.match(sw, /ss-erp:seller-what-to-sell-v3/u);
  assert.match(sw, /what_to_sell\/data\/v3/u);

  const panel = read('extensions/ss-erp/content/ozon-panel.js');
  assert.match(panel, /ss-erp:seller-what-to-sell-v3/u);
  assert.match(panel, /copy-main-image|复制主图/u);
  assert.match(panel, /extract-video-url|提取视频/u);
  assert.match(panel, /offer-id-rule|自定义货号规则/u);
});
