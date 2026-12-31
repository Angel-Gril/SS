import Fastify from 'fastify';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { takealotRoutes } from '../routes/takealot.js';

const fixture = vi.hoisted(() => {
  const pack = { lengthMm: 280, widthMm: 110, heightMm: 50, weightG: 420 };
  const product = {
    id: 'erp-product', ownerUserId: 'ownerA', revision: 7,
    title: '供货商支架', description: '中文来源',
    brand: 'Example', internalSku: 'PARENT',
    packageLengthMm: 999, packageWidthMm: 999, packageHeightMm: 999, packageWeightG: 999,
    originKey: 'source-private', originLabel: '1688', originType: 'capture', originRevision: null, updatedAt: new Date(),
    hintData: {
      imageCandidates: ['https://media.example.org/image.png'],
      reviewedVariants: [
        { key: 'size-s', internalSku: 'IN-S', label: 'Small', options: [{ name: 'Size', value: 'Small' }], packaging: pack },
        { key: 'size-m', internalSku: 'IN-M', label: 'Medium', options: [{ name: 'Size', value: 'Medium' }], packaging: { ...pack, weightG: null } },
      ],
    },
  };
  const owner = { userId: 'ownerA', effectiveUserId: 'ownerA', actorUserId: 'ownerA', tokenUse: 'account_session', role: 'USER', isSubAccount: false };
  return { product, owner, auth: vi.fn(), read: vi.fn(), create: vi.fn(), write: vi.fn(), upstream: vi.fn() };
});
vi.mock('../lib/auth.js', () => ({
  authenticate: async (request: { user: unknown }) => { request.user = fixture.auth(); },
  extractToken: () => undefined,
  requireRole: () => async () => {},
}));
vi.mock('../lib/entitlement.js', () => ({ requireFeatureEntitlement: () => async () => {} }));
vi.mock('../lib/prisma.js', () => ({ prisma: {
  catalogWorkspaceProduct: { findFirst: fixture.read, create: fixture.create, update: fixture.write, updateMany: fixture.write },
} }));

const base = { productId: fixture.product.id, sourceRevision: 7 } as const;
const source = fixture.product;
const content = {
  title: 'Foldable tablet stand',
  description: 'Aluminium stand with three adjustable positions.',
  brand: 'Example',
  keywords: ['foldable tablet stand', 'portable desk stand'],
  categoryNote: 'Portal category pending review',
  images: ['https://media.example.org/image.png'],
  mediaReviewed: true,
};
const newItem = { ...base, mode: 'catalog', content, variants: [{ variantKey: 'size-s', barcode: '0012345012345' }] };
const offer = { ...base, mode: 'offer', variantKey: 'size-s', sellerSku: 'STAND.SM/ZA-1', barcode: 'MPTALX12345678-9',
  sellingPriceRand: 345, rrpRand: 399, catalogMatched: true };
const headers = { 'x-catalog-owner-id': 'ownerA' };
const url = '/api/takealot/listing-preview';
let app: ReturnType<typeof Fastify>;

const inspect = (payload: unknown, options: { headers?: Record<string, string>; url?: string } = {}) =>
  app.inject({ method: 'POST', url: options.url ?? url, headers: options.headers ?? headers, payload: payload as object });
beforeEach(async () => {
  fixture.auth.mockReset().mockReturnValue(fixture.owner);
  fixture.read.mockReset().mockResolvedValue(source);
  fixture.create.mockReset();
  fixture.write.mockReset();
  fixture.upstream.mockReset();
  vi.stubGlobal('fetch', fixture.upstream);
  app = Fastify();
  await app.register(takealotRoutes, { prefix: '/api/takealot' });
});
afterEach(async () => {
  await app.close();
  vi.unstubAllGlobals();
  expect(fixture.create).not.toHaveBeenCalled();
  expect(fixture.write).not.toHaveBeenCalled();
  expect(fixture.upstream).not.toHaveBeenCalled();
});

it('checks the account session and owner header before reading any source', async () => {
  expect((await inspect(newItem, { headers: {} })).statusCode).toBe(400);
  expect((await inspect(newItem, { headers: { 'x-catalog-owner-id': 'ownerB' } })).statusCode).toBe(409);
  for (const account of [
    { ...fixture.owner, tokenUse: 'extension' },
    { ...fixture.owner, role: 'ADMIN', effectiveUserId: 'ownerB' },
    { ...fixture.owner, role: 'STAFF', isSubAccount: true },
  ]) {
    fixture.auth.mockReturnValueOnce(account);
    expect((await inspect(newItem)).statusCode).toBe(403);
  }
  expect(fixture.read).not.toHaveBeenCalled();
});

it('reads the current version under the account and rejects foreign products, stale versions and unknown specs', async () => {
  fixture.read.mockResolvedValueOnce(null);
  expect((await inspect(newItem)).statusCode).toBe(404);
  expect(fixture.read).toHaveBeenCalledWith({ where: { id: 'erp-product', ownerUserId: 'ownerA' } });
  expect((await inspect({ ...newItem, sourceRevision: 6 })).statusCode).toBe(409);
  expect((await inspect({ ...newItem, variants: [{ variantKey: 'unknown', barcode: '000123' }] })).statusCode).toBe(409);
  expect((await inspect({ ...offer, variantKey: null })).statusCode).toBe(409);
});

it('returns one local checklist and preserves native units and leading zeros without exposing account metadata', async () => {
  const res = await inspect(newItem);
  expect(res.statusCode).toBe(200);
  expect(res.headers['cache-control']).toContain('no-store');
  const data = res.json().data;
  expect(data).toMatchObject({
    mode: 'catalog', checked: 'local', sent: false, issues: [],
    exportData: {
      format: 'ss-erp-takealot-preparation', version: 1, market: 'ZA', officialTemplate: false, mode: 'catalog',
      productId: 'erp-product', sourceRevision: 7, content,
      variants: [{
        internalSku: 'IN-S', label: 'Small', barcode: '0012345012345',
        packaging: { lengthMm: 280, widthMm: 110, heightMm: 50, weightG: 420 },
      }],
    },
  });
  expect(data.portalChecks.length).toBeGreaterThanOrEqual(3);
  expect(res.body).not.toMatch(/source-private|ownerA|apiKey|999|POST|minimum_leadtime_days/);
});

it('keeps the parent package for a product with no variants and rejects inherited measurements for variants', async () => {
  fixture.read.mockResolvedValueOnce({ ...source, hintData: {} });
  const single = await inspect({ ...newItem, variants: [{ variantKey: null, barcode: 'MPTALX1' }] });
  expect(single.json().data.exportData.variants[0].packaging).toMatchObject({ lengthMm: 999, weightG: 999 });
  const incomplete = await inspect({ ...newItem, variants: [{ variantKey: 'size-m', barcode: 'MPTALX2' }] });
  expect(incomplete.json().data.issues).toEqual(expect.arrayContaining([expect.objectContaining({ field: 'variants.0.packaging' })]));
  expect(incomplete.json().data.exportData).toBeNull();
});

it('blocks unsafe or unreviewed copy and media without fetching image URLs', async () => {
  const row = (await inspect({ ...newItem, content: {
    ...content, title: '架子 1688 Aluminium', description: 'See https://example.org', keywords: ['STAND', 'stand'],
    images: ['https://127.0.0.1/a.png', 'https://media.example.org/a.png?secret=Omit'], mediaReviewed: false,
  } })).json().data;
  expect(row.issues.map((issue: { field: string }) => issue.field)).toEqual(expect.arrayContaining([
    'content.title', 'content.description', 'content.keywords', 'content.images', 'content.mediaReviewed',
  ]));
  expect(row.exportData).toBeNull();
  expect(JSON.stringify(row)).not.toContain('secret=Omit');
});

it('rejects duplicate selected rows and flags ambiguous unique variants that share a barcode', async () => {
  expect((await inspect({ ...newItem, variants: [newItem.variants[0], newItem.variants[0]] })).statusCode).toBe(400);
  const res = await inspect({ ...newItem, variants: [
    { variantKey: 'size-s', barcode: 'MPTALX1' }, { variantKey: 'size-m', barcode: 'mptalx1' },
  ] });
  expect(res.json().data.issues).toEqual(expect.arrayContaining([expect.objectContaining({ field: 'variants.1.barcode' })]));
  expect(res.json().data.exportData).toBeNull();
});

it('returns only a proposal for an existing catalog match and keeps whole rand separate from stock', async () => {
  const res = await inspect(offer);
  expect(res.statusCode).toBe(200);
  expect(res.json().data).toMatchObject({
    mode: 'offer', checked: 'local', sent: false, issues: [],
    exportData: { mode: 'offer', market: 'ZA', officialTemplate: false,
      proposal: { barcode: 'MPTALX12345678-9', sellerSku: 'STAND.SM/ZA-1', sellingPriceRand: 345, rrpRand: 399,
        currency: 'ZAR', catalogMatch: 'seller-confirmed' },
    },
  });
  expect(res.body).not.toMatch(/method|\/offers|leadtime|quantity|apiKey|tsinId/);
});

it('makes a backend match mandatory and flags invalid seller SKU, barcode, whole rand, and RRP', async () => {
  const res = await inspect({ ...offer, catalogMatched: false, sellerSku: 'sku or other', barcode: 'A B',
    sellingPriceRand: 345.5, rrpRand: 0 });
  const row = res.json().data;
  expect(row.issues.map((issue: { field: string }) => issue.field)).toEqual(expect.arrayContaining([
    'catalogMatched', 'sellerSku', 'barcode', 'sellingPriceRand', 'rrpRand',
  ]));
  expect(row.exportData).toBeNull();
  const lowerRrp = (await inspect({ ...offer, rrpRand: 344 })).json().data;
  expect(lowerRrp.issues.map((issue: { field: string }) => issue.field)).toContain('rrpRand');
});

it('rejects Unicode letters that would match an ASCII range under case-folding', async () => {
  const res = await inspect({ ...offer, sellerSku: 'STAND-K', barcode: 'MPTALX-ſ' });
  const row = res.json().data;
  expect(row.issues.map((issue: { field: string }) => issue.field)).toEqual(expect.arrayContaining(['sellerSku', 'barcode']));
  expect(row.exportData).toBeNull();
});
it('rejects extra URL/query/auth/stock fields and questionably large requests before reading the source', async () => {
  for (const request of [
    { payload: { ...newItem, apiKey: 'unused-placeholder' } },
    { payload: { ...offer, stock: 50 } },
    { payload: offer, url: url + '?emit=true' },
    { payload: { ...newItem, content: { ...content, description: 'x'.repeat(65_600) } } },
  ]) {
    expect([400, 413]).toContain((await inspect(request.payload, { url: request.url })).statusCode);
  }
  expect(fixture.read).not.toHaveBeenCalled();
});
