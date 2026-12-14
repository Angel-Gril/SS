import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const repoRoot = process.cwd();
const read = (rel) => fs.readFileSync(path.join(repoRoot, rel), 'utf8');

test('R2-a: dashboard layout uses fluid full-width container so wide data tables (/products) never clip actions at 1440px/1920px', () => {
  const layout = read('apps/web/src/app/(dashboard)/layout.tsx');
  assert.match(layout, /<div className="w-full">\{children\}<\/div>/u);
});

test('R2-b: RecentActivityCard merges listing tasks, jingpu direct listings, and catalog distributions and is mounted on dashboard homepage', () => {
  const cardPath = path.join(repoRoot, 'apps/web/src/components/dashboard/recent-activity-card.tsx');
  assert.equal(fs.existsSync(cardPath), true, 'recent-activity-card.tsx must exist');
  const card = read('apps/web/src/components/dashboard/recent-activity-card.tsx');
  assert.match(card, /\/api\/listing\/tasks\?limit=/u);
  assert.match(card, /\/api\/supply\?/u);
  assert.match(card, /\/api\/catalog\/my-listings/u);
  assert.match(card, /最近上架与同步动态/u);

  const home = read('apps/web/src/app/(dashboard)/page.tsx');
  assert.match(home, /RecentActivityCard/u);
});

test('R2-c: /listing-logs consolidates channel switcher and mode filter into a single unified toolbar card', () => {
  const logs = read('apps/web/src/app/(dashboard)/listing-logs/page.tsx');
  assert.match(logs, /inline-flex[\s\S]{0,400}rounded-lg[\s\S]{0,400}SKU 采集与改款/u);
});
