import assert from 'node:assert/strict';
import test from 'node:test';
import { prepareWbCatalogCopy, currentWbOwner } from '../apps/web/src/components/wildberries/catalog-copy.ts';

const sample = { nmID: 101, brand: 'Test', title: ' Белая рубашка ', vendorCode: 'DO NOT COPY',
  sizes: [{ chrtID: 501, techSize: 'S' }, { chrtID: 502, techSize: 'L' }], stock: 82, price: 899, token: 'private' };
test('reviewed WB title and sizes produce a neutral catalog record without operational fields', () => {
  const data = prepareWbCatalogCopy(sample, true, true);
  assert.deepEqual(Object.keys(data).sort(), ['brand','title','variants']);
  assert.equal(data.title, 'Белая рубашка');
  assert.deepEqual(data.variants.map(v => v.label), ['S','L']);
  assert.ok(data.variants.every(v => !v.internalSku && v.packaging.weightG === null));
  assert.doesNotMatch(JSON.stringify(data), /DO NOT COPY|private|stock|899|501|502|101|nmID|vendorCode|price/);
  assert.deepEqual(prepareWbCatalogCopy(sample, true, false), { title: 'Белая рубашка', brand: 'Test' });
});
test('No silent truncation or merging of ambiguous WB sizes', () => {
  for (const sizes of [[], [{ techSize: '' }], [{ techSize: 'S' }, { techSize: 's' }], Array.from({ length: 21 }, (_,i) => ({techSize:'S'+i}))]) {
    assert.equal(prepareWbCatalogCopy({...sample, sizes}, true, true), null);
  }
  for (const title of ['', 'user@example.org','API Key sample', 'line1\nline2', 'https://example.org', '<b>Title</b>', 'z'.repeat(501)]) {
    assert.equal(prepareWbCatalogCopy({ ...sample, title }, true, false), null);
  }
  assert.equal(prepareWbCatalogCopy(sample,false,true),null);
});
test('only main user or administrator in a merchant portal can copy', () => {
  const user={id:'owner',role:'USER',status:'ACTIVE',isSubAccount:false};
  const session = delta => ({status:'authenticated',user:{...user,...delta}});
  assert.equal(currentWbOwner(session({})), 'owner');
  for (const patch of [{role:'STAFF'},{activePortal:'warehouse'},{isSubAccount:true},{status:'SUSPENDED'}]) {
    assert.equal(currentWbOwner(session(patch)), null);
  }
});
