import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const repoRoot = process.cwd();
const read = (rel) => fs.readFileSync(path.join(repoRoot, rel), 'utf8');

test('Stage 4B-1: extension supports silent auto-created Ozon public tab, progress events, and Lotmi error wording', () => {
  const bg = read('extensions/ss-erp/background/collect-background.js');
  assert.match(bg, /async function getOzonPublicTab\s*\(\s*options\s*=\s*\{\}\s*\)/u);
  assert.match(bg, /chrome\.tabs\.create\(\{\s*url:\s*"https:\/\/www\.ozon\.ru\/",\s*active:\s*false\s*\}\)/u);
  assert.match(bg, /ss-erp:extension-progress/u);
  assert.match(bg, /requestId:\s*message\.requestId/u);
  assert.doesNotMatch(bg, /请确认已登录 seller\.ozon\.ru 并打开了卖家后台页面/u);
  assert.doesNotMatch(bg, /未获取到分析数据，请确认已登录 seller\.ozon\.ru"/u);
});

test('Stage 4B-2: Web /collect/batch is modularized (<650 lines) with batch lookup, dual pricing, variants, image remodel, and 3-way brand policy', () => {
  const helperPath = path.join(repoRoot, 'apps/web/src/components/collect-batch/batch-helpers.ts');
  const rowsPath = path.join(repoRoot, 'apps/web/src/components/collect-batch/batch-item-rows.tsx');
  assert.equal(fs.existsSync(helperPath), true, 'batch-helpers.ts must exist');
  assert.equal(fs.existsSync(rowsPath), true, 'batch-item-rows.tsx must exist');

  const pageSrc = read('apps/web/src/app/(dashboard)/collect/batch/page.tsx');
  const helperSrc = read('apps/web/src/components/collect-batch/batch-helpers.ts');
  const rowsSrc = read('apps/web/src/components/collect-batch/batch-item-rows.tsx');

  const pageLines = pageSrc.split(/\r?\n/).length;
  assert.ok(pageLines < 650, `collect/batch/page.tsx should be < 650 lines, got ${pageLines}`);

  assert.match(pageSrc, /\/api\/collect\/by-skus/u);
  assert.match(pageSrc, /\/api\/collect\/batch-price/u);
  assert.match(pageSrc, /brandMode/u);
  assert.match(pageSrc, /copySourceRichMedia/u);
  assert.match(pageSrc, /autoPublishAfterCollect/u);
  assert.match(helperSrc, /export function computeBatchPricePreview/u);
  assert.match(helperSrc, /export function sendToExtensionWithProgress/u);
  assert.match(helperSrc, /event\.data\.progress/u);
  assert.match(helperSrc, /ss-erp:collect-batch:prefs:v1/u);
  assert.match(rowsSrc, /variants/u);
  assert.match(rowsSrc, /onDeleteVariant/u);
  assert.match(rowsSrc, /onSaveImages/u);
});
