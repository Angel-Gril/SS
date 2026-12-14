import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const repoRoot = process.cwd();
const read = (rel) => fs.readFileSync(path.join(repoRoot, rel), 'utf8');

test('R1-a: globals.css defines all 3 selectable light themes (A ink default, B emerald, C blue) and topbar mounts AccentThemeSwitcher', () => {
  const globals = read('apps/web/src/app/globals.css');
  const topbar = read('apps/web/src/components/layout/topbar.tsx');
  const switcherPath = path.join(repoRoot, 'apps/web/src/components/layout/accent-theme-switcher.tsx');

  assert.equal(fs.existsSync(switcherPath), true, 'accent-theme-switcher.tsx must exist');
  assert.match(globals, /--primary:\s*(221 83% 53%|240 6% 10%);/u);
  assert.match(globals, /\[data-accent=['"]emerald['"]\]/u);
  assert.match(globals, /\[data-accent=['"]blue['"]\]/u);
  assert.match(topbar, /AccentThemeSwitcher/u);
});

test('R1-b: sidebar removes colloquial XX相关 labels, single-child fake folders, and duplicate announcements while adding structured business sections', () => {
  const sidebar = read('apps/web/src/components/layout/sidebar.tsx');
  assert.doesNotMatch(sidebar, /label:\s*'仓储相关'/u);
  assert.doesNotMatch(sidebar, /label:\s*'快递相关'/u);
  assert.doesNotMatch(sidebar, /label:\s*'库存管理'/u);
  assert.match(sidebar, /section:\s*'商品与刊登'/u);
  assert.match(sidebar, /section:\s*'订单与履约'/u);
  assert.match(sidebar, /section:\s*'店铺与经营'/u);
  assert.match(sidebar, /label:\s*'工作台'/u);
  assert.match(sidebar, /label:\s*'国内中转仓'/u);
  assert.match(sidebar, /label:\s*'售后与快递'/u);
  assert.match(sidebar, /label:\s*'买家消息'/u);
});

test('R1-c: ExtensionTokenDialog checks latest extension version for upgrade banner and collapses advanced shop/device management when already paired', () => {
  const dialog = read('apps/web/src/components/extension-token-dialog.tsx');
  assert.match(dialog, /\/api\/extensions\/latest/u);
  assert.match(dialog, /前往更新/u);
  assert.match(dialog, /授权店铺|管理授权店铺与已配对设备/u);
  assert.doesNotMatch(dialog, /shop\.id\.slice\(0,\s*8\)/u);
});

test('R1-d: /catalog eliminates truncated (...) tab count and adds actionable CTAs in empty state', () => {
  const catalog = read('apps/web/src/app/(dashboard)/catalog/page.tsx');
  assert.doesNotMatch(catalog, /myRows\.length \|\| '\.\.\.'/u);
  assert.match(catalog, /href="\/collect\/batch"/u);
});
