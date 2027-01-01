import { describe, expect, it, vi, beforeEach } from 'vitest';
const m = vi.hoisted(() => ({ eval: vi.fn(), set: vi.fn() }));
vi.mock('../lib/redis.js', () => ({ redisDisabled: false, redis: m }));
import { acquireYandexApiPermit, recordYandexApiCooldown } from '../services/yandex-api-budget.js';
describe('Yandex shared request budget', () => {
  beforeEach(() => { vi.clearAllMocks(); m.eval.mockResolvedValue(1); m.set.mockResolvedValue('OK'); });
  it('shares credential-scoped limits across API/Worker without exposing the key', async () => {
    await acquireYandexApiPermit('synthetic-private-key', '/v2/businesses/77/warehouses');
    expect(m.eval).toHaveBeenCalledOnce(); const args = m.eval.mock.calls[0]!;
    expect(JSON.stringify(args)).not.toContain('synthetic-private-key');
    expect(args).toContain(90); expect(args).toContain(60);
  });
  it('blocks requests when quota is exhausted or Redis is unavailable', async () => {
    m.eval.mockResolvedValue(0); await expect(acquireYandexApiPermit('fixture', '/v1/businesses/77/orders')).rejects.toThrow('频率');
    m.eval.mockRejectedValue(Error('Redis unavailable')); await expect(acquireYandexApiPermit('fixture', '/v1/businesses/77/orders')).rejects.toThrow();
  });
  it('shares business concurrency even when the business uses different keys', async () => {
    await acquireYandexApiPermit('key-one', '/v2/campaigns/123/offers', '77');
    await acquireYandexApiPermit('key-two', '/v2/campaigns/456/offers', '77');
    expect(m.eval.mock.calls[0]!.slice(2, 6)).toEqual(m.eval.mock.calls[1]!.slice(2, 6));
  });
  it('keeps low-volume operation, shipment and identifier methods under official hourly limits', async () => {
    for (const [path, limit] of [['/v1/businesses/77/operations', 900], ['/v2/campaigns/123/first-mile/shipments/8/confirm', 180], ['/v2/delivery/services', 4500], ['/v2/campaigns/123/orders/7/identifiers/status', 900]] as const) {
      await acquireYandexApiPermit('fixture', path); expect(m.eval.mock.calls.at(-1)).toContain(limit);
    }
  });
  it('limits merchant price readback to at most 5000 offers per minute in addition to the shared request limit', async () => {
    await acquireYandexApiPermit('key-one', '/v2/businesses/77/offer-prices', '77');
    await acquireYandexApiPermit('key-two', '/v2/businesses/77/offer-prices', '77');
    const [first, second] = m.eval.mock.calls;
    expect(first?.[1]).toBe(6);
    expect(first?.[6]).toBe(second?.[6]);
    expect(first?.[6]).toMatch(/:minute:default-prices$/u);
    expect(first?.at(-1)).toBe(50);
  });
  it('bounds a provider Retry-After cooldown without automatically sending another request', async () => {
    await recordYandexApiCooldown('fixture', '7200');
    expect(m.eval.mock.calls[0]!.slice(1)).toEqual([1, expect.stringMatching(/:cooldown$/u), 3600000]);
  });
  it('uses the official resource window only for the verified method and request cost', async () => {
    const now = Date.now();
    const path = '/v3/businesses/77/offer-prices/update';
    const until = new Date(now + 121000).toUTCString();
    await recordYandexApiCooldown('key-one', null, '77', {
      path, method: 'POST', resourceRemaining: '20', resourceUntil: until, requestCost: 100,
    });
    const saved = m.eval.mock.calls[0]!;
    expect(saved[2]).toMatch(/:resource:POST:businesses:77:price-write$/u);
    expect(saved[3]).toBeGreaterThan(118000);
    expect(saved[3]).toBeLessThanOrEqual(121000);
    await acquireYandexApiPermit('key-two', path, '77', 'POST');
    expect(m.eval.mock.calls[1]?.[7]).toBe(saved[2]);
    await acquireYandexApiPermit('key-two', '/v2/campaigns/55/offer-prices', '77', 'POST');
    expect(m.eval.mock.calls[2]?.[7]).not.toBe(saved[2]);
    await acquireYandexApiPermit('key-two', path, '78', 'POST');
    expect(m.eval.mock.calls[3]?.[7]).not.toBe(saved[2]);
  });

  it('uses the short global cooldown for missing or implausible resource evidence', async () => {
    const path = '/v4/businesses/77/offers/stocks/update';
    for (const data of [
      { resourceRemaining: '200', resourceUntil: new Date(Date.now() + 120000).toUTCString() },
      { resourceRemaining: '0', resourceUntil: '2030-01-01T00:00:00Z' },
      { resourceRemaining: '0', resourceUntil: new Date(Date.now() - 1000).toUTCString() },
      { resourceRemaining: '0', resourceUntil: new Date(Date.now() + 100000000).toUTCString() },
      { resourceRemaining: '0', resourceUntil: null },
      { resourceRemaining: '-1', resourceUntil: new Date(Date.now() + 120000).toUTCString() },
    ]) {
      await recordYandexApiCooldown('fixture', null, '77', { path, method: 'POST', requestCost: 100, ...data });
      expect(m.eval.mock.calls.at(-1)!.slice(1)).toEqual([1, expect.stringMatching(/:cooldown$/u), 60000]);
    }
  });
});
