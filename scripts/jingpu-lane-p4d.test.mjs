// P4d 极速性能优化测试：
//   1. ai-text-client + title-ai 默认透传 enable_thinking: false，避免千问 3.x 思考模式拖慢文案到 55～97 秒；
//   2. attribute-plan 对 fullScan:false 且带实测兜底 ID 的品牌属性 31（Нет бренда = 126745801）不再翻 5 页查字典；
//   3. images 3 路受控并发：首次先单张探路（未配对绝不并发多扣费），探路通过后最多 3 路并发并串行保存，遇 429/502/转存失败立刻停发；
//   4. image-mode 支持共享详情图张数（4/5/7 张）与 upload.canAutoContinueUpload 精确判定后台自动续传边界。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import { createCopyStage } from '../extensions/ss-erp/lanes/jingpu/copy.js';
import { readImagePreferences, writeImagePreferences } from '../extensions/ss-erp/lanes/jingpu/image-mode.js';
import { PRODUCTION_CONCURRENCY, createImagesStage } from '../extensions/ss-erp/lanes/jingpu/images.js';
import { canAutoContinueUpload } from '../extensions/ss-erp/lanes/jingpu/upload.js';
import { generateDescriptionWithAi, generateTitleWithAi } from '../extensions/ss-erp/shared/ozon/title-ai.js';
import { memoryStorage } from './jingpu-lane-fakes.mjs';
import { ATTRIBUTE_CASES, fakeAttributeBackend, schemaFields } from './jingpu-lane-ozon-fixtures.mjs';

test('P4d-1: title-ai passes enableThinking:false and ai-text-client emits enable_thinking:false in request body', async () => {
  const sentPayloads = [];
  const send = async (_type, payload) => {
    sentPayloads.push(payload);
    return { content: 'Платье женское черное мини' };
  };
  await generateTitleWithAi({
    baseUrl: 'https://token-plan.cn-beijing.maas.aliyuncs.com/compatible-mode/v1',
    apiKey: 'sk-test-12345678',
    model: 'qwen3.8-max',
    sourceTitle: '连衣裙',
    typeName: 'Платье',
    attributes: [],
  }, send);
  await generateDescriptionWithAi({
    baseUrl: 'https://token-plan.cn-beijing.maas.aliyuncs.com/compatible-mode/v1',
    apiKey: 'sk-test-12345678',
    model: 'qwen3.8-max',
    typeName: 'Платье',
    titleRu: 'Платье женское черное мини',
    summary: '',
    sellingPoints: [],
  }, send);
  assert.deepEqual(sentPayloads.map((p) => p.enableThinking), [false, false]);

  // 验证 ai-text-client.js 真正写入 JSON body 的 enable_thinking: false
  const bodies = [];
  const context = vm.createContext({
    AbortController,
    setTimeout,
    clearTimeout,
    fetch: async (_url, init) => {
      bodies.push(JSON.parse(init.body));
      return { ok: true, status: 200, text: async () => JSON.stringify({ choices: [{ message: { content: 'Платье' } }] }) };
    },
  });
  vm.runInContext(fs.readFileSync('extensions/ss-erp/shared/ozon/ai-text-client.js', 'utf8'), context);
  await context.SSERP_DIRECT_AI_TEXT.chatCompletion({
    baseUrl: 'https://token-plan.cn-beijing.maas.aliyuncs.com/compatible-mode/v1',
    apiKey: 'sk-test-12345678',
    model: 'qwen3.8-max',
    enableThinking: false,
    messages: [{ role: 'user', content: 'hi' }],
  });
  assert.equal(bodies[0].enable_thinking, false);
});

test('P4d-2: brand attribute 31 (fullScan:false with fallback Нет бренда 126745801) skips paging Ozon dictionary', async () => {
  const skirt = ATTRIBUTE_CASES.skirt;
  const backend = fakeAttributeBackend({
    fields: schemaFields(skirt.fields),
    dictionaries: skirt.dictionaries,
    fail: { 31: '不应翻页查品牌 31 字典' },
  });
  const lane = await createCopyStage({ send: backend.send, storage: memoryStorage() }).run({
    productId: '993256553541',
    outputs: {
      collect: { product: { global_data: { product_name: '秋冬连衣裙女' } } },
      sku: { skus: [{ key: 'k1', colour: '黑色', size: 'S', priceCny: 20.72, priceSource: 'source', stock: 100, image: null }] },
      category: { categoryId: skirt.categoryId, typeId: skirt.typeId, ruName: 'Платье' },
    },
  });
  const brandCalls = backend.calls.filter((c) => c.type === 'ss-erp:direct-ozon-attribute-values' && c.payload.attributeId === 31);
  assert.equal(brandCalls.length, 0, '品牌 31 不应再发翻页查字典请求');
  const brandRow = lane.rows.find((r) => r.attributeId === 31);
  assert.deepEqual([brandRow.value, brandRow.dictionaryValueIds], ['Нет бренда', [126745801]]);
});

test('P4d-3: images stage probes slot #1 first, then fans out to 3 concurrent workers and respects sharedCount', async () => {
  assert.equal(PRODUCTION_CONCURRENCY, 3);
  const storage = memoryStorage();
  await writeImagePreferences(storage, { mode: 'ai-suite', sharedCount: 4 });
  assert.deepEqual(await readImagePreferences(storage), { mode: 'ai-suite', sharedCount: 4 });

  const outputs = {
    collect: { product: { global_data: { product_name: '裙子', media_gallery: { main_images: ['https://cbu01.alicdn.com/m.jpg'] } } } },
    sku: { skus: [{ key: 'k1', colour: '黑色', size: 'S', priceCny: 20.72 }] },
    category: { categoryId: 200000933, typeId: 93182, ruName: 'Платье' },
    copy: { skuKeys: ['k1'], title: 'Платье', rows: [], fields: [], split: { enabled: false } },
  };

  // 未配对探路：并发设为 3 时，第 1 张转存失败应只生成 1 张就停下，绝不并发多烧 2 张
  let unpairedGenCount = 0;
  const unpairedSend = async (type) => {
    if (type === 'ss-erp:direct-image-generate') {
      unpairedGenCount += 1;
      return { url: `https://p.example/g-${unpairedGenCount}.png` };
    }
    if (type === 'ss-erp:direct-image-host') return { url: '', hosted: false, reason: '设备未配对' };
    throw new Error(type);
  };
  await assert.rejects(
    createImagesStage({ send: unpairedSend, storage, concurrency: 3 }).run({ productId: '993256553541', outputs, progress: null, save: async () => {} }),
    /已生成 1\/5 张，转存 0 张/,
  );
  assert.equal(unpairedGenCount, 1, '首张探路失败后不应并发生成其余槽位');

  // 探路成功后，其余 4 张最多 3 路并发执行（总槽位 1 main + 4 shared = 5 张）
  let inFlight = 0;
  let maxInFlight = 0;
  let genSeq = 0;
  const fastSend = async (type, payload) => {
    if (type === 'ss-erp:direct-image-generate') {
      inFlight += 1;
      maxInFlight = Math.max(maxInFlight, inFlight);
      const id = ++genSeq;
      await new Promise((r) => setTimeout(r, 15));
      inFlight -= 1;
      return { url: `https://p.example/g-${id}.png` };
    }
    if (type === 'ss-erp:direct-image-host') return { hosted: true, url: `https://app.ss-erp.com/api/cdn/${payload.jobId}.png` };
    throw new Error(type);
  };
  const out = await createImagesStage({ send: fastSend, storage, concurrency: 3 }).run({
    productId: '993256553541', outputs, progress: null, save: async () => {},
  });
  assert.equal(out.slots.length, 5, 'sharedCount=4 时共 1 主图 + 4 共享图 = 5 张');
  assert.equal(maxInFlight, 3, '探路通过后达到 3 路并发');
});

test('P4d-4: canAutoContinueUpload returns true only while waiting on Ozon import/moderation without 429/502 or lock', () => {
  const waitingModeration = {
    lock: null,
    stages: {
      upload: {
        status: 'failed',
        error: { message: '上传还没完成：完成 0/8；已建出、等价格或库存 8' },
        progress: { offers: { 'a-1': { state: 'created' }, 'a-2': { state: 'done' } } },
      },
    },
  };
  assert.equal(canAutoContinueUpload(waitingModeration), true);
  assert.equal(canAutoContinueUpload({ ...waitingModeration, lock: { runId: 'r1' } }), false, '锁定时不自动触发');
  assert.equal(canAutoContinueUpload({
    lock: null,
    stages: { upload: { ...waitingModeration.stages.upload, error: { message: 'Ozon 限流（HTTP 429）' } } },
  }), false, '遇到 429 必须停止自动复查');
  assert.equal(canAutoContinueUpload({
    lock: null,
    stages: { upload: { ...waitingModeration.stages.upload, error: { message: 'Ozon 返回 502' } } },
  }), false, '遇到 502 必须停止自动复查');
  assert.equal(canAutoContinueUpload({
    lock: null,
    stages: { upload: { ...waitingModeration.stages.upload, progress: { offers: { 'a-1': { state: 'failed' } } } } },
  }), false, '导入失败的货号不自动盲目重试');
});
