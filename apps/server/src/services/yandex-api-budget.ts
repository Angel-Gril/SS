import { createHash } from 'node:crypto';
import { redis, redisDisabled } from '../lib/redis.js';

const budgetScript = `
if redis.call('EXISTS',KEYS[1],KEYS[6]) > 0 then return 0 end
redis.call('ZREMRANGEBYSCORE',KEYS[4],'-inf',ARGV[3])
if redis.call('ZCARD',KEYS[4]) >= 4 then return 0 end
local minute=tonumber(redis.call('GET',KEYS[2]) or '0')
local hour=tonumber(redis.call('GET',KEYS[3]) or '0')
if minute >= tonumber(ARGV[1]) or hour >= tonumber(ARGV[2]) then return 0 end
local priceReadLimit=tonumber(ARGV[5])
if priceReadLimit > 0 then
  local now=redis.call('TIME')
  local millis=tonumber(now[1])*1000+math.floor(tonumber(now[2])/1000)
  redis.call('ZREMRANGEBYSCORE',KEYS[5],'-inf',millis-60000)
  if redis.call('ZCARD',KEYS[5]) >= priceReadLimit then return 0 end
  redis.call('ZADD',KEYS[5],millis,ARGV[4])
  redis.call('EXPIRE',KEYS[5],60)
end
if redis.call('INCR',KEYS[2]) == 1 then redis.call('EXPIRE',KEYS[2],60) end
if redis.call('INCR',KEYS[3]) == 1 then redis.call('EXPIRE',KEYS[3],3600) end
redis.call('ZADD',KEYS[4],tonumber(ARGV[3])+35000,ARGV[4])
redis.call('EXPIRE',KEYS[4],40)
return 1`;
function localOnly() {
  if (!redisDisabled) return false;
  if (process.env.NODE_ENV === 'production' || process.env.RUNTIME_MODE === 'cloud') throw new Error('云端 Yandex API 请求必须使用真实 Redis 额度');
  return true;
}
const key = (apiKey: string, businessId?: string) => 'yandex-api:' + createHash('sha256').update(businessId ? `business:${businessId}` : `credential:${apiKey}`).digest('hex');
/** Shared conservative ceilings, stricter than current official per-method maxima. */
export async function acquireYandexApiPermit(apiKey: string, path: string, businessId?: string, method = 'GET') {
  if (localOnly()) return async () => undefined;
  const root = key(apiKey, businessId);
  const family = /\/first-mile\//u.test(path) ? 'shipments' : /\/identifiers\/status$/u.test(path) ? 'identifiers'
    : /\/(?:warehouses|settings|token)$/u.test(path) ? 'settings' : /\/operations$/u.test(path) ? 'operations'
    : path === '/v2/delivery/services' ? 'delivery-directory' : 'business';
  const hourly = ({ settings: 90, operations: 900, identifiers: 900, shipments: 180, 'delivery-directory': 4500, business: 9000 })[family];
  const lease = createHash('sha256').update(`${process.pid}:${Date.now()}:${Math.random()}`).digest('hex');
  // getDefaultPrices permits 5,000 returned offers per minute at the lowest tier.
  // The only ERP caller caps an explicit SKU list at 100 offers per request.
  const priceReadLimit = /^\/v2\/businesses\/\d+\/offer-prices$/u.test(path) ? 50 : 0;
  const ok = await redis.eval(budgetScript, 6, root + ':cooldown', root + ':minute', root + ':hour:' + family,
    root + ':inflight', root + ':minute:default-prices', resourceKey(root, path, method) ?? root + ':cooldown', 60, hourly, Date.now(), lease, priceReadLimit);
  if (Number(ok) !== 1) throw new Error('Yandex API 请求频率已达上限，请稍后核对原请求');
  return async () => { await redis.zrem(root + ':inflight', lease); };
}
const resources = [
  [/^\/v3\/(businesses)\/(\d{1,16})\/offer-prices\/update$/u, 'price-write'],
  [/^\/v4\/(businesses)\/(\d{1,16})\/offers\/stocks\/update$/u, 'stock-write'],
  [/^\/v2\/(businesses|campaigns)\/(\d{1,16})\/offer-prices$/u, 'price-read'],
  [/^\/v[23]\/(businesses|campaigns)\/(\d{1,16})\/offers\/stocks$/u, 'stock-read'],
] as const;

function resourceKey(root: string, path: string, method: string) {
  if (method !== 'POST') return null;
  for (const [pattern, name] of resources) {
    const match = pattern.exec(path);
    if (match) return [root + ':resource', method, match[1], match[2], name].join(':');
  }
  return null;
}

type ResourceEvidence = {
  path: string; method: string; resourceRemaining: string | null; resourceUntil: string | null; requestCost?: number;
};
const extendCooldown = `
if redis.call('PTTL',KEYS[1]) < tonumber(ARGV[1]) then
  redis.call('PSETEX',KEYS[1],ARGV[1],'1')
end
return 1`;

const maxResourceMs = 86_400_000;
function resourceDelay(evidence: ResourceEvidence, now: number) {
  if (!evidence.resourceRemaining || !/^\d{1,9}$/u.test(evidence.resourceRemaining) || !evidence.resourceUntil
    || !/^(?:[A-Za-z]{3}, )?\d{1,2} [A-Za-z]{3} \d{2}(?:\d{2})? \d{2}:\d{2}(?::\d{2})? (?:GMT|UTC|[+-]\d{4})$/u.test(evidence.resourceUntil)) return 0;
  const remaining = Number(evidence.resourceRemaining);
  const cost = evidence.requestCost;
  if (remaining !== 0 && (cost === undefined || !Number.isSafeInteger(cost) || cost < 1 || cost > 100 || remaining >= cost)) return 0;
  const ms = Date.parse(evidence.resourceUntil) - now;
  return Number.isFinite(ms) && ms > 0 && ms <= maxResourceMs ? ms : 0;
}

export async function recordYandexApiCooldown(apiKey: string, retryAfter: string | null, businessId?: string, evidence?: ResourceEvidence) {
  if (localOnly()) return;
  const root = key(apiKey, businessId);
  const now = Date.now();
  if (evidence) {
    const scoped = resourceKey(root, evidence.path, evidence.method);
    const ms = resourceDelay(evidence, now);
    if (scoped && ms > 0) {
      await redis.eval(extendCooldown, 1, scoped, ms);
      return;
    }
  }
  const value = retryAfter && retryAfter.length <= 100 ? retryAfter : '';
  const seconds = /^\d{1,10}$/u.test(value) ? Number(value)
    : value && Number.isFinite(Date.parse(value)) ? Math.ceil((Date.parse(value) - now) / 1000) : 60;
  await redis.eval(extendCooldown, 1, root + ':cooldown', Math.min(3600, Math.max(1, seconds)) * 1000);
}
