import { z } from 'zod';
import type { YandexMarketDiagnostics } from 'shared/yandex-market-diagnostics';
import { yandexId } from './yandex-market-contract.js';
import { YandexMarketApiError, type YandexMarketClient } from './yandex-market-client.js';

const bindingSchema = z.object({
  yandexMarket: z.object({ campaignId: yandexId.nullish(), businessId: yandexId.nullish() }).nullish(),
}).nullish();

class DiagnosticError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

/** Keep provider errors out of the ERP login flow and never serialize an upstream message. */
export function yandexDiagnosticFailure(error: unknown) {
  if (error instanceof DiagnosticError) return { status: error.status, msg: error.message };
  if (error instanceof YandexMarketApiError) {
    if ([401, 403, 404].includes(error.status)) return { status: 409, msg: 'Yandex 未授权本次读取，请核对 Api-Key 和 Campaign ID 后重新测试连接。' };
    if ([420, 429].includes(error.status)) return { status: 429, msg: 'Yandex 请求额度暂不可用，请稍后再试。' };
    if (error.status === 504) return { status: 504, msg: 'Yandex 响应超时，请稍后再试。' };
  }
  return { status: 502, msg: '暂时无法读取 Yandex 店铺或令牌权限，请稍后再试。' };
}

/** Diagnostics only. Sync, publication and fulfillment keep their own authorization checks. */
export async function readYandexDiagnostics(
  shop: { clientId: string | null; config: unknown; status: string },
  client: Pick<YandexMarketClient, 'getCampaign' | 'getTokenInfo'>,
): Promise<YandexMarketDiagnostics> {
  const id = yandexId.safeParse(shop.clientId?.trim());
  if (!id.success) throw new DiagnosticError(400, '请先填写有效的 Yandex Campaign ID。');
  const saved = bindingSchema.safeParse(shop.config);
  if (!saved.success) throw new DiagnosticError(409, '店铺绑定信息无效，请重新测试连接。');
  const binding = saved.data?.yandexMarket;
  if (binding?.campaignId && binding.campaignId !== id.data) {
    throw new DiagnosticError(409, 'Campaign ID 已变更，请重新测试连接。');
  }

  // Resolve the current shop first. Its business ID also scopes the shared token request budget.
  const campaign = await client.getCampaign(id.data);
  const business = yandexId.safeParse(campaign.business?.id);
  if (campaign.id !== id.data || !business.success || (binding?.businessId && binding.businessId !== business.data)) {
    throw new DiagnosticError(409, '无法确认当前店铺与商家的对应关系，请核对凭据并重新测试连接。');
  }
  const token = await client.getTokenInfo();
  const scopes = new Set(token.authScopes);
  const writeAll = scopes.has('ALL_METHODS');
  const readAll = writeAll || scopes.has('ALL_METHODS_READ_ONLY');
  const catalogRead = readAll || scopes.has('OFFERS_AND_CARDS_MANAGEMENT') || scopes.has('OFFERS_AND_CARDS_MANAGEMENT_READ_ONLY');
  const warehouseRead = readAll || scopes.has('INVENTORY_AND_ORDER_PROCESSING') || scopes.has('INVENTORY_AND_ORDER_PROCESSING_READ_ONLY');
  const orderRead = warehouseRead || scopes.has('FINANCE_AND_ACCOUNTING');
  const pricingRead = readAll || scopes.has('PRICING') || scopes.has('PRICING_READ_ONLY');
  const placementType = campaign.placementType ?? null;
  const apiAvailability = campaign.apiAvailability ?? null;
  const matched = binding?.campaignId === id.data && binding.businessId === business.data;
  const shopActive = shop.status === 'ACTIVE';
  const connected = shopActive && matched && apiAvailability === 'AVAILABLE';
  const warehouseModelSupported = placementType === 'FBS' || placementType === 'DBS';
  const shipmentModelSupported = placementType === 'FBS';
  return {
    checkedAt: new Date().toISOString(),
    campaign: { id: id.data, businessId: business.data, placementType, apiAvailability },
    token,
    // Both stock endpoints require catalog access. The warehouse list has a different scope.
    scopeChecks: {
      catalogRead, stockRead: catalogRead, warehouseRead, pricingRead, orderRead,
      pricingWrite: writeAll || scopes.has('PRICING'),
      stockWrite: writeAll || scopes.has('OFFERS_AND_CARDS_MANAGEMENT'),
    },
    qualification: {
      businessMapping: matched ? 'MATCHED' : 'UNVERIFIED', shopActive, warehouseModelSupported, shipmentModelSupported,
      // collectYandexProducts reads prices from getCampaignOffers, not the dedicated pricing API.
      productSyncReadReady: connected && warehouseModelSupported && catalogRead && warehouseRead,
      orderSyncReadReady: connected && orderRead,
      shipmentReadReady: connected && shipmentModelSupported && warehouseRead,
    },
  };
}
