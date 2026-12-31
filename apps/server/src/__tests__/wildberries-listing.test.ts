import Fastify, { type FastifyInstance } from 'fastify';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { wildberriesRoutes } from '../routes/wildberries.js';

const mocks = vi.hoisted(() => ({
  user: null as Record<string, unknown> | null, find: vi.fn(), set: vi.fn(), fetch: vi.fn<typeof fetch>(),
}));
vi.mock('../lib/auth.js', () => ({
  authenticate: async (req: { user: unknown }, reply: { status(code: number): { send(value: unknown): void } }) => {
    if (!mocks.user) return reply.status(401).send({ code: 0 });
    req.user = mocks.user;
  },
}));
vi.mock('../lib/prisma.js', () => ({ prisma: { catalogWorkspaceProduct: { findFirst: mocks.find } } }));
vi.mock('../lib/redis.js', () => ({ redis: { set: mocks.set }, redisDisabled: false }));

const owner = { userId: 'erp-a', actorUserId: 'erp-a', effectiveUserId: 'erp-a', role: 'USER',
  tokenUse: 'account_session', isSubAccount: false };
const sid = '00000000-0000-4000-8000-000000000069';
const token = (live: boolean, permissions = 2 ** 30 + 2) => [
  'eyJ0eXAiOiJKV1QifQ',
  Buffer.from(JSON.stringify({ sid, acc: live ? 1 : 2, t: !live, exp: Math.floor(Date.now() / 1000) + 600, s: permissions })).toString('base64url'),
  'synthetic',
].join('.');
const connection = (region = 'cn', environment = 'sandbox') => ({ token: token(environment === 'live'), region, environment });
const subject = { subjectID: 41, parentID: 26, subjectName: 'Держатели', parentName: 'Аксессуары' };
const rules = [
  { charcID: 1, subjectID: 41, name: 'Материал', required: true, unitName: '', maxCount: 2, charcType: 1, existNamedField: false },
  { charcID: 2, subjectID: 41, name: 'Ширина', required: false, unitName: 'см', maxCount: 0, charcType: 4, existNamedField: false },
  { charcID: 3, subjectID: 41, name: 'Цвет', required: true, unitName: '', maxCount: 0, charcType: 1, existNamedField: true },
  { charcID: 4, subjectID: 41, name: 'Архив', required: false, unitName: '', maxCount: 0, charcType: 0, existNamedField: false },
];
const box = { lengthMm: 70.1, widthMm: 55, heightMm: 30, weightG: 222.6 };
const date = new Date('2027-01-01T01:00:00Z');
const record = {
  id: 'p1', ownerUserId: owner.userId, originType: 'capture', originLabel: '1688', originRevision: null, revision: 3,
  title: '真实资料候选', description: '仅作事实参考', internalSku: 'SKU-ERP', brand: 'Verified',
  packageLengthMm: 115, packageWidthMm: 100, packageHeightMm: 57, packageWeightG: 300,
  hintData: {
    reviewedVariants: [{ key: 'v1', internalSku: 'INTERNAL', label: '规格 L', packaging: box, options: [{ name: '尺码', value: 'L' }] }],
    imageCandidates: ['https://assets.example.org/ref/item.jpg'],
  },
  createdAt: date, updatedAt: date,
};

const search = { name: '手机架', parentId: 26, offset: 0 };
const target = { subjectId: 41, parentId: 26, search };
const draft = {
  title: 'Держатель для телефона',
  description: 'Складной держатель для телефона. Подходит для использования на столе.',
  vendorCode: 'holder-1', brand: 'Verified', technicalSize: 'L', russianSize: '48',
  sizeApplies: true, barcode: '0012345678900', packagingReviewed: true, coverIndex: 0, mediaReviewed: false,
  attributes: [{ id: 1, value: ['пластик'] }, { id: 2, value: 5.5 }],
};
const preflight = (over: Record<string, unknown> = {}) => ({
  ...connection(), operation: 'preflight', target, productId: 'p1', revision: 3, variantKey: 'v1', draft, ...over,
});
const json = (data: unknown) => Response.json({ data, error: false, errorText: '' });
let app: FastifyInstance;
beforeEach(async () => {
  vi.resetAllMocks();
  mocks.user = { ...owner };
  mocks.find.mockResolvedValue(record);
  mocks.set.mockResolvedValue('OK');
  vi.stubGlobal('fetch', mocks.fetch);
  app = Fastify();
  await app.register(wildberriesRoutes, { prefix: '/api/wildberries' });
});
afterEach(async () => { await app.close(); vi.unstubAllGlobals(); });
const path = '/api/wildberries/listing';
function post(input: Record<string, unknown>, ownerId = owner.userId, url = path) {
  return app.inject({ method: 'POST', url, headers: { 'x-catalog-owner-id': ownerId }, payload: input });
}

it('requires main account and owned current variant, with no WB calls for denied requests', async () => {
  for (const user of [null, { ...owner, role: 'STAFF' }, { ...owner, isSubAccount: true }, { ...owner, tokenUse: 'legacy_extension' },
    { ...owner, actorUserId: 'staff-a' }, { ...owner, effectiveUserId: 'erp-b' }]) {
    mocks.user = user;
    expect((await post(preflight())).statusCode).toBe(user ? 403 : 401);
  }
  expect(mocks.find).not.toHaveBeenCalled();
  mocks.user = { ...owner };
  expect((await post(preflight(), 'erp-b')).statusCode).toBe(409);
  expect((await post(preflight({ revision: 2 }))).statusCode).toBe(409);
  expect((await post(preflight({ variantKey: 'other' }))).statusCode).toBe(400);
  mocks.find.mockResolvedValueOnce(null);
  expect((await post(preflight())).statusCode).toBe(404);
  expect(mocks.find).toHaveBeenLastCalledWith({ where: { ownerUserId: 'erp-a', id: 'p1' } });
  expect(mocks.fetch).not.toHaveBeenCalled();
});

it.each([['cn', 'sandbox'], ['ru', 'sandbox'], ['cn', 'live'], ['ru', 'live']])(
  'reads only the fixed parent menu for %s and %s', async (region, environment) => {
    const cred = connection(region, environment);
    mocks.fetch.mockResolvedValueOnce(json([{ id: 26, name: 'Аксессуары', isVisible: true, surplus: 'private' }]));
    const result = await post({ ...cred, operation: 'parents' });
    expect(result.statusCode).toBe(200);
    expect(result.headers['cache-control']).toBe('private, no-store');
    expect(result.json().data.rows).toEqual([{ id: 26, name: 'Аксессуары', isVisible: true }]);
    const sandbox = environment === 'sandbox';
    expect(mocks.fetch).toHaveBeenCalledExactlyOnceWith(
      'https://content-api' + (sandbox ? '-sandbox' : '') + '.wildberries.' + region + '/content/v2/object/parent/all' + (sandbox ? '' : '?locale=ru'),
      expect.objectContaining({ method: 'GET', body: undefined, headers: expect.objectContaining({ Authorization: cred.token }),
        credentials: 'omit', redirect: 'error' }),
    );
    expect(result.body).not.toContain(cred.token);
  },
);

it('rejects arbitrary paths, writes, unsafe selectors, non-Content and non-readonly live tokens before outbound', async () => {
  for (const request of [
    { ...connection(), operation: 'upload' }, { ...connection(), operation: 'parents', url: 'https://other.invalid' },
    { ...connection('ru','live'), operation: 'parents', token: token(true, 2 ** 30 + 16) },
    { ...connection('ru','live'), operation: 'parents', token: token(true, 2) },
    { ...connection(), operation: 'subjects', search: { name: 'x', offset: 21 } },
    { ...connection(), operation: 'subjects', search: { name: 'x', parentId: '26' } },
    { ...connection(), operation: 'subjects', search: { name: 'https://other.invalid' } },
    preflight({ draft: { ...draft, broadStock: 15 } }),
  ]) expect((await post(request)).statusCode).toBe(400);
  expect((await post(preflight(), owner.userId, path + '?extra=1')).statusCode).toBe(400);
  expect(mocks.fetch).not.toHaveBeenCalled();
});

it('uses explicit paging, never selects the first result or trusts a parent mismatch', async () => {
  mocks.fetch.mockResolvedValueOnce(json([{ ...subject, subjectID: 111 }, subject]));
  const result = await post({ ...connection('ru','live'), operation: 'subjects', search: { ...search, offset: 20 } });
  const url = new URL(String(mocks.fetch.mock.calls[0]?.[0]));
  expect(Object.fromEntries(url.searchParams)).toEqual({ locale: 'ru', parentID: '26', name: '手机架', limit: '20', offset: '20' });
  expect(result.json().data).toEqual({ kind: 'subjects', rows: [{ ...subject, subjectID: 111 }, subject], nextOffset: null });
  mocks.fetch.mockResolvedValueOnce(json([{ ...subject, parentID: 27 }]));
  expect((await post({ ...connection(), operation: 'subjects', search })).statusCode).toBe(502);
  mocks.fetch.mockResolvedValueOnce(json([{ ...subject, subjectID: 111 }]));
  expect((await post({ ...connection(), operation: 'attributes', target })).statusCode).toBe(409);
  expect(mocks.fetch).toHaveBeenCalledTimes(3);
});

it('derives only from current ERP revision and official leaf rules with no draft material sent to WB', async () => {
  mocks.fetch.mockResolvedValueOnce(json([{ ...subject, subjectID: 111 }, subject]))
    .mockResolvedValueOnce(json(rules));
  const out = await post(preflight());
  expect(out.statusCode).toBe(200);
  expect(out.headers['cache-control']).toBe('private, no-store');
  const result = out.json().data;
  expect(result).toMatchObject({ kind: 'preflight', previewOnly: true, structure: 'ready', subject,
    draft: { title: draft.title, vendorCode: draft.vendorCode, barcode: '0012345678900' },
    package: { source: box, wb: { length: 8, width: 6, height: 3, weightBrutto: 0.223 } },
    cover: { url: 'https://assets.example.org/ref/item.jpg', inspected: false },
  });
  expect(result.issues.map((x: { code: string }) => x.code)).toEqual(expect.arrayContaining([
    'named-field', 'media-unverified', 'permits-review', 'barcode-uniqueness', 'measurements-rounded',
  ]));
  for (const [url, init] of mocks.fetch.mock.calls) {
    expect(String(url)).not.toContain('holder-1');
    expect(init?.method).toBe('GET');
    expect(init?.body).toBeUndefined();
  }
  expect(mocks.fetch.mock.calls.map(([p]) => new URL(String(p)).pathname)).toEqual([
    '/content/v2/object/all', '/content/v2/object/charcs/41',
  ]);
  expect(out.body).not.toContain(connection().token);
  expect(out.body).not.toContain('erp-a');
});

it('validates title length, missing sizing, media choice and changed characteristic template', async () => {
  mocks.fetch.mockResolvedValueOnce(json([subject])).mockResolvedValueOnce(json(rules));
  const out = await post(preflight({ draft: { ...draft, title: 'А'.repeat(61), russianSize: '', coverIndex: 9,
    attributes: [{ id: 1, value: 'пластик' }, { id: 2, value: [5] }, { id: 4, value: ['x'] }, { id: 7, value: ['new'] }] } }));
  expect(out.statusCode).toBe(200);
  expect(out.json().data.structure).toBe('blocked');
  const findings = out.json().data.issues as Array<{ level: string; code: string }>;
  expect(findings.filter(x => x.level === 'error').map(x => x.code)).toEqual(expect.arrayContaining([
    'title-length', 'size-required', 'cover-missing', 'attribute-type', 'attribute-unknown', 'attribute-inactive',
  ]));
});

it('rejects template error envelopes, unrelated IDs and stale ERP data without leaking upstream text', async () => {
  mocks.fetch.mockResolvedValueOnce(json([subject]))
    .mockResolvedValueOnce(json([{ ...rules[0], subjectID: 42 }]));
  expect((await post({ ...connection(), operation: 'attributes', target })).statusCode).toBe(502);
  mocks.fetch.mockResolvedValueOnce(Response.json({ data: [], error: true, errorText: 'private provider data' }));
  const error = await post({ ...connection(), operation: 'parents' });
  expect(error.statusCode).toBe(502);
  expect(error.body).not.toContain('private provider data');
  mocks.fetch.mockResolvedValueOnce(json([subject])).mockResolvedValueOnce(json(rules));
  mocks.find.mockResolvedValueOnce(record).mockResolvedValueOnce({ ...record, revision: 4 });
  expect((await post(preflight())).statusCode).toBe(409);
});

it('honours platform limits and reads no fallback site when the official response is rejected', async () => {
  mocks.fetch.mockResolvedValueOnce(new Response('private', { status: 420, headers: { 'X-Ratelimit-Retry': '48' } }));
  const result = await post({ ...connection('ru','live'), operation: 'parents' });
  expect(result.statusCode).toBe(429);
  expect(result.headers['retry-after']).toBe('48');
  expect(result.body).not.toContain('private');
  expect(mocks.fetch).toHaveBeenCalledTimes(1);
});

it('requires explicit size decision and a package review before marking structure ready', async () => {
  mocks.fetch.mockResolvedValueOnce(json([subject])).mockResolvedValueOnce(json(rules));
  const out = await post(preflight({ draft: { ...draft, sizeApplies: null, technicalSize: '', russianSize: '', packagingReviewed: false } }));
  expect(out.statusCode).toBe(200);
  expect(out.json().data.structure).toBe('blocked');
  expect(out.json().data.package.wb).toBeNull();
  expect(out.json().data.issues).toEqual(expect.arrayContaining([
    expect.objectContaining({ code: 'size-review', level: 'error' }),
    expect.objectContaining({ code: 'measurements-unreviewed', level: 'error' }),
  ]));
});

it('treats a blank or repeated field differently from an official unlimited value count', async () => {
  const extra = { ...rules[0], charcID: 8, required: false, maxCount: 0 };
  mocks.fetch.mockResolvedValueOnce(json([subject])).mockResolvedValueOnce(json([...rules, extra]));
  const out = await post(preflight({ draft: { ...draft, attributes: [
    { id: 1, value: ['пластик'] }, { id: 1, value: ['металл'] }, { id: 8, value: ['первый', 'второй', 'третий'] },
  ] } }));
  expect(out.statusCode).toBe(200);
  expect(out.json().data.structure).toBe('blocked');
  expect(out.json().data.issues.find((item: { field: string }) => item.field === 'attribute-8')).toBeUndefined();
  expect(out.json().data.issues).toEqual(expect.arrayContaining([
    expect.objectContaining({ code: 'attribute-duplicate', level: 'error' }),
  ]));
});
