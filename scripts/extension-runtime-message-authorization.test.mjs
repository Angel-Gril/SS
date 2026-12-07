// 运行时消息安全边界测试（P6b 退役旧 precision-workbench / ai-image-workbench / BYOK 执行栈后对齐版）：
// 保留全部真实安全不变量：来源页精确主帧约束、内容脚本与伪造 sender 拒绝、已退役工作台与分析/中继消息拒绝、
// 精铺通道与设置/Popup 最小权限放行、响应脱敏防泄密，以及 runtime-message-authorization.js 仅在后台加载。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const extensionRoot = 'extensions/ss-erp';
const legacyPolicyPath = `${extensionRoot}/shared/message-security/runtime-message-policy.js`;
const authorizationPath = `${extensionRoot}/shared/message-security/runtime-message-authorization.js`;
const serviceWorkerPath = `${extensionRoot}/background/service-worker.js`;
const verifierPath = 'scripts/verify-extension-package.mjs';
const preflightPath = 'scripts/preflight.mjs';
const extensionId = 'abcdefghijklmnopabcdefghijklmnop';

function loadApi() {
  const context = {
    Array, Boolean, Date, Error, JSON, Map, Math, Number, Object, Promise, Set, String, TypeError, URL,
  };
  context.globalThis = context;
  vm.runInNewContext(fs.readFileSync(legacyPolicyPath, 'utf8'), context, { filename: legacyPolicyPath });
  vm.runInNewContext(fs.readFileSync(authorizationPath, 'utf8'), context, { filename: authorizationPath });
  return {
    api: context.SS_ERP_RUNTIME_MESSAGE_AUTHORIZATION,
    policy: context.SS_ERP_RUNTIME_MESSAGE_POLICY,
  };
}

function extensionSender(pathname, overrides = {}) {
  const url = `chrome-extension://${extensionId}${pathname}`;
  return { id: extensionId, url, origin: `chrome-extension://${extensionId}`, frameId: 0, ...overrides };
}

function laneFrameSender(overrides = {}) {
  return extensionSender('/lanes/jingpu/workbench.html', {
    frameId: 7,
    documentId: 'lane-document-1',
    tab: { id: 12, url: 'https://detail.1688.com/offer/990499606077.html' },
    ...overrides,
  });
}

function retiredPrecisionFrameSender(overrides = {}) {
  return extensionSender('/pages/precision-workbench.html', {
    frameId: 7,
    documentId: 'precision-document-1',
    tab: { id: 12, url: 'https://detail.1688.com/offer/990499606077.html' },
    ...overrides,
  });
}

function sourceMainFrameSender(url = 'https://detail.1688.com/offer/990499606077.html', overrides = {}) {
  return {
    id: extensionId,
    url,
    origin: new URL(url).origin,
    frameId: 0,
    documentId: 'source-document-1',
    tab: { id: 12, url },
    ...overrides,
  };
}

test('denies retired precision-workbench, ai-image-workbench, analysis, checkpoint and relay messages on every surface', () => {
  const { policy } = loadApi();
  const retiredTypes = [
    'ss-erp:precision-frame-ui-register',
    'ss-erp:product-analysis-readiness',
    'ss-erp:product-analysis-analyze',
    'ss-erp:product-analysis-read',
    'ss-erp:preparation-checkpoint-read',
    'ss-erp:preparation-checkpoint-write',
    'ss-erp:source-suite-relay',
  ];
  const senders = [
    retiredPrecisionFrameSender(),
    laneFrameSender(),
    extensionSender('/pages/ai-image-workbench.html', { documentId: 'doc-old' }),
    extensionSender('/pages/ai-provider-settings.html', { documentId: 'doc-old-set' }),
    extensionSender('/pages/settings.html', { documentId: 'doc-set' }),
    extensionSender('/pages/popup.html'),
    sourceMainFrameSender(),
  ];
  for (const type of retiredTypes) {
    for (const sender of senders) {
      assert.equal(policy.isAllowedRuntimeMessageSender(type, sender, extensionId), false, `${type} must stay denied`);
    }
  }
  assert.equal(policy.isAllowedRuntimeMessageSender('ss-erp:direct-ozon-probe', retiredPrecisionFrameSender(), extensionId), false);
});

test('keeps precision editor mutations and publish actions on exact source-product main frames only', () => {
  const { policy } = loadApi();
  const mainFrameOnlyTypes = [
    'ss-erp:source-listing-workbench-editor-save',
    'ss-erp:source-listing-workbench-publish',
    'ss-erp:precision-source-attestation',
  ];
  for (const type of mainFrameOnlyTypes) {
    assert.equal(policy.isAllowedRuntimeMessageSender(type, sourceMainFrameSender(), extensionId), true, type);
    assert.equal(policy.isAllowedRuntimeMessageSender(type, sourceMainFrameSender('https://detail.1688.com/offer/990499606077.html', { frameId: 2 }), extensionId), false, `${type} subframe denied`);
    assert.equal(policy.isAllowedRuntimeMessageSender(type, sourceMainFrameSender('https://s.1688.com/selloffer/offer_search.htm'), extensionId), false, `${type} search page denied`);
    assert.equal(policy.isAllowedRuntimeMessageSender(type, laneFrameSender(), extensionId), false, `${type} lane denied`);
    assert.equal(policy.isAllowedRuntimeMessageSender(type, extensionSender('/pages/popup.html'), extensionId), false, `${type} popup denied`);
  }
  assert.equal(policy.isAllowedRuntimeMessageSender('ss-erp:source-listing-workbench-draft-create', sourceMainFrameSender(), extensionId), true);
  assert.equal(policy.isAllowedRuntimeMessageSender('ss-erp:source-listing-workbench-draft-create', sourceMainFrameSender('https://s.1688.com/selloffer/offer_search.htm'), extensionId), false);
  assert.equal(policy.isAllowedRuntimeMessageSender('ss-erp:source-listing-workbench-draft-create', extensionSender('/pages/popup.html'), extensionId), false);
});

test('enforces least-privilege boundaries for jingpu lane, settings, popup and rejects content/foreign senders', () => {
  const { policy } = loadApi();
  for (const type of ['ss-erp:direct-publish-step', 'ss-erp:direct-image-host', 'ss-erp:direct-erp-sync', 'ss-erp:jingpu-upload-enqueue']) {
    assert.equal(policy.isAllowedRuntimeMessageSender(type, laneFrameSender(), extensionId), true, type);
    assert.equal(policy.isAllowedRuntimeMessageSender(type, laneFrameSender({ frameId: 0 }), extensionId), false, `${type} top-level denied`);
    assert.equal(policy.isAllowedRuntimeMessageSender(type, extensionSender('/pages/settings.html', { documentId: 's1' }), extensionId), false, `${type} settings denied`);
    assert.equal(policy.isAllowedRuntimeMessageSender(type, extensionSender('/pages/popup.html'), extensionId), false, `${type} popup denied`);
    assert.equal(policy.isAllowedRuntimeMessageSender(type, sourceMainFrameSender(), extensionId), false, `${type} source denied`);
    assert.equal(policy.isAllowedRuntimeMessageSender(type, laneFrameSender({ id: 'p'.repeat(32) }), extensionId), false, `${type} foreign ext denied`);
  }
  assert.equal(policy.isAllowedRuntimeMessageSender('ss-erp:direct-ozon-credentials-write', extensionSender('/pages/settings.html', { documentId: 's1' }), extensionId), true);
  assert.equal(policy.isAllowedRuntimeMessageSender('ss-erp:jingpu-upload-queue-read', extensionSender('/pages/popup.html'), extensionId), true);
  assert.equal(policy.isAllowedRuntimeMessageSender('ss-erp:jingpu-upload-queue-tick', extensionSender('/pages/popup.html'), extensionId), true);
  assert.equal(policy.isAllowedRuntimeMessageSender('ss-erp:jingpu-upload-queue-action', extensionSender('/pages/popup.html'), extensionId), true);
});

test('rejects secrets and ownership key fields in public runtime responses while allowing redacted state', () => {
  const { api } = loadApi();
  assert.deepEqual(
    JSON.parse(JSON.stringify(api.assertSafeRuntimeResponse({ ok: true, data: { profileId: 'p1', configured: true } }))),
    { ok: true, data: { profileId: 'p1', configured: true } },
  );
  for (const bad of [
    { ok: true, data: { apiKey: 'sk-secret-value-12345678' } },
    { ok: true, data: { token: 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.sig' } },
    { ok: true, data: { note: 'Bearer supersecrettoken12345' } },
    { ok: true, data: { rawImage: 'iVBORw0KGgo' + 'A'.repeat(140) } },
    { ok: true, data: { ownerUserId: 'user-1', secret: 'hidden' } },
  ]) {
    assert.throws(() => api.assertSafeRuntimeResponse(bad), /RESPONSE_SECRET|SECRET_FORBIDDEN|BINARY_FORBIDDEN|PAYLOAD_INVALID/u);
  }
});

test('ships the authorization module as a background-only security boundary without retired BYOK loaders', () => {
  const authorizationSource = fs.readFileSync(authorizationPath, 'utf8');
  const serviceWorkerSource = fs.readFileSync(serviceWorkerPath, 'utf8');
  const verifierSource = fs.readFileSync(verifierPath, 'utf8');
  const preflightSource = fs.readFileSync(preflightPath, 'utf8');

  assert.doesNotMatch(
    authorizationSource,
    /chrome\.storage\.(?:local|sync)|\blocalStorage\b|\bsessionStorage\b|\bdocument\.|\.innerHTML\b|console\.(?:log|debug|info)|runtime\.sendMessage/u,
  );
  const importIndex = serviceWorkerSource.indexOf('../shared/message-security/runtime-message-authorization.js');
  const listenerIndex = serviceWorkerSource.indexOf('chrome.runtime.onMessage.addListener');
  assert.ok(importIndex >= 0 && importIndex < listenerIndex);
  assert.match(authorizationSource, /dispatchAuthorizedRuntimeMessage/u);
  assert.match(serviceWorkerSource, /dispatchAuthorizedRuntimeMessage/u);
  assert.doesNotMatch(serviceWorkerSource, /shared\/byok\/readiness-handle-cache\.js/u);
  assert.doesNotMatch(serviceWorkerSource, /shared\/byok\/workbench-runtime-handler\.js/u);
  assert.match(serviceWorkerSource, /chrome\.alarms\.onAlarm\.addListener/u);
  assert.match(verifierSource, /requiredSecurityModules[\s\S]*shared\/message-security\/runtime-message-authorization\.js/u);
  assert.match(preflightSource, /scripts\/extension-runtime-message-authorization\.test\.mjs/u);
});
