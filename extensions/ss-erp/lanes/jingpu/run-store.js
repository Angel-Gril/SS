// 精铺上架的状态记录（方案第 2 节「状态」「运行锁」）。每个来源商品一条，键名是
// ss-erp:jingpu:run:v1:<平台>:<商品号>；记录里有运行锁，以及每个阶段的状态、产出、进度和错误。
// 存储和互斥由调用方注入：
//   storage.get(key) / storage.set(key, value)：页面里是 chrome.storage.local；
//   exclusive(name, task)：同名的 task 依次执行、不交错。页面里是 navigator.locks.request：
//   各个标签页里的通道页面同源，所以「查锁再上锁」在标签页之间也是原子的。
// 这里没有计时器：运行锁只由持有它的那次运行释放，或者由人「放弃本次运行」。
import { STAGES, STAGE_STATUS } from './stages.js';

const KEY_PREFIX = 'ss-erp:jingpu:run:v1:';
const PLATFORM_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/u;
const PRODUCT_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/u;
const STATUSES = new Set(Object.values(STAGE_STATUS));
const DEFAULT_MAX_COMPLETED_RUNS = 40;

export function runKey(platform, productId) {
  if (typeof platform !== 'string' || !PLATFORM_PATTERN.test(platform)
    || typeof productId !== 'string' || !PRODUCT_ID_PATTERN.test(productId)) {
    throw new Error('来源商品标识无效：平台和商品号只能是字母、数字、下划线或连字符');
  }
  return `${KEY_PREFIX}${platform}:${productId}`;
}

function freshRecord(platform, productId, now) {
  const stage = () => ({ status: STAGE_STATUS.PENDING, attempts: 0, prepared: null, progress: null, output: null, error: null });
  return {
    platform, productId, createdAt: now, updatedAt: now, lock: null,
    stages: Object.fromEntries(STAGES.map(({ id }) => [id, stage()])),
  };
}

// 读回的记录先核对形状。对不上就报错，不拿新记录覆盖它，免得冲掉已经花钱生成的产出
function checkedRecord(value, platform, productId) {
  const lockValid = (lock) => lock === null || (typeof lock?.runId === 'string' && lock.runId !== '');
  const stageValid = (entry) => STATUSES.has(entry?.status) && Number.isSafeInteger(entry.attempts) && entry.attempts >= 0;
  if (value?.platform !== platform || value.productId !== productId || !lockValid(value.lock)
    || !value.stages || !STAGES.every(({ id }) => stageValid(value.stages[id]))) {
    throw new Error(`精铺上架的状态记录已损坏，没有改动它：${runKey(platform, productId)}`);
  }
  return value;
}

/** 淘汰最旧的已完成且未加锁运行记录，保护 chrome.storage.local 10MB 配额；进行中与持锁记录绝不删。 */
export async function pruneOldRuns({ storage, keep = DEFAULT_MAX_COMPLETED_RUNS, keepKey = '' }) {
  if (typeof storage?.getAll !== 'function' || typeof storage?.remove !== 'function') return [];
  const all = await storage.getAll();
  const completed = [];
  let pinnedCount = 0;
  for (const [key, value] of Object.entries(all || {})) {
    if (!key.startsWith(KEY_PREFIX)) continue;
    if (!value || typeof value !== 'object' || value.lock) continue;
    if (value.stages?.upload?.status !== STAGE_STATUS.DONE) continue;
    if (key === keepKey) { pinnedCount += 1; continue; }
    completed.push({ key, updatedAt: Number(value.updatedAt) || 0 });
  }
  const budget = Math.max(0, keep - pinnedCount);
  if (completed.length <= budget) return [];
  completed.sort((a, b) => b.updatedAt - a.updatedAt);
  const evict = completed.slice(budget).map((item) => item.key);
  if (evict.length) await storage.remove(evict);
  return evict;
}

/** now 只给测试替换。 */
export function createRunStore({ storage, exclusive, now = Date.now, maxCompletedRuns = DEFAULT_MAX_COMPLETED_RUNS }) {
  if (typeof storage?.get !== 'function' || typeof storage?.set !== 'function' || typeof exclusive !== 'function') {
    throw new TypeError('createRunStore 需要 storage.get、storage.set 和 exclusive');
  }
  return Object.freeze({
    /** 读一条记录；还没有时返回 null。 */
    async read(platform, productId) {
      const key = runKey(platform, productId);
      const value = await storage.get(key);
      return value == null ? null : checkedRecord(value, platform, productId);
    },
    /**
     * 互斥地读、改、写一条记录。mutate(record) 是同步函数，直接改 record；返回 false 表示不写回。
     * 还没有记录时 record 是一条新记录（不写回就不会存下）。返回改完（或没改）的记录。
     */
    update(platform, productId, mutate) {
      const key = runKey(platform, productId);
      return exclusive(key, async () => {
        const value = await storage.get(key);
        const record = value == null ? freshRecord(platform, productId, now()) : checkedRecord(value, platform, productId);
        if (mutate(record) === false) return record;
        record.updatedAt = now();
        await storage.set(key, record);
        if (record.stages?.upload?.status === STAGE_STATUS.DONE && !record.lock) {
          await pruneOldRuns({ storage, keep: maxCompletedRuns, keepKey: key }).catch(() => {});
        }
        return record;
      });
    },
  });
}
