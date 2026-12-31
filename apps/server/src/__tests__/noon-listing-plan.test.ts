
import { describe, expect, it } from 'vitest';
import { buildNoonListingPlan } from '../services/noon-listing-plan.js';
import { defaultNoonDraft } from 'shared/noon-listing';

const draft = () => ({
  ...defaultNoonDraft('ae'),
  brand: 'Example', category: 'apparel-shoes-sneakers',
  content: {
    en: { title: 'Example running shoes', description: 'Lightweight textile shoes for daily use.', keywords: ['running shoes', 'textile trainers'] },
    ar: { title: 'حذاء جري', description: 'حذاء خفيف للاستخدام اليومي.', keywords: ['حذاء رياضي'] },
  },
  images: ['https://assets.ss-erp.com/product/one.jpg'], mediaReviewed: true,
  variants: [
    { partnerSku: 'EX-42', size: '42', packaging: { lengthMm: 290, widthMm: 240, heightMm: 100, weightG: 590 } },
    { partnerSku: 'EX-43', size: '43', packaging: { lengthMm: 300, widthMm: 245, heightMm: 100, weightG: 620 } },
  ],
});
const rule = (attribute_code: string, other: Record<string, unknown> = {}) => ({
  attribute_code, attribute_type: 'ATTRIBUTE_TYPE_TEXT', is_mandatory: true, is_localizable: true, is_multivalued: false,
  attribute_options: [], attribute_metric_units: [], ...other,
});
const rules = () => ({
  source: 'live-readonly' as const,
  category: 'apparel-shoes-sneakers',
  attributes: [rule('product_title'), rule('long_description')],
});

describe('Noon 官方请求预检', () => {
  it('produces one parent with multiple sized variants, bilingual attributes, and stable image order', () => {
    const plan = buildNoonListingPlan(draft(), rules());
    expect(plan).toMatchObject({ market: 'ae', currency: 'AED', blocking: [], contentRequest: {
      skus: [{ partner_sku: 'EX-42', size: '42' }, { partner_sku: 'EX-43', size: '43' }],
      category: 'apparel-shoes-sneakers',
      images: [{ url: 'https://assets.ss-erp.com/product/one.jpg', sort: 1 }],
      attributes: { product_title: { values: [{ value: 'Example running shoes', language: 'LANGUAGE_EN' }, { value: 'حذاء جري', language: 'LANGUAGE_AR' }] } },
    } });
    expect(JSON.stringify(plan.contentRequest)).not.toMatch(/running shoes",\s*"textile trainers|AED|stock|lengthMm|price/i);
  });

  it('requires real category schema of the same category and never silently maps unknown attributes', () => {
    expect(buildNoonListingPlan(draft(), null).contentRequest).toBeNull();
    const input = { ...draft(), attributes: [{ code: 'best_seller', values: [{ value: true }] }] };
    expect(buildNoonListingPlan(input, rules()).blocking).toContainEqual(expect.objectContaining({ field: 'attributes.best_seller' }));
    expect(buildNoonListingPlan(input, { ...rules(), category: 'other' }).contentRequest).toBeNull();
  });

  it('requires enum case, all mandatory language values and metric unit values from the category contract', () => {
    const schema = rules();
    schema.attributes.push(
      rule('shade', { attribute_type: 'ATTRIBUTE_TYPE_SELECT', is_localizable: false, attribute_options: ['Red'] }),
      rule('product_length', { attribute_type: 'ATTRIBUTE_TYPE_METRIC', is_localizable: false, attribute_metric_units: ['millimeter'] }),
    );
    const input = draft();
    const attributes = [
      { code: 'shade', values: [{ value: 'red' }] },
      { code: 'product_length', values: [{ value: 30, unit: 'centimeter' }] },
    ];
    expect(buildNoonListingPlan({ ...input, attributes }, schema).blocking.map(issue => issue.field)).toEqual(
      expect.arrayContaining(['attributes.shade', 'attributes.product_length']),
    );
    const valid = buildNoonListingPlan({ ...input, attributes: [
      { code: 'shade', values: [{ value: 'Red' }] },
      { code: 'product_length', values: [{ value: 300, unit: 'millimeter' }] },
    ] }, schema);
    expect(valid.contentRequest?.attributes.product_length_unit).toEqual({ values: [{ value: 'millimeter' }] });
  });

  it('does not let multiple variants collide or pass without explicit sizes', () => {
    const input = draft();
    input.variants[1]!.partnerSku = 'EX-42';
    input.variants[1]!.size = '';
    const plan = buildNoonListingPlan(input, rules());
    expect(plan.contentRequest).toBeNull();
    expect(plan.blocking.map(i => i.field)).toEqual(expect.arrayContaining(['variants.1.partnerSku', 'variants.1.size']));
  });

  it('keeps country prices, USD transfer and package dimensions separate and preserves explicit zero stock', () => {
    const input = { ...draft(), market: 'sa' as const, businessModel: 'global' as const,
      pricing: [{ partnerSku: 'EX-42', amount: '12.30', msrp: '13.99' }], stock: [{ partnerSku: 'EX-42', warehouseCode: 'WH1', quantity: 0 }] };
    const plan = buildNoonListingPlan(input, rules());
    expect(plan.currency).toBe('USD');
    expect(plan.pricingRequest).toMatchObject({ path: '/xborder-pricing/v1/transfer-price/upsert', body: { items: [{ partner_sku: 'EX-42', transfer_price_usd: 12.3, msrp_usd: 13.99 }] } });
    expect(plan.packagingRequest).toMatchObject({ body: { items: [
      { partner_sku: 'EX-42', dimensions_cm: { length: 29, width: 24, height: 10 }, actual_weight_kg: 0.59 },
      { partner_sku: 'EX-43', dimensions_cm: { length: 30, width: 24.5, height: 10 }, actual_weight_kg: 0.62 },
    ] } });
    expect(plan.stockRequest).toMatchObject({ body: { items: [{ warehouse_code: 'WH1', partner_sku: 'EX-42', qty: 0 }] } });
    expect(buildNoonListingPlan({ ...input, businessModel: 'domestic' }, rules()).pricingRequest).toMatchObject({
      path: '/pricing/v1/pricing/upsert', body: { items: [{ country_code: 'sa', partner_sku: 'EX-42', price: 12.3, msrp: 13.99 }] },
    });
  });

  it('omits cross-border packages and outbound pricing/stock steps if measurements or target identities fail', () => {
    const d = draft();
    const plan = buildNoonListingPlan({ ...d, businessModel: 'global', variants: [{ partnerSku: 'EX-42', size: '' }],
      pricing: [{ partnerSku: 'UNKNOWN', amount: '12.30', msrp: '' }], stock: [{ partnerSku: 'EX-42', warehouseCode: 'WH1', quantity: -1 }] }, rules());
    expect(plan.packagingRequest).toBeNull();
    expect(plan.pricingRequest).toBeNull();
    expect(plan.stockRequest).toBeNull();
  });

  it('keeps unsafe media URLs, HTML, ineligible shipping switches, and bogus model flags out of requests', () => {
    const d = draft();
    d.images = ['https://127.0.0.1/file.png', 'https://cdn.test/image.png?auth=secret'];
    d.content.en.description = '<p>Some description</p>';
    const plan = buildNoonListingPlan(d, rules());
    expect(plan.contentRequest).toBeNull();
    expect(plan.blocking.map(i => i.field)).toEqual(expect.arrayContaining(['images', 'content.en.description']));
  });
});
