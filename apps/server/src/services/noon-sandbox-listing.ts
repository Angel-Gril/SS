import { createHash, randomUUID } from 'node:crypto';
import { z } from 'zod';
import { publicImageCandidate } from 'shared/catalog-workspace';
import type { NoonListingInput, NoonListingRecord } from 'shared/noon-listing';
import {
  noonSandboxContentEndpoint, noonSandboxContentRequest, noonSandboxOutcome, type noonSandboxConfirmRequest,
  type NoonSandboxContentBody, type NoonSandboxIssue, type NoonSandboxOutcome,
  type NoonSandboxPreview, type NoonSandboxReceipt, type NoonSandboxResult,
} from 'shared/noon-sandbox-listing';
import { redis, redisDisabled } from '../lib/redis.js';
import { CatalogError } from './catalog-workspace.js';
import { localNoonClient, noonStatus } from './noon-config.js';
import { getNoonListing } from './noon-listing-store.js';

const contentLimit = 96 * 1024;
const ticketTtl = 5 * 60;
const receiptTtl = 24 * 60 * 60;
const pendingWindowMs = 25_000;
const redisPrefix = 'ss-erp:{noon-static-listing-v1}:';
const digest = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');

export type NoonSandboxAccess = { ownerId: string; sessionHash: string };
export type NoonSandboxListingAccount = {
  mode: 'sandbox';
  binding: string;
  submit(payload: NoonSandboxContentBody): Promise<NoonSandboxOutcome>;
};
type Keys = { ticket: string; receipt: string; scope: string };
type Reserve = { keys: Keys; expectedTicket: string; pending: string };
export type NoonSandboxStore = {
  writeTicket(value: { key: string; ticket: string }): Promise<void>;
  readTicket(key: string): Promise<string | null>;
  readReceipt(key: string): Promise<string | null>;
  reserve(value: Reserve): Promise<'reserved' | 'existing' | 'mismatch' | 'limited'>;
  complete(value: { key: string; pending: string; result: string }): Promise<boolean>;
};
type Dependencies = {
  readDraft(ownerId: string, draftId: string): Promise<NoonListingRecord>;
  account(ownerId: string): Promise<NoonSandboxListingAccount>;
  store: NoonSandboxStore;
  enabled(ownerId: string): boolean;
  now?: () => number;
};

export function isNoonSandboxListingMode(ownerId: string, mode: string, noRedis: boolean, env = process.env) {
  return mode === 'sandbox' && env.RUNTIME_MODE === 'local' && env.NOON_API_MODE === 'sandbox'
    && env.NOON_SANDBOX_LISTING_ENABLED === '1' && Boolean(ownerId) && env.NOON_OWNER_USER_ID === ownerId
    && !noRedis && env.REDIS_DISABLED !== '1' && env.REDIS_DISABLED !== 'true';
}

export function buildNoonSandboxContent(input: NoonListingInput): { payload: NoonSandboxContentBody | null; issues: NoonSandboxIssue[] } {
  const images = input.images.map((raw, index) => ({ url: publicImageCandidate(raw) ?? '', sort: index + 1 }));
  const parsed = noonSandboxContentRequest.safeParse({
    brand: input.brand,
    category: input.category,
    skus: input.variants.map(item => ({ partner_sku: item.partnerSku, ...(item.size ? { size: item.size } : {}) })),
    images,
    attributes: {
      product_title: { values: [
        { value: input.content.en.title, language: 'LANGUAGE_EN' },
        { value: input.content.ar.title, language: 'LANGUAGE_AR' },
      ] },
      long_description: { values: [
        { value: input.content.en.description, language: 'LANGUAGE_EN' },
        { value: input.content.ar.description, language: 'LANGUAGE_AR' },
      ] },
    },
  });
  const issues: NoonSandboxIssue[] = [];
  if (!input.mediaReviewed) issues.push({ field: 'images', message: '请先核对图片地址和使用权' });
  if (!parsed.success) {
    const fields = new Map([
      ['skus', '请核对卖家 SKU，不可重复，多变体需填写各自的尺码'],
      ['brand', '请填写有效品牌'],
      ['category', '请填写目标类目编码'],
      ['images', '请提供不带签名参数且不重复的 HTTPS 图片'],
      ['attributes', '请完整填写纯文本的英文和阿语标题、描述'],
    ]);
    for (const field of new Set(parsed.error.issues.map(issue => String(issue.path[0] ?? 'payload')))) {
      issues.push({ field, message: fields.get(field) ?? '商品内容格式不正确' });
    }
  } else if (Buffer.byteLength(JSON.stringify(parsed.data), 'utf8') > contentLimit) {
    issues.push({ field: 'payload', message: '用于静态沙箱的商品内容报文过长' });
  }
  return { payload: parsed.success && !issues.length ? parsed.data : null, issues };
}

const ticketSchema = z.object({
  digest: z.string().regex(/^[a-f0-9]{64}$/u),
  expiresAt: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
}).strict();
const storedReceipt = z.object({
  outcome: z.union([noonSandboxOutcome, z.object({ state: z.literal('pending') }).strict()]),
  requestedAt: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
}).strict();

function lookupKeys(access: NoonSandboxAccess, draftId: string, revision: number, confirmation = '') {
  const id = digest([access.ownerId, draftId, revision]);
  return {
    ticket: redisPrefix + 'ticket:' + digest([id, confirmation]),
    receipt: redisPrefix + 'receipt:' + id,
    scope: redisPrefix + 'rate',
  };
}

function confirmationDigest(access: NoonSandboxAccess, draftId: string, revision: number, binding: string, payload: NoonSandboxContentBody) {
  return digest(['static-content-v1', access.ownerId, access.sessionHash, draftId, revision, binding, payload]);
}

export function createNoonSandboxListingService(options: Dependencies) {
  const now = options.now ?? Date.now;

  async function draftFor(access: NoonSandboxAccess, draftId: string, revision: number) {
    const draft = await options.readDraft(access.ownerId, draftId);
    if (draft.id !== draftId || draft.revision !== revision) throw new CatalogError(409, '草稿版本已更新，请重新打开');
    return draft;
  }

  async function redisCall<T>(action: () => Promise<T>): Promise<T> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([action(), new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('Redis call timed out')), 3000);
        timer.unref();
      })]);
    } catch { throw new CatalogError(503, '沙箱确认记录暂不可用，未启动新的提交'); }
    finally { clearTimeout(timer); }
  }

  async function getReceipt(key: string, revision: number): Promise<NoonSandboxReceipt | null> {
    const raw = await redisCall(() => options.store.readReceipt(key));
    if (!raw) return null;
    try {
      const { outcome, requestedAt } = storedReceipt.parse(JSON.parse(raw));
      return {
        ...(outcome.state === 'pending' && now() - requestedAt >= pendingWindowMs ? { state: 'unknown' as const } : outcome),
        revision, requestedAt,
      };
    } catch { throw new CatalogError(503, '沙箱回执无法读取，未启动新的提交'); }
  }

  return {
    async prepare(access: NoonSandboxAccess, draftId: string, revision: number): Promise<NoonSandboxPreview> {
      const draft = await draftFor(access, draftId, revision);
      if (!options.enabled(access.ownerId)) return { state: 'disabled', revision };
      const { receipt } = lookupKeys(access, draftId, revision);
      const prior = await getReceipt(receipt, revision);
      if (prior) return { state: 'existing', revision, receipt: prior };
      const { payload, issues } = buildNoonSandboxContent(draft.input);
      if (!payload) return { state: 'incomplete', revision, issues };
      const account = await options.account(access.ownerId);
      if (account.mode !== 'sandbox' || !options.enabled(access.ownerId)) {
        throw new CatalogError(403, '只允许在本机 Noon 静态沙箱进行内容联调');
      }
      const confirmation = randomUUID();
      const keys = lookupKeys(access, draftId, revision, confirmation);
      const expiresAt = now() + ticketTtl * 1000;
      const ticket = JSON.stringify({ digest: confirmationDigest(access, draftId, revision, account.binding, payload), expiresAt });
      await redisCall(() => options.store.writeTicket({ key: keys.ticket, ticket }));
      return { state: 'ready', revision, confirmation, expiresAt, endpoint: noonSandboxContentEndpoint, payload };
    },
    async result(access: NoonSandboxAccess, draftId: string, revision: number): Promise<NoonSandboxResult> {
      await draftFor(access, draftId, revision);
      return await getReceipt(lookupKeys(access, draftId, revision).receipt, revision) ?? { state: 'not_run', revision };
    },
    async submit(access: NoonSandboxAccess, draftId: string, command: z.infer<typeof noonSandboxConfirmRequest>): Promise<NoonSandboxReceipt> {
      const { revision, confirmation } = command;
      const draft = await draftFor(access, draftId, revision);
      if (!options.enabled(access.ownerId)) throw new CatalogError(403, '本机沙箱联调未启用');
      const keys = lookupKeys(access, draftId, revision, confirmation);
      const prior = await getReceipt(keys.receipt, revision);
      if (prior) return prior;
      const rawTicket = await redisCall(() => options.store.readTicket(keys.ticket));
      if (!rawTicket) {
        // The other confirmer may have consumed the ticket after this request first read the receipt.
        const receipt = await getReceipt(keys.receipt, revision);
        if (receipt) return receipt;
        throw new CatalogError(409, '沙箱确认已失效，请重新打开报文预览');
      }
      let ticket: z.infer<typeof ticketSchema>;
      try { ticket = ticketSchema.parse(JSON.parse(rawTicket)); }
      catch { throw new CatalogError(409, '沙箱确认已失效，请重新打开报文预览'); }
      if (ticket.expiresAt <= now()) throw new CatalogError(409, '沙箱确认已过期，请重新打开报文预览');
      const { payload } = buildNoonSandboxContent(draft.input);
      if (!payload) throw new CatalogError(409, '草稿内容有变化，请重新打开报文预览');
      const account = await options.account(access.ownerId);
      if (account.mode !== 'sandbox' || !options.enabled(access.ownerId)) throw new CatalogError(403, '本机沙箱联调未启用');
      if (ticket.digest !== confirmationDigest(access, draftId, revision, account.binding, payload)) {
        throw new CatalogError(409, '草稿、会话或本机连接已变化，请重新确认沙箱报文');
      }
      const requestedAt = now();
      if (ticket.expiresAt <= requestedAt) throw new CatalogError(409, '沙箱确认已过期，请重新打开报文预览');
      const pending = JSON.stringify({ outcome: { state: 'pending' }, requestedAt });
      const reservation = await redisCall(() => options.store.reserve({ keys, expectedTicket: rawTicket, pending }));
      if (reservation === 'existing') {
        const result = await getReceipt(keys.receipt, revision);
        if (result) return result;
        throw new CatalogError(409, '回执已过期，请重新打开草稿');
      }
      if (reservation === 'limited') throw new CatalogError(429, '本机沙箱额度暂时用完，请稍后重新确认');
      if (reservation !== 'reserved') throw new CatalogError(409, '沙箱确认已失效，请重新打开报文预览');

      let outcome: NoonSandboxOutcome = { state: 'not_sent', reason: 'unavailable' };
      // Use only the frozen body. Re-read before dispatch so a modified draft is not silently submitted.
      let dispatchAccount: NoonSandboxListingAccount | undefined;
      try {
        const latest = await draftFor(access, draftId, revision);
        const checked = buildNoonSandboxContent(latest.input).payload;
        if (checked && options.enabled(access.ownerId) && ticket.digest === confirmationDigest(access, draftId, revision, account.binding, checked)) {
          const current = await options.account(access.ownerId);
          if (current.mode === 'sandbox' && current.binding === account.binding && options.enabled(access.ownerId)) {
            dispatchAccount = current;
          }
        }
      } catch { /* No outbound request, keep a local diagnostic receipt. */ }
      if (dispatchAccount) {
        try {
          const parsed = noonSandboxOutcome.safeParse(await dispatchAccount.submit(payload));
          outcome = parsed.success ? parsed.data : { state: 'unknown' };
        } catch { outcome = { state: 'unknown' }; }
      }
      try {
        if (!await redisCall(() => options.store.complete({ key: keys.receipt, pending, result: JSON.stringify({ outcome, requestedAt }) }))) {
          return { state: 'unknown', revision, requestedAt };
        }
      } catch { return { state: 'unknown', revision, requestedAt }; }
      return { ...outcome, revision, requestedAt };
    },
  };
}

type RedisCommands = {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ex: 'EX', ttl: number, nx: 'NX'): Promise<string | null>;
  eval(script: string, count: number, ...args: Array<string | number>): Promise<unknown>;
};

export function createRedisNoonSandboxStore(client: RedisCommands): NoonSandboxStore {
  const reserve = [
    "if redis.call('EXISTS', KEYS[2]) == 1 then return 2 end",
    "if redis.call('GET', KEYS[1]) ~= ARGV[1] then return 3 end",
    "local total = tonumber(redis.call('GET', KEYS[3]) or '0')",
    "if not total then return -1 end",
    "if total >= 2 then return 4 end",
    "local next = redis.call('INCR', KEYS[3])",
    "if next == 1 then redis.call('EXPIRE', KEYS[3], 60) end",
    "redis.call('SET', KEYS[2], ARGV[2], 'EX', ARGV[3])",
    "redis.call('DEL', KEYS[1])",
    'return 1',
  ].join('\n');
  const complete = [
    "if redis.call('GET', KEYS[1]) ~= ARGV[1] then return 0 end",
    "redis.call('SET', KEYS[1], ARGV[2], 'KEEPTTL')",
    'return 1',
  ].join('\n');

  return {
    async writeTicket({ key, ticket }) {
      if (await client.set(key, ticket, 'EX', ticketTtl, 'NX') !== 'OK') throw new Error('ticket store unavailable');
    },
    readTicket: key => client.get(key),
    readReceipt: key => client.get(key),
    async reserve({ keys, expectedTicket, pending }) {
      const outcome = await client.eval(reserve, 3, keys.ticket, keys.receipt, keys.scope, expectedTicket, pending, receiptTtl);
      if (outcome === 1) return 'reserved';
      if (outcome === 2) return 'existing';
      if (outcome === 3) return 'mismatch';
      if (outcome === 4) return 'limited';
      throw new Error('reservation unavailable');
    },
    async complete({ key, pending, result }) {
      return await client.eval(complete, 1, key, pending, result) === 1;
    },
  };
}

export type NoonSandboxListingService = ReturnType<typeof createNoonSandboxListingService>;
export function defaultNoonSandboxListingService() {
  const enabled = (ownerId: string) => isNoonSandboxListingMode(ownerId, noonStatus(ownerId).mode, redisDisabled);
  return createNoonSandboxListingService({
    readDraft: getNoonListing,
    enabled,
    async account(ownerId) {
      if (!enabled(ownerId)) throw new CatalogError(403, '本机沙箱联调未启用');
      const client = await localNoonClient(ownerId, 'sandbox');
      const binding = client.sandboxListingBinding();
      return { mode: 'sandbox', binding, submit: payload => {
        if (!enabled(ownerId)) return Promise.resolve({ state: 'not_sent', reason: 'unavailable' });
        return client.checkSandboxListingContent(payload, binding);
      } };
    },
    store: createRedisNoonSandboxStore(redis),
  });
}
