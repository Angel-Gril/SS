import { afterAll, beforeAll, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { createHash } from 'node:crypto';
import { acquireYandexApiPermit, recordYandexApiCooldown } from '../services/yandex-api-budget.js';
import { redis, redisDisabled } from '../lib/redis.js';

const enabled = process.env.RUN_YANDEX_RESOURCE_REDIS_TESTS === '1';
const category = randomUUID();
const root = 'yandex-api:' + createHash('sha256').update('business:' + category).digest('hex');
const path = '/v4/businesses/77/offers/stocks/update';
const other = '/v3/businesses/77/offer-prices/update';
const resourceKey = root + ':resource:POST:businesses:77:stock-write';

beforeAll(async () => {
  if (!enabled) return;
  const url = new URL(process.env.REDIS_URL ?? '');
  if (url.protocol !== 'redis:' || url.hostname !== '127.0.0.1' || url.port !== '56488' || url.pathname !== '/14' || redisDisabled) {
    throw new Error('Requires isolated loopback Redis database 14');
  }
  expect(await redis.ping()).toBe('PONG');
});
afterAll(async () => {
  if (!enabled) return;
  try {
    await redis.del(root + ':cooldown', root + ':minute', root + ':hour:business', root + ':inflight', resourceKey);
  } finally { redis.disconnect(); }
});

it.skipIf(!enabled)('keeps the longest resource cooldown across two credentials without blocking another official method', async () => {
  const evidence = { path, method: 'POST', requestCost: 100, resourceRemaining: '20' };
  await recordYandexApiCooldown('fixture-a', null, category, { ...evidence, resourceUntil: new Date(Date.now() + 120000).toUTCString() });
  const previous = await redis.pttl(resourceKey);
  expect(previous).toBeGreaterThan(118000);
  await recordYandexApiCooldown('fixture-b', null, category, { ...evidence, resourceUntil: new Date(Date.now() + 2000).toUTCString() });
  expect(await redis.pttl(resourceKey)).toBeGreaterThan(117000);
  await expect(acquireYandexApiPermit('fixture-b', path, category, 'POST')).rejects.toThrow('频率');
  const leave = await acquireYandexApiPermit('fixture-b', other, category, 'POST');
  await leave();
  expect(await redis.get(root + ':cooldown')).toBeNull();
});
