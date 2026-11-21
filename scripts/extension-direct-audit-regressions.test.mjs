import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const read = (path) => readFileSync(new URL('../extensions/ss-erp/' + path, import.meta.url), 'utf8');

test('direct publishing keeps the default picture wait executable', async () => {
  const calls = [];
  const context = vm.createContext({
    setTimeout: (fn) => setTimeout(fn, 0),
    SSERP_DIRECT_OZON: {
      async ozonPost(path) {
        calls.push(path);
        if (path === '/v3/product/import') throw new Error('fixture reached import');
        return { task_id: 123 };
      },
    },
  });
  vm.runInContext(read('shared/ozon/direct-publish.js'), context);
  await assert.rejects(context.SSERP_DIRECT_PUBLISH.publishProducts([{
    offerId: 'offer-a', name: 'Synthetic product', categoryId: 1, typeId: 2,
    price: '100', images: ['https://example.test/image.png'], weight: 10,
    dimensions: { width: 100, height: 100, depth: 100 },
  }]), /fixture reached import/);
  assert.deepEqual(calls, ['/v2/product/pictures/import', '/v3/product/import']);
});

test('only a trusted native event can issue a BYOK permission token', () => {
  class TestEvent {
    constructor(isTrusted) { this.isTrusted = isTrusted; }
    composedPath() { return []; }
  }
  const context = vm.createContext({ Event: TestEvent, console: { warn() {} } });
  vm.runInContext(read('shared/ui/trust-gate.js'), context);
  vm.runInContext(read('shared/byok/permission-broker.js'), context);
  const issue = context.SS_ERP_BYOK_PERMISSION_BROKER.createTrustedGestureToken;
  assert.doesNotThrow(() => issue(new TestEvent(true)));
  assert.throws(() => issue(new TestEvent(false)), /trusted user gesture/);
});

test('a closed port retries safe queries but never replays a submitted write', async () => {
  const source = read('pages/precision-workbench.js');
  const end = source.indexOf('\n/**', source.indexOf('async function directSendOnce('));
  const start = source.lastIndexOf('\nfunction canRetryDirectRequest(', source.indexOf('async function directSendOnce('));
  const transport = source.slice(start >= 0 ? start : source.indexOf('async function directSendOnce('), end);
  const calls = [];
  const runtime = {
    lastError: null,
    sendMessage(message, callback) {
      calls.push(message.type);
      runtime.lastError = { message: 'The message port closed before a response was received.' };
      callback();
    },
  };
  const context = vm.createContext({
    Contract: { CONTRACT_VERSION: 1 },
    chrome: { runtime },
    setTimeout: (callback, delay) => delay < 420000 ? setTimeout(callback, 0) : 0,
    clearTimeout,
  });
  vm.runInContext(transport, context);
  await assert.rejects(context.directSendOnce({ type: 'ss-erp:direct-image-generate' }), /port closed|结果待核对/);
  assert.equal(calls.length, 1);
  await assert.rejects(context.directSendOnce({ type: 'ss-erp:direct-ozon-attributes' }), /port closed/);
  assert.equal(calls.length, 6);
});

test('single-step pricing keeps each offer price and flags missing responses', async () => {
  const sent = [];
  const context = vm.createContext({
    SSERP_DIRECT_OZON: { async ozonPost(path, body) {
      sent.push({ path, body });
      return { result: [
        { offer_id: 'a', updated: true },
        { offer_id: 'b', updated: false, errors: [{ code: 'INVALID_PRICE' }] },
      ] };
    } },
  });
  vm.runInContext(read('shared/ozon/publish-steps.js'), context);
  const prices = [
    { offerId: 'a', price: '100', currency: 'CNY', oldPrice: '175' },
    { offerId: 'b', price: '120', currency: 'CNY' },
    { offerId: 'c', price: '150', currency: 'CNY' },
  ];
  const result = await context.SSERP_DIRECT_PUBLISH_STEPS.run({ action: 'price', prices });
  assert.equal(sent[0].path, '/v1/product/import/prices');
  assert.equal(sent[0].body.prices.map((row) => row.price).join(','), '100,120,150');
  assert.equal(sent[0].body.prices[0].old_price, '175');
  assert.equal(result.ok.join(','), 'a');
  assert.equal(result.failed[0].codes[0], 'INVALID_PRICE');
  assert.equal(result.unknown.join(','), 'c');
  await assert.rejects(context.SSERP_DIRECT_PUBLISH_STEPS.run({ action: 'price', offers: ['a'], price: '100' }));
  assert.equal(sent.length, 1);
});

test('1688 page fallback reads SKU props only from a script belonging to the requested offer', () => {
  const source = read('content/collect-content-script.js');
  const start = source.indexOf('function parse1688SkuPropsFromDocument(');
  const end = source.indexOf('function build1688SkuPropCombinations(', start);
  const makeScript = (offerId, sku) => ({ textContent: JSON.stringify({
    offerId, skuProps: [{ prop: 'Color', value: [{ name: sku }] }],
  }) });
  const unrelated = makeScript('12345', 'Recommended');
  const current = makeScript('67890', 'Current');
  const ctx = vm.createContext({ document: {
    location: { href: 'https://detail.1688.com/offer/67890.html' },
    documentElement: { innerHTML: unrelated.textContent + current.textContent },
    querySelectorAll: () => [unrelated, current],
  } });
  vm.runInContext(source.slice(start, end), ctx);
  assert.equal(ctx.parse1688SkuPropsFromDocument('67890')[0].values[0].name, 'Current');
  assert.equal(ctx.parse1688SkuPropsFromDocument('12345').length, 0);
});

function importWorker(storage, fetch) {
  const context = vm.createContext({
    setTimeout: (callback, delay) => delay < 10000 ? setTimeout(callback, 0) : 0,
    clearTimeout, AbortController, TextEncoder, crypto: globalThis.crypto,
    chrome: { storage: { local: storage } },
    fetch,
  });
  vm.runInContext(read('shared/ozon/direct-ozon-client.js'), context);
  vm.runInContext(read('shared/ozon/direct-publish.js'), context);
  const credentials = { clientId: 'fixture-shop', apiKey: 'fixture-key' };
  return (path, body) => context.SSERP_DIRECT_OZON.ozonPost(path, body, { credentials });
}

function importStorage() {
  const saved = new Map();
  return {
    get: async key => ({ [key]: structuredClone(saved.get(key)) }),
    set: async items => { for (const [key, item] of Object.entries(items)) saved.set(key, structuredClone(item)); },
  };
}

const importBody = price => ({ items: [{ offer_id: 'qa-offer', price }] });

test('Ozon transport never resends a write after its connection fails, even after a worker restart', async () => {
  let calls = 0;
  const storage = importStorage();
  const fetch = async () => { calls++; throw new Error('fixture connection reset'); };
  const send = importWorker(storage, fetch);
  await assert.rejects(send('/v3/product/import', importBody('100')), error => error.outcome === 'UNKNOWN_OUTCOME');
  const reopened = importWorker(storage, fetch);
  await assert.rejects(reopened('/v3/product/import', importBody('100')), error => error.outcome === 'UNKNOWN_OUTCOME');
  assert.equal(calls, 1);
});

test('reuses an accepted task across restarts and allows offer changes after task confirmation', async () => {
  let writes = 0;
  const storage = importStorage();
  const fetch = async url => {
    const result = url.endsWith('/import/info') ? {
      items: [{ offer_id: 'qa-offer', status: 'imported' }],
    } : { task_id: 80 + (++writes) };
    return { status: 200, ok: true, text: async () => JSON.stringify({ result }) };
  };
  const first = importWorker(storage, fetch);
  assert.equal((await first('/v3/product/import', importBody('100'))).result.task_id, 81);
  const second = importWorker(storage, fetch);
  assert.equal((await second('/v3/product/import', importBody('100'))).result.task_id, 81);
  await assert.rejects(second('/v3/product/import', importBody('120')), /81/);
  await second('/v1/product/import/info', { task_id: 81 });
  assert.equal((await second('/v3/product/import', importBody('120'))).result.task_id, 82);
  assert.equal(writes, 2);
});

test('1688 SKU prices convert only explicitly designated minor units', () => {
  const source = read('content/collect-content-script.js');
  const start = source.indexOf('function normalize1688SkuPrice(');
  const end = source.indexOf('function parse1688SkuKeyAttrs', start);
  const ctx = vm.createContext({
    parseMoneyNumber: value => value == null ? null : Number(String(value).match(/[0-9.]+/)?.[0]),
    roundMoney: value => Math.round(value * 100) / 100,
  });
  vm.runInContext(source.slice(start, end), ctx);
  assert.equal(ctx.normalize1688SkuPrice(12500), 12500);
  assert.equal(ctx.normalize1688SkuPrice(125, true), 1.25);
  assert.equal(ctx.normalize1688SkuPrice('89分'), 0.89);
  assert.equal(ctx.normalize1688SkuPrice(null), null);
});
