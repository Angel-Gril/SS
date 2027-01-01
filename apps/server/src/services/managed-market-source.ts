import { MarketReadError } from './market-read-contract.js';
import { parseWildberriesReadProfile, readWildberriesSnapshot } from './market-read-source.js';

export async function resolveManagedMarketSource(raw: unknown, assertCurrent: () => Promise<void>) {
  if (typeof assertCurrent !== 'function') throw new MarketReadError('invalid');
  const { data, sid } = parseWildberriesReadProfile(raw);
  const market = data.region === 'cn' ? '中国站' : '俄罗斯站';
  return {
    // WB confirms the unmodified credential at read time. Its sid is only a grouping key here.
    identity: sid,
    scopeKey: data.action === 'cards' ? 'cards:' + data.region
      : ['stocks', data.region, data.warehouseId, data.chrtIds.join(',')].join(':'),
    scope: data.action === 'cards' ? market + ' · 首批商品卡 · 最多 20 件'
      : market + ' · FBS 仓 ' + data.warehouseId + ' · 指定 ' + data.chrtIds.length + ' 个尺码库存',
    read: () => readWildberriesSnapshot(data, assertCurrent),
  };
}
