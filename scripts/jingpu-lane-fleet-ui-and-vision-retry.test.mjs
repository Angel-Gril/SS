// P0 店群一键铺货 UI 接线 + Canvas 防雷同与水印实时链路 + 视觉单步重跑测试（RED → GREEN）。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { createRunStore } from '../extensions/ss-erp/lanes/jingpu/run-store.js';
import { STAGE_STATUS, STAGES } from '../extensions/ss-erp/lanes/jingpu/stages.js';
import { createWorkflow } from '../extensions/ss-erp/lanes/jingpu/workflow.js';
import { acceptReview, allowedImagesOf } from '../extensions/ss-erp/lanes/jingpu/review.js';
import { confirmationOf, draftsOf } from '../extensions/ss-erp/lanes/jingpu/review-view.js';
import {
  applyAntiDupToCanvas,
  buildAntiDupParams,
  processImageForAntiDup,
} from '../extensions/ss-erp/shared/ozon/anti-dup-canvas.js';
import {
  applyAntiDupToStorePlan,
  canRetryVision,
  submitFleetPublish,
} from '../extensions/ss-erp/shared/ozon/fleet-ui.js';
import { buildFleetStorePlans } from '../extensions/ss-erp/shared/ozon/fleet-publish.js';
import { memoryLocks, memoryStorage } from './jingpu-lane-fakes.mjs';
import { WAREHOUSE_ID, reviewed } from './jingpu-lane-publish-fixtures.mjs';

function makeFakeCanvas() {
  const ops = [];
  const ctx = {
    filter: 'none',
    fillStyle: '',
    font: '',
    textAlign: '',
    textBaseline: '',
    globalAlpha: 1,
    fillRect: (...a) => ops.push(['fillRect', ...a]),
    drawImage: (...a) => ops.push(['drawImage', ...a]),
    fillText: (...a) => ops.push(['fillText', ...a]),
  };
  return {
    ops,
    createCanvas: (width, height) => ({
      width,
      height,
      getContext: () => ctx,
      toDataURL: (mime) => `data:${mime};base64,REENCODED_${width}x${height}`,
    }),
  };
}

test('P0-1: processImageForAntiDup fetches https image, redraws 3:4 canvas with watermark, and returns pure base64', async () => {
  const { ops, createCanvas } = makeFakeCanvas();
  const params = buildAntiDupParams({ storeIndex: 1, seed: 'prod-1', watermarkText: 'STORE-B' });
  let closed = false;
  const result = await processImageForAntiDup({
    url: 'https://app.ss-erp.com/api/cdn/orig-1.png',
    params,
    fetchImpl: async () => ({ ok: true, status: 200, blob: async () => ({ size: 128 }) }),
    createBitmap: async () => ({ width: 1008, height: 1344, close: () => { closed = true; } }),
    createCanvas,
  });
  assert.equal(result.b64, 'REENCODED_1008x1344');
  assert.equal(result.mimeType, 'image/png');
  assert.equal(closed, true, 'bitmap should be closed after drawing');
  assert.ok(ops.some((op) => op[0] === 'fillText' && op[1] === 'STORE-B'));

  await assert.rejects(
    () => processImageForAntiDup({
      url: 'http://insecure.example/1.png',
      params,
      fetchImpl: async () => ({ ok: true, status: 200, blob: async () => ({ size: 10 }) }),
    }),
    /https/i,
  );
});

test('P0-2: applyAntiDupToStorePlan deduplicates shared URLs per store, re-hosts via ERP, and fails closed if hosting fails', async () => {
  const { outputs, prepared } = await reviewed('skirt');
  const baseReview = acceptReview(
    confirmationOf(draftsOf(prepared), { stock: 10, warehouseId: WAREHOUSE_ID }),
    prepared,
    allowedImagesOf(outputs),
  );
  // 2 个货号共享同一套图（共 2 张唯一 URL）
  const sharedUrl = baseReview.cards[0].items[0].images[1];
  const coverA = baseReview.cards[0].items[0].images[0];
  const coverB = baseReview.cards[0].items[1].images[0];
  baseReview.cards[0].items = [
    { ...baseReview.cards[0].items[0], images: [coverA, sharedUrl] },
    { ...baseReview.cards[0].items[1], images: [coverB, sharedUrl] },
  ];
  const [plan] = buildFleetStorePlans({
    baseReview,
    targets: [{ clientId: '1888002', erpShopId: 'shop-002', label: '分店B', offerPrefix: 'B2-', stock: 10, warehouseId: WAREHOUSE_ID, watermarkText: 'B2' }],
    antiDup: true,
  });

  const processedUrls = [];
  const hostedCalls = [];
  const updated = await applyAntiDupToStorePlan({
    storePlan: plan,
    processImage: async ({ url }) => {
      processedUrls.push(url);
      return { b64: `B64_${processedUrls.length}`, mimeType: 'image/png' };
    },
    hostImage: async (source, jobId, shopId) => {
      hostedCalls.push({ b64: source.b64, jobId, shopId });
      return { url: `https://app.ss-erp.com/api/cdn/rehosted-${hostedCalls.length}.png` };
    },
  });

  const uniqueInput = new Set([coverA, coverB, sharedUrl]).size;
  assert.equal(processedUrls.length, uniqueInput, '共享图在同店只应重绘和转存一次');
  assert.equal(hostedCalls.length, uniqueInput);
  assert.ok(hostedCalls.every((c) => c.shopId === 'shop-002'));
  const out0 = updated.review.cards[0].items[0].images;
  const out1 = updated.review.cards[0].items[1].images;
  assert.ok(out0.every((u) => u.startsWith('https://app.ss-erp.com/api/cdn/rehosted-')));
  assert.equal(out0[0], out1[0], '轮换后的共用图在同店两个货号应映射为同一张新托管 URL');

  // 转存失败时必须 fail-closed 抛错，绝不放行原图
  await assert.rejects(
    () => applyAntiDupToStorePlan({
      storePlan: plan,
      processImage: async () => ({ b64: 'AAA', mimeType: 'image/png' }),
      hostImage: async () => ({ reason: '今日图床配额已满' }),
    }),
    /今日图床配额已满/,
  );
});

test('P0-3: submitFleetPublish validates review, processes anti-dup images, writes isolated fleet runs, and enqueues SW jobs', async () => {
  const { offerId, outputs, prepared } = await reviewed('skirt');
  const confirmation = confirmationOf(draftsOf(prepared), { stock: 10, warehouseId: WAREHOUSE_ID });
  // 精简为 1 个货号以便快速校验
  confirmation.items = confirmation.items.map((item, i) => ({ ...item, upload: i === 0 }));
  const storage = memoryStorage();
  const baseRecord = {
    platform: '1688',
    productId: offerId,
    stages: {
      collect: { status: 'done', output: outputs.collect },
      sku: { status: 'done', output: outputs.sku },
      category: { status: 'done', output: outputs.category },
      copy: { status: 'done', output: outputs.copy },
      images: { status: 'done', output: outputs.images },
      translate: { status: 'done', output: outputs.translate },
      review: { status: 'waiting', prepared },
    },
  };
  const sent = [];
  const send = async (type, payload) => {
    sent.push({ type, payload });
    if (type === 'ss-erp:direct-image-host') {
      return { hosted: true, url: `https://app.ss-erp.com/api/cdn/fleet-${sent.length}.png` };
    }
    if (type === 'ss-erp:jingpu-upload-enqueue') return { jobs: [{ id: `1688:${offerId}:${payload.clientId}`, status: 'queued' }], activeCount: 1 };
    if (type === 'ss-erp:jingpu-upload-queue-tick') return { jobs: [], activeCount: 0 };
    return {};
  };

  const result = await submitFleetPublish({
    platform: '1688',
    productId: offerId,
    baseRecord,
    prepared,
    confirmation,
    allowedImages: allowedImagesOf(outputs),
    targets: [
      { clientId: '4494016', erpShopId: 'shop-a', label: '主店A', offerPrefix: '', priceMultiplierPct: 100, priceDeltaCny: 0, stock: 10, warehouseId: WAREHOUSE_ID, watermarkText: '' },
      { clientId: '4494017', erpShopId: 'shop-b', label: '分店B', offerPrefix: 'B2-', priceMultiplierPct: 108, priceDeltaCny: 0, stock: 12, warehouseId: WAREHOUSE_ID, watermarkText: 'B2' },
    ],
    antiDup: true,
    storage,
    send,
    processImage: async () => ({ b64: 'FAKE_PNG_B64', mimeType: 'image/png' }),
  });

  assert.equal(result.enqueued.length, 2);
  const recA = await storage.get(`ss-erp:jingpu:run:v1:1688:${offerId}:4494016`);
  const recB = await storage.get(`ss-erp:jingpu:run:v1:1688:${offerId}:4494017`);
  assert.ok(recA && recB, '每家分店都应写入独立的运行记录');
  assert.equal(recB.fleetClientId, '4494017');
  assert.match(recB.stages.review.output.cards[0].items[0].offerId, /^B2-/);
  assert.ok(recB.stages.review.output.cards[0].items[0].images[0].startsWith('https://app.ss-erp.com/api/cdn/fleet-'));

  const enqueueCalls = sent.filter((s) => s.type === 'ss-erp:jingpu-upload-enqueue');
  assert.equal(enqueueCalls.length, 2);
  assert.ok(enqueueCalls.every((c) => c.payload.fleet === true));
  assert.equal(sent.filter((s) => s.type === 'ss-erp:jingpu-upload-queue-tick').length, 1);
});

test('P0-4: workflow.retryStage supports cascading copy+review when retrying skipped vision without re-running images', async () => {
  const store = createRunStore({ storage: memoryStorage(), exclusive: memoryLocks() });
  let visionReady = false;
  const counts = Object.fromEntries(STAGES.map((s) => [s.id, 0]));
  const handlers = {
    collect: { run: async () => { counts.collect += 1; return { title: '连衣裙' }; } },
    sku: { run: async () => { counts.sku += 1; return { ok: true }; }, accept: async (v) => v, autoAccept: async () => ({ skus: [{ id: '1' }] }) },
    category: { run: async () => { counts.category += 1; return { ok: true }; }, accept: async (v) => v, autoAccept: async () => ({ categoryId: 1 }) },
    vision: {
      run: async () => {
        counts.vision += 1;
        if (!visionReady) throw new Error('默认关闭视觉分析');
        return { summary: '法式碎花长裙，雪纺面料', report: { packaging: { weight_g: 320 } } };
      },
    },
    copy: {
      run: async (ctx) => {
        counts.copy += 1;
        return { usedVision: Boolean(ctx.outputs.vision?.summary), summary: ctx.outputs.vision?.summary || '' };
      },
    },
    images: { check: async () => undefined, run: async () => { counts.images += 1; return { slots: [{ url: 'https://app.ss-erp.com/api/cdn/img1.png' }] }; } },
    translate: { check: async () => undefined, run: async () => { counts.translate += 1; return { items: [] }; } },
    review: {
      run: async (ctx) => {
        counts.review += 1;
        return { usedVision: ctx.outputs.copy?.usedVision === true };
      },
      accept: async (v) => v,
    },
    upload: { check: async () => undefined, run: async () => { counts.upload += 1; return { offers: [] }; } },
    sync: { check: async () => undefined, run: async () => { counts.sync += 1; return { ok: true }; } },
  };
  const workflow = createWorkflow({ store, handlers });
  const first = await workflow.start({ platform: '1688', productId: '980897068869' });
  assert.equal(first.state, 'waiting');
  assert.equal(first.stageId, 'review');
  const recBefore = await store.read('1688', '980897068869');
  assert.equal(recBefore.stages.vision.status, STAGE_STATUS.SKIPPED);
  assert.equal(recBefore.stages.review.prepared.usedVision, false);
  assert.equal(canRetryVision(recBefore), true);

  // 开启视觉后，单步重跑视觉 + 级联刷新文案和审核（绝不重跑 images）
  visionReady = true;
  const second = await workflow.retryStage({
    platform: '1688',
    productId: '980897068869',
    stageId: 'vision',
    cascade: ['copy', 'review'],
  });
  assert.equal(second.state, 'waiting');
  assert.equal(second.stageId, 'review');
  const recAfter = await store.read('1688', '980897068869');
  assert.equal(recAfter.stages.vision.status, STAGE_STATUS.DONE);
  assert.equal(recAfter.stages.copy.output.usedVision, true);
  assert.equal(recAfter.stages.review.prepared.usedVision, true);
  assert.equal(counts.images, 1, '重跑视觉绝不能重跑第 6a 步生图，避免重复扣费');
  assert.equal(counts.copy, 2);
  assert.equal(counts.review, 2);
  assert.equal(canRetryVision(recAfter), false);
});

test('P0-5: workbench.html and workbench.js wire fleet publish dialog, anti-dup UI, and vision retry trigger', () => {
  const html = fs.readFileSync('extensions/ss-erp/lanes/jingpu/workbench.html', 'utf8');
  const js = fs.readFileSync('extensions/ss-erp/lanes/jingpu/workbench.js', 'utf8');
  assert.match(html, /id="jingpu-review-fleet"/);
  assert.match(html, /id="jingpu-fleet-dialog"/);
  assert.match(html, /id="jingpu-retry-vision"/);
  assert.match(js, /shared\/ozon\/fleet-ui\.js/);
  assert.match(js, /createFleetDialog/);
  assert.match(js, /stageId:\s*'vision'/);
});
