import test from 'node:test';
import assert from 'node:assert/strict';
import {
  managedDirectory, managedRecord, managedReadReceipt, managedSettingsReceipt, managedReceiptLookup, receiptResponse,
  actionRequest, availability, managedRunLabel, managedReason, managedTab, scheduleMinutes,
} from '../apps/web/src/components/market-read/managed-market-model.ts';

const id = 'be74c70b-8232-460b-a43b-df01120b4a37';
const other = '8323d27b-ec88-4992-9368-d975ae4cfb59';
const at = '2027-01-01T00:00:03.000Z';
const now = Date.parse(at);
const connection = {
  id, revision: 4, name: '店铺东区', scope: '测试仓 · 3 个规格', status: 'active', automatic: false,
  intervalMinutes: 60, verifiedAt: null, nextAllowedAt: null, updatedAt: at,
};
const directory = { enabled: true, automaticEnabled: false, connections: [connection] };
const run = { id: other, status: 'pending', trigger: 'manual', attempts: 0, reason: null, createdAt: at, finishedAt: null };
const read = { at, coverage: 'partial', hasMore: true, rows: [{ key: '001', stock: null }, { key: '002', stock: 0 }] };
const complete = { at: '2026-12-31T00:00:00.000Z', coverage: 'complete', hasMore: false, rows: [{ key: '002', stock: 8 }] };
const detail = { connection, runs: [run], lastRead: read, lastComplete: complete };

test('uses explicit managed tab only and drops unknown connection data including dangerous fields', () => {
  assert.equal(managedTab(new URLSearchParams('tab=managed')), true);
  for (const raw of ['', 'tab=local', 'tab=managed&tab=local', 'tab=managed&source=untrusted']) {
    assert.equal(managedTab(new URLSearchParams(raw)), false);
  }
  const decoded = managedDirectory({ ...directory, connections: [{ ...connection, token: 'private', credentials: { secret: 'private' } }] });
  assert.deepEqual(decoded, directory);
  assert.deepEqual(managedDirectory({ ...directory, enabled: false, connections: [connection] })?.connections, []);
  assert.equal(managedDirectory({ ...directory, connections: [connection, connection] }), null);
  for (const invalid of [{ id: '../credentials' }, { id: 'arbitrary' }, { id: '' }, { status: 'other' }, { revision: 0 },
    { intervalMinutes: 1 }, { updatedAt: 'yesterday' }, { automatic: 1 }, { name: ' ' }]) {
    assert.equal(managedDirectory({ ...directory, connections: [{ ...connection, ...invalid }] }), null);
  }
});

test('binding applies to detail, incomplete snapshots can never masquerade as a full read', () => {
  assert.equal(managedRecord(detail, other), null);
  assert.deepEqual(managedRecord(detail, id), detail);
  assert.equal(managedRecord({ ...detail, connection: { ...connection, status: 'revoked' } }, id)?.lastRead, null);
  assert.equal(managedRecord({ ...detail, lastComplete: read }, id), null);
  assert.equal(managedRecord({ ...detail, lastComplete: { ...complete, rows: [{ key: 'SKU', stock: null }] } }, id), null);
  assert.equal(managedRecord({ ...detail, runs: Array(21).fill(run) }, id), null);
  assert.equal(managedRecord({ ...detail, runs: [run, run] }, id), null);
  for (const size of [0, 200, 201]) {
    const rows = Array.from({ length: size }, (_, i) => ({ key: String(i), stock: 0, credential: 'private' }));
    const parsed = managedRecord({ ...detail, lastRead: { ...read, rows } }, id);
    if (size > 200) assert.equal(parsed, null);
    else {
      assert.equal(parsed.lastRead.rows.length, size);
      assert.doesNotMatch(JSON.stringify(parsed), /private/);
    }
  }
});

test('only submits allowlisted values, exact revision and an explicit retry identity', () => {
  const subject = { ...connection, token: 'never-display', scopeKey: 'private-source-key' };
  const path = '/api/managed-market/connections/' + id;
  const request = actionRequest(subject, { operation: 'read', requestId: other });
  assert.deepEqual(request, { path: path + '/read', body: { revision: 4, requestId: other } });
  assert.deepEqual(actionRequest(subject, { operation: 'read', requestId: other }), request);
  assert.deepEqual(actionRequest(subject, { operation: 'pause' }), { path: path + '/settings', body: { revision: 4, operation: 'pause' } });
  assert.deepEqual(actionRequest({ ...subject, verifiedAt: at }, { operation: 'schedule', intervalMinutes: 15, automatic: true }, true),
    { path: path + '/settings', body: { revision: 4, operation: 'schedule', automatic: true, intervalMinutes: 15 } });
  for (const bad of [{ operation: 'read', requestId: 'other' }, { operation: 'set' }, { operation: 'resume' },
    { operation: 'schedule', intervalMinutes: 22.3, automatic: false }, { operation: 'read', requestId: other, source: {} }]) {
    assert.equal(actionRequest(subject, bad), null);
  }
  assert.equal(actionRequest({ ...subject, status: 'paused' }, { operation: 'read', requestId: other }), null);
  assert.equal(actionRequest({ ...subject, status: 'revoked' }, { operation: 'resume' }), null);
  assert.equal(actionRequest({ ...subject, id: '../escape' }, { operation: 'pause' }), null);
});

test('verifies receipt identity and revision, preserves a queued task as pending', () => {
  assert.equal(managedReadReceipt({ run, reused: false })?.run.status, 'pending');
  assert.equal(managedReadReceipt({ run, reused: 'true' }), null);
  assert.equal(managedReadReceipt({ run: { ...run, status: 'private' }, reused: true }), null);
  const paused = { ...connection, status: 'paused', revision: 5 };
  const action = { operation: 'pause' };
  assert.deepEqual(managedSettingsReceipt(paused, connection, action), paused);
  for (const invalid of [{ id: other }, { revision: 4 }, { revision: 99 }, { status: 'active' }]) {
    assert.equal(managedSettingsReceipt({ ...paused, ...invalid }, connection, action), null);
  }
  assert.equal(managedSettingsReceipt({ ...connection, revision: 5 }, connection,
    { operation: 'schedule', intervalMinutes: 60, automatic: true }), null);
});

test('never substitutes immediate availability for an unfinished or unverified result', () => {
  assert.equal(availability(detail, now).canRead, false);
  assert.deepEqual(availability({ ...detail, runs: [] }, now), { pending: false, cooldown: 0, canRead: true });
  assert.deepEqual(availability({ ...detail, runs: [], connection: { ...connection, nextAllowedAt: new Date(now + 14500).toISOString() } }, now),
    { pending: false, cooldown: 15, canRead: false });
  for (const status of ['paused', 'revoked']) {
    assert.equal(availability({ ...detail, runs: [], connection: { ...connection, status } }, now).canRead, false);
  }
  assert.equal(managedRunLabel('pending'), '等待执行');
  assert.equal(managedRunLabel('running'), '读取中');
  assert.equal(managedReason('limited'), '平台限流');
  assert.equal(managedReason(null), '');
  assert.doesNotMatch(managedReason('private provider reply'), /private/);
  assert.doesNotMatch(managedRunLabel('private provider reply'), /private/);
});

test('accepts whole minute windows only inside the agreed range', () => {
  for (const value of ['15','16','60','1440']) assert.equal(scheduleMinutes(value), Number(value));
  for (const value of ['','-1','01','14','1e2','60.0','60.2','1441',' 90 ','+20']) assert.equal(scheduleMinutes(value), null);
});

test('pause and resume stay manual, schedules require a verified active connection and server opt-in', () => {
  const verified = { ...connection, verifiedAt: at };
  const paused = { ...verified, revision: 5, status: 'paused' };
  const enabled = { operation: 'schedule', automatic: true, intervalMinutes: 45 };
  assert.equal(actionRequest(connection, enabled, true), null);
  assert.equal(actionRequest(verified, enabled, false), null);
  assert.equal(actionRequest(paused, enabled, true), null);
  assert.equal(actionRequest(paused, { ...enabled, automatic: false }, true), null);
  assert.equal(managedSettingsReceipt({ ...paused, automatic: true }, verified, { operation: 'pause' }), null);
  assert.equal(managedSettingsReceipt({ ...verified, automatic: true, revision: 6 }, paused, { operation: 'resume' }), null);
  assert.deepEqual(actionRequest({ ...verified, automatic: true }, { ...enabled, automatic: false }, false)?.body,
    { revision: 4, ...enabled, automatic: false });
});

test('checks an unknown request ID via a bodyless GET, even during cooldown', () => {
  const busy = { ...connection, nextAllowedAt: new Date(now + 600000).toISOString() };
  assert.equal(managedReceiptLookup(busy, other), '/api/managed-market/connections/' + id + '/receipts/' + other);
  assert.equal(managedReceiptLookup(busy, 'not-a-request'), null);
  assert.equal(managedReceiptLookup({ ...busy, id: '../shop' }, other), null);
  assert.equal(managedReceiptLookup({ ...busy, status: 'revoked' }, other), null);
  assert.deepEqual(receiptResponse({ run: null }), { run: null });
  assert.equal(receiptResponse({ run: { ...run, scope: 'private-seller' } })?.run.status, 'pending');
  assert.equal(receiptResponse({ connectionId: id }), null);
});
