import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Prisma } from '@prisma/client';
import { getNoonMapping, rememberNoonMapping } from '../services/noon-category-mapping.js';
import { defaultNoonDraft } from 'shared/noon-listing';

const db = vi.hoisted(() => ({ draft: vi.fn(), find: vi.fn(), create: vi.fn(), transaction: vi.fn() }));
const remote = vi.hoisted(() => ({ categories: vi.fn(), mode: 'live-readonly', binding: 'synthetic-a' }));
vi.mock('../lib/prisma.js', () => ({ prisma: {
  noonListingDraft: { findFirst: db.draft },
  noonCategoryMapping: { findUnique: db.find, upsert: db.create },
  $transaction: db.transaction,
}}));
vi.mock('../services/noon-config.js', () => ({
  noonStatus: () => ({ mode: remote.mode }),
  localNoonClient: async () => ({ listCategories: remote.categories, sandboxListingBinding: () => remote.binding }),
}));

const now = new Date('2027-01-01T00:00:00Z');
const draft = {
  id: 'draft-1', ownerUserId: 'owner', revision: 7, sourceRevision: 3,
  input: { ...defaultNoonDraft('ae'), category: 'home-lighting-lamps' },
  catalogProduct: { originType: 'capture', originLabel: '1688', revision: 3, hintData: { category: ['家居', '照明灯具'] } },
};

describe('Noon tenant category suggestions', () => {
  beforeEach(() => { vi.resetAllMocks(); remote.mode = 'live-readonly'; remote.binding = 'synthetic-a'; });
  it('only returns an equal source taxonomy, market, model and Noon binding', async () => {
    db.draft.mockResolvedValue(draft);
    db.find.mockImplementation(async ({ where }: { where: { ownerUserId_scopeKey: { scopeKey: string } } }) => ({
      category: 'home-lighting-lamps', updatedAt: now, scopeKey: where.ownerUserId_scopeKey.scopeKey,
    }));
    const original = await getNoonMapping('owner', draft.id);
    expect(original.suggestion).toEqual({ category: 'home-lighting-lamps', checkedAt: now.toISOString() });
    const keyOf = () => db.find.mock.calls.at(-1)?.[0].where.ownerUserId_scopeKey.scopeKey;
    const key = keyOf();
    for (const mod of [
      { input: { ...draft.input, market: 'sa' } },
      { input: { ...draft.input, businessModel: 'global' } },
      { catalogProduct: { ...draft.catalogProduct, hintData: { category: ['照明灯具'] } } },
    ]) {
      db.draft.mockResolvedValueOnce({ ...draft, ...mod });
      await getNoonMapping('owner', draft.id);
      expect(keyOf()).not.toBe(key);
    }
    remote.binding = 'synthetic-b';
    await getNoonMapping('owner', draft.id);
    expect(keyOf()).not.toBe(key);
    remote.binding = 'synthetic-a';
    expect(JSON.stringify(original)).not.toMatch(/scopeKey|synthetic|owner/);
    expect(db.draft).toHaveBeenCalledWith(expect.objectContaining({ where: { ownerUserId: 'owner', id: 'draft-1' } }));
    expect(remote.categories).not.toHaveBeenCalled();
  });

  it('does not store or suggest a mapping from an incompatible source, old revision or sandbox', async () => {
    db.draft.mockResolvedValueOnce(null);
    await expect(getNoonMapping('other', draft.id)).rejects.toMatchObject({ status: 404 });
    db.draft.mockResolvedValueOnce({ ...draft, catalogProduct: { ...draft.catalogProduct, originType: 'manual' } });
    expect((await getNoonMapping('owner', draft.id)).suggestion).toBeNull();
    db.draft.mockResolvedValueOnce({ ...draft, sourceRevision: 2 });
    await expect(rememberNoonMapping('owner', draft.id, draft.revision)).rejects.toMatchObject({ status: 409 });
    db.draft.mockResolvedValueOnce(draft);
    remote.mode = 'sandbox';
    await expect(rememberNoonMapping('owner', draft.id, draft.revision)).rejects.toMatchObject({ status: 409 });
    remote.mode = 'live-readonly';
    expect(db.create).not.toHaveBeenCalled();
    expect(remote.categories).not.toHaveBeenCalled();
  });

  it('requires a saved draft revision and verified directory, then checks config and ownership again before saving', async () => {
    db.draft.mockResolvedValue(draft);
    db.transaction.mockImplementation(async (run: (tx: unknown) => unknown) => await run({
      noonListingDraft: { findFirst: db.draft },
      noonCategoryMapping: { upsert: db.create },
    } as unknown as Prisma.TransactionClient));
    db.create.mockResolvedValue({ category: draft.input.category, updatedAt: now });
    await expect(rememberNoonMapping('owner', draft.id, 6)).rejects.toMatchObject({ status: 409 });
    remote.categories.mockResolvedValueOnce({ categories: ['home-lights-different'] });
    await expect(rememberNoonMapping('owner', draft.id, 7)).rejects.toMatchObject({ status: 409 });
    remote.categories.mockResolvedValueOnce({ categories: ['home-lighting-lamps'] });
    db.draft.mockResolvedValueOnce(draft).mockResolvedValueOnce({ ...draft, revision: 8 });
    await expect(rememberNoonMapping('owner', draft.id, 7)).rejects.toMatchObject({ status: 409 });
    expect(db.create).not.toHaveBeenCalled();
    remote.categories.mockResolvedValueOnce({ categories: ['home-lighting-lamps'] });
    expect(await rememberNoonMapping('owner', draft.id, 7)).toMatchObject({ category: 'home-lighting-lamps' });
    expect(db.create).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      create: expect.objectContaining({ ownerUserId: 'owner', category: 'home-lighting-lamps' }),
      update: { category: 'home-lighting-lamps' },
    }));
    expect(JSON.stringify(db.create.mock.calls)).not.toMatch(/synthetic|price|stock|sku/);
  });
});
