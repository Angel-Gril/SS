import { createHash } from 'node:crypto';
import { setTimeout as wait } from 'node:timers/promises';
import { z } from 'zod';
import {
  checkWildberriesToken, wildberriesCard, wildberriesCategory, wildberriesId, wildberriesOrder, wildberriesPageSize,
  wildberriesRequest, wildberriesStatus, wildberriesTime, type WildberriesPreview, type WildberriesRequest,
} from 'shared/wildberries-preview';
import { redis, redisDisabled } from '../lib/redis.js';
import { runWildberriesOperation, type WildberriesSession } from './wildberries-operations.js';

const origins = {
  cn: {
    sandbox: { Content: 'https://content-api-sandbox.wildberries.cn', Marketplace: 'https://marketplace-api-sandbox.wildberries.cn', 'Prices and Discounts': 'https://discounts-prices-api-sandbox.wildberries.cn' },
    live: { Content: 'https://content-api.wildberries.cn', Marketplace: 'https://marketplace-api.wildberries.cn', 'Prices and Discounts': 'https://discounts-prices-api.wildberries.cn' },
  },
  ru: {
    sandbox: { Content: 'https://content-api-sandbox.wildberries.ru', Marketplace: 'https://marketplace-api-sandbox.wildberries.ru', 'Prices and Discounts': 'https://discounts-prices-api-sandbox.wildberries.ru' },
    live: { Content: 'https://content-api.wildberries.ru', Marketplace: 'https://marketplace-api.wildberries.ru', 'Prices and Discounts': 'https://discounts-prices-api.wildberries.ru' },
  },
} as const;

export class WildberriesError extends Error {
  constructor(readonly status: number, message: string, readonly retryAfter?: number) {
    super(message);
  }
}

export function invalidWildberriesResponse() {
  return new WildberriesError(502, 'WB 返回的数据格式或分页信息异常，请稍后重试。');
}

const localBudget = new Map<string, number>();
// WB shares a limit between all tokens of the same type for one seller and category.
async function reserve(key: string, intervalMs: number, cooldown = false) {
  const busy = new WildberriesError(429, 'WB 请求过于频繁，请稍后重试。');
  const unavailable = new WildberriesError(503, '暂时无法确认 WB 请求额度，请稍后重试。');
  if (redisDisabled) {
    if (process.env.RUNTIME_MODE === 'cloud' || process.env.NODE_ENV === 'production') throw unavailable;
    const now = Date.now();
    for (const [id, expires] of localBudget) if (expires <= now) localBudget.delete(id);
    if (!cooldown && (localBudget.has(key) || localBudget.size >= 2048)) throw busy;
    localBudget.set(key, now + intervalMs);
    return;
  }
  let result: unknown;
  try {
    result = cooldown ? await redis.set(key, '1', 'PX', intervalMs) : await redis.set(key, '1', 'PX', intervalMs, 'NX');
  } catch {
    throw unavailable;
  }
  if (result !== 'OK') throw busy;
}

const maxResponseBytes = 4 * 1024 * 1024;

async function parseBounded(response: Response, token: string): Promise<unknown> {
  if (!response.body || Number(response.headers.get('content-length')) > maxResponseBytes) {
    await response.body?.cancel();
    throw invalidWildberriesResponse();
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      size += chunk.value.byteLength;
      if (size > maxResponseBytes) {
        await reader.cancel();
        throw invalidWildberriesResponse();
      }
      chunks.push(chunk.value);
    }
  } finally {
    reader.releaseLock();
  }
  try {
    const text = Buffer.concat(chunks).toString('utf8');
    if (text.includes(token)) throw invalidWildberriesResponse();
    return JSON.parse(text);
  } catch {
    throw invalidWildberriesResponse();
  }
}

type WildberriesCredential = Pick<WildberriesRequest, 'region' | 'environment' | 'token'>;
type WildberriesCategory = ReturnType<typeof wildberriesCategory>;
type RequestOptions = { method?: 'GET' | 'POST' | 'PUT'; statuses?: number[]; onDispatch?: () => void };

export function createWildberriesReader(
  input: WildberriesCredential, sid: string, category: WildberriesCategory,
  ping = false, family = 'list', assertCurrent?: () => Promise<void>,
) {
  const origin = origins[input.region][input.environment][category];
  const intervalMs = ping ? 10_000 : input.environment === 'sandbox' ? 1000
    : category === 'Prices and Discounts' ? 900_000 : category === 'Content' ? 600 : 400;
  const seller = createHash('sha256').update(sid.toLowerCase()).digest('hex');
  const key = ['wb-preview', seller, input.environment, category, ping ? 'ping' : input.environment === 'live' && category === 'Marketplace' ? family : 'list'].join(':');

  const sandboxTotalKey = ['wb-preview', seller, input.environment, category, 'sandbox-total'].join(':');

  async function read<T>(path: string, schema: z.ZodType<T>, body?: unknown, options: RequestOptions = {}): Promise<T> {
    const method = options.method ?? (body ? 'POST' : 'GET');
    const writes = method === 'PUT' || (method === 'POST' && path === '/api/v2/upload/task');
    if (writes && (input.environment !== 'sandbox' || !sandboxWildberriesWritesEnabled())) {
      throw new WildberriesError(403, '正式店铺不允许通过 ERP 执行变更。');
    }
    // Test endpoints share the official one-request/second budget across the complete API category.
    // Ping additionally keeps its own more conservative cool-down.
    if (input.environment === 'sandbox') await reserve(sandboxTotalKey, 1000);
    await reserve(key, intervalMs);
    // Check the active managed binding after quota acquisition, immediately before dispatch.
    if (assertCurrent) await assertCurrent();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10_000);
    try {
      options.onDispatch?.();
      const response = await fetch(origin + path, {
        method,
        headers: { Accept: 'application/json', Authorization: input.token, 'Cache-Control': 'no-store', ...(body ? { 'Content-Type': 'application/json' } : {}) },
        body: body ? JSON.stringify(body) : undefined,
        redirect: 'error', credentials: 'omit', signal: controller.signal,
      });
      if (!(options.statuses ?? [200]).includes(response.status)) {
        await response.body?.cancel();
        if (response.status === 420 || response.status === 429) {
          const value = response.headers.get('X-Ratelimit-Retry');
          const seconds = value && /^\d{1,6}$/u.test(value) ? Math.min(86400, Math.max(1, Number(value))) : 60;
          await reserve(key, seconds * 1000, true);
          throw new WildberriesError(429, 'WB 限流，请在 ' + seconds + ' 秒后重试。', seconds);
        }
        if (response.status === 401) throw new WildberriesError(422, 'WB 未接受令牌，请核对站点、有效期和令牌状态。');
        if (response.status === 402) throw new WildberriesError(422, 'WB 要求检查服务余额，已停止读取。');
        if (response.status === 403) throw new WildberriesError(422, 'WB 拒绝访问，请核对令牌类型和 ' + category + ' 权限。');
        throw new WildberriesError(502, 'WB 请求未成功，请稍后重试。');
      }
      const parsed = schema.safeParse(response.status === 204 ? null : await parseBounded(response, input.token));
      if (!parsed.success || (JSON.stringify(parsed.data) ?? '').includes(input.token)) throw invalidWildberriesResponse();
      return parsed.data;
    } catch (error) {
      if (error instanceof WildberriesError) throw error;
      if (controller.signal.aborted) throw new WildberriesError(504, '读取 WB 超时，请稍后重试。');
      throw new WildberriesError(502, '无法连接 WB，请稍后重试。');
    } finally {
      clearTimeout(timer);
    }
  }
  return { category, read, intervalMs, pause: () => wait(intervalMs + 20) };
}

export type WildberriesReader = ReturnType<typeof createWildberriesReader>;

export function sandboxWildberriesWritesEnabled() {
  return process.env.WB_ENABLE_SANDBOX_WRITES === '1' && process.env.RUNTIME_MODE === 'local'
    && process.env.NODE_ENV !== 'production' && !redisDisabled;
}

// WB timestamps can contain fractions finer than JS milliseconds. Keep all digits for ordering.
function compareCardTimes(left: string, right: string) {
  const fraction = (value: string) => (/\.(\d+)/u.exec(value)?.[1] ?? '').padEnd(45, '0');
  const difference = Date.parse(left) - Date.parse(right);
  return difference || fraction(left).localeCompare(fraction(right));
}

const pingResponse = z.object({ Status: z.literal('OK'), TS: wildberriesTime });
const cardResponse = z.object({
  cards: z.array(wildberriesCard).max(wildberriesPageSize),
  cursor: z.object({ total: z.number().int().min(0).max(wildberriesPageSize), updatedAt: z.string().optional(), nmID: z.number().optional() }),
});
const orderResponse = z.object({
  orders: z.array(wildberriesOrder).max(wildberriesPageSize),
  next: z.number().int().nonnegative().safe(),
});
const statusResponse = z.object({ orders: z.array(wildberriesStatus).max(wildberriesPageSize) });

export async function previewWildberries(
  raw: unknown, session?: WildberriesSession, assertCurrent?: () => Promise<void>,
): Promise<WildberriesPreview> {
  const parsed = wildberriesRequest.safeParse(raw);
  if (!parsed.success) throw new WildberriesError(400, '请检查 WB 站点、环境、令牌及分页参数。');
  const input = parsed.data;
  if ((input.operation === 'confirm-change' || input.operation === 'inspect-change') && input.environment !== 'sandbox') {
    throw new WildberriesError(400, '正式店铺不允许通过 ERP 执行变更。');
  }
  const change = 'change' in input ? input.change : undefined;
  const token = checkWildberriesToken(input.token, input.environment, input.operation, change);
  if (!token.ok) throw new WildberriesError(400, token.message);
  const family = input.operation === 'warehouses' ? 'warehouses' : ['stocks', 'preview-stock-change'].includes(input.operation) ? 'inventory' : 'list';
  const reader = createWildberriesReader(input, token.sid, wildberriesCategory(input.operation, change), input.operation.startsWith('check-'), family, assertCurrent);
  const { read, category, pause } = reader;
  const limit = wildberriesPageSize;

  if (input.operation === 'check-content' || input.operation === 'check-marketplace' || input.operation === 'check-prices') {
    const result = await read('/ping', pingResponse);
    return { kind: 'check', category, checkedAt: result.TS, expiresAt: token.expiresAt };
  }

  if (input.operation === 'cards') {
    const path = '/content/v2/get/cards/list' + (input.environment === 'live' ? '?locale=zh' : '');
    const { cards, cursor } = await read(path, cardResponse, {
      settings: { sort: { ascending: true }, filter: { withPhoto: -1 }, cursor: { limit, ...input.cursor } },
    });
    if (new Set(cards.map(row => row.nmID)).size !== cards.length || cursor.total !== cards.length) throw invalidWildberriesResponse();
    if (cursor.total < limit) return { kind: 'cards', rows: cards, next: null };
    const next = z.object({ updatedAt: wildberriesTime, nmID: wildberriesId }).safeParse(cursor);
    if (!next.success) throw invalidWildberriesResponse();
    if (input.cursor) {
      const advance = compareCardTimes(next.data.updatedAt, input.cursor.updatedAt);
      if (advance < 0 || (!advance && next.data.nmID <= input.cursor.nmID)) throw invalidWildberriesResponse();
    }
    return { kind: 'cards', rows: cards, next: next.data };
  }

  if (input.operation !== 'orders' && input.operation !== 'order-label') {
    return runWildberriesOperation(input, reader, token.sid, session);
  }
  const now = Math.floor(Date.now() / 1000);
  const { next, until } = input.cursor ?? { next: 0, until: now };
  if (until > now || until < now - 86400) throw new WildberriesError(400, '订单预览已过期，请重新读取首页。');
  const query = new URLSearchParams({
    limit: String(limit), next: String(next), dateFrom: String(until - 7 * 86400), dateTo: String(until),
  });
  const page = await read('/api/v3/orders?' + query, orderResponse);
  const ids = page.orders.map(row => row.id);
  const unique = new Set(ids);
  if (unique.size !== ids.length || (ids.length && page.next !== 0 && page.next <= next)) throw invalidWildberriesResponse();
  if (input.operation === 'order-label') {
    const order = page.orders.find(row => row.id === input.orderId);
    if (!order) throw new WildberriesError(404, '当前 FBS 订单页未找到此订单，请重新读取。');
    return runWildberriesOperation(input, reader, token.sid, session, order);
  }
  const result: Extract<WildberriesPreview, { kind: 'orders' }> = {
    kind: 'orders', rows: page.orders, next: ids.length && page.next ? { next: page.next, until } : null,
    windowEnd: until,
    statusNotice: null,
  };
  if (!ids.length) return result;

  // The list endpoint omits status. Only ask for IDs returned by this same upstream request.
  await pause();
  try {
    const status = await read('/api/v3/orders/status', statusResponse, { orders: ids });
    const statuses = new Map(status.orders.map(row => [row.id, row]));
    if (statuses.size !== status.orders.length || status.orders.some(row => !unique.has(row.id))) throw invalidWildberriesResponse();
    result.rows = page.orders.map(row => ({ ...row, ...statuses.get(row.id) }));
    if (statuses.size < ids.length) result.statusNotice = 'WB 未返回部分订单的状态。';
  } catch (error) {
    result.statusNotice = '已读取订单，状态暂不可用。' + (error instanceof WildberriesError ? error.message : '');
  }
  return result;
}
