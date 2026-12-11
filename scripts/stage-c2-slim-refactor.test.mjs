import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const repoRoot = process.cwd();
const linesOf = (rel) => fs.readFileSync(path.join(repoRoot, rel), 'utf8').split(/\r?\n/).length;

test('all dashboard Web page.tsx files stay under 1000 lines after Stage C2 analytics split', () => {
  const analyticsLines = linesOf('apps/web/src/app/(dashboard)/shops/ozon/analytics/page.tsx');
  assert.ok(analyticsLines < 400, `shops/ozon/analytics/page.tsx should be <400 lines, got ${analyticsLines}`);

  const offenders = [];
  function walk(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name === 'page.tsx') {
        const count = fs.readFileSync(full, 'utf8').split(/\r?\n/).length;
        if (count >= 1000) offenders.push(`${path.relative(repoRoot, full)} (${count})`);
      }
    }
  }
  walk(path.join(repoRoot, 'apps/web/src/app/(dashboard)'));
  assert.deepEqual(offenders, [], `Found dashboard page.tsx >= 1000 lines: ${offenders.join(', ')}`);
});

test('server routes/collect.ts delegates variant sanitization, category helpers, and ozon fetch/category routes cleanly', () => {
  const collectLines = linesOf('apps/server/src/routes/collect.ts');
  assert.ok(collectLines < 5800, `routes/collect.ts should shrink below 5800 lines, got ${collectLines}`);
  assert.ok(fs.existsSync(path.join(repoRoot, 'apps/server/src/routes/collect/variant-sanitize.ts')));
  assert.ok(fs.existsSync(path.join(repoRoot, 'apps/server/src/routes/collect/category-helpers.ts')));
  assert.ok(fs.existsSync(path.join(repoRoot, 'apps/server/src/routes/collect/ozon-fetch-and-category-routes.ts')));
});
