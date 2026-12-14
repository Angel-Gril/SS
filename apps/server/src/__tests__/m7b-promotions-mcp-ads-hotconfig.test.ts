import { describe, expect, it } from 'vitest';
import {
  evaluateBusinessDiagnoses,
  evaluatePromotionGuardRow,
} from '../routes/business-insights.js';
import { parseOzonPerformanceSkuRows, parseOzonPerformanceStatsReport } from '../routes/advertising.js';
import { validateExtensionHotConfig, DEFAULT_EXTENSION_HOT_CONFIG } from '../routes/extension-config.js';

describe('Stage M7b runtime core logic', () => {
  it('evaluatePromotionGuardRow maps camelCase productId/actionPrice, converts RUB->CNY, and flags unprofitable items even when purchase cost is missing', () => {
    const lossNoCost = evaluatePromotionGuardRow({
      item: {
        productId: 2763986608,
        title: 'Диск пильный',
        offerId: 'ZVDCTYNJBHRPSM',
        image: 'https://cdn.example/1.jpg',
        price: '21.91',
        actionPrice: '18.00',
        maxActionPrice: '22.00',
        stock: 5,
        currency: 'CNY',
      },
      local: { title: 'Диск пильный', sku: 'ZVDCTYNJBHRPSM', currency: 'CNY' },
      costCny: 0,
      rubToCnyRate: 0.078,
      commissionPct: 18,
      shippingCny: 18,
      minMarginPct: 10,
      minProfitCny: 5,
    });
    expect(lossNoCost.productId).toBe(2763986608);
    expect(lossNoCost.sku).toBe('ZVDCTYNJBHRPSM');
    expect(lossNoCost.actionPriceCny).toBe(18);
    expect(lossNoCost.estimatedProfitCny).toBeLessThan(0);
    expect(lossNoCost.unprofitable).toBe(true);
    expect(lossNoCost.verdict).toBe('UNPROFITABLE');

    const positiveNoCost = evaluatePromotionGuardRow({
      item: {
        productId: 3317256159,
        title: 'Комплект',
        offerId: 'NXINHPAZIW',
        price: '84',
        actionPrice: '84',
        currency: 'CNY',
      },
      local: null,
      costCny: 0,
      rubToCnyRate: 0.078,
      commissionPct: 18,
      shippingCny: 18,
      minMarginPct: 10,
      minProfitCny: 5,
    });
    expect(positiveNoCost.unprofitable).toBe(false);
    expect(positiveNoCost.verdict).toBe('MISSING_COST');

    const rubConverted = evaluatePromotionGuardRow({
      item: {
        productId: 9991,
        title: 'RUB Item',
        offerId: 'RUB-1',
        price: '1000',
        actionPrice: '1000',
        currency: 'RUB',
      },
      local: null,
      costCny: 30,
      rubToCnyRate: 0.08,
      commissionPct: 15,
      shippingCny: 15,
      minMarginPct: 10,
      minProfitCny: 5,
    });
    expect(rubConverted.actionPriceCny).toBe(80);
    expect(rubConverted.estimatedProfitCny).toBe(23);
    expect(rubConverted.verdict).toBe('SAFE');
  });

  it('evaluateBusinessDiagnoses flags traffic anomalies (high impression low CTR & high view low cart)', () => {
    const diagnoses = evaluateBusinessDiagnoses([
      {
        id: 'p-traffic',
        shopId: 's1',
        shopName: '老陈',
        platformProductId: '501',
        sku: 'TRAFFIC-1',
        title: '高曝光低点击商品',
        stock: 15,
        units30d: 1,
        returns30d: 0,
        revenueCny: 90,
        costCny: 40,
        ageDays: 40,
        impressions30d: 2500,
        views30d: 15,
        addToCart30d: 0,
      },
    ]);
    expect(diagnoses.some((d) => d.anomalyType === 'HIGH_IMPRESSION_LOW_CTR')).toBe(true);
  });

  it('parseOzonPerformanceStatsReport aggregates campaign statistics from Ozon Performance JSON report', () => {
    const map = parseOzonPerformanceStatsReport({
      '1001': {
        report: {
          totals: {
            views: '12000',
            clicks: '360',
            moneySpent: '450,50',
            orders: '18',
            ordersMoney: '5400,00',
          },
        },
      },
    });
    expect(map.get('1001')).toEqual({
      impressions: 12000,
      clicks: 360,
      spend: 450.5,
      orders: 18,
      revenue: 5400,
    });

    const skus = parseOzonPerformanceSkuRows({
      '1001': {
        report: {
          rows: [
            { sku: '6673931573', title: 'Thermal Set', views: '8000', clicks: '200', moneySpent: '250,00', orders: '10', ordersMoney: '2500,00' },
          ],
        },
      },
    });
    expect(skus.length).toBe(1);
    expect(skus[0]?.sku).toBe('6673931573');
    expect(skus[0]?.roi).toBe(10);
    expect(skus[0]?.acosPct).toBe(10);
  });

  it('validateExtensionHotConfig accepts valid 6-domain config and rejects invalid regexes', () => {
    const ok = validateExtensionHotConfig(DEFAULT_EXTENSION_HOT_CONFIG);
    expect(ok.ok).toBe(true);
    const bad = validateExtensionHotConfig({
      ...DEFAULT_EXTENSION_HOT_CONFIG,
      networkAndCsp: {
        ...DEFAULT_EXTENSION_HOT_CONFIG.networkAndCsp,
        localizedCspUrlRegex: '[unclosed-regex',
      },
    });
    expect(bad.ok).toBe(false);
  });
});
