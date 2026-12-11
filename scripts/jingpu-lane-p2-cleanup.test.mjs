// P2 精铺细节债收口测试（RED → GREEN）：
// 1. 移除废弃的 content/ozon-premium-bridge.js（含 manifest 摘除 + 包校验防回流）；
// 2. shared/ozon/direct-ozon-client.js 属性 ownership 改读 Ozon 真实 is_aspect 值（is_aspect ? 'SKU' : 'PRODUCT'）；
// 3. 颜色词表归一到 shared/ozon/color-lexicon.js 单一真源（attribute-prefill / copy-ai / variant-spec 对齐）。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import { parseVariantSpecs, planPrefill } from '../extensions/ss-erp/shared/ozon/attribute-prefill.js';
import * as colorLexicon from '../extensions/ss-erp/shared/ozon/color-lexicon.js';
import { stripSingleColorWordsRu } from '../extensions/ss-erp/lanes/jingpu/copy-ai.js';

test('P2-1: content/ozon-premium-bridge.js is removed from disk, manifest.json, and blocked by verify-extension-package.mjs', () => {
  assert.equal(
    fs.existsSync('extensions/ss-erp/content/ozon-premium-bridge.js'),
    false,
    'deprecated ozon-premium-bridge.js must be deleted',
  );
  const manifest = JSON.parse(fs.readFileSync('extensions/ss-erp/manifest.json', 'utf8'));
  const allJs = (manifest.content_scripts || []).flatMap((group) => group.js || []);
  assert.equal(
    allJs.includes('content/ozon-premium-bridge.js'),
    false,
    'manifest.json must not inject content/ozon-premium-bridge.js',
  );
  const verifier = fs.readFileSync('scripts/verify-extension-package.mjs', 'utf8');
  assert.ok(
    verifier.includes("'content/ozon-premium-bridge.js'"),
    'verify-extension-package.mjs must block ozon-premium-bridge.js regression',
  );
});

test('P2-2: direct-ozon-client derives ownership from Ozon is_aspect instead of hardcoding SKU', async () => {
  const store = {};
  const context = {
    console,
    Date,
    Number,
    String,
    Boolean,
    Array,
    Object,
    Set,
    Map,
    Math,
    JSON,
    Promise,
    URL,
    Error,
    AbortController,
    setTimeout,
    clearTimeout,
    chrome: {
      storage: {
        local: {
          get: async () => ({
            'ss-erp:ozon:direct-credentials:v1': { clientId: '12345', apiKey: 'test-key' },
          }),
          set: async () => {},
        },
        session: {
          get: async (k) => (k in store ? { [k]: store[k] } : {}),
          set: async (obj) => Object.assign(store, obj),
        },
      },
    },
    fetch: async () => ({
      ok: true,
      status: 200,
      text: async () => JSON.stringify({
        result: [
          { id: 10096, name: '商品颜色', is_required: true, dictionary_id: 61576, type: 'String', is_collection: true, is_aspect: true },
          { id: 4295, name: '俄罗斯尺码', is_required: true, dictionary_id: 95, type: 'String', is_collection: false, is_aspect: true },
          { id: 31, name: '品牌', is_required: true, dictionary_id: 50600502, type: 'String', is_collection: false, is_aspect: false },
          { id: 8229, name: '类型', is_required: true, dictionary_id: 91565, type: 'String', is_collection: false, is_aspect: false },
          { id: 8292, name: '合并至一张卡片', is_required: false, dictionary_id: 0, type: 'String', is_collection: false, is_aspect: false },
        ],
      }),
    }),
  };
  context.globalThis = context;
  vm.createContext(context);
  vm.runInContext(fs.readFileSync('extensions/ss-erp/shared/ozon/direct-ozon-client.js', 'utf8'), context);

  const client = context.SSERP_DIRECT_OZON;
  const reply = await client.readCategoryAttributes(200000933, 93182, { bypassCache: true });
  const byId = new Map(reply.fields.map((f) => [f.attributeId, f]));

  assert.equal(byId.get(10096)?.ownership, 'SKU', 'is_aspect:true color attribute must be SKU owned');
  assert.equal(byId.get(10096)?.isAspect, true);
  assert.equal(byId.get(4295)?.ownership, 'SKU', 'is_aspect:true size attribute must be SKU owned');
  assert.equal(byId.get(31)?.ownership, 'PRODUCT', 'is_aspect:false brand attribute must be PRODUCT owned');
  assert.equal(byId.get(8229)?.ownership, 'PRODUCT', 'is_aspect:false type attribute must be PRODUCT owned');
  assert.equal(byId.get(8292)?.ownership, 'PRODUCT', 'is_aspect:false merge attribute must be PRODUCT owned');
});

test('P2-3: color lexicon is the single source of truth shared by attribute-prefill, copy-ai, and variant-spec', () => {
  const prefillSrc = fs.readFileSync('extensions/ss-erp/shared/ozon/attribute-prefill.js', 'utf8');
  const copyAiSrc = fs.readFileSync('extensions/ss-erp/lanes/jingpu/copy-ai.js', 'utf8');

  assert.doesNotMatch(prefillSrc, /const COLOR_MAP\s*=/u, 'attribute-prefill.js must not duplicate COLOR_MAP');
  assert.match(prefillSrc, /from ['"]\.\/color-lexicon\.js['"]/u, 'attribute-prefill.js must import color-lexicon.js');
  assert.doesNotMatch(copyAiSrc, /const SINGLE_COLOR_RU\s*=/u, 'copy-ai.js must not duplicate SINGLE_COLOR_RU');
  assert.match(copyAiSrc, /from ['"]\.\.\/\.\.\/shared\/ozon\/color-lexicon\.js['"]/u, 'copy-ai.js must import color-lexicon.js');

  // Verify shared exports & exact compatibility
  assert.equal(typeof colorLexicon.matchColorEntries, 'function');
  assert.equal(typeof colorLexicon.stripSingleColorWordsRu, 'function');
  assert.ok(colorLexicon.CHINESE_COLOR_VALUE_RU && typeof colorLexicon.CHINESE_COLOR_VALUE_RU === 'object');

  assert.deepEqual(colorLexicon.colorsFromText('深灰色 藏青色 黑色'), ['темно-серый', 'темно-синий', 'черный']);
  assert.equal(
    stripSingleColorWordsRu('Платье женское летнее, черный, оверсайз'),
    'Платье женское летнее, оверсайз',
  );

  // Verify attribute-prefill parseVariantSpecs and planPrefill preserve ZH_HANS aliases
  const parsed = parseVariantSpecs([{ label: '粉色 / M' }, { label: '深蓝色 / L' }]);
  assert.deepEqual(parsed.colors, ['розовый', 'темно-синий']);
  assert.deepEqual(parsed.colorsQueries[0], ['粉红色', '粉色', '浅粉色']);
  const prefill = planPrefill(
    { title: '法式连衣裙 粉色', skus: [{ key: '1', label: '粉色 / S' }] },
    [{ attributeId: 10096, name: '商品颜色', required: true, dictionaryId: 61576, ownership: 'SKU' }],
  );
  const colorRow = prefill.find((row) => row.attributeId === 10096);
  assert.ok(colorRow);
  assert.deepEqual(colorRow.queries, ['粉红色', '粉色', '浅粉色']);

  // Verify variant-spec.js Chinese color table stays a consistent subset of color-lexicon.js
  const vsCtx = { globalThis: {} };
  vm.createContext(vsCtx);
  vm.runInContext(fs.readFileSync('extensions/ss-erp/shared/ozon/variant-spec.js', 'utf8'), vsCtx);
  const variantSpec = vsCtx.SS_ERP_OZON_VARIANT_SPEC || vsCtx.globalThis.SS_ERP_OZON_VARIANT_SPEC;
  assert.ok(variantSpec, 'variant-spec should expose global helper');
  for (const [zh, ru] of Object.entries({
    '卡其': 'хаки',
    '浅天蓝': 'светло-голубой',
    '天蓝': 'голубой',
    '藏青': 'темно-синий',
    '浅米色': 'светло-бежевый',
    '咖啡色': 'коричневый',
    '黑': 'черный',
    '白': 'белый',
  })) {
    assert.equal(colorLexicon.CHINESE_COLOR_VALUE_RU[zh], ru, `color-lexicon missing ${zh} -> ${ru}`);
    const sanitized = variantSpec.sanitizeOzonVariantAttrs({ attrs: { '颜色': zh } });
    assert.equal(sanitized?.attrs?.['Цвет'], ru, `variant-spec mismatch on ${zh}`);
  }
});
