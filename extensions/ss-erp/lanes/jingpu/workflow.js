// 精铺上架的流程（方案第 2 节，照精铺 run-workflow.js 的结构）：按 stages.js 的顺序依次执行各阶段，
// 每一步的状态、产出和进度都写进这个商品自己的状态记录（run-store.js），重开页面后从停下的地方继续。
// 界面只负责显示状态和接收人工确认，不驱动流程：开始、继续、提交确认都是调用 start()。
//
// 各阶段的实现由调用方传入 handlers[阶段 id]：
//   run(ctx)：执行这一阶段，返回产出；等人确认的阶段返回给人看的准备数据（存在 prepared）。
//   check(ctx)：有副作用的阶段必须提供。每次重试前先调用它查询外部状态（导入任务、翻译任务、已保存的图），
//     返回从哪里继续的进度；返回 undefined 表示沿用上次保存的进度。
//   accept(value, ctx)：等人确认的阶段必须提供。校验人提交的内容，返回这一阶段的产出。
// ctx = { platform, productId, runId, stageId, attempt, outputs, prepared, progress, save(progress) }：
//   outputs 是各阶段已有的产出；progress 是这一阶段上次保存的进度；save 立刻把进度写进记录，
//   用来做到「每张生成完马上保存」「从失败的那一步续跑」。产出和进度都要能存成 JSON。
//
// 运行锁：start() 先在记录里写下本次运行的 runId，同一个商品同时只能有一次运行。锁在本次运行停下时释放
// （完成、等人确认、暂停、失败）；没有超时，运行卡住时由人调用 abandon() 放弃。被放弃的运行之后再写
// 记录会被拒绝，它的结果不会盖掉新的运行；阶段实现捕获错误时要把 isRunLost(error) 为真的错误原样抛出。
import { UNKNOWN_OUTCOME } from './messages.js';
import { STAGES, STAGE_STATUS } from './stages.js';

const { RUNNING, WAITING, DONE, FAILED, SKIPPED } = STAGE_STATUS;
const STATUS_ON_ERROR = Object.freeze({ stop: FAILED, continue: SKIPPED, manual: WAITING });
const RUN_LOST = 'JINGPU_RUN_LOST';
const MAX_ERROR_LENGTH = 500;

export function isRunLost(error) {
  return error?.code === RUN_LOST;
}

function describeError(error) {
  const message = String(error?.message || error || '未知错误').slice(0, MAX_ERROR_LENGTH);
  return error?.outcome === UNKNOWN_OUTCOME ? { message, outcome: UNKNOWN_OUTCOME } : { message };
}

function checkHandlers(handlers) {
  for (const stage of STAGES) {
    const handler = handlers?.[stage.id];
    if (typeof handler?.run !== 'function') throw new TypeError(`阶段 ${stage.id} 缺少 run`);
    if (stage.sideEffects && typeof handler.check !== 'function') {
      throw new TypeError(`阶段 ${stage.id} 有副作用，必须提供 check（重试前查询状态）`);
    }
    if (stage.waitsForUser && typeof handler.accept !== 'function') {
      throw new TypeError(`阶段 ${stage.id} 要等人确认，必须提供 accept（校验确认的内容）`);
    }
  }
}

/** newRunId、now 只给测试替换。 */
export function createWorkflow({ store, handlers, newRunId = () => crypto.randomUUID(), now = Date.now }) {
  checkHandlers(handlers);

  // 只在 runId 仍持有锁时改记录（mutate 返回 false 表示不写），返回记录；锁已经不在它手里时返回 null
  async function updateIfHolder({ platform, productId, runId }, mutate) {
    let held = false;
    const record = await store.update(platform, productId, (current) => {
      if (!current.lock || current.lock.runId !== runId) return false;
      held = true;
      return mutate(current);
    });
    return held ? record : null;
  }

  // 本次运行的写入：锁已经被放弃或换了人时抛出 RUN_LOST
  async function write(run, mutate) {
    const record = await updateIfHolder(run, mutate);
    if (!record) throw Object.assign(new Error('本次运行已被放弃，结果不再写入'), { code: RUN_LOST });
    return record;
  }

  const patchStage = (run, stageId, patch) => write(run, (current) => { Object.assign(current.stages[stageId], patch); });

  function contextFor(run, record, stageId) {
    const entry = record.stages[stageId];
    return {
      platform: run.platform,
      productId: run.productId,
      runId: run.runId,
      stageId,
      attempt: entry.attempts,
      outputs: Object.fromEntries(STAGES.map(({ id }) => [id, record.stages[id].output])),
      prepared: entry.prepared,
      progress: entry.progress,
      save: async (progress) => { await patchStage(run, stageId, { progress: progress ?? null }); },
    };
  }

  // 执行一个阶段。返回 null 表示接着执行下一阶段，否则返回本次运行停下的原因
  async function runStage(run, stage) {
    let paused = false;
    // 暂停在阶段之间生效：和「标记为进行中」在同一次互斥读写里判断，不会漏掉
    let record = await write(run, (current) => {
      if (current.lock.pauseRequested) {
        paused = true;
        return false;
      }
      const entry = current.stages[stage.id];
      Object.assign(entry, { status: RUNNING, attempts: entry.attempts + 1, error: null });
    });
    if (paused) return { state: 'paused', stageId: stage.id };
    const handler = handlers[stage.id];
    try {
      if (stage.sideEffects && record.stages[stage.id].attempts > 1) {
        const progress = await handler.check(contextFor(run, record, stage.id));
        if (progress !== undefined) record = await patchStage(run, stage.id, { progress });
      }
      const result = (await handler.run(contextFor(run, record, stage.id))) ?? null;
      if (stage.waitsForUser) {
        const auto = typeof handler.autoAccept === 'function'
          ? await handler.autoAccept(result, contextFor(run, record, stage.id))
          : null;
        if (auto !== null && auto !== undefined) {
          await patchStage(run, stage.id, { status: DONE, prepared: result, output: auto, error: null });
          return null;
        }
        await patchStage(run, stage.id, { status: WAITING, prepared: result });
        return { state: 'waiting', stageId: stage.id };
      }
      await patchStage(run, stage.id, { status: DONE, output: result });
      return null;
    } catch (error) {
      if (isRunLost(error)) throw error;
      const failure = describeError(error);
      const status = STATUS_ON_ERROR[stage.onError];
      await patchStage(run, stage.id, { status, error: failure });
      if (status === SKIPPED) return null;
      return { state: status === WAITING ? 'waiting' : 'failed', stageId: stage.id, error: failure };
    }
  }

  async function runStages(run) {
    for (const stage of STAGES) {
      const { status } = (await store.read(run.platform, run.productId)).stages[stage.id];
      if (status === DONE || status === SKIPPED) continue;
      if (status === WAITING) return { state: 'waiting', stageId: stage.id };
      const stopped = await runStage(run, stage);
      if (stopped) return stopped;
    }
    return { state: 'done' };
  }

  async function applyConfirmation(run, record, confirm) {
    const stageId = confirm?.stageId;
    const stage = STAGES.find(({ id }) => id === stageId);
    if (!stage?.waitsForUser || record.stages[stage.id].status !== WAITING) {
      throw new Error(`现在不能确认这一阶段：${String(stageId).slice(0, 40)}`);
    }
    const output = (await handlers[stage.id].accept(confirm.value, contextFor(run, record, stage.id))) ?? null;
    await patchStage(run, stage.id, { status: DONE, output, error: null });
  }

  /**
   * 开始或继续这个商品的流程；confirm = { stageId, value } 时先提交等人确认那一阶段的内容。
   * 返回 { state, runId, stageId?, error? }，state 是 done、waiting、paused、failed、abandoned；
   * 另一次运行还持有锁时返回 { state: 'locked', lock }，什么都不做。
   */
  async function start({ platform, productId, confirm } = {}) {
    let run = null;
    let lock = null;
    const record = await store.update(platform, productId, (current) => {
      if (current.lock) {
        lock = current.lock;
        return false;
      }
      run = { platform, productId, runId: newRunId() };
      current.lock = { runId: run.runId, startedAt: now(), pauseRequested: false };
    });
    if (!run) return { state: 'locked', lock };
    try {
      if (confirm !== undefined) await applyConfirmation(run, record, confirm);
      return { ...(await runStages(run)), runId: run.runId };
    } catch (error) {
      if (isRunLost(error)) return { state: 'abandoned', runId: run.runId };
      throw error;
    } finally {
      await updateIfHolder(run, (current) => { current.lock = null; });
    }
  }

  /** 单点重试被跳过或失败的单个阶段；可选 cascade 级联重置下游未上传阶段（如重跑视觉时刷新 copy+review，不重跑生图）。 */
  async function retryStage({ platform, productId, stageId, cascade = [] } = {}) {
    const targetIdx = STAGES.findIndex(({ id }) => id === stageId);
    if (targetIdx < 0) throw new Error(`未知阶段：${String(stageId).slice(0, 40)}`);
    const cascadeIds = Array.isArray(cascade) ? cascade : [];
    for (const id of cascadeIds) {
      const idx = STAGES.findIndex((s) => s.id === id);
      if (idx <= targetIdx) throw new Error(`级联重置阶段必须在 ${stageId} 之后：${String(id).slice(0, 40)}`);
    }
    let locked = null;
    let allowed = false;
    let uploadStarted = false;
    await store.update(platform, productId, (current) => {
      if (current.lock) { locked = current.lock; return false; }
      if (cascadeIds.length && current.stages.upload?.status !== STAGE_STATUS.PENDING) {
        uploadStarted = true;
        return false;
      }
      const entry = current.stages[stageId];
      if (!entry || ![SKIPPED, FAILED].includes(entry.status)) return false;
      allowed = true;
      Object.assign(entry, { status: STAGE_STATUS.PENDING, error: null });
      for (const id of cascadeIds) {
        Object.assign(current.stages[id], { status: STAGE_STATUS.PENDING, prepared: null, output: null, error: null });
      }
    });
    if (locked) return { state: 'locked', lock: locked };
    if (uploadStarted) throw new Error('商品已经进入上传阶段，不能再级联重跑前面阶段');
    if (!allowed) throw new Error(`阶段 ${stageId} 当前状态不需要重试`);
    return start({ platform, productId });
  }

  // pause、abandon 只改 target.runId 那次运行，它已经不持有锁时返回 false
  return Object.freeze({
    start,
    retryStage,
    /** 「暂停」：这次运行做完当前阶段后停下并释放锁，下次 start() 从下一阶段继续。 */
    pause: async (target) => (await updateIfHolder(target, (current) => { current.lock.pauseRequested = true; })) !== null,
    /**
     * 「放弃本次运行」：人看到运行卡住时解锁。进行中的阶段记为失败，下次 start() 重试它；
     * 有副作用的阶段重试前照样先查询状态。
     */
    abandon: async (target) => (await updateIfHolder(target, (current) => {
      for (const { id } of STAGES) {
        const entry = current.stages[id];
        if (entry.status === RUNNING) Object.assign(entry, { status: FAILED, error: { message: '本次运行已放弃' } });
      }
      current.lock = null;
    })) !== null,
  });
}
