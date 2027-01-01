
import Fastify from 'fastify';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defaultNoonDraft } from 'shared/noon-listing';
import { noonRoutes } from '../routes/noon.js';

const mocks = vi.hoisted(() => ({
  actor: {} as Record<string, unknown>, readDraft: vi.fn(), createDraft: vi.fn(), editDraft: vi.fn(), product: vi.fn(),
  requirements: vi.fn(), localClient: vi.fn(),
}));
vi.mock('../lib/auth.js', () => ({ authenticate: async (req: { user: unknown }) => { req.user = mocks.actor; } }));
vi.mock('../lib/prisma.js', () => ({ prisma: {
  catalogWorkspaceProduct: { findFirst: mocks.product },
  noonListingDraft: { findFirst: mocks.readDraft, updateMany: mocks.editDraft, create: mocks.createDraft },
}}));
vi.mock('../services/noon-config.js', () => ({
  localNoonClient: mocks.localClient, noonStatus: () => ({ mode: 'sandbox' }),
}));

let app: ReturnType<typeof Fastify>;
const base = '/api/noon/listings';
const date = new Date('2026-12-30T03:00:00Z');
const source = {
  id: 'prod1', title: '取自采集的台灯', originType: 'capture', brand: 'Example', internalSku: 'CAT-1',
  revision: 2, packageLengthMm: null, packageWidthMm: null, packageHeightMm: null, packageWeightG: null, hintData: { imageCandidates: ['https://cbu01.alicdn.com/img/demo.jpg'] },
};
const draft = {
  id: 'noon1', catalogProductId: 'prod1', catalogProduct: source,
  ownerUserId: 'owner1', input: defaultNoonDraft('sa'), sourceRevision: 2, revision: 1, updatedAt: date,
};

beforeEach(async () => {
  vi.resetAllMocks();
  mocks.actor = { role: 'USER', tokenUse: 'account_session', userId: 'owner1', effectiveUserId: 'owner1', actorUserId: 'owner1', isSubAccount: false };
  app = Fastify();
  await app.register(noonRoutes, { prefix: '/api/noon' });
});
afterEach(async () => app.close());

describe('商品库到 Noon 刊登草稿', () => {
  it('freezes the product revision and keeps source assets unreviewed', async () => {
    mocks.product.mockResolvedValue({ ...source, updatedAt: date, originRevision: date });
    mocks.createDraft.mockResolvedValue(draft);
    const res = await app.inject({ method: 'POST', url: base, payload: { productId: 'prod1', sourceRevision: 2, market: 'sa' } });
    expect(res.statusCode).toBe(201);
    expect(mocks.product).toHaveBeenCalledWith(expect.objectContaining({ where: { ownerUserId: 'owner1', id: 'prod1' } }));
    const sent = mocks.createDraft.mock.calls[0]![0].data;
    expect(sent).toMatchObject({ catalogProductId: 'prod1', sourceRevision: 2, ownerUserId: 'owner1',
      input: { market: 'sa', images: ['https://cbu01.alicdn.com/img/demo.jpg'], mediaReviewed: false, brand: 'Example' } });
    expect(sent.input.content.en.title).toBe('');
    expect(sent.input.pricing).toEqual([]);
    expect(sent.input.variants[0].partnerSku).toBe('');
    expect(mocks.localClient).not.toHaveBeenCalled();
  });

  it('prevents invalid identity, stale source copies, and concurrent edits', async () => {
    mocks.product.mockResolvedValue({ ...source, revision: 3 });
    expect((await app.inject({ method: 'POST', url: base, payload: { productId: 'prod1', sourceRevision: 2, market: 'ae' } })).statusCode).toBe(409);
    expect(mocks.createDraft).not.toHaveBeenCalled();
    mocks.readDraft.mockResolvedValue(draft);
    mocks.editDraft.mockResolvedValue({ count: 0 });
    expect((await app.inject({ method: 'PUT', url: base + '/noon1', payload: { revision: 1, input: draft.input } })).statusCode).toBe(409);
    expect(mocks.editDraft.mock.calls[0]![0].where).toMatchObject({ id: 'noon1', ownerUserId: 'owner1', revision: 1 });
    expect((await app.inject({ method: 'POST', url: base, payload: { productId: 'prod1', sourceRevision: 2, market: 'ae', shopId: 'other' } })).statusCode).toBe(400);
  });

  it('rejects a superseded account intent before selecting or creating a direct listing draft', async () => {
    const r = await app.inject({ method: 'POST', url: base, headers: { 'x-catalog-owner-id': 'other-owner' },
      payload: { market: 'ae', productId: 'prod1', sourceRevision: 2 } });
    expect(r.statusCode).toBe(409);
    expect(mocks.product).not.toHaveBeenCalled();
    expect(mocks.createDraft).not.toHaveBeenCalled();
  });
  it('cannot read a foreign draft or infer existence', async () => {
    mocks.readDraft.mockResolvedValue(null);
    expect((await app.inject(base + '/someone-else')).statusCode).toBe(404);
    expect(mocks.readDraft.mock.calls[0]![0].where).toMatchObject({ id: 'someone-else', ownerUserId: 'owner1' });
  });

  it('does offline preview by default and rejects a category/version change during an explicit lookup', async () => {
    const data = { ...draft, input: { ...draft.input, category: 'apparel-shoes-sneakers' } };
    mocks.readDraft.mockResolvedValue(data);
    const res = await app.inject({ method: 'POST', url: base + '/noon1/plan', payload: { revision: 1 } });
    expect(res.statusCode).toBe(200);
    expect(res.json().data.rules).toBe('unverified');
    expect(mocks.localClient).not.toHaveBeenCalled();
    mocks.requirements.mockResolvedValue([]);
    mocks.localClient.mockResolvedValue({ listCategoryAttributes: mocks.requirements });
    mocks.readDraft.mockResolvedValueOnce(data).mockResolvedValueOnce({ ...data, revision: 2 });
    expect((await app.inject({ method: 'POST', url: base + '/noon1/plan', payload: { revision: 1, checkOfficial: true } })).statusCode).toBe(409);
    expect(mocks.requirements).toHaveBeenCalledWith('apparel-shoes-sneakers');
  });

  it('does not contact the platform for a stale revision or an arbitrary host', async () => {
    mocks.readDraft.mockResolvedValue({ ...draft, revision: 3 });
    expect((await app.inject({ method: 'POST', url: base + '/noon1/plan', payload: { revision: 1, checkOfficial: true } })).statusCode).toBe(409);
    expect((await app.inject({ method: 'POST', url: base + '/noon1/plan', payload: { revision: 3, checkOfficial: true, url: 'https://example.org/' } })).statusCode).toBe(400);
    expect(mocks.localClient).not.toHaveBeenCalled();
  });
});
