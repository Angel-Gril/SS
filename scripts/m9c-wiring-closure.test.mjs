import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const repoRoot = fileURLToPath(new URL('..', import.meta.url));
const read = (rel) => fs.readFileSync(path.join(repoRoot, rel), 'utf8');

test('M9c-1: 1688 untranslated Chinese source image reminder & apparel 3:4 options are wired end-to-end', () => {
  const helpers = read('apps/server/src/routes/collect/publish-media-helpers.ts');
  assert.match(helpers, /export function findUntranslatedDomesticSourceImageItems/u);
  assert.match(helpers, /ensureApparelThreeByFourImageUrl\(url,\s*options\?\.publicBaseUrl\s*\|\|\s*''\)/u);

  const collectRoute = read('apps/server/src/routes/collect.ts');
  assert.match(collectRoute, /findUntranslatedDomesticSourceImageItems/u);
  assert.match(collectRoute, /descriptionCategoryId:\s*categoryId/u);
  assert.match(collectRoute, /resolvePublishImageUrls\([^)]*apparelImageOptions\)/u);

  const preview = read('apps/web/src/components/collect/collect-publish-preview.tsx');
  assert.match(preview, /untranslatedDomesticItems|1688.*未去中文|中文水印原图/u);
});

test('M9c-2: collect-background.js wires Ozon risk-control circuit breaker, Rule 9002 escalation, event-driven captcha wait, and recovery reset', () => {
  const bg = read('extensions/ss-erp/background/collect-background.js');
  assert.match(bg, /SS_ERP_OZON_RISK_CONTROL_GUARD/u);
  assert.match(bg, /isOzonRiskCircuitOpen/u);
  assert.match(bg, /detectOzonRiskControlSignal/u);
  assert.match(bg, /recordOzonRiskControlHit/u);
  assert.match(bg, /shouldApplyTempUaRecovery/u);
  assert.match(bg, /activateTempRecoveryUaRule/u);
  assert.match(bg, /waitForRiskControlClear/u);
  assert.match(bg, /resetOzonRiskControlRecover/u);
  assert.match(bg, /clearOzonRecoveryRules/u);
});

test('M9c-3: ss-erp:seller-what-to-sell-v3 aligns request payload & headers with real Ozon Seller API and maps camelCase fields', () => {
  const sw = read('extensions/ss-erp/background/service-worker.js');
  const idx = sw.indexOf("message.type === 'ss-erp:seller-what-to-sell-v3'");
  assert.ok(idx >= 0, 'handler must exist');
  const slice = sw.slice(idx, idx + 3600);
  assert.match(slice, /stock:\s*['"]any_stock['"]/u);
  assert.match(slice, /period:\s*['"]monthly['"]/u);
  assert.match(slice, /categories:\s*\[\]/u);
  assert.match(slice, /sku:\s*String\(targetSku\)/u);
  assert.match(slice, /sum_gmv_desc/u);
  assert.match(slice, /x-o3-language['"]?\s*:\s*['"]zh-Hans['"]/u);

  const panel = read('extensions/ss-erp/content/ozon-panel.js');
  assert.match(panel, /soldSum/u);
  assert.match(panel, /daysWithTrafarets/u);
  assert.match(panel, /returnCancelRate/u);
});

test('M9c-4: custom offer-id rule (ss-erp:offer-id-rule:v1) flows from ozon-panel -> collect-background -> server metadata -> resolvePublishOfferId', () => {
  const panel = read('extensions/ss-erp/content/ozon-panel.js');
  const collectBtnIdx = panel.indexOf('spb-self-hosted:fetch-ozon-product-to-erp');
  assert.ok(collectBtnIdx >= 0);
  const collectBtnSlice = panel.slice(collectBtnIdx, collectBtnIdx + 600);
  assert.match(collectBtnSlice, /offerIdRule/u);

  const bg = read('extensions/ss-erp/background/collect-background.js');
  assert.match(bg, /function formatOfferIdByRule/u);
  assert.match(bg, /ss-erp:offer-id-rule:v1/u);
  assert.match(bg, /publishOfferId:\s*p\.publishOfferId/u);

  const metaHelpers = read('apps/server/src/routes/collect/metadata-and-draft-helpers.ts');
  assert.match(metaHelpers, /publishOfferId/u);
  assert.match(metaHelpers, /offerIdRule/u);
});
