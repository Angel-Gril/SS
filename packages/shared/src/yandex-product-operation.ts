export type YandexProductOperationOutcome = {
  accepted: number;
  rejectedCount?: number;
  rejected: { offerId: string; codes: string[] }[];
};

export type YandexReviewReason =
  | 'INVALID_JOURNAL' | 'INVALID_RECEIPT' | 'LEGACY_SCOPE' | 'SHOP_INACTIVE'
  | 'CAMPAIGN_CHANGED' | 'BUSINESS_CHANGED' | 'WAREHOUSE_CHANGED' | 'AWAITING_RECEIPT'
  | 'READBACK_UNAVAILABLE' | 'INCOMPLETE_READ' | 'ORIGINAL_PRICE' | 'PRICE_CONFLICT'
  | 'PRICE_FIELDS_CONFLICT' | 'STOCK_CONFLICT' | 'VISIBILITY_CONFLICT' | 'READBACK_CHANGED';

export type YandexProductOperationResult = {
  id?: string;
  state: string;
  replayed: boolean;
  reconciled?: boolean;
  outcome?: YandexProductOperationOutcome;
  message?: string;
  reason?: YandexReviewReason;
  partial?: boolean;
};

export type YandexPendingProductOperation = {
  id: string;
  action: 'PRICE' | 'STOCK' | 'HIDE' | 'SHOW' | 'UNVERIFIED';
  state: string;
  createdAt: string;
  productCount: number;
  outcome?: YandexProductOperationOutcome;
  message?: string;
  review?: 'READBACK' | 'MANUAL' | 'WAIT';
  scope?: 'BUSINESS_PRICE' | 'CAMPAIGN_PRICE' | 'WAREHOUSE' | 'WAREHOUSE_GROUP' | 'VISIBILITY' | 'UNVERIFIED';
  reason?: YandexReviewReason;
};

export type YandexPendingProductPage = { rows: YandexPendingProductOperation[]; nextCursor: string | null };
