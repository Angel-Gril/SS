// M26 RED -> GREEN 测试：
//   1. 阿里云套餐域名 https://*.qianwenaiapi.com/* 加入云端默认白名单 + settings-view 对第三方自定义域名按需同步申请 optional_host_permissions（已授权/内置不弹窗）；
//   2. Ozon 类目树在 7 天缓存为空且本机网络/代理直连 api-seller.ozon.ru 断开（TypeError / 连接失败 / 超时）时，自动降级使用内置 7,341 条官方类目快照（搜「内衣」秒出），同时保持 429/502/无凭据/空树严格报错；
//   3. 设置弹窗支持一键导出 / 导入直连配置备份（本地 JSON，恢复多店、水印、阿里云、生图多配置档与定价倍率），且严守 lanes/jingpu 零 .click() 边界。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { createCategoryStage } from '../extensions/ss-erp/shared/ozon/category-detect.js';
import { createSettingsView } from '../extensions/ss-erp/lanes/jingpu/settings-view.js';
import { memoryStorage } from './jingpu-lane-fakes.mjs';

test('M26-1a: cloud extension build & verifier whitelist Aliyun token-plan domain *.qianwenaiapi.com', () => {
  const buildSrc = fs.readFileSync('scripts/build-extension-package.mjs', 'utf8');
  const verifySrc = fs.readFileSync('scripts/verify-extension-package.mjs', 'utf8');
  assert.match(buildSrc, /'https:\/\/\*\.qianwenaiapi\.com\/\*'/u, 'CLOUD_HOST_PERMISSIONS 应内置 *.qianwenaiapi.com/*');
  assert.match(verifySrc, /'https:\/\/\*\.qianwenaiapi\.com\/\*'/u, 'approvedCloudHostPermissions 应同步放行 *.qianwenaiapi.com/*');
});

test('M26-1b: settings-view requests optional_host_permissions synchronously for custom AI/image origins but skips built-in Aliyun domains', async () => {
  const makeNode = (extra = {}) => {
    const listeners = new Map();
    return {
      value: '',
      checked: false,
      disabled: false,
      hidden: false,
      textContent: '',
      dataset: {},
      classList: { toggle() {} },
      setAttribute() {},
      replaceChildren() {},
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, []);
        listeners.get(type).push(fn);
      },
      async dispatch(type, event = {}) {
        for (const fn of listeners.get(type) || []) await fn({ preventDefault() {}, ...event });
      },
      ...extra,
    };
  };

  const statusNodes = new WeakMap();
  const makeForm = (names, buttons = {}) => {
    const elements = {};
    for (const name of names) elements[name] = makeNode();
    const status = makeNode();
    const form = makeNode({
      elements,
      querySelector(sel) {
        if (sel === '[data-status]') return status;
        if (sel === 'button[type="submit"]') return makeNode();
        return buttons[sel] || null;
      },
    });
    statusNodes.set(form, status);
    return form;
  };

  const modelsBtn = makeNode();
  const imageTestBtn = makeNode();
  const ozon = makeForm(['clientId', 'apiKey', 'label', 'erpShopId', 'watermarkText', 'watermarkLocked']);
  const aliyun = makeForm(['apiKey', 'baseUrl', 'visionModel', 'textModel', 'translateApiKey', 'visionEnabled'], {
    '#jingpu-aliyun-models-btn': modelsBtn,
    '#jingpu-aliyun-models-list': makeNode(),
  });
  const image = makeForm(['baseUrl', 'apiKey', 'model'], {
    '#jingpu-image-test': imageTestBtn,
    '#jingpu-image-profile-list': makeNode(),
    '#jingpu-image-models-list': makeNode(),
  });
  const section = makeNode({ querySelectorAll: () => [], ownerDocument: { getElementById: () => null, querySelectorAll: () => [] } });

  const requestedOrigins = [];
  let inSyncTick = false;
  let requestedSync = false;
  const permissions = {
    request(spec) {
      requestedOrigins.push(...(spec?.origins || []));
      if (inSyncTick) requestedSync = true;
      return Promise.resolve(true);
    },
  };
  const sent = [];
  const storage = memoryStorage();
  createSettingsView({
    ui: { section, ozon, aliyun, image },
    send: async (type, payload) => {
      sent.push({ type, payload });
      if (type === 'ss-erp:direct-ai-models') return { ok: true, models: ['qwen3-max'] };
      if (type === 'ss-erp:direct-image-probe') return { ok: true, message: 'ok', models: ['gpt-image-2'] };
      return {};
    },
    storage,
    permissions,
  });

  // 1) 内置域名 token-plan.maas.qianwenaiapi.com 不弹窗
  aliyun.elements.apiKey.value = 'sk-sp-test-key-1234567890';
  aliyun.elements.baseUrl.value = 'https://token-plan.maas.qianwenaiapi.com/compatible-mode/v1';
  await modelsBtn.dispatch('click');
  assert.deepEqual(requestedOrigins, [], '内置的 *.qianwenaiapi.com 域名不应触发权限弹窗');

  // 2) 自定义第三方生图域名 shinyapi.com 必须在点击事件同步调用 permissions.request
  image.elements.baseUrl.value = 'https://shinyapi.com/v1';
  image.elements.apiKey.value = 'sk-img-test-1234567890';
  image.elements.model.value = 'gpt-image-2';
  inSyncTick = true;
  const clickPromise = imageTestBtn.dispatch('click');
  inSyncTick = false;
  await clickPromise;
  assert.ok(requestedOrigins.includes('https://shinyapi.com/*'), '自定义生图域名应申请精确单域名权限');
  assert.equal(requestedSync, true, 'permissions.request 必须在点击手势同步栈内发起');
});

test('M26-2: category stage falls back to bundled 7,341 Ozon snapshot on network disconnect while keeping 429/empty strict', async () => {
  const storage = memoryStorage();
  const netFailStage = createCategoryStage({
    send: async () => {
      throw new Error('Ozon 连接失败 (/v1/description-category/tree)。常见原因: 代理无法转发 *.ozon.ru，或网络被拦截。原始: TypeError');
    },
    storage,
  });

  const found = await netFailStage.search('内衣');
  assert.ok(found.length > 0, '断网/代理重置时应自动降级到内置 7,341 条官方类目快照并搜到「内衣」');
  assert.ok(found.every((c) => c.categoryId > 0 && c.typeId > 0 && c.zhName.includes('内衣')));

  const runResult = await netFailStage.run({
    productId: '1001843300737',
    outputs: { collect: { product: { global_data: { product_name: '展润跨境BR16女士无痕蕾丝文胸内衣套装' }, meta_info: { source_category: '文胸' } } } },
  });
  assert.ok(runResult.candidates.length > 0, '断网降级快照时也应能按标题/1688类目推荐出候选类目');
  assert.equal(runResult.snapshotFallback, true, '应显式标记 snapshotFallback 以便 UI 提醒用户检查代理');

  // 429 依然必须严格抛错（不静默降级）
  const rateLimited = createCategoryStage({
    send: async () => { throw new Error('Ozon 限流（429 /v1/description-category/tree）'); },
    storage: memoryStorage(),
  });
  await assert.rejects(rateLimited.search('内衣'), /429/);
});

test('M26-3: config-backup round-trips stores, Aliyun, image profiles & pricing without touching ERP tokens', async () => {
  const mod = await import('../extensions/ss-erp/shared/ozon/config-backup.js');
  const srcStorage = memoryStorage();
  await srcStorage.set('ss-erp:jingpu:ozon-stores:v1', {
    activeClientId: '4494016',
    stores: [
      { clientId: '4494016', apiKey: 'ozon-secret-key-01234567890123456789', label: 'BINI', erpShopId: 'shop-1', watermarkText: 'BINI', watermarkLocked: true },
    ],
  });
  await srcStorage.set('ss-erp:jingpu:aliyun:v1', {
    apiKey: 'sk-sp-aliyun-secret',
    baseUrl: 'https://token-plan.maas.qianwenaiapi.com/compatible-mode/v1',
    visionModel: 'qwen3.6-flash',
    textModel: 'qwen3-max',
    visionEnabled: false,
  });
  await srcStorage.set('ss-erp:image-provider:v1', {
    baseUrl: 'https://shinyapi.com/v1',
    apiKey: 'sk-shiny-secret-123456',
    model: 'gpt-image-2',
    mode: 'openai-images',
  });
  await srcStorage.set('ss-erp:image-provider-profiles:v1', {
    selectedProfileId: 'p1',
    profiles: [{ id: 'p1', name: 'Shiny', baseUrl: 'https://shinyapi.com/v1', apiKey: 'sk-shiny-secret-123456', model: 'gpt-image-2' }],
  });
  await srcStorage.set('ss-erp:jingpu:pricing:v1', { sellPercent: 280, oldPricePercent: 145 });
  await srcStorage.set('ss-erp:device-credentials:v1', { refreshToken: 'SHOULD_NEVER_EXPORT' });

  const backup = await mod.exportDirectConfigBackup(srcStorage);
  const raw = JSON.stringify(backup);
  assert.ok(!raw.includes('SHOULD_NEVER_EXPORT'), '导出备份绝不能包含 ERP 设备令牌');
  const parsed = mod.parseDirectConfigBackup(raw);

  const dstStorage = memoryStorage();
  const syncedMessages = [];
  const summary = await mod.importDirectConfigBackup(dstStorage, async (type, payload) => {
    syncedMessages.push({ type, payload });
    return { ok: true };
  }, parsed);

  assert.equal((await dstStorage.get('ss-erp:jingpu:ozon-stores:v1')).stores[0].clientId, '4494016');
  assert.equal((await dstStorage.get('ss-erp:jingpu:aliyun:v1')).apiKey, 'sk-sp-aliyun-secret');
  assert.equal((await dstStorage.get('ss-erp:image-provider:v1')).model, 'gpt-image-2');
  assert.equal((await dstStorage.get('ss-erp:jingpu:pricing:v1')).sellPercent, 280);
  assert.ok(syncedMessages.some((m) => m.type === 'ss-erp:direct-ozon-credentials-write'));
  assert.match(summary.message, /1 个 Ozon 店铺/u);
  assert.throws(() => mod.parseDirectConfigBackup('{"kind":"WRONG"}'), /格式无效/u);
});
