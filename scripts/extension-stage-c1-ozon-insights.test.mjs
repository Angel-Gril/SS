import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

const bg = fs.readFileSync('extensions/ss-erp/background/collect-background.js', 'utf8');
const overlay = fs.readFileSync('extensions/ss-erp/content/ozon-list-overlay.js', 'utf8');
const panel = fs.readFileSync('extensions/ss-erp/content/ozon-panel.js', 'utf8');

test('C1-1: collect-background batches /api/v1/search requests by companyId and reads/writes 24h shared ERP cache in batches for list-card too', () => {
  assert.match(bg, /function\s+buildOzonSellerSearchBatchRequestBody\s*\(/u);
  assert.match(bg, /function\s+enqueueBatchedOzonSellerSearch\s*\(/u);
  assert.match(bg, /function\s+enqueueBatchedErpAnalyticsCacheRead\s*\(/u);
  assert.match(bg, /function\s+enqueueBatchedErpAnalyticsCacheWrite\s*\(/u);
  assert.match(bg, /\/api\/ozon-analytics\/cache\/batch-get/u);
  assert.match(bg, /\/api\/ozon-analytics\/cache\/batch/u);
});

test('C1-2 (T8): ozon-list-overlay provides selection rule filter (multi-select OR + unmatched + reset) synced to cards without retiring guard regressions', () => {
  assert.match(overlay, /LIST_RULE_FILTER_MODAL_ID/u);
  assert.match(overlay, /data-role="quick-rule-filter"/u);
  assert.match(overlay, /function\s+applySelectionRuleFilterToCards\s*\(/u);
  assert.match(overlay, /data-ss-erp-rule-filtered/u);
  assert.match(overlay, /data-ss-erp-matched-rule-ids/u);
});

test('C1-3 (T5): ozon-panel detail calculator provides Add to Selection Pool and Collect to ERP buttons via existing whitelisted messages', () => {
  assert.match(panel, /data-action="add-selection-pool"/u);
  assert.match(panel, /data-action="collect-to-erp"/u);
  assert.match(panel, /spb-self-hosted:upsert-product-selection-pool-item/u);
  assert.match(panel, /spb-self-hosted:fetch-ozon-product-to-erp/u);
});
