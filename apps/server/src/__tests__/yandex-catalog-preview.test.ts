import Fastify from 'fastify';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { yandexMarketRoutes } from '../routes/yandex-market.js';

const mocks = vi.hoisted(() => ({
  actor: null as Record<string, unknown> | null,
  shop: vi.fn(), product: vi.fn(), decrypt: vi.fn(),
  campaign: vi.fn(), categories: vi.fn(), parameters: vi.fn(), write: vi.fn(),
}));
vi.mock('../lib/auth.js', () => ({ authenticate: async (req: { user: unknown }, rep: { status: (code: number) => { send: (body: unknown) => unknown } }) => {
  if (!mocks.actor) return rep.status(401).send({ code: 0 });
  req.user = mocks.actor;
} }));
vi.mock('../lib/prisma.js', () => ({ prisma: {
  shop: { findFirst: mocks.shop }, catalogWorkspaceProduct: { findFirst: mocks.product },
} }));
vi.mock('../lib/crypto.js', () => ({ decrypt: mocks.decrypt }));
vi.mock('../services/yandex-market-client.js', async original => ({
  ...await original<typeof import('../services/yandex-market-client.js')>(),
  YandexMarketClient: class {
    getCampaign = mocks.campaign;
    getCategoryTree = mocks.categories;
    getCategoryParameters = mocks.parameters;
    updateOfferMappings = mocks.write;
  },
}));
const date = new Date('2026-12-30T12:00:00Z');
const shop = {
  id: 'shop-y', platform: 'YANDEX', status: 'ACTIVE', clientId: '45', userId: 'owner',
  config: { yandexMarket: { campaignId: '45', businessId: '80' } }, updatedAt: date, apiKeyEncrypted: 'secret-fixture',
};
const product = {
  id: 'product', ownerUserId: 'owner', title: '合成鞋子', internalSku: 'INTERNAL', description: '内部说明',
  brand: 'Test Brand', revision: 4, updatedAt: date, originRevision: date, originLabel: '1688', originType: 'capture',
  packageLengthMm: 999, packageWidthMm: 999, packageHeightMm: 999, packageWeightG: 999,
  hintData: { imageCandidates: ['https://assets.ss-erp.com/boot.jpg', 'https://127.0.0.1/demo.jpg', 'https://cdn.invalid/img.jpg?token=secret'],
    reviewedVariants: [{ key: 'blue', label: 'Blue', internalSku: 'ERP_BLUE', options: [],
      packaging: { lengthMm: 310, widthMm: 145, heightMm: 91, weightG: 603 } }] },
};
const base = '/api/yandex-market/shop-y/library/preview';
const selection = { productId: 'product', sourceRevision: 4, variantKey: 'blue' };
const target = {
  offerId: 'SNEAKER-42', name: 'Кроссовки синие', description: 'Синяя обувь для города', vendor: 'Test Brand',
  marketCategoryId: 17, barcodes: ['4006381333931'], pictures: ['https://assets.ss-erp.com/boot.jpg'], imagesReviewed: true,
  parameterValues: [{ parameterId: 11, valueId: 7, value: 'Синий' }],
};
const official = { ...selection, target, verifyCategory: true };
const params = [{ id: 11, name: 'Цвет', required: true, type: 'ENUM', multivalue: false, allowCustomValues: false,
  values: [{ id: 7, value: 'Синий' }] }];
let app: ReturnType<typeof Fastify>;
function call(body: object, url = base) { return app.inject({ method: 'POST', url, payload: body }); }

beforeEach(async () => {
  vi.resetAllMocks();
  mocks.actor = { userId: 'owner', actorUserId: 'owner', effectiveUserId: 'owner', tokenUse: 'account_session', role: 'USER', isSubAccount: false };
  mocks.shop.mockResolvedValue(shop);
  mocks.product.mockResolvedValue(product);
  mocks.decrypt.mockReturnValue('decrypted-synthetic-key');
  mocks.campaign.mockResolvedValue({ id: '45', apiAvailability: 'AVAILABLE', business: { id: '80' } });
  mocks.categories.mockResolvedValue({ id: 1, name: 'Товары', children: [{ id: 17, name: 'Кроссовки' }] });
  mocks.parameters.mockResolvedValue({ categoryId: 17, parameters: params });
  app = Fastify();
  await app.register(yandexMarketRoutes, { prefix: '/api/yandex-market' });
});
afterEach(async () => {
  expect(mocks.write).not.toHaveBeenCalled();
  await app.close();
});

describe('Yandex 商品库预检', () => {
  it('rejects account intent changed since the shared catalog handoff before reading a shop or source', async () => {
    const r = await app.inject({ method: 'POST', url: base, payload: selection, headers: { 'x-catalog-owner-id': 'previous-owner' } });
    expect(r.statusCode).toBe(409);
    expect(mocks.shop).not.toHaveBeenCalled();
    expect(mocks.product).not.toHaveBeenCalled();
    expect(mocks.campaign).not.toHaveBeenCalled();
  });

  it('loads only the owned catalog revision, keeps source IDs out of target defaults, and makes no provider call', async () => {
    const res = await call(selection);
    expect(res.statusCode).toBe(200);
    expect(res.headers['cache-control']).toContain('no-store');
    expect(mocks.product).toHaveBeenCalledWith({ where: { id: 'product', ownerUserId: 'owner' } });
    expect(mocks.shop.mock.calls[0]![0].where).toMatchObject({ id: 'shop-y', userId: 'owner', platform: 'YANDEX', status: 'ACTIVE' });
    expect(res.json().data).toMatchObject({
      checked: 'local', packet: null,
      target: { offerId: '', name: '', description: '', vendor: 'Test Brand', pictures: ['https://assets.ss-erp.com/boot.jpg'] },
      missing: expect.arrayContaining(['offerId', 'name', 'description', 'barcodes', 'marketCategoryId', 'imagesReviewed']),
    });
    expect(res.body).not.toMatch(/secret|ERP_BLUE|INTERNAL|127\.0\.0\.1|1688|price|stock|draftHash/);
    expect(mocks.decrypt).not.toHaveBeenCalled();
    expect(mocks.campaign).not.toHaveBeenCalled();
  });
  it('checks official category and exact parameter values and emits only the Russian content envelope', async () => {
    const res = await call(official);
    expect(res.statusCode).toBe(200);
    const { imagesReviewed: _, ...fields } = target;
    expect(res.json().data).toMatchObject({ checked: 'official', missing: [], packet: {
      method: 'POST', path: '/v2/businesses/80/offer-mappings/update?language=RU',
      body: { offerMappings: [{ offer: { ...fields, weightDimensions: { length: 31, width: 14.5, height: 9.1, weight: 0.603 } } }] },
    } });
    expect(mocks.parameters).toHaveBeenCalledExactlyOnceWith(17, '80');
    expect(JSON.stringify(res.json().data.packet)).not.toMatch(/INTERNAL|ERP_BLUE|gtin|stock|price|variant|owner|secret|ozon|imagesReviewed/i);
  });
  it('omits unsafe inherited packaging when SKU packaging is partial and requires explicit variant', async () => {
    const selected = await call({ productId: 'product', sourceRevision: 4, target });
    expect(selected.json().data).toMatchObject({ packet: null, missing: expect.arrayContaining(['variantKey']) });
    mocks.product.mockResolvedValue({ ...product, hintData: { ...product.hintData, reviewedVariants: [{ ...product.hintData.reviewedVariants[0],
      packaging: { lengthMm: 310, widthMm: 145, heightMm: 91, weightG: null } }] } });
    const res = await call(official);
    expect(res.json().data).toMatchObject({ packet: null, missing: expect.arrayContaining(['weightDimensions']) });
    expect((await call({ ...selection, variantKey: 'foreign' })).statusCode).toBe(409);
  });
  it('reports local fields separately, never implying official approval from cached values', async () => {
    const response = await call({ ...selection, target });
    expect(response.json().data).toMatchObject({ packet: null, checked: 'local', missing: expect.arrayContaining(['categoryNotChecked']) });
    expect(mocks.campaign).not.toHaveBeenCalled();
  });
  it('blocks unrecognized or conflicting Yandex parameters and non-leaf categories', async () => {
    const mismatch = await call({ ...official, target: { ...target, parameterValues: [{ parameterId: 11, valueId: 7, value: 'OTHER' }] } });
    expect(mismatch.json().data).toMatchObject({ packet: null, missing: expect.arrayContaining(['parameter:11:dictionary']) });
    const parent = await call({ ...official, target: { ...target, marketCategoryId: 1 } });
    expect(parent.json().data).toMatchObject({ packet: null, missing: expect.arrayContaining(['leafCategory']) });
    expect(mocks.parameters).toHaveBeenCalledTimes(1);
  });
  it('reports non-Russian and contact text rather than carrying it over as approved copy', async () => {
    const response = await call({ ...official, target: { ...target, name: 'only English', description: 'Контакт https://example.org/' } });
    expect(response.json().data).toMatchObject({ packet: null, missing: expect.arrayContaining(['name', 'description']) });
  });
  it.each([
    { name: 'X'.repeat(257) }, { description: 'X'.repeat(6001) }, { stock: 100 }, { offerId: 'a\nb' },
    { barcodes: ['4006381333931', '4006381333931'] }, { pictures: ['https://127.0.0.1/image.jpg'] },
    { pictures: ['https://images.example.com/image.jpg?k=secret'] }, { parameterValues: Array(301).fill({ parameterId: 1, value: 'x' }) },
  ])('rejects unsafe or ambiguous user changes before reading the platform', async patch => {
    expect((await call({ ...official, target: { ...target, ...patch } })).statusCode).toBe(400);
    expect(mocks.campaign).not.toHaveBeenCalled();
  });
  it('rejects mass assignment of owner, extra query parameters, and old Ozon publish contracts', async () => {
    for (const patch of [{ ownerId: 'foreign' }, { sourceShopId: 'shop-o' }, { confirm: true }, { sourceProductId: 'p' }, { apiKey: 'x' }]) {
      expect((await call({ ...official, ...patch })).statusCode).toBe(400);
    }
    expect((await call(official, base + '?force=true')).statusCode).toBe(400);
    expect(mocks.shop).not.toHaveBeenCalled();
    expect(mocks.campaign).not.toHaveBeenCalled();
  });
  it.each([{ role: 'STAFF' }, { tokenUse: 'legacy_extension' }, { actorUserId: 'foreign' }, { isSubAccount: true }])('restricts entry to genuine logged-in ERP owners', async patch => {
    Object.assign(mocks.actor!, patch);
    expect((await call(official)).statusCode).toBe(403);
    expect(mocks.shop).not.toHaveBeenCalled();
    expect(mocks.product).not.toHaveBeenCalled();
  });
  it('rejects stale, disabled and foreign evidence before making any platform call', async () => {
    mocks.shop.mockResolvedValueOnce(null);
    expect((await call(official)).statusCode).toBe(404);
    mocks.product.mockResolvedValueOnce(null);
    expect((await call(official)).statusCode).toBe(404);
    mocks.shop.mockResolvedValueOnce({ ...shop, config: null });
    expect((await call(official)).statusCode).toBe(409);
    expect((await call({ ...official, sourceRevision: 3 })).statusCode).toBe(409);
    expect(mocks.campaign).not.toHaveBeenCalled();
  });
  it('drops in-flight results for a changed merchant or stale shop', async () => {
    mocks.campaign.mockResolvedValueOnce({ id: '45', business: { id: '81' } });
    expect((await call(official)).statusCode).toBe(409);
    mocks.shop.mockResolvedValueOnce(shop).mockResolvedValueOnce(null);
    expect((await call(official)).statusCode).toBe(409);
    mocks.product.mockResolvedValueOnce(product).mockResolvedValueOnce(null);
    expect((await call(official)).statusCode).toBe(409);
  });
  it('never forwards a provider exception or its raw error context', async () => {
    mocks.parameters.mockRejectedValueOnce(new Error('secret-upstream-payload'));
    const res = await call(official);
    expect(res.statusCode).toBe(502);
    expect(res.body).not.toContain('secret');
  });
});
