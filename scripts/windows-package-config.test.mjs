import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));

function readProjectFile(...parts) {
  return readFileSync(join(root, ...parts), 'utf8');
}

test('windows package config provides encryption key to the production server', () => {
  const buildScript = readProjectFile('build', 'scripts', 'build-windows.ps1');
  const startBat = readProjectFile('build', 'scripts', 'start.bat');
  const bootstrapConfig = readProjectFile('apps', 'server', 'src', 'bootstrap-config.ts');

  assert.match(buildScript, /\$encryptionKey\s*=/);
  assert.match(buildScript, /"encryptionKey": "\$encryptionKey"/);

  assert.match(startBat, /c\.encryptionKey/);
  assert.match(startBat, /set "ENCRYPTION_KEY=%%i"/);

  assert.match(bootstrapConfig, /cfg\.encryptionKey[\s\S]{0,160}process\.env\.ENCRYPTION_KEY/);
});

test('windows launcher can repair older packages that lack encryptionKey', () => {
  const startBat = readProjectFile('build', 'scripts', 'start.bat');

  assert.match(startBat, /crypto\.randomBytes\(32\)\.toString\('hex'\)/);
  assert.match(startBat, /fs\.writeFileSync\(p,\s*JSON\.stringify\(c,\s*null,\s*2\)/);

  const match = startBat.match(/-e "([^"]*c\.encryptionKey[^"]*)"`\) do set "ENCRYPTION_KEY=%%i"/);
  assert.ok(match, 'could not find ENCRYPTION_KEY launcher script');

  const tempDir = mkdtempSync(join(tmpdir(), 'ss-erp-start-'));
  writeFileSync(join(tempDir, 'config.json'), JSON.stringify({ webPort: 3400, serverPort: 3401 }), 'utf8');

  const result = spawnSync(process.execPath, ['-e', match[1]], {
    cwd: tempDir,
    encoding: 'utf8',
  });

  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /^[0-9a-f]{64}$/);

  const config = JSON.parse(readFileSync(join(tempDir, 'config.json'), 'utf8'));
  assert.equal(config.encryptionKey, result.stdout);
});

test('windows offline package enables extension device auth, local offline flag, and builds local extension package', () => {
  const buildScript = readProjectFile('build', 'scripts', 'build-windows.ps1');
  const startBat = readProjectFile('build', 'scripts', 'start.bat');

  assert.match(buildScript, /"extensionDeviceAuthEnabled":\s*true/);
  assert.match(buildScript, /"deploymentId":\s*"/);
  assert.match(buildScript, /"authJwtIssuer":\s*"ss-erp-local-win"/);
  assert.match(buildScript, /"extensionDeviceJwtSecret":\s*"/);
  assert.match(buildScript, /"extensionCommandGrantSecret":\s*"/);
  assert.match(buildScript, /EXTENSION_LOCAL_BASE_URL\s*=\s*"http:\/\/127\.0\.0\.1:3401"/);
  assert.match(buildScript, /build-extension-package\.mjs"\)\s+local/);
  assert.match(buildScript, /verify-extension-package\.mjs"\).*--target\s+local/);

  assert.match(startBat, /set "SS_ERP_LOCAL_OFFLINE=1"/);
  assert.match(startBat, /extensionDeviceAuthEnabled/);
  assert.match(startBat, /extensionDeviceJwtSecret/);
  assert.match(startBat, /extensionCommandGrantSecret/);
});

test('windows launcher repairs legacy config.json with device auth secrets without clobbering existing values', () => {
  const startBat = readProjectFile('build', 'scripts', 'start.bat');
  const match = startBat.match(/-e "([^"]*extensionDeviceJwtSecret[^"]*)"/);
  assert.ok(match, 'could not find extension device auth repair snippet in start.bat');

  const tempDir = mkdtempSync(join(tmpdir(), 'ss-erp-device-cfg-'));
  const initial = {
    webPort: 3400,
    serverPort: 3401,
    jwtSecret: 'a'.repeat(96),
    encryptionKey: 'b'.repeat(64),
  };
  writeFileSync(join(tempDir, 'config.json'), JSON.stringify(initial), 'utf8');

  const first = spawnSync(process.execPath, ['-e', match[1]], { cwd: tempDir, encoding: 'utf8' });
  assert.equal(first.status, 0, first.stderr);
  const repaired = JSON.parse(readFileSync(join(tempDir, 'config.json'), 'utf8'));

  assert.equal(repaired.extensionDeviceAuthEnabled, true);
  assert.match(repaired.deploymentId, /^local-win-[0-9a-f]{12}$/);
  assert.equal(repaired.authJwtIssuer, 'ss-erp-local-win');
  assert.match(repaired.extensionDeviceJwtSecret, /^[0-9a-f]{64}$/);
  assert.match(repaired.extensionCommandGrantSecret, /^[0-9a-f]{64}$/);
  assert.notEqual(repaired.extensionDeviceJwtSecret, repaired.jwtSecret);
  assert.notEqual(repaired.extensionCommandGrantSecret, repaired.jwtSecret);
  assert.notEqual(repaired.extensionCommandGrantSecret, repaired.extensionDeviceJwtSecret);

  const second = spawnSync(process.execPath, ['-e', match[1]], { cwd: tempDir, encoding: 'utf8' });
  assert.equal(second.status, 0, second.stderr);
  const again = JSON.parse(readFileSync(join(tempDir, 'config.json'), 'utf8'));
  assert.deepEqual(again, repaired);
});

test('prisma migration SQL files enforce LF line endings in gitattributes and Windows portable packaging', () => {
  const gitattributes = readProjectFile('.gitattributes');
  const buildScript = readProjectFile('build', 'scripts', 'build-windows.ps1');

  assert.match(
    gitattributes,
    /^apps\/server\/prisma\/migrations\/\*\*\/\*\.sql\s+text\s+eol=lf$/m,
    '.gitattributes must enforce LF on Prisma migration SQL files so Windows upgrades match Linux checksums and pg_get_functiondef matching',
  );
  assert.match(
    buildScript,
    /migration\.sql[\s\S]{0,400}\\r\\n/i,
    'build-windows.ps1 must normalize migration.sql line endings to LF when assembling the Windows portable package',
  );
});
