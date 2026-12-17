import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const REPO = process.cwd();

function lineCount(text) {
  if (!text) return 0;
  const lines = text.split(/\r?\n/u).length;
  return /\r?\n$/u.test(text) ? lines - 1 : lines;
}

test('M19-1: lanes/jingpu algorithmic modules moved to shared/ozon with >= 500 lines headroom', () => {
  for (const name of ['attribute-plan.js', 'category-detect.js', 'dictionary-match.js']) {
    const sharedPath = path.join(REPO, 'extensions/ss-erp/shared/ozon', name);
    const lanePath = path.join(REPO, 'extensions/ss-erp/lanes/jingpu', name);
    assert.ok(fs.existsSync(sharedPath), `missing shared/ozon/${name}`);
    const laneText = fs.readFileSync(lanePath, 'utf8');
    assert.ok(lineCount(laneText) <= 5, `lanes/jingpu/${name} should stay a thin re-export`);
    assert.match(laneText, new RegExp(`shared/ozon/${name.replace('.', '\\.')}`));
  }

  const root = path.join(REPO, 'extensions/ss-erp/lanes/jingpu');
  let total = 0;
  for (const entry of fs.readdirSync(root, { recursive: true, withFileTypes: true })) {
    if (entry.isFile() && /\.(?:m?js|html|css|json)$/u.test(entry.name)) {
      total += lineCount(fs.readFileSync(path.join(entry.parentPath, entry.name), 'utf8'));
    }
  }
  assert.ok(total <= 7500, `lanes/jingpu total should be <= 7500 after slimming, got ${total}`);
});

test('M19-2: /agent supports shop-scoped key creation and draft review/reject actions', () => {
  const agentPage = fs.readFileSync(path.join(REPO, 'apps/web/src/app/(dashboard)/agent/page.tsx'), 'utf8');
  assert.match(agentPage, /selectedShopIds/);
  assert.match(agentPage, /shopIds:\s*selectedShopIds/);
  assert.match(agentPage, /\/api\/mcp\/drafts\/\$\{encodeURIComponent/);
  assert.match(agentPage, /去编辑\/上架/);
});

test('M19-3: /admin/ops wires Webhook alert config & test button and database-backup sends ops alerts', () => {
  const opsPage = fs.readFileSync(path.join(REPO, 'apps/web/src/app/(dashboard)/admin/ops/page.tsx'), 'utf8');
  const backupWorker = fs.readFileSync(path.join(REPO, 'apps/server/src/workers/database-backup.ts'), 'utf8');
  const configSchema = fs.readFileSync(path.join(REPO, 'apps/server/src/config/system-config-schema.ts'), 'utf8');
  assert.match(opsPage, /\/api\/admin\/system-status\/ops\/alert-webhook/);
  assert.match(opsPage, /\/api\/admin\/system-status\/ops\/test-alert/);
  assert.match(backupWorker, /sendOpsAlert/);
  assert.match(configSchema, /ops_alert_webhook_url/);
});

test('M19-4: 5 high-frequency seller components have zero native <select> tags', () => {
  const files = [
    'apps/web/src/components/orders/order-filter-bar.tsx',
    'apps/web/src/components/collect/collect-dialogs.tsx',
    'apps/web/src/components/collect/selection-pool-panel.tsx',
    'apps/web/src/components/collect-batch/batch-config-card.tsx',
    'apps/web/src/components/ozon/sync-action-dialog.tsx',
  ];
  for (const rel of files) {
    const content = fs.readFileSync(path.join(REPO, rel), 'utf8');
    assert.doesNotMatch(content, /<select[\s>]/u, `${rel} should not contain native <select>`);
    assert.match(content, /SelectMenu/, `${rel} should use SelectMenu`);
  }
});

test('M19-5: dev-docs/MODULE-MAP.md exists and indexes extension, server, web, and verification commands', () => {
  const mapText = fs.readFileSync(path.join(REPO, 'dev-docs/MODULE-MAP.md'), 'utf8');
  assert.match(mapText, /jingpu-lane-boundary\.test\.mjs/);
  assert.match(mapText, /ozon-advertising-sync\.ts/);
  assert.match(mapText, /ops-alert\.ts/);
  assert.match(mapText, /select-menu\.tsx/);
});
