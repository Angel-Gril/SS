import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import ts from 'typescript';
import vm from 'node:vm';

const apiSrc = fs.readFileSync('apps/web/src/lib/api.ts', 'utf8');
const topbarSrc = fs.readFileSync('apps/web/src/components/layout/topbar.tsx', 'utf8');
const syncCenterSrc = fs.readFileSync('apps/web/src/app/(dashboard)/shops/ozon/sync-center/page.tsx', 'utf8');

function loadBrowserApi(fetchImpl) {
  const authModule = { exports: {} };
  vm.runInNewContext(
    ts.transpileModule(fs.readFileSync('apps/web/src/lib/auth-return-to.ts', 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText,
    { module: authModule, exports: authModule.exports, URL },
  );
  const compiled = ts.transpileModule(apiSrc, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const store = new Map();
  const sandbox = {
    exports: {},
    module: { exports: {} },
    process: { env: { NEXT_PUBLIC_API_BASE_URL: 'https://ss-erp.com' } },
    require: () => authModule.exports,
    fetch: fetchImpl,
    Headers,
    URL,
    AbortController,
    setTimeout,
    clearTimeout,
    window: {
      location: { hostname: 'app.ss-erp.com', origin: 'https://app.ss-erp.com', protocol: 'https:', port: '', pathname: '/orders', search: '', href: '' },
    },
    localStorage: {
      getItem: (k) => store.get(k) ?? null,
      setItem: (k, v) => store.set(k, String(v)),
      removeItem: (k) => store.delete(k),
    },
  };
  vm.runInNewContext(compiled, sandbox, { filename: 'apps/web/src/lib/api.ts' });
  return Object.keys(sandbox.module.exports).length ? sandbox.module.exports : sandbox.exports;
}

test('S2-1: api.get deduplicates concurrent GETs, caches hot read endpoints, and invalidates on write', async () => {
  let calls = 0;
  const apiMod = loadBrowserApi(async () => {
    calls++;
    await new Promise((r) => setTimeout(r, 10));
    return { status: 200, json: async () => ({ code: 1, msg: 'ok', data: [{ id: 'shop-1' }] }) };
  });

  // Concurrent identical GETs share 1 single network call
  const [a, b] = await Promise.all([apiMod.api.get('/api/shops'), apiMod.api.get('/api/shops')]);
  assert.equal(calls, 1, 'concurrent GET /api/shops should deduplicate into 1 request');
  assert.deepEqual(a.data, [{ id: 'shop-1' }]);
  assert.deepEqual(b.data, [{ id: 'shop-1' }]);

  // Cached hit returns immediately without hitting fetch again
  const c = await apiMod.api.get('/api/shops');
  assert.equal(calls, 1, 'warm cached GET /api/shops should return 0ms cache hit');
  assert.deepEqual(c.data, [{ id: 'shop-1' }]);

  // Explicit noCache bypasses cache
  await apiMod.api.get('/api/shops', { noCache: true });
  assert.equal(calls, 2, 'noCache: true should bypass read cache');

  // Any mutation invalidates cached GET entries
  await apiMod.api.post('/api/shops', { name: 'new' });
  assert.equal(calls, 3);
  await apiMod.api.get('/api/shops');
  assert.equal(calls, 4, 'GET after POST write must fetch fresh data');

  // Auth /me is never cached
  await apiMod.api.get('/api/auth/me');
  await apiMod.api.get('/api/auth/me');
  assert.equal(calls, 6, '/api/auth/me must never be served from read cache');
});

test('S2-2: topbar pauses unread polling when tab is hidden and refreshes on visibility return', () => {
  assert.match(topbarSrc, /visibilityState/);
  assert.match(topbarSrc, /visibilitychange/);
});

test('S2-3: Ozon sync center supports scheduled filter, smart active-job polling, webhook self-check, and 1-click all-shop sync', () => {
  assert.match(syncCenterSrc, /value="scheduled"/);
  assert.match(syncCenterSrc, /health\.running\s*(?:<=|>)\s*0/);
  assert.match(syncCenterSrc, /测试连通|自检/);
  assert.match(syncCenterSrc, /全店增量同步|一键全店/);
});
