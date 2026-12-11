import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const repoRoot = process.cwd();
const read = (rel) => fs.readFileSync(path.join(repoRoot, rel), 'utf8');

test('P2: routes/collect.ts extracts metadata/draft, ozon-attribute, and publish-media helpers and shrinks under 3,900 lines', () => {
  const collectSrc = read('apps/server/src/routes/collect.ts');
  const lines = collectSrc.split(/\r?\n/).length;
  assert.ok(lines < 3900, `routes/collect.ts should be < 3900 lines after P2 modular split, got ${lines}`);

  const modules = [
    'apps/server/src/routes/collect/metadata-and-draft-helpers.ts',
    'apps/server/src/routes/collect/ozon-attribute-helpers.ts',
    'apps/server/src/routes/collect/publish-media-helpers.ts',
  ];
  for (const mod of modules) {
    assert.equal(fs.existsSync(path.join(repoRoot, mod)), true, `${mod} must exist`);
  }

  assert.match(collectSrc, /from\s+['"]\.\/collect\/metadata-and-draft-helpers\.js['"]/u);
  assert.match(collectSrc, /from\s+['"]\.\/collect\/ozon-attribute-helpers\.js['"]/u);
  assert.match(collectSrc, /from\s+['"]\.\/collect\/publish-media-helpers\.js['"]/u);
});
