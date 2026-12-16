import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const repoRoot = fileURLToPath(new URL('..', import.meta.url));
const read = (rel) => fs.readFileSync(path.join(repoRoot, rel), 'utf8');

test('M13-EXT-1: category-keywords.js parses all_queries/v2, autocomplete, and Top-5 RU titles cleanly', async () => {
  const modPath = path.join(repoRoot, 'extensions/ss-erp/shared/ozon/category-keywords.js');
  assert.equal(fs.existsSync(modPath), true, 'shared/ozon/category-keywords.js must exist');
  const mod = await import('file://' + modPath.replace(/\\/g, '/'));

  const q1 = mod.parseAllQueriesResponse({
    items: [
      { query: 'бесшовный бюстгальтер', count: 14500 },
      { query: 'бюстгальтер без косточек', count: 9800 },
      { query: 'распродажа 1688', count: 500 },
    ],
  });
  assert.deepEqual(q1.map((x) => x.keyword), ['бесшовный бюстгальтер', 'бюстгальтер без косточек']);

  const q2 = mod.parseAutocompleteResponse({
    items: [
      { text: 'бюстгальтер женский мягкий' },
      { title: 'топ бюстгальтер на каждый день' },
    ],
  });
  assert.ok(q2.some((x) => x.keyword === 'бюстгальтер женский мягкий'));

  const q3 = mod.extractKeywordsFromTitlesRu([
    'Бюстгальтер женский бесшовный мягкий',
    'Бюстгальтер бесшовный без косточек женский',
    'Женский бесшовный бюстгальтер для дома',
  ]);
  assert.ok(q3.length >= 2);

  const merged = mod.mergeKeywordCandidates([q1, q2, q3.map((k) => ({ keyword: k, source: 'bestseller-titles' }))], 20);
  assert.equal(merged[0].keyword, 'бесшовный бюстгальтер');
});

test('M13-EXT-2: runtime-message-policy allows ss-erp:direct-category-keywords strictly for lanes/jingpu/workbench.html and blocks content scripts', () => {
  const ctx = vm.createContext({ URL, Set, Map });
  vm.runInContext(read('extensions/ss-erp/shared/message-security/runtime-message-policy.js'), ctx);
  vm.runInContext(read('extensions/ss-erp/shared/message-security/runtime-message-authorization.js'), ctx);
  const policy = ctx.SS_ERP_RUNTIME_MESSAGE_POLICY;
  const runtimeId = 'lcfdojipalddoddjbmhimhojkamdagag';
  const origin = `chrome-extension://${runtimeId}`;

  assert.equal(
    policy.isAllowedRuntimeMessageSender('ss-erp:direct-category-keywords', {
      id: runtimeId,
      url: `${origin}/lanes/jingpu/workbench.html`,
      origin,
      frameId: 5,
      documentId: 'doc-1',
      tab: { id: 7, url: 'https://detail.1688.com/offer/123.html' },
    }, runtimeId),
    true,
    'workbench iframe must be authorized for ss-erp:direct-category-keywords',
  );
  assert.equal(
    policy.isAllowedRuntimeMessageSender('ss-erp:direct-category-keywords', {
      id: runtimeId,
      url: 'https://detail.1688.com/offer/123.html',
      origin: 'https://detail.1688.com',
      frameId: 0,
      documentId: 'doc-2',
      tab: { id: 7, url: 'https://detail.1688.com/offer/123.html' },
    }, runtimeId),
    false,
    'content scripts must be denied ss-erp:direct-category-keywords',
  );
});

test('M13-EXT-3: service-worker implements 3-tier fallback for ss-erp:direct-category-keywords, and copy-ai/title-ai inject realKeywords & emit review notes', () => {
  const sw = read('extensions/ss-erp/background/service-worker.js');
  assert.match(sw, /ss-erp:direct-category-keywords/u);
  assert.match(sw, /what_to_sell\/all_queries\/v2/u);
  assert.match(sw, /category-keywords/u);

  const copyAi = read('extensions/ss-erp/lanes/jingpu/copy-ai.js');
  assert.match(copyAi, /direct-category-keywords|realKeywords/u);
  assert.match(copyAi, /真实热搜词/u);

  const titleAi = read('extensions/ss-erp/shared/ozon/title-ai.js');
  assert.match(titleAi, /realKeywords/u);
});
