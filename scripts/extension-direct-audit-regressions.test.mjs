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

test('stock retry uses only explicit transient failures and accounts for a missing offer', async () => {
  const { setStocks } = await import('../extensions/ss-erp/shared/ozon/publish-flow.js');
  const calls = [];
  const result = await setStocks({
    offers: ['a', 'b', 'c'], stock: 8, warehouseId: 20, attempts: 2, baseDelayMs: 0,
    async post(_path, input) {
      calls.push(input.stocks.map(item => item.offer_id));
      return calls.length === 1 ? { result: [
        { offer_id: 'a', updated: true },
        { offer_id: 'b', updated: false, errors: [{ code: 'PRODUCT_IS_NOT_CREATED' }] },
      ] } : { result: [{ offer_id: 'b', updated: true }] };
    },
  });
  assert.deepEqual(calls, [['a', 'b', 'c'], ['b']]);
  assert.deepEqual(result.ok, ['a', 'b']);
  assert.deepEqual(result.unknown, ['c']);
  assert.deepEqual(result.failed, []);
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

test('reusable price helper preserves per-offer prices and accounts for request failure', async () => {
  const { setPrices } = await import('../extensions/ss-erp/shared/ozon/publish-flow.js');
  let sent;
  const prices = [{ offerId: 'a', price: '100' }, { offerId: 'b', price: '120', currency: 'RUB' }];
  const result = await setPrices({
    prices, async post(path, body) {
      assert.equal(path, '/v1/product/import/prices');
      sent = body;
      return { result: [{ offer_id: 'a', updated: true }] };
    },
  });
  assert.deepEqual(sent.prices.map(item => item.price), ['100', '120']);
  assert.deepEqual(result.unknown, ['b']);
  const failed = await setPrices({ prices, async post() { throw new Error('connection reset'); } });
  assert.deepEqual(failed.unknown, ['a', 'b']);
  assert.deepEqual(failed.ok, []);
  assert.deepEqual(failed.failed, []);
});

test('non-apparel prompt plans preserve product identity without inventing clothing or lettering', async () => {
  const { buildDirectPromptPlan } = await import('../extensions/ss-erp/shared/ozon/direct-prompt-plan.js');
  const plan = buildDirectPromptPlan({
    product: { title: '透明收纳盒', categoryName: 'Коробки для хранения' },
    media: [{ url: 'https://example.test/box.png' }],
    skus: [{ key: 'box-clear', label: '透明' }],
  });
  const prompt = plan.sharedGallery[0].prompt;
  assert.match(prompt, /透明收纳盒/);
  assert.doesNotMatch(prompt, /neckline|sleeve length|invisible mannequin|Russian headline required|hem length/);
  assert.match(prompt, /no added text/i);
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

test('unavailable pricing channels show readable fallback reasons', async () => {
  const { calculatePricing } = await import('../extensions/ss-erp/shared/ozon/pricing-calculator.js');
  const result = calculatePricing({ weightKg: 5000, lengthCm: 1000, widthCm: 1000, heightCm: 1000 });
  assert.equal(result.selected, null);
  const reasons = result.bestByMode.flatMap(mode => mode.invalidReasons);
  assert.ok(reasons.length);
  assert.equal(reasons.some(reason => /^pricing_/.test(reason)), false);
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

test('synthetic clicks cannot acquire trust through a URL or a page global', () => {
  const ctx = vm.createContext({
    console: { warn() {} },
    location: { search: '?sserp-e2e=1' }, URLSearchParams, __SSERP_E2E__: true,
  });
  vm.runInContext(read('shared/ui/trust-gate.js'), ctx);
  assert.equal(ctx.SS_ERP_TRUST_GATE.ok({ isTrusted: false }, null), false);
  assert.equal(ctx.SS_ERP_TRUST_GATE.ok({ isTrusted: true }, { disabled: true }), false);
  assert.equal(ctx.SS_ERP_TRUST_GATE.ok({ isTrusted: true }, null), true);
});

test('successful precheck does not add a published-source ledger entry', async () => {
  const source = read('pages/donor/direct-lane-panel.js');
  const start = source.indexOf('  async function runPrecheck()');
  const end = source.indexOf('  /** 预检', start);
  let ledgerWrites = 0;
  const context = vm.createContext({
    claimBusy: () => true, precheck: {}, publishBtn: {}, splitByStyle: { checked: false },
    getContext: () => ({ sourceProductId: '67890', offerBase: '67890', skus: [] }),
    buildPlan: async () => ({ plan: { ready: true, items: [], blockers: [] } }),
    readPublishedSources: async () => ({}),
    rememberPublished: async () => { ledgerWrites++; },
    applyPriceInputs: plan => plan,
    renderTable() {}, warehouses: [{}], titleInput: { value: '' }, state: {}, output: {},
    report(error) { throw error; },
  });
  vm.runInContext(source.slice(start, end), context);
  assert.equal(await context.runPrecheck(), true);
  assert.equal(ledgerWrites, 0);
});
