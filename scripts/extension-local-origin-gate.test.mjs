// 本机地址（localhost、127.0.0.1）只在开发版放行：源码直接加载（target 为 source）和本地安装包（local）。
// 云端安装包（cloud）的 manifest 已经去掉了本机地址，这里测的是后台的消息来源校验也不再把本机页面当成 ERP，
// 写法和 shared/erp-adapter/device-connection-state.js 的 isAllowedDeploymentSender 一致。
// 按后台的加载顺序载入（deployment-defaults 的值，再 runtime-message-policy.js、runtime-message-authorization.js）。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const SECURITY = 'extensions/ss-erp/shared/message-security';
const ID = 'abcdefghijklmnopabcdefghijklmnop';
const ERP_TYPES = ['ss-erp:ping', 'ss-erp:collect-product', 'ss-erp:erp-source-image-open'];

function loadPolicy(target) {
  const context = vm.createContext({ URL, Set, Map });
  if (target) {
    context.SS_ERP_DEPLOYMENT_DEFAULTS = Object.freeze({
      target, erpBaseUrl: 'https://app.ss-erp.com', erpAdminBaseUrl: 'https://admin.ss-erp.com',
      erpApiBaseUrl: 'https://ss-erp.com',
    });
  }
  for (const file of ['runtime-message-policy.js', 'runtime-message-authorization.js']) {
    vm.runInContext(fs.readFileSync(`${SECURITY}/${file}`, 'utf8'), context, { filename: file });
  }
  return context.SS_ERP_RUNTIME_MESSAGE_POLICY;
}

// ERP 页面里的 erp-collect-bridge 内容脚本发出的消息，sender 的形状
function page(url) {
  return { id: ID, url, origin: new URL(url).origin, frameId: 0, tab: { id: 3, url } };
}

const LOCAL_PAGES = ['http://localhost:3000/collect', 'https://localhost/collect', 'http://127.0.0.1:3000/collect'];

test('the cloud package does not treat local pages as ERP senders', () => {
  const policy = loadPolicy('cloud');
  for (const url of LOCAL_PAGES) {
    for (const type of ERP_TYPES) {
      assert.equal(policy.isAllowedRuntimeMessageSender(type, page(url), ID), false, `${url} ${type}`);
    }
  }
});

test('the cloud package keeps its HTTPS ERP senders', () => {
  const policy = loadPolicy('cloud');
  for (const type of ERP_TYPES) {
    assert.equal(policy.isAllowedRuntimeMessageSender(type, page('https://app.ss-erp.com/collect'), ID), true, type);
  }
});

test('development builds keep local ERP pages', () => {
  for (const target of ['source', 'local', undefined]) {
    const policy = loadPolicy(target);
    for (const url of LOCAL_PAGES) {
      for (const type of ERP_TYPES) {
        assert.equal(policy.isAllowedRuntimeMessageSender(type, page(url), ID), true, `${target} ${url} ${type}`);
      }
    }
  }
});

test('an unknown package target does not open local pages', () => {
  const policy = loadPolicy('staging');
  assert.equal(policy.isAllowedRuntimeMessageSender('ss-erp:ping', page(LOCAL_PAGES[0]), ID), false);
});
