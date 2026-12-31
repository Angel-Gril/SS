
import { describe, expect, it, vi } from 'vitest';
import { listNoonListingBatches, prepareNoonListingBatch, saveNoonListingBatch } from '../services/noon-listing-batch.js';
import { createNoonListingBatch } from 'shared/noon-listing';
import type { CatalogWorkspaceProduct, Prisma } from '@prisma/client';

const draftKey = 'aac3c29d-439d-423a-b984-814678fe1122';
const date = new Date('2027-01-01T00:00:00Z');
const product = (id: string, revision: number, originType: string): CatalogWorkspaceProduct => ({
  id, revision, originType, brand: 'Sample maker', title: '合成商品', description: '', internalSku: 'DO-NOT-PUBLISH',
  ownerUserId: 'owner', originKey: null, originLabel: null, originRevision: null, createdAt: date, updatedAt: date,
  packageLengthMm: null, packageWidthMm: null, packageHeightMm: null, packageWeightG: null, hintData: {},
});
const body = () => createNoonListingBatch.parse({
  operationId: draftKey, market: 'ae', businessModel: 'domestic',
  items: [{ productId: 'c1', sourceRevision: 1 }, { productId: 'c2', sourceRevision: 2 }],
});

describe('批量创建 Noon 草稿', () => {
  it('prepares independent draft IDs for mixed sources without populating target SKU or stock', () => {
    const products = [product('c2', 2, 'capture'), product('c1', 1, 'manual')];
    const entries = prepareNoonListingBatch('owner', body(), products);
    expect(entries.map(row => row.catalogProductId)).toEqual(['c1', 'c2']);
    expect(entries[0]!.input).toMatchObject({ market: 'ae', stock: [], pricing: [], variants: [{ partnerSku: '', size: '' }] });
    expect(JSON.stringify(entries)).not.toContain('DO-NOT-PUBLISH');
    expect(prepareNoonListingBatch('owner', body(), products).map(row => row.id)).toEqual(entries.map(row => row.id));
    expect(prepareNoonListingBatch('other', body(), products.map(row => ({ ...row, ownerUserId: 'other' }))).map(row => row.id)).not.toEqual(entries.map(row => row.id));
  });

  it('rejects a foreign or missing source and an out of date revision for the whole batch', () => {
    expect(() => prepareNoonListingBatch('owner', body(), [product('c1', 1, 'capture')])).toThrow();
    expect(() => prepareNoonListingBatch('owner', body(), [product('c1', 1, 'manual'), { ...product('c2', 2, 'shop'), ownerUserId: 'other' }])).toThrow();
    expect(() => prepareNoonListingBatch('owner', body(), [product('c1', 2, 'manual'), product('c2', 2, 'shop')])).toThrow();
  });

  it('bounds and rejects duplicate items, invented platform IDs and sending operation flags', () => {
    for (const patch of [
      { items: [body().items[0], body().items[0]] }, { items: [] }, { items: Array(21).fill(body().items[0]) },
      { shopId: 'external' }, { publish: true }, { operationId: 'abc' },
    ]) expect(createNoonListingBatch.safeParse({ ...body(), ...patch }).success).toBe(false);
  });

  it('rechecks exact replay and does not recreate previously saved drafts', async () => {
    const products = [product('c1', 1, 'manual'), product('c2', 2, 'capture')];
    const rows = prepareNoonListingBatch('owner', body(), products).map(row => ({ ...row, createdAt: date, updatedAt: date,
      revision: 1, catalogProduct: products.find(p => p.id === row.catalogProductId) }));
    const receipt = { ownerUserId: 'owner', operationId: draftKey, request: body(), draftIds: rows.map(row => row.id), createdAt: date };
    const tx = { noonListingBatch: { findUnique: vi.fn().mockResolvedValue(receipt), create: vi.fn() },
      noonListingDraft: { findMany: vi.fn().mockResolvedValue(rows), createMany: vi.fn() }, catalogWorkspaceProduct: { findMany: vi.fn() } };
    const result = await saveNoonListingBatch(tx as unknown as Prisma.TransactionClient, 'owner', body());
    expect(result.created).toBe(false);
    expect(result.rows.map(row => row.id)).toEqual(rows.map(row => row.id));
    expect(tx.noonListingDraft.createMany).not.toHaveBeenCalled();
    expect(tx.catalogWorkspaceProduct.findMany).not.toHaveBeenCalled();
    expect(tx.noonListingBatch.create).not.toHaveBeenCalled();

    for (const change of [{ market: 'sa' as const }, { items: [body().items[0]!] }]) {
      await expect(saveNoonListingBatch(tx as unknown as Prisma.TransactionClient, 'owner', { ...body(), ...change }))
        .rejects.toMatchObject({ status: 409 });
    }
    expect(tx.noonListingDraft.findMany).toHaveBeenCalledTimes(1);
  });

  it('checks saved scope, returns only recovery metadata and preserves an incomplete batch for review', async () => {
    const ids = prepareNoonListingBatch('owner', body(), [product('c1', 1, 'manual'), product('c2', 2, 'capture')]).map(row => row.id);
    const receipt = { ownerUserId: 'owner', operationId: draftKey, request: body(), draftIds: ids, createdAt: date };
    const tx = {
      noonListingBatch: { findMany: vi.fn().mockResolvedValue([receipt]) },
      noonListingDraft: { findMany: vi.fn().mockResolvedValue([{ id: ids[0] }]) },
    };
    const result = await listNoonListingBatches('owner', tx as unknown as Prisma.TransactionClient);
    expect(result).toEqual([{ operationId: draftKey, market: 'ae', businessModel: 'domestic', expectedCount: 2,
      availableDraftIds: [ids[0]], createdAt: date.toISOString() }]);
    expect(tx.noonListingBatch.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { ownerUserId: 'owner' }, take: 10 }));
    expect(tx.noonListingDraft.findMany).toHaveBeenCalledWith({ where: { ownerUserId: 'owner', id: { in: ids } }, select: { id: true } });
    expect(JSON.stringify(result)).not.toContain('sourceRevision');
  });
});
