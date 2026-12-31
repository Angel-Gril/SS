import assert from 'node:assert/strict';
import test from 'node:test';
import {
  takealotCatalogOwner, reviewedTakealotTitle, takealotCatalogWriteState,
} from '../apps/web/src/components/takealot/catalog-copy.ts';

const member = { id: 'main', role: 'USER', status: 'ACTIVE', isSubAccount: false };
const session = user => ({ status: 'authenticated', user });
const preview = { title: '  Adjustable desk stand  ', apiKey: 'not-a-secret', offer_id: 778, sku: 'seller-1',
  selling_price: 196, barcode: 'fixture', category: 'not verified', seller_warehouse_stock: [{ quantity_available: 8 }] };

test('Takealot manual catalog copy accepts one reviewed title and excludes all other fields', () => {
  assert.deepEqual(reviewedTakealotTitle({ ...preview, reviewed: true }), { title: 'Adjustable desk stand' });
  assert.deepEqual(reviewedTakealotTitle({ title: '可折叠桌面支架', reviewed: true }), { title: '可折叠桌面支架' });
  for (const reviewed of [false, 1, undefined, 'true']) {
    assert.equal(reviewedTakealotTitle({ ...preview, reviewed }), null);
  }
});

test('Takealot copy never truncates long names, admits blank data, links, contact info or credentials', () => {
  for (const title of [
    null, undefined, {}, '   ', '\n', 'A'.repeat(501), '<script>source</script>', 'holder\nother',
    'Portable desk stand https://example.org/private', 'desk@example.org', 'API Key: sample',
    'Bearer sample', 'A\u200BTest', 'contact +27 12 345 6789',
  ]) assert.equal(reviewedTakealotTitle({ title, reviewed: true }), null, String(title));
  assert.deepEqual(reviewedTakealotTitle({ title: 'A'.repeat(500), reviewed: true }), { title: 'A'.repeat(500) });
});

test('only an active main web user can use the catalog action', () => {
  assert.equal(takealotCatalogOwner(session(member)), 'main');
  assert.equal(takealotCatalogOwner(session({ ...member, role: 'ADMIN' })), 'main');
  for (const override of [
    { id: '' }, { status: 'SUSPENDED' }, { status: 'PENDING' }, { isSubAccount: true },
    { isSubAccount: undefined }, { role: 'STAFF' }, { activePortal: 'warehouse' },
  ]) assert.equal(takealotCatalogOwner(session({ ...member, ...override })), null);
  for (const status of ['unavailable', 'cancelled']) assert.equal(takealotCatalogOwner({ status }), null);
});

test('only a confirmed matching manual product is saved; loss of a response never proposes an automatic retry', () => {
  const saved = { code: 1, data: { id: 'product1', title: 'Desk stand', revision: 1, origin: { type: 'manual' } } };
  assert.equal(takealotCatalogWriteState(saved, 'Desk stand'), 'saved');
  assert.equal(takealotCatalogWriteState({ code: 0, msg: '该账号没有权限' }, 'Desk stand'), 'unconfirmed');
  for (const result of [
    null, undefined, { code: 1 }, { ...saved, data: { ...saved.data, id: '' } },
    { ...saved, data: { ...saved.data, revision: 0 } }, { ...saved, data: { ...saved.data, origin: { type: 'shop' } } },
    { ...saved, data: { ...saved.data, title: 'other data' } },
  ]) assert.equal(takealotCatalogWriteState(result, 'Desk stand'), 'unconfirmed');
});
