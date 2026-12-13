import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const repoRoot = process.cwd();
const read = (rel) => fs.readFileSync(path.join(repoRoot, rel), 'utf8');

test('R3: landing page aligns with the minimalist light design language, updated ERP preview, and 3-pillar workflow', () => {
  const landing = read('apps/web/src/app/landing/page.tsx');
  assert.match(landing, /AccentThemeSwitcher/u);
  assert.match(landing, /精铺直连与批量采集/u);
  assert.match(landing, /多店订单与合并打单/u);
  assert.match(landing, /跨币种利润与月报核算/u);
  assert.doesNotMatch(landing, /bg-slate-900/u);
});
