
import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { defaultNoonDraft, type NoonListingRecord } from 'shared/noon-listing';
import { createPrismaAiTranslationCacheStore } from '../services/ai-translation-cache.js';
import { createPrismaAiUsageStore } from '../services/ai-usage.js';
import { CatalogError } from '../services/catalog-workspace.js';
import { createNoonListingCopyService } from '../services/noon-listing-copy.js';
import { createProductVisionTransport } from '../services/product-vision-transport.js';
import { createPrismaSourceListingAiCopyExecutionStore } from '../services/source-listing-ai-copy-execution.js';

const url = process.env.NOON_COPY_TEST_DATABASE_URL ?? '';
const enabled = process.env.RUN_NOON_COPY_POSTGRES_TESTS === '1';
const english = { title: 'Folding desk stand', description: 'A folding stand for use on a desk.', keywords: ['folding desk stand'] };
const arabic = { title: 'حامل مكتبي قابل للطي', description: 'حامل قابل للطي للاستخدام على المكتب.', keywords: ['حامل مكتبي'] };

describe.skipIf(!enabled)('Noon copy PostgreSQL and bounded Provider transport', () => {
  let one: PrismaClient;
  let two: PrismaClient;

  beforeAll(async () => {
    const target = new URL(url);
    if (target.hostname !== '127.0.0.1' || target.port !== '55488' || target.pathname !== '/erp_verify'
      || target.search || target.hash) throw new Error('Noon copy integration requires the isolated local ERP verify database');
    one = new PrismaClient({ datasourceUrl: url });
    two = new PrismaClient({ datasourceUrl: url });
    await one.$connect();
  });
  afterAll(async () => { await Promise.all([one?.$disconnect(), two?.$disconnect()]); });

  it('preserves a single quota reservation and durable, tenant-scoped candidate across concurrent process state', async () => {
    const fixture = randomUUID();
    const ownerId = 'noon_copy_' + fixture, otherId = 'noon_copy_other_' + fixture;
    const seed = (id: string) => one.user.create({ data: { id, phone: id, passwordHash: 'isolated-test' } });
    const [owner, other] = await Promise.all([seed(ownerId), seed(otherId)] as const);
    try {
      const product = await one.catalogWorkspaceProduct.create({
        data: { ownerUserId: owner.id, title: '折叠桌面支架', description: '可以折叠，放置于桌面', originType: 'manual' },
      });
      const listing = await one.noonListingDraft.create({ data: {
        ownerUserId: owner.id, catalogProductId: product.id, sourceRevision: product.revision,
        input: { ...defaultNoonDraft('ae'), category: 'home-office' },
      } });
      const storedUsage = createPrismaAiUsageStore(one);
      const fixtureKey = 'synthetic-noon-copy-key';
      const fakeNetwork = vi.fn<typeof fetch>(async (input, init) => {
        expect(String(input)).toBe('https://provider.example/v1/chat/completions');
        expect(init).toMatchObject({ method: 'POST', redirect: 'error', credentials: 'omit',
          headers: { Authorization: 'Bearer ' + fixtureKey } });
        const body = JSON.parse(init!.body as string);
        const isArabic = body.messages[1].content[0].text.includes('Modern Standard Arabic');
        expect(body.messages[1].content).toHaveLength(1);
        expect(body.messages[1].content[0].text).not.toContain(owner.id);
        return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(isArabic ? arabic : english) } }],
          usage: { prompt_tokens: 30, completion_tokens: 14, total_tokens: 44 } }),
        { status: 200, headers: { 'Content-Type': 'application/json' } });
      });
      const transport = createProductVisionTransport({ allowTextOnly: true, fetch: fakeNetwork,
        lookup: async hostname => {
          expect(hostname).toBe('provider.example');
          return [{ address: '1.1.1.1', family: 4 }];
        },
      });
      function makeService(client: PrismaClient) {
        return createNoonListingCopyService({
          async readDraft(id, draftId) {
            const row = await client.noonListingDraft.findFirst({ where: { id: draftId, ownerUserId: id }, include: { catalogProduct: true } });
            if (!row) throw new CatalogError(404, 'missing');
            return { id: row.id, catalogProductId: row.catalogProductId, productTitle: row.catalogProduct.title, revision: row.revision,
              sourceRevision: row.sourceRevision, sourceChanged: row.sourceRevision !== row.catalogProduct.revision,
              input: row.input as NoonListingRecord['input'], updatedAt: row.updatedAt.toISOString() };
          },
          async readProduct(id, productId) {
            const row = await client.catalogWorkspaceProduct.findFirst({ where: { id: productId, ownerUserId: id } });
            if (!row) throw new CatalogError(404, 'missing');
            return row;
          },
          localEnabled: () => true,
          loadCapability: async () => ({ limit: 1, rolloutRevision: 1,
            config: { provider: 'custom', baseUrl: 'https://provider.example/v1', apiKey: fixtureKey, model: 'mock-model', timeoutMs: 4000 } }),
          transport, executions: createPrismaSourceListingAiCopyExecutionStore({ client: client as never }),
          cacheStore: createPrismaAiTranslationCacheStore(client), usageStore: createPrismaAiUsageStore(client),
        });
      }

      const initial = makeService(one), concurrent = makeService(two);
      const en = { revision: listing.revision, language: 'en' as const };
      const plan = await initial.preview(owner.id, listing.id, en);
      const request = { ...en, digest: plan.digest, providerDigest: plan.recipient!.digest, approved: true as const };
      await expect(concurrent.preview(other.id, listing.id, en)).rejects.toMatchObject({ status: 404 });
      const results = await Promise.allSettled([initial.generate(owner.id, listing.id, request), concurrent.generate(owner.id, listing.id, request)]);
      expect(results.some(result => result.status === 'fulfilled' && !result.value.replayed)).toBe(true);
      expect(fakeNetwork).toHaveBeenCalledTimes(1);
      await expect(concurrent.result(owner.id, listing.id, request)).resolves.toMatchObject({ state: 'ready', result: { copy: english, replayed: true } });
      await expect(concurrent.result(other.id, listing.id, request)).rejects.toMatchObject({ status: 404 });
      expect((await storedUsage.getDailySummary({ actorUserId: owner.id, namespace: 'product_description' })).totalTokens).toBe(44);
      const another = await initial.preview(owner.id, listing.id, { ...en, language: 'ar' });
      await expect(concurrent.generate(owner.id, listing.id, {
        ...request, language: 'ar', digest: another.digest, providerDigest: another.recipient!.digest,
      })).rejects.toMatchObject({ status: 429 });
      expect(fakeNetwork).toHaveBeenCalledTimes(1);
      expect(await two.noonListingDraft.findUnique({ where: { id: listing.id } })).toMatchObject({ revision: 1, input: { content: { en: { title: '' }, ar: { title: '' } } } });
    } finally {
      await one.user.deleteMany({ where: { id: { in: [owner.id, other.id] } } });
      await one.sourceListingAiCopyExecution.deleteMany({ where: { ownerUserId: owner.id } });
      await one.aiUsageDaily.deleteMany({ where: { actorUserId: owner.id } });
      await one.aiUsageQuotaDaily.deleteMany({ where: { actorUserId: owner.id } });
    }
  });
});
