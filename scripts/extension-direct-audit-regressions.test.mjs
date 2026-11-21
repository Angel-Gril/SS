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
