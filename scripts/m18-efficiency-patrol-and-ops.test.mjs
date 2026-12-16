import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const repoRoot = fileURLToPath(new URL('..', import.meta.url));
const read = (rel) => fs.readFileSync(path.join(repoRoot, rel), 'utf8');

test('M18-1: follow-patrol and competitor-shop scanners live in shared/ozon/patrol-and-competitor.js using Ozon tab context, risk guard, and modal seller fallback', () => {
  const modPath = path.join(repoRoot, 'extensions/ss-erp/shared/ozon/patrol-and-competitor.js');
  assert.ok(fs.existsSync(modPath), 'shared/ozon/patrol-and-competitor.js must exist');
  const mod = fs.readFileSync(modPath, 'utf8');
  assert.match(mod, /SS_ERP_OZON_PATROL_AND_COMPETITOR/u);
  assert.match(mod, /SS_ERP_OZON_RISK_CONTROL_GUARD/u);
  assert.match(mod, /getOzonPublicTab|scripting\.executeScript/u, 'must prefer Ozon public tab context to avoid SW 403 WAF');
  assert.match(mod, /modal|otherOffers|webOtherOffers/iu, 'must parse folded other-sellers modal when present');

  const sw = read('extensions/ss-erp/background/service-worker.js');
  const cb = read('extensions/ss-erp/background/collect-background.js');
  assert.match(cb, /importScripts\(['"]\.\.\/shared\/ozon\/patrol-and-competitor\.js['"]\)/u);
  assert.match(sw, /SS_ERP_OZON_PATROL_AND_COMPETITOR/u);
  assert.match(sw, /scanFollowPatrolBatch/u);
  assert.match(sw, /scanCompetitorShop/u);
});

test('M18-2: remaining 3 operational pages (/finance, /ozon-pickup-points, /listing) use SelectMenu with zero native <select>', () => {
  for (const rel of [
    'apps/web/src/app/(dashboard)/finance/page.tsx',
    'apps/web/src/app/(dashboard)/ozon-pickup-points/page.tsx',
    'apps/web/src/app/(dashboard)/listing/page.tsx',
  ]) {
    const src = read(rel);
    assert.doesNotMatch(src, /<select\b/u, `${rel} should have zero native <select>`);
    assert.match(src, /SelectMenu/u, `${rel} should use SelectMenu`);
  }
});

test('M18-3: /admin/ops surfaces PostgreSQL top table sizes and retention cleanup status', () => {
  const opsApi = read('apps/server/src/routes/system-status.ts');
  const opsPage = read('apps/web/src/app/(dashboard)/admin/ops/page.tsx');
  assert.match(opsApi, /pg_total_relation_size/u, 'ops API should query PostgreSQL table sizes');
  assert.match(opsApi, /retention_cleanup_dry_run/u, 'ops API should expose retention dryRun state');
  assert.match(opsPage, /dbTables/u, 'admin/ops page should display database table sizes');
  assert.match(opsPage, /数据留存|留存清理/u, 'admin/ops page should display retention cleanup status');
});
