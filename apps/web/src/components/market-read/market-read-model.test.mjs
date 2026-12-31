import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readView, ownAccount, snapshotFields, runLabel, hasPartialCoverage } from './market-read-model.ts';

const at = '2027-01-01T01:00:00.000Z';
const complete = { at, rows: [{ key: 'sku-a', stock: 0, warehouse: 'warehouse-1' }], hasMore: false };
const result = {
  scope: 'one warehouse', intervalMinutes: 15, retryAfter: 5, lastRead: complete,
  runs: [{ at, status: 'success' }], automatic: false,
};

test('retains stock zero, the requested currency and the latest record boundaries', () => {
  assert.deepEqual(snapshotFields(complete.rows[0]), [
    { label: '仓库', value: 'warehouse-1' }, { label: '库存', value: '0 件' },
  ]);
  assert.deepEqual(snapshotFields({ key: 'sku', price: 11.25, currency: 'ZAR' }), [{ label: '售价', value: 'ZAR 11.25' }]);
  assert.deepEqual(snapshotFields({ key: 'sku', stock: null, state: 'missing' }), [
    { label: '库存', value: '未返回' }, { label: '状态', value: '平台未返回' },
  ]);
  const decoded = readView(result);
  assert.deepEqual(decoded?.lastRead, complete);
  assert.equal(decoded?.runs[0].status, 'success');
  assert.equal(runLabel('limited'), '平台限流');
  assert.equal(runLabel('private provider error'), '未能确认结果');
});

test('treats missing values and a truncated set as partial without discarding the last complete snapshot', () => {
  const partial = { ...complete, hasMore: true, rows: [{ key: 'sku-a', stock: null }] };
  assert.equal(hasPartialCoverage(partial), true);
  assert.equal(hasPartialCoverage({ ...partial, hasMore: false }), true);
  assert.equal(hasPartialCoverage(complete), false);
  assert.deepEqual(readView({ ...result, lastRead: partial, lastComplete: complete })?.lastComplete, complete);
});

test('rejects conflicting or malformed snapshots and keeps role checks specific to this view', () => {
  assert.equal(readView({ ...result, scope: ' ' }), null);
  assert.equal(readView({ ...result, lastRead: { ...complete, rows: [
    { key: 'a', stock: 0 }, { key: 'a', stock: null },
  ] }}), null);
  assert.equal(readView({ ...result, lastRead: { ...complete, at: 'bad date' } }), null);
  assert.equal(readView({ ...result, retryAfter: -4 }), null);
  const user = { id: 'owner', status: 'ACTIVE', role: 'USER', isSubAccount: false };
  assert.equal(ownAccount({ status: 'authenticated', user }), 'owner');
  assert.equal(ownAccount({ status: 'authenticated', user: { ...user, isSubAccount: true } }), null);
  assert.equal(ownAccount({ status: 'authenticated', user: { ...user, activePortal: 'warehouse' } }), null);
  assert.equal(ownAccount({ status: 'unavailable', reason: 'response' }), null);
});

test('accepts all 100 seller warehouses and three platform regions, within the response bound', () => {
  const rows = Array.from({ length: 103 }, (_, index) => ({ key: String(index), stock: index, warehouse: 'warehouse-' + index }));
  assert.equal(readView({ ...result, lastRead: { ...complete, rows } })?.lastRead?.rows.length, 103);
  const oversized = Array.from({ length: 201 }, (_, index) => ({ key: String(index), stock: 0 }));
  assert.equal(readView({ ...result, lastRead: { ...complete, rows: oversized } }), null);
});
