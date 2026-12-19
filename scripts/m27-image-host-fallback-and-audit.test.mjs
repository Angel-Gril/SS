// M27 RED -> GREEN 测试：
//   1. direct-image-host.js 在浏览器 SW 拉取第三方生图 CDN 触发 CORS/权限 Failed to fetch 时，自动改走 { sourceUrl } 让 ERP 服务端代拉转存，
//      同时严格保留 403/404 过期链接不发给 ERP 的既有契约；
//   2. CLOUD_HOST_PERMISSIONS 与 approvedCloudHostPermissions 包含 https://*.ozone.ru/*（Ozon 商品主图以图搜图与参考图）；
//   3. pages/settings.js 在完整设置页保存自定义阿里云/生图域名时同步申请精确单域名权限；
//   4. 服务端 POST /api/extension-device/images 支持 { sourceUrl } 经 SSRF 校验下载并落盘。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const HOST_MODULE = 'extensions/ss-erp/shared/ozon/direct-image-host.js';

function loadImageHost() {
  const context = vm.createContext({ btoa, AbortSignal, URL });
  vm.runInContext(fs.readFileSync(HOST_MODULE, 'utf8'), context, { filename: 'direct-image-host.js' });
  return context.SSERP_DIRECT_IMAGE_HOST;
}

test('M27-1: direct-image-host falls back to server-side sourceUrl ingestion when browser CDN fetch throws CORS/permission Failed to fetch', async () => {
  const posts = [];
  const hoster = loadImageHost().createImageHost({
    fetchImpl: async () => {
      throw new TypeError('Failed to fetch');
    },
    postDevice: async (path, body) => {
      posts.push({ path, body });
      return { ok: true, data: { url: 'https://ss-erp.com/api/cdn/hosted-1.png' } };
    },
  });

  const cdnUrl = 'https://img.tuba.ink/generated/2026-12/white-bra.png';
  const result = JSON.parse(JSON.stringify(await hoster.host({ url: cdnUrl, jobId: 'style:白色', shopId: 'shop-bini' })));
  assert.deepEqual(result, { url: 'https://ss-erp.com/api/cdn/hosted-1.png', hosted: true });
  assert.equal(posts.length, 1);
  assert.equal(posts[0].path, '/api/extension-device/images');
  assert.equal(posts[0].body.sourceUrl, cdnUrl);
  assert.equal(posts[0].body.shopId, 'shop-bini');
  assert.equal('dataUrl' in posts[0].body, false);
});

test('M27-2: cloud extension build & verifier whitelist Ozon image CDN *.ozone.ru/*', () => {
  const buildSrc = fs.readFileSync('scripts/build-extension-package.mjs', 'utf8');
  const verifySrc = fs.readFileSync('scripts/verify-extension-package.mjs', 'utf8');
  assert.match(buildSrc, /'https:\/\/\*\.ozone\.ru\/\*'/u, 'CLOUD_HOST_PERMISSIONS 应内置 *.ozone.ru/*');
  assert.match(verifySrc, /'https:\/\/\*\.ozone\.ru\/\*'/u, 'approvedCloudHostPermissions 应同步放行 *.ozone.ru/*');
});

test('M27-3: full settings page (pages/settings.js) requests on-demand host permission for custom AI/image domains', () => {
  const settingsJs = fs.readFileSync('extensions/ss-erp/pages/settings.js', 'utf8');
  assert.match(settingsJs, /chrome\.permissions\.request/u, '完整设置页保存自定义生图/AI 域名时也应申请精确单域名权限');
});

test('M27-4: extension-device routes accept sourceUrl in deviceImageSchema and wire storeExtensionDeviceImage', () => {
  const routeSrc = fs.readFileSync('apps/server/src/routes/extension-device.ts', 'utf8');
  const indexSrc = fs.readFileSync('apps/server/src/index.ts', 'utf8');
  assert.match(routeSrc, /sourceUrl\s*:/u, 'deviceImageSchema 应支持可选 sourceUrl');
  assert.match(indexSrc, /storeExtensionDeviceImage/u, '服务端入口应接入 storeExtensionDeviceImage');
});
