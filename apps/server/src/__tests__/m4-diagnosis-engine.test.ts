import { describe, expect, it } from 'vitest';
import { evaluateBusinessDiagnoses } from '../routes/business-insights.js';

describe('Stage M4 business diagnosis engine', () => {
  it('flags negative margin, low margin, high return rate, and 30d zero-sales stagnant SKUs with proper priorities', () => {
    const diagnoses = evaluateBusinessDiagnoses([
      {
        id: 'p1', shopId: 's1', shopName: 'BINI', platformProductId: '101', sku: 'SKU-LOSS',
        title: '亏损商品', stock: 10, units30d: 4, returns30d: 0, revenueCny: 120, costCny: 160, ageDays: 45,
      },
      {
        id: 'p2', shopId: 's1', shopName: 'BINI', platformProductId: '102', sku: 'SKU-RET',
        title: '高退货商品', stock: 12, units30d: 10, returns30d: 3, revenueCny: 500, costCny: 250, ageDays: 60,
      },
      {
        id: 'p3', shopId: 's2', shopName: 'DOIT', platformProductId: '103', sku: 'SKU-STAG',
        title: '滞销品', stock: 8, units30d: 0, returns30d: 0, revenueCny: 0, costCny: 0, ageDays: 40,
      },
    ]);

    expect(diagnoses.find((d) => d.sku === 'SKU-LOSS')?.anomalyType).toBe('NEGATIVE_MARGIN');
    expect(diagnoses.find((d) => d.sku === 'SKU-LOSS')?.priority).toBe('P0');
    expect(diagnoses.find((d) => d.sku === 'SKU-RET')?.anomalyType).toBe('HIGH_RETURN_RATE');
    expect(diagnoses.find((d) => d.sku === 'SKU-RET')?.severity).toBe('critical');
    expect(diagnoses.find((d) => d.sku === 'SKU-STAG')?.anomalyType).toBe('ZERO_SALES_30D');
    expect(diagnoses.find((d) => d.sku === 'SKU-STAG')?.priority).toBe('P2');
  });
});
