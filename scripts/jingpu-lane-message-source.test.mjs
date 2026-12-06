// 后台的消息来源校验对精铺上架通道页面（lanes/jingpu/workbench.html）的放行，对应方案 P2b 开头：
// 只放行这一个路径，只放行 ss-erp:direct-* 消息，约束和旧工作台（pages/precision-workbench.html）相同：
// 本扩展、同源、嵌在标签页里的 iframe（frameId > 0）、有 documentId。
// 按后台的加载顺序载入两份规则（runtime-message-policy.js，再 runtime-message-authorization.js），
// 测的是后台实际调用的 SS_ERP_RUNTIME_MESSAGE_POLICY。
// P3e 加了图片翻译的两条消息（提交任务、查一次任务），也只放行通道页面，约束相同；旧工作台没有这一步，不放行。
// P4a 加了对 ERP 的两条消息（转存一张图到 ERP 图床、上架结果同步到 ERP），同样只放行通道页面。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const SECURITY = 'extensions/ss-erp/shared/message-security';
const ID = 'abcdefghijklmnopabcdefghijklmnop';
const ORIGIN = `chrome-extension://${ID}`;
const LANE_URL = `${ORIGIN}/lanes/jingpu/workbench.html`;
const OLD_URL = `${ORIGIN}/pages/precision-workbench.html`;
const DIRECT_TYPES = [
  'ss-erp:direct-ozon-probe', 'ss-erp:direct-ozon-post', 'ss-erp:direct-ozon-credentials-read',
  'ss-erp:direct-ozon-credentials-write', 'ss-erp:direct-ozon-attributes', 'ss-erp:direct-ozon-attribute-values',
  'ss-erp:direct-image-probe', 'ss-erp:direct-image-generate', 'ss-erp:direct-image-provider-read',
  'ss-erp:direct-image-provider-write', 'ss-erp:direct-publish', 'ss-erp:direct-publish-verify',
  'ss-erp:direct-publish-build', 'ss-erp:direct-erp-editor', 'ss-erp:direct-ai-text', 'ss-erp:direct-publish-step',
];
const TRANSLATE_TYPES = ['ss-erp:direct-image-translate', 'ss-erp:direct-image-translate-task'];
const ERP_TYPES = ['ss-erp:direct-image-host', 'ss-erp:direct-erp-sync'];
const LANE_ONLY_TYPES = [...TRANSLATE_TYPES, ...ERP_TYPES];

function loadPolicy() {
  const context = vm.createContext({ URL, Set, Map });
  for (const file of ['runtime-message-policy.js', 'runtime-message-authorization.js']) {
    vm.runInContext(fs.readFileSync(`${SECURITY}/${file}`, 'utf8'), context, { filename: file });
  }
  return context.SS_ERP_RUNTIME_MESSAGE_POLICY;
}

const policy = loadPolicy();
const allowed = (type, sender) => policy.isAllowedRuntimeMessageSender(type, sender, ID);

// 嵌在 1688 商品页里的 iframe，chrome.runtime.onMessage 收到的 sender 形状
function frame(url, overrides = {}) {
  return {
    id: ID, url, origin: ORIGIN, frameId: 5, documentId: 'document-fixture',
    tab: { id: 7, url: 'https://detail.1688.com/offer/984846846501.html' },
    ...overrides,
  };
}

test('the lane page embedded in a product page may send every direct-* message', () => {
  for (const type of DIRECT_TYPES) assert.equal(allowed(type, frame(LANE_URL)), true, type);
});

test('the retired old workbench frame no longer has direct-* access after P6b', () => {
  for (const type of DIRECT_TYPES) assert.equal(allowed(type, frame(OLD_URL)), false, type);
});

test('the lane page may submit and query image translation tasks; the old workbench may not', () => {
  for (const type of TRANSLATE_TYPES) {
    assert.equal(allowed(type, frame(LANE_URL)), true, type);
    assert.equal(allowed(type, frame(OLD_URL)), false, type);
    assert.equal(policy.isKnownRuntimeMessageType(type), true, type);
  }
});

test('the lane page may host an image on ERP and sync the listing result to ERP; the old workbench may not', () => {
  for (const type of ERP_TYPES) {
    assert.equal(allowed(type, frame(LANE_URL)), true, type);
    assert.equal(allowed(type, frame(OLD_URL)), false, type);
    assert.equal(policy.isKnownRuntimeMessageType(type), true, type);
  }
});

test('the lane page is held to the same sender constraints as the old workbench', () => {
  const rejected = {
    'opened as a top-level page': frame(LANE_URL, { frameId: 0 }),
    'no frameId': frame(LANE_URL, { frameId: undefined }),
    'no documentId': frame(LANE_URL, { documentId: '' }),
    'not in a tab': frame(LANE_URL, { tab: undefined }),
    'another extension': frame(LANE_URL.replace(ID, 'p'.repeat(32)), { id: 'p'.repeat(32), origin: `chrome-extension://${'p'.repeat(32)}` }),
    'foreign sender id': frame(LANE_URL, { id: 'p'.repeat(32) }),
    'foreign origin': frame(LANE_URL, { origin: 'https://detail.1688.com' }),
    'query on the page url': frame(`${LANE_URL}?run=1`),
    'hash on the page url': frame(`${LANE_URL}#x`),
    'another lane file': frame(`${ORIGIN}/lanes/jingpu/other.html`),
    'another lane directory': frame(`${ORIGIN}/lanes/other/workbench.html`),
  };
  for (const [name, sender] of Object.entries(rejected)) {
    for (const type of [...DIRECT_TYPES, ...LANE_ONLY_TYPES]) assert.equal(allowed(type, sender), false, `${name}: ${type}`);
  }
});

test('neither the lane page nor the retired old workbench frame gets legacy precision/analysis rules after P6b', () => {
  for (const type of ['ss-erp:precision-frame-ui-register', 'ss-erp:product-analysis-analyze', 'ss-erp:preparation-checkpoint-write']) {
    assert.equal(allowed(type, frame(LANE_URL)), false, type);
    assert.equal(allowed(type, frame(OLD_URL)), false, type);
  }
});

test('top-level settings.html may read/write only the 4 direct config messages and no side-effect execution messages', () => {
  const settingsTop = {
    id: ID,
    url: `${ORIGIN}/pages/settings.html`,
    origin: ORIGIN,
    frameId: 0,
    documentId: 'settings-doc',
    tab: { id: 9, url: `${ORIGIN}/pages/settings.html` },
  };
  const allowedConfig = new Set([
    'ss-erp:direct-ozon-credentials-read',
    'ss-erp:direct-ozon-credentials-write',
    'ss-erp:direct-image-provider-read',
    'ss-erp:direct-image-provider-write',
  ]);
  for (const type of [...DIRECT_TYPES, ...LANE_ONLY_TYPES]) {
    assert.equal(allowed(type, settingsTop), allowedConfig.has(type), `settings.html top-level: ${type}`);
    assert.equal(allowed(type, { ...settingsTop, frameId: 3 }), false, `settings.html nested frame: ${type}`);
  }
});
