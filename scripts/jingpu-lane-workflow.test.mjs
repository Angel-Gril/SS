// 精铺上架通道的流程骨架（extensions/ss-erp/lanes/jingpu/ 的 stages.js、run-store.js、workflow.js），
// 对应 dev-docs/jingpu-lane.md 的「流程骨架」一节。外部依赖全部是假实现：内存存储、内存互斥、
// 假的阶段实现；不发消息，不联网。
import assert from 'node:assert/strict';
import test from 'node:test';
import { STAGES } from '../extensions/ss-erp/lanes/jingpu/stages.js';
import { createRunStore, runKey } from '../extensions/ss-erp/lanes/jingpu/run-store.js';
import { createWorkflow } from '../extensions/ss-erp/lanes/jingpu/workflow.js';

const PRODUCT = Object.freeze({ platform: '1688', productId: '1087518215857' });
const OTHER = Object.freeze({ platform: '1688', productId: '765432109876' });
const CONFIRMATIONS = Object.freeze({
  sku: ['red-s', 'red-m'],
  category: { categoryId: 17028922, typeId: 92851 },
  review: { title: 'Платье летнее', offers: ['RED-S', 'RED-M'] },
});

// chrome.storage.local 的替身：读写都复制一份，和真实存储一样不共享对象
function memoryStorage() {
  const data = new Map();
  return {
    async get(key) { return data.has(key) ? structuredClone(data.get(key)) : undefined; },
    async set(key, value) { data.set(key, structuredClone(value)); },
  };
}

// navigator.locks.request 的替身：同名的任务依次执行
function memoryLocks() {
  const tails = new Map();
  return (name, task) => {
    const result = (tails.get(name) || Promise.resolve()).then(() => task());
    tails.set(name, result.catch(() => {}));
    return result;
  };
}

function deferred() {
  let resolve;
  const promise = new Promise((done) => { resolve = done; });
  return { promise, resolve };
}

// 各阶段的假实现：记下调用顺序，产出里带上阶段名和第几次尝试。overrides 按阶段替换其中的函数
function fakeHandlers(calls, overrides = {}) {
  return Object.fromEntries(STAGES.map((stage) => {
    const handler = {
      run: async (ctx) => { calls.push(`${stage.id}.run`); return { from: stage.id, attempt: ctx.attempt }; },
    };
    if (stage.sideEffects) handler.check = async (ctx) => { calls.push(`${stage.id}.check`); return ctx.progress; };
    if (stage.waitsForUser) handler.accept = async (value) => { calls.push(`${stage.id}.accept`); return value; };
    return [stage.id, { ...handler, ...overrides[stage.id] }];
  }));
}

// 一个扩展：各个通道页面共用存储和互斥。open() 打开一个页面（重开页面就是再 open 一次）
function lane() {
  const calls = [];
  const storage = memoryStorage();
  const exclusive = memoryLocks();
  let clock = 1000;
  let runs = 0;
  const now = () => clock;
  const newRunId = () => `run-${++runs}`;
  const open = (overrides) => {
    const store = createRunStore({ storage, exclusive, now });
    return { store, workflow: createWorkflow({ store, handlers: fakeHandlers(calls, overrides), now, newRunId }) };
  };
  const read = (product = PRODUCT) => createRunStore({ storage, exclusive, now }).read(product.platform, product.productId);
  return { calls, open, read, advance: (ms) => { clock += ms; } };
}

const confirm = (workflow, stageId) => workflow.start({ ...PRODUCT, confirm: { stageId, value: CONFIRMATIONS[stageId] } });
const statuses = (record) => Object.fromEntries(STAGES.map(({ id }) => [id, record.stages[id].status]));

test('the stage table follows the plan: nine stages with 6a and 6b, three of them wait for a person', () => {
  assert.deepEqual(STAGES.map(({ step, id }) => `${step}:${id}`), [
    '1:collect', '2:sku', '3:category', '4:vision', '5:copy', '6a:images', '6b:translate', '7:review', '8:upload', '9:sync',
  ]);
  assert.deepEqual(STAGES.filter((stage) => stage.waitsForUser).map(({ id }) => id), ['sku', 'category', 'review']);
  assert.deepEqual(STAGES.filter((stage) => stage.sideEffects).map(({ id }) => id), ['images', 'translate', 'upload', 'sync']);
  assert.deepEqual(Object.fromEntries(STAGES.map(({ id, onError }) => [id, onError])), {
    collect: 'stop', sku: 'stop', category: 'manual', vision: 'continue', copy: 'stop',
    images: 'stop', translate: 'continue', review: 'stop', upload: 'stop', sync: 'continue',
  });
});

test('each source product has its own record, and a damaged record is reported instead of overwritten', async () => {
  assert.equal(runKey('1688', '1087518215857'), 'ss-erp:jingpu:run:v1:1688:1087518215857');
  for (const [platform, productId] of [['', '1'], ['1688', ''], ['1688', '1:2'], ['16 88', '1'], ['1688', '../1'], [1688, '1']]) {
    assert.throws(() => runKey(platform, productId), /来源商品标识无效/);
  }
  const storage = memoryStorage();
  const damaged = { platform: '1688', productId: '1', lock: null, stages: {} };
  await storage.set(runKey('1688', '1'), damaged);
  const store = createRunStore({ storage, exclusive: memoryLocks() });
  await assert.rejects(store.read('1688', '1'), /状态记录已损坏/);
  await assert.rejects(store.update('1688', '1', () => true), /状态记录已损坏/);
  assert.deepEqual(await storage.get(runKey('1688', '1')), damaged);
});

test('every stage needs run; stages with side effects need check; stages that wait for a person need accept', () => {
  const store = createRunStore({ storage: memoryStorage(), exclusive: memoryLocks() });
  const handlers = fakeHandlers([]);
  assert.doesNotThrow(() => createWorkflow({ store, handlers }));
  assert.throws(() => createWorkflow({ store, handlers: { ...handlers, collect: {} } }), /collect 缺少 run/);
  assert.throws(() => createWorkflow({ store, handlers: { ...handlers, upload: { run: handlers.upload.run } } }),
    /upload 有副作用，必须提供 check/);
  assert.throws(() => createWorkflow({ store, handlers: { ...handlers, review: { run: handlers.review.run } } }),
    /review 要等人确认，必须提供 accept/);
});

test('a run with fake stages goes through all nine stages and stops for the three confirmations', async () => {
  const { calls, open, read } = lane();
  let uploadSaw = null;
  const { workflow } = open({
    images: {
      run: async (ctx) => {
        calls.push('images.run');
        await ctx.save({ saved: ['cover-red'] });
        // 每张生成完马上保存：这一阶段还没结束，进度已经写进记录
        assert.deepEqual((await read()).stages.images.progress, { saved: ['cover-red'] });
        return { images: 9 };
      },
    },
    upload: { run: async (ctx) => { calls.push('upload.run'); uploadSaw = ctx.outputs; return { uploaded: 2 }; } },
  });
  assert.deepEqual(await workflow.start(PRODUCT), { state: 'waiting', stageId: 'sku', runId: 'run-1' });
  assert.deepEqual((await read()).stages.sku.prepared, { from: 'sku', attempt: 1 });
  assert.deepEqual(await confirm(workflow, 'sku'), { state: 'waiting', stageId: 'category', runId: 'run-2' });
  assert.deepEqual(await confirm(workflow, 'category'), { state: 'waiting', stageId: 'review', runId: 'run-3' });
  assert.deepEqual(await confirm(workflow, 'review'), { state: 'done', runId: 'run-4' });
  assert.deepEqual(calls, [
    'collect.run', 'sku.run', 'sku.accept', 'category.run', 'category.accept', 'vision.run', 'copy.run',
    'images.run', 'translate.run', 'review.run', 'review.accept', 'upload.run', 'sync.run',
  ]);
  const record = await read();
  assert.equal(record.lock, null);
  assert.ok(Object.values(statuses(record)).every((status) => status === 'done'));
  assert.deepEqual(record.stages.images.progress, { saved: ['cover-red'] });
  // 后面的阶段拿得到前面各阶段的产出：人确认的内容、自动阶段的结果
  assert.deepEqual(uploadSaw.sku, CONFIRMATIONS.sku);
  assert.deepEqual(uploadSaw.category, CONFIRMATIONS.category);
  assert.deepEqual(uploadSaw.review, CONFIRMATIONS.review);
  assert.deepEqual(uploadSaw.copy, { from: 'copy', attempt: 1 });
  assert.deepEqual(uploadSaw.images, { images: 9 });
  // 全部完成后再开始不会重跑任何阶段
  assert.deepEqual(await workflow.start(PRODUCT), { state: 'done', runId: 'run-5' });
  assert.equal(calls.length, 13);
});

test('after a failure the reopened page resumes from the failed step and does not redo finished stages', async () => {
  const { calls, open, read } = lane();
  const copy = {
    run: async (ctx) => {
      calls.push(`copy.run#${ctx.attempt}`);
      if (ctx.attempt === 1) {
        await ctx.save({ steps: ['title'] });
        throw new Error('AI 文本返回的 JSON 无效');
      }
      assert.deepEqual(ctx.progress, { steps: ['title'] });
      return { title: 'Платье летнее', description: 'Лёгкое платье' };
    },
  };
  const first = open({ copy });
  await first.workflow.start(PRODUCT);
  await confirm(first.workflow, 'sku');
  assert.deepEqual(await confirm(first.workflow, 'category'),
    { state: 'failed', stageId: 'copy', runId: 'run-3', error: { message: 'AI 文本返回的 JSON 无效' } });
  const failed = await read();
  assert.equal(failed.lock, null);
  assert.equal(failed.stages.copy.status, 'failed');
  assert.deepEqual(failed.stages.copy.progress, { steps: ['title'] });
  assert.deepEqual(failed.stages.copy.error, { message: 'AI 文本返回的 JSON 无效' });

  calls.length = 0;
  const reopened = open({ copy });
  assert.deepEqual(await reopened.workflow.start(PRODUCT), { state: 'waiting', stageId: 'review', runId: 'run-4' });
  assert.deepEqual(calls, ['copy.run#2', 'images.run', 'translate.run', 'review.run']);
  const resumed = await read();
  assert.equal(resumed.stages.copy.status, 'done');
  assert.equal(resumed.stages.copy.error, null);
  assert.equal(resumed.stages.copy.attempts, 2);
  assert.deepEqual(resumed.stages.copy.output, { title: 'Платье летнее', description: 'Лёгкое платье' });
});

test('a collection failure stops the whole run', async () => {
  const { calls, open, read } = lane();
  const { workflow } = open({ collect: { run: async () => { calls.push('collect.run'); throw new Error('页面里没有商品数据'); } } });
  assert.deepEqual(await workflow.start(PRODUCT),
    { state: 'failed', stageId: 'collect', runId: 'run-1', error: { message: '页面里没有商品数据' } });
  assert.deepEqual(calls, ['collect.run']);
  assert.deepEqual(statuses(await read()), {
    collect: 'failed', sku: 'pending', category: 'pending', vision: 'pending', copy: 'pending',
    images: 'pending', translate: 'pending', review: 'pending', upload: 'pending', sync: 'pending',
  });
});

test('a stage with side effects queries the outside state before every retry, and only then runs again', async () => {
  const { calls, open, read } = lane();
  const upload = {
    check: async (ctx) => {
      calls.push('upload.check');
      assert.deepEqual(ctx.progress, { imported: ['RED-S'] });
      // 查询发现回复丢失的那次导入其实成功了
      return { imported: ['RED-S', 'RED-M'] };
    },
    run: async (ctx) => {
      calls.push(`upload.run#${ctx.attempt}`);
      if (ctx.attempt === 1) {
        await ctx.save({ imported: ['RED-S'] });
        throw Object.assign(new Error('请求结果不确定'), { outcome: 'UNKNOWN_OUTCOME' });
      }
      assert.deepEqual(ctx.progress, { imported: ['RED-S', 'RED-M'] });
      return { uploaded: ctx.progress.imported };
    },
  };
  const { workflow } = open({ upload });
  await workflow.start(PRODUCT);
  await confirm(workflow, 'sku');
  await confirm(workflow, 'category');
  calls.length = 0;
  assert.deepEqual(await confirm(workflow, 'review'), {
    state: 'failed', stageId: 'upload', runId: 'run-4', error: { message: '请求结果不确定', outcome: 'UNKNOWN_OUTCOME' },
  });
  assert.deepEqual(calls, ['review.accept', 'upload.run#1'], '第一次执行不查询');
  calls.length = 0;
  assert.deepEqual(await workflow.start(PRODUCT), { state: 'done', runId: 'run-5' });
  assert.deepEqual(calls, ['upload.check', 'upload.run#2', 'sync.run']);
  assert.deepEqual((await read()).stages.upload.output, { uploaded: ['RED-S', 'RED-M'] });
});

test('a retry does not run when the status query fails', async () => {
  const { calls, open, read } = lane();
  const images = {
    check: async () => { calls.push('images.check'); throw new Error('查询生成结果失败'); },
    run: async (ctx) => { calls.push(`images.run#${ctx.attempt}`); throw new Error('生图服务返回 502'); },
  };
  const { workflow } = open({ images });
  await workflow.start(PRODUCT);
  await confirm(workflow, 'sku');
  assert.equal((await confirm(workflow, 'category')).stageId, 'images');
  calls.length = 0;
  assert.deepEqual(await workflow.start(PRODUCT),
    { state: 'failed', stageId: 'images', runId: 'run-4', error: { message: '查询生成结果失败' } });
  assert.deepEqual(calls, ['images.check']);
  assert.equal((await read()).stages.images.attempts, 2);
});

test('the same product cannot run twice at the same time, in one page or in another tab', async () => {
  const { open } = lane();
  const entered = deferred();
  const gate = deferred();
  const collect = {
    run: async (ctx) => {
      if (ctx.productId === PRODUCT.productId) { entered.resolve(); await gate.promise; }
      return { title: 'Платье' };
    },
  };
  const tab1 = open({ collect });
  const tab2 = open({ collect });
  const running = tab1.workflow.start(PRODUCT);
  await entered.promise;
  const lock = { runId: 'run-1', startedAt: 1000, pauseRequested: false };
  assert.deepEqual(await tab1.workflow.start(PRODUCT), { state: 'locked', lock });
  assert.deepEqual(await tab2.workflow.start(PRODUCT), { state: 'locked', lock });
  // 别的商品不受影响
  assert.deepEqual(await tab2.workflow.start(OTHER), { state: 'waiting', stageId: 'sku', runId: 'run-2' });
  gate.resolve();
  assert.deepEqual(await running, { state: 'waiting', stageId: 'sku', runId: 'run-1' });
});

test('two starts at the same moment take the run lock only once', async () => {
  const { calls, open } = lane();
  const results = await Promise.all([open().workflow.start(PRODUCT), open().workflow.start(PRODUCT)]);
  assert.deepEqual(results.map(({ state }) => state).sort(), ['locked', 'waiting']);
  assert.deepEqual(calls.filter((call) => call === 'collect.run'), ['collect.run']);
});

test('a stuck run keeps its lock until a person abandons it, and its late result is discarded', async () => {
  const { calls, open, read, advance } = lane();
  const entered = deferred();
  const gate = deferred();
  const collect = {
    run: async (ctx) => {
      calls.push(`collect.run#${ctx.attempt}`);
      if (ctx.attempt === 1) { entered.resolve(); await gate.promise; return { title: '卡住的那次' }; }
      return { title: '重新采集' };
    },
  };
  const stuck = open({ collect }).workflow.start(PRODUCT);
  await entered.promise;
  const reopened = open({ collect });
  advance(24 * 60 * 60 * 1000);
  assert.deepEqual(await reopened.workflow.start(PRODUCT),
    { state: 'locked', lock: { runId: 'run-1', startedAt: 1000, pauseRequested: false } }, '一天后锁也不会自己放开');
  assert.equal(await reopened.workflow.abandon({ ...PRODUCT, runId: 'run-9' }), false, '只能放弃当前持有锁的那次运行');
  assert.equal(await reopened.workflow.abandon({ ...PRODUCT, runId: 'run-1' }), true);
  const abandoned = await read();
  assert.equal(abandoned.lock, null);
  assert.equal(abandoned.stages.collect.status, 'failed');
  assert.deepEqual(abandoned.stages.collect.error, { message: '本次运行已放弃' });

  assert.deepEqual(await reopened.workflow.start(PRODUCT), { state: 'waiting', stageId: 'sku', runId: 'run-2' });
  gate.resolve();
  assert.deepEqual(await stuck, { state: 'abandoned', runId: 'run-1' });
  const after = await read();
  assert.deepEqual(after.stages.collect.output, { title: '重新采集' });
  assert.equal(after.stages.sku.status, 'waiting');
  assert.equal(after.lock, null);
  assert.deepEqual(calls, ['collect.run#1', 'collect.run#2', 'sku.run']);
});

test('a pause takes effect between stages, releases the lock, and the next start continues from there', async () => {
  const { calls, open, read } = lane();
  const entered = deferred();
  const gate = deferred();
  const collect = { run: async () => { calls.push('collect.run'); entered.resolve(); await gate.promise; return { title: 'Платье' }; } };
  const { workflow } = open({ collect });
  const running = workflow.start(PRODUCT);
  await entered.promise;
  assert.equal(await workflow.pause({ ...PRODUCT, runId: 'run-9' }), false);
  assert.equal(await workflow.pause({ ...PRODUCT, runId: 'run-1' }), true);
  gate.resolve();
  assert.deepEqual(await running, { state: 'paused', stageId: 'sku', runId: 'run-1' });
  const paused = await read();
  assert.equal(paused.lock, null);
  assert.equal(paused.stages.collect.status, 'done');
  assert.equal(paused.stages.sku.status, 'pending');
  assert.deepEqual(calls, ['collect.run']);
  assert.deepEqual(await workflow.start(PRODUCT), { state: 'waiting', stageId: 'sku', runId: 'run-2' });
  assert.deepEqual(calls, ['collect.run', 'sku.run']);
});

test('optional and follow-up stages keep their error and the run goes on; a failed recommendation still waits for a choice', async () => {
  const { calls, open, read } = lane();
  const fail = (id, message) => ({ run: async () => { calls.push(`${id}.run`); throw new Error(message); } });
  const { workflow } = open({
    category: fail('category', '类目推荐失败'),
    vision: fail('vision', '视觉分析超时'),
    translate: fail('translate', '没有配置阿里云 Key'),
    sync: fail('sync', 'ERP 暂时不可用'),
  });
  await workflow.start(PRODUCT);
  assert.deepEqual(await confirm(workflow, 'sku'),
    { state: 'waiting', stageId: 'category', runId: 'run-2', error: { message: '类目推荐失败' } });
  assert.deepEqual(await confirm(workflow, 'category'), { state: 'waiting', stageId: 'review', runId: 'run-3' });
  assert.deepEqual(await confirm(workflow, 'review'), { state: 'done', runId: 'run-4' });
  const record = await read();
  assert.deepEqual(statuses(record), {
    collect: 'done', sku: 'done', category: 'done', vision: 'skipped', copy: 'done',
    images: 'done', translate: 'skipped', review: 'done', upload: 'done', sync: 'skipped',
  });
  assert.deepEqual(record.stages.vision.error, { message: '视觉分析超时' });
  assert.deepEqual(record.stages.translate.error, { message: '没有配置阿里云 Key' });
  assert.deepEqual(record.stages.sync.error, { message: 'ERP 暂时不可用' });
  assert.deepEqual(record.stages.category.output, CONFIRMATIONS.category);
});

test('a confirmation is accepted only for the waiting stage and only after its accept passes', async () => {
  const { open, read } = lane();
  const sku = {
    accept: async (value) => {
      if (!Array.isArray(value) || !value.length) throw new Error('至少选一个 SKU');
      return value;
    },
  };
  const { workflow } = open({ sku });
  await workflow.start(PRODUCT);
  await assert.rejects(workflow.start({ ...PRODUCT, confirm: { stageId: 'review', value: {} } }), /现在不能确认这一阶段/);
  await assert.rejects(workflow.start({ ...PRODUCT, confirm: { stageId: 'toString', value: {} } }), /现在不能确认这一阶段/);
  await assert.rejects(workflow.start({ ...PRODUCT, confirm: { stageId: 'sku', value: [] } }), /至少选一个 SKU/);
  const record = await read();
  assert.equal(record.stages.sku.status, 'waiting');
  assert.equal(record.lock, null, '确认被拒绝后锁照样释放');
  assert.deepEqual(await confirm(workflow, 'sku'), { state: 'waiting', stageId: 'category', runId: 'run-5' });
});
