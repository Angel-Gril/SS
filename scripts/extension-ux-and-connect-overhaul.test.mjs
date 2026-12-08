// 方案 1B 多店铺零点击自动连接 + ERP 弹窗瘦身 + 扩展设置页 3-Tab 统一重构 + Cloud 包 API 根域自动推导测试（RED → GREEN）
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { activeOzonShopIds } from '../apps/web/src/lib/extension-device-pairing.ts';

test('U1: build-extension-package cloud auto-derives root API origin ss-erp.com / ss-erp.cn when NEXT_PUBLIC_API_BASE_URL is omitted', () => {
  for (const [webOrigin, expectedApi] of [
    ['https://app.ss-erp.com', 'https://ss-erp.com'],
    ['https://app.ss-erp.cn', 'https://ss-erp.cn'],
  ]) {
    const outRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ss-erp-cloud-api-derive-'));
    const env = { ...process.env, EXTENSION_OUT_DIR: outRoot, EXTENSION_CLOUD_BASE_URL: webOrigin };
    delete env.NEXT_PUBLIC_API_BASE_URL;
    delete env.NEXT_PUBLIC_USER_HOSTNAME;
    delete env.NEXT_PUBLIC_ADMIN_HOSTNAME;
    const res = spawnSync(process.execPath, ['scripts/build-extension-package.mjs', 'cloud'], {
      encoding: 'utf8',
      env,
    });
    assert.equal(res.status, 0, `${res.stdout}\n${res.stderr}`);
    const defaults = fs.readFileSync(
      path.join(outRoot, 'ss-erp-cloud/shared/erp-adapter/deployment-defaults.js'),
      'utf8',
    );
    assert.match(defaults, new RegExp(`erpApiBaseUrl: "${expectedApi.replace(/\./g, '\\.')}"`), `${webOrigin} 应自动推导 API 根域 ${expectedApi}`);
    fs.rmSync(outRoot, { recursive: true, force: true });
  }
});

test('U2: Scheme 1B activeOzonShopIds returns all active Ozon shops for multi-shop/store-group accounts', () => {
  assert.deepEqual(
    activeOzonShopIds([
      { id: 'shop-c', platform: 'OZON', status: 'ACTIVE' },
      { id: 'shop-a', platform: 'OZON', status: 'ACTIVE' },
      { id: 'shop-b', platform: 'OZON', status: 'ACTIVE' },
      { id: 'shop-a', platform: 'OZON', status: 'ACTIVE' },
      { id: 'disabled', platform: 'OZON', status: 'DISABLED' },
      { id: 'wb-1', platform: 'WB', status: 'ACTIVE' },
    ]),
    ['shop-a', 'shop-b', 'shop-c'],
  );
  const autoConnectSrc = fs.readFileSync('apps/web/src/components/extension-device-auto-connect.tsx', 'utf8');
  assert.match(autoConnectSrc, /activeOzonShopIds\(shopResponse\.data\)/, '1B 自动连接应对多店铺生效');
});

test('U3: ExtensionTokenDialog simplifies primary view with select-all shops and collapses advanced scopes/manual pairing/legacy token', () => {
  const dialogSrc = fs.readFileSync('apps/web/src/components/extension-token-dialog.tsx', 'utf8');
  assert.match(dialogSrc, /全选/, '多店铺列表必须提供全选按钮');
  assert.match(dialogSrc, /ozonShops\.map\(\(shop\) => shop\.id\)/, '1B 未配对时默认全选活跃 Ozon 店铺');
  assert.match(dialogSrc, /<details[\s\S]{0,600}高级选项/, '10 项权限与手动配对/旧版兼容 Token 收进默认折叠的高级选项');
});

test('U4: pages/settings fixes hidden fake-paired bug, syncs Tab 1 pricing/ERP/translateApiKey, and cleans Tab 2 & Tab 3 layout', () => {
  const html = fs.readFileSync('extensions/ss-erp/pages/settings.html', 'utf8');
  const css = fs.readFileSync('extensions/ss-erp/pages/settings.css', 'utf8');
  const js = fs.readFileSync('extensions/ss-erp/pages/settings.js', 'utf8');

  assert.doesNotMatch(html, /ss-erp\.com/, 'settings.html 不得硬编码 ss-erp.com');
  assert.doesNotMatch(
    html,
    /id="devicePairedSummary"[^>]*display:\s*flex/i,
    '不得在 #devicePairedSummary 上内联 display:flex 覆盖 hidden 导致未配对也亮绿勾',
  );
  assert.match(css, /\.paired-summary:not\(\[hidden\]\)/, '通过 CSS 类控制已配对摘要显示，遵守 hidden 属性');
  assert.match(html, /id="settingsTopErpBadge"/, '顶栏提供全局 ERP 连接状态胶囊');
  assert.match(html, /id="settingsJingpuErpCard"/, 'Tab 1 精铺上架包含 ERP 连接状态与一键连接卡片');
  assert.match(html, /id="settingsJingpuPricingForm"/, 'Tab 1 精铺上架包含默认定价倍率（xx%）表单');
  assert.match(html, /name="translateApiKey"/, 'Tab 1 精铺上架包含独立图片翻译按量 Key');
  assert.match(html, /id="settingsErpOneClickBtn"/, 'Tab 3 ERP 连接包含一键打开 ERP 自动连接按钮');
  assert.match(html, /id="settingsSyncCookieBtn"/, 'Tab 3 卖家后台同步包含同步 Cookie 按钮');
  assert.match(js, /ss-erp:jingpu:pricing:v1/, 'settings.js 读写统一精铺定价倍率存储键');
  assert.match(js, /extensionAuth=connect/, 'settings.js 通过 ?extensionAuth=connect 深链直达 ERP 一键连接');
});

test('U5: pages/popup exposes one-click ERP connect action when extension is not paired', () => {
  const popupHtml = fs.readFileSync('extensions/ss-erp/pages/popup.html', 'utf8');
  const popupJs = fs.readFileSync('extensions/ss-erp/pages/popup.js', 'utf8');
  assert.match(popupHtml, /id="popupErpConnectBtn"/, 'Popup 未连接 ERP 时展示一键去连接按钮');
  assert.match(popupJs, /extensionAuth=connect/, 'Popup 一键去连接直达 ERP ?extensionAuth=connect');
});
