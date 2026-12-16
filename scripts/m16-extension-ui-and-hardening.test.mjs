import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const repoRoot = fileURLToPath(new URL('..', import.meta.url));
const read = (rel) => fs.readFileSync(path.join(repoRoot, rel), 'utf8');

test('M16-1: extension authorizes batch-follow-patrol, scan-competitor-shop, and direct-ai-models properly; upload-queue-worker stays well below 520 lines; manifest synced', () => {
  const ctx = vm.createContext({ URL, Set, Map });
  vm.runInContext(read('extensions/ss-erp/shared/message-security/runtime-message-policy.js'), ctx);
  vm.runInContext(read('extensions/ss-erp/shared/message-security/runtime-message-authorization.js'), ctx);
  const policy = ctx.SS_ERP_RUNTIME_MESSAGE_POLICY;
  const runtimeId = 'lcfdojipalddoddjbmhimhojkamdagag';
  const origin = `chrome-extension://${runtimeId}`;

  for (const msgType of ['ss-erp:batch-follow-patrol', 'ss-erp:scan-competitor-shop']) {
    assert.equal(
      policy.isAllowedRuntimeMessageSender(msgType, {
        id: runtimeId, url: 'https://app.ss-erp.com/follow-patrol', origin: 'https://app.ss-erp.com', frameId: 0, documentId: 'd-erp',
        tab: { id: 9, url: 'https://app.ss-erp.com/follow-patrol' },
      }, runtimeId),
      true,
      `ERP page must be authorized for ${msgType}`,
    );
  }
  assert.equal(
    policy.isAllowedRuntimeMessageSender('ss-erp:direct-ai-models', {
      id: runtimeId, url: `${origin}/lanes/jingpu/workbench.html`, origin, frameId: 5, documentId: 'd-wb',
      tab: { id: 7, url: 'https://detail.1688.com/offer/123.html' },
    }, runtimeId),
    true,
    'workbench must be authorized for ss-erp:direct-ai-models',
  );

  const workerLines = read('extensions/ss-erp/lanes/jingpu/upload-queue-worker.js').split(/\r?\n/).length;
  assert.ok(workerLines <= 520, `upload-queue-worker.js must be slimmed <= 520 lines (got ${workerLines})`);

  const manifest = JSON.parse(read('extensions/ss-erp/manifest.json'));
  assert.notEqual(manifest.version, '1.0.499', 'source manifest version must be updated beyond 1.0.499');

  const fb = read('extensions/ss-erp/shared/ozon/seller-tab-publish-fallback.js');
  assert.match(fb, /experimental/iu);
});

test('M16-2: follow-patrol, competitor-monitor, orders/chat blacklist, workspace-tab-bar, deploy.sh nice, and high-frequency SelectMenu upgrades are wired', () => {
  const followPage = read('apps/web/src/app/(dashboard)/follow-patrol/page.tsx');
  assert.match(followPage, /ss-erp:batch-follow-patrol/u);

  const compPage = read('apps/web/src/app/(dashboard)/competitor-monitor/page.tsx');
  assert.match(compPage, /ss-erp:scan-competitor-shop/u);

  const productsPage = read('apps/web/src/app/(dashboard)/products/page.tsx');
  assert.match(productsPage, /加入跟卖巡查|follow-patrol/u);

  const ordersPage = read('apps/web/src/app/(dashboard)/orders/page.tsx');
  assert.match(ordersPage, /\/api\/business-insights\/blacklist/u);

  const chatPage = read('apps/web/src/app/(dashboard)/chat/page.tsx');
  assert.match(chatPage, /\/api\/business-insights\/blacklist/u);

  const tabBar = read('apps/web/src/components/layout/workspace-tab-bar.tsx');
  assert.match(tabBar, /'\/express\/returns':\s*'退件申请'/u);
  assert.match(tabBar, /'\/express\/issues':\s*'问题处理'/u);
  assert.match(tabBar, /ROUTE_LABELS\[item\.path\]\s*\|\|/u);

  const deploySh = read('scripts/deploy.sh');
  assert.match(deploySh, /nice -n 10/u);

  for (const rel of [
    'apps/web/src/app/(dashboard)/orders/stats/page.tsx',
    'apps/web/src/app/(dashboard)/orders/returns/page.tsx',
    'apps/web/src/app/(dashboard)/orders/ship/page.tsx',
    'apps/web/src/app/(dashboard)/orders/logistics/page.tsx',
    'apps/web/src/app/(dashboard)/express/issues/page.tsx',
    'apps/web/src/app/(dashboard)/supply/goods/page.tsx',
    'apps/web/src/app/(dashboard)/finance/logistics/page.tsx',
    'apps/web/src/app/(dashboard)/collect/page.tsx',
    'apps/web/src/app/(dashboard)/products/[id]/edit/page.tsx',
  ]) {
    assert.equal(/<select\b/.test(read(rel)), false, `${rel} must replace raw <select> with SelectMenu`);
  }
});
