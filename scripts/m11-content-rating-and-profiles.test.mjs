import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const repoRoot = fileURLToPath(new URL('..', import.meta.url));
const read = (rel) => fs.readFileSync(path.join(repoRoot, rel), 'utf8');

test('M11-1: content-rating.js builds Ozon v0.3 rich content, v0.1 tc size chart, clean #hashtags (22232), and direct-lane/direct-publish do not truncate JSON attributes at 500 chars', async () => {
  const modPath = path.join(repoRoot, 'extensions/ss-erp/shared/ozon/content-rating.js');
  assert.equal(fs.existsSync(modPath), true, 'shared/ozon/content-rating.js must exist');
  const mod = await import('file://' + modPath.replace(/\\/g, '/'));

  const richJson = mod.buildOzonRichContentV03({
    description: 'Элегантный женский бюстгальтер без косточек.\nМягкая дышащая ткань для повседневного комфорта.',
    images: ['https://cdn.example.com/1.jpg', 'https://cdn.example.com/2.jpg'],
    videoUrl: 'https://cdn.example.com/demo.mp4',
  });
  const richParsed = JSON.parse(richJson);
  assert.equal(richParsed.version, 0.3);
  assert.ok(richParsed.content.some((b) => b.widgetName === 'raTextBlock'));
  assert.ok(richParsed.content.some((b) => b.widgetName === 'raShowcase' && b.type === 'roll' && b.blocks.length === 2));

  const chartJson = mod.buildOzonSizeChartJson({
    skus: [
      { key: 's1', label: '浅蓝 / S【80-95斤】' },
      { key: 's2', label: '浅蓝 / M【95-110斤】' },
      { key: 's3', label: '浅蓝 / L【110-125斤】' },
    ],
    rows: [
      { attributeId: 4295, skuKey: 's1', value: '42' },
      { attributeId: 4295, skuKey: 's2', value: '44' },
      { attributeId: 4295, skuKey: 's3', value: '46' },
    ],
  });
  const chartParsed = JSON.parse(chartJson);
  assert.equal(chartParsed.version, 0.1);
  assert.equal(chartParsed.content[0].widgetName, 'tc');
  assert.ok(chartParsed.content[0].body.length >= 2);

  const tags = mod.normalizeOzonSearchTags([
    '#женский бюстгальтер',
    'бесшовный топ',
    'распродажа скидка',
    '中文标签',
    'бесшовный топ',
    'очень длинный поисковый тег который превышает лимит символов',
  ]);
  assert.deepEqual(tags, ['женский бюстгальтер', 'бесшовный топ']);

  const directLanePath = path.join(repoRoot, 'extensions/ss-erp/shared/publish/direct-lane.js');
  const { planDirectItems } = await import('file://' + directLanePath.replace(/\\/g, '/'));
  const longRich = richJson + ' '.repeat(600);
  const plan = planDirectItems({
    offerBase: 'OFFER1',
    editor: {
      category: { categoryId: 200000933, typeId: 93080 },
      selectedSkuKeys: ['s1'],
      copy: { titleRu: 'Бюстгальтер женский', descriptionRu: 'Д'.repeat(700) },
      pricing: { items: [{ skuKey: 's1', price: 80, oldPrice: 120 }] },
      packaging: [{ skuKey: 's1', weightG: 200, widthMm: 200, heightMm: 40, depthMm: 250 }],
    },
    workspace: {
      fields: [
        { attributeId: 4191, name: 'Аннотация', required: false },
        { attributeId: 11254, name: 'Rich-контент JSON', required: false },
      ],
      values: [
        { attributeId: 4191, skuKey: null, value: 'Д'.repeat(700) },
        { attributeId: 11254, skuKey: null, value: longRich.trim() },
      ],
    },
    images: [{ scope: 'PRODUCT', url: 'https://cdn.example.com/1.jpg' }],
  });
  const descAttr = plan.items[0].attributes.find((a) => a.id === 4191);
  const richAttr = plan.items[0].attributes.find((a) => a.id === 11254);
  assert.equal(descAttr.values[0].value.length, 700, '4191 description must not be truncated at 500 chars');
  assert.ok(richAttr.values[0].value.length > 500, '11254 rich content JSON must not be truncated at 500 chars');

  const reviewSrc = read('extensions/ss-erp/lanes/jingpu/review.js');
  assert.match(reviewSrc, /MARKING_ATTR_IDS\s*=\s*new Set\(\[23536,\s*22232\]\)/u, '22232 is ТН ВЭД ЕАЭС marking code, while 23171 is #Хештеги');
  assert.equal(mod.OZON_SEARCH_TAGS_ATTR_ID, 23171, 'Ozon #Хештеги attribute id must be 23171');
  assert.equal(mod.findOzonSearchTagsField([{ id: 22232, name: 'ТН ВЭД коды ЕАЭС' }, { id: 23171, name: '#Хештеги' }])?.id, 23171);
  assert.match(reviewSrc, /buildOzonRichContentV03/u);
  assert.match(reviewSrc, /buildOzonSizeChartJson/u);
});

test('M11-2: title-ai & copy-ai generate 22232 Russian SEO hashtags + optional dictionary attributes and review-gallery supports single-image regenerate', () => {
  const titleAi = read('extensions/ss-erp/shared/ozon/title-ai.js');
  assert.match(titleAi, /generateSeoTagsAndOptionalAttrsWithAi/u);
  assert.match(titleAi, /Комплект\/Набор|комплект\/набор/u);

  const copyAi = read('extensions/ss-erp/lanes/jingpu/copy-ai.js');
  assert.match(copyAi, /generateSeoTagsAndOptionalAttrsWithAi/u);
  assert.match(copyAi, /searchTags/u);

  const gallery = read('extensions/ss-erp/shared/ozon/review-gallery.js');
  assert.match(gallery, /onRegenerateImage|重绘此图/u);
});

test('M11-3: direct-image-client supports multi-profile switching, gpt-image-2.6-cdn preset, and async /images/tasks relay polling', async () => {
  const src = read('extensions/ss-erp/shared/ozon/direct-image-client.js');
  const mem = {};
  let pollCalls = 0;
  const sandbox = {
    globalThis: {},
    URL, FormData, AbortController, setTimeout, clearTimeout, Date,
    chrome: {
      storage: {
        local: {
          get: async (k) => (typeof k === 'string' ? { [k]: mem[k] } : { ...mem }),
          set: async (obj) => { Object.assign(mem, obj); },
        },
      },
    },
    fetch: async (url) => {
      if (String(url).includes('/images/tasks/task-777')) {
        pollCalls += 1;
        return {
          ok: true, status: 200,
          headers: { get: () => 'application/json' },
          text: async () => JSON.stringify({ status: 'succeeded', data: [{ url: 'https://cdn.example.com/async-ok.jpg' }] }),
        };
      }
      return {
        ok: true, status: 200,
        headers: { get: () => 'application/json' },
        text: async () => JSON.stringify({ task_id: 'task-777' }),
      };
    },
  };
  sandbox.globalThis = sandbox;
  vm.runInNewContext(src, sandbox);
  const client = sandbox.SSERP_DIRECT_IMAGE;

  assert.equal(typeof client.listImageProviderProfiles, 'function');
  assert.equal(typeof client.selectImageProviderProfile, 'function');
  assert.equal(typeof client.resolveImageRelayMode, 'function');
  assert.equal(client.resolveImageRelayMode('https://api.gpt-best.com/v1').asyncTask, true);
  assert.equal(client.resolveImageRelayMode('https://shinyapi.com/v1').asyncTask, false);

  await client.writeImageProvider({ name: 'ShinyCDN', baseUrl: 'https://shinyapi.com', apiKey: 'sk-test-1234567890', model: 'gpt-image-2.6-cdn' });
  await client.writeImageProvider({ name: 'GptBest', baseUrl: 'https://api.gpt-best.com/v1', apiKey: 'sk-test-0987654321', model: 'gpt-image-2' });
  const profiles = await client.listImageProviderProfiles();
  assert.equal(profiles.profiles.length, 2);

  const asyncRes = await client.generateImage({
    prompt: 'studio product photo',
    provider: { baseUrl: 'https://api.gpt-best.com/v1', apiKey: 'sk-test-0987654321', model: 'gpt-image-2', mode: 'openai-images' },
  });
  assert.equal(asyncRes.url, 'https://cdn.example.com/async-ok.jpg');
  assert.equal(pollCalls, 1);

  const html = read('extensions/ss-erp/lanes/jingpu/workbench.html');
  assert.match(html, /gpt-image-2\.6-cdn/u);
});

test('M11-4: extended 1688/Taobao/Tmall domains and opt-in single-shot PDD render/sku fallback are wired', () => {
  const manifest = JSON.parse(read('extensions/ss-erp/manifest.json'));
  for (const host of ['https://aibuy.1688.com/*', 'https://m.taobao.com/*', 'https://m.tmall.com/*', 'https://chaoshi.detail.tmall.com/*']) {
    assert.ok(manifest.host_permissions.includes(host), `manifest must include ${host}`);
  }
  const pdd = read('extensions/ss-erp/content/pdd-orders-backfill.js');
  assert.match(pdd, /allowSkuFallback/u);
  assert.match(pdd, /pdduid/u);
});
