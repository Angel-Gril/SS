import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

function read(path) {
  return fs.readFileSync(path, 'utf8');
}

function lineCount(source) {
  return source.split(/\r?\n/).length;
}

test('collect/page.tsx is slim (<1000 lines) with memoized item cards, isolated filter/price state, and conditional dialogs', () => {
  const page = read('apps/web/src/app/(dashboard)/collect/page.tsx');
  const card = read('apps/web/src/components/collect/collect-item-card.tsx');
  const filterBar = read('apps/web/src/components/collect/collect-filter-bar.tsx');

  assert.ok(
    lineCount(page) < 1000,
    `collect/page.tsx should be <1000 lines, got ${lineCount(page)}`,
  );
  assert.match(card, /export const CollectItemCard = memo\(/);
  assert.match(card, /const \[editingPrice, setEditingPrice\] = useState\(false\)/);
  assert.match(card, /const \[variantsExpanded, setVariantsExpanded\] = useState\(false\)/);
  assert.match(filterBar, /export const CollectFilterBar = memo\(/);
  assert.match(filterBar, /const \[searchInput, setSearchInput\] = useState\(search\)/);
  assert.doesNotMatch(page, /const \[searchInput, setSearchInput\]/, 'searchInput must live inside CollectFilterBar');
  assert.doesNotMatch(page, /const \[editingId, setEditingId\]/, 'inline price editing must live inside CollectItemCard');
  assert.match(page, /\{showPublishDialog && \(/);
  assert.match(page, /\{showWatermarkDialog && \(/);
  assert.match(page, /\{editItem && \(/);
  assert.match(page, /\{editImagesItem && \(/);
});

test('collect/source/page.tsx is slim (<400 lines) with memoized rows and modularized detail/listing sections', () => {
  const page = read('apps/web/src/app/(dashboard)/collect/source/page.tsx');
  const row = read('apps/web/src/components/collect-source/source-product-row.tsx');

  assert.ok(
    lineCount(page) < 400,
    `collect/source/page.tsx should be <400 lines, got ${lineCount(page)}`,
  );
  assert.match(row, /export const SourceProductRow = memo\(/);
  assert.match(page, /\{detailItem && \(/);
  for (const mod of [
    'apps/web/src/components/collect-source/source-collect-types.ts',
    'apps/web/src/components/collect-source/source-collect-helpers.ts',
    'apps/web/src/components/collect-source/source-ui-primitives.tsx',
    'apps/web/src/components/collect-source/source-product-row.tsx',
    'apps/web/src/components/collect-source/source-detail-sections.tsx',
    'apps/web/src/components/collect-source/source-listing-check-section.tsx',
  ]) {
    assert.ok(fs.existsSync(mod), `expected collect-source submodule to exist: ${mod}`);
  }
});

test('admin/logistics-rules/page.tsx is slim (<1000 lines) with modularized tab/summary/dialog panels', () => {
  const page = read('apps/web/src/app/(dashboard)/admin/logistics-rules/page.tsx');

  assert.ok(
    lineCount(page) < 1000,
    `admin/logistics-rules/page.tsx should be <1000 lines, got ${lineCount(page)}`,
  );
  assert.match(page, /\{reviewTarget && \(/);
  assert.match(page, /\{publishOpen && \(/);
  assert.match(page, /\{rollbackOpen && \(/);
  assert.match(page, /\{retireOpen && \(/);
  for (const mod of [
    'apps/web/src/components/logistics-rules/logistics-rules-types.ts',
    'apps/web/src/components/logistics-rules/logistics-summary-panels.tsx',
    'apps/web/src/components/logistics-rules/logistics-tab-panels.tsx',
    'apps/web/src/components/logistics-rules/logistics-action-dialogs.tsx',
  ]) {
    assert.ok(fs.existsSync(mod), `expected logistics-rules submodule to exist: ${mod}`);
  }
});

test('4 zero-reference retired extension routes are removed while active and gate sentinel routes remain registered', () => {
  const index = read('apps/server/src/index.ts');

  for (const removed of [
    'apps/server/src/routes/extension-byok-execution-batch.ts',
    'apps/server/src/routes/extension-byok-execution-intent.ts',
    'apps/server/src/routes/extension-hosted-ai-image-plan.ts',
    'apps/server/src/routes/extension-hosted-ai-image-suite-candidate-preview.ts',
  ]) {
    assert.equal(fs.existsSync(removed), false, `retired route should stay deleted: ${removed}`);
  }

  for (const symbol of [
    'extensionByokExecutionBatchRoutes',
    'extensionByokExecutionIntentRoutes',
    'extensionHostedAiImagePlanRoutes',
    'extensionHostedCandidatePreviewRoutes',
  ]) {
    assert.equal(index.includes(symbol), false, `index.ts must not reference removed route ${symbol}`);
  }

  for (const retained of [
    'extensionDeviceBrowserOneClickRoutes',
    'extensionByokReadinessRoutes',
    'extensionCommandGrantRoutes',
    'extensionSourceWorkbenchRoutes',
    'extensionAiImageSuiteRoutes',
  ]) {
    assert.ok(index.includes(retained), `index.ts must retain active/sentinel route ${retained}`);
  }
});
