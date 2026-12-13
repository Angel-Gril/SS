import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const repoRoot = fileURLToPath(new URL('..', import.meta.url));
const read = (rel) => fs.readFileSync(path.join(repoRoot, rel), 'utf8');

test('M2-a: dashboard layout mounts WorkspaceTabBar for multi-tab switching with close-others action', () => {
  const layout = read('apps/web/src/app/(dashboard)/layout.tsx');
  const tabBarPath = path.join(repoRoot, 'apps/web/src/components/layout/workspace-tab-bar.tsx');
  assert.ok(fs.existsSync(tabBarPath), 'workspace-tab-bar.tsx should exist');
  const tabBar = fs.readFileSync(tabBarPath, 'utf8');
  assert.match(layout, /WorkspaceTabBar/u);
  assert.match(tabBar, /关闭其他/u);
});

test('M2-b: /help upgrades to Knowledge & Commission Center with searchable 3-tier Ozon commission rates and changelog', () => {
  const help = read('apps/web/src/app/(dashboard)/help/page.tsx');
  const commPath = path.join(repoRoot, 'apps/web/src/components/help/ozon-commission-table.tsx');
  assert.ok(fs.existsSync(commPath), 'ozon-commission-table.tsx should exist');
  const comm = fs.readFileSync(commPath, 'utf8');
  assert.match(help, /OzonCommissionTable/u);
  assert.match(help, /更新日志/u);
  assert.match(comm, /135/u);
  assert.match(comm, /448/u);
  assert.match(comm, /449/u);
});

test('M2-c: /chat adds Russian reply templates, ZH<->RU translation endpoint, send log, and buyer blacklist', () => {
  const chatRoute = read('apps/server/src/routes/chat.ts');
  const chatPage = read('apps/web/src/app/(dashboard)/chat/page.tsx');
  assert.match(chatRoute, /\/translate/u);
  assert.match(chatPage, /快捷话术/u);
  assert.match(chatPage, /黑名单/u);
  assert.match(chatPage, /\/api\/chat\/translate/u);
});
