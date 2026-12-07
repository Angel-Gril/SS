#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const LOCAL_STEPS = [
  {
    name: 'preflight child-process exit contract',
    command: 'node',
    args: ['--experimental-vm-modules', '--test', 'scripts/preflight-process-exit.test.mjs'],
  },
  {
    name: 'QA-04 original evidence aggregation contract',
    command: 'node',
    args: ['--test', 'scripts/qa04-final-acceptance.test.mjs'],
  },
  {
    name: 'change-scoped validation and immutable suite reuse contracts',
    command: 'node',
    args: ['--test', 'scripts/change-validation-plan.test.mjs', 'scripts/change-validation-runner.test.mjs',
      'scripts/change-validation.test.mjs', 'scripts/qa04-suite-source-bridge.test.mjs',
      'scripts/qa04-suite-current-runtime.test.mjs', 'scripts/qa04-suite-target-ui.test.mjs',
      'scripts/qa04-suite-target-ui-readback.test.mjs'],
  },
  {
    name: 'server typecheck',
    command: 'pnpm',
    args: ['--filter', 'server', 'typecheck'],
  },
  {
    name: 'web typecheck',
    command: 'pnpm',
    args: ['--filter', 'web', 'typecheck'],
  },
  {
    name: 'Web deployment domain config contract',
    command: 'node',
    args: ['scripts/web-deployment-domain-config.test.mjs'],
  },
  {
    name: 'Aliyun SMS configuration contract',
    command: 'node',
    args: ['scripts/aliyun-sms-config.test.mjs'],
  },
  {
    name: 'VPS origin-mode deployment contract',
    command: 'node',
    args: ['scripts/vps-origin-mode-contract.test.mjs'],
  },
  {
    name: 'local Docker Compose network security contract',
    command: 'node',
    args: ['--test', 'scripts/local-compose-network-security.test.mjs'],
  },
  {
    name: 'Redis runtime diagnostic contract',
    command: 'node',
    args: ['--test', 'scripts/diagnose-redis-runtime.test.mjs'],
  },
  {
    name: 'extension package versioning and deployment contract',
    command: 'node',
    args: ['scripts/extension-package-auto-bump.test.mjs'],
  },
  {
    name: 'extension live worker identity contract',
    command: 'node',
    args: [
      '--test',
      'scripts/extension-active-worker-attestation.test.mjs',
    ],
  },
  {
    name: 'managed extension install diagnostics contract',
    command: 'node',
    args: ['--test', 'scripts/extension-managed-install-diagnostics.test.mjs'],
  },
  {
    name: 'extension CDP launcher argument contract',
    command: 'node',
    args: ['--test', 'scripts/launch-extension-cdp.test.mjs'],
  },
  {
    name: 'Web auth security settings contract',
    command: 'node',
    args: ['scripts/web-auth-security-settings.test.mjs'],
  },
  {
    name: 'typed smoke account token contract',
    command: 'node',
    args: ['--test', 'scripts/create-smoke-token-contract.test.mjs'],
  },
  {
    name: 'Web auth human challenge UI contract',
    command: 'node',
    args: ['scripts/web-auth-human-challenge-ui.test.mjs'],
  },
  {
    name: 'Web auth Turnstile UI contract',
    command: 'node',
    args: ['scripts/web-auth-turnstile-ui.test.mjs'],
  },
  {
    name: 'Web admin runtime settings UI contract',
    command: 'node',
    args: ['scripts/web-admin-runtime-settings-ui.test.mjs'],
  },
  {
    name: 'Web Next dist directory isolation contract',
    command: 'node',
    args: ['scripts/web-next-dist-dir.test.mjs'],
  },
  {
    name: 'Web Ozon video probe surface contract',
    command: 'node',
    args: ['scripts/web-ozon-video-probe-routing.test.mjs'],
  },
  {
    name: 'Ozon source listing sandbox contract',
    command: 'node',
    args: ['--test', 'scripts/ozon-source-listing-sandbox-contract.test.mjs'],
  },
  {
    name: 'extension Ozon list performance runtime contract',
    command: 'node',
    args: ['--test', 'scripts/extension-ozon-list-performance-runtime.test.mjs',
      'scripts/extension-ozon-list-interactions.test.mjs', 'scripts/extension-ozon-detail-capture-entry.test.mjs',
      'scripts/extension-config-store-lifecycle.test.mjs', 'scripts/extension-commission-host-permissions.test.mjs',
      'scripts/extension-commission-sync.test.mjs'],
  },
  {
    name: 'extension Seller origin access contract',
    command: 'node',
    args: ['scripts/extension-seller-origin-access.test.mjs'],
  },
  {
    name: 'Web extension device pairing contract',
    command: 'node',
    args: ['--test', 'scripts/web-extension-device-pairing.test.mjs'],
  },
  {
    name: 'AI media provider foundation contract',
    command: 'node',
    args: ['scripts/ai-media-provider-contract.test.mjs'],
  },
  {
    name: 'AI category translation quota and fan-out guard',
    command: 'node',
    args: ['scripts/ai-category-translation-guard.test.mjs'],
  },
  {
    name: 'AI image capability candidate review contract',
    command: 'node',
    args: ['--test', 'scripts/ai-image-capability-candidate.test.mjs'],
  },
  {
    name: 'single-submit AI image sandbox contract',
    command: 'node',
    args: ['scripts/ai-image-single-submit-contract.test.mjs'],
  },
  {
    name: 'single-submit DashScope image translation sandbox contract',
    command: 'node',
    args: ['scripts/ai-image-translation-single-submit-contract.test.mjs'],
  },
  {
    name: 'single-submit AI image sandbox strict typecheck',
    command: 'pnpm',
    args: ['--filter', 'server', 'exec', 'tsc', '--noEmit', '-p', 'tsconfig.sandbox.json'],
  },
  {
    name: 'AI media evaluation policy contract',
    command: 'node',
    args: ['scripts/ai-media-evaluation-contract.test.mjs'],
  },
  {
    name: 'AI media model-planning evaluation contract',
    command: 'node',
    args: ['scripts/ai-media-model-planning-evaluation-contract.test.mjs'],
  },
  {
    name: 'AI provider dispatch deployment safety contract',
    command: 'node',
    args: ['scripts/ai-provider-dispatch-deploy-safety.test.mjs'],
  },
  {
    name: 'AI media dark deployment contract',
    command: 'node',
    args: ['scripts/ai-media-dark-deploy.test.mjs'],
  },
  {
    name: 'AI media hosted pilot deployment contract',
    command: 'node',
    args: ['--test', 'scripts/ai-media-pilot-policy.test.mjs', 'scripts/deploy-pilot.test.mjs'],
  },
  {
    name: 'REL-04 dark canary contract',
    command: 'node',
    args: ['--test', 'scripts/rel04-dark-canary.test.mjs'],
  },
  {
    name: 'dark maintenance deployment evidence contract',
    command: 'node',
    args: ['--import', './apps/server/node_modules/tsx/dist/loader.mjs', '--test', 'scripts/dark-maintenance-deployment.test.mjs'],
  },
  {
    name: 'full VPS verification evidence contract',
    command: 'node',
    args: ['--test', 'scripts/vps-verification-evidence.test.mjs'],
  },
  {
    name: 'extension website publication gate contract',
    command: 'node',
    args: ['--test', 'scripts/extension-website-publication-gate.test.mjs'],
  },
  {
    name: 'REL-04 VPS extension release contract',
    command: 'node',
    args: ['--test', 'scripts/verify-vps-extension-release.test.mjs'],
  },
  {
    name: 'deployment backup attestation contract',
    command: 'node',
    args: [
      '--test',
      'scripts/deploy-backup-attestation.test.mjs',
      'scripts/backup-operations-contract.test.mjs',
      'scripts/prune-backup-retention.test.mjs',
    ],
  },
  {
    name: 'deployment Git-bound build input contract',
    command: 'node',
    args: ['--test', 'scripts/deploy-build-inputs.test.mjs'],
  },
  {
    name: 'extension target-pricing and popup entry contracts',
    command: 'node',
    args: ['--test', 'scripts/extension-precision-popup-entry.test.mjs', 'scripts/extension-target-pricing.test.mjs',
      'scripts/extension-product-analysis-transport.test.mjs', 'scripts/extension-precision-workflow-recovery.test.mjs'],
  },
  {
    name: 'donor native marketplace capture contracts', command: 'node',
    args: ['--test', 'scripts/extension-donor-marketplace-normalizer.test.mjs'],
  },
  {
    name: 'deployment environment snapshot contract',
    command: 'node',
    args: ['--test', 'scripts/deploy-environment.test.mjs'],
  },
  {
    name: 'deployment source permission contract',
    command: 'node',
    args: ['--test', 'scripts/deploy-source-permissions.test.mjs'],
  },
  {
    name: 'AI media suite post-migration DB guard contract',
    command: 'node',
    args: ['scripts/ai-media-suite-post-migration-guard.test.mjs'],
  },
  {
    name: 'AI media suite frozen profile migration contract',
    command: 'node',
    args: ['scripts/ai-media-suite-frozen-profile-migration.test.mjs'],
  },
  {
    name: 'admin AI cost reconciliation contract',
    command: 'node',
    args: ['scripts/web-admin-ai-cost-reconciliation.test.mjs'],
  },
  {
    name: 'admin AI Provider-result reconciliation contract',
    command: 'node',
    args: ['scripts/web-ai-provider-reconciliation.test.mjs'],
  },
  {
    name: 'Web JSON request deadline and session recovery contracts',
    command: 'node',
    args: [
      '--test',
      'scripts/web-api-request-deadline.test.mjs',
      'scripts/web-api-base.test.mjs',
      'scripts/auth-cookie-smoke-contract.test.mjs',
      'scripts/web-dashboard-session.test.mjs',
      'scripts/web-api-503-response.test.mjs',
    ],
  },
  {
    name: 'Web system dialogs and current UI owner contracts',
    command: 'node',
    args: [
      '--test',
      'scripts/web-system-dialogs.test.mjs',
      'scripts/web-system-dialog-state.test.mjs',
      'scripts/web-dashboard-extension-entry.test.mjs',
      'scripts/web-admin-ai-prompt-settings-integration.test.mjs',
      'scripts/web-order-label-print-history.test.mjs',
      'scripts/web-source-collect-routing.test.mjs',
    ],
  },
  {
    name: 'Web AI media edit workbench contract',
    command: 'node',
    args: ['scripts/web-ai-media-edit-workbench.test.mjs'],
  },
  {
    name: 'Web AI media behavior contract',
    command: 'node',
    args: ['scripts/web-ai-media-behavior.test.mjs'],
  },
  {
    name: 'Web AI media application ledger contract',
    command: 'node',
    args: ['scripts/web-ai-media-application-ledger.test.mjs'],
  },
  {
    name: 'Web AI media plan slot editor contract',
    command: 'node',
    args: ['scripts/web-ai-media-plan-slot-editor.test.mjs'],
  },
  {
    name: 'Web AI media listing-draft application contract',
    command: 'node',
    args: ['scripts/web-ai-media-listing-draft-application.test.mjs'],
  },
  {
    name: 'Web AI media recovery contract',
    command: 'node',
    args: ['scripts/web-ai-media-recovery.test.mjs'],
  },
  {
    name: 'source marketplace network contract',
    command: 'node',
    args: ['scripts/source-marketplace-contract.test.mjs'],
  },
  {
    name: 'extension source network lifecycle contract',
    command: 'node',
    args: ['scripts/extension-source-network-capture.test.mjs'],
  },
  {
    name: 'extension retired media surface and costing panel contract',
    command: 'node',
    args: ['--test', 'scripts/extension-legacy-media-surface-retirement.test.mjs', 'scripts/extension-source-costing-panel.test.mjs',
      'scripts/extension-category-response-bounds.test.mjs', 'scripts/extension-donor-editor-wheel.test.mjs',
      'scripts/extension-image-translation-price.test.mjs'],
  },
  {
    name: 'extension jingpu lane boundary and P6 cleanup contracts',
    command: 'node',
    args: ['--test', 'scripts/jingpu-lane-boundary.test.mjs', 'scripts/jingpu-lane-p6a.test.mjs', 'scripts/jingpu-lane-p6b.test.mjs', 'scripts/jingpu-lane-upload-queue.test.mjs'],
  },
  {
    name: 'extension donor workbench package verifier contract',
    command: 'node',
    args: ['scripts/extension-donor-workbench-package-verifier.test.mjs'],
  },
  {
    name: 'extension hosted AI image transport contract',
    command: 'node',
    args: ['scripts/extension-hosted-ai-image-transport.test.mjs'],
  },
  {
    name: 'extension device credential manager contract',
    command: 'node',
    args: ['--test', 'scripts/extension-device-credential-manager.test.mjs'],
  },
  {
    name: 'extension BYOK image input inspector contract',
    command: 'node',
    args: ['scripts/extension-byok-image-input-inspector.test.mjs'],
  },
  {
    name: 'extension BYOK binary ingest transport contract',
    command: 'node',
    args: ['scripts/extension-byok-ingest-transport.test.mjs'],
  },
  {
    name: 'extension ERP source launch, bridge and session contracts',
    command: 'node',
    args: ['--test', 'scripts/extension-erp-source-image-launch.test.mjs',
      'scripts/extension-erp-source-bridge.test.mjs', 'scripts/extension-erp-source-session.test.mjs'],
  },
  {
    name: 'Web ERP source image launch contract',
    command: 'node',
    args: ['--test', 'scripts/web-extension-erp-source-launch.test.mjs'],
  },
  {
    name: 'extension AI image workbench documentation contract',
    command: 'node',
    args: ['scripts/extension-ai-image-workbench-docs.test.mjs'],
  },
  {
    name: 'extension BYOK workbench package verifier contract',
    command: 'node',
    args: ['scripts/extension-byok-workbench-package-verifier.test.mjs'],
  },
  {
    name: 'extension runtime message authorization contract',
    command: 'node',
    args: ['scripts/extension-runtime-message-authorization.test.mjs'],
  },
  {
    name: 'extension local ERP pages only in development builds',
    command: 'node',
    args: ['--test', 'scripts/extension-local-origin-gate.test.mjs'],
  },
  {
    name: 'AI image settings UI contract',
    command: 'node',
    args: ['scripts/ai-image-settings-ui.test.mjs'],
  },
  {
    name: 'extension media editor runtime behavior',
    command: 'node',
    args: ['scripts/extension-media-editor-behavior.test.mjs'],
  },
  {
    name: 'server tests',
    command: 'pnpm',
    args: ['--filter', 'server', 'test'],
  },
  {
    name: 'extension static verification',
    command: 'pnpm',
    args: ['verify:extension'],
  },
];

// One complete manifest is shared by the standalone entry and QA04's composition.
// It intentionally has no option for skipping a required check.
export function preflightSteps({
  build = false, remote = false, remoteCore = false, remoteOss = false, env = process.env,
} = {}) {
  const steps = [...LOCAL_STEPS];
  if (build) {
    steps.push(
      {
        name: 'server build',
        command: 'pnpm',
        args: ['--filter', 'server', 'build'],
      },
      {
        name: 'web build',
        command: 'pnpm',
        args: ['--filter', 'web', 'build'],
      },
    );
  }

  if (remote || remoteCore || remoteOss) {
    steps.push({
      name: 'remote public smoke',
      command: 'pnpm',
      args: ['smoke:remote'],
    });
  }

  if (remoteCore) {
    const remoteCoreEnv = {
      SMOKE_EXPECT_RUNTIME: 'any',
      SMOKE_EXPECT_UPLOAD: 'false',
      SMOKE_EXPECT_OSS: 'false',
    };
    if (!env.SMOKE_USER_TOKEN && !env.SMOKE_USER_COOKIE) {
      remoteCoreEnv.SMOKE_CREATE_TEMP_USER = 'true';
    }
    steps.push({
      name: 'remote authenticated core smoke',
      command: 'pnpm',
      args: ['smoke:remote'],
      env: remoteCoreEnv,
    });
  }

  if (remoteOss) {
    const remoteOssEnv = {
      SMOKE_EXPECT_UPLOAD: 'true',
      SMOKE_EXPECT_OSS: 'true',
      SMOKE_EXPECT_RUNTIME: undefined,
    };
    if (!env.SMOKE_USER_TOKEN && !env.SMOKE_USER_COOKIE) {
      remoteOssEnv.SMOKE_CREATE_TEMP_USER = 'true';
    }
    steps.push({
      name: 'remote R2/OSS upload smoke',
      command: 'pnpm',
      args: ['smoke:remote'],
      env: remoteOssEnv,
    });
  }

  const pnpmIds = {
    'server typecheck': 'server-typecheck',
    'web typecheck': 'web-typecheck',
    'single-submit AI image sandbox strict typecheck': 'sandbox-typecheck',
    'server tests': 'server-test',
    'extension static verification': 'extension-verify',
    'server build': 'server-build',
    'web build': 'web-build',
    'remote public smoke': 'remote-public',
    'remote authenticated core smoke': 'remote-core',
    'remote R2/OSS upload smoke': 'remote-oss',
  };
  const ids = new Set();
  return Object.freeze(steps.map(step => {
    const entry = step.args.find(arg => arg.startsWith('scripts/'));
    const id = step.command === 'node' ? entry?.slice('scripts/'.length).replace(/(?:\.test)?\.mjs$/u, '')
      : pnpmIds[step.name];
    if (!id || ids.has(id)) throw new Error(`Invalid or duplicate preflight step ID: ${step.name}`);
    ids.add(id);
    return Object.freeze({ id, ...step, args: Object.freeze([...step.args]),
      ...(step.env ? { env: Object.freeze({ ...step.env }) } : {}) });
  }));
}

function formatCommand(step) {
  return [step.command, ...step.args].join(' ');
}

function quoteWindowsArg(value) {
  if (/^[A-Za-z0-9_./:=@-]+$/.test(value)) return value;
  return `"${value.replace(/"/g, '\\"')}"`;
}

function resolveSpawn(step) {
  if (process.platform !== 'win32') {
    return { command: step.command, args: step.args };
  }

  const shellCommand = [step.command, ...step.args].map(quoteWindowsArg).join(' ');
  return {
    command: process.env.ComSpec || 'cmd.exe',
    args: ['/d', '/s', '/c', shellCommand],
  };
}

function runStep(step) {
  return new Promise((resolve) => {
    const env = { ...process.env };
    for (const [key, value] of Object.entries(step.env || {})) {
      if (value === undefined) delete env[key];
      else env[key] = value;
    }

    console.log(`\n=== ${step.name} ===`);
    console.log(`$ ${formatCommand(step)}`);
    const spawnSpec = resolveSpawn(step);
    const child = spawn(spawnSpec.command, spawnSpec.args, {
      env,
      stdio: 'inherit',
    });
    child.on('close', (code, signal) => resolve(signal ? 1 : (code ?? 1)));
    child.on('error', (error) => {
      console.error(`[preflight] failed to start ${step.name}: ${error.message}`);
      resolve(1);
    });
  });
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const args = new Set(process.argv.slice(2));
  const steps = preflightSteps({
    build: args.has('--build') || args.has('--all'),
    remote: args.has('--remote'),
    remoteCore: args.has('--remote-core') || args.has('--all'),
    remoteOss: args.has('--remote-oss') || args.has('--all'),
  });
  console.log('SS ERP preflight');
  console.log(`Options: ${process.argv.slice(2).join(' ') || '(default local checks)'}`);

  for (const step of steps) {
    const code = await runStep(step);
    if (code !== 0) {
      console.error(`\n[preflight] FAILED: ${step.name} exited with ${code}`);
      process.exit(code);
    }
  }

  console.log('\n[preflight] all selected checks passed');
}
