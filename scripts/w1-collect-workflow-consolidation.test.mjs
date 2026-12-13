import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const repoRoot = process.cwd();
const read = (rel) => fs.readFileSync(path.join(repoRoot, rel), 'utf8');

test('W1-a: CollectWorkflowTabs unifies all 4 Ozon collect/listing surfaces including selection-pool', () => {
  const tabs = read('apps/web/src/components/collect-workflow-tabs.tsx');
  const poolPanel = read('apps/web/src/components/collect/selection-pool-panel.tsx');
  assert.match(tabs, /href:\s*'\/collect\?tab=pool'/u);
  assert.match(tabs, /active:\s*WorkflowTab/u);
  assert.match(poolPanel, /<CollectWorkflowTabs active="pool"/u);
});

test('W1-b: /listing eliminates dead-end empty page by allowing direct in-page selection of collected Ozon items', () => {
  const listing = read('apps/web/src/app/(dashboard)/listing/page.tsx');
  assert.doesNotMatch(listing, /请先到 Ozon 采集上架 选择要改款的商品/u);
  assert.match(listing, /\/api\/collect\?sourceGroup=ozon/u);
  assert.match(listing, /载入改款/u);
});

test('W1-c: /collect cards expose direct per-item watermark, clone, and publish actions while staying < 1000 lines', () => {
  const card = read('apps/web/src/components/collect/collect-item-card.tsx');
  const collectPage = read('apps/web/src/app/(dashboard)/collect/page.tsx');
  assert.match(card, /onSingleWatermark/u);
  assert.match(card, /onSinglePublish/u);
  assert.match(card, /加水印/u);
  assert.match(card, /直接上架/u);
  assert.match(collectPage, /onSingleWatermark=/u);
  assert.ok(collectPage.split(/\r?\n/).length < 1000, `collect/page.tsx must be < 1000 lines, got ${collectPage.split(/\r?\n/).length}`);
});

test('W1-d: /collect/batch links directly to watermark template management and sidebar folds auxiliary tools under 采集与上架', () => {
  const configCard = read('apps/web/src/components/collect-batch/batch-config-card.tsx');
  const sidebar = read('apps/web/src/components/layout/sidebar.tsx');
  assert.match(configCard, /href="\/image-processing"/u);
  assert.match(configCard, /管理模板/u);
  assert.match(sidebar, /href:\s*'\/selection-pool'[^}]*collapsibleGroup:\s*'辅助工具与台账'/u);
  assert.match(sidebar, /href:\s*'\/image-processing'[^}]*collapsibleGroup:\s*'辅助工具与台账'/u);
  assert.match(sidebar, /href:\s*'\/supply\/goods'[^}]*collapsibleGroup:\s*'辅助工具与台账'/u);
});
