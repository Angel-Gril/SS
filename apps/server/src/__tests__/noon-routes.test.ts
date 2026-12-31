import Fastify from 'fastify';
import { generateKeyPairSync } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { noonRoutes } from '../routes/noon.js';

const mocks = vi.hoisted(() => ({
  identity: null as Record<string, unknown> | null,
  products: vi.fn(),
}));
vi.mock('../lib/auth.js', async () => ({
  authenticate: async (req: any, reply: any) => {
    if (!mocks.identity) return reply.status(401).send({ code: 0 });
    req.user = mocks.identity;
  },
}));
vi.mock('../lib/prisma.js', () => ({ prisma: { product: { findMany: mocks.products } } }));

const owner = { userId: 'owner', actorUserId: 'owner', effectiveUserId: 'owner', role: 'USER', isSubAccount: false, tokenUse: 'account_session' };
const send = vi.fn<typeof fetch>();
const login = () => Response.json({}, { headers: { 'set-cookie': 'sid=session-fixture; Secure; HttpOnly' } });
const identity = () => Response.json({ user_code: 'private-code', username: 'private-name' });
const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const credentials = { private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
  key_id: 'key-fixture', project_code: 'PRJ-FIXTURE', type: 'apijwt', channel_identifier: 'private-channel' };

let app: ReturnType<typeof Fastify>;
let dir: string;
let file: string;
function post(payload: object, url = '/api/noon/preview') { return app.inject({ url, method: 'POST', payload }); }
beforeEach(async () => {
  vi.resetAllMocks();
  vi.stubGlobal('fetch', send);
  vi.stubEnv('RUNTIME_MODE', 'local');
  vi.stubEnv('NOON_OWNER_USER_ID', 'owner');
  vi.stubEnv('NOON_API_MODE', 'sandbox');
  dir = await mkdtemp(join(tmpdir(), 'noon-unit-'));
  file = join(dir, 'account.json');
  await writeFile(file, JSON.stringify(credentials), { mode: 0o600 });
  vi.stubEnv('NOON_SERVICE_ACCOUNT_FILE', file);
  mocks.identity = { ...owner };
  app = Fastify();
  await app.register(noonRoutes, { prefix: '/api/noon' });
});
afterEach(async () => {
  await app.close();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  await rm(file, { force: true });
  await rm(dir, { recursive: true, force: true });
});

describe('Noon ERP connectivity', () => {
  it('keeps status local and requires an explicit read with matching server mode', async () => {
    const current = await app.inject('/api/noon/status');
    expect(current.json()).toEqual({ code: 1, data: { mode: 'sandbox' } });
    expect(current.headers['cache-control']).toContain('no-store');
    expect(send).not.toHaveBeenCalled();
    send.mockResolvedValueOnce(login()).mockResolvedValueOnce(identity());
    const result = await post({ action: 'test', mode: 'sandbox' });
    expect(result.json()).toEqual({ code: 1, data: { connected: true } });
    expect(result.headers['cache-control']).toContain('no-store');
    expect(send).toHaveBeenCalledTimes(2);
  });

  it.each([null, { tokenUse: 'legacy_extension' }, { role: 'STAFF' }, { isSubAccount: true, actorUserId: 'sub' }, { userId: '' }])('rejects sessions without account authority', async change => {
    mocks.identity = change ? { ...owner, ...change } : null;
    const result = await post({ action: 'test', mode: 'sandbox' });
    expect(result.statusCode).toBe(change ? 403 : 401);
    expect(send).not.toHaveBeenCalled();
  });

  it.each([
    ['RUNTIME_MODE', 'cloud'], ['NOON_OWNER_USER_ID', 'someone-else'], ['NOON_OWNER_USER_ID', ''],
    ['NOON_SERVICE_ACCOUNT_FILE', 'relative.json'], ['NOON_API_MODE', 'live'], ['NOON_API_MODE', ''],
  ])('disables self-owned credentials for invalid %s', async (name, value) => {
    vi.stubEnv(name, value);
    expect((await app.inject('/api/noon/status')).json()).toEqual({ code: 1, data: { mode: 'off' } });
    expect((await post({ action: 'test', mode: 'sandbox' })).statusCode).toBe(403);
    expect(send).not.toHaveBeenCalled();
  });

  it('does not accept another environment, endpoint, project, credentials or write operation', async () => {
    expect((await post({ action: 'test', mode: 'live-readonly' })).statusCode).toBe(409);
    for (const extra of [{ project: 'untrusted' }, { action: 'publish' }, { apiKey: 'forbidden' }, { baseUrl: 'https://example.org/' }]) {
      expect((await post({ action: 'test', mode: 'sandbox', ...extra })).statusCode).toBe(400);
    }
    expect((await post({ action: 'test', mode: 'sandbox' }, '/api/noon/preview?userId=other')).statusCode).toBe(400);
    expect(send).not.toHaveBeenCalled();
  });

  it('keeps invalid, missing and oversized files private, including parser errors', async () => {
    for (const input of ['secret', '{"key_id":"secret"}', 'x'.repeat(65537), JSON.stringify({ ...credentials, private_key: 'secret' })]) {
      await writeFile(file, input);
      const result = await post({ action: 'test', mode: 'sandbox' });
      expect(result.statusCode).toBe(503);
      expect(result.body).not.toContain('secret');
      expect(result.body).not.toContain('account.json');
    }
    await rm(file);
    expect((await post({ action: 'test', mode: 'sandbox' })).statusCode).toBe(503);
    expect(send).not.toHaveBeenCalled();
  });
});

describe('Ozon → Noon draft preflight', () => {
  const preview = '/api/noon/drafts/preview';
  const input = { sourceShopId: 'ozon-owned', productIds: ['p1', 'p2'] };
  const source = { id: 'p1', offerId: 'Desk Lamp 1', sku: '123', title: 'Лампа', categoryId: '988',
    images: ['https://cdn1.ozone.ru/s3/demo.jpg', { url: 'https://cdn1.ozone.ru/s3/demo.jpg' },
      'https://127.0.0.1/internal', 'http://example.org/a.png', 'https://user:pass@example.org/b.png'],
    price: '999.20', stock: 8, currency: 'RUB', attributes: [{ id: 85, values: [{ value: 'Lumina' }] }] };

  it('loads only owned active Ozon snapshots, preserves selection order and signals missing Noon material without a gateway key', async () => {
    vi.stubEnv('NOON_OWNER_USER_ID', '');
    mocks.products.mockResolvedValueOnce([{ ...source, id: 'p2', offerId: null, images: [], attributes: null }, source]);
    const result = await post(input, preview);
    expect(result.statusCode).toBe(200);
    expect(mocks.products).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        id: { in: ['p1', 'p2'] }, shopId: 'ozon-owned', shop: { userId: 'owner', platform: 'OZON', status: 'ACTIVE' },
      }),
    }));
    const rows = result.json().data.drafts;
    expect(rows.map((r: any) => r.sourceProductId)).toEqual(['p1', 'p2']);
    expect(rows[0]).toEqual({
      sourceProductId: 'p1', sourceTitle: 'Лампа', partnerSku: 'Desk Lamp 1', brand: 'Lumina', imageCount: 1,
      missing: ['category', 'titleEn', 'titleAr'], category: '', titleEn: '', titleAr: '',
    });
    expect(rows[1]).toMatchObject({ partnerSku: '', brand: '', imageCount: 0,
      missing: ['partnerSku', 'brand', 'images', 'category', 'titleEn', 'titleAr'] });
    expect(result.body).not.toMatch(/RUB|988|999\.20|stock|https?:|pass/);
    expect(send).not.toHaveBeenCalled();
  });

  it('permits local edits to both language titles but never accepts client-owned source fields or duplicates', async () => {
    const edit = { sourceProductId: 'p1', partnerSku: 'LAMP', category: 'home-lighting-lamps',
      titleEn: 'Lumina table lamp', titleAr: 'مصباح طاولة' };
    mocks.products.mockResolvedValue([source, { ...source, id: 'p2', offerId: 'LAMP' }]);
    const result = await post({ ...input, edits: [edit] }, preview);
    expect(result.json().data.drafts[0]).toMatchObject({ ...edit, missing: ['duplicateSku'] });
    expect(result.json().data.drafts[1].missing).toContain('duplicateSku');
    for (const invalid of [{ ...input, edits: [{ ...edit, images: [] }] }, { ...input, edits: [edit, edit] },
      { ...input, edits: [{ ...edit, sourceProductId: 'other' }] }, { ...input, productIds: ['p1', 'p1'] },
      { ...input, productIds: [] }, { ...input, productIds: Array.from({ length: 21 }, (_, i) => 'id' + i) },
      { ...input, ownerId: 'other' }]) {
      expect((await post(invalid, preview)).statusCode).toBe(400);
    }
    expect(send).not.toHaveBeenCalled();
  });

  it('rejects missing, disabled, foreign and archived products as one unresolvable batch', async () => {
    mocks.products.mockResolvedValueOnce([source]);
    const result = await post(input, preview);
    expect(result.statusCode).toBe(404);
    expect(result.body).not.toContain(source.title);
    expect(send).not.toHaveBeenCalled();
  });
});
