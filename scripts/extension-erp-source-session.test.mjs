import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

function modules() {
  const context = { URL, Array, Boolean, Date, Error, Map, Math, Number, Object, Promise, Set, String };
  context.globalThis = context;
  for (const file of ['erp-adapter/erp-source-image-launch.js', 'erp-adapter/source-media-editor-session.js']) {
    vm.runInNewContext(readFileSync('extensions/ss-erp/shared/' + file, 'utf8'), context, { filename: file });
  }
  return context;
}

const authority = {
  provenance: 'ERP_SOURCE',
  ownerUserId: 'owner-a',
  deviceSessionId: 'device-a',
  apiOrigin: 'https://ss-erp.com',
  webOrigin: 'https://app.ss-erp.com',
  grantSha256: 'b'.repeat(64),
};

test('ordinary editor sessions retain only valid ERP_SOURCE authority and keep native legacy sessions readable', () => {
  const context = modules();
  const api = context.SS_ERP_SOURCE_MEDIA_EDITOR_SESSION;
  const now = Date.parse('2026-09-16T12:00:00.000Z');
  const session = {
    nonce: 'a'.repeat(64),
    platform: '1688',
    sourceProductId: 'fixed-qa-cup',
    snapshotId: 'snapshot-a',
    supplyGoodsId: 'goods-a',
    shopId: 'shop-a',
    listingWorkflowId: 'draft-a',
    revision: 7,
    draftVersion: 3,
    operation: 'FULL_EDIT',
    sourceMediaKeys: ['white-cup'],
    preparedSource: null,
    sourceTabId: 9,
    editorTabId: 18,
    editorDocumentId: null,
    maskCheckpoint: null,
    completion: null,
    createdAt: now,
    expiresAt: now + 60000,
    submitLeaseExpiresAt: null,
    completedAt: null,
  };
  const options = { now, maximumLifetimeMs: 120000, maximumSubmitLeaseMs: 60000 };
  assert.ok(api.normalizeSession(session, options));
  const result = api.normalizeSession({ ...session, erpSourceAuthority: authority }, options);
  assert.ok(result);
  assert.deepEqual(JSON.parse(JSON.stringify(result.erpSourceAuthority)), authority);
  assert.equal(api.normalizeSession({ ...session, erpSourceAuthority: { ...authority, launchToken: 'secret' } }, options), null);
  assert.equal(api.normalizeSession({ ...session, erpSourceAuthority: { ...authority, provenance: 'native_v2' } }, options), null);
});
