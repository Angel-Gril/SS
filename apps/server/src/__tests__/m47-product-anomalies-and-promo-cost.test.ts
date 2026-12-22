import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  buildProductSyncMeta,
  getOzonProductIssues,
  hasOzonProductIssues,
} from '../services/product-sync-metadata.js';
import { buildPromotionCostLookup } from '../services/product-promotions.js';

describe('M47: Ozon product anomaly tracking & Jingpu cost resolution in Promotion Auto-Guard', () => {
  it('M47-S1: buildProductSyncMeta persists normalized ozonErrors and ozonModelCount with Chinese labels', () => {
    const meta = buildProductSyncMeta({
      barcodes: ['4600000000001'],
      statuses: {
        status: 'moderated',
        status_failed: 'moderated',
        moderate_status: 'declined',
        status_name: 'Не продаётся',
      },
      model_info: { model_id: 7089206991, count: 3 },
      errors: [
        {
          code: 'SPU_ALREADY_EXISTS_IN_ANOTHER_ACCOUNT',
          level: 'ERROR_LEVEL_ERROR',
          field: 'spu',
          attribute_id: 0,
          texts: {
            description: 'Такой же товар дублируется: 109240243593611 - 4494016',
            message: '{"DUPLICATES":[{"OFFERID":"109240243593611","COMPANYID":4494016}]}',
          },
        },
        {
          code: 'inappropriate_image_photo_rejected',
          level: 'ERROR_LEVEL_WARNING',
          field: 'pictures',
          attribute_id: 4195,
          texts: {
            description: 'Размещение неприемлемого контента на фото не допускается.',
          },
        },
      ],
    });

    expect(meta.ozonModelCount).toBe(3);
    expect(meta.ozonErrors?.length).toBe(2);
    expect(meta.ozonErrors?.[0]?.code).toBe('SPU_ALREADY_EXISTS_IN_ANOTHER_ACCOUNT');
    expect(meta.ozonErrors?.[0]?.label).toContain('重复');
    expect(meta.ozonErrors?.[1]?.code).toBe('inappropriate_image_photo_rejected');
    expect(meta.ozonErrors?.[1]?.label).toContain('删图');

    const issues = getOzonProductIssues(meta);
    expect(issues.length).toBe(2);
    expect(hasOzonProductIssues({ visibility: 'VISIBLE', status: 'moderated', images: ['https://img/1.jpg'], variants: meta })).toBe(true);
    expect(hasOzonProductIssues({ visibility: 'ARCHIVED', status: 'moderated', images: [], variants: meta })).toBe(false);
    expect(hasOzonProductIssues({
      visibility: 'VISIBLE',
      status: 'price_sent',
      images: ['https://img/1.jpg'],
      variants: { ozonStatus: { status: 'price_sent', status_name: 'Продаётся' }, ozonErrors: [] },
    })).toBe(false);
  });

  it('M47-S2: buildPromotionCostLookup resolves Jingpu directListing offerId & productId costs alongside legacy SKU', () => {
    const lookup = buildPromotionCostLookup([
      { sku: 'LEGACY-SKU-1', purchasePrice: 12.5, metadata: null },
      {
        sku: '999987239209',
        purchasePrice: 8.9,
        metadata: {
          directListing: {
            items: [
              { offerId: '999987239209-1', productId: '7447662430', price: '26.70' },
              { offerId: '999987239209-3', productId: '7447662465', price: '44.70', costCny: 14.9 },
            ],
          },
        },
      },
    ]);

    expect(lookup.resolve({ offerId: 'LEGACY-SKU-1', productId: 100 })).toBe(12.5);
    expect(lookup.resolve({ offerId: '999987239209-1', productId: 7447662430 })).toBe(8.9);
    expect(lookup.resolve({ offerId: '999987239209-3', productId: 7447662465 })).toBe(14.9);
    expect(lookup.resolve({ offerId: 'UNKNOWN-OFFER', productId: 7447662430 })).toBe(8.9);
    expect(lookup.resolve({ offerId: 'UNKNOWN-OFFER', productId: 999999 })).toBe(0);
  });

  it('M47-S3: shop route & products UI wire anomalyOnly filter and Ozon error badges', () => {
    const shopSrc = readFileSync(new URL('../routes/shop.ts', import.meta.url), 'utf8');
    const rowSrc = readFileSync(new URL('../../../../apps/web/src/components/products/product-row.tsx', import.meta.url), 'utf8');
    const barSrc = readFileSync(new URL('../../../../apps/web/src/components/products/product-filter-bar.tsx', import.meta.url), 'utf8');
    expect(shopSrc).toContain('anomalyOnly');
    expect(shopSrc).toContain('ozonErrors');
    expect(rowSrc).toContain('ozonErrors');
    expect(barSrc).toContain('异常/拒审');
  });
});
