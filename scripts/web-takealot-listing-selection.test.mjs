import assert from 'node:assert/strict';
import test from 'node:test';
import {
  listingLink, parseListingSelection, readListingSelection, TAKEALOT_LISTING_PAGE,
} from '../apps/web/src/components/takealot/listing-selection.ts';

const params = raw => new URLSearchParams(raw);
const product = { id: 'fixture_09-A', revision: 17, title: '源资料 & unsafe=https://example.org', price: 196, apiKey: 'synthetic-key' };
const target = { productId: product.id, sourceRevision: 17 };
const selection = 'productId=fixture_09-A&sourceRevision=17';

test('a same-origin link serializes only the validated immutable product selection', () => {
  const href = listingLink(product);
  assert.equal(href, '/takealot/listings?' + selection);
  const address = new URL(href, 'https://ss-erp.com');
  assert.equal(address.origin, 'https://ss-erp.com');
  assert.equal(address.pathname, TAKEALOT_LISTING_PAGE);
  assert.deepEqual([...address.searchParams.entries()], [['productId', 'fixture_09-A'], ['sourceRevision', '17']]);
  assert.equal(listingLink({ ...product, id: 'path/traversal' }), null);
  assert.equal(listingLink({ ...product, revision: '17' }), null);
});

test('parses positive canonical versions and rejects duplicates, extra fields, unsafe ids and malformed revisions', () => {
  assert.deepEqual(parseListingSelection(params('')), { kind: 'none' });
  assert.deepEqual(parseListingSelection(params(selection)), { kind: 'valid', target });
  assert.deepEqual(parseListingSelection(params('sourceRevision=17&productId=fixture_09-A')), { kind: 'valid', target });
  for (const input of [
    'productId=fixture_09-A', 'sourceRevision=17', 'productId=&sourceRevision=17',
    selection + '&productId=other', selection + '&sourceRevision=17',
    selection + '&price=11', selection + '&token=hidden', 'accountId=other',
    'productId=../products&sourceRevision=17', 'productId=a%2Fb&sourceRevision=17',
    'productId=abc&sourceRevision=0', 'productId=abc&sourceRevision=-1',
    'productId=abc&sourceRevision=1.0', 'productId=abc&sourceRevision=1e7',
    'productId=abc&sourceRevision=017', 'productId=abc&sourceRevision=+17',
    'productId=abc&sourceRevision=2147483647', 'productId=abc&sourceRevision=2147483646789999',
    'productId=' + 'f'.repeat(101) + '&sourceRevision=17',
  ]) assert.deepEqual(parseListingSelection(params(input)), { kind: 'invalid' }, input);
});

test('uses an owner-bound no-store GET and rechecks the same account after a matching record', async () => {
  const events = [];
  const signal = new AbortController().signal;
  const result = await readListingSelection(target, 'ownerA', signal, {
    get: async (path, options) => { events.push([path, options]); return { code: 1, data: product }; },
    account: async signal => { events.push(['account', signal]); return 'ownerA'; },
  });
  assert.deepEqual(result, { kind: 'ready', product });
  assert.deepEqual(events, [
    ['/api/catalog-workspace/fixture_09-A', { headers: {'x-catalog-owner-id': 'ownerA'}, signal, cache: 'no-store', noCache: true, timeoutMs: 10_000, redirect: 'error' }],
    ['account', signal],
  ]);
});

test('missing or mismatched API result never carries product data into the editor', async () => {
  for (const result of [
    { code: 0, msg: 'forbidden or gone' },
    { code: 1, data: { ...product, revision: 18 } },
    { code: 1, data: { ...product, id: 'other' } },
  ]) {
    const output = await readListingSelection(target, 'ownerA', new AbortController().signal, {
      get: async () => result, account: async () => 'ownerA',
    });
    assert.deepEqual(output, { kind: 'unavailable' });
  }
});

test('a session switch, an abort and a transport failure cannot expose an old product', async () => {
  const abort = new AbortController();
  let requests = 0;
  const get = async () => { requests++; return { code: 1, data: product }; };
  const changed = await readListingSelection(target, 'ownerA', abort.signal, { get, account: async () => 'ownerB' });
  assert.deepEqual(changed, { kind: 'account-changed' });
  const afterAbort = await readListingSelection(target, 'ownerA', abort.signal, {
    get, account: async () => { abort.abort(); return 'ownerA'; },
  });
  assert.deepEqual(afterAbort, { kind: 'cancelled' });
  assert.deepEqual(await readListingSelection(target, 'ownerA', abort.signal, { get, account: async () => 'ownerA' }), { kind: 'cancelled' });
  assert.equal(requests, 2);
  const trouble = await readListingSelection(target, 'ownerA', new AbortController().signal, {
    get: async () => { throw new Error('request detail'); }, account: async () => 'ownerA',
  });
  assert.deepEqual(trouble, { kind: 'unavailable' });
});
