#!/usr/bin/env node
// 精铺时代正式官网发布离线门禁（pnpm release:jingpu:gate）：
// 在干净 Git 工作区上依次执行并记录全部真实校验门禁（零外部写副作用、零 Provider/VPS/Ozon 调用），
// 仅在全部通过时于仓库外写出规范 JSON 证据（JINGPU_RELEASE_ACCEPTANCE），供 REL-04 dark-canary 绑定。
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { writeNewArtifactDurably } from './extension-release-artifact.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const GIT_COMMIT_PATTERN = /^[a-f0-9]{40}$/u;
const CANONICAL_TS_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/u;

export const JINGPU_RELEASE_GATES = Object.freeze([
  'GIT_DIFF_CHECK',
  'JINGPU_LANE_SUITE',
  'JINGPU_BROWSER_SMOKE',
  'SERVER_TYPECHECK_AND_TESTS',
  'WEB_TYPECHECK_AND_BUILD',
  'EXTENSION_SOURCE',
  'EXTENSION_CLOUD',
  'EXTENSION_LOCAL',
]);

function fail(message) {
  throw new Error(message);
}

export function canonicalJson(value) {
  return `${JSON.stringify(value, null, 2)}\n`;
}

export function parseJingpuReleaseAcceptance(value, expectedGitCommit) {
  const keys = [
    'command', 'completedAt', 'decision', 'durationSeconds', 'extensionVerification',
    'externalEffects', 'gates', 'gitCommit', 'kind', 'schemaVersion', 'taskId',
  ];
  if (!value || typeof value !== 'object' || Array.isArray(value)
    || JSON.stringify(Object.keys(value).sort()) !== JSON.stringify(keys)) {
    fail('JINGPU_RELEASE_ACCEPTANCE has invalid fields');
  }
  if (value.schemaVersion !== 1 || value.kind !== 'JINGPU_RELEASE_ACCEPTANCE' || value.taskId !== 'JINGPU-REL') {
    fail('JINGPU_RELEASE_ACCEPTANCE identity is invalid');
  }
  if (!GIT_COMMIT_PATTERN.test(String(expectedGitCommit || '')) || value.gitCommit !== expectedGitCommit) {
    fail('JINGPU_RELEASE_ACCEPTANCE commit does not match expected commit');
  }
  if (typeof value.completedAt !== 'string' || !CANONICAL_TS_PATTERN.test(value.completedAt)
    || Number.isNaN(Date.parse(value.completedAt)) || new Date(value.completedAt).toISOString() !== value.completedAt) {
    fail('JINGPU_RELEASE_ACCEPTANCE completedAt is invalid');
  }
  if (!Number.isFinite(value.durationSeconds) || value.durationSeconds <= 0) {
    fail('JINGPU_RELEASE_ACCEPTANCE durationSeconds is invalid');
  }
  if (value.decision !== 'PASS' || value.command !== 'pnpm release:jingpu:gate') {
    fail('JINGPU_RELEASE_ACCEPTANCE decision or command is invalid');
  }
  if (JSON.stringify(value.gates) !== JSON.stringify(JINGPU_RELEASE_GATES)) {
    fail('JINGPU_RELEASE_ACCEPTANCE gates are invalid');
  }
  const ev = value.extensionVerification;
  if (!ev || typeof ev !== 'object' || Array.isArray(ev)
    || JSON.stringify(Object.keys(ev).sort()) !== JSON.stringify(['cloud', 'local', 'source'])) {
    fail('JINGPU_RELEASE_ACCEPTANCE extensionVerification is invalid');
  }
  for (const target of ['source', 'cloud', 'local']) {
    const row = ev[target];
    if (!row || typeof row !== 'object' || Array.isArray(row)
      || JSON.stringify(Object.keys(row).sort()) !== JSON.stringify(['failures', 'passed', 'warnings'])
      || !Number.isSafeInteger(row.passed) || row.passed <= 0
      || !Number.isSafeInteger(row.warnings) || row.warnings < 0
      || row.failures !== 0) {
      fail(`JINGPU_RELEASE_ACCEPTANCE extensionVerification.${target} is invalid`);
    }
  }
  const fx = value.externalEffects;
  if (!fx || typeof fx !== 'object' || Array.isArray(fx)
    || JSON.stringify(Object.keys(fx).sort()) !== JSON.stringify([
      'deployment', 'featureFlagChanges', 'ozonWrites', 'providerRequests', 'vpsAccess',
    ])
    || fx.providerRequests !== 0 || fx.vpsAccess !== false || fx.deployment !== false
    || fx.featureFlagChanges !== 0 || fx.ozonWrites !== 0) {
    fail('JINGPU_RELEASE_ACCEPTANCE externalEffects is invalid');
  }
  return value;
}

function runCommand(command, args, { env = {}, label } = {}) {
  const isWin = process.platform === 'win32';
  const actualCmd = isWin && command === 'pnpm' ? 'cmd.exe' : command;
  const actualArgs = isWin && command === 'pnpm' ? ['/d', '/s', '/c', 'pnpm', ...args] : args;
  console.log(`[jingpu-gate] >>> ${label || `${command} ${args.join(' ')}`}`);
  const result = spawnSync(actualCmd, actualArgs, {
    cwd: ROOT,
    encoding: 'utf8',
    env: { ...process.env, ...env },
    timeout: 900_000,
    maxBuffer: 32 * 1024 * 1024,
  });
  if (result.error) fail(`${label}: ${result.error.message}`);
  if (result.status !== 0) {
    console.error((result.stdout || '').slice(-2000));
    console.error((result.stderr || '').slice(-2000));
    fail(`${label} exited with code ${result.status}`);
  }
  return { stdout: result.stdout || '', stderr: result.stderr || '' };
}

function parseVerifyResult(output, target) {
  const match = output.match(/=== Result:\s*(\d+)\s+failure\(s\),\s*(\d+)\s+warning\(s\),\s*(\d+)\s+pass\(es\)\s*===/u);
  if (!match) fail(`could not parse verify-extension-package summary for ${target}`);
  const failures = Number(match[1]);
  const warnings = Number(match[2]);
  const passed = Number(match[3]);
  if (failures !== 0 || passed <= 0) fail(`extension verification failed for ${target}: ${match[0]}`);
  return { passed, warnings, failures };
}

function assertOutsideRepo(outputPath) {
  const absolute = path.resolve(outputPath);
  const relative = path.relative(ROOT, absolute);
  if (relative === '' || (!relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative))) {
    fail('--output must be strictly outside the repository');
  }
  return absolute;
}

function main() {
  const args = process.argv.slice(2);
  const outIdx = args.indexOf('--output');
  if (args.length !== 2 || outIdx !== 0 || !args[1] || args[1].startsWith('--')) {
    fail('usage: node scripts/jingpu-release-acceptance.mjs --output <private-json-path-outside-repo>');
  }
  const outputPath = assertOutsideRepo(args[1]);
  const startedAt = Date.now();

  const status = runCommand('git', ['status', '--porcelain', '--untracked-files=no'], { label: 'git status clean' });
  if (status.stdout.trim()) fail('tracked working tree has uncommitted changes');
  const gitCommit = runCommand('git', ['rev-parse', 'HEAD'], { label: 'git rev-parse HEAD' }).stdout.trim();
  if (!GIT_COMMIT_PATTERN.test(gitCommit)) fail(`invalid git commit: ${gitCommit}`);

  // 1. GIT_DIFF_CHECK
  runCommand('git', ['diff', '--check'], { label: 'GIT_DIFF_CHECK' });

  // 2. JINGPU_LANE_SUITE
  const jingpuTests = readdirSync(path.join(ROOT, 'scripts'))
    .filter((name) => /^jingpu-lane-.*\.test\.mjs$/u.test(name))
    .sort()
    .map((name) => `scripts/${name}`);
  runCommand(process.execPath, [
    '--test',
    ...jingpuTests,
    'scripts/jingpu-release-acceptance.test.mjs',
    'scripts/extension-lotmi-and-consolidation.test.mjs',
    'scripts/web-deployment-domain-config.test.mjs',
    'scripts/extension-runtime-message-authorization.test.mjs',
    'scripts/extension-commission-host-permissions.test.mjs',
    'scripts/extension-precision-popup-entry.test.mjs',
    'scripts/extension-erp-source-session.test.mjs',
    'scripts/web-source-collect-routing.test.mjs',
  ], { label: 'JINGPU_LANE_SUITE' });
  runCommand(process.execPath, ['scripts/web-ai-media-recovery.test.mjs'], { label: 'web-ai-media-recovery' });
  runCommand(process.execPath, ['scripts/extension-media-editor-behavior.test.mjs'], { label: 'extension-media-editor-behavior' });
  runCommand(process.execPath, ['--experimental-vm-modules', '--test', 'scripts/preflight-process-exit.test.mjs'], { label: 'preflight-process-exit' });

  // 3. JINGPU_BROWSER_SMOKE
  const smoke = runCommand(process.execPath, ['scripts/jingpu-lane-browser-smoke.mjs'], { label: 'JINGPU_BROWSER_SMOKE' });
  const smokeLine = smoke.stdout.trim().split(/\r?\n/u).reverse().find((l) => l.trim().startsWith('{'));
  const smokeJson = smokeLine ? JSON.parse(smokeLine) : null;
  if (!smokeJson || smokeJson.ok !== true || smokeJson.otherPageErrors !== 0) {
    fail('JINGPU_BROWSER_SMOKE did not return ok:true with otherPageErrors:0');
  }

  // 4. SERVER_TYPECHECK_AND_TESTS
  runCommand('pnpm', ['--filter', 'server', 'exec', 'tsc', '--noEmit'], {
    label: 'SERVER_TYPECHECK',
    env: { NODE_OPTIONS: '--max-old-space-size=6144' },
  });
  runCommand('pnpm', [
    '--filter', 'server', 'exec', 'vitest', 'run',
    'src/__tests__/extensions-download.test.ts',
    'src/__tests__/cdn-proxy-rate-limit.test.ts',
    'src/__tests__/direct-listing-sync.test.ts',
    'src/__tests__/extension-device-routes.test.ts',
    'src/__tests__/extension-device-auth.test.ts',
    'src/__tests__/extension-device-session-service.test.ts',
    'src/__tests__/cors.test.ts',
    'src/__tests__/runtime-mode-safety.test.ts',
  ], { label: 'SERVER_TESTS' });

  // 5. WEB_TYPECHECK_AND_BUILD
  runCommand('pnpm', ['--filter', 'web', 'typecheck'], { label: 'WEB_TYPECHECK' });
  runCommand('pnpm', ['--filter', 'web', 'build'], { label: 'WEB_BUILD' });

  // 6-8. EXTENSION_SOURCE, EXTENSION_CLOUD, EXTENSION_LOCAL
  const srcOut = runCommand(process.execPath, ['scripts/verify-extension-package.mjs'], { label: 'EXTENSION_SOURCE' });
  const sourceStats = parseVerifyResult(srcOut.stdout, 'source');

  const tmpDir = mkdtempSync(path.join(os.tmpdir(), 'ss-erp-jingpu-gate-pkg-'));
  let cloudStats;
  let localStats;
  try {
    runCommand(process.execPath, ['scripts/build-extension-package.mjs', 'cloud'], {
      label: 'BUILD_EXTENSION_CLOUD',
      env: { EXTENSION_OUT_DIR: tmpDir },
    });
    const cloudOut = runCommand(process.execPath, ['scripts/verify-extension-package.mjs'], {
      label: 'EXTENSION_CLOUD',
      env: { EXTENSION_DIR: path.join(tmpDir, 'ss-erp-cloud'), STRICT_EXTENSION_CHECK: '1' },
    });
    cloudStats = parseVerifyResult(cloudOut.stdout, 'cloud');

    runCommand(process.execPath, ['scripts/build-extension-package.mjs', 'local'], {
      label: 'BUILD_EXTENSION_LOCAL',
      env: { EXTENSION_OUT_DIR: tmpDir },
    });
    const localOut = runCommand(process.execPath, ['scripts/verify-extension-package.mjs'], {
      label: 'EXTENSION_LOCAL',
      env: { EXTENSION_DIR: path.join(tmpDir, 'ss-erp-local') },
    });
    localStats = parseVerifyResult(localOut.stdout, 'local');
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }

  const completedAt = new Date().toISOString();
  const durationSeconds = Math.max(0.1, Number(((Date.now() - startedAt) / 1000).toFixed(3)));
  const record = parseJingpuReleaseAcceptance({
    schemaVersion: 1,
    kind: 'JINGPU_RELEASE_ACCEPTANCE',
    taskId: 'JINGPU-REL',
    gitCommit,
    completedAt,
    durationSeconds,
    decision: 'PASS',
    command: 'pnpm release:jingpu:gate',
    gates: [...JINGPU_RELEASE_GATES],
    extensionVerification: {
      source: sourceStats,
      cloud: cloudStats,
      local: localStats,
    },
    externalEffects: {
      providerRequests: 0,
      vpsAccess: false,
      deployment: false,
      featureFlagChanges: 0,
      ozonWrites: 0,
    },
  }, gitCommit);

  mkdirSync(path.dirname(outputPath), { recursive: true });
  const bytes = Buffer.from(canonicalJson(record), 'utf8');
  writeNewArtifactDurably(outputPath, bytes, { mode: 0o600 });
  const digest = createHash('sha256').update(bytes).digest('hex');
  console.log(JSON.stringify({
    status: 'PASS',
    kind: record.kind,
    gitCommit,
    output: outputPath,
    sha256: digest,
    durationSeconds,
  }, null, 2));
}

if (import.meta.main) {
  main();
}
