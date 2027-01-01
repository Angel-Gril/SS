import { createHash, randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { z } from 'zod';
import {
  wildberriesId, wildberriesPageSize, wildberriesPrice, wildberriesStatus, wildberriesWarehouse,
  type WildberriesChangePreview, type WildberriesChangeResult, type WildberriesLabel, type WildberriesPreview, type WildberriesRequest,
} from 'shared/wildberries-preview';
import { redis, redisDisabled } from '../lib/redis.js';
import { invalidWildberriesResponse, sandboxWildberriesWritesEnabled, WildberriesError, type WildberriesReader } from './wildberries-client.js';

export type WildberriesSession = { tenant: string; actor: string };
type Operation = Exclude<WildberriesRequest, { operation: 'check-content' | 'check-marketplace' | 'check-prices' | 'cards' | 'orders' }>;
type ChangeInput = Extract<Operation, { operation: 'preview-stock-change' | 'preview-price-change' }>;
type StockInput = Extract<ChangeInput, { operation: 'preview-stock-change' }>;
type StoredChange =
  | { change: 'stock'; warehouseId: number; chrtId: number; expectedAmount: number; amount: number }
  | { change: 'price'; nmId: number; expectedPrice: number; expectedDiscount: number; currency: string; price?: number; discount?: number };
type StoredTicket = { command: StoredChange; scope: string; expiresAt: number };
type StoredAttempt = { result: WildberriesChangeResult; startedAt: number };

const stockSchema = z.object({ stocks: z.array(z.object({
  chrtId: wildberriesId, amount: z.number().int().nonnegative().safe(),
})).max(wildberriesPageSize) });
const warehouseSchema = z.array(wildberriesWarehouse).max(500);
const priceSchema = z.object({ error: z.literal(false), data: z.object({ listGoods: z.array(wildberriesPrice).max(wildberriesPageSize) }) });
const statusSchema = z.object({ orders: z.array(wildberriesStatus).length(1) });
const labelSchema = z.object({ stickers: z.array(z.object({
  orderId: wildberriesId, status: z.string().max(50).optional(), file: z.string().max(1_400_000),
})).max(1) });
const uploadSchema = z.object({ error: z.literal(false), data: z.object({ id: wildberriesId, alreadyExists: z.boolean() }) });
const uploadStateSchema = z.object({ error: z.literal(false), data: z.object({
  uploadID: wildberriesId, status: z.union([z.literal(3), z.literal(4), z.literal(5), z.literal(6)]),
  overAllGoodsNumber: z.number().int().nonnegative(), successGoodsNumber: z.number().int().nonnegative(),
}) });

function ensureUnique<T>(rows: T[], id: (row: T) => number) {
  if (new Set(rows.map(id)).size !== rows.length) throw invalidWildberriesResponse();
}

async function readPrices(reader: WildberriesReader, offset: number, nmId?: number) {
  const query = new URLSearchParams({ limit: String(wildberriesPageSize), offset: String(offset) });
  if (nmId !== undefined) query.set('filterNmID', String(nmId));
  const result = await reader.read('/api/v2/list/goods/filter?' + query, priceSchema);
  const rows = result.data.listGoods;
  ensureUnique(rows, row => row.nmID);
  for (const row of rows) ensureUnique(row.sizes, size => size.sizeID);
  if (nmId !== undefined && rows.some(row => row.nmID !== nmId)) throw invalidWildberriesResponse();
  return rows;
}

async function readPrice(reader: WildberriesReader, nmId: number) {
  const result = await reader.read('/api/v2/list/goods/filter', priceSchema, { nmList: [nmId] });
  const [row] = result.data.listGoods;
  if (!row) throw new WildberriesError(409, '当前卖家的 WB 商品不存在或无报价。');
  if (result.data.listGoods.length !== 1 || row.nmID !== nmId) throw invalidWildberriesResponse();
  const current = extractUniformPrice(row);
  if (!current) throw new WildberriesError(409, '商品按尺码定价或价格不完整，仅允许预览统一商品价。');
  return current;
}

function extractUniformPrice(row: z.infer<typeof wildberriesPrice>) {
  if (!row.sizes.length || row.editableSizePrice || row.sizes.some(size => size.price !== row.sizes[0]?.price)) {
    return null;
  }
  return { price: row.sizes[0]!.price, currency: row.currencyIsoCode4217, discount: row.discount };
}

async function readWarehouses(reader: WildberriesReader) {
  const rows = await reader.read('/api/v3/warehouses', warehouseSchema);
  ensureUnique(rows, row => row.id);
  return rows;
}

async function readStocks(reader: WildberriesReader, warehouseId: number, chrtIds: number[]) {
  const result = await reader.read('/api/v3/stocks/' + warehouseId, stockSchema, { chrtIds });
  ensureUnique(result.stocks, row => row.chrtId);
  const ids = new Set(chrtIds);
  if (result.stocks.some(row => !ids.has(row.chrtId))) throw invalidWildberriesResponse();
  const amounts = new Map(result.stocks.map(row => [row.chrtId, row.amount]));
  return chrtIds.map(chrtId => ({ chrtId, amount: amounts.get(chrtId) ?? null }));
}

async function expectedStock(reader: WildberriesReader, input: Pick<StockInput, 'warehouseId' | 'chrtId' | 'expectedAmount'>) {
  const warehouses = await readWarehouses(reader);
  const warehouse = warehouses.find(row => row.id === input.warehouseId);
  if (warehouse?.deliveryType !== 1 || warehouse.isDeleting !== false || warehouse.isProcessing !== false) {
    throw new WildberriesError(409, '可操作的当前卖家 FBS 仓不存在，或仓库正在处理，请刷新仓库。');
  }
  await reader.pause();
  const [row] = await readStocks(reader, input.warehouseId, [input.chrtId]);
  if (row?.amount !== input.expectedAmount) {
    throw new WildberriesError(409, '库存记录缺失或数量已变化，请重新读取。');
  }
  return row.amount;
}

function knownBase64(file: string, maxBytes: number) {
  if (file.length > Math.ceil(maxBytes / 3) * 4 || file.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/u.test(file)) {
    throw invalidWildberriesResponse();
  }
  const bytes = Buffer.from(file, 'base64');
  if (!bytes.length || bytes.length > maxBytes || bytes.toString('base64') !== file) throw invalidWildberriesResponse();
  return bytes;
}

async function orderLabel(
  input: Extract<Operation, { operation: 'order-label' }>, reader: WildberriesReader,
  order: { id: number; deliveryType: string; crossBorderType?: 0 | 1 | null } | undefined,
): Promise<WildberriesLabel> {
  if (!order || order.deliveryType !== 'fbs' || order.crossBorderType == null) {
    throw new WildberriesError(409, 'WB 未确认适用的 FBS 订单类型，无法读取面单。');
  }
  const crossBorder = order.crossBorderType === 1;
  if (crossBorder && input.environment === 'sandbox') {
    throw new WildberriesError(409, 'WB 跨境面单在沙箱不返回可用文件，请用已备货的普通 FBS 测试单验证 PNG。');
  }

  await reader.pause();
  const { orders } = await reader.read('/api/v3/orders/status', statusSchema, { orders: [input.orderId] });
  if (orders[0]?.id !== input.orderId) throw invalidWildberriesResponse();
  if (!['confirm', 'complete'].includes(orders[0].supplierStatus)) {
    throw new WildberriesError(409, 'WB 面单仅适用于配货中或配送中的订单。');
  }

  await reader.pause();
  const path = crossBorder ? '/api/v3/orders/stickers/cross-border' : '/api/v3/orders/stickers?type=png&width=58&height=40';
  const { stickers } = await reader.read(path, labelSchema, { orders: [input.orderId] });
  const format = crossBorder ? 'pdf' : 'png';
  const [sticker] = stickers;
  const columns = { kind: 'order-label' as const, orderId: input.orderId, format };
  if (sticker && sticker.orderId !== input.orderId) throw invalidWildberriesResponse();
  if (!sticker || (crossBorder && sticker.status === 'awaitingTrackNumber')) return { ...columns, format, state: 'pending' };
  if (crossBorder && sticker.status !== 'ready') throw invalidWildberriesResponse();

  let bytes = knownBase64(sticker.file, crossBorder ? 1024 * 1024 : 512 * 1024);
  if (crossBorder) {
    // PDFs are download-only; the browser never embeds or navigates to this attachment.
    if (!/^%PDF-[12]\.\d/u.test(bytes.subarray(0, 9).toString('ascii'))
      || !/%%EOF\s*$/u.test(bytes.subarray(-64).toString('ascii'))) throw invalidWildberriesResponse();
  } else {
    if (!bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) throw invalidWildberriesResponse();
    try {
      const image = sharp(bytes, { limitInputPixels: 1_000_000, failOn: 'warning' });
      const { width, height, pages } = await image.metadata();
      if (width !== 580 || height !== 400 || (pages ?? 1) !== 1) throw invalidWildberriesResponse();
      bytes = await image.png().toBuffer();
      if (bytes.length > 512 * 1024) throw invalidWildberriesResponse();
    } catch {
      throw invalidWildberriesResponse();
    }
  }
  return { ...columns, format, state: 'ready', file: bytes.toString('base64') };
}

const ticketWindowMs = 5 * 60_000;
const receiptWindowMs = 24 * 60 * 60_000;
const expiresWindowMs = receiptWindowMs + ticketWindowMs;
const prefix = 'wb-sandbox-change:';
const hash = (data: unknown) => createHash('sha256').update(JSON.stringify(data)).digest('hex');
const ticketKey = (id: string) => prefix + 'ticket:' + id;
const attemptKey = (id: string) => prefix + 'attempt:' + id;
const targetKey = (sid: string, command: StoredChange) => prefix + 'target:' + hash([
  sid.toLowerCase(), command.change, command.change === 'stock' ? [command.warehouseId, command.chrtId] : command.nmId,
]);

async function unlockTarget(key: string, id: string) {
  try {
    await redis.eval("if redis.call('GET', KEYS[1]) == ARGV[1] then return redis.call('DEL', KEYS[1]) end return 0", 1, key, JSON.stringify(id));
  } catch {
    // The lock remains in place until expiry if Redis cannot safely compare and remove it.
  }
}

function scope(input: Operation, sid: string, session: WildberriesSession) {
  return hash([session.tenant, session.actor, input.region, sid.toLowerCase(), hash(input.token)]);
}
type PriceSnapshot = NonNullable<ReturnType<typeof extractUniformPrice>>;
const maximumSnapshotAge = 10 * 60_000;
const snapshotsKey = (input: Operation, sid: string, session: WildberriesSession, id: number) =>
  'wb-price-preview:' + scope(input, sid, session) + ':' + id;

async function savePriceSnapshots(
  input: Extract<Operation, { operation: 'prices' }>, sid: string, session: WildberriesSession | undefined,
  rows: z.infer<typeof wildberriesPrice>[],
) {
  if (!session?.actor || input.environment !== 'live' || redisDisabled) return;
  const readAt = Date.now();
  await Promise.all(rows.map(async row => {
    const snapshot = extractUniformPrice(row);
    try {
      if (snapshot) await redis.set(snapshotsKey(input, sid, session, row.nmID), JSON.stringify({
        ...snapshot, readAt,
      }), 'PX', maximumSnapshotAge);
    } catch {
      // Price browsing remains useful even when the optional preview snapshot could not be saved.
    }
  }));
}

async function cachedUniformPrice(input: ChangeInput, sid: string, session: WildberriesSession | undefined, nmId: number) {
  if (!session?.actor || input.environment !== 'live' || redisDisabled) return null;
  try {
    const value: unknown = await redis.get(snapshotsKey(input, sid, session, nmId));
    const result = typeof value === 'string' ? JSON.parse(value) as PriceSnapshot & { readAt: number } : null;
    if (!result || !Number.isFinite(result.readAt) || Date.now() - result.readAt > maximumSnapshotAge) return null;
    return { price: result.price, currency: result.currency, discount: result.discount };
  } catch {
    return null;
  }
}

function commandInput(input: ChangeInput): StoredChange {
  if (input.operation === 'preview-stock-change') {
    const { warehouseId, chrtId, expectedAmount, amount } = input;
    return { change: 'stock', warehouseId, chrtId, expectedAmount, amount };
  }
  const { nmId, expectedPrice, expectedDiscount, currency, price, discount } = input;
  return { change: 'price', nmId, expectedPrice, expectedDiscount, currency, price, discount };
}
function writeRequest(command: StoredChange) {
  if (command.change === 'stock') {
    return { change: 'stock' as const, method: 'PUT' as const, path: '/api/v3/stocks/' + command.warehouseId,
      body: { stocks: [{ chrtId: command.chrtId, amount: command.amount }] } };
  }
  const { price, discount } = command;
  return { change: 'price' as const, method: 'POST' as const, path: '/api/v2/upload/task' as const,
    body: { data: [{ nmID: command.nmId, ...(price == null ? {} : { price }), ...(discount == null ? {} : { discount }) }] } };
}

async function setState(key: string, value: unknown, ttl: number, once = false): Promise<boolean> {
  try {
    const payload = JSON.stringify(value);
    const result = once ? await redis.set(key, payload, 'PX', ttl, 'NX') : await redis.set(key, payload, 'PX', ttl);
    if (result === 'OK') return true;
    if (once && result === null) return false;
  } catch {
    // Do not serialize Redis errors or value content.
  }
  throw new WildberriesError(503, '沙箱操作记录暂不可用，已停止。');
}
async function getState<T>(key: string): Promise<T | null> {
  try {
    const value: unknown = await redis.get(key);
    return typeof value === 'string' ? JSON.parse(value) as T : null;
  } catch {
    throw new WildberriesError(503, '沙箱操作记录暂不可用，已停止。');
  }
}

async function changePreview(input: ChangeInput, reader: WildberriesReader, sid: string, session?: WildberriesSession): Promise<WildberriesChangePreview> {
  const command = commandInput(input);
  const writable = input.environment === 'sandbox' && sandboxWildberriesWritesEnabled() && !!session?.actor;
  const changeId = writable ? randomUUID() : null;
  const expiresAt = Date.now() + ticketWindowMs;
  const note = writable ? '仅限 Test 沙箱。确认前会重新核对当前值，正式店铺无写入入口。'
    : '只预览官方请求。本环境不会提交变更。';
  const fields = { kind: 'change-preview' as const, changeId, expiresAt: changeId ? new Date(expiresAt).toISOString() : null, note };
  let preview: WildberriesChangePreview;
  if (command.change === 'stock') {
    if (command.expectedAmount === command.amount) throw new WildberriesError(400, '目标库存没有变化。');
    const amount = await expectedStock(reader, command);
    const mutation = writeRequest(command);
    if (mutation.change !== 'stock') throw invalidWildberriesResponse();
    const { change, ...request } = mutation;
    preview = { ...fields, change, before: { amount }, after: { amount: command.amount }, request };
  } else {
    if (command.price === command.expectedPrice) delete command.price;
    if (command.discount === command.expectedDiscount) delete command.discount;
    if (command.price === undefined && command.discount === undefined) throw new WildberriesError(400, '目标价格和折扣均无变化。');
    const snapshot = await cachedUniformPrice(input, sid, session, command.nmId);
    const before = snapshot ?? await readPrice(reader, command.nmId);
    if (before.price !== command.expectedPrice || before.discount !== command.expectedDiscount || before.currency !== command.currency) {
      throw new WildberriesError(409, '当前价格、币种或折扣已变化，请重新读取。');
    }
    const mutation = writeRequest(command);
    if (mutation.change !== 'price') throw invalidWildberriesResponse();
    const { change, ...request } = mutation;
    preview = { ...fields, change, before, after: { ...before, price: command.price ?? before.price, discount: command.discount ?? before.discount },
      note: note + (snapshot ? ' 当前值来自最近一次报价读取。' : '') + ' WB 可能将降幅过大的商品移入价格隔离，需检查处理结果。', request };
  }
  if (changeId && session) await setState(ticketKey(changeId), { scope: scope(input, sid, session), command, expiresAt }, expiresWindowMs);
  return preview;
}

function resultFor(
  id: string, change: StoredChange['change'], state: WildberriesChangeResult['state'], message: string, uploadId?: number,
): WildberriesChangeResult {
  return { kind: 'change-result', changeId: id, change, state, message, ...(uploadId ? { uploadId } : {}) };
}
async function checkResult(reader: WildberriesReader, command: StoredChange, attempt: WildberriesChangeResult) {
  const { changeId, change, uploadId } = attempt;
  if (command.change === 'price' && uploadId) {
    let task;
    try {
      task = (await reader.read('/api/v2/history/tasks?' + new URLSearchParams({ uploadID: String(uploadId) }), uploadStateSchema)).data;
    } catch {
      return resultFor(changeId, change, 'pending', 'WB 尚未返回可核验的上传结果，请稍后再次复查。', uploadId);
    }
    if (task.uploadID !== uploadId) throw invalidWildberriesResponse();
    if (task.status !== 3 || task.overAllGoodsNumber !== 1 || task.successGoodsNumber !== 1) {
      return resultFor(changeId, change, 'rejected', 'WB 已处理，但未确认本次商品变更成功。请核对上传任务或价格隔离。', uploadId);
    }
    await reader.pause();
  }
  const matched = command.change === 'stock'
    ? (await readStocks(reader, command.warehouseId, [command.chrtId]))[0]?.amount === command.amount
    : await readPrice(reader, command.nmId).then(row =>
        row.price === (command.price ?? command.expectedPrice)
        && row.discount === (command.discount ?? command.expectedDiscount) && row.currency === command.currency);
  return matched
    ? resultFor(changeId, change, 'verified', 'WB 当前值已回读并与目标一致。', uploadId)
    : resultFor(changeId, change, 'unknown', '当前值尚未与目标一致。请复查原操作，勿重新发送。', uploadId);
}

async function useTicket(
  input: Extract<Operation, { operation: 'confirm-change' | 'inspect-change' }>, reader: WildberriesReader, sid: string, session?: WildberriesSession,
): Promise<WildberriesChangeResult> {
  if (!session?.actor || input.environment !== 'sandbox' || !sandboxWildberriesWritesEnabled()) {
    throw new WildberriesError(403, '仅明确启用的本地 Test 沙箱支持确认，正式店铺始终禁止。');
  }
  const { changeId, change } = input;
  const key = attemptKey(changeId);
  const ticket = await getState<StoredTicket>(ticketKey(changeId));
  if (!ticket || ticket.scope !== scope(input, sid, session) || ticket.command.change !== change) {
    throw new WildberriesError(404, '当前账号、站点及令牌下没有此确认记录。');
  }
  const command = ticket.command;
  const target = targetKey(sid, command);
  const releaseIfFinal = async (result: WildberriesChangeResult) => {
    if (result.state === 'verified' || result.state === 'rejected' || result.state === 'not-sent') {
      await unlockTarget(target, changeId);
    }
    return result;
  };
  const previous = await getState<StoredAttempt>(key);
  if (input.operation === 'inspect-change') {
    if (!previous) return resultFor(changeId, change, 'not-sent', '尚未确认提交。');
    if (['verified', 'rejected', 'not-sent'].includes(previous.result.state)
      || (previous.result.state === 'submitting' && previous.startedAt > Date.now() - 65_000)) return previous.result;
    try {
      const result = await checkResult(reader, command, previous.result);
      await setState(key, { ...previous, result }, receiptWindowMs);
      return releaseIfFinal(result);
    } catch (error) {
      return resultFor(changeId, change, 'unknown',
        error instanceof WildberriesError ? error.message : '暂无法复查，请稍后重试。', previous.result.uploadId);
    }
  }
  if (previous) return previous.result;
  if (ticket.expiresAt < Date.now()) throw new WildberriesError(409, '预览已过期，请先重新读取差异。');

  const record: StoredAttempt = { result: resultFor(changeId, change, 'submitting', '正在核对并提交本次沙箱操作。'), startedAt: Date.now() };
  if (!await setState(key, record, receiptWindowMs, true)) return (await getState<StoredAttempt>(key))?.result ?? record.result;

  const persist = async (result: WildberriesChangeResult) => {
    await setState(key, { ...record, result }, receiptWindowMs);
    return releaseIfFinal(result);
  };
  let sentPossible = false;
  try {
    // Only the current target owner may perform the final pre-send comparison.
    if (!await setState(target, changeId, receiptWindowMs, true)) {
      throw new WildberriesError(409, '该 WB 目标已有近期变更，请先复查原操作。');
    }
    if (command.change === 'stock') await expectedStock(reader, command);
    else {
      const current = await readPrice(reader, command.nmId);
      if (current.price !== command.expectedPrice || current.discount !== command.expectedDiscount || current.currency !== command.currency) {
        throw new WildberriesError(409, 'WB 当前价格或折扣已变化，请重新预览。');
      }
    }
    await reader.pause();

    if (!await setState(prefix + 'quota:' + hash(sid.toLowerCase()), true, 15_000, true)) {
      throw new WildberriesError(429, '沙箱变更间隔至少 15 秒，请稍后重新预览。');
    }

    const mutation = writeRequest(command);
    const onDispatch = () => { sentPossible = true; };
    if (mutation.change === 'stock') {
      await reader.read(mutation.path, z.null(), mutation.body, { method: 'PUT', statuses: [204], onDispatch });
      await reader.pause();
      return await persist(await checkResult(reader, command, record.result));
    }
    const uploaded = await reader.read(mutation.path, uploadSchema, mutation.body, { method: 'POST', statuses: [200, 208], onDispatch });
    return await persist(resultFor(changeId, change, 'pending', 'WB 已返回上传任务。请复查处理结果和当前价格。', uploaded.data.id));
  } catch (error) {
    const message = error instanceof WildberriesError ? error.message : '请求失败，请核对原操作。';
    return persist(sentPossible
      ? resultFor(changeId, change, 'unknown', '结果未确认，勿重发。' + message)
      : resultFor(changeId, change, 'not-sent', message));
  }
}

export async function runWildberriesOperation(
  input: Operation, reader: WildberriesReader, sid: string, session?: WildberriesSession,
  order?: { id: number; deliveryType: string; crossBorderType?: 0 | 1 | null },
): Promise<WildberriesPreview> {
  switch (input.operation) {
    case 'prices': {
      const offset = input.cursor?.offset ?? 0;
      if (input.nmId !== undefined && offset !== 0) throw new WildberriesError(400, '按 WB 编号查询时不能翻页。');
            if (input.nmId === undefined && offset > 2_147_483_647 - wildberriesPageSize) {
        throw new WildberriesError(409, 'WB 价格分页已到本地支持的最大偏移量，当前目录不能标记为完整。');
      }
      const rows = await readPrices(reader, offset, input.nmId);
      await savePriceSnapshots(input, sid, session, rows);
      return { kind: 'prices', rows, next: rows.length && input.nmId === undefined ? { offset: offset + wildberriesPageSize } : null };
    }
    case 'warehouses':
      return { kind: 'warehouses', rows: await readWarehouses(reader) };
    case 'stocks':
      return { kind: 'stocks', warehouseId: input.warehouseId, rows: await readStocks(reader, input.warehouseId, input.chrtIds) };
    case 'order-label':
      return orderLabel(input, reader, order);
    case 'preview-stock-change':
    case 'preview-price-change':
      return changePreview(input, reader, sid, session);
    case 'confirm-change':
    case 'inspect-change':
      return useTicket(input, reader, sid, session);
  }
}
