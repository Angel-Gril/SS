// 上架台账（方案第 3 节 ledger.js、第 4 节「上架只失败一部分时卡成死局」）。规则从旧面板 rememberPublished、
// readPublishedSources 和 runPrecheck 里的台账检查搬来：
//   - 同一个 1688 货源换货号前缀重发，Ozon 会判「类似商品重复」（SPU_ALREADY_EXISTS），所以重发前先查台账；
//   - 旧面板的台账 ss-erp:published-sources:v1 只读不写：里面记着旧面板用过的前缀，通道用别的前缀上架同一个货源时拦下。
// 和旧面板不同：
//   - 只在一个货号上架成功（Ozon 上已经建出商品、价格设好、要设库存时库存也设好）之后才记；旧面板在商品刚建出来、
//     价格库存还没设时就记了整个前缀；
//   - 按货号逐条记，每个货源一条 ss-erp:jingpu:ledger:v1:<平台>:<商品号>；只有上传阶段在持有这个商品的运行锁时写它，
//     不需要另外的互斥。记不上时上传阶段失败，下次「继续」再记（已经上架的货号不会重传）。
import { runKey } from './run-store.js';

const LEGACY_KEY = 'ss-erp:published-sources:v1';
const KEY_PREFIX = 'ss-erp:jingpu:ledger:v1:';

export function ledgerKey(platform, productId) {
  return KEY_PREFIX + runKey(platform, productId).slice('ss-erp:jingpu:run:v1:'.length);
}

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const text = (value) => String(value ?? '').trim();

/** 旧面板台账里这个货源用过的前缀：拆卡时是卡号前缀（splitBases），普通上架是货号前缀（offerBase）。 */
export function legacyBases(entry, split) {
  if (!isObject(entry)) return [];
  if (split) return Array.isArray(entry.splitBases) ? entry.splitBases.map(text) : (entry.splitBase ? [text(entry.splitBase)] : []);
  return entry.offerBase ? [text(entry.offerBase)] : [];
}

/** 旧面板用别的前缀上架过这个货源时返回说明，否则返回空串。 */
export function legacyConflict({ legacy, offerBase, split }) {
  const bases = legacyBases(legacy, split).filter(Boolean);
  if (!bases.length || bases.includes(text(offerBase))) return '';
  return `这个货源已经由旧面板用前缀 ${bases.join('/').slice(0, 120)} 上架过（${text(legacy.at).slice(0, 10)}），`
    + '换前缀重发会被 Ozon 判「类似商品重复」。要改这些商品请回旧面板用原前缀更新。';
}

/** storage 见 run-store.js（页面里是 chrome.storage.local）；now 只给测试替换。 */
export function createLedger({ storage, now = () => new Date().toISOString() }) {
  if (typeof storage?.get !== 'function' || typeof storage?.set !== 'function') throw new TypeError('createLedger 需要 storage');

  async function readOwn(platform, productId) {
    const value = await storage.get(ledgerKey(platform, productId));
    if (value == null) return {};
    if (!isObject(value) || !isObject(value.offers)) throw new Error(`上架台账已损坏，没有改动它：${ledgerKey(platform, productId)}`);
    return value.offers;
  }

  return Object.freeze({
    /** { offers: { 货号: { cardBase, productId, at } }, legacy: 旧面板台账里这个货源的那一条或 null }。 */
    async read(platform, productId) {
      const offers = await readOwn(platform, productId);
      const legacyAll = await storage.get(LEGACY_KEY);
      const legacy = isObject(legacyAll) && isObject(legacyAll[productId]) ? legacyAll[productId] : null;
      return { offers, legacy };
    },
    /** 记下上架成功的货号：entries = [{ offerId, cardBase, productId }]。 */
    async record(platform, productId, entries) {
      if (!entries.length) return;
      const offers = await readOwn(platform, productId);
      const at = now();
      for (const entry of entries) {
        offers[text(entry.offerId)] = { cardBase: text(entry.cardBase), productId: Number(entry.productId) || 0, at };
      }
      await storage.set(ledgerKey(platform, productId), { platform, productId, offers });
    },
  });
}
