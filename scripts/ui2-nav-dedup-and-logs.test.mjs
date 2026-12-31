import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import test from 'node:test';
import ts from 'typescript';

const repoRoot = process.cwd();
const read = (rel) => fs.readFileSync(path.join(repoRoot, rel), 'utf8');

function loadTs(rel, injected = {}) {
  const src = read(rel);
  const compiled = ts.transpileModule(src, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  const sandbox = {
    exports: {},
    module: { exports: {} },
    require(specifier) {
      if (Object.prototype.hasOwnProperty.call(injected, specifier)) return injected[specifier];
      throw new Error(`Unexpected require: ${specifier}`);
    },
  };
  vm.runInNewContext(compiled, sandbox, { filename: rel });
  return Object.keys(sandbox.module.exports).length ? sandbox.module.exports : sandbox.exports;
}

test('UI-2a: Wildberries opens its workspace and unenabled platforms remain grouped', () => {
  const sidebar = read('apps/web/src/components/layout/sidebar.tsx');
  assert.match(sidebar, /href:\s*'\/shops\/yandex'[^}]*collapsibleGroup:/u);
  assert.match(sidebar, /href:\s*'\/shops\/kaspi'[^}]*collapsibleGroup:/u);
  assert.match(sidebar, /href:\s*'\/wildberries\/products'[^}]*extraPaths:[^}]*'\/shops\/wildberries'/u);
  assert.match(sidebar, /href:\s*'\/download'/u);
});

test('UI-2b: jingpu-listed items in /collect/source show green listed badge with zero false-alarm warn badges', () => {
  const types = loadTs('apps/web/src/components/collect-source/source-collect-types.ts');
  const helpers = loadTs('apps/web/src/components/collect-source/source-collect-helpers.ts', {
    '@/lib/source-listing-readiness': {
      evaluateSourceListingReadiness: () => ({
        status: 'blocked',
        missingFields: ['Ozon 类目/type', '包装尺寸', '俄文标题/描述'],
        blockers: ['Ozon 类目/type'],
        warnings: ['图片待水印/改图'],
      }),
      sourceListingStatusLabel: (s) => (s === 'ready' ? '可上架' : '阻断'),
    },
    'shared/source-standard-attributes': {
      normalizeSourceStandardAttributes: () => ({
        brand: { value: '', isBrandless: false },
        gender: { value: '' },
        seasons: [],
        packageWeightG: null,
        packageDimensionsMm: null,
      }),
    },
    './source-collect-types': types,
  });

  assert.equal(typeof helpers.sourceDirectListingInfo, 'function', 'should export sourceDirectListingInfo');

  const jingpuListedItem = {
    id: 'sg-1',
    title: '冬季保暖防风手套',
    sourcePlatform: '1688',
    purchasePrice: '18.50',
    images: ['https://cdn.example.com/glove.jpg'],
    metadata: {
      directListing: {
        shopId: 'shop-1',
        itemCount: 3,
        syncedAt: '2026-12-12T10:00:00.000Z',
        items: [
          { offerId: 'JP-GLOVE-01', productId: '7343001', price: '129', currency: 'CNY' },
        ],
      },
    },
  };

  const info = helpers.sourceDirectListingInfo(jingpuListedItem);
  assert.equal(info.listed, true);
  assert.equal(info.itemCount, 3);
  assert.equal(info.firstOfferId, 'JP-GLOVE-01');

  const badges = helpers.sourceReadinessBadges(jingpuListedItem);
  assert.ok(badges.some((b) => b.label.includes('精铺已上架') && b.tone === 'ok'), 'should show green 精铺已上架 badge');
  assert.equal(badges.filter((b) => b.tone === 'warn').length, 0, 'jingpu-listed item must have zero false-alarm warn badges');

  const row = read('apps/web/src/components/collect-source/source-product-row.tsx');
  assert.match(row, /sourceDirectListingInfo/u);

  const sourcePage = read('apps/web/src/app/(dashboard)/collect/source/page.tsx');
  const supplyPage = read('apps/web/src/app/(dashboard)/supply/goods/page.tsx');
  assert.match(sourcePage, /href="\/supply\/goods"/u);
  assert.match(supplyPage, /href="\/collect\/source"/u);
});

test('UI-2c: /listing-logs unifies SKU collect/clone, jingpu direct listing, and catalog distribution logs', () => {
  const logsPage = read('apps/web/src/app/(dashboard)/listing-logs/page.tsx');
  assert.match(logsPage, /精铺直连上架/u);
  assert.match(logsPage, /精选货盘铺货/u);
  assert.match(logsPage, /\/api\/supply/u);
  assert.match(logsPage, /\/api\/catalog\/my-listings/u);
});

test('UI-2d: /admin/integrations puts service connection status first and compacts extension link into footer strip', () => {
  const integrations = read('apps/web/src/app/(dashboard)/admin/integrations/page.tsx');
  const statusIdx = integrations.indexOf('服务接入状态');
  const extIdx = integrations.indexOf('<ExtensionReleaseCard');
  assert.ok(statusIdx > 0 && extIdx > statusIdx, '服务接入状态 card must render above the compact extension strip');
  assert.doesNotMatch(integrations, /下载云端包/u);
});

test('UI-2e: /image-processing clarifies daily watermark/resize workflow vs API-gated AI image tab', () => {
  const imgPage = read('apps/web/src/app/(dashboard)/image-processing/page.tsx');
  assert.match(imgPage, /需配置 API/u);
});
