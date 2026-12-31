
import { noonMarkets, type NoonMarket } from './noon-listing';

export interface NoonCostingInput {
  costCny: string;
  fulfilmentCny: string;
  reserveCny: string;
  exchangeCnyPerUnit: string;
  fixedChannelFee: string;
  channelFeePercent: string;
  targetMarginPercent: string;
}

const maxPriceCents = 9_999_999_999n;

function scaled(text: string, decimals: number, integerDigits = 8): bigint | null {
  const re = new RegExp('^(?:0|[1-9]\\d{0,' + (integerDigits - 1) + '})(?:\\.\\d{1,' + decimals + '})?$');
  if (!re.test(text)) return null;
  const [whole, fraction = ''] = text.split('.');
  return BigInt(whole! + fraction.padEnd(decimals, '0'));
}

function divideUp(n: bigint, d: bigint) { return (n + d - 1n) / d; }
function centsText(value: bigint) { return (value / 100n).toString() + '.' + (value % 100n).toString().padStart(2, '0'); }

export function quoteNoonPrice(market: NoonMarket, mode: 'global' | 'domestic', input: NoonCostingInput) {
  const cost = scaled(input.costCny, 2);
  const freight = scaled(input.fulfilmentCny || '0', 2);
  const reserve = scaled(input.reserveCny || '0', 2);
  const rate = scaled(input.exchangeCnyPerUnit, 6, 5);
  const fixed = scaled(input.fixedChannelFee || '0', 2);
  const percentage = scaled(input.channelFeePercent || '0', 2, 3);
  const margin = scaled(input.targetMarginPercent || '0', 2, 3);
  if (cost == null || cost <= 0n || freight == null || reserve == null || rate == null || rate <= 0n || fixed == null
    || percentage == null || margin == null || percentage + margin >= 10_000n) return null;

  // CNY per one unit of target currency, including known costs and explicit reserves.
  const landed = cost + freight + reserve;
  const priceNumerator = landed * 1_000_000n + fixed * rate;
  const base = divideUp(priceNumerator, rate);
  const breakEven = divideUp(priceNumerator * 10_000n, rate * (10_000n - percentage));
  const desired = divideUp(priceNumerator * 10_000n, rate * (10_000n - percentage - margin));
  if (desired > maxPriceCents) return null;
  return {
    currency: mode === 'global' ? 'USD' : noonMarkets[market].currency,
    landedCostCny: centsText(landed), baseCost: centsText(base), breakEven: centsText(breakEven), suggestedPrice: centsText(desired),
  };
}
