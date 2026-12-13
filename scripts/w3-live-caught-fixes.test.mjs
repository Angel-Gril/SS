import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const repoRoot = fileURLToPath(new URL('..', import.meta.url));
const read = (rel) => fs.readFileSync(path.join(repoRoot, rel), 'utf8');

test('W3-a: POST /api/collect/publish-ozon allows pure Ozon-to-Ozon items on v2_only shops while still blocking domestic source items', () => {
  const collectRoute = read('apps/server/src/routes/collect.ts');
  assert.match(collectRoute, /isPureOzonFollowOrClonePublish/u);
  assert.match(collectRoute, /if\s*\(!isPureOzonFollowOrClonePublish\)\s*\{[\s\S]{0,200}assertCurrentLegacyPublish/u);
});

test('W3-b: topbar and extension-token-dialog use semver comparison so newer local extension (1.0.505 > 1.0.500) is never flagged outdated', () => {
  const topbar = read('apps/web/src/components/layout/topbar.tsx');
  const dialog = read('apps/web/src/components/extension-token-dialog.tsx');
  assert.doesNotMatch(topbar, /installed !== latestVer/u);
  assert.match(topbar, /isSemverOlder/u);
  assert.doesNotMatch(dialog, /replace\(\/\^v\/i,\s*''\)\s*!==\s*latestExtVersion/u);
  assert.match(dialog, /isSemverOlder/u);
});

test('W3-c: single-item direct publish in /collect initializes publishUseItemCategory from item metadata', () => {
  const collectPage = read('apps/web/src/app/(dashboard)/collect/page.tsx');
  assert.match(
    collectPage,
    /onSinglePublish=\{\(row\)\s*=>\s*\{[\s\S]{0,160}setPublishUseItemCategory\(shouldDefaultUseItemCategoryForPublish\(\[row\]\)\)/u,
  );
});
