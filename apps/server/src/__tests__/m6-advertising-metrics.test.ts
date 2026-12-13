import { describe, expect, it } from 'vitest';
import { computeAdPerformanceMetrics } from '../routes/advertising.js';

describe('Stage M6 Ozon Performance advertising metrics', () => {
  it('computes CTR, CPC, ROI, and ACOS accurately and handles zero denominators safely', () => {
    const m = computeAdPerformanceMetrics({
      impressions: 10000,
      clicks: 250,
      spend: 500,
      orders: 20,
      revenue: 2500,
    });
    expect(m.ctrPct).toBe(2.5);
    expect(m.cpc).toBe(2);
    expect(m.roi).toBe(5);
    expect(m.acosPct).toBe(20);

    const zero = computeAdPerformanceMetrics({ impressions: 0, clicks: 0, spend: 0, orders: 0, revenue: 0 });
    expect(zero.ctrPct).toBe(0);
    expect(zero.cpc).toBe(0);
    expect(zero.roi).toBe(0);
    expect(zero.acosPct).toBe(0);
  });
});
