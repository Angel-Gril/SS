import { afterEach, expect, it, vi } from 'vitest';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { Redis } from 'ioredis';

const deps = vi.hoisted(() => ({ read: vi.fn(), binding: 'one', db: vi.fn(), redis: {} }));
vi.mock('../lib/redis.js', () => ({ redis: deps.redis, redisDisabled: false }));
vi.mock('../lib/prisma.js', () => ({ prisma: { user: { findFirst: deps.db } } }));
vi.mock('../services/market-read-source.js', () => ({
  sourcePlatform: 'sample',
  resolveMarketReadSource: async () => ({ binding: deps.binding, read: deps.read, scope: 'sample' }),
}));
afterEach(() => vi.unstubAllEnvs());

it.skipIf(!process.env.MARKET_TEST_REDIS)('guards tenant, serializes reads, preserves good rows after errors and rejects rotated credentials', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'market-'));
  const file = join(dir, 'read.json');
  const prefix = 'sserp-test:' + randomUUID() + ':';
  const client = new Redis(process.env.MARKET_TEST_REDIS!, { keyPrefix: prefix });
  deps.redis = client;
  const { marketRead } = await import('../services/market-read-sync.js');
  try {
    vi.stubEnv('RUNTIME_MODE', 'local');
    vi.stubEnv('MARKET_READ_SYNC_FILE', file);
    vi.stubEnv('MARKET_READ_SYNC_ENABLED', '0');
    await writeFile(file, JSON.stringify({ ownerUserId: 'A', platform: 'sample', source: {} }));
    expect(await marketRead('A', true)).toBeNull();
    vi.stubEnv('MARKET_READ_SYNC_ENABLED', '1');
    expect(await marketRead('B', true)).toBeNull();
    const { runScheduledMarketRead } = await import('../services/market-read-sync.js');
    expect(await runScheduledMarketRead()).toBeNull();
    expect(deps.read).not.toHaveBeenCalled();
    deps.db.mockResolvedValue({ authVersion: 1 });
    deps.read.mockResolvedValueOnce({ rows: [{ key: 'sku', stock: 0 }], hasMore: false });
    await Promise.all([marketRead('A', true), marketRead('A', true)]);
    expect(deps.read).toHaveBeenCalledTimes(1);
    const previous = await marketRead('A', false);
    expect(previous?.lastRead.rows[0].stock).toBe(0);
    const leases = await client.keys(prefix + 'market:read:*:lease');
    const lease = leases[0]!.slice(prefix.length);
    await client.del(lease);
    deps.read.mockResolvedValueOnce({ rows: [{ key: 'sku', stock: null }], hasMore: true });
    const partial = await marketRead('A', true);
    expect(partial?.lastRead.coverage).toBe('partial');
    expect(partial?.lastComplete).toEqual(previous?.lastRead);
    expect(partial?.runs[0].status).toBe('partial');
    await client.del(lease);
    deps.read.mockRejectedValueOnce(new Error('private'));
    const failed = await marketRead('A', true);
    expect(failed?.lastRead).toEqual(partial?.lastRead);
    expect(failed?.runs[0].status).toBe('unavailable');
    expect(JSON.stringify(failed)).not.toContain('private');
    await client.del(lease);
    vi.stubEnv('MARKET_READ_SYNC_AUTOMATIC', '1');
    deps.read.mockImplementationOnce(() => { deps.binding = 'two'; return { rows: [], hasMore: false }; });
    expect(await runScheduledMarketRead()).toBeNull();
    expect((await marketRead('A', false))?.lastRead).toBeNull();
    expect((await runScheduledMarketRead())?.retryAfter).toBeGreaterThan(0);
    expect(deps.read).toHaveBeenCalledTimes(4);
    await client.del(lease);
    deps.read.mockResolvedValueOnce({ rows: [{ key: 'scheduled', price: 0 }], hasMore: false });
    const scheduled = await runScheduledMarketRead();
    expect(scheduled?.automatic).toBe(true);
    expect(scheduled?.lastRead.rows).toEqual([{ key: 'scheduled', price: 0 }]);
    expect((await marketRead('A', false))?.lastRead).toEqual(scheduled?.lastRead);
    expect(deps.db).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'A', status: 'ACTIVE', parentId: null, role: { in: ['USER', 'ADMIN'] } },
    }));
    deps.db.mockResolvedValue(null);
    expect(await marketRead('A', true)).toBeNull();
    expect(await runScheduledMarketRead()).toBeNull();
    expect(deps.read).toHaveBeenCalledTimes(5);
  } finally {
    for (const key of await client.keys(prefix + 'market:read:*')) await client.del(key.slice(prefix.length));
    client.disconnect();
    await rm(file, { force: true });
    await rm(dir, { recursive: true });
  }
});
