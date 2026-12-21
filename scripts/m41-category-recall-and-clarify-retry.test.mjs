// M41 RED -> GREEN 测试：
//   1. category-ai-ranker.js 的 recallOfficialLeaves 在多词俄文（如 "Одежда для собак" / "Толстовка для собак"）或中文近义词（"宠物衣服"）
//      查官方叶子树时，能通过中心词/词干部分匹配与类目路径加权召回 17028966/96063（Одежда для животных / 宠物服装），不再漏召回而被迫落到 98983（宠物爪套）；
//   2. direct-image-client.js 遇到多色参考图触发模型反问 HTTP 400（如 "Уточните, пожалуйста: какой цвет угг использовать..."）时，
//      自动切单参考图重试并成功出图，无需人工点「继续」。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';
import { recallOfficialLeaves } from '../extensions/ss-erp/shared/ozon/category-ai-ranker.js';

test('M41-1: recallOfficialLeaves recalls 17028966/96063 (Одежда для животных / 宠物服装) for pet hoodie queries', () => {
  const types = {
    ru: [
      { categoryId: 17028966, typeId: 96063, name: 'Одежда для животных', path: ['Товары для животных', 'Одежда и обувь для животных'] },
      { categoryId: 17028966, typeId: 98983, name: 'Антицарапки', path: ['Товары для животных', 'Одежда и обувь для животных'] },
      { categoryId: 17028966, typeId: 96062, name: 'Обувь для животных', path: ['Товары для животных', 'Одежда и обувь для животных'] },
      { categoryId: 200000933, typeId: 93216, name: 'Толстовка', path: ['Одежда', 'Толстовки и свитшоты'] },
    ],
    zh: [
      { categoryId: 17028966, typeId: 96063, name: '宠物服装', path: ['宠物用品', '宠物服装和靴子'] },
      { categoryId: 17028966, typeId: 98983, name: '宠物爪套', path: ['宠物用品', '宠物服装和靴子'] },
      { categoryId: 17028966, typeId: 96062, name: '狗鞋', path: ['宠物用品', '宠物服装和靴子'] },
      { categoryId: 200000933, typeId: 93216, name: '卫衣', path: ['服装', '卫衣'] },
    ],
  };

  const recalled = recallOfficialLeaves(types, ['Толстовка для собак', 'Одежда для собак', 'Одежда для кошек', '宠物衣服'], 10);
  const petClothesIdx = recalled.findIndex((x) => x.categoryId === 17028966 && x.typeId === 96063);
  const clawIdx = recalled.findIndex((x) => x.categoryId === 17028966 && x.typeId === 98983);
  assert.ok(petClothesIdx >= 0, '必须召回 17028966/96063（Одежда для животных / 宠物服装）');
  assert.ok(clawIdx === -1 || petClothesIdx < clawIdx, '宠物服装必须排在宠物爪套（Антицарапки）之前');
});

test('M41-2: direct-image-client retries with single reference photo on HTTP 400 color clarification question', async () => {
  const code = fs.readFileSync('extensions/ss-erp/shared/ozon/direct-image-client.js', 'utf8');
  let editCalls = 0;
  const imageCounts = [];

  const sandbox = {
    console, URL, Blob, FormData, AbortController, setTimeout, clearTimeout,
    btoa: (s) => Buffer.from(s, 'binary').toString('base64'),
    chrome: { storage: { local: { get: async () => ({}), set: async () => {} } } },
    fetch: async (url, init) => {
      if (String(url).includes('/images/edits')) {
        editCalls += 1;
        const imgs = init.body.getAll('image');
        imageCounts.push(imgs.length);
        if (editCalls === 1) {
          return {
            ok: false,
            status: 400,
            headers: { get: () => 'application/json' },
            text: async () => JSON.stringify({ error: { message: 'Уточните, пожалуйста: какой цвет угг использовать в итоговой инфографике?\n1. Красно-чёрный.\n2. Чёрно-белый.' } }),
          };
        }
        return {
          ok: true,
          status: 200,
          headers: { get: () => 'application/json' },
          text: async () => JSON.stringify({ data: [{ url: 'https://img.example.com/ok-clarified.png' }] }),
        };
      }
      // Fake tiny JPEG ref download
      return {
        ok: true,
        status: 200,
        headers: { get: () => 'image/jpeg' },
        blob: async () => new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xd9])], { type: 'image/jpeg' }),
      };
    },
  };
  sandbox.globalThis = sandbox;
  vm.runInNewContext(code, sandbox);

  const res = await sandbox.SSERP_DIRECT_IMAGE.generateImage({
    prompt: 'Create Ozon infographic',
    inputImageUrls: ['https://cbu01.alicdn.com/ref1.jpg', 'https://cbu01.alicdn.com/ref2.jpg'],
    provider: { baseUrl: 'https://api.example.com/v1', apiKey: 'sk-test-1234567890', model: 'gpt-image-2', mode: 'openai-images' },
  });

  assert.equal(res.url, 'https://img.example.com/ok-clarified.png');
  assert.equal(editCalls, 2, '收到模型反问选色 400 应自动单参考图补试 1 次成功');
  assert.deepEqual(imageCounts, [2, 1], '首次传 2 张参考图，反问重试应降级为单张主参考图');
});
