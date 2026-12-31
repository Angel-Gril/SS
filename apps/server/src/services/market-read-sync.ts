import { createHash, randomUUID } from 'node:crypto';
import { open } from 'node:fs/promises';
import { isAbsolute } from 'node:path';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { redis, redisDisabled } from '../lib/redis.js';
import { MarketReadError } from './market-read-contract.js';
import { resolveMarketReadSource, sourcePlatform } from './market-read-source.js';

const profile = z.object({
  ownerUserId: z.string().min(1), platform: z.literal(sourcePlatform), source: z.unknown(),
  intervalMinutes: z.number().int().min(15).max(1440).default(60),
}).strict();

function enabled() {
  return process.env.RUNTIME_MODE === 'local' && process.env.MARKET_READ_SYNC_ENABLED === '1' && !redisDisabled;
}

export function marketReadAutomatic() {
  return enabled() && process.env.MARKET_READ_SYNC_AUTOMATIC === '1';
}

async function load(owner?: string) {
  const file = process.env.MARKET_READ_SYNC_FILE?.trim();
  if (!enabled() || !file || !isAbsolute(file) || /^[/\\]{2}/u.test(file)) return null;
  const handle = await open(file, 'r');
  try {
    const stat = await handle.stat();
    if (!stat.isFile() || !stat.size || stat.size > 32768) return null;
    const bytes = Buffer.alloc(stat.size + 1);
    if ((await handle.read(bytes, 0, bytes.length, 0)).bytesRead !== stat.size) return null;
    const data = profile.parse(JSON.parse(bytes.toString('utf8', 0, stat.size).replace(/^\uFEFF/u, '')));
    if (owner !== undefined && owner !== data.ownerUserId) return null;
    owner = data.ownerUserId;
    const user = await prisma.user.findFirst({
      where: { id: owner, status: 'ACTIVE', parentId: null, role: { in: ['USER', 'ADMIN'] } },
      select: { authVersion: true },
    });
    if (!user) return null;
    const source = await resolveMarketReadSource(owner, data.source);
    const key = 'market:read:' + createHash('sha256').update(JSON.stringify([
      sourcePlatform, owner, user.authVersion, source.binding, data.intervalMinutes,
    ])).digest('hex');
    const account = createHash('sha256').update(JSON.stringify([sourcePlatform, owner])).digest('hex');
    return { key, source, owner, lease: 'market:read:' + account + ':lease', minutes: data.intervalMinutes };
  } finally { await handle.close(); }
}

const save = `
if redis.call('get', KEYS[1]) ~= ARGV[1] then return 0 end
redis.call('lpush', KEYS[2], ARGV[2])
redis.call('ltrim', KEYS[2], 0, 9)
redis.call('expire', KEYS[2], 604800)
if ARGV[3] ~= '' then
  redis.call('set', KEYS[3], ARGV[3], 'EX', 604800)
  if ARGV[4] == 'success' then redis.call('set', KEYS[4], ARGV[3], 'EX', 604800) end
end
return 1`;

const snapshotSchema = z.object({
  hasMore: z.boolean(),
  rows: z.array(z.object({
    key: z.string().min(1).max(255),
    sellerSku: z.string().max(255).optional(),
    title: z.string().max(1024).optional(),
    price: z.number().finite().nonnegative().nullish(),
    currency: z.string().regex(/^[A-Z]{3}$/u).optional(),
    stock: z.number().int().nonnegative().max(2147483647).nullish(),
    warehouse: z.string().max(128).optional(),
    state: z.string().max(64).optional(),
  })).max(200).refine(rows => new Set(rows.map(row => row.key)).size === rows.length),
});

async function marketReadFor(owner: string | undefined, refresh: boolean) {
  const current = await load(owner);
  if (!current) return null;
  const { key, source, minutes, lease: lock } = current;
  const history = key + ':history';
  const snapshot = key + ':snapshot';
  const complete = key + ':complete';
  const token = randomUUID();
  if (refresh && await redis.set(lock, token, 'EX', minutes * 60, 'NX') === 'OK') {
    const at = new Date().toISOString();
    let value = '';
    let status = 'success';
    try {
      const parsed = snapshotSchema.safeParse(await source.read());
      if (!parsed.success) throw new MarketReadError('invalid-response');
      const result = parsed.data;
      if (result.hasMore || result.rows.some(row => row.stock === null || row.price === null)) status = 'partial';
      value = JSON.stringify({ at, ...result, coverage: status === 'success' ? 'complete' : 'partial' });
      if (Buffer.byteLength(value) > 524288) { value = ''; status = 'invalid-response'; }
    } catch (error) {
      status = error instanceof MarketReadError ? error.code : 'unavailable';
    }
    if ((owner === undefined && !marketReadAutomatic()) || (await load(current.owner))?.key !== key) return null;
    if (await redis.eval(save, 4, lock, history, snapshot, complete, token, JSON.stringify({ at, status }), value, status) !== 1) return null;
  }
  const [record, full, runs, ttl] = await Promise.all([
    redis.get(snapshot), redis.get(complete), redis.lrange(history, 0, 9), redis.ttl(lock),
  ]);
  return {
    scope: source.scope, retryAfter: Math.max(0, ttl), intervalMinutes: minutes, automatic: marketReadAutomatic(),
    lastRead: record ? JSON.parse(record) : null, lastComplete: full ? JSON.parse(full) : null,
    runs: runs.map((entry: string) => JSON.parse(entry)),
  };
}

export async function marketRead(owner: string, refresh: boolean) {
  if (!owner) return null;
  return marketReadFor(owner, refresh);
}

export async function runScheduledMarketRead() {
  if (!marketReadAutomatic()) return null;
  return marketReadFor(undefined, true);
}
