
import Fastify from 'fastify';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { catalogWorkspaceRoutes } from '../routes/catalog-workspace.js';

const mocks = vi.hoisted(() => ({
  user: { role: 'USER', userId: 'member', actorUserId: 'member', effectiveUserId: 'member', tokenUse: 'account_session', isSubAccount: false },
  market: vi.fn(), visible: vi.fn(), supply: vi.fn(), shop: vi.fn(), product: vi.fn(), create: vi.fn(), find: vi.fn(), list: vi.fn(), save: vi.fn(),
}));
vi.mock('../services/market-read-sync.js', () => ({ marketRead: mocks.market }));
vi.mock('../lib/auth.js', () => ({ authenticate: async (req: { user: unknown }) => { req.user = mocks.user; } }));
vi.mock('../lib/prisma.js', () => ({ prisma: {
  $queryRaw: mocks.visible, supplyGoods: { findFirst: mocks.supply, findMany: mocks.list },
  shop: { findMany: mocks.shop },
  product: { findFirst: mocks.product, findMany: mocks.list },
  catalogWorkspaceProduct: { create: mocks.create, findFirst: mocks.find, findMany: mocks.list, updateMany: mocks.save },
}}));

let app: ReturnType<typeof Fastify>;
const api = '/api/catalog-workspace';
const date = new Date('2026-12-30T00:00:00Z');
const item = {
  id: 'catalog1', ownerUserId: 'member', originKey: null, originType: 'manual', originLabel: null, originRevision: null,
  title: '磁吸手机架', description: '可折叠手机架', brand: 'SS examples', internalSku: 'CAT-1',
  packageLengthMm: null, packageWidthMm: null, packageHeightMm: null, packageWeightG: null, hintData: {}, revision: 1,
  createdAt: date, updatedAt: date,
};

beforeEach(async () => {
  vi.resetAllMocks();
  mocks.user = { role: 'USER', userId: 'member', actorUserId: 'member', effectiveUserId: 'member', tokenUse: 'account_session', isSubAccount: false };
  app = Fastify();
  await app.register(catalogWorkspaceRoutes, { prefix: api });
});
afterEach(async () => app.close());

describe('ERP 商品库', () => {
  it('scopes local read to the main account and refuses runtime credential or scope settings', async () => {
    const url = api + '/market-read';
    const headers = { 'x-catalog-owner-id': 'member' };
    for (const bad of [
      { method: 'POST' as const, url },
      { method: 'POST' as const, url, headers, payload: { secret: 'private' } },
      { method: 'POST' as const, url: url + '?source=other', headers },
      { method: 'GET' as const, url: url + '?owner=other' },
    ]) expect((await app.inject(bad)).statusCode).toBe(400);
    expect(mocks.market).not.toHaveBeenCalled();
    Object.assign(mocks.user, { tokenUse: 'legacy_extension' });
    expect((await app.inject(url)).statusCode).toBe(403);
    Object.assign(mocks.user, { tokenUse: 'account_session' });
    expect((await app.inject({ url, headers: { 'x-catalog-owner-id': 'another' } })).statusCode).toBe(409);
    expect(mocks.market).not.toHaveBeenCalled();
    mocks.market.mockRejectedValueOnce(new Error('private provider details'));
    const unavailable = await app.inject(url);
    expect(unavailable.statusCode).toBe(503);
    expect(unavailable.body).not.toContain('private');
    expect(unavailable.headers['cache-control']).toContain('no-store');
    expect(mocks.market).toHaveBeenLastCalledWith('member', false);
    mocks.market.mockResolvedValueOnce({ scope: 'Synthetic scope', runs: [] });
    expect((await app.inject({ method: 'POST', url, headers })).json().data.scope).toBe('Synthetic scope');
    expect(mocks.market).toHaveBeenLastCalledWith('member', true);
  });
  it.each([
    { role: 'STAFF' }, { tokenUse: 'legacy_extension' },
    { isSubAccount: true, actorUserId: 'delegate' }, { effectiveUserId: 'other' },
  ])('keeps host and actor authority on the server', async change => {
    Object.assign(mocks.user, change);
    expect((await app.inject(api)).statusCode).toBe(403);
    expect(mocks.list).not.toHaveBeenCalled();
  });

  it('creates a manual product without platform or shop, leaving unknown measurements null', async () => {
    mocks.create.mockResolvedValue(item);
    const response = await app.inject({ method: 'POST', url: api, payload: { title: '磁吸手机架', brand: 'SS examples', internalSku: 'CAT-1' } });
    expect(response.statusCode).toBe(201);
    expect(response.headers['cache-control']).toContain('no-store');
    expect(mocks.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ ownerUserId: 'member', originType: 'manual' }) }));
    expect(response.json().data).toMatchObject({ id: 'catalog1', revision: 1, packaging: { weightG: null, lengthMm: null } });
    expect(response.body).not.toContain('ownerUserId');
  });

  it('replays a manual creation once, rejects changing the body behind the key and rejects an account change', async () => {
    const headers = { 'x-catalog-request-id': '0a05d0c7-a339-48e1-9798-c3d026bee480', 'x-catalog-owner-id': 'member' };
    const request = (title: string, extra = {}) => app.inject({ method: 'POST', url: api, headers: { ...headers, ...extra }, payload: { title } });
    mocks.create.mockResolvedValue(item);
    mocks.find.mockResolvedValueOnce(null);
    expect((await request(item.title)).statusCode).toBe(201);
    const saved = mocks.create.mock.calls[0]![0].data;
    expect(saved.originKey).toBe('manual:' + headers['x-catalog-request-id']);
    mocks.find.mockResolvedValue({ ...item, ...saved });
    expect((await request(item.title)).statusCode).toBe(200);
    expect((await request('other title')).statusCode).toBe(409);
    expect((await request(item.title, { 'x-catalog-owner-id': 'other' })).statusCode).toBe(409);
    expect((await request(item.title, { 'x-catalog-request-id': 'bad key' })).statusCode).toBe(400);
    expect(mocks.create).toHaveBeenCalledTimes(1);
  });

  it('edits image candidates as plain public URLs without signed URLs, raw HTML or private hosts', async () => {
    const images = ['https://assets.example.org/product/image.png'];
    mocks.create.mockImplementation(async ({ data }) => ({ ...item, ...data }));
    const save = (urls: string[]) => app.inject({ method: 'POST', url: api, payload: { title: 'desk lamp', images: urls } });
    const response = await save(images);
    expect(response.json().data.images).toEqual(images);
    for (const bad of [['https://assets.example.org/a.png?token=test'], ['https://127.0.0.1/a.png'], ['data:image/png;base64,a'], [...images, ...images]]) {
      expect((await save(bad)).statusCode).toBe(400);
    }
  });

  it('rejects mass assignment and unbounded paging', async () => {
    for (const suffix of ['?limit=1000', '?offset=-1', '?owner=other', '?search=a&search=b']) {
      expect((await app.inject(api + suffix)).statusCode).toBe(400);
    }
    const response = await app.inject({ method: 'POST', url: api, payload: { title: 'test', ownerUserId: 'other', stock: 500 } });
    expect(response.statusCode).toBe(400);
    expect(mocks.create).not.toHaveBeenCalled();
    expect(mocks.list).not.toHaveBeenCalled();
  });

  it('can list newly collected projections without exposing ephemeral listings', async () => {
    mocks.visible.mockResolvedValue([{ id: 'capture-1', title: '当日新采集', sku: 'stand-a', sourcePlatform: '1688', updatedAt: date }]);
    const response = await app.inject(api + '/sources?source=capture&search=stand');
    expect(response.statusCode).toBe(200);
    expect(response.json().data.rows[0]).toMatchObject({ id: 'capture-1', label: '1688' });
    const statement = mocks.visible.mock.calls[0]![0];
    expect(statement.sql).toContain('ephemeralListing');
    expect(statement.values).toEqual(expect.arrayContaining(['member', 'collected', '%stand%']));
  });

  it('refuses temporary quick-listing projections even if a caller already knows the ID', async () => {
    mocks.supply.mockResolvedValue({ id: 'temp', title: 'Temporary', status: 'collected', updatedAt: date,
      metadata: { ephemeralListing: true } });
    const res = await app.inject({ method: 'POST', url: api + '/imports', payload: { kind: 'capture', id: 'temp' } });
    expect(res.statusCode).toBe(404);
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it('imports an owned captured item without shop, copying facts and keeping uncertain measurements as hints', async () => {
    mocks.supply.mockResolvedValue({
      id: 'captured-1', title: '实拍支架', sourcePlatform: '1688', sku: 'CASE1', sourceUrl: 'https://detail.1688.com/offer/1.html?private=1',
      images: ['https://cbu01.alicdn.com/img/fixture.jpg?token=private', 'https://127.0.0.1/local.jpg'],
      variants: [{ sku: 'A001', attrs: { 颜色: '白色' }, stock: 998 }],
      metadata: { sourceDescriptionRaw: '<p>ABS 支架</p><script>private</script>' }, purchasePrice: '14.99', updatedAt: date,
      sourceCaptureSubject: null,
    });
    mocks.find.mockResolvedValue(null);
    mocks.create.mockResolvedValue(item);
    const response = await app.inject({ method: 'POST', url: api + '/imports', payload: { kind: 'capture', id: 'captured-1' } });
    expect(response.statusCode).toBe(201);
    expect(mocks.supply.mock.calls[0]![0].where).toMatchObject({ id: 'captured-1', userId: 'member' });
    expect(mocks.supply.mock.calls[0]![0].where.status.in).toContain('collected');
    const saved = mocks.create.mock.calls[0]![0].data;
    expect(saved).toMatchObject({ originKey: 'capture:captured-1', originLabel: '1688', originType: 'capture', description: 'ABS 支架', packageWeightG: null });
    expect(JSON.stringify(saved)).not.toMatch(/127\.0\.0\.1|private|14\.99|998/);
  });

  it('imports a Yandex shop product without copying price, inventory or assigning an Ozon identity', async () => {
    mocks.product.mockResolvedValue({
      id: 'y1', title: 'Лампа', offerId: 'Y-001', description: 'Лампа', visibility: null, syncStatus: null,
      attributes: { brand: 'Example' }, images: [], shop: { platform: 'YANDEX', name: 'Yandex Store' }, updatedAt: date,
    });
    mocks.find.mockResolvedValue(null);
    mocks.create.mockResolvedValue(item);
    const response = await app.inject({ method: 'POST', url: api + '/imports', payload: { kind: 'shop', id: 'y1', shopId: 'y-shop' } });
    expect(response.statusCode).toBe(201);
    expect(mocks.product.mock.calls[0]![0].where).toMatchObject({ id: 'y1', shopId: 'y-shop', shop: { userId: 'member', status: 'ACTIVE' } });
    expect(mocks.create.mock.calls[0]![0].data).toMatchObject({ originLabel: 'YANDEX', originKey: 'shop:y-shop:y1', title: 'Лампа', brand: 'Example' });
  });

  it('returns one missing response for a foreign, deleted or archived source and never imports', async () => {
    mocks.product.mockResolvedValueOnce(null);
    const response = await app.inject({ method: 'POST', url: api + '/imports', payload: { kind: 'shop', id: 'other', shopId: 'other' } });
    expect(response.statusCode).toBe(404);
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it('does not replace a product already imported from the same source', async () => {
    mocks.supply.mockResolvedValue({ id: 'capture', title: '支架', updatedAt: date, images: [], variants: [] });
    mocks.find.mockResolvedValue({ ...item, revision: 4 });
    const res = await app.inject({ method: 'POST', url: api + '/imports', payload: { kind: 'capture', id: 'capture' } });
    expect(res.json().data.revision).toBe(4);
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it('rejects concurrent edits and scopes the revision check to the current owner', async () => {
    mocks.save.mockResolvedValue({ count: 0 });
    mocks.find.mockResolvedValue({ ...item, revision: 3 });
    const response = await app.inject({ method: 'PUT', url: api + '/catalog1', payload: { revision: 2, title: 'Updated' } });
    expect(response.statusCode).toBe(409);
    expect(mocks.save.mock.calls[0]![0].where).toMatchObject({ id: 'catalog1', ownerUserId: 'member', revision: 2 });
  });
});
