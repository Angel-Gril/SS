// 改造三：1688 搜索页/列表页批量勾选采入 ERP + 多链接批量采集后台队列测试（RED → GREEN）
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const loadClassic = (file, extra = {}) => {
  const src = fs.readFileSync(file, 'utf8');
  const ctx = {
    URL,
    Set,
    Map,
    Promise,
    Date,
    Math,
    JSON,
    Object,
    Array,
    Number,
    String,
    Boolean,
    RegExp,
    Error,
    console,
    ...extra,
  };
  ctx.globalThis = ctx;
  ctx.self = ctx;
  vm.runInNewContext(src, ctx, { filename: file });
  return ctx;
};

test('B3-1: parse1688BatchInputs extracts, deduplicates, canonicalizes, and caps 1688 offer URLs and IDs', () => {
  const ctx = loadClassic('extensions/ss-erp/shared/source-batch/batch-collect-queue.js');
  const api = ctx.SS_ERP_SOURCE_BATCH_COLLECT;
  assert.ok(api && typeof api.parse1688BatchInputs === 'function');

  const raw = [
    'https://detail.1688.com/offer/1054095623161.html?spm=a2615.7691456',
    '收纳盒链接 https://m.1688.com/offer/821889588068.html#top',
    'https://detail.1688.com/offer/1054095623161.html', // 重复去重
    '925390227078', // 纯商品 ID
    'https://evil.example.com/offer/123456789012.html', // 非 1688 必须忽略
    'not-a-link',
  ].join('\n');

  const parsed = api.parse1688BatchInputs(raw);
  assert.deepEqual(
    JSON.parse(JSON.stringify(parsed.items.map((x) => [x.offerId, x.url]))),
    [
      ['1054095623161', 'https://detail.1688.com/offer/1054095623161.html'],
      ['821889588068', 'https://detail.1688.com/offer/821889588068.html'],
      ['925390227078', 'https://detail.1688.com/offer/925390227078.html'],
    ],
  );
  assert.equal(parsed.duplicatesSkipped, 1);

  const sixty = Array.from({ length: 60 }, (_, i) => `https://detail.1688.com/offer/${100000000001 + i}.html`).join('\n');
  const capped = api.parse1688BatchInputs(sixty);
  assert.equal(capped.items.length, 50, '单批上限 50 条');
  assert.equal(capped.truncated, 10);
});

test('B3-2: batch queue executes sequentially, pauses immediately on 1688 login/captcha or 429/502, and supports resume/clear-done', async () => {
  const store = {};
  const storage = {
    async get(keys) {
      const list = Array.isArray(keys) ? keys : [keys];
      const out = {};
      for (const k of list) if (k in store) out[k] = structuredClone(store[k]);
      return out;
    },
    async set(patch) {
      for (const [k, v] of Object.entries(patch)) store[k] = structuredClone(v);
    },
  };

  const ctx = loadClassic('extensions/ss-erp/shared/source-batch/batch-collect-queue.js');
  const api = ctx.SS_ERP_SOURCE_BATCH_COLLECT;
  const events = [];
  let failSecondWithCaptcha = true;

  const queue = api.createQueue({
    storage,
    collectOfferUrl: async (url) => {
      events.push(`collect:${url}`);
      if (url.includes('821889588068') && failSecondWithCaptcha) {
        const err = new Error('需要登录 1688 或完成滑块验证');
        err.pauseQueue = true;
        throw err;
      }
      return { sourceProductId: url.match(/offer\/(\d+)/)[1], title: '测试商品', url };
    },
    submitToErp: async (product) => {
      events.push(`submit:${product.sourceProductId}`);
      return { saved: 1 };
    },
  });

  await queue.enqueue([
    { offerId: '1054095623161', url: 'https://detail.1688.com/offer/1054095623161.html', title: '收纳盒' },
    { offerId: '821889588068', url: 'https://detail.1688.com/offer/821889588068.html', title: '皮裙' },
    { offerId: '925390227078', url: 'https://detail.1688.com/offer/925390227078.html', title: 'T恤' },
  ]);

  await queue.drain();
  const pausedSnap = await queue.getSnapshot();
  assert.equal(pausedSnap.paused, true, '遇 1688 登录/验证应立即暂停队列，不继续刷第 3 条');
  assert.match(pausedSnap.pauseReason, /登录|验证/);
  assert.equal(pausedSnap.items[0].status, 'done');
  assert.equal(pausedSnap.items[1].status, 'queued', '因暂停中断的项回到待采队列，恢复后重跑');
  assert.equal(pausedSnap.items[2].status, 'queued');
  assert.deepEqual(events, [
    'collect:https://detail.1688.com/offer/1054095623161.html',
    'submit:1054095623161',
    'collect:https://detail.1688.com/offer/821889588068.html',
  ]);

  // 恢复后跑完剩余 2 条
  failSecondWithCaptcha = false;
  await queue.action('resume');
  await queue.drain();
  const doneSnap = await queue.getSnapshot();
  assert.equal(doneSnap.paused, false);
  assert.deepEqual(doneSnap.items.map((x) => x.status), ['done', 'done', 'done']);

  // 清理已完成
  const cleared = await queue.action('clear-done');
  assert.equal(cleared.items.length, 0);
});

test('B3-3: runtime-message-policy strictly scopes the 3 source batch collect messages', () => {
  const ctx = loadClassic('extensions/ss-erp/shared/message-security/runtime-message-policy.js');
  vm.runInNewContext(
    fs.readFileSync('extensions/ss-erp/shared/message-security/runtime-message-authorization.js', 'utf8'),
    ctx,
    { filename: 'runtime-message-authorization.js' },
  );
  const policy = ctx.SS_ERP_RUNTIME_MESSAGE_POLICY;
  assert.ok(policy && typeof policy.isAllowedRuntimeMessageSender === 'function');
  const extId = 'abcdefghijklmnopabcdefghijklmnop';
  const senderOf = (url) => ({
    id: extId,
    url,
    origin: url.startsWith('chrome-extension:') ? `chrome-extension://${extId}` : new URL(url).origin,
    frameId: 0,
  });
  for (const type of [
    'ss-erp:source-batch-collect-enqueue',
    'ss-erp:source-batch-collect-status',
    'ss-erp:source-batch-collect-action',
  ]) {
    assert.equal(policy.isAllowedRuntimeMessageSender(type, senderOf('https://s.1688.com/selloffer/offer_search.htm'), extId), true, `${type} allowed on s.1688.com`);
    assert.equal(policy.isAllowedRuntimeMessageSender(type, senderOf(`chrome-extension://${extId}/pages/popup.html`), extId), true, `${type} allowed on popup`);
    assert.equal(policy.isAllowedRuntimeMessageSender(type, senderOf(`chrome-extension://${extId}/pages/settings.html`), extId), true, `${type} allowed on settings`);
    assert.equal(policy.isAllowedRuntimeMessageSender(type, senderOf('https://evil.example.com/phish'), extId), false, `${type} denied on arbitrary site`);
    assert.equal(policy.isAllowedRuntimeMessageSender(type, senderOf('https://www.ozon.ru/product/123/'), extId), false, `${type} denied on Ozon site`);
  }
});

test('B3-4: 1688 search/list content script, manifest wiring, popup and settings multi-link batch UI exist', () => {
  const manifest = JSON.parse(fs.readFileSync('extensions/ss-erp/manifest.json', 'utf8'));
  const listEntry = manifest.content_scripts.find((c) => Array.isArray(c.js) && c.js.includes('content/source-list-collect-1688.js'));
  assert.ok(listEntry, 'manifest must inject content/source-list-collect-1688.js on 1688 search/list pages');
  assert.ok(Array.isArray(listEntry.exclude_matches) && listEntry.exclude_matches.some((m) => m.includes('detail.1688.com')),
    '列表页批量勾选脚本不得注入 detail.1688.com 单品页，避免与精铺工作台冲突');

  const swSrc = fs.readFileSync('extensions/ss-erp/background/service-worker.js', 'utf8');
  assert.match(swSrc, /shared\/source-batch\/batch-collect-queue\.js/);
  assert.match(swSrc, /ss-erp:source-batch-collect-enqueue/);
  assert.match(swSrc, /ss-erp:source-batch-collect-status/);
  assert.match(swSrc, /ss-erp:source-batch-collect-action/);

  const popupHtml = fs.readFileSync('extensions/ss-erp/pages/popup.html', 'utf8');
  assert.match(popupHtml, /id="batchCollectInput"/, 'Popup 包含多链接批量采集输入框');
  assert.match(popupHtml, /id="batchCollectStartBtn"/, 'Popup 包含开始批量采入 ERP 按钮');

  const settingsHtml = fs.readFileSync('extensions/ss-erp/pages/settings.html', 'utf8');
  assert.match(settingsHtml, /id="settingsBatchCollectInput"/, '设置页 Tab 3 包含多链接批量采集输入框');
  assert.match(settingsHtml, /id="settingsBatchCollectStartBtn"/, '设置页 Tab 3 包含开始批量采入 ERP 按钮');
});
