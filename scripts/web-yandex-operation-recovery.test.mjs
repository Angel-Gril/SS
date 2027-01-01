import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pendingPageCursor, outcomeSummary, productOperationState } from '../apps/web/src/components/yandex/recovery-view.ts';

test('only uses a next cursor belonging to the current page and does not loop', () => {
  const id = 'eb8a4268-6c51-4ac4-ac04-e9c0371840ea';
  assert.equal(pendingPageCursor({ nextCursor: id }, [{ id }], []), id);
  assert.equal(pendingPageCursor({ nextCursor: id }, [{ id }], [id]), null);
  assert.equal(pendingPageCursor({ nextCursor: id }, [], []), null);
  assert.equal(pendingPageCursor({ nextCursor: '?a' }, [{ id: '?a' }], []), null);
  for (const meta of [undefined, null, {}, { nextCursor: null }]) {
    assert.equal(pendingPageCursor(meta, [{ id }], []), null);
  }
});

test('describes the complete rejection count when the server limits the sample', () => {
  const data = { accepted: 2, rejected: [{ offerId: 'tea', codes: ['OFFER_NOT_FOUND'] }] };
  assert.equal(outcomeSummary(data), '已接收 2 件 · 拒绝 1 件');
  assert.equal(outcomeSummary({ ...data, rejectedCount: 17 }), '已接收 2 件 · 拒绝 17 件，展示前 1 件');
});

test('does not present a legacy wrapped partial receipt as a complete business success', () => {
  assert.equal(productOperationState({ state: 'SUCCEEDED', partial: true }), 'PARTIAL');
  assert.equal(productOperationState({ state: 'SUCCEEDED', outcome: { accepted: 3, rejected: [{ offerId: 'A' }] } }), 'PARTIAL');
  assert.equal(productOperationState({ state: 'SUCCEEDED', outcome: { accepted: 3, rejected: [] } }), 'SUCCEEDED');
  assert.equal(productOperationState({ state: 'SUBMITTING', outcome: { accepted: 1, rejected: [{ offerId: 'A' }] } }), 'SUBMITTING');
  assert.equal(productOperationState({ state: 'REJECTED' }), 'REJECTED');
  assert.equal(productOperationState(undefined), undefined);
});
