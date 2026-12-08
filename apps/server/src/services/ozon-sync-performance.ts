// S1: Ozon 订单 & 商品同步核心性能工具（增量窗口、Webhook 单笔直拉、受控并发）。

const MS_HOUR = 3600 * 1000;
const MS_DAY = 24 * MS_HOUR;
const OVERLAP_MS = 2 * MS_HOUR;
const DEFAULT_BACKFILL_DAYS = 90;
const SCHEDULED_MAX_WINDOW_DAYS = 7;
const WEBHOOK_MAX_WINDOW_HOURS = 24;

const OZON_POSTING_NUMBER_RE = /^\d{4,}-\d{1,}-\d{1,}$/u;

export interface ResolveOrderSyncSinceInput {
  requestedSince?: string;
  trigger?: string;
  lastSyncAt?: Date | string | null;
  now?: Date;
}

/**
 * 为订单同步计算最小安全时间窗口：
 * - 显式传入 since（手动指定范围）：原样保留；
 * - 定时增量（scheduled）且店铺已有 lastSyncAt：取 lastSyncAt - 2h，最多回溯 7 天；
 * - Webhook 通知（ozon_notification）且已有 lastSyncAt：取 lastSyncAt - 2h，最多回溯 24h；
 * - 首次同步或手动全量：回溯 90 天。
 */
export function resolveOrderSyncSince(input: ResolveOrderSyncSinceInput): string {
  const explicit = typeof input.requestedSince === 'string' ? input.requestedSince.trim() : '';
  if (explicit) return explicit;

  const nowMs = (input.now ?? new Date()).getTime();
  const lastMs = input.lastSyncAt ? new Date(input.lastSyncAt).getTime() : NaN;
  const hasLast = Number.isFinite(lastMs) && lastMs > 0 && lastMs <= nowMs + MS_HOUR;

  if (hasLast && input.trigger === 'scheduled') {
    const floorMs = nowMs - SCHEDULED_MAX_WINDOW_DAYS * MS_DAY;
    return new Date(Math.max(lastMs - OVERLAP_MS, floorMs)).toISOString();
  }

  if (hasLast && input.trigger === 'ozon_notification') {
    const floorMs = nowMs - WEBHOOK_MAX_WINDOW_HOURS * MS_HOUR;
    return new Date(Math.max(lastMs - OVERLAP_MS, floorMs)).toISOString();
  }

  return new Date(nowMs - DEFAULT_BACKFILL_DAYS * MS_DAY).toISOString();
}

/** 从 Ozon Webhook 载荷或 eventKey 提取合法 posting_number，供 <200ms 单笔直拉快路径使用。 */
export function extractWebhookPostingNumber(
  payload?: Record<string, unknown> | null,
  eventKey?: string | null,
): string | null {
  const candidates = [
    payload && typeof payload === 'object' ? (payload as Record<string, unknown>).posting_number : undefined,
    payload && typeof payload === 'object' ? (payload as Record<string, unknown>).postingNumber : undefined,
    eventKey,
  ];
  for (const raw of candidates) {
    const text = typeof raw === 'string' ? raw.trim() : '';
    if (OZON_POSTING_NUMBER_RE.test(text)) return text;
  }
  return null;
}

/** 受控并发执行器：保持输入顺序、限制同时在途任务数以保护数据库连接池与 Ozon 限流。 */
export async function mapWithConcurrency<T, R>(
  items: readonly T[],
  concurrency: number,
  worker: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  if (!items.length) return [];
  const limit = Math.max(1, Math.min(Math.floor(concurrency) || 1, items.length));
  const results = new Array<R>(items.length);
  let nextIndex = 0;

  async function runLane() {
    while (true) {
      const idx = nextIndex++;
      if (idx >= items.length) return;
      results[idx] = await worker(items[idx]!, idx);
    }
  }

  await Promise.all(Array.from({ length: limit }, () => runLane()));
  return results;
}
