import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const repoRoot = process.cwd();
const sourceExtensionDir = path.resolve(repoRoot, 'extensions/ss-erp');
const tempPrefix = path.join(os.tmpdir(), 'ss-erp-donor-package-verifier-');
const tempRoot = mkdtempSync(tempPrefix);
const sourceDir = path.join(tempRoot, 'source');
const outRoot = path.join(tempRoot, 'packages');
const retiredFiles = [
  'content/source-listing-workbench.js',
  'content/source-listing-workbench.css',
];

function verify(extensionDir, target) {
  return spawnSync(process.execPath, ['scripts/verify-extension-package.mjs'], {
    cwd: repoRoot,
    encoding: 'utf8',
    env: {
      ...process.env,
      EXTENSION_DIR: extensionDir,
      EXTENSION_TARGET: target,
    },
    maxBuffer: 16 * 1024 * 1024,
  });
}

try {
  cpSync(sourceExtensionDir, sourceDir, { recursive: true });

  // Retired workbench UI files are permanently deleted from source and must not
  // reach any installable target. Retained calculator and execution owners remain present.
  for (const file of retiredFiles) {
    assert.equal(existsSync(path.join(sourceDir, file)), false, `source extension must not retain retired UI: ${file}`);
  }
  for (const target of ['cloud', 'local']) {
    const build = spawnSync(process.execPath, ['scripts/build-extension-package.mjs', target], {
      cwd: repoRoot,
      encoding: 'utf8',
      env: { ...process.env, EXTENSION_SOURCE_DIR: sourceDir, EXTENSION_OUT_DIR: outRoot },
      maxBuffer: 16 * 1024 * 1024,
    });
    assert.equal(build.status, 0, `${build.stdout}\n${build.stderr}`);
    const builtDir = path.join(outRoot, `ss-erp-${target}`);
    for (const file of retiredFiles) {
      assert.equal(existsSync(path.join(builtDir, file)), false, `${target} package contains retired UI: ${file}`);
    }
    for (const file of [
      'lanes/jingpu/workbench.html',
      'content/source-costing-panel.js',
      'content/donor/adapter-1688.js',
      'pages/donor/ozon-category-search.js',
    ]) assert.equal(existsSync(path.join(builtDir, file)), true, `${target} package lost a retained owner: ${file}`);
    for (const retired of [
      'pages/ai-image-workbench.html',
      'pages/precision-workbench.html',
      'pages/donor/direct-lane-panel.js',
    ]) assert.equal(existsSync(path.join(builtDir, retired)), false, `${target} package must not include retired file: ${retired}`);
    const normal = verify(builtDir, target);
    assert.equal(normal.status, 0, `${normal.stdout}\n${normal.stderr}`);
  }

  const extensionDir = path.join(outRoot, 'ss-erp-cloud');

  unlinkSync(path.join(extensionDir, 'pages/donor/ozon-category-search.js'));
  const missingSearch = verify(extensionDir, 'cloud');
  assert.notEqual(missingSearch.status, 0, 'a package without a required jingpu shared module must fail');
  assert.match(`${missingSearch.stdout}\n${missingSearch.stderr}`, /jingpu shared file pages\/donor\/ozon-category-search\.js missing/u);
  cpSync(path.join(sourceDir, 'pages/donor/ozon-category-search.js'), path.join(extensionDir, 'pages/donor/ozon-category-search.js'));

  const manifestPath = path.join(extensionDir, 'manifest.json');
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  const laneResources = manifest.web_accessible_resources.find((group) => (
    group.resources?.includes('lanes/jingpu/workbench.html')
  ));
  assert.ok(laneResources);
  laneResources.matches.push('<all_urls>');
  manifest.content_scripts.push({
    matches: ['https://detail.1688.com/*'],
    js: ['content/source-listing-workbench.js'],
    css: ['content/source-listing-workbench.css'],
  });
  writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
  for (const file of retiredFiles) writeFileSync(path.join(extensionDir, file), '/* retired workbench UI */\n');
  writeFileSync(path.join(extensionDir, 'pages/precision-workbench.html'), '<!doctype html><title>retired</title>\n');

  const result = verify(extensionDir, 'cloud');
  const output = `${result.stdout || ''}\n${result.stderr || ''}`;
  assert.notEqual(result.status, 0, 'a weakened package must fail verification');
  assert.match(output, /jingpu lane web-accessible boundary is not exact/u);
  assert.match(output, /retired legacy workbench file is still present: pages\/precision-workbench\.html/u);
  assert.match(output, /retired workbench UI is still loaded by the manifest/u);
  for (const file of retiredFiles) {
    assert.ok(output.includes(`retired workbench UI is included in the installable package: ${file}`));
  }
} finally {
  assert.ok(tempRoot.startsWith(tempPrefix));
  rmSync(tempRoot, { recursive: true, force: true });
}

console.log('PASS extension donor workbench package verifier contract');
