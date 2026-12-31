
import { describe, expect, it, vi } from 'vitest';
import type { CatalogWorkspaceProduct } from '@prisma/client';
import { defaultNoonDraft, type NoonListingRecord } from 'shared/noon-listing';
import { ProductVisionTransportError } from '../services/product-vision-transport.js';
import { createNoonListingCopyService, isNoonCopyLocallyEnabled, makeNoonCopyPreview, validateNoonCopyCandidate } from '../services/noon-listing-copy.js';
import { CatalogError } from '../services/catalog-workspace.js';
import type { AiTranslationCacheRecord } from '../services/ai-translation-cache.js';

const actor = 'owner';
const draft: NoonListingRecord = {
  id: 'listing1', catalogProductId: 'product1', productTitle: 'Desk organizer', revision: 3, sourceRevision: 1, sourceChanged: true,
  input: { ...defaultNoonDraft('sa'), category: 'home-office', brand: 'Unapproved brand',
    images: ['https://example.org/private-image.jpg'], pricing: [{ partnerSku: 'PRIVATE-SKU', amount: '39', msrp: '49' }],
    stock: [{ partnerSku: 'PRIVATE-SKU', warehouseCode: 'private-warehouse', quantity: 42 }] },
  updatedAt: '2026-01-01T00:00:00.000Z',
};
const source = { id: 'product1', ownerUserId: actor, revision: 2, title: '铝制桌面收纳盒',
  description: '铝制收纳盒。深度 10 cm。客服 test@example.org 或 +86 138-0000-0000。 https://example.org/secret other-shop.com/order',
  brand: 'Deskware', internalSku: 'PRIVATE-SKU', packageWeightG: 200 } as CatalogWorkspaceProduct;
const english = { title: 'Deskware desk organizer', description: 'An aluminum desk organizer with a depth of 10 cm.', keywords: ['aluminum desk organizer', 'desk storage box'] };
const arabic = { title: 'منظم مكتب من الألومنيوم', description: 'منظم مكتب بعمق ١٠ سم.', keywords: ['منظم مكتب'] };

function fixture() {
  const readDraft = vi.fn(async () => draft);
  const readProduct = vi.fn(async () => source);
  const localEnabled = vi.fn(() => true);
  const settings = { config: { provider: 'custom' as const, baseUrl: 'https://provider.example/v1', apiKey: 'fake-fixture-provider-key',
    model: 'fixture-model', timeoutMs: 1000 }, limit: 3, rolloutRevision: 1 };
  const loadCapability = vi.fn(async () => settings);
  const transport = vi.fn(async (_input: Parameters<ReturnType<typeof import('../services/product-vision-transport.js')['createProductVisionTransport']>>[0]): Promise<{ text: string; usage: null }> => ({ text: JSON.stringify(english), usage: null }));
  const claims = new Map<string, { id: string; hash: string; state: 'claimed' | 'replay' | 'unknown' }>();
  const cache = new Map<string, AiTranslationCacheRecord>();
  const executions = {
    claim: vi.fn(async (input: { ownerUserId: string; draftId: string; operationKey: string; clientRequestHash: string }) => {
      const key = JSON.stringify([input.ownerUserId, input.draftId, input.operationKey]);
      const existing = claims.get(key);
      if (existing) return { kind: existing.hash !== input.clientRequestHash ? 'conflict' as const
        : existing.state === 'claimed' ? 'in_progress' as const : existing.state, executionId: key };
      claims.set(key, { id: key, hash: input.clientRequestHash, state: 'claimed' });
      return { kind: 'claimed' as const, executionId: key };
    }),
    complete: vi.fn(async (id: string) => { claims.get(id)!.state = 'replay'; }),
    markUnknown: vi.fn(async (id: string) => { claims.get(id)!.state = 'unknown'; }),
    release: vi.fn(async (id: string) => { claims.delete(id); }),
  };
  const cacheStore = {
    find: vi.fn(async (query: { inputHash: string }) => cache.get(query.inputHash) ?? null),
    upsert: vi.fn(async (record: AiTranslationCacheRecord) => { cache.set(record.inputHash, record); }),
    markUsed: vi.fn(async () => {}),
  };
  const usageStore = {
    getDailySummary: vi.fn(),
    reserveDailyLimit: vi.fn(async () => ({ allowed: true, limit: 3, used: 1, remaining: 2 })),
    releaseDailyReservation: vi.fn(async () => {}),
    record: vi.fn(async () => {}),
  };
  const service = createNoonListingCopyService({ readDraft, readProduct, localEnabled,
    loadCapability, transport, executions, cacheStore, usageStore, now: () => new Date('2026-01-01T00:00:00.000Z') });
  return { service, localEnabled, readDraft, readProduct, loadCapability, transport, executions, cacheStore, usageStore };
}

async function approved(service: ReturnType<typeof createNoonListingCopyService>, language: 'en' | 'ar' = 'en') {
  const request = { revision: draft.revision, language };
  const preview = await service.preview(actor, draft.id, request);
  return { ...request, digest: preview.digest, providerDigest: preview.recipient?.digest ?? 'f'.repeat(64), approved: true as const };
}

describe('Noon approved copy candidate', () => {
  it('previews named owned facts and excludes private and commercial fields', () => {
    const prepared = makeNoonCopyPreview(draft, source, 'ar');
    expect(prepared).toMatchObject({ market: 'sa', language: 'ar', revision: 3, sourceRevision: 2,
      category: 'home-office', facts: { title: '铝制桌面收纳盒', brand: 'Deskware' } });
    expect(JSON.stringify(prepared)).not.toMatch(/PRIVATE-SKU|Unapproved brand|138-0000|test@example.org|https:|private-warehouse|private-image|other-shop\.com/);
    expect(prepared.facts.description).toContain('10 cm');
  });

  it('keeps the exact confirmed brand in a localized candidate', () => {
    const context = makeNoonCopyPreview(draft, { ...source, brand: '山川' }, 'en');
    const copy = { ...english, title: '山川 desk organizer' };
    expect(validateNoonCopyCandidate(JSON.stringify(copy), context)).toEqual(copy);
  });

  it('requires a matching local owner and a deliberate configuration without inheriting cloud authorization', () => {
    const config = { NOON_OWNER_USER_ID: actor, NOON_COPY_AI_ENABLED: '1', RUNTIME_MODE: 'local' };
    expect(isNoonCopyLocallyEnabled(actor, config)).toBe(true);
    expect(isNoonCopyLocallyEnabled('other', config)).toBe(false);
    expect(isNoonCopyLocallyEnabled(actor, { ...config, RUNTIME_MODE: 'cloud' })).toBe(false);
    expect(isNoonCopyLocallyEnabled(actor, { ...config, NOON_COPY_AI_ENABLED: undefined })).toBe(false);
  });

  it('does not load Provider settings for a disabled local rollout or wrong tenant', async () => {
    const f = fixture();
    f.localEnabled.mockReturnValue(false);
    const request = await approved(f.service);
    expect((await f.service.preview(actor, draft.id, request)).available).toBe(false);
    await expect(f.service.generate(actor, draft.id, request)).rejects.toMatchObject({ status: 403 });
    f.readDraft.mockRejectedValueOnce(new CatalogError(404, 'missing'));
    await expect(f.service.preview('other', draft.id, request)).rejects.toMatchObject({ status: 404 });
    expect(f.loadCapability).not.toHaveBeenCalled();
    expect(f.transport).not.toHaveBeenCalled();
  });

  it('sends only the approved context and permits retrieval without another Provider call', async () => {
    const f = fixture();
    const request = await approved(f.service, 'ar');
    f.transport.mockResolvedValueOnce({ text: JSON.stringify(arabic), usage: null });
    expect((await f.service.generate(actor, draft.id, request)).copy).toEqual(arabic);
    expect(f.transport).toHaveBeenCalledOnce();
    expect(f.transport).toHaveBeenCalledWith(expect.objectContaining({ images: [], prompt: expect.stringContaining('Modern Standard Arabic') }));
    expect(f.transport.mock.calls[0]![0].prompt).not.toContain('PRIVATE-SKU');
    expect(f.usageStore.reserveDailyLimit).toHaveBeenCalledWith(expect.objectContaining({ namespace: 'product_description', actorUserId: actor }));
    expect(f.usageStore.releaseDailyReservation).not.toHaveBeenCalled();
    f.localEnabled.mockReturnValue(false);
    expect(await f.service.result(actor, draft.id, request)).toMatchObject({ state: 'ready', result: { copy: arabic } });
    expect(f.transport).toHaveBeenCalledOnce();
  });

  it('does not re-submit the same saved revision and language', async () => {
    const f = fixture();
    const request = await approved(f.service);
    await expect(f.service.generate(actor, draft.id, request)).resolves.toMatchObject({ copy: english, replayed: false });
    await expect(f.service.generate(actor, draft.id, request)).resolves.toMatchObject({ copy: english, replayed: true });
    expect(f.transport).toHaveBeenCalledOnce();
    expect(f.usageStore.reserveDailyLimit).toHaveBeenCalledOnce();
  });

  it('rejects stale previews and a save during approval before sending anything', async () => {
    const f = fixture();
    const request = await approved(f.service);
    await expect(f.service.generate(actor, draft.id, { ...request, digest: 'a'.repeat(64) })).rejects.toMatchObject({ status: 409 });
    f.readDraft.mockResolvedValueOnce(draft).mockResolvedValueOnce({ ...draft, revision: 4 });
    await expect(f.service.generate(actor, draft.id, request)).rejects.toMatchObject({ status: 409 });
    expect(f.transport).not.toHaveBeenCalled();
    expect(f.usageStore.releaseDailyReservation).toHaveBeenCalledOnce();
  });

  it('reserves quota before sending, releases definite preflight failure and retains unknown attempts', async () => {
    const f = fixture();
    const request = await approved(f.service);
    f.usageStore.reserveDailyLimit.mockResolvedValueOnce({ allowed: false, limit: 3, used: 3, remaining: 0 });
    await expect(f.service.generate(actor, draft.id, request)).rejects.toMatchObject({ status: 429 });
    expect(f.transport).not.toHaveBeenCalled();
    f.transport.mockRejectedValueOnce(new ProductVisionTransportError('PRODUCT_VISION_NON_PUBLIC_ADDRESS', 'NOT_SENT'));
    await expect(f.service.generate(actor, draft.id, request)).rejects.toMatchObject({ status: 503 });
    expect(f.usageStore.releaseDailyReservation).toHaveBeenCalledOnce();
    f.transport.mockRejectedValueOnce(new ProductVisionTransportError('PRODUCT_VISION_TIMEOUT', 'UNKNOWN_OUTCOME'));
    await expect(f.service.generate(actor, draft.id, request)).rejects.toMatchObject({ status: 502 });
    expect(f.executions.markUnknown).toHaveBeenCalledOnce();
    expect(f.usageStore.releaseDailyReservation).toHaveBeenCalledOnce();
    await expect(f.service.generate(actor, draft.id, request)).rejects.toMatchObject({ status: 409 });
    expect(f.transport).toHaveBeenCalledTimes(2);
  });

  it.each([
    JSON.stringify({ ...english, other: 'unexpected' }),
    JSON.stringify({ ...english, description: 'A 50 cm desk organizer with an unsupported feature.' }),
    JSON.stringify({ ...english, keywords: ['Best deal', 'desk organizer'] }),
    JSON.stringify({ ...english, keywords: ['desk organizer', 'Desk Organizer'] }),
    JSON.stringify({ ...english, description: 'Certified. Call +1 222 333 4444 to inquire.' }),
    JSON.stringify({ ...english, description: '<b>Aluminum organizer</b>' }),
    JSON.stringify({ ...english, description: 'Open other-shop.com/order for details.' }),
    JSON.stringify({ ...english, description: 'Read ftp://media.example.com details.' }),
    JSON.stringify(arabic),
    ' '.repeat(33_000),
  ])('rejects malformed or unsafe Provider output (%#.0)', raw => {
    expect(() => validateNoonCopyCandidate(raw, makeNoonCopyPreview(draft, source, 'en'))).toThrow();
  });
});
