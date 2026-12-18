import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const REPO = process.cwd();
const read = (rel) => fs.readFileSync(path.join(REPO, rel), 'utf8');

test('M21-1: root / always renders landing page and workspace lives at /dashboard', () => {
  assert.equal(fs.existsSync(path.join(REPO, 'apps/web/src/app/(dashboard)/page.tsx')), false);
  assert.equal(fs.existsSync(path.join(REPO, 'apps/web/src/app/(dashboard)/dashboard/page.tsx')), true);
  const rootPage = read('apps/web/src/app/page.tsx');
  assert.match(rootPage, /landing\/page/u);

  const sidebar = read('apps/web/src/components/layout/sidebar.tsx');
  assert.match(sidebar, /label:\s*'工作台'[\s\S]{0,80}href:\s*'\/dashboard'/u);

  const tabBar = read('apps/web/src/components/layout/workspace-tab-bar.tsx');
  assert.match(tabBar, /HOME_TAB:\s*WorkspaceTab\s*=\s*\{\s*path:\s*'\/dashboard',\s*label:\s*'工作台'\s*\}/u);

  const layout = read('apps/web/src/app/(dashboard)/layout.tsx');
  assert.match(layout, /return '\/dashboard';/u);
});

test('M21-2: auth pages use fluid ink glassmorphism shell and remove public admin-login clutter & jargon', () => {
  const shell = read('apps/web/src/components/auth/auth-fluid-shell.tsx');
  assert.match(shell, /FluidInkCanvas/u);
  assert.match(shell, /prefers-reduced-motion/u);
  assert.match(shell, /backdrop-blur-2xl/u);
  assert.match(shell, /移动流墨/u);

  const login = read('apps/web/src/app/(auth)/login/page-client.tsx');
  assert.match(login, /AuthFluidShell/u);
  assert.doesNotMatch(login, /切换管理员登录/u);
  assert.doesNotMatch(login, /管理员账号/u);
  assert.doesNotMatch(login, /仅延长此设备的登录状态/u);
  assert.match(login, /returnTo \|\| '\/dashboard'/u);

  const adminLogin = read('apps/web/src/app/(auth)/admin/login/page-client.tsx');
  assert.match(adminLogin, /AuthFluidShell/u);
  assert.doesNotMatch(adminLogin, /同域统一鉴权/u);

  const challenge = read('apps/web/src/components/auth/human-challenge.tsx');
  assert.match(challenge, /正在加载安全验证/u);
  assert.match(challenge, /onWidgetLoad/u);
});

test('M21-3: manifest.json baseline version is aligned to >= 1.0.526 and extension connects to /dashboard', () => {
  const manifest = JSON.parse(read('extensions/ss-erp/manifest.json'));
  const parts = String(manifest.version).split('.').map(Number);
  assert.ok(parts[0] > 1 || parts[1] > 0 || parts[2] >= 526, `expected >= 1.0.526, got ${manifest.version}`);

  for (const rel of [
    'extensions/ss-erp/lanes/jingpu/stores.js',
    'extensions/ss-erp/pages/popup.js',
    'extensions/ss-erp/pages/settings.js',
  ]) {
    assert.match(read(rel), /\/dashboard\?extensionAuth=connect/u, rel);
  }
});
