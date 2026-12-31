
import { describe, expect, it } from 'vitest';
import { quoteNoonPrice } from 'shared/noon-costing';

const input = {
  costCny: '72.00', fulfilmentCny: '18.00', reserveCny: '0.00', exchangeCnyPerUnit: '2.000000',
  fixedChannelFee: '1.00', channelFeePercent: '15.00', targetMarginPercent: '10.00',
};

describe('Noon 待审核定价试算', () => {
  it('calculates landed cost, minimum price and target with conservative currency rounding', () => {
    expect(quoteNoonPrice('ae', 'domestic', input)).toEqual({
      currency: 'AED', landedCostCny: '90.00', baseCost: '46.00', breakEven: '54.12', suggestedPrice: '61.34',
    });
    expect(quoteNoonPrice('sa', 'global', { ...input, exchangeCnyPerUnit: '7.25' })?.currency).toBe('USD');
    expect(quoteNoonPrice('eg', 'domestic', input)?.currency).toBe('EGP');
  });

  it('includes zero fees, separates base CNY and preserves exact rounding at one cent', () => {
    expect(quoteNoonPrice('eg', 'domestic', {
      costCny: '0.01', fulfilmentCny: '', reserveCny: '', exchangeCnyPerUnit: '0.2',
      fixedChannelFee: '', channelFeePercent: '', targetMarginPercent: '',
    })).toEqual({ currency: 'EGP', landedCostCny: '0.01', baseCost: '0.05', breakEven: '0.05', suggestedPrice: '0.05' });
  });

  it.each([
    { exchangeCnyPerUnit: '' }, { exchangeCnyPerUnit: '0' }, { exchangeCnyPerUnit: '1e-2' },
    { costCny: '0' }, { costCny: '-1.00' }, { costCny: 'NaN' }, { reserveCny: '0.001' },
    { fulfilmentCny: ' ' }, { fixedChannelFee: '1e5' }, { targetMarginPercent: '85' }, { channelFeePercent: '100' },
    { exchangeCnyPerUnit: '0.000001', costCny: '99999999.99' },
  ])('rejects invalid, incomplete or unrepresentable inputs', patch => {
    expect(quoteNoonPrice('ae', 'domestic', { ...input, ...patch })).toBeNull();
  });
});
