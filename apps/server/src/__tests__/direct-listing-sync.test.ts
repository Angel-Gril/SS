import type { PrismaClient } from '@prisma/client';
import { describe, expect, it, vi } from 'vitest';
import {
  createDirectListingSync,
  createPrismaDirectListingRepository,
  directListingSyncSchema,
  type DirectListingRepository,
} from '../services/direct-listing-sync.js';

const NOW = new Date('2026-11-11T04:00:00.000Z');

function payload(overrides: Record<string, unknown> = {}) {
  return {
    sourcePlatform: '1688',
    sourceProductId: '715234567890',
    sourceUrl: 'https://detail.1688.com/offer/715234567890.html',
    title: 'Платье миди женское',
    categoryId: 17028922,
    typeId: 93080,
    shopId: 'shop-1',
    items: [{
      offerId: '715234567890-1',
      skuKey: '粉色|M',
      productId: 6919447399,
      price: '2999',
      currency: 'RUB',
      status: 'imported',
      images: ['https://cdn.example.test/generated/a.png'],
    }],
    ...overrides,
  };
}

function repository(existing: { id: string; metadata: unknown } | null): DirectListingRepository & {
  update: ReturnType<typeof vi.fn>; create: ReturnType<typeof vi.fn>;
} {
  return {
    findBySource: vi.fn(async () => existing),
    update: vi.fn(async () => undefined),
    create: vi.fn(async () => ({ id: 'goods-new' })),
  };
}

describe('direct listing sync', () => {
  it('rejects payloads with non-https images, unknown keys, or no items', () => {
    expect(directListingSyncSchema.safeParse(payload()).success).toBe(true);
    expect(directListingSyncSchema.safeParse(payload({ items: [] })).success).toBe(false);
    expect(directListingSyncSchema.safeParse(payload({ ownerUserId: 'attacker' })).success).toBe(false);
    expect(directListingSyncSchema.safeParse(payload({
      items: [{ offerId: 'a-1', images: ['http://insecure.example.test/a.png'] }],
    })).success).toBe(false);
  });

  it('merges the direct listing into the existing collected record and keeps other metadata', async () => {
    const repo = repository({ id: 'goods-1', metadata: { publishTitleRu: 'old', watermarkApplied: true } });
    const sync = createDirectListingSync({ repository: repo, now: () => NOW });

    const result = await sync({ ownerUserId: 'owner-1', payload: directListingSyncSchema.parse(payload()) });

    expect(result).toEqual({ supplyGoodsId: 'goods-1', created: false, itemCount: 1 });
    expect(repo.findBySource).toHaveBeenCalledWith({
      ownerUserId: 'owner-1', sourcePlatform: '1688', sourceProductId: '715234567890',
    });
    expect(repo.create).not.toHaveBeenCalled();
    const update = repo.update.mock.calls[0]![0];
    expect(update.id).toBe('goods-1');
    expect(update.ownerUserId).toBe('owner-1');
    expect(update.metadata).toMatchObject({
      publishTitleRu: 'old',
      watermarkApplied: true,
      directListing: {
        syncedAt: NOW.toISOString(),
        shopId: 'shop-1',
        title: 'Платье миди женское',
        categoryId: 17028922,
        typeId: 93080,
        items: [{ offerId: '715234567890-1', productId: '6919447399', images: ['https://cdn.example.test/generated/a.png'] }],
      },
    });
  });

  it('creates a collected record when the source product was never stored in ERP', async () => {
    const repo = repository(null);
    const sync = createDirectListingSync({ repository: repo, now: () => NOW });

    const result = await sync({ ownerUserId: 'owner-1', payload: directListingSyncSchema.parse(payload()) });

    expect(result).toEqual({ supplyGoodsId: 'goods-new', created: true, itemCount: 1 });
    expect(repo.update).not.toHaveBeenCalled();
    expect(repo.create).toHaveBeenCalledWith(expect.objectContaining({
      ownerUserId: 'owner-1',
      sourcePlatform: '1688',
      sourceProductId: '715234567890',
      sourceUrl: 'https://detail.1688.com/offer/715234567890.html',
      title: 'Платье миди женское',
      images: ['https://cdn.example.test/generated/a.png'],
    }));
  });
  it('preserves same-source results across shops and batches and makes repeats a no-op', async () => {
    let existing: { id: string; metadata: unknown } | null = null;
    const repo: DirectListingRepository = {
      findBySource: async () => existing,
      create: async ({ metadata }) => (existing = { id: 'goods-1', metadata }),
      update: vi.fn(async ({ id, metadata }) => { existing = { id, metadata }; }),
    };
    const sync = createDirectListingSync({ repository: repo, now: () => NOW });
    const send = (shopId: string, offerId: string) => sync({
      ownerUserId: 'owner-1',
      payload: directListingSyncSchema.parse(payload({ shopId, items: [{ offerId }] })),
    });

    await send('shop-1', 'offer-a');
    await send('shop-2', 'offer-b');
    await send('shop-1', 'offer-c');
    await send('shop-1', 'offer-c');

    expect(repo.update).toHaveBeenCalledTimes(2);
    expect(existing).toMatchObject({
      metadata: { directListings: expect.arrayContaining([
        expect.objectContaining({ shopId: 'shop-1', items: [
          { offerId: 'offer-a', images: [] }, { offerId: 'offer-c', images: [] },
        ] }),
        expect.objectContaining({ shopId: 'shop-2', items: [{ offerId: 'offer-b', images: [] }] }),
      ]) },
    });
  });

  it('preserves known fields of an existing offer when a later batch omits them', async () => {
    const item = directListingSyncSchema.parse(payload()).items[0]!;
    const repo = repository({ id: 'goods-1', metadata: { directListing: {
      shopId: 'shop-1', title: 'old', categoryId: 17028922, typeId: 93080, items: [item],
    } } });
    const sync = createDirectListingSync({ repository: repo, now: () => NOW });
    await sync({ ownerUserId: 'owner-1', payload: directListingSyncSchema.parse(payload({
      items: [{ offerId: item.offerId, status: 'verified' }],
    })) });
    expect(repo.update).toHaveBeenCalledWith(expect.objectContaining({
      metadata: expect.objectContaining({ directListing: expect.objectContaining({
        items: [{ ...item, status: 'verified' }],
      }) }),
    }));
  });

  it('uses a parameterized per-source lock inside the same transaction as the write', async () => {
    const tx = {
      $executeRaw: vi.fn(async (_parts: TemplateStringsArray, _key: string) => 1),
      supplyGoods: {
        findFirst: vi.fn(async () => null),
        create: vi.fn(async () => ({ id: 'goods-1' })),
      },
    };
    const prisma = { $transaction: async (run: (transaction: typeof tx) => Promise<unknown>) => run(tx) };
    const sync = createDirectListingSync({ repository: createPrismaDirectListingRepository(prisma as unknown as PrismaClient) });
    await sync({ ownerUserId: 'owner-1', payload: directListingSyncSchema.parse(payload()) });
    const [parts, key] = tx.$executeRaw.mock.calls[0]!;
    expect(parts).toHaveLength(2);
    expect(parts.join('?')).toContain('pg_advisory_xact_lock(hashtextextended(?, 0))');
    expect(JSON.parse(key)).toEqual(['direct-listing-sync', 'owner-1', '1688', '715234567890']);
    expect(tx.$executeRaw.mock.invocationCallOrder[0]).toBeLessThan(tx.supplyGoods.create.mock.invocationCallOrder[0]!);
  });

});
