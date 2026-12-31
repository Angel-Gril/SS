import assert from 'node:assert/strict';
import test from 'node:test';
import {
  wbListingHref, parseWbListingSource, matchingWbListingSource,
} from '../apps/web/src/components/wildberries/listing-handoff.ts';

test('links only to the same-origin WB preflight and includes two catalog fields', () => {
  const row = {
    id: 'catalog-P01_5', revision: 18, title: 'WB 商品事实', privateToken: 'secret', price: 90,
    description: 'draft', image: 'https://other.invalid/x.jpg', ownerUserId: 'customer',
  };
  const href = wbListingHref(row);
  assert.equal(href, '/wildberries/listings?productId=catalog-P01_5&sourceRevision=18');
  assert.deepEqual(parseWbListingSource(new URL(href, 'https://ss-erp.com').searchParams), {
    kind: 'product', productId: row.id, revision: row.revision,
  });
  assert.equal(wbListingHref({ id: 'catalog?token=secret', revision: 18 }), null);
  assert.equal(wbListingHref({ id: 'catalog', revision: 2147483647 }), null);
});

test('rejects malformed, incomplete, multiple and extra URL fields without coalescing', () => {
  assert.deepEqual(parseWbListingSource(new URLSearchParams()), { kind: 'manual' });
  for (const search of [
    'productId=cat-A', 'sourceRevision=100', 'productId=&sourceRevision=1',
    'productId=cat-A&productId=cat-B&sourceRevision=1', 'productId=cat-A&sourceRevision=1&sourceRevision=2',
    'productId=cat-A&sourceRevision=1&token=secret', 'productId=%2F..%2Fcat-A&sourceRevision=1',
    'productId=cat-A&sourceRevision=01', 'productId=cat-A&sourceRevision=1.0', 'productId=cat-A&sourceRevision=2e0',
    'productId=sources&sourceRevision=1', 'productId=source-shops&sourceRevision=1', 'productId=market-read&sourceRevision=1',
    'productId=cat-A&sourceRevision=-1', 'productId=cat-A&sourceRevision=0', 'productId=cat-A&sourceRevision=2147483647',
  ]) assert.deepEqual(parseWbListingSource(new URLSearchParams(search)), { kind: 'invalid' });
});

test('requires the server to return the exact product and current numeric revision', () => {
  const target = { kind: 'product', productId: 'p01', revision: 3 };
  const product = { id: 'p01', revision: 3, title: 'Authorized' };
  assert.equal(matchingWbListingSource(product, target), product);
  for (const changed of [{ id: 'p02' }, { revision: 2 }, { revision: '3' }, { id: '' }]) {
    assert.equal(matchingWbListingSource({ ...product, ...changed }, target), null);
  }
  assert.equal(matchingWbListingSource(undefined, target), null);
});
