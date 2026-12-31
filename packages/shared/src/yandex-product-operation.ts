export type YandexProductOperationOutcome = {
  accepted: number;
  rejected: { offerId: string; codes: string[] }[];
};

export type YandexProductOperationResult = {
  id?: string;
  state: string;
  replayed: boolean;
  reconciled?: boolean;
  outcome?: YandexProductOperationOutcome;
  message?: string;
};

export type YandexPendingProductOperation = {
  id: string;
  action: 'PRICE' | 'STOCK' | 'HIDE' | 'SHOW';
  state: string;
  createdAt: string;
  productCount: number;
  outcome?: YandexProductOperationOutcome;
  message?: string;
};
