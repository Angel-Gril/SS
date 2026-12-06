// P6a（删除旧代码第 1 批 + 第 10 节第 5 条前置保护）：
//   1. installByokReadinessRuntime() 在缺少 BYOK 模块时安全降级不崩溃（含 HANDLE_VERIFIER / RESPONSE_SECRET_VALUES）；
//   2. 独立 AI 生图工作台页面（9 个）、BYOK 批量与独立工作区状态（9 个）、托管工作台分发/注册/页面客户端（5 个）已全部删除；
//   3. service-worker.js 不再加载这批 9 个后台脚本，不再注册批量生命周期端口和托管分发器；
//   4. runtime-message-policy.js / runtime-message-authorization.js 不再放行 ai-image-workbench.html、BATCH_*、HOSTED_WORKBENCH。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const EXT = fileURLToPath(new URL('../extensions/ss-erp', import.meta.url));

const DELETED_FILES = [
  'pages/ai-image-workbench.html',
  'pages/ai-image-workbench-launch.html',
  'pages/ai-image-workbench.css',
  'pages/ai-image-workbench.js',
  'pages/ai-image-workbench-edit.js',
  'pages/ai-image-workbench-workspace.js',
  'pages/ai-image-workbench-batch.js',
  'pages/ai-image-workbench-hosted.js',
  'pages/ai-image-workbench-publish.js',
  'shared/byok/execution-batch-client.js',
  'shared/byok/generated-asset-batch-ingest-client.js',
  'shared/byok/workbench-batch-client.js',
  'shared/byok/workbench-batch-coordinator.js',
  'shared/byok/workbench-batch-launch-client.js',
  'shared/byok/workbench-batch-provider-executor.js',
  'shared/byok/workbench-batch-registry.js',
  'shared/byok/workbench-batch-runtime-handler.js',
  'shared/byok/workbench-workspace-state.js',
  'shared/hosted/ai-image-suite-workbench-runtime-client.js',
  'shared/hosted/ai-image-suite-candidate-preview-consumer.js',
  'shared/hosted/ai-image-suite-workspace-projection.js',
  'shared/hosted/ai-image-suite-workbench-client-registry.js',
  'shared/hosted/ai-image-suite-workbench-runtime-dispatcher.js',
];

const REMOVED_SW_IMPORTS = [
  '../shared/byok/execution-batch-client.js',
  '../shared/byok/workbench-batch-provider-executor.js',
  '../shared/byok/workbench-batch-coordinator.js',
  '../shared/byok/generated-asset-batch-ingest-client.js',
  '../shared/byok/workbench-batch-launch-client.js',
  '../shared/byok/workbench-batch-registry.js',
  '../shared/byok/workbench-batch-runtime-handler.js',
  '../shared/hosted/ai-image-suite-workbench-client-registry.js',
  '../shared/hosted/ai-image-suite-workbench-runtime-dispatcher.js',
];

function extractFunction(source, name) {
  const start = source.indexOf(`function ${name}(`);
  assert.ok(start >= 0, `未找到 ${name}`);
  let depth = 0;
  let seenOpen = false;
  for (let i = start; i < source.length; i += 1) {
    const ch = source[i];
    if (ch === '{') { depth += 1; seenOpen = true; }
    else if (ch === '}') {
      depth -= 1;
      if (seenOpen && depth === 0) return source.slice(start, i + 1);
    }
  }
  throw new Error(`无法提取完整函数 ${name}`);
}

test('P6a: 23 standalone AI image workbench, BYOK batch, and hosted dispatcher files are removed', () => {
  const remaining = DELETED_FILES.filter((rel) => fs.existsSync(path.join(EXT, rel)));
  assert.deepEqual(remaining, []);
});

test('P6a: service-worker.js no longer imports or wires removed batch/hosted workbench modules', () => {
  const sw = fs.readFileSync(path.join(EXT, 'background/service-worker.js'), 'utf8');
  for (const mod of REMOVED_SW_IMPORTS) {
    assert.equal(sw.includes(mod), false, `service-worker.js 不应再加载 ${mod}`);
  }
  for (const symbol of [
    'SS_ERP_BYOK_BATCH_LIFECYCLE_PORT_NAME',
    'getHostedAiImageSuiteClientRegistry',
    'getHostedAiImageSuiteRuntimeDispatcher',
    'getByokExecutionBatchClient',
    'getByokGeneratedAssetBatchIngestClient',
    'getByokWorkbenchBatchLaunchClient',
    'createByokWorkbenchBatchCoordinator',
    'getByokWorkbenchBatchRegistry',
    'getByokWorkbenchBatchRuntimeDispatcher',
  ]) {
    assert.equal(sw.includes(symbol), false, `service-worker.js 不应残留 ${symbol}`);
  }
});

test('P6a pre-req: installByokReadinessRuntime and its hooks degrade safely when BYOK modules are absent', async () => {
  const sw = fs.readFileSync(path.join(EXT, 'background/service-worker.js'), 'utf8');
  const fnSource = extractFunction(sw, 'installByokReadinessRuntime');
  const sandbox = {
    console: { warn: () => {} },
    SS_ERP_RUNTIME_MESSAGE_AUTHORIZATION: {
      MESSAGE_TYPES: {
        PRECISION_FRAME: { PUBLIC_UI_REGISTER: 'ss-erp:precision-frame-ui-register' },
      },
    },
    getByokProviderSettingsDispatcher: () => { throw new Error('BYOK provider settings unavailable'); },
    getByokWorkbenchRuntimeDispatcher: () => { throw new Error('BYOK workbench unavailable'); },
    getPrecisionFrameRegistry: () => { throw new Error('Precision frame unavailable'); },
    getByokReadinessHandleCache: () => { throw new Error('BYOK readiness cache unavailable'); },
    getByokProfileStore: () => { throw new Error('BYOK profile store unavailable'); },
  };
  sandbox.globalThis = sandbox;
  vm.runInNewContext(`${fnSource}\ninstallByokReadinessRuntime();`, sandbox);

  assert.equal(typeof sandbox.SS_ERP_BYOK_RUNTIME_MESSAGE_HANDLERS, 'object');
  assert.equal(
    Object.hasOwn(sandbox.SS_ERP_BYOK_RUNTIME_MESSAGE_HANDLERS, 'ss-erp:precision-frame-ui-register'),
    false,
    '缺少 precision-frame 模块时不应注册无效处理器',
  );
  assert.equal(
    sandbox.SS_ERP_BYOK_READINESS_HANDLE_VERIFIER({ handle: 'h1' }),
    null,
    '缺少 readiness cache 时应安全返回 null 而不是抛错',
  );
  assert.deepEqual(
    Array.from(await sandbox.SS_ERP_BYOK_RESPONSE_SECRET_VALUES({ payload: { profileId: 'p1' } })),
    [],
    '缺少 profile store 时应安全返回空数组而不是抛错',
  );
});

test('P6a: runtime-message policy and authorization reject retired standalone workbench and batch/hosted messages', () => {
  const runtimeId = 'test-ext-id';
  const sandbox = { URL, Set, Object, Array, Number, String, Boolean };
  sandbox.globalThis = sandbox;
  sandbox.self = sandbox;
  vm.runInNewContext(
    fs.readFileSync(path.join(EXT, 'shared/message-security/runtime-message-policy.js'), 'utf8'),
    sandbox,
  );
  vm.runInNewContext(
    fs.readFileSync(path.join(EXT, 'shared/message-security/runtime-message-authorization.js'), 'utf8'),
    sandbox,
  );
  const policy = sandbox.SS_ERP_RUNTIME_MESSAGE_POLICY;
  const auth = sandbox.SS_ERP_RUNTIME_MESSAGE_AUTHORIZATION;

  const retiredSender = {
    id: runtimeId,
    url: `chrome-extension://${runtimeId}/pages/ai-image-workbench.html`,
    origin: `chrome-extension://${runtimeId}`,
    frameId: 0,
    tab: { id: 7, url: `chrome-extension://${runtimeId}/pages/ai-image-workbench.html` },
  };
  assert.equal(
    policy.isAllowedRuntimeMessageSender('ss-erp:source-listing-workbench-ai-image-suite-relay', retiredSender, runtimeId),
    false,
  );
  assert.equal(auth.senderSurface(retiredSender, runtimeId), null);
  assert.equal(auth.MESSAGE_TYPES.HOSTED_WORKBENCH, undefined);
  assert.equal(auth.MESSAGE_TYPES.WORKBENCH.BATCH_START, undefined);
  assert.equal(auth.isKnownRuntimeMessageType('ss-erp:ai-image-workbench-batch-start'), false);
  assert.equal(auth.isKnownRuntimeMessageType('SS_ERP_HOSTED_WORKBENCH_LOAD_SUITE'), false);
});
