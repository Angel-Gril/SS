// 精铺时代正式官网发布离线门禁（JINGPU_RELEASE_ACCEPTANCE）与 REL-04 dark-canary 绑定契约测试（RED → GREEN）。
import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  canonicalExtensionReleaseEvidenceJson,
} from './extension-release-contract.mjs';
import {
  canonicalReleaseSignatureJson,
  canonicalTrustedKeyringJson,
  releaseSignaturePayload,
} from './extension-release-publication-contract.mjs';
import { JINGPU_RELEASE_GATES, parseJingpuReleaseAcceptance } from './jingpu-release-acceptance.mjs';
import { parseRel04DarkCanaryEnvironment } from './rel04-dark-canary.mjs';

const COMMIT = 'b6e42a43258c0f0991738a5a61ad50ec43c4a448';
const VERSION = '1.0.489';
const canonical = (v) => `${JSON.stringify(v, null, 2)}\n`;
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

function validAcceptance(overrides = {}) {
  return {
    schemaVersion: 1,
    kind: 'JINGPU_RELEASE_ACCEPTANCE',
    taskId: 'JINGPU-REL',
    gitCommit: COMMIT,
    completedAt: '2026-12-07T10:30:00.000Z',
    durationSeconds: 42.5,
    decision: 'PASS',
    command: 'pnpm release:jingpu:gate',
    gates: [...JINGPU_RELEASE_GATES],
    extensionVerification: {
      source: { passed: 399, warnings: 0, failures: 0 },
      cloud: { passed: 405, warnings: 0, failures: 0 },
      local: { passed: 401, warnings: 0, failures: 0 },
    },
    externalEffects: {
      providerRequests: 0,
      vpsAccess: false,
      deployment: false,
      featureFlagChanges: 0,
      ozonWrites: 0,
    },
    ...overrides,
  };
}

function buildRel04Fixture(dir, acceptanceObj) {
  const fakeRepo = path.join(dir, 'repo');
  const configDir = path.join(fakeRepo, 'config');
  const candDir = path.join(dir, 'candidate');
  const privDir = path.join(dir, 'private');
  for (const d of [fakeRepo, configDir, candDir, privDir]) mkdirSync(d, { recursive: true });

  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  const keyId = 'test-release-key-2026-12-07';
  const keyring = {
    schemaVersion: 1,
    kind: 'SS_ERP_EXTENSION_RELEASE_TRUSTED_KEYS',
    keys: [{
      algorithm: 'Ed25519',
      keyId,
      publicKeyBase64: publicKey.export({ type: 'spki', format: 'der' }).toString('base64'),
      status: 'ACTIVE',
    }],
  };
  writeFileSync(path.join(configDir, 'extension-release-trusted-keys.json'), canonicalTrustedKeyringJson(keyring));

  const cloudZip = Buffer.from('PK\x05\x06' + '\x00'.repeat(18) + 'cloud');
  const localZip = Buffer.from('PK\x05\x06' + '\x00'.repeat(18) + 'local');
  writeFileSync(path.join(candDir, `ss-erp-cloud-${VERSION}.zip`), cloudZip);
  writeFileSync(path.join(candDir, `ss-erp-local-${VERSION}.zip`), localZip);
  const cloudSha = sha256(cloudZip);
  const localSha = sha256(localZip);
  writeFileSync(
    path.join(candDir, `ss-erp-extension-${VERSION}.sha256`),
    `${cloudSha}  ss-erp-cloud-${VERSION}.zip\n${localSha}  ss-erp-local-${VERSION}.zip\n`,
  );

  const evidence = {
    schemaVersion: 1,
    gitCommit: COMMIT,
    provenance: { commitSource: 'GIT_HEAD', sourceMode: 'REPOSITORY_SOURCE', packageInputsSha256: '1'.repeat(64) },
    version: VERSION,
    expectedOrigins: {
      web: 'https://app.ss-erp.cn',
      admin: 'https://admin.ss-erp.cn',
      api: 'https://ss-erp.cn',
      local: 'http://127.0.0.1:3001',
    },
    artifacts: {
      cloud: { target: 'cloud', filename: `ss-erp-cloud-${VERSION}.zip`, zipSha256: cloudSha, fileCount: 207 },
      local: { target: 'local', filename: `ss-erp-local-${VERSION}.zip`, zipSha256: localSha, fileCount: 207 },
    },
    checksumFilename: `ss-erp-extension-${VERSION}.sha256`,
    signature: { status: 'EXTERNAL_REQUIRED' },
  };
  const evidenceText = canonicalExtensionReleaseEvidenceJson(evidence);
  const evidenceBytes = Buffer.from(evidenceText, 'utf8');
  const evidenceSha = sha256(evidenceBytes);
  writeFileSync(path.join(candDir, `ss-erp-extension-${VERSION}.release-evidence.json`), evidenceBytes);

  const sigBase = {
    schemaVersion: 1,
    kind: 'SS_ERP_EXTENSION_RELEASE_SIGNATURE',
    algorithm: 'Ed25519',
    keyId,
    signedAt: '2026-12-07T10:00:00.000Z',
    releaseEvidenceFilename: `ss-erp-extension-${VERSION}.release-evidence.json`,
    releaseEvidenceSha256: evidenceSha,
  };
  const sigObj = {
    ...sigBase,
    signatureBase64: sign(null, releaseSignaturePayload(sigBase, evidenceBytes), privateKey).toString('base64'),
  };
  const sigBytes = Buffer.from(canonicalReleaseSignatureJson(sigObj), 'utf8');
  const sigSha = sha256(sigBytes);
  const sigPath = path.join(privDir, `ss-erp-extension-${VERSION}.release-signature.json`);
  writeFileSync(sigPath, sigBytes);

  const vpsObj = {
    schemaVersion: 1,
    kind: 'SS_ERP_VPS_VERIFICATION',
    scope: 'FULL',
    status: 'PASS',
    startedAt: '2026-12-07T10:10:00.000Z',
    completedAt: '2026-12-07T10:11:00.000Z',
    failures: 0,
    warnings: 0,
    candidate: {
      gitCommit: COMMIT,
      apiOrigin: 'https://ss-erp.cn',
      region: 'CN',
      version: VERSION,
      releaseEvidenceSha256: evidenceSha,
      releaseSignatureSha256: sigSha,
    },
  };
  const vpsBytes = Buffer.from(canonical(vpsObj), 'utf8');
  const vpsSha = sha256(vpsBytes);
  const vpsPath = path.join(privDir, 'vps-CN.json');
  writeFileSync(vpsPath, vpsBytes, { mode: 0o600 });

  const accBytes = Buffer.from(canonical(acceptanceObj), 'utf8');
  const accSha = sha256(accBytes);
  const accPath = path.join(privDir, 'jingpu-release-acceptance.json');
  writeFileSync(accPath, accBytes, { mode: 0o600 });

  const env = {
    REL04_API_ORIGIN: 'https://ss-erp.cn',
    REL04_TARGET_GIT_COMMIT: COMMIT,
    REL04_REGION: 'CN',
    REL04_VERSION: VERSION,
    REL04_RELEASE_BUILD_ROOT: candDir,
    REL04_RELEASE_EVIDENCE_SHA256: evidenceSha,
    REL04_RELEASE_SIGNATURE_FILE: sigPath,
    REL04_RELEASE_SIGNATURE_SHA256: sigSha,
    REL04_VPS_VERIFICATION_FILE: vpsPath,
    REL04_VPS_VERIFICATION_SHA256: vpsSha,
    REL04_EXTENSION_ORIGIN: 'chrome-extension://abcdefghijklmnopabcdefghijklmnop',
    REL04_SHOP_ID: 'cn-dark-no-shop',
    REL04_NO_SHOP_DARK_CANARY: 'true',
    REL04_AI_MEDIA_ROLLOUT_EXPECTATION: 'off',
    REL04_QA04_ACCEPTANCE_FILE: accPath,
    REL04_PUBLISH_RECONCILIATION_REGRESSION_SHA256: accSha,
    REL04_OWNER_TOKEN: 'owner-token-fixture-0123456789',
    REL04_ADMIN_TOKEN: 'admin-token-fixture-0123456789',
    REL04_CANARY_OUTPUT: path.join(privDir, 'rel04-canary-cn.json'),
  };
  return { fakeRepo, env, accSha };
}

test('J1: parseJingpuReleaseAcceptance accepts valid canonical evidence and rejects invalid/tampered records', () => {
  const valid = validAcceptance();
  assert.deepEqual(parseJingpuReleaseAcceptance(valid, COMMIT), valid);

  assert.throws(() => parseJingpuReleaseAcceptance(validAcceptance({ gitCommit: 'a'.repeat(40) }), COMMIT), /commit/i);
  assert.throws(() => parseJingpuReleaseAcceptance(validAcceptance({ decision: 'FAIL' }), COMMIT), /invalid/i);
  assert.throws(() => parseJingpuReleaseAcceptance(validAcceptance({ gates: JINGPU_RELEASE_GATES.slice(1) }), COMMIT), /invalid/i);
  assert.throws(() => parseJingpuReleaseAcceptance(validAcceptance({
    extensionVerification: {
      source: { passed: 399, warnings: 0, failures: 1 },
      cloud: { passed: 405, warnings: 0, failures: 0 },
      local: { passed: 401, warnings: 0, failures: 0 },
    },
  }), COMMIT), /invalid/i);
  assert.throws(() => parseJingpuReleaseAcceptance(validAcceptance({
    externalEffects: { providerRequests: 1, vpsAccess: false, deployment: false, featureFlagChanges: 0, ozonWrites: 0 },
  }), COMMIT), /invalid/i);
});

test('J2: parseRel04DarkCanaryEnvironment accepts JINGPU_RELEASE_ACCEPTANCE and rejects SHA or commit mismatch', (t) => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'ss-erp-jingpu-rel-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));

  const { fakeRepo, env, accSha } = buildRel04Fixture(dir, validAcceptance());
  const parsed = parseRel04DarkCanaryEnvironment(env, fakeRepo, new Date('2026-12-07T10:35:00.000Z'));
  assert.equal(parsed.expectedGitCommit, COMMIT);
  assert.equal(parsed.publishReconciliationRegressionSha256, accSha);

  // Tampered SHA must fail closed
  assert.throws(
    () => parseRel04DarkCanaryEnvironment({ ...env, REL04_PUBLISH_RECONCILIATION_REGRESSION_SHA256: '0'.repeat(64) }, fakeRepo, new Date('2026-12-07T10:35:00.000Z')),
    /QA04_ACCEPTANCE_SHA256_MISMATCH/,
  );

  // Wrong externalEffects must fail closed
  const dirBad = mkdtempSync(path.join(os.tmpdir(), 'ss-erp-jingpu-rel-bad-'));
  t.after(() => rmSync(dirBad, { recursive: true, force: true }));
  const bad = buildRel04Fixture(dirBad, validAcceptance({
    externalEffects: { providerRequests: 0, vpsAccess: false, deployment: false, featureFlagChanges: 0, ozonWrites: 1 },
  }));
  assert.throws(
    () => parseRel04DarkCanaryEnvironment(bad.env, bad.fakeRepo, new Date('2026-12-07T10:35:00.000Z')),
    /QA04_ACCEPTANCE_INVALID/,
  );
});
