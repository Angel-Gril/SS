import { createPrivateKey } from 'node:crypto';
import { noonBatchLookup } from 'shared/noon-batch-reads';
import { NoonClient } from './noon-client.js';
import { serviceAccount } from './noon-config.js';
import { MarketReadError } from './market-read-contract.js';
import { readNoonSnapshot } from './market-read-source.js';

export async function resolveManagedMarketSource(raw: unknown, assertCurrent: () => Promise<void>) {
  if (typeof assertCurrent !== 'function' || !raw || typeof raw !== 'object' || Array.isArray(raw) || 'mode' in raw) {
    throw new MarketReadError('invalid');
  }
  const { account: candidate, ...lookup } = raw as Record<string, unknown>;
  const account = serviceAccount.strict().safeParse(candidate);
  const params = noonBatchLookup.safeParse({ ...lookup, mode: 'live-readonly' });
  if (!account.success || !params.success) throw new MarketReadError('invalid');
  try {
    const privateKey = createPrivateKey(account.data.private_key);
    if (privateKey.asymmetricKeyType !== 'rsa' || (privateKey.asymmetricKeyDetails?.modulusLength ?? 0) < 2048) throw new Error();
  } catch { throw new MarketReadError('invalid'); }
  const input = params.data;
  input.skus.sort();
  const dimension = input.action === 'prices' ? input.market : input.warehouse;
  const label = input.action === 'prices' ? input.market.toUpperCase() + ' 站售价' : '单仓库存';
  return {
    identity: account.data.project_code,
    scopeKey: JSON.stringify([input.action, dimension, input.skus]),
    scope: 'Noon · ' + label + ' · 指定 ' + input.skus.length + ' 个 SKU',
    async read() {
      let stopped = false;
      let cause: unknown;
      const client = new NoonClient(account.data, 'live-readonly', async (url, init) => {
        try { await assertCurrent(); } catch (error) { stopped = true; cause = error; throw error; }
        return fetch(url, init);
      });
      try { return await readNoonSnapshot(client, input); }
      catch (error) { if (stopped) throw cause; throw error; }
    },
  };
}
