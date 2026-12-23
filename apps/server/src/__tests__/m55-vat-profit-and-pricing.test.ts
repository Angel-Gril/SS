import { describe, it, expect } from 'vitest';
import { computeInclusiveVat } from '../routes/finance.js';

describe('M55: inclusive cross-border VAT calculation (22% Russia VAT)', () => {
  it('returns 0 when vatRate or revenue is 0 / invalid', () => {
    expect(computeInclusiveVat(100, 0)).toBe(0);
    expect(computeInclusiveVat(0, 0.22)).toBe(0);
    expect(computeInclusiveVat(-50, 0.22)).toBe(0);
  });

  it('extracts inclusive VAT accurately via R * r / (1 + r) for 22% VAT', () => {
    // 含税售价 122 元、22% 增值税 -> 不含税 100 元，增值税正好 22 元
    expect(computeInclusiveVat(122, 0.22)).toBeCloseTo(22, 6);
    // 含税售价 100 元、22% 增值税 -> 100 * 22 / 122 ≈ 18.0328 元
    expect(computeInclusiveVat(100, 0.22)).toBeCloseTo(18.032787, 4);
  });

  it('clamps extreme vatRate at 50%', () => {
    expect(computeInclusiveVat(150, 0.9)).toBeCloseTo(50, 6);
  });
});
