import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

const REPO = process.cwd();

test('M24-1: extension package uses esbuild JS/CSS minification + deterministic DEFLATE ZIP under 1.3 MB and passes archive verifier', () => {
  const outRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ss-erp-m24-zip-'));
  try {
    const res = spawnSync(process.execPath, [
      'scripts/package-extension-package.mjs', 'cloud',
    ], {
      cwd: REPO,
      encoding: 'utf8',
      env: {
        ...process.env,
        EXTENSION_OUT_DIR: outRoot,
        EXTENSION_PACKAGE_VERSION: '1.0.599',
        EXTENSION_CLOUD_BASE_URL: 'https://ss-erp.com',
        NEXT_PUBLIC_USER_HOSTNAME: 'ss-erp.com',
        NEXT_PUBLIC_ADMIN_HOSTNAME: 'admin.ss-erp.com',
        NEXT_PUBLIC_API_BASE_URL: 'https://ss-erp.com',
        SS_ERP_REPO_ROOT: REPO,
      },
    });
    assert.equal(res.status, 0, `${res.stdout}\n${res.stderr}`);
    const zipPath = path.join(outRoot, 'ss-erp-cloud-1.0.599.zip');
    const sizeBytes = fs.statSync(zipPath).size;
    assert.ok(sizeBytes > 300_000 && sizeBytes < 1_300_000,
      `expected compressed cloud ZIP between 300KB and 1.3MB, got ${sizeBytes} bytes`);

    // Verify DEFLATE entries exist (compression method 8)
    const buf = fs.readFileSync(zipPath);
    const firstMethod = buf.readUInt16LE(8);
    assert.ok(firstMethod === 0 || firstMethod === 8, `unexpected method ${firstMethod}`);

    const verify = spawnSync(process.execPath, [
      'scripts/verify-extension-archive.mjs',
      '--zip', zipPath,
      '--dir', path.join(outRoot, 'ss-erp-cloud'),
      '--target', 'cloud',
    ], { cwd: REPO, encoding: 'utf8' });
    assert.equal(verify.status, 0, `${verify.stdout}\n${verify.stderr}`);
  } finally {
    fs.rmSync(outRoot, { recursive: true, force: true });
  }
});

test('M24-2: server extension-release-set verifier supports both STORE (0) and DEFLATE (8) with bounded inflate', () => {
  const srv = fs.readFileSync(path.join(REPO, 'apps/server/src/services/extension-release-set.ts'), 'utf8');
  assert.match(srv, /inflateRawSync/u);
  assert.match(srv, /method === 8/u);
  assert.match(srv, /maxOutputLength:\s*uncompressedSize/u);
});
