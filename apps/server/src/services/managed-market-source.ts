import { MarketReadError } from './market-read-contract.js';
import { parseTakealotReadProfile, readTakealotSnapshot, takealotReadScope } from './market-read-source.js';

const statusLabels = {
  buyable: '可售', not_buyable: '暂不可售', disabled_by_seller: '卖家已停用', disabled_by_takealot: '平台已停用',
};

export async function resolveManagedMarketSource(raw: unknown, assertCurrent: () => Promise<void>) {
  if (typeof assertCurrent !== 'function') throw new MarketReadError('invalid');
  const data = parseTakealotReadProfile(raw);
  const identity = String(data.sellerId);
  const filter = data.action === 'catalog' && data.status ? ' · ' + statusLabels[data.status] : '';
  return {
    identity,
    scopeKey: data.action === 'catalog' ? 'catalog:' + (data.status ?? 'all') : 'warehouse:' + data.offerId,
    scope: '南非站 · ' + takealotReadScope(data) + filter,
    // A successful seller GET must match the configured seller before any offer request.
    read: () => readTakealotSnapshot(data, identity, assertCurrent),
  };
}
