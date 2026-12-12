import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const repoRoot = process.cwd();
const read = (rel) => fs.readFileSync(path.join(repoRoot, rel), 'utf8');
const lineCount = (src) => src.split(/\r?\n/).length;

test('Phase 2: routes/collect.ts extracts batch-collect and source-category-gate helpers under 2,900 lines', () => {
  const src = read('apps/server/src/routes/collect.ts');
  const lines = lineCount(src);
  assert.ok(lines < 2900, `routes/collect.ts should be < 2900 lines, got ${lines}`);

  for (const mod of [
    'apps/server/src/routes/collect/batch-collect-helpers.ts',
    'apps/server/src/routes/collect/source-category-gate.ts',
  ]) {
    assert.equal(fs.existsSync(path.join(repoRoot, mod)), true, `${mod} must exist`);
  }

  assert.match(src, /from\s+['"]\.\/collect\/batch-collect-helpers\.js['"]/u);
  assert.match(src, /from\s+['"]\.\/collect\/source-category-gate\.js['"]/u);
});

test('Phase 2: routes/listing.ts extracts browser-one-click and picture-refresh helpers under 1,850 lines', () => {
  const src = read('apps/server/src/routes/listing.ts');
  const lines = lineCount(src);
  assert.ok(lines < 1850, `routes/listing.ts should be < 1850 lines, got ${lines}`);

  for (const mod of [
    'apps/server/src/routes/listing/browser-one-click-helpers.ts',
    'apps/server/src/routes/listing/picture-refresh-helpers.ts',
  ]) {
    assert.equal(fs.existsSync(path.join(repoRoot, mod)), true, `${mod} must exist`);
  }

  assert.match(src, /from\s+['"]\.\/listing\/browser-one-click-helpers\.js['"]/u);
  assert.match(src, /from\s+['"]\.\/listing\/picture-refresh-helpers\.js['"]/u);
});

test('Phase 2: routes/ai-images.ts extracts schemas and readiness/formatters under 1,750 lines', () => {
  const src = read('apps/server/src/routes/ai-images.ts');
  const lines = lineCount(src);
  assert.ok(lines < 1750, `routes/ai-images.ts should be < 1750 lines, got ${lines}`);

  for (const mod of [
    'apps/server/src/routes/ai-images/schemas.ts',
    'apps/server/src/routes/ai-images/readiness-and-formatters.ts',
  ]) {
    assert.equal(fs.existsSync(path.join(repoRoot, mod)), true, `${mod} must exist`);
  }

  assert.match(src, /from\s+['"]\.\/ai-images\/schemas\.js['"]/u);
  assert.match(src, /from\s+['"]\.\/ai-images\/readiness-and-formatters\.js['"]/u);
});

test('Phase 2: extension manifest baseline version is aligned to at least 1.0.499', () => {
  const manifest = JSON.parse(read('extensions/ss-erp/manifest.json'));
  const parts = String(manifest.version || '').split('.').map((n) => Number(n));
  assert.equal(parts.length, 3, `manifest version should be semver x.y.z, got ${manifest.version}`);
  assert.ok(
    parts[0] > 1 || (parts[0] === 1 && (parts[1] > 0 || parts[2] >= 499)),
    `manifest version should be >= 1.0.499, got ${manifest.version}`,
  );
});

test('Phase 3 cleanup: retired content/source-listing-workbench.js/.css are removed and permanently banned', () => {
  for (const rel of [
    'extensions/ss-erp/content/source-listing-workbench.js',
    'extensions/ss-erp/content/source-listing-workbench.css',
    'scripts/extension-source-listing-workbench.test.mjs',
  ]) {
    assert.equal(fs.existsSync(path.join(repoRoot, rel)), false, `${rel} should be deleted`);
  }
  const verifier = read('scripts/verify-extension-package.mjs');
  assert.match(verifier, /'content\/source-listing-workbench\.js'/u);
  assert.match(verifier, /'content\/source-listing-workbench\.css'/u);
});
