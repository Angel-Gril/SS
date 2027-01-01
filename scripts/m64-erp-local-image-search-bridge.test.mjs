import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const source = readFileSync(
  new URL('../extensions/ss-erp/shared/message-security/runtime-message-policy.js', import.meta.url),
  'utf8',
);
const context = vm.createContext({ URL });
vm.runInContext(source, context);
const policy = context.SS_ERP_LEGACY_MESSAGE_POLICY;
const id = 'lcfdojipalddoddjbmhimhojkamdagag';
const allowed = (url) => policy.isAllowedRuntimeMessageSender('ss-erp:ozon-source-image-search', {
  id, frameId: 0, url, origin: new URL(url).origin, tab: { id: 1, url },
}, id);

test('M64 ERP costing pages may request the local 1688 image search', () => {
  assert.equal(allowed('https://ss-erp.com/collect/costing'), true);
  assert.equal(allowed('https://ss-erp.cn/collect/costing'), true);
});

test('M64 unrelated sites still cannot request the local 1688 image search', () => {
  assert.equal(allowed('https://example.com/collect/costing'), false);
  assert.equal(allowed('https://ss-erp.com.example.com/collect/costing'), false);
});

test('M64 review drawer reloads its form when research replaces the current item', () => {
  const drawer = readFileSync(
    new URL('../apps/web/src/components/collect/costing-fast-review-drawer.tsx', import.meta.url),
    'utf8',
  );
  assert.match(drawer, /setSaveToL0Mapping\(true\);\s*\}, \[open, item, candidates\]\);/);
});
