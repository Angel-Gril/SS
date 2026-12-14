// 后 P6 第 1 阶段 RED → GREEN 综合测试：
//   1. Lotmi（seller.lotmi.cn）manifest / host_permissions / 打包白名单 / 权限 / 消息安全 / 单站点隔离 Cookie / 页面与物流捕获适配；
//   2. 统一设计变量（shared/ui/tokens.css 淡紫磨砂）与统一入口 content/ss-dock.js（纯事件驱动、无定时器、面板互斥）；
//   3. Popup 弹窗（非 1688 货源页修复、精铺状态、Lotmi 识别、无 .click()）与 Settings 3 Tab 整合（直连密钥与安全门禁）。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const EXT = 'extensions/ss-erp';
const read = (rel) => fs.readFileSync(rel, 'utf8');
const manifest = JSON.parse(read(`${EXT}/manifest.json`));
const ID = 'abcdefghijklmnopabcdefghijklmnop';
const ORIGIN = `chrome-extension://${ID}`;

test('manifest and release contracts include Lotmi (seller.lotmi.cn) and exclude seller pages from ozon-injector', () => {
  assert.ok(manifest.host_permissions.includes('https://seller.lotmi.cn/*'), 'host_permissions must include seller.lotmi.cn');
  assert.ok(manifest.host_permissions.includes('https://*.lotmi.cn/*'), 'host_permissions must include *.lotmi.cn');

  const captureEntry = manifest.content_scripts.find((s) => (s.js || []).includes('content/capture-network-bridge.js'));
  assert.ok(captureEntry, 'capture-network-bridge entry must exist');
  assert.ok(captureEntry.matches.includes('https://seller.lotmi.cn/*'), 'capture-network-bridge must match seller.lotmi.cn');

  const ozonPanelEntry = manifest.content_scripts.find((s) => (s.js || []).includes('content/ozon-injector.js'));
  assert.ok(ozonPanelEntry, 'ozon-injector entry must exist');
  assert.ok((ozonPanelEntry.exclude_matches || []).includes('https://seller.ozon.ru/*'), 'ozon-injector must exclude seller.ozon.ru');
  assert.ok(!(ozonPanelEntry.matches || []).includes('https://seller.lotmi.cn/*'), 'ozon-injector must not inject into seller.lotmi.cn');

  const marketplaceWar = manifest.web_accessible_resources.find((g) => (g.resources || []).includes('content/capture-page-hook.js'));
  assert.ok(marketplaceWar, 'marketplace web_accessible_resources group must exist');
  assert.ok(marketplaceWar.matches.includes('https://seller.lotmi.cn/*'), 'web_accessible_resources must include seller.lotmi.cn');

  const buildScript = read('scripts/build-extension-package.mjs');
  const verifyScript = read('scripts/verify-extension-package.mjs');
  const releaseContract = read('scripts/extension-release-contract.mjs');
  for (const [label, src] of [
    ['build-extension-package', buildScript],
    ['verify-extension-package', verifyScript],
    ['extension-release-contract', releaseContract],
  ]) {
    assert.ok(src.includes('https://seller.lotmi.cn/*'), `${label} must allow https://seller.lotmi.cn/*`);
  }
  assert.ok(buildScript.includes('https://*.lotmi.cn/*'), 'build-extension-package must allow https://*.lotmi.cn/*');
  assert.ok(verifyScript.includes('https://*.lotmi.cn/*'), 'verify-extension-package must allow https://*.lotmi.cn/*');
});

test('manifest injects shared/ui/tokens.css and content/ss-dock into Ozon/source panel content scripts', () => {
  const ozonPanelEntry = manifest.content_scripts.find((s) => (s.js || []).includes('content/ozon-injector.js'));
  assert.equal(ozonPanelEntry.css[0], 'shared/ui/tokens.css', 'ozon-panel group loads tokens.css first');
  assert.ok(ozonPanelEntry.css.includes('content/ss-dock.css'), 'ozon-panel group loads ss-dock.css');
  assert.ok(ozonPanelEntry.js.includes('content/ss-dock.js'), 'ozon-panel group loads ss-dock.js');

  const costingEntry = manifest.content_scripts.find((s) => (s.js || []).includes('content/source-costing-panel.js'));
  assert.equal(costingEntry.css[0], 'shared/ui/tokens.css', 'source-costing group loads tokens.css first');

  const collectEntry = manifest.content_scripts.find((s) => (s.js || []).includes('content/collect-content-script.js'));
  assert.ok((collectEntry.css || []).includes('shared/ui/tokens.css'), 'collect-content-script group loads tokens.css');
  assert.ok((collectEntry.css || []).includes('content/ss-dock.css'), 'collect-content-script group loads ss-dock.css');
  assert.ok(collectEntry.js.includes('content/ss-dock.js'), 'collect-content-script group loads ss-dock.js');

  const listEntry = manifest.content_scripts.find((s) => (s.js || []).includes('content/ozon-list-overlay.js'));
  assert.ok((listEntry.css || []).includes('shared/ui/tokens.css'), 'ozon-list-overlay group loads tokens.css');
  assert.ok((listEntry.css || []).includes('content/ss-dock.css'), 'ozon-list-overlay group loads ss-dock.css');
  assert.ok(listEntry.js.includes('content/ss-dock.js'), 'ozon-list-overlay group loads ss-dock.js');
});

test('runtime-message-policy allows Lotmi seller capture and narrows settings.html to the 4 direct config messages', () => {
  const ctx = vm.createContext({ URL, Set, Map });
  for (const file of ['runtime-message-policy.js', 'runtime-message-authorization.js']) {
    vm.runInContext(read(`${EXT}/shared/message-security/${file}`), ctx, { filename: file });
  }
  const policy = ctx.SS_ERP_RUNTIME_MESSAGE_POLICY;
  const allow = (type, sender) => policy.isAllowedRuntimeMessageSender(type, sender, ID);

  const lotmiSender = {
    id: ID,
    url: 'https://seller.lotmi.cn/app/postings/fbs',
    origin: 'https://seller.lotmi.cn',
    tab: { id: 10, url: 'https://seller.lotmi.cn/app/postings/fbs' },
  };
  assert.equal(allow('ozon-calc:capture-har-entry', lotmiSender), true);
  assert.equal(allow('ss-erp:ozon-company-id-captured', lotmiSender), true);

  const spoofLotmiSender = {
    id: ID,
    url: 'https://evil-lotmi.cn/app/postings/fbs',
    origin: 'https://evil-lotmi.cn',
    tab: { id: 11, url: 'https://evil-lotmi.cn/app/postings/fbs' },
  };
  assert.equal(allow('ozon-calc:capture-har-entry', spoofLotmiSender), false);

  const settingsSender = {
    id: ID,
    url: `${ORIGIN}/pages/settings.html`,
    origin: ORIGIN,
    frameId: 0,
    documentId: 'doc-settings-1',
    tab: { id: 20, url: `${ORIGIN}/pages/settings.html` },
  };
  const allowedConfigTypes = [
    'ss-erp:direct-ozon-credentials-read',
    'ss-erp:direct-ozon-credentials-write',
    'ss-erp:direct-image-provider-read',
    'ss-erp:direct-image-provider-write',
  ];
  for (const type of allowedConfigTypes) {
    assert.equal(allow(type, settingsSender), true, `settings.html must be allowed ${type}`);
    assert.equal(allow(type, { ...settingsSender, frameId: 2 }), false, `nested settings frame must be rejected for ${type}`);
    assert.equal(allow(type, { ...settingsSender, url: `${ORIGIN}/pages/settings.html?x=1` }), false, `query settings url must be rejected for ${type}`);
  }
  for (const forbidden of [
    'ss-erp:direct-image-generate',
    'ss-erp:direct-publish-step',
    'ss-erp:direct-image-translate',
    'ss-erp:direct-image-host',
    'ss-erp:direct-erp-sync',
    'ss-erp:direct-ai-text',
  ]) {
    assert.equal(allow(forbidden, settingsSender), false, `settings.html must NOT be allowed ${forbidden}`);
  }
});

test('seller-origin-access supports both seller.ozon.ru and seller.lotmi.cn', async () => {
  const src = read(`${EXT}/shared/ozon/seller-origin-access.js`);
  const ctx = { URL, console };
  ctx.globalThis = ctx;
  ctx.self = ctx;
  vm.runInNewContext(src, ctx, { filename: 'seller-origin-access.js' });
  const api = ctx.SS_ERP_SELLER_ORIGIN_ACCESS;

  assert.equal(api.SELLER_ORIGIN, 'https://seller.ozon.ru/*');
  assert.deepEqual([...api.SELLER_ORIGINS], [
    'https://seller.ozon.ru/*',
    'https://seller.ozonru.cn/*',
    'https://seller.lotmi.cn/*',
    'https://seller.lotmi-market.com/*',
  ]);

  // 仅授权 Lotmi 站点时 inspect 应返回 granted: true
  const grantedSet = new Set(['https://seller.lotmi.cn/*']);
  const chromeMock = {
    runtime: { id: ID, lastError: null },
    permissions: {
      contains(spec, cb) {
        queueMicrotask(() => cb(spec.origins.every((o) => grantedSet.has(o))));
      },
      request(spec, cb) {
        spec.origins.forEach((o) => grantedSet.add(o));
        queueMicrotask(() => cb(true));
      },
    },
  };
  const instance = api.create(chromeMock);
  const inspected = await new Promise((resolve) => instance.inspect(resolve));
  assert.equal(inspected.ok, true);
  assert.equal(inspected.granted, true, 'having seller.lotmi.cn access should satisfy seller origin inspect');
});

test('Lotmi adapters recognize seller.lotmi.cn in capture-har, capture-task-adapter, capture-network-bridge, capture-page-hook, and binding-probe-collector', async () => {
  // 1. capture-network-bridge & capture-page-hook
  const bridgeSrc = read(`${EXT}/content/capture-network-bridge.js`);
  assert.match(bridgeSrc, /seller\.lotmi\.cn/);
  const hookSrc = read(`${EXT}/content/capture-page-hook.js`);
  assert.match(hookSrc, /seller\.lotmi\.cn/);

  // 2. captured-har-store
  const harCtx = { URL, console, Date };
  harCtx.globalThis = harCtx;
  harCtx.self = harCtx;
  vm.runInNewContext(read(`${EXT}/shared/capture-bridge/captured-har-store.js`), harCtx);
  const harStore = harCtx.OZON_CALC_CAPTURE_STORE;
  const lotmiMediaEntry = harStore.normalizeCapturedEntry({
    pageUrl: 'https://seller.lotmi.cn/app/products/12345/edit/media',
    request: { method: 'POST', url: 'https://seller.lotmi.cn/api/media-storage/upload-file' },
    response: { status: 200, text: '{"ok":true}' },
  });
  assert.ok(lotmiMediaEntry, 'captured-har-store should capture seller.lotmi.cn media edit uploads');

  // 3. capture-task-adapter
  const adapterCtx = { URL, console, Date, TextEncoder, crypto: globalThis.crypto };
  adapterCtx.globalThis = adapterCtx;
  adapterCtx.self = adapterCtx;
  vm.runInNewContext(read(`${EXT}/shared/logistics-rules/capture-task-adapter.js`), adapterCtx);
  const adapter = adapterCtx.SS_ERP_LOGISTICS_CAPTURE_ADAPTER;
  assert.equal(
    adapter.endpointKey({
      _ozonCalc: { pageUrl: 'https://seller.lotmi.cn/app/logistics' },
      request: { url: 'https://seller.lotmi.cn/api/delivery-method-service/v2/provider/template/by-location/list' },
    }),
    'seller/template/by-location',
  );
  assert.equal(
    adapter.endpointKey({
      _ozonCalc: { pageUrl: 'https://seller.lotmi.cn/app/logistics' },
      request: { url: 'https://seller.lotmi.cn/api/delivery-method-service/v2/provider/template/category/list' },
    }),
    'seller/category/list',
  );
  assert.equal(
    adapter.endpointKey({
      _ozonCalc: { pageUrl: 'https://seller.lotmi.cn/app/logistics' },
      request: { url: 'https://seller.lotmi.cn/api/delivery-method-service/v2/provider/template/speed/list' },
    }),
    'seller/delivery-speed',
  );
  assert.equal(
    adapter.endpointKey({
      request: { url: 'https://evil-lotmi.cn/api/delivery-method-service/v2/provider/template/by-location/list' },
    }),
    '',
  );

  // 4. binding-probe-collector uses current location.origin (seller.lotmi.cn)
  const fetchedUrls = [];
  const probeCtx = {
    URL,
    Date,
    TextEncoder,
    TextDecoder,
    Uint8Array,
    location: { origin: 'https://seller.lotmi.cn' },
    fetch: async (url) => {
      fetchedUrls.push(String(url));
      if (String(url).includes('/warehouse/list')) {
        return {
          status: 200,
          headers: { get: () => '' },
          text: async () => JSON.stringify({ result: [{ warehouse_id: 'w-1' }] }),
        };
      }
      return {
        status: 200,
        headers: { get: () => '' },
        text: async () => JSON.stringify({
          delivery_methods: [{ warehouse_id: 'w-1', delivery_method_id: 99 }],
          cursor: '',
        }),
      };
    },
  };
  probeCtx.globalThis = probeCtx;
  probeCtx.self = probeCtx;
  vm.runInNewContext(read(`${EXT}/shared/logistics-rules/binding-probe-collector.js`), probeCtx);
  const probeResult = await probeCtx.SS_ERP_LOGISTICS_BINDING_PROBE_COLLECTOR.collectWarehouseEvidence({
    companyId: '4494016',
    probes: [{
      probeId: 'p1',
      expected: { warehouse: { platformWarehouseId: 'w-1' }, deliveryMethod: { platformMethodId: 99 } },
    }],
  });
  assert.equal(probeResult.state, 'ready');
  assert.equal(probeResult.matches.length, 1);
  assert.ok(
    fetchedUrls.every((u) => u.startsWith('https://seller.lotmi.cn/')),
    `binding-probe-collector must call active origin seller.lotmi.cn, got: ${fetchedUrls.join(', ')}`,
  );
});

test('service-worker Cookie sync supports seller.lotmi.cn and isolates cookies per active Seller site without cross-domain mixing', async () => {
  const sw = read(`${EXT}/background/service-worker.js`);
  assert.match(sw, /seller\.lotmi\.cn/, 'service-worker must support seller.lotmi.cn');

  // 抽取并沙盒运行站点识别与单站点 Cookie 隔离函数
  const fnNames = [
    'isOzonSellerTabUrlForSync',
    'isOzonSellerCookieDomainForSync',
    'resolveSellerSiteFromUrlForSync',
    'resolveSellerSiteFromCookieDomainForSync',
    'cookieStringFromOzonCookiesForSync',
    'findOzonCompanyIdFromCookies',
  ];
  for (const name of fnNames) {
    assert.ok(sw.includes(`function ${name}`), `service-worker must define ${name}`);
  }

  // 在隔离上下文里提取并直接验证单站点隔离行为
  const extractFn = (name) => {
    const start = sw.indexOf(`function ${name}(`);
    assert.ok(start >= 0, `missing function ${name}`);
    let depth = 0;
    let opened = false;
    for (let i = start; i < sw.length; i += 1) {
      if (sw[i] === '{') { depth += 1; opened = true; }
      else if (sw[i] === '}') {
        depth -= 1;
        if (opened && depth === 0) return sw.slice(start, i + 1);
      }
    }
    throw new Error(`unclosed function ${name}`);
  };
  const snippet = [
    'const toText = (v) => (v == null ? "" : String(v));',
    'const normalizeOzonCompanyIdForSync = (v) => { const s = String(v == null ? "" : v).trim(); return /^\\d+$/.test(s) ? s : ""; };',
    ...fnNames.map(extractFn),
  ].join('\n');
  const ctx = vm.createContext({ URL, Set });
  vm.runInContext(snippet, ctx);

  assert.equal(ctx.isOzonSellerTabUrlForSync('https://seller.lotmi.cn/app/dashboard'), true);
  assert.equal(ctx.isOzonSellerTabUrlForSync('https://seller.ozon.ru/app/dashboard'), true);
  assert.equal(ctx.isOzonSellerTabUrlForSync('https://evil.lotmi.cn.example.com/'), false);
  assert.equal(ctx.isOzonSellerCookieDomainForSync('.lotmi.cn'), true);
  assert.equal(ctx.isOzonSellerCookieDomainForSync('seller.lotmi.cn'), true);
  assert.equal(ctx.isOzonSellerCookieDomainForSync('.ozon.ru'), true);
  assert.equal(ctx.isOzonSellerCookieDomainForSync('.evil.com'), false);

  assert.equal(ctx.resolveSellerSiteFromUrlForSync('https://seller.lotmi.cn/app/postings'), 'lotmi');
  assert.equal(ctx.resolveSellerSiteFromUrlForSync('https://seller.ozon.ru/app/postings'), 'ozon');

  const mixedCookies = [
    { name: 'sc_company_id', value: '111111', domain: 'seller.ozon.ru', path: '/' },
    { name: '__Secure-access-token', value: 'old_ozon_tok', domain: '.ozon.ru', path: '/' },
    { name: 'sc_company_id', value: '222222', domain: 'seller.lotmi.cn', path: '/' },
    { name: '__Secure-access-token', value: 'live_lotmi_tok', domain: '.lotmi.cn', path: '/' },
  ];
  const lotmiCookieStr = ctx.cookieStringFromOzonCookiesForSync(mixedCookies, 'lotmi');
  assert.match(lotmiCookieStr, /live_lotmi_tok/);
  assert.doesNotMatch(lotmiCookieStr, /old_ozon_tok/, 'lotmi site cookie string must never include ozon.ru cookies');
  assert.equal(ctx.findOzonCompanyIdFromCookies(mixedCookies, 'lotmi'), '222222');

  const ozonCookieStr = ctx.cookieStringFromOzonCookiesForSync(mixedCookies, 'ozon');
  assert.match(ozonCookieStr, /old_ozon_tok/);
  assert.doesNotMatch(ozonCookieStr, /live_lotmi_tok/, 'ozon site cookie string must never include lotmi.cn cookies');
  assert.equal(ctx.findOzonCompanyIdFromCookies(mixedCookies, 'ozon'), '111111');
});

test('collect-background dynamically uses the open seller tab origin (ozon.ru or lotmi.cn)', () => {
  const cb = read(`${EXT}/background/collect-background.js`);
  assert.match(cb, /seller\.lotmi\.cn/, 'collect-background must support seller.lotmi.cn');
  assert.match(cb, /SELLER_ORIGINS|resolveSellerRequestUrl/, 'collect-background must normalize endpoints against active seller origin');
});

test('unified dock content/ss-dock.js is event-driven (no timers) and enforces mutual exclusion + trusted click', () => {
  const dockPath = `${EXT}/content/ss-dock.js`;
  const cssPath = `${EXT}/content/ss-dock.css`;
  assert.ok(fs.existsSync(dockPath), 'content/ss-dock.js must exist');
  assert.ok(fs.existsSync(cssPath), 'content/ss-dock.css must exist');
  const dockSrc = read(dockPath);
  assert.doesNotMatch(dockSrc, /\bset(?:Interval|Timeout)\b/, 'ss-dock.js must be event-driven with no timers');
  assert.doesNotMatch(dockSrc, /\.click\s*\(\s*\)/, 'ss-dock.js must not programmatically click buttons');

  // 最小 DOM 沙盒测互斥、trusted click、以及 notifyStateChange 自动隐藏/恢复
  class FakeEl {
    constructor(tag) {
      this.tagName = tag.toUpperCase();
      this.children = [];
      this.classList = new Set();
      this.classList.add = (c) => Set.prototype.add.call(this.classList, c);
      this.classList.remove = (c) => Set.prototype.delete.call(this.classList, c);
      this.classList.contains = (c) => Set.prototype.has.call(this.classList, c);
      this.classList.toggle = (c, force) => (force === undefined
        ? (this.classList.has(c) ? (this.classList.delete(c), false) : (this.classList.add(c), true))
        : (force ? (this.classList.add(c), true) : (this.classList.delete(c), false)));
      this.dataset = {};
      this.attributes = new Map();
      this.listeners = new Map();
      this.hidden = false;
      this.disabled = false;
      this.textContent = '';
    }
    set className(v) {
      Set.prototype.clear.call(this.classList);
      String(v || '').split(/\s+/).filter(Boolean).forEach((c) => Set.prototype.add.call(this.classList, c));
    }
    setAttribute(k, v) { this.attributes.set(k, String(v)); }
    getAttribute(k) { return this.attributes.get(k); }
    append(...nodes) { this.children.push(...nodes); }
    appendChild(n) { this.children.push(n); return n; }
    replaceChildren(...nodes) { this.children = [...nodes]; }
    contains(target) { return target === this || this.children.some((c) => c.contains && c.contains(target)); }
    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, []);
      this.listeners.get(type).push(fn);
    }
    dispatch(type, event = {}) {
      for (const fn of this.listeners.get(type) || []) fn(event);
    }
    findByDataset(key, value) {
      if (this.dataset[key] === value) return this;
      for (const c of this.children) {
        const hit = c.findByDataset && c.findByDataset(key, value);
        if (hit) return hit;
      }
      return null;
    }
  }
  const rootEl = new FakeEl('html');
  const document = {
    documentElement: rootEl,
    createElement: (t) => new FakeEl(t),
    addEventListener() {},
  };
  const win = { top: null };
  win.top = win;
  const ctx = vm.createContext({ window: win, document, Map, Set, Promise, Object, Array, String, Boolean });
  ctx.globalThis = ctx;
  vm.runInContext(dockSrc, ctx, { filename: 'ss-dock.js' });
  const dock = ctx.SS_ERP_DOCK;
  assert.ok(dock, 'SS_ERP_DOCK must be exposed');

  let openA = false;
  let openB = false;
  assert.equal(dock.register('profit', {
    label: '利润核价',
    open: () => { openA = true; dock.notifyStateChange(); },
    close: () => { openA = false; dock.notifyStateChange(); },
    isOpen: () => openA,
  }), true);
  assert.equal(dock.register('product', {
    label: '商品信息',
    open: () => { openB = true; dock.notifyStateChange(); },
    close: () => { openB = false; dock.notifyStateChange(); },
    isOpen: () => openB,
  }), true);

  const host = rootEl.children[0];
  const toggleBtn = host.children[0];
  const menu = host.children[1];
  assert.equal(menu.hidden, true);
  // 模拟脚本点击（isTrusted: false）打不开
  toggleBtn.dispatch('click', { isTrusted: false });
  assert.equal(menu.hidden, true);
  // 真实点击展开菜单
  toggleBtn.dispatch('click', { isTrusted: true });
  assert.equal(menu.hidden, false);

  const tabA = menu.findByDataset('dockTab', 'profit');
  const tabB = menu.findByDataset('dockTab', 'product');
  const tabCollect = menu.findByDataset('dockTab', 'collect');
  assert.equal(tabCollect.disabled, true, 'unregistered tab stays disabled');

  tabA.dispatch('click', { isTrusted: true });
  return Promise.resolve().then(() => {
    assert.equal(openA, true);
    assert.equal(host.classList.contains('is-covered'), true, 'dock hides while panel is open');
    // 切到 B 时 A 自动关闭
    tabB.dispatch('click', { isTrusted: true });
    return Promise.resolve();
  }).then(() => {
    assert.equal(openA, false, 'opening panel B closes panel A');
    assert.equal(openB, true);
    assert.equal(host.classList.contains('is-covered'), true);
    // 关闭 B 后 dock 恢复
    openB = false;
    dock.notifyStateChange();
    assert.equal(host.classList.contains('is-covered'), false, 'dock returns after panel closes');
  });
});

test('popup and settings consolidate Jingpu config, fix non-1688 source action, and support Lotmi', () => {
  const popupHtml = read(`${EXT}/pages/popup.html`);
  const popupJs = read(`${EXT}/pages/popup.js`);
  const settingsHtml = read(`${EXT}/pages/settings.html`);
  const settingsJs = read(`${EXT}/pages/settings.js`);

  // Popup 统一 tokens、加精铺配置状态、识别 Lotmi、非 1688 货源不误开精铺、不写 .click()
  assert.match(popupHtml, /shared\/ui\/tokens\.css/, 'popup.html must load shared/ui/tokens.css');
  assert.match(popupHtml, /id="jingpuStatus"/, 'popup.html must show Jingpu direct config status row');
  assert.match(popupJs, /seller\.lotmi\.cn/, 'popup.js must recognize seller.lotmi.cn');
  assert.doesNotMatch(popupJs, /syncCookieBtn\.click\(\)/, 'popup.js must not call syncCookieBtn.click()');
  assert.match(popupJs, /sourcePlatform === '1688'/, 'popup.js must only show Jingpu workbench action on 1688');

  // Settings 3-Tab 分区 + 精铺直连密钥（共用同一套存储键）+ Lotmi 默认入口
  assert.match(settingsHtml, /data-settings-tab="jingpu"/);
  assert.match(settingsHtml, /data-settings-tab="logistics"/);
  assert.match(settingsHtml, /data-settings-tab="erp"/);
  assert.match(settingsHtml, /id="settingsJingpuOzonForm"/);
  assert.match(settingsHtml, /id="settingsJingpuAliyunForm"/);
  assert.match(settingsHtml, /id="settingsJingpuImageForm"/);
  assert.match(settingsJs, /ss-erp:jingpu:ozon-stores:v1/);
  assert.match(settingsJs, /ss-erp:jingpu:aliyun:v1/);
  assert.match(settingsJs, /https:\/\/seller\.lotmi\.cn\/app\/postings\/fbs/);
});
