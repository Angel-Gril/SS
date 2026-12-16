import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const repoRoot = fileURLToPath(new URL('..', import.meta.url));
const read = (rel) => fs.readFileSync(path.join(repoRoot, rel), 'utf8');
const exists = (rel) => fs.existsSync(path.join(repoRoot, rel));

test('M15-P1-WEB: Profit ranking board, Follow-sale patrol, Buyer blacklist, Competitor shop monitor, and Ad metric trend chart are wired', () => {
  assert.equal(exists('apps/web/src/components/finance/profit-ranking-board.tsx'), true);
  assert.match(read('apps/web/src/app/(dashboard)/finance/profit/page.tsx'), /ProfitRankingBoard/u);

  assert.equal(exists('apps/web/src/app/(dashboard)/orders/blacklist/page.tsx'), true);
  assert.equal(exists('apps/web/src/app/(dashboard)/follow-patrol/page.tsx'), true);
  assert.equal(exists('apps/web/src/app/(dashboard)/competitor-monitor/page.tsx'), true);

  const ads = read('apps/web/src/app/(dashboard)/advertising/page.tsx');
  assert.match(ads, /ResponsiveContainer/u);
  assert.match(ads, /Europe\/Moscow|MSK/u);

  const sidebar = read('apps/web/src/components/layout/sidebar.tsx');
  assert.match(sidebar, /\/orders\/blacklist/u);
  assert.match(sidebar, /\/follow-patrol/u);
  assert.match(sidebar, /\/competitor-monitor/u);

  const tabBar = read('apps/web/src/components/layout/workspace-tab-bar.tsx');
  assert.match(tabBar, /\/orders\/blacklist/u);
  assert.match(tabBar, /\/follow-patrol/u);
  assert.match(tabBar, /\/competitor-monitor/u);
});
