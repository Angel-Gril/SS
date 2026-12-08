// 精铺通道韧性增强测试（RED → GREEN）：
//   1. workflow.retryStage 支持对第 9 阶段 skipped / failed（如网络/配对异常跳过 ERP 同步）单点重试，绝不重跑 1~8 阶段；
//   2. run-store.js pruneOldRuns 自动按 updatedAt 淘汰超额已完成旧记录，保护 chrome.storage.local 10MB 配额，且绝不删进行中/有锁记录。
import assert from 'node:assert/strict';
import test from 'node:test';
import { createRunStore, pruneOldRuns, runKey } from '../extensions/ss-erp/lanes/jingpu/run-store.js';
import { STAGES, STAGE_STATUS } from '../extensions/ss-erp/lanes/jingpu/stages.js';
import { createWorkflow } from '../extensions/ss-erp/lanes/jingpu/workflow.js';
import { memoryLocks } from './jingpu-lane-fakes.mjs';

test('R1: workflow.retryStage retries skipped Stage 9 ERP sync without re-running Stages 1..8', async () => {
  const data = new Map();
  const storage = {
    get: async (k) => (data.has(k) ? structuredClone(data.get(k)) : undefined),
    set: async (k, v) => { data.set(k, structuredClone(v)); },
  };
  const store = createRunStore({ storage, exclusive: memoryLocks() });
  const calls = [];
  let failSync = true;

  const handlers = Object.fromEntries(STAGES.map((stage) => [stage.id, {
    run: async () => {
      calls.push(stage.id);
      if (stage.id === 'sync' && failSync) throw new Error('ERP 尚未配对');
      return { ok: stage.id };
    },
    ...(stage.sideEffects ? { check: async () => undefined } : {}),
    ...(stage.waitsForUser ? { autoAccept: (prepared) => prepared, accept: async (v) => v } : {}),
  }]));

  const wf = createWorkflow({ store, handlers });
  const first = await wf.start({ platform: '1688', productId: '1001' });
  assert.equal(first.state, 'done');
  const afterFirst = await store.read('1688', '1001');
  assert.equal(afterFirst.stages.upload.status, STAGE_STATUS.DONE);
  assert.equal(afterFirst.stages.sync.status, STAGE_STATUS.SKIPPED);
  assert.equal(calls.filter((x) => x === 'upload').length, 1);

  // 配对好 ERP 后单点重试 sync：只跑第 9 步，绝不重跑 1~8 步
  failSync = false;
  const retried = await wf.retryStage({ platform: '1688', productId: '1001', stageId: 'sync' });
  assert.equal(retried.state, 'done');
  const afterRetry = await store.read('1688', '1001');
  assert.equal(afterRetry.stages.sync.status, STAGE_STATUS.DONE);
  assert.equal(calls.filter((x) => x === 'upload').length, 1, '重试同步不得重跑第 8 阶段上传');
  assert.equal(calls.filter((x) => x === 'images').length, 1, '重试同步不得重跑第 6a 阶段生图');
  assert.equal(calls.filter((x) => x === 'sync').length, 2);
});

test('R2: run-store pruneOldRuns evicts oldest completed unlocked runs beyond keep while keeping active/locked runs', async () => {
  const data = new Map();
  const storage = {
    get: async (k) => (data.has(k) ? structuredClone(data.get(k)) : undefined),
    set: async (k, v) => { data.set(k, structuredClone(v)); },
    getAll: async () => Object.fromEntries([...data.entries()].map(([k, v]) => [k, structuredClone(v)])),
    remove: async (keys) => { for (const k of Array.isArray(keys) ? keys : [keys]) data.delete(k); },
  };
  const makeRun = (id, updatedAt, { uploadDone = true, locked = false } = {}) => ({
    platform: '1688',
    productId: id,
    createdAt: updatedAt,
    updatedAt,
    lock: locked ? { runId: 'r-1', startedAt: updatedAt, pauseRequested: false } : null,
    stages: Object.fromEntries(STAGES.map(({ id: sid }) => [sid, {
      status: sid === 'upload' ? (uploadDone ? STAGE_STATUS.DONE : STAGE_STATUS.FAILED) : STAGE_STATUS.DONE,
      attempts: 1, prepared: null, progress: null, output: null, error: null,
    }])),
  });

  data.set(runKey('1688', 'old1'), makeRun('old1', 100));
  data.set(runKey('1688', 'old2'), makeRun('old2', 200));
  data.set(runKey('1688', 'active-in-progress'), makeRun('active-in-progress', 50, { uploadDone: false }));
  data.set(runKey('1688', 'locked-old'), makeRun('locked-old', 60, { uploadDone: true, locked: true }));
  data.set(runKey('1688', 'new1'), makeRun('new1', 300));
  data.set(runKey('1688', 'new2'), makeRun('new2', 400));
  data.set('ss-erp:jingpu:ozon-tree:v1', { keep: 'unrelated-key' });

  const removed = await pruneOldRuns({ storage, keep: 2, keepKey: runKey('1688', 'new2') });
  assert.deepEqual(removed.sort(), [runKey('1688', 'old1'), runKey('1688', 'old2')]);
  assert.equal(data.has(runKey('1688', 'old1')), false);
  assert.equal(data.has(runKey('1688', 'old2')), false);
  assert.equal(data.has(runKey('1688', 'active-in-progress')), true, '未完成记录绝不淘汰');
  assert.equal(data.has(runKey('1688', 'locked-old')), true, '持锁记录绝不淘汰');
  assert.equal(data.has(runKey('1688', 'new1')), true);
  assert.equal(data.has(runKey('1688', 'new2')), true);
  assert.equal(data.has('ss-erp:jingpu:ozon-tree:v1'), true, '非运行记录键绝不误删');
});
