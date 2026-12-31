export type MarketReadFailure = 'invalid' | 'unauthorized' | 'limited' | 'invalid-response' | 'unavailable';

export class MarketReadError extends Error {
  constructor(readonly code: MarketReadFailure) { super(code); }
}

export type MarketReadRow = {
  key: string; title?: string; sellerSku?: string; price?: number | null; currency?: string;
  stock?: number | null; warehouse?: string; state?: string;
};
export type MarketReadSnapshot = { rows: MarketReadRow[]; hasMore: boolean };
export type MarketReadSource = { scope: string; binding: string; read(): Promise<MarketReadSnapshot> };
