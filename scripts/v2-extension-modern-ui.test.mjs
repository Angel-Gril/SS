import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const repoRoot = process.cwd();
const read = (rel) => fs.readFileSync(path.join(repoRoot, rel), 'utf8');

test('V2-a: extension shared/ui/tokens.css upgrades from neon lavender (#6654f5) to refined minimalist obsidian-ink (#18181b)', () => {
  const tokens = read('extensions/ss-erp/shared/ui/tokens.css');
  assert.match(tokens, /--ss-brand:\s*#18181b/iu);
  assert.doesNotMatch(tokens, /#6654f5/iu);
});

test('V2-b: ozon-list-overlay product card removes peach/orange borders and places 采集/跟卖 and 展开 on one compact horizontal row', () => {
  const overlay = read('extensions/ss-erp/content/ozon-list-overlay.js');
  assert.doesNotMatch(overlay, /#fed7aa|#fdba74|#ffedd5|#a16207/iu);
  assert.doesNotMatch(overlay, /#6654f5/iu);
  assert.match(
    overlay,
    /class="ss-erp-actions"[\s\S]{0,600}data-role="collect-follow"[\s\S]{0,500}class="ss-erp-expand-btn"/u,
    'collect-follow and expand buttons should sit side-by-side in one compact actions row',
  );
});

test('V2-c: ozon-list-overlay modals (选品规则 / 展示字段 / 规则筛选) use sleek modern 14px-16px radius and clean white headers (zero XP 4px purple bars)', () => {
  const overlay = read('extensions/ss-erp/content/ozon-list-overlay.js');
  assert.match(overlay, /border-radius:16px/u);
  assert.match(overlay, /backdrop-filter:blur\(4px\)/u);
  assert.doesNotMatch(overlay, /width:min\(720px[\s\S]{0,120}border-radius:4px/u);
  assert.doesNotMatch(overlay, /width:min\(1240px[\s\S]{0,120}border-radius:4px/u);
});

test('V2-d: extension settings.html replaces raw English seller+official jargon with clean Chinese labels', () => {
  const settings = read('extensions/ss-erp/pages/settings.html');
  assert.doesNotMatch(settings, /一键同步 seller\+official/u);
  assert.doesNotMatch(settings, /打开 official 运费页/u);
  assert.match(settings, /一键同步卖家与官方运费/u);
  assert.match(settings, /打开官方运费页/u);
});
