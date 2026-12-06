// P6b（彻底删旧代码：旧 precision-workbench、3286 行 direct-lane-panel.js、剩余 BYOK/托管/donor-workbench 执行栈）：
//   1. 旧工作台页面、旧面板、shared/hosted、shared/donor-workbench、39 个退役 shared/byok 模块等全部删除；
//   2. service-worker.js 不再加载任何 shared/byok/*、shared/hosted/*、shared/donor-workbench/*，同步脚本总数 <= 70；
//   3. manifest.json 移除 donor-workbench-bridge 内容脚本与 precision-workbench 暴露组；
//   4. lanes/jingpu 移除 P5 旧版工作台备用回退入口；popup.js 改开精铺通道；settings.html 移除已删 BYOK 链接；
//   5. runtime-message-policy.js 拒绝已删的 /pages/precision-workbench.html，保留 lanes/jingpu/workbench.html 全部 direct-* 权限。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const EXT = fileURLToPath(new URL('../extensions/ss-erp', import.meta.url));

const MUST_BE_DELETED = [
  'pages/precision-workbench.html',
  'pages/precision-workbench.js',
  'pages/precision-workbench.css',
  'pages/ai-provider-settings.html',
  'pages/ai-provider-settings.js',
  'pages/ai-provider-settings.css',
  'content/donor-workbench-bridge.js',
  'content/donor-workbench-bridge.css',
  'pages/donor/direct-lane-panel.js',
  'shared/hosted/ai-image-suite-workbench-adapter.js',
  'shared/hosted/ai-image-suite-candidate-preview-bridge.js',
  'shared/hosted/ai-image-suite-workbench-client.js',
  'shared/donor-workbench/precision-workflow.js',
  'shared/donor-workbench/workspace-contract.js',
  'shared/byok/workbench-runtime-handler.js',
  'shared/byok/profile-store.js',
  'shared/byok/device-session-lifecycle.js',
  'shared/byok/precision-frame-registration.js',
  'shared/erp-adapter/erp-source-precision-launch.js',
  'shared/publish/workbench-listing-publish-coordinator.js',
  'shared/publish/source-workbench-publish-controller.js',
  'shared/contracts/ai-image-workbench-v1.js',
  'shared/source-costing/ai-workbench-launch-context.js',
  'shared/collectors/donor-1688-capture.js',
];

const KEPT_MEDIA_EDITOR_BYOK = new Set(['profile-schema.js', 'image-input-inspector.js']);

function countSwImports(sw) {
  return [...sw.matchAll(/importScripts\s*\(([^)]+)\)/gu)]
    .flatMap((m) => [...m[1].matchAll(/['"]([^'"]+)['"]/gu)].map((x) => x[1]));
}

test('P6b: legacy precision-workbench, direct-lane-panel, hosted, donor-workbench and unused BYOK files are removed', () => {
  const remaining = MUST_BE_DELETED.filter((rel) => fs.existsSync(path.join(EXT, rel)));
  assert.deepEqual(remaining, []);
  assert.equal(fs.existsSync(path.join(EXT, 'shared/hosted')), false, 'shared/hosted 目录应彻底清空删除');
  assert.equal(fs.existsSync(path.join(EXT, 'shared/donor-workbench')), false, 'shared/donor-workbench 目录应彻底清空删除');
  const byokLeft = fs.readdirSync(path.join(EXT, 'shared/byok')).sort();
  assert.deepEqual(byokLeft, [...KEPT_MEDIA_EDITOR_BYOK].sort(), 'shared/byok 仅保留 media-editor.html 所需的 2 个无状态校验模块');
});

test('P6b: service-worker.js drops all BYOK/hosted/donor-workbench importScripts and stays <= 70 synchronous imports', () => {
  const sw = fs.readFileSync(path.join(EXT, 'background/service-worker.js'), 'utf8');
  const imports = countSwImports(sw);
  assert.ok(imports.length <= 70, `service-worker.js 同步 importScripts 应 <= 70，当前为 ${imports.length}`);
  for (const prefix of ['../shared/byok/', '../shared/hosted/', '../shared/donor-workbench/']) {
    const stale = imports.filter((item) => item.startsWith(prefix));
    assert.deepEqual(stale, [], `service-worker.js 不应再加载 ${prefix}`);
  }
});

test('P6b: manifest, jingpu workbench, popup and settings remove all legacy precision-workbench and BYOK links', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(EXT, 'manifest.json'), 'utf8'));
  const allScripts = (manifest.content_scripts || []).flatMap((cs) => [...(cs.js || []), ...(cs.css || [])]);
  assert.equal(allScripts.includes('content/donor-workbench-bridge.js'), false);
  const allWebRes = (manifest.web_accessible_resources || []).flatMap((g) => g.resources || []);
  assert.equal(allWebRes.includes('pages/precision-workbench.html'), false);
  assert.equal(allWebRes.includes('lanes/jingpu/workbench.html'), true);

  const wbHtml = fs.readFileSync(path.join(EXT, 'lanes/jingpu/workbench.html'), 'utf8');
  assert.equal(wbHtml.includes('jingpu-legacy-advanced'), false);
  const settingsHtml = fs.readFileSync(path.join(EXT, 'pages/settings.html'), 'utf8');
  assert.equal(settingsHtml.includes('ai-provider-settings.html'), false);
  const popupJs = fs.readFileSync(path.join(EXT, 'pages/popup.js'), 'utf8');
  assert.equal(popupJs.includes('precision-workbench-open'), false);
});

test('P6b: runtime-message-policy denies retired precision-workbench.html while allowing lanes/jingpu/workbench.html', () => {
  const runtimeId = 'test-ext-id';
  const policy = vm.runInNewContext(
    `${fs.readFileSync(path.join(EXT, 'shared/message-security/runtime-message-policy.js'), 'utf8')}\n`
    + `${fs.readFileSync(path.join(EXT, 'shared/message-security/runtime-message-authorization.js'), 'utf8')}\n`
    + 'globalThis.SS_ERP_RUNTIME_MESSAGE_POLICY;',
    { URL },
  );
  const legacySender = {
    id: runtimeId,
    url: `chrome-extension://${runtimeId}/pages/precision-workbench.html`,
    origin: `chrome-extension://${runtimeId}`,
    frameId: 5,
    documentId: 'doc-1',
    tab: { id: 10, url: 'https://detail.1688.com/offer/123.html' },
  };
  const jingpuSender = {
    ...legacySender,
    url: `chrome-extension://${runtimeId}/lanes/jingpu/workbench.html`,
  };
  assert.equal(policy.isAllowedRuntimeMessageSender('ss-erp:direct-ozon-probe', legacySender, runtimeId), false);
  assert.equal(policy.isAllowedRuntimeMessageSender('ss-erp:direct-ozon-probe', jingpuSender, runtimeId), true);
  assert.equal(policy.isAllowedRuntimeMessageSender('ss-erp:direct-image-host', jingpuSender, runtimeId), true);
});
