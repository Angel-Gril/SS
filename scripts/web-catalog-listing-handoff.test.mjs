import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readCatalogListingHandoff, catalogListingHref } from '../apps/web/src/components/catalog-workspace/listing-handoff.ts';

test('carries only the authorised-record ID and version into a same-site channel path', () => {
  const href = catalogListingHref('noon', { id: 'captured-A', revision: 12, price: 100, credential: 'must-not-appear' });
  assert.equal(href, '/noon/listings?productId=captured-A&sourceRevision=12');
  assert.deepEqual(readCatalogListingHandoff(new URL(href, 'https://ss-erp.com').searchParams),
    { kind: 'valid', productId: 'captured-A', sourceRevision: 12 });
  assert.equal(catalogListingHref('yandex', { id: 'null', revision: 0 }), null);
  assert.equal(catalogListingHref('https://foreign.invalid/', { id: 'safe', revision: 1 }), null);
});
test('rejects malformed, repeated, missing and unrelated parameters', () => {
  assert.deepEqual(readCatalogListingHandoff(new URLSearchParams()), { kind: 'none' });
  for (const bad of [
    'productId=ok', 'sourceRevision=1', 'productId=//other.invalid&sourceRevision=1',
    'productId=a&sourceRevision=01', 'productId=a&sourceRevision=2147483647',
    'productId=a&sourceRevision=1&sourceRevision=2', 'productId=a&productId=b&sourceRevision=1',
    'productId=a&sourceRevision=1&token=other', 'productId=a&sourceRevision=1e3', 'productId=a&sourceRevision=-1',
  ]) assert.deepEqual(readCatalogListingHandoff(new URLSearchParams(bad)), { kind: 'invalid' }, bad);
});
