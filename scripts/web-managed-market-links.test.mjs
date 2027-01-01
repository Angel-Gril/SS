import assert from 'node:assert/strict';
import test from 'node:test';
import {
  managedRecord, linkRights, managedLinkRequest, matchingLinkReceipt, completedLink,
} from '../apps/web/src/components/market-read/managed-market-model.ts';

const id = '8f2aa583-a6bc-4744-8a4b-88b241c605ba';
const runId = 'b9356917-81c3-4907-b89d-70dd748fdc0c';
const linkId = 'ef5faca2-ee13-40b5-b93a-cbfa0a879e66';
const at = '2027-01-01T01:30:00.000Z';
const connection = {
  id, revision: 5, name: '测试店铺', status: 'active', automatic: false, intervalMinutes: 60, verifiedAt: at, nextAllowedAt: null,
  scope: '单仓 2 件', updatedAt: at,
};
const rows = [
  { key: '0001', sellerSku: 'ERP-candidate', title: 'same', stock: 0, warehouse: 'FBS 835' },
  { key: '0002', sellerSku: 'ERP-candidate', title: 'same', stock: null },
];
const latest = { at, coverage:'partial', hasMore: true, rows };
const oldView = { connection, lastRead: latest, lastComplete: null, runs: [] };
const current = { ...oldView, latestRunId: runId, links: [] };
const selected = { id: 'P-123', revision: 12, title: 'same', variants: [
  { key: 'a', label: 'S', internalSku: 'ERP-candidate' }, { key: 'b', label: 'L', internalSku: 'ERP-different' },
] };
const ref = {
  id: linkId, rowKey: '0001', productId: selected.id, productTitle: selected.title, productRevision: 12,
  variantKey: 'b', variantLabel: 'L', changed: false,
};
const target = { rowKey: '0001', runId, connectionId: id, revision: 5 };
const pick = { operation: 'link', ...target, product: selected, variantKey: 'b', confirmed: true };
const clear = { operation: 'unlink', ...target, linkId, confirmed: true };

test('supports the legacy read view while rejecting links without a current, active snapshot', () => {
  assert.deepEqual(managedRecord(oldView, id), oldView);
  assert.equal(linkRights(oldView, '0001', false).canLink, false);
  assert.equal(linkRights(current, '0001', true).canLink, false);
  assert.equal(linkRights({ ...current, lastRead: null }, '0001', false).canLink, false);
  for (const status of ['paused', 'revoked']) {
    const view = { ...current, connection: { ...connection, status } };
    assert.equal(linkRights(view, '0001', false).canLink, false);
    assert.equal(managedLinkRequest(view, pick), null);
    assert.equal(managedLinkRequest({ ...view, links: [ref] }, clear), null);
  }
  assert.equal(linkRights(current, '0001', false).canLink, true);
  assert.equal(linkRights(current, '0002', false).canLink, true);
  assert.equal(linkRights(current, '0003', false).canLink, false);
  assert.equal(linkRights({ ...current, links: [ref] }, '0001', false).canLink, false);
});

test('protects original row keys and never copies commercial attributes or chooses a matching name or SKU', () => {
  const request = managedLinkRequest(current, pick);
  assert.deepEqual(request, {
    path: '/api/managed-market/connections/' + id + '/links',
    body: { operation: 'link', revision: 5, runId, rowKey: '0001', productId: 'P-123', productRevision: 12, variantKey: 'b', confirmed: true },
  });
  assert.doesNotMatch(JSON.stringify(request), /FBS|price|title|stock|same|candidate|warehouse/);
  for (const change of [{ confirmed: false }, { variantKey: null }, { variantKey: 'L' }, { revision: 6 },
    { rowKey: '1' }, { rowKey: 'other' }, { connectionId: runId }, { runId: id }, { operation: 'unlink' }]) {
    assert.equal(managedLinkRequest(current, { ...pick, ...change }), null);
  }
  assert.equal(managedLinkRequest(current, { ...pick, product: { ...selected, variants: [] } }), null);
  assert.equal(managedLinkRequest(current, { ...pick, product: { ...selected, variants: [] }, variantKey: null }).body.variantKey, null);
  assert.equal(managedLinkRequest(current, { ...pick, product: { ...selected, variants: [selected.variants[1]] }, variantKey: null }), null);
  assert.equal(managedLinkRequest({ ...current, links: [ref] }, pick), null);
});

test('shows exact currently visible links and requires the current link ID to detach, including stale products', () => {
  const existing = { ...current, links: [{ ...ref, changed: true }] };
  assert.deepEqual(managedLinkRequest(existing, clear)?.body,
    { operation: 'unlink', revision: 5, runId, rowKey: '0001', linkId, confirmed: true });
  assert.equal(managedLinkRequest(existing, { ...clear, linkId: id }), null);
  assert.equal(managedLinkRequest(existing, { ...clear, rowKey: '0002' }), null);
  assert.equal(managedLinkRequest(existing, { ...clear, confirmed: false }), null);
  assert.equal(managedLinkRequest(current, clear), null);
  const projected = managedRecord({ ...existing, links: [{ ...ref, privateData: 'discard' }] }, id);
  assert.equal(projected.links[0].rowKey, '0001');
  assert.doesNotMatch(JSON.stringify(projected), /discard/);
  for (const bad of [{ latestRunId: 'bad' }, { links: [ref, ref] }, { links: [{ ...ref, rowKey: 'other' }] },
    { links: [{ ...ref, productRevision: 0 }] }]) {
    assert.equal(managedRecord({ ...current, ...bad }, id), null);
  }
});

test('missing and rejected rows cannot be newly linked, no automatic rewrite on a partial snapshot', () => {
  for (const state of ['missing','rejected']) {
    const view = { ...current, lastRead: { ...latest, rows: [{ ...rows[0], stock: null, state }] } };
    assert.equal(linkRights(view, '0001', false).canLink, false);
    assert.equal(managedLinkRequest(view, pick), null);
    assert.ok(managedLinkRequest({ ...view, links: [ref] }, clear));
  }
});

test('checks both the mutation receipt and the refetched, same-revision detail before reporting a change', () => {
  assert.equal(matchingLinkReceipt({ operation: 'link', rowKey: '0001' }, pick), true);
  assert.equal(matchingLinkReceipt({ operation: 'link', rowKey: '0002' }, pick), false);
  assert.equal(matchingLinkReceipt({ operation: 'unlink', rowKey: '0001' }, pick), false);
  assert.equal(completedLink({ ...current, links: [ref] }, pick), true);
  assert.equal(completedLink({ ...current, links: [{ ...ref, changed: true }] }, pick), false);
  assert.equal(completedLink({ ...current, links: [{ ...ref, variantKey: 'a' }] }, pick), false);
  assert.equal(completedLink({ ...current, latestRunId: id, links: [ref] }, pick), false);
  assert.equal(completedLink({ ...current, connection: { ...connection, revision: 6 }, links: [ref] }, pick), false);
  assert.equal(completedLink(current, clear), true);
  assert.equal(completedLink({ ...current, links: [ref] }, clear), false);
  assert.equal(completedLink(oldView, clear), false);
});
