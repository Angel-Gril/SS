import { setTimeout as sleep } from 'node:timers/promises';
import { Redis } from 'ioredis';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { defaultNoonDraft, type NoonListingRecord } from 'shared/noon-listing';
import {
  createNoonSandboxListingService, createRedisNoonSandboxStore,
  type NoonSandboxListingAccount,
} from '../services/noon-sandbox-listing.js';
import { CatalogError } from '../services/catalog-workspace.js';

const enabled = process.env.RUN_NOON_SANDBOX_REDIS_TESTS === '1';
const redisURL = process.env.NOON_SANDBOX_TEST_REDIS_URL ?? '';
const owner = 'integration-owner';
const access = { ownerId: owner, sessionHash: 'f'.repeat(64) };
const binding = 'integration-account';

describe.skipIf(!enabled)('Noon sandbox Redis transaction and transient receipt', () => {
  let first: Redis;
  let second: Redis;

  beforeAll(async () => {
    const url = new URL(redisURL);
    if (url.protocol !== 'redis:' || url.hostname !== '127.0.0.1' || url.port !== '56489' ||
      url.pathname !== '/0' || url.search || url.hash || url.username || url.password) {
      throw new Error('Noon sandbox Redis integration requires the disposable local server on port 56489');
    }
    first = new Redis(redisURL, { lazyConnect: true, enableOfflineQueue: false, maxRetriesPerRequest: 0 });
    second = new Redis(redisURL, { lazyConnect: true, enableOfflineQueue: false, maxRetriesPerRequest: 0 });
    await Promise.all([first.connect(), second.connect()]);
    if (await first.dbsize() !== 0) throw new Error('Noon sandbox Redis integration requires an isolated, empty database');
  });

  afterAll(async () => {
    await Promise.all([first?.quit(), second?.quit()]);
  });

  it('serializes cross-client confirms, shares quota, and persists only a time-bounded state projection', async () => {
    const record: NoonListingRecord = {
      id: 'fixture', catalogProductId: 'catalog-fixture', productTitle: 'Internal product description',
      revision: 2, sourceRevision: 1, sourceChanged: false, updatedAt: new Date().toISOString(),
      input: {
        ...defaultNoonDraft('sa'),
        brand: 'Fixture label', category: 'apparel-shoes-sneakers',
        mediaReviewed: true, images: ['https://assets.ss-erp.com/fixture.webp'],
        variants: [{ partnerSku: 'SANDBOX-DEMO-42', size: '42' }],
        content: {
          en: { title: 'Synthetic sample shoes', description: 'Gray shoes for everyday use.', keywords: [] },
          ar: { title: 'حذاء رياضي', description: 'حذاء للاستخدام اليومي', keywords: [] },
        },
      },
    };
    const submit = vi.fn<NoonSandboxListingAccount['submit']>(async () => {
      await sleep(80);
      return { state: 'accepted', variantCount: 0 };
    });
    const make = (client: Redis) => createNoonSandboxListingService({
      async readDraft(ownerId, draftId) {
        if (ownerId !== owner) throw new CatalogError(404, 'not found');
        return { ...record, id: draftId };
      },
      account: async () => ({ mode: 'sandbox', binding, submit }),
      enabled: () => true,
      store: createRedisNoonSandboxStore(client),
    });
    const a = make(first), b = make(second);
    const prepare = async (service: typeof a, id: string) => {
      const value = await service.prepare(access, id, 2);
      if (value.state !== 'ready') throw new Error('unexpected preview state: ' + value.state);
      return { revision: 2, confirmation: value.confirmation, approved: true as const };
    };

    const cmdA = await prepare(a, 'draft-a'), cmdB = await prepare(b, 'draft-a');
    const calls = await Promise.all([a.submit(access, 'draft-a', cmdA), b.submit(access, 'draft-a', cmdB)]);
    expect(calls.map(r => r.state)).toContain('accepted');
    expect(submit).toHaveBeenCalledTimes(1);
    expect(await b.result({ ...access, sessionHash: 'a'.repeat(64) }, 'draft-a', 2)).toMatchObject({ state: 'accepted' });
    const next = await prepare(b, 'draft-b');
    await expect(b.submit(access, 'draft-b', next)).resolves.toMatchObject({ state: 'accepted' });
    const third = await prepare(a, 'draft-c');
    await expect(a.submit(access, 'draft-c', third)).rejects.toMatchObject({ status: 429 });
    expect(submit).toHaveBeenCalledTimes(2);

    const keys = (await first.scan(0, 'MATCH', 'ss-erp:{noon-static-listing-v1}:receipt:*'))[1];
    expect(keys).toHaveLength(2);
    for (const key of keys) {
      expect(await first.ttl(key)).toBeGreaterThan(86_300);
      const raw = await second.get(key);
      expect(JSON.parse(raw!)).toMatchObject({ outcome: { state: 'accepted', variantCount: 0 } });
      expect(raw).not.toMatch(/assets|sample|SKU_PARENT|owner|catalog|project|binding/u);
    }
    expect(await second.get('ss-erp:{noon-static-listing-v1}:rate')).toBe('2');
    expect(await second.ttl('ss-erp:{noon-static-listing-v1}:rate')).toBeGreaterThan(0);
  });
});
