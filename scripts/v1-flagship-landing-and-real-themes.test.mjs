import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const repoRoot = process.cwd();
const read = (rel) => fs.readFileSync(path.join(repoRoot, rel), 'utf8');

test('V1-a: public landing page removes weird color-dot widget and upgrades to high-tech futuristic obsidian hero + Bento Grid', () => {
  const landing = read('apps/web/src/app/landing/page.tsx');
  assert.doesNotMatch(landing, /AccentThemeSwitcher/u);
  assert.match(landing, /#060913/u);
  assert.match(landing, /新一代跨境智能 ERP/u);
  assert.match(landing, /lg:col-span-7/u);
  assert.match(landing, /<footer\b/u);
  assert.match(landing, /<svg\b[\s\S]{0,600}<path\b/u);
});

test('V1-b: ERP topbar replaces 3 floating dots with a formal 3-theme preset selector (极简白昼 / 深空科技 / 温润商管)', () => {
  const switcher = read('apps/web/src/components/layout/accent-theme-switcher.tsx');
  const globals = read('apps/web/src/app/globals.css');
  assert.match(switcher, /极简白昼/u);
  assert.match(switcher, /深空科技/u);
  assert.match(switcher, /温润商管/u);
  assert.match(switcher, /useTheme/u);
  assert.match(globals, /\[data-theme-preset=['"]cyber['"]\]/u);
  assert.match(globals, /\[data-theme-preset=['"]forest['"]\]/u);
});

test('V1-c: topbar and extension dialog normalize v-prefix when comparing installed vs latest extension version', () => {
  const topbar = read('apps/web/src/components/layout/topbar.tsx');
  const dialog = read('apps/web/src/components/extension-token-dialog.tsx');
  assert.match(topbar, /replace\(\/\^v\/i,\s*''\)/u);
  assert.match(dialog, /replace\(\/\^v\/i,\s*''\)/u);
});

test('V1-d: NoticeList collapses cleanly when no announcements exist and dashboard quick links match renamed modules', () => {
  const notice = read('apps/web/src/components/dashboard/notice-list.tsx');
  const home = read('apps/web/src/app/(dashboard)/page.tsx');
  assert.match(notice, /if \(items\.length === 0\)/u);
  assert.match(home, /SKU 批量采集/u);
  assert.match(home, /在售商品/u);
});
