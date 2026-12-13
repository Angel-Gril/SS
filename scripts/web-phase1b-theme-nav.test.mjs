import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

const globals = fs.readFileSync('apps/web/src/app/globals.css', 'utf8');
const sidebar = fs.readFileSync('apps/web/src/components/layout/sidebar.tsx', 'utf8');
const tabs = fs.readFileSync('apps/web/src/components/collect-workflow-tabs.tsx', 'utf8');
const collectPage = fs.readFileSync('apps/web/src/app/(dashboard)/collect/page.tsx', 'utf8');
const batchPage = fs.readFileSync('apps/web/src/app/(dashboard)/collect/batch/page.tsx', 'utf8');
const listingPage = fs.readFileSync('apps/web/src/app/(dashboard)/listing/page.tsx', 'utf8');

test('globals.css uses unified airy light palette (white sidebar + soft paper canvas + A/B/C accents)', () => {
  assert.match(globals, /--primary:\s*240 6% 10%;/);
  assert.match(globals, /--ring:\s*240 6% 10%;/);
  assert.match(globals, /--background:\s*220 20% 97%;/);
  assert.match(globals, /--sidebar:\s*0 0% 100%;/);
  assert.match(globals, /--primary:\s*217 80% 62%;/);
  assert.match(globals, /--sidebar:\s*224 24% 9%;/);
  assert.doesNotMatch(globals, /--primary:\s*24 80%/);
  assert.doesNotMatch(globals, /--primary:\s*247 82% 58%/);
});

test('sidebar consolidates fragmented collection/listing/supply links into 采集与上架', () => {
  assert.match(sidebar, /label:\s*'采集与上架'/);
  assert.doesNotMatch(sidebar, /label:\s*'供货平台'/);
  assert.match(sidebar, /href:\s*'\/selection-pool'/);
  assert.match(sidebar, /href:\s*'\/collect\/source'/);
  assert.match(sidebar, /href:\s*'\/collect',\s*extraPaths:\s*\['\/collect\/batch',\s*'\/listing'\]/);
  assert.match(sidebar, /href:\s*'\/image-processing'/);
  assert.match(sidebar, /href:\s*'\/supply\/goods',\s*extraPaths:\s*\['\/supply\/domestic'\]/);
  assert.match(sidebar, /href:\s*'\/listing-logs'/);
});

test('collect, batch, and listing pages share the CollectWorkflowTabs switcher', () => {
  assert.match(tabs, /href:\s*'\/collect'/);
  assert.match(tabs, /href:\s*'\/collect\/batch'/);
  assert.match(tabs, /href:\s*'\/listing'/);
  assert.match(collectPage, /<CollectWorkflowTabs active=("collect"|\{activeTab\})/);
  assert.match(batchPage, /<CollectWorkflowTabs active="batch"/);
  assert.match(listingPage, /<CollectWorkflowTabs active="listing"/);
  assert.doesNotMatch(listingPage, /border-orange-500|text-orange-700/);
});
