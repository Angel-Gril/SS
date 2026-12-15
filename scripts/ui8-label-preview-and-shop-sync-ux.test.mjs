import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const repoRoot = fileURLToPath(new URL('..', import.meta.url));
const read = (rel) => fs.readFileSync(path.join(repoRoot, rel), 'utf8');

test('UI-8a: LabelPreviewDialog uses compact error card, supports in-dialog one-click stock-ready for awaiting_packaging, and provides retry button', () => {
  const dialog = read('apps/web/src/components/orders/label-preview-dialog.tsx');
  assert.match(dialog, /待打包|awaiting_packaging/u, 'must detect awaiting_packaging error state');
  assert.match(dialog, /\/stock-ready/u, 'must allow confirming stock-ready directly inside label dialog');
  assert.match(dialog, /一键确认备货|立即确认备货/u, 'must expose clear one-click confirm stock-ready button');
  assert.match(dialog, /重新获取/u, 'must expose retry button inside label dialog');
  assert.match(dialog, /pdfUrl\s*\?\s*['"][^'"]*h-\[88dvh\]|pdfUrl\s*\?\s*['"][^'"]*max-w-4xl/u, 'must only expand to full PDF viewer height when pdfUrl is ready');

  const ordersPage = read('apps/web/src/app/(dashboard)/orders/page.tsx');
  assert.match(ordersPage, /<LabelPreviewDialog[\s\S]{0,160}onOrderUpdated=/u, 'orders page must refresh list when stock-ready is triggered inside label dialog');
  assert.ok(ordersPage.split(/\r?\n/).length < 1000, 'orders/page.tsx must stay under 1000 lines');
});

test('UI-8b: /shops/ozon eliminates duplicate sync toast, adds one-click Sync All button, triggers product+order sync, and shows live per-shop sync status', () => {
  const shopsPage = read('apps/web/src/app/(dashboard)/shops/ozon/page.tsx');
  assert.doesNotMatch(shopsPage, /title:\s*res\.code === 1 \? '同步任务已创建'/u, 'must not show generic duplicate 同步任务已创建 toast');
  assert.match(shopsPage, /\/api\/ozon-sync\/trigger/u, 'must use /api/ozon-sync/trigger for product + order sync');
  assert.match(shopsPage, /\/api\/ozon-sync\/runs/u, 'must load live sync runs for inline row status');
  assert.match(shopsPage, /handleSyncAll/u, 'must provide one-click sync all shops handler');
  assert.match(shopsPage, /同步全部店铺/u, 'must display Sync All Shops button in top toolbar');
  assert.match(shopsPage, /\/shops\/ozon\/sync-center/u, 'must link to Ozon Sync Center');
});
