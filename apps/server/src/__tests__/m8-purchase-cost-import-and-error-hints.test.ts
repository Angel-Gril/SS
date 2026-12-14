import { describe, expect, it } from 'vitest';
import { parsePurchaseCostCsvRows } from '../routes/finance.js';
import { explainOzonError } from 'shared/ozon-error-hints';

describe('Stage M8 purchase cost CSV import & Ozon Chinese error guide', () => {
  it('parses UTF-8 BOM CSV/TSV purchase cost rows for both SKU and postingNumber', () => {
    const csv = '﻿sku,purchasePrice,postingNumber\nSKU-001,28.50,\n,45.00,12345678-0001-1\nBAD-ROW,-5,\n';
    const rows = parsePurchaseCostCsvRows(csv);
    expect(rows).toEqual([
      { sku: 'SKU-001', postingNumber: '', purchaseCostCny: 28.5 },
      { sku: '', postingNumber: '12345678-0001-1', purchaseCostCny: 45 },
    ]);
  });

  it('explains cross-shop visual duplicate, stock cooldown, and invalid video cover errors in Chinese', () => {
    const dup = explainOzonError('ERROR_LEVEL_ERROR: SPU_ALREADY_EXISTS_IN_ANOTHER_ACCOUNT');
    expect(dup?.code).toBe('OZON_CROSS_SHOP_VISUAL_DUPLICATE');
    expect(dup?.message).toContain('轮换首图');

    const cooldown = explainOzonError('Stock is updated too frequently / PRODUCT_IS_NOT_CREATED');
    expect(cooldown?.code).toBe('OZON_STOCK_COOLDOWN');

    const video = explainOzonError('视频封面链接无效 / invalid video cover');
    expect(video?.code).toBe('OZON_VIDEO_COVER_INVALID');
  });
});
