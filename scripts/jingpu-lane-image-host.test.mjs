// 精铺上架 P4a：生成图、翻译图转存到 ERP 图床的后台模块 shared/ozon/direct-image-host.js（在 vm 里跑，下载和 ERP 都是假的）。
// 用例取自 feat/extension-direct-unified 的 extension-direct-image-host.test.mjs，预期按这里的两处改动改了：转存不成时不回原来的
// 链接和 dataUrl；下载原图时的 HTTP 错误带上 sourceStatus。通道里两个阶段怎么用它见 jingpu-lane-images、-translate 测试。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const MODULE = 'extensions/ss-erp/shared/ozon/direct-image-host.js';
const PNG_BYTES = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const PNG_B64 = Buffer.from(PNG_BYTES).toString('base64');
const PROVIDER = 'https://provider.example.test/tmp.png';

const plain = (value) => JSON.parse(JSON.stringify(value));

function load() {
  const context = vm.createContext({ btoa, AbortSignal });
  vm.runInContext(fs.readFileSync(MODULE, 'utf8'), context, { filename: 'direct-image-host.js' });
  return context.SSERP_DIRECT_IMAGE_HOST;
}

/** 下载原图的假实现：每次都回 reply。 */
function fakeFetch(reply = { status: 200, type: 'image/png', bytes: PNG_BYTES }) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, init });
    return {
      ok: reply.status >= 200 && reply.status < 300, status: reply.status,
      headers: { get: () => reply.type }, arrayBuffer: async () => reply.bytes.slice().buffer,
    };
  };
  return { fetchImpl, calls };
}

/** ERP 图片接口的假实现（postDevice 的形状同 service-worker.js 的 postDirectDeviceData）：reply(body, n) 给回复或抛错。 */
function fakeErp(reply = (_body, n) => ({ ok: true, data: { url: `https://cdn.example.test/${n}.png` } })) {
  const posts = [];
  const postDevice = async (path, body) => {
    posts.push({ path, body });
    return reply(body, posts.length);
  };
  return { postDevice, posts };
}

const hostWith = (fetcher, erp) => load().createImageHost({ fetchImpl: fetcher.fetchImpl, postDevice: erp.postDevice });

test('a base64 result goes to ERP as it is and comes back as the hosted https address', async () => {
  const fetcher = fakeFetch();
  const erp = fakeErp();
  const result = await hostWith(fetcher, erp).host({ b64: PNG_B64, jobId: 'hero:sku a', shopId: 'shop-1' });
  assert.deepEqual(plain(result), { url: 'https://cdn.example.test/1.png', hosted: true });
  assert.equal(fetcher.calls.length, 0, '有 base64 时不下载');
  assert.equal(erp.posts[0].path, '/api/extension-device/images');
  assert.equal(erp.posts[0].body.dataUrl, `data:image/png;base64,${PNG_B64}`);
  assert.equal(erp.posts[0].body.shopId, 'shop-1');
  assert.match(erp.posts[0].body.filename, /^direct-hero-sku-a-\d+\.png$/u);
});

test('a provider address is downloaded without cookies, with a time limit, and hosted', async () => {
  const fetcher = fakeFetch();
  const erp = fakeErp();
  const result = await hostWith(fetcher, erp).host({ url: PROVIDER, jobId: '984846846501-main' });
  assert.deepEqual(plain(result), { url: 'https://cdn.example.test/1.png', hosted: true });
  assert.equal(fetcher.calls[0].url, PROVIDER);
  assert.equal(fetcher.calls[0].init.credentials, 'omit');
  assert.equal(fetcher.calls[0].init.cache, 'no-store');
  assert.ok(fetcher.calls[0].init.signal instanceof AbortSignal, '下载限时用 AbortSignal.timeout');
  assert.equal('shopId' in erp.posts[0].body, false, '没给店铺时不带 shopId');
  assert.match(erp.posts[0].body.filename, /^direct-984846846501-main-\d+\.png$/u);
});

test('when ERP does not take the image the result says why and carries no address or image data', async () => {
  const refused = await hostWith(fakeFetch(), fakeErp(() => ({ ok: false, error: '设备未配对' }))).host({ url: PROVIDER });
  assert.deepEqual(plain(refused), { url: '', hosted: false, reason: '设备未配对' });
  const offline = await hostWith(fakeFetch(), fakeErp(() => { throw new Error('network down'); })).host({ b64: PNG_B64 });
  assert.deepEqual(plain(offline), { url: '', hosted: false, reason: 'network down' });
  const insecure = await hostWith(fakeFetch(), fakeErp(() => ({ ok: true, data: { url: 'http://localhost:3001/api/cdn/a.png' } }))).host({ url: PROVIDER });
  assert.deepEqual(plain(insecure), { url: '', hosted: false, reason: 'ERP 返回的图片链接不是 https，无法用于上架' });
});

test('an expired provider address reports the HTTP status of the download and sends nothing to ERP', async () => {
  const erp = fakeErp();
  const result = await hostWith(fakeFetch({ status: 403, type: 'application/xml', bytes: new Uint8Array(0) }), erp).host({ url: PROVIDER });
  assert.deepEqual(plain(result), { url: '', hosted: false, reason: '下载图片失败：HTTP 403', sourceStatus: 403 });
  assert.equal(erp.posts.length, 0);
});

test('unsupported bytes and inputs without an https address or base64 are refused before anything is sent', async () => {
  const erp = fakeErp();
  const fetcher = fakeFetch({ status: 200, type: 'text/html', bytes: new TextEncoder().encode('<html></html>') });
  const svg = await hostWith(fetcher, erp).host({ b64: Buffer.from('<svg/>').toString('base64') });
  assert.deepEqual(plain(svg), { url: '', hosted: false, reason: '图片格式不受支持' });
  const page = await hostWith(fetcher, erp).host({ url: PROVIDER });
  assert.deepEqual(plain(page), { url: '', hosted: false, reason: '图片格式不受支持' });
  const http = await hostWith(fetcher, erp).host({ url: 'http://provider.example.test/a.png' });
  assert.deepEqual(plain(http), { url: '', hosted: false, reason: '没有可转存的图片（要 https 链接或 base64）' });
  assert.equal(fetcher.calls.length, 1, '只有 https 的那次下载了');
  assert.equal(erp.posts.length, 0);
});
