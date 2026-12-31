/** ApiKeyScopeType values returned by getAuthTokenInfo, not OpenAPI's method names. */
export const YANDEX_TOKEN_SCOPES = [
  'ALL_METHODS', 'ALL_METHODS_READ_ONLY',
  'INVENTORY_AND_ORDER_PROCESSING', 'INVENTORY_AND_ORDER_PROCESSING_READ_ONLY',
  'PRICING', 'PRICING_READ_ONLY',
  'OFFERS_AND_CARDS_MANAGEMENT', 'OFFERS_AND_CARDS_MANAGEMENT_READ_ONLY',
  'PROMOTION', 'PROMOTION_READ_ONLY', 'FINANCE_AND_ACCOUNTING', 'COMMUNICATION',
  'SETTINGS_MANAGEMENT', 'SUPPLIES_MANAGEMENT_READ_ONLY',
] as const;

export type YandexTokenScope = (typeof YANDEX_TOKEN_SCOPES)[number];
export type YandexTokenInfo = { authScopes: YandexTokenScope[]; unknownScopeCount: number };

/** A point-in-time read projection. No credentials, user-supplied labels or action authorization. */
export interface YandexMarketDiagnostics {
  checkedAt: string;
  campaign: {
    id: string;
    businessId: string;
    placementType: 'FBS' | 'FBY' | 'DBS' | 'LAAS' | null;
    apiAvailability: 'AVAILABLE' | 'DISABLED_BY_INACTIVITY' | 'DISABLED_BY_NO_ACTIVE_CONTRACT'
      | 'MANUALLY_DISABLED' | 'DISABLED_BY_NO_PLACEMENT_TYPE' | null;
  };
  token: YandexTokenInfo;
  scopeChecks: {
    catalogRead: boolean;
    pricingRead: boolean;
    stockRead: boolean;
    warehouseRead: boolean;
    orderRead: boolean;
    pricingWrite: boolean;
    stockWrite: boolean;
  };
  qualification: {
    businessMapping: 'MATCHED' | 'UNVERIFIED';
    shopActive: boolean;
    warehouseModelSupported: boolean;
    shipmentModelSupported: boolean;
    productSyncReadReady: boolean;
    orderSyncReadReady: boolean;
    shipmentReadReady: boolean;
  };
}
