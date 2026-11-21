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

test('reads terminal import results per offer and does not verify a rejected offer', async () => {
  const verified = [];
  const context = vm.createContext({
    setTimeout: fn => setTimeout(fn, 0),
    SSERP_DIRECT_OZON: { async ozonPost(path, body) {
      if (path === '/v2/product/pictures/import') return { task_id: 8 };
      if (path === '/v3/product/import') return { result: { task_id: 9 } };
      if (path === '/v1/product/import/info') return { result: { items: [
        { offer_id: 'a', product_id: 11, status: 'imported' },
        { offer_id: 'b', status: 'failed', errors: [{ code: 'INVALID' }] },
      ] } };
      verified.push(...body.offer_id);
      return { items: [{ id: 11, offer_id: 'a', images: ['https://example.test/image.png'] }] };
    } },
  });
  vm.runInContext(read('shared/ozon/direct-publish.js'), context);
  const result = await context.SSERP_DIRECT_PUBLISH.publishProducts(['a', 'b'].map(offerId => ({
    offerId, name: 'Synthetic product', categoryId: 1, typeId: 2,
    price: '100', images: ['https://example.test/image.png'], weight: 10,
    dimensions: { width: 100, height: 100, depth: 100 },
  })), { pictureSettleMs: 0, maxPolls: 1, pollIntervalMs: 1 });
  assert.equal(result.status, 'partial_success');
  assert.deepEqual(verified, ['a']);
  assert.equal(result.items[0].productId, 11);
  assert.equal(result.items[1].status, 'failed');
  assert.equal(result.items[1].productId, null);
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

test('ERP bridge relays only its approved commands and posts replies to its own origin', () => {
  const sent = [], posted = [];
  let handler;
  const window = {
    location: new URL('https://app.ss-erp.com/collect'),
    addEventListener(type, callback) { if (type === 'message') handler = callback; },
    postMessage(data, origin) { posted.push({ data, origin }); },
  };
  const context = vm.createContext({
    window, URL, document: { documentElement: { setAttribute() {} } },
    chrome: { runtime: {
      id: 'fixture', onMessage: { addListener() {} },
      sendMessage(message, respond) { sent.push(message); respond({ ok: true }); },
    } },
  });
  vm.runInContext(read('shared/message-security/runtime-message-policy.js'), context);
  vm.runInContext(read('content/erp-collect-bridge.js'), context);
  const relay = (origin, type) => handler({
    source: window, origin, data: { direction: 'ss-erp:to-extension', requestId: 'case-1', message: { type } },
  });
  relay('https://other.example', 'ss-erp:ping');
  relay(window.location.origin, 'ss-erp:direct-publish');
  relay(window.location.origin, 'ss-erp:ping');
  assert.deepEqual(sent.map(message => message.type), ['ss-erp:ping']);
  assert.equal(posted.at(-1).origin, window.location.origin);
});

test('Japanese yen remains JPY through normalization and textual price detection', () => {
  const ctx = vm.createContext({});
  vm.runInContext(read('shared/currency/price-currency.js'), ctx);
  assert.equal(ctx.SS_ERP_PRICE_CURRENCY.normalizeCurrencyCode('日元'), 'JPY');
  assert.equal(ctx.SS_ERP_PRICE_CURRENCY.detectCurrencyFromText('日元 ¥1200', 'CNY'), 'JPY');
  assert.equal(ctx.SS_ERP_PRICE_CURRENCY.detectCurrencyFromText('¥1200', 'CNY'), 'CNY');
});

test('concurrent product pool writes keep both products', async () => {
  const source = read('background/service-worker.js');
  const start = source.indexOf("  if (message.type === 'ozon-calc:product-pool-upsert')");
  const end = source.indexOf("\n  if (message.type === ", start + 6);
  const queueStart = source.indexOf('let localStateWriteQueue =');
  const queueEnd = queueStart < 0 ? -1 : source.indexOf('\n/**', queueStart);
  let products = [];
  const ctx = vm.createContext({
    OZON_CALC_PRODUCT_POOL_KEY: 'pool',
    chrome: { storage: { local: {
      async get() {
        const copy = structuredClone(products);
        await new Promise(resolve => setImmediate(resolve));
        return { pool: copy };
      },
      async set(value) { products = value.pool; },
    } } },
    OZON_CALC_PRODUCT_POOL_STORE: {
      upsertProduct: (previous, product) => [...previous, product],
      normalizeProduct: product => product,
    },
  });
  if (queueStart >= 0) vm.runInContext(source.slice(queueStart, queueEnd), ctx);
  vm.runInContext('function dispatch(message, sendResponse) {' + source.slice(start, end) + '}', ctx);
  const write = key => new Promise(resolve => ctx.dispatch({
    type: 'ozon-calc:product-pool-upsert', payload: { product: { key } },
  }, resolve));
  const replies = await Promise.all([write('a'), write('b')]);
  assert.equal(replies.every(reply => reply.ok), true);
  assert.deepEqual(products.map(product => product.key), ['a', 'b']);
});

test('overlapping Ozon collections restore the original language cookie', async () => {
  const source = read('background/collect-background.js');
  const a = source.indexOf('let ozonLanguageCookieQueue =');
  const b = source.indexOf('\nasync function doFetchOzonProductViaTab', a);
  let language = 'zh';
  const releases = [];
  const ctx = vm.createContext({
    getOzonPublicTab: async () => ({ id: 1 }),
    resolveOzonCollectionPolicy: () => ({}),
    async doFetchOzonProductViaTab() {
      await new Promise(resolve => releases.push(resolve));
      return { ok: true };
    },
    chrome: { cookies: {
      async getAll() { return [{ name: 'language', value: language, secure: true, domain: '.ozon.ru', path: '/' }]; },
      async set(cookie) { language = cookie.value; },
    } },
  });
  vm.runInContext(source.slice(a, b), ctx);
  const first = ctx.fetchOzonProductViaTab('1', '/product/1/');
  await new Promise(resolve => setImmediate(resolve));
  const second = ctx.fetchOzonProductViaTab('2', '/product/2/');
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(releases.length, 1);
  releases[0]();
  await first;
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(releases.length, 2);
  releases[1]();
  await second;
  assert.equal(language, 'zh');
});

test('CSV exports keep spreadsheet formula text inert and retain numeric values', () => {
  for (const path of ['shared/seller-logistics/seller-logistics-export.js', 'shared/seller-products/seller-products-export.js',
    'shared/official-freight/official-freight-export.js', 'shared/source-quotes/source-quote-store.js', 'shared/product-pool/product-pool-store.js']) {
    const source = read(path);
    const start = source.indexOf('function csvEscape(');
    const end = source.indexOf('\n  function ', start);
    const ctx = vm.createContext({ toText: value => value == null ? '' : String(value) });
    vm.runInContext(source.slice(start, end), ctx);
    assert.equal(ctx.csvEscape('=1+2'), "'=1+2", path);
    assert.equal(ctx.csvEscape('  @SUM(A1)'), "'  @SUM(A1)", path);
    assert.equal(ctx.csvEscape(-3), '-3', path);
    assert.equal(ctx.csvEscape('Товар'), 'Товар', path);
  }
});

test('export numbers support Russian decimal commas and English grouped amounts', () => {
  for (const path of ['shared/seller-logistics/seller-logistics-export.js', 'shared/seller-products/seller-products-export.js',
    'shared/official-freight/official-freight-export.js']) {
    const source = read(path);
    const start = source.indexOf('function toNumber(');
    const end = source.indexOf('\n  function ', start);
    const ctx = vm.createContext({ toText: value => value == null ? '' : String(value) });
    vm.runInContext(source.slice(start, end), ctx);
    assert.equal(ctx.toNumber('1,234.50'), 1234.5, path);
    assert.equal(ctx.toNumber('1 234,50'), 1234.5, path);
    assert.equal(ctx.toNumber('1.234,50'), 1234.5, path);
  }
});

test('malformed category encoding leaves the other source hints available', () => {
  const source = read('shared/ozon/page-product.js');
  const start = source.indexOf('function extractCategoryHintsFromHtml(');
  const end = source.indexOf('\n  function ', start);
  const ctx = vm.createContext({ extractCharacteristicRows: () => [], uniqueTexts: values => [...new Set(values)] });
  vm.runInContext(source.slice(start, end), ctx);
  const result = ctx.extractCategoryHintsFromHtml('<a href="/category/%E4-123/">bad</a>', 'Товар', '');
  assert.ok(result.includes('Товар'));
});

test('a Provider connection failure after POST is marked as an unknown paid outcome', async () => {
  let requests = 0;
  const ctx = vm.createContext({
    AbortController, URL, setTimeout, clearTimeout,
    fetch: async () => { requests++; throw new Error('connection reset'); },
  });
  vm.runInContext(read('shared/ozon/direct-image-client.js'), ctx);
  await assert.rejects(ctx.SSERP_DIRECT_IMAGE.generateImage({
    provider: { baseUrl: 'https://provider.example/v1', apiKey: 'fixture-key', model: 'model', size: '1024x1024' },
    prompt: 'Synthetic product photograph',
  }), error => error.outcome === 'UNKNOWN_OUTCOME');
  assert.equal(requests, 1);
});

test('a successful Provider response with no usable output stays unknown', async () => {
  const ctx = vm.createContext({
    AbortController, URL, setTimeout, clearTimeout,
    fetch: async () => ({ ok: true, status: 200, text: async () => '{"data":[]}' }),
  });
  vm.runInContext(read('shared/ozon/direct-image-client.js'), ctx);
  await assert.rejects(ctx.SSERP_DIRECT_IMAGE.generateImage({
    provider: { baseUrl: 'https://provider.example/v1', apiKey: 'fixture-key', model: 'model' },
    prompt: 'Synthetic product photograph',
  }), error => error.outcome === 'UNKNOWN_OUTCOME');
});
