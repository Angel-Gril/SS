import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const repoRoot = fileURLToPath(new URL('..', import.meta.url));
const read = (rel) => fs.readFileSync(path.join(repoRoot, rel), 'utf8');

test('M10-1: PDD mobile.pinduoduo.com/goods.html collection reads knownGlobals.rawData, wires ss-erp:pdd-rawdata-request, and covers mobile.pinduoduo.com in manifest & source-network-bridge', () => {
  const manifest = JSON.parse(read('extensions/ss-erp/manifest.json'));
  const netEntry = manifest.content_scripts.find((cs) => cs.js?.includes('content/source-network-bridge.js'));
  assert.ok(netEntry, 'source-network-bridge entry must exist');
  assert.ok(
    netEntry.matches.some((m) => m.includes('mobile.pinduoduo.com/goods')),
    'source-network-bridge must match mobile.pinduoduo.com/goods*.html*',
  );

  const netBridge = read('extensions/ss-erp/content/source-network-bridge.js');
  assert.match(netBridge, /mobile\.pinduoduo\.com/u, 'source-network-bridge must recognize mobile.pinduoduo.com');

  const pddBackfill = read('extensions/ss-erp/content/pdd-orders-backfill.js');
  assert.match(pddBackfill, /topGallery|detailGallery|hdThumbUrl/u, 'readPddWindowRawData must extract product gallery images');

  const entry = read('extensions/ss-erp/lanes/jingpu/entry.js');
  assert.match(entry, /knownGlobals/u, 'entry.js must unpack pageState.knownGlobals (where page-bridge stores rawData)');
  assert.match(entry, /ss-erp:pdd-rawdata-request/u, 'entry.js must query pdd-orders-backfill MAIN world rawData & skuPayload');
  assert.match(entry, /targetedInlineEvidenceSources/u, 'entry.js must include inline evidence sources');
});

test('M10-2: direct-image-client auto-normalizes missing /v1, gives actionable HTML/non-JSON diagnostics, and settings modal exposes presets & probe button', async () => {
  const src = read('extensions/ss-erp/shared/ozon/direct-image-client.js');
  const sandbox = {
    globalThis: {},
    URL,
    FormData,
    AbortController,
    setTimeout,
    clearTimeout,
    Date,
    chrome: { storage: { local: { get: async () => ({}), set: async () => {} } } },
    fetch: async () => ({
      ok: true,
      status: 200,
      headers: { get: (k) => (String(k).toLowerCase() === 'content-type' ? 'text/html; charset=utf-8' : '') },
      text: async () => '<!DOCTYPE html><html><body>SPA Home sk-secret-key-99999</body></html>',
    }),
  };
  sandbox.globalThis = sandbox;
  vm.runInNewContext(src, sandbox);
  const client = sandbox.SSERP_DIRECT_IMAGE;

  assert.equal(typeof client.normalizeImageProviderBaseUrl, 'function', 'normalizeImageProviderBaseUrl must be exported');
  assert.equal(client.normalizeImageProviderBaseUrl('https://shinyapi.com', 'openai-images'), 'https://shinyapi.com/v1');
  assert.equal(client.normalizeImageProviderBaseUrl('https://shinyapi.com/', 'openai-images'), 'https://shinyapi.com/v1');
  assert.equal(client.normalizeImageProviderBaseUrl('https://shinyapi.com/v1/images/edits', 'openai-images'), 'https://shinyapi.com/v1');
  assert.equal(client.normalizeImageProviderBaseUrl('https://dashscope.aliyuncs.com', 'dashscope-async'), 'https://dashscope.aliyuncs.com');

  await assert.rejects(
    () => client.generateImage({
      prompt: 'clean studio photo',
      provider: { baseUrl: 'https://shinyapi.com/v1', apiKey: 'sk-secret-key-99999', model: 'gpt-image-2', mode: 'openai-images' },
    }),
    (err) => {
      assert.match(err.message, /text\/html|\/v1/u, 'error must surface Content-Type / /v1 diagnostic');
      assert.doesNotMatch(err.message, /sk-secret-key-99999/u, 'error must redact API key');
      return true;
    },
  );

  const probeHtml = await client.probeImageProvider({
    baseUrl: 'https://shinyapi.com/v1',
    apiKey: 'sk-secret-key-99999',
    model: 'gpt-image-2',
    mode: 'openai-images',
  });
  assert.equal(probeHtml.ok, false, 'probeImageProvider must reject HTML 200 response');

  const html = read('extensions/ss-erp/lanes/jingpu/workbench.html');
  assert.match(html, /data-image-preset|jingpu-image-test|测试连通/u, 'settings modal must offer preset/probe for image provider');
});

test('M10-3: saving keys triggers zero intrusive Chrome permissions.request popups and core AI/CDN hosts are pre-granted', () => {
  const manifest = JSON.parse(read('extensions/ss-erp/manifest.json'));
  for (const host of ['https://*.aliyuncs.com/*', 'https://api-seller.ozon.ru/*', 'https://*.alicdn.com/*', 'https://*.pddpic.com/*']) {
    assert.ok(manifest.host_permissions.includes(host), `source manifest must include ${host}`);
  }

  const buildScript = read('scripts/build-extension-package.mjs');
  for (const host of ['https://*.aliyuncs.com/*', 'https://api-seller.ozon.ru/*', 'https://*.alicdn.com/*', 'https://*.pddpic.com/*']) {
    assert.ok(buildScript.includes(host), `CLOUD_HOST_PERMISSIONS must include ${host}`);
  }
  assert.match(buildScript, /minifyWhitespace/u, 'build-extension-package.mjs must strip JS whitespace/comments to slim package size');

  const settingsView = read('extensions/ss-erp/lanes/jingpu/settings-view.js');
  assert.doesNotMatch(settingsView, /permissions\.request\s*\(/u, 'jingpu settings-view must not force Chrome permissions.request popup on save');

  const settingsPage = read('extensions/ss-erp/pages/settings.js');
  assert.doesNotMatch(settingsPage, /requestOriginsSync\s*\(/u, 'pages/settings.js must not force Chrome permissions.request popup on save');
});
