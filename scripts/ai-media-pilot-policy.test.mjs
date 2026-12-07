import assert from 'node:assert/strict';
import test from 'node:test';
import { isRestrictedAiMediaHostedPilotOperations, normalizeAiMediaHostedPilotExpectation, verifyAiMediaHostedPilotPolicy } from './verify-ai-media-pilot-policy.mjs';
import * as publicationPolicy from './verify-ai-media-pilot-policy.mjs';

const owner = 'owner-1';
const shop = 'shop-1';
const devices = ['device-1', 'device-2'];
const expected = {
  ownerUserIds: [owner], shopIds: [shop], deviceSessionIds: devices,
  rolloutRevision: 15, sourcePolicyRevision: 'pilot-16',
  allowedOperations: ['IMAGE_TO_IMAGE', 'FULL_EDIT', 'INPAINT', 'SUITE'],
};

test('publication policy accepts only existing restricted operations or the exact approved COM combination', () => {
  const allowed = ['IMAGE_TO_IMAGE', 'FULL_EDIT', 'INPAINT', 'SUITE', 'IMAGE_TRANSLATE', 'OZON_PUBLISH'];
  assert.equal(publicationPolicy.isApprovedAiMediaHostedPublicationOperations(allowed), true);
  assert.equal(isRestrictedAiMediaHostedPilotOperations(allowed), false);
  for (const operations of [['IMAGE_TO_IMAGE', 'SUITE'], ['IMAGE_TO_IMAGE', 'SUITE', 'IMAGE_TRANSLATE']]) {
    assert.equal(publicationPolicy.isApprovedAiMediaHostedPublicationOperations(operations), true);
  }
  for (const operations of [[], null, allowed.slice(0, -1), [...allowed, 'TEXT_TO_IMAGE'],
    [...allowed].reverse(), ['IMAGE_TO_IMAGE', 'SUITE', 'OZON_PUBLISH']]) {
    assert.equal(publicationPolicy.isApprovedAiMediaHostedPublicationOperations(operations), false);
  }
});

function snapshot(overrides = {}) {
  const sourceFeatures = {
    SOURCE_LISTING_WORKFLOW: {
      mode: 'pilot', ownerUserIds: [owner], shopIds: [shop], listingStage: 'dual_read', platforms: ['OZON'],
    },
    SOURCE_LISTING_EXTENSION_WORKBENCH: { mode: 'pilot', ownerUserIds: [owner] },
    SOURCE_LISTING_WEB_MEDIA: { mode: 'pilot', ownerUserIds: [owner] },
  };
  const configRows = [
    ...['feature_ai_media_workflow_v2', 'feature_ai_media_image_to_image', 'feature_ai_media_full_edit',
      'feature_ai_media_inpaint', 'feature_ai_media_suite', 'feature_extension_hosted_ai',
      'feature_source_listing_workflow', 'feature_source_listing_extension_workbench',
      'feature_source_listing_web_media'].map((key) => ({ key, value: 'true' })),
    { key: 'feature_source_ozon_publisher_v2', value: 'false' },
    { key: 'feature_extension_byok_ai', value: 'false' },
    { key: 'extension_byok_admin_policy', value: JSON.stringify({
      contractVersion: 'extension-byok-admin-policy/v1', revision: 0, mode: 'off',
      ownerUserIds: [], shopIds: [], deviceSessionIds: [], allowedOrigins: [],
      allowedOperations: [], maxConcurrency: 1,
    }) },
    { key: 'ai_media_workflow_v2_rollout_policy', value: JSON.stringify({ revision: 15, tenantIds: [owner], mode: 'allowlist' }) },
    { key: 'source_workflow_rollout_policy', value: JSON.stringify({ revision: 'pilot-16', features: sourceFeatures }) },
  ];
  const deviceSessions = devices.map((id) => ({
    id, status: 'ACTIVE', ownerUserId: owner, actorUserId: owner,
    scopes: ['capture:write', 'listing:review', 'listing:write', 'media:execute'], shopIds: [shop],
  }));
  return { configRows, deviceSessions, ...overrides };
}

test('accepts an exact hosted pilot snapshot', () => {
  assert.deepEqual(verifyAiMediaHostedPilotPolicy(snapshot(), expected), {
    expectation: 'hosted-pilot', ...expected,
  });
});

test('accepts explicit exact per-device shop grants inside the unchanged multi-shop pilot', () => {
  const value = snapshot();
  const policy = value.configRows.find(row => row.key === 'source_workflow_rollout_policy');
  const source = JSON.parse(policy.value);
  source.features.SOURCE_LISTING_WORKFLOW.shopIds.push('shop-2');
  policy.value = JSON.stringify(source);
  value.deviceSessions[1].shopIds = ['shop-2'];
  const multi = { ...expected, shopIds: [shop, 'shop-2'],
    deviceShopIds: { 'device-1': [shop], 'device-2': ['shop-2'] } };
  assert.deepEqual(verifyAiMediaHostedPilotPolicy(value, multi), { expectation: 'hosted-pilot', ...multi });
  const oldContract = { ...multi };
  delete oldContract.deviceShopIds;
  assert.throws(() => verifyAiMediaHostedPilotPolicy(value, oldContract), /shopIds/);
  for (const map of [
    { 'device-1': [shop] },
    { ...multi.deviceShopIds, foreign: [shop] },
    { ...multi.deviceShopIds, 'device-1': [] },
    { ...multi.deviceShopIds, 'device-1': [shop, shop] },
    { ...multi.deviceShopIds, 'device-1': ['foreign-shop'] },
  ]) assert.throws(() => verifyAiMediaHostedPilotPolicy(value, { ...multi, deviceShopIds: map }));
  for (const mutate of [
    s => { s.deviceSessions[0].shopIds.push('shop-2'); },
    s => { s.deviceSessions[0].shopIds = ['shop-2']; },
    s => { s.deviceSessions[0].scopes.push('listing:publish'); },
    s => { s.deviceSessions[0].ownerUserId = 'foreign-owner'; },
    s => { s.deviceSessions[0].id = 'foreign-device'; },
  ]) { const changed = structuredClone(value); mutate(changed); assert.throws(() => verifyAiMediaHostedPilotPolicy(changed, multi)); }
});

test('accepts the explicit full COM hosted pilot contract', () => {
  const value = snapshot();
  value.configRows.find(row => row.key === 'feature_source_ozon_publisher_v2').value = 'true';
  const full = { ...expected, allowedOperations: ['IMAGE_TO_IMAGE', 'FULL_EDIT', 'INPAINT', 'SUITE', 'IMAGE_TRANSLATE', 'OZON_PUBLISH'] };
  value.configRows.push({ key: 'feature_image_translate', value: 'true' },
    { key: 'ai_image_translation_provider', value: 'dashscope-qwen-mt-image' },
    { key: 'ai_image_translation_model', value: 'qwen-mt-image' });
  assert.deepEqual(verifyAiMediaHostedPilotPolicy(value, full), { expectation: 'hosted-pilot', ...full });
  assert.equal(isRestrictedAiMediaHostedPilotOperations(full.allowedOperations), false, 'the original restricted operation predicate remains unchanged');
  for (const mutate of [
    snapshot => { snapshot.deviceSessions[0].shopIds.push('foreign-shop'); },
    snapshot => { snapshot.deviceSessions[0].ownerUserId = 'foreign-owner'; },
    snapshot => { snapshot.deviceSessions[0].scopes.push('listing:publish'); },
    snapshot => { snapshot.configRows.find(row => row.key === 'feature_extension_byok_ai').value = 'true'; },
    snapshot => { snapshot.configRows.find(row => row.key === 'feature_source_ozon_publisher_v2').value = 'false'; },
  ]) {
    const changed = structuredClone(value); mutate(changed);
    assert.throws(() => verifyAiMediaHostedPilotPolicy(changed, full));
  }
  for (const operations of [full.allowedOperations.slice(0, -1), [...full.allowedOperations, 'TEXT_TO_IMAGE'],
    ['IMAGE_TO_IMAGE', 'SUITE', 'OZON_PUBLISH'], [...full.allowedOperations].reverse()]) {
    assert.throws(() => normalizeAiMediaHostedPilotExpectation({ ...full, allowedOperations: operations }));
  }
});

for (const [label, mutate] of [
  ['wrong owner', (value) => { value.configRows.find((row) => row.key === 'ai_media_workflow_v2_rollout_policy').value = JSON.stringify({ revision: 15, tenantIds: ['other'], mode: 'allowlist' }); }],
  ['wrong source revision', (value) => { value.configRows.find((row) => row.key === 'source_workflow_rollout_policy').value = JSON.stringify({ revision: 'pilot-old', features: {} }); }],
  ['enabled publisher', (value) => { value.configRows.find((row) => row.key === 'feature_source_ozon_publisher_v2').value = 'true'; }],
  ['enabled BYOK policy', (value) => { value.configRows.find((row) => row.key === 'extension_byok_admin_policy').value = JSON.stringify({
    contractVersion: 'extension-byok-admin-policy/v1', revision: 1, mode: 'sandbox-pilot',
    ownerUserIds: [owner], shopIds: [shop], deviceSessionIds: devices,
    allowedOrigins: ['https://provider.example.com'], allowedOperations: ['TEXT_TO_IMAGE'], maxConcurrency: 1,
  }); }],
  ['revoked device', (value) => { value.deviceSessions[0].status = 'REVOKED'; }],
  ['extra scope', (value) => { value.deviceSessions[0].scopes.push('listing:publish'); }],
  ['wrong shop', (value) => { value.deviceSessions[1].shopIds = ['shop-2']; }],
]) {
  test(`rejects ${label}`, () => {
    const value = snapshot();
    mutate(value);
    assert.throws(() => verifyAiMediaHostedPilotPolicy(value, expected), /pilot|source|publisher|scope|shop|owner|revision/iu);
  });
}

test('rejects an enabled operation outside the explicit pilot allowlist', () => {
  const value = snapshot();
  value.configRows.find((row) => row.key === 'feature_ai_media_full_edit').value = 'true';
  value.configRows.find((row) => row.key === 'feature_ai_media_inpaint').value = 'false';
  assert.throws(() => verifyAiMediaHostedPilotPolicy(value, {
    ...expected,
    allowedOperations: ['IMAGE_TO_IMAGE', 'SUITE'],
  }), /operation|FULL_EDIT|allowlist/iu);
});

const translationExpected = { ...expected, allowedOperations: ['IMAGE_TO_IMAGE', 'SUITE', 'IMAGE_TRANSLATE'] };
function translationSnapshot() {
  const value = snapshot();
  for (const key of ['feature_ai_media_full_edit', 'feature_ai_media_inpaint']) value.configRows.find(row => row.key === key).value = 'false';
  value.configRows.push({ key: 'feature_image_translate', value: 'true' },
    { key: 'ai_image_translation_provider', value: 'dashscope-qwen-mt-image' },
    { key: 'ai_image_translation_model', value: 'qwen-mt-image' });
  return value;
}
test('accepts explicitly allowed translation while keeping the existing owner/shop/device scopes exact', () => {
  assert.deepEqual(verifyAiMediaHostedPilotPolicy(translationSnapshot(), translationExpected), {
    expectation: 'hosted-pilot', ...translationExpected,
  });
});
test('does not permit translation in the old generation-only pilot expectation', () => {
  assert.throws(() => verifyAiMediaHostedPilotPolicy(translationSnapshot(), { ...translationExpected,
    allowedOperations: ['IMAGE_TO_IMAGE', 'SUITE'] }), /feature_image_translate|IMAGE_TRANSLATE|allowlist/iu);
});
for (const [key, value] of [
  ['feature_image_translate', 'false'], ['feature_image_translate', 'invalid'],
  ['ai_image_translation_provider', 'disabled'], ['ai_image_translation_provider', 'fake'],
  ['ai_image_translation_provider', 'unverified-provider'], ['ai_image_translation_model', 'different-model'],
]) test(`rejects allowed translation with ${key}=${value}`, () => {
  const input = translationSnapshot(); input.configRows.find(row => row.key === key).value = value;
  assert.throws(() => verifyAiMediaHostedPilotPolicy(input, translationExpected), /translation|translate|IMAGE_TRANSLATE/iu);
});
for (const operation of ['TEXT_TO_IMAGE', 'FULL_EDIT', 'INPAINT', 'UNKNOWN_OPERATION']) {
  test(`rejects widening a translation pilot with ${operation}`, () => {
    assert.throws(() => normalizeAiMediaHostedPilotExpectation({ ...translationExpected,
      allowedOperations: [...translationExpected.allowedOperations, operation] }), /operation|translation/iu);
  });
}
test('requires the original image-to-image/suite pilot when adding translation', () => {
  assert.throws(() => normalizeAiMediaHostedPilotExpectation({ ...translationExpected, allowedOperations: ['IMAGE_TRANSLATE'] }), /operation|translation/iu);
});
for (const key of ['feature_image_translate', 'ai_image_translation_provider', 'ai_image_translation_model']) {
  test(`does not infer allowed translation from a missing ${key}`, () => {
    const value = translationSnapshot(); value.configRows = value.configRows.filter(row => row.key !== key);
    assert.throws(() => verifyAiMediaHostedPilotPolicy(value, translationExpected), /translation|translate|IMAGE_TRANSLATE/iu);
  });
}
test('rejects malformed non-allowlisted translation flags instead of treating them as false', () => {
  const value = snapshot(); value.configRows.push({ key: 'feature_image_translate', value: 'invalid' });
  assert.throws(() => verifyAiMediaHostedPilotPolicy(value, expected), /feature_image_translate/iu);
});
test('keeps source owner, shop and device scope checks active for a translation pilot', () => {
  for (const mutate of [
    value => { value.deviceSessions[0].shopIds.push('another-shop'); },
    value => { value.deviceSessions[0].ownerUserId = 'another-owner'; },
    value => { value.deviceSessions[0].id = 'another-device'; },
  ]) { const value = translationSnapshot(); mutate(value); assert.throws(() => verifyAiMediaHostedPilotPolicy(value, translationExpected)); }
});

test('accepts explicit v2_only listingStage and per-device narrow scopes for approved COM deployment', () => {
  const value = snapshot();
  value.configRows.find(row => row.key === 'feature_source_ozon_publisher_v2').value = 'true';
  value.configRows.push(
    { key: 'feature_image_translate', value: 'true' },
    { key: 'ai_image_translation_provider', value: 'dashscope-qwen-mt-image' },
    { key: 'ai_image_translation_model', value: 'qwen-mt-image' },
  );
  const sourceRow = value.configRows.find(row => row.key === 'source_workflow_rollout_policy');
  const source = JSON.parse(sourceRow.value);
  source.features.SOURCE_LISTING_WORKFLOW.listingStage = 'v2_only';
  sourceRow.value = JSON.stringify(source);
  value.deviceSessions[1].scopes = ['capture:write'];

  const aligned = {
    ...expected,
    allowedOperations: ['IMAGE_TO_IMAGE', 'FULL_EDIT', 'INPAINT', 'SUITE', 'IMAGE_TRANSLATE', 'OZON_PUBLISH'],
    listingStage: 'v2_only',
    deviceScopes: {
      'device-1': ['capture:write', 'listing:review', 'listing:write', 'media:execute'],
      'device-2': ['capture:write'],
    },
  };
  assert.deepEqual(verifyAiMediaHostedPilotPolicy(value, aligned), {
    expectation: 'hosted-pilot',
    ...aligned,
  });

  // Without explicit listingStage/deviceScopes, the strict legacy defaults still reject v2_only and narrowed scopes.
  const withoutListingStage = { ...aligned };
  delete withoutListingStage.listingStage;
  assert.throws(() => verifyAiMediaHostedPilotPolicy(value, withoutListingStage), /dual_read/u);

  const withoutDeviceScopes = { ...aligned };
  delete withoutDeviceScopes.deviceScopes;
  assert.throws(() => verifyAiMediaHostedPilotPolicy(value, withoutDeviceScopes), /scopes/u);

  // v2_only cannot be claimed outside the approved full COM deployment operations.
  assert.throws(() => normalizeAiMediaHostedPilotExpectation({
    ...expected,
    listingStage: 'v2_only',
  }), /listingStage|v2_only|OZON_PUBLISH/iu);

  // Forbidden or unsorted or mismatched deviceScopes must still be rejected.
  for (const badScopes of [
    { 'device-1': ['capture:write'] },
    { ...aligned.deviceScopes, foreign: ['capture:write'] },
    { ...aligned.deviceScopes, 'device-2': [] },
    { ...aligned.deviceScopes, 'device-2': ['capture:write', 'listing:publish'] },
    { ...aligned.deviceScopes, 'device-2': ['capture:write', 'byok:media:ingest'] },
    { ...aligned.deviceScopes, 'device-2': ['listing:write', 'capture:write'] },
  ]) {
    assert.throws(() => verifyAiMediaHostedPilotPolicy(value, { ...aligned, deviceScopes: badScopes }));
  }

  // Runtime scope drift against declared deviceScopes must fail.
  const drifted = structuredClone(value);
  drifted.deviceSessions[1].scopes.push('media:execute');
  assert.throws(() => verifyAiMediaHostedPilotPolicy(drifted, aligned), /scopes/u);
});
