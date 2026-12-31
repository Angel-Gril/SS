
import { describe, expect, it } from 'vitest';
import { catalogItemInput, emptyPackage, type CatalogVariant } from 'shared/catalog-workspace';
import { defaultNoonDraft, noonListingInput } from 'shared/noon-listing';
import { buildNoonListingPlan } from '../services/noon-listing-plan.js';

const variant: CatalogVariant = {
  key: 'color-size-source123', internalSku: 'stock-M', label: '白 / 42', packaging: emptyPackage,
  options: [{ name: '颜色', value: '白' }, { name: '尺码', value: '42' }],
};
describe('平台无关的商品规格', () => {
  it('accepts normalized bounded variant attributes and packaging without platform fields', () => {
    const parsed = catalogItemInput.safeParse({ title: '商品试验', variants: [variant] });
    expect(parsed.success).toBe(true);
    if (parsed.success) expect(parsed.data.variants).toEqual([variant]);
    expect(catalogItemInput.safeParse({ title: '商品试验', variants: [{ ...variant, stock: 2 }] }).success).toBe(false);
  });
  it('rejects duplicate stable keys, duplicate internal SKUs, and duplicate attribute labels within one variant', () => {
    for (const variants of [
      [variant, { ...variant, internalSku: 'other' }],
      [variant, { ...variant, key: 'other', internalSku: 'STOCK-m' }],
      [{ ...variant, options: [{ name: '颜色', value: '红' }, { name: '颜色', value: '蓝' }] }],
    ]) expect(catalogItemInput.safeParse({ title: '商品试验', variants }).success).toBe(false);
  });
  it('never sends ERP variant IDs or source internal SKUs in platform packets', () => {
    const d = defaultNoonDraft('ae');
    const parsed = noonListingInput.parse({ ...d, variants: [
      { partnerSku: 'NOON-42', size: '42', sourceVariantKey: variant.key },
    ], pricing: [{ partnerSku: 'NOON-42', amount: '99', msrp: '' }] });
    const result = buildNoonListingPlan(parsed, null);
    expect(result.pricingRequest?.body).toEqual({ items: [{ partner_sku: 'NOON-42', country_code: 'ae', price: 99 }] });
    expect(JSON.stringify(result)).not.toContain(variant.key);
    expect(JSON.stringify(result)).not.toContain(variant.internalSku);
  });
});
