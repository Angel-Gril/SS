// 多店铺 / 店群一键批量铺货计划生成器（复用单店审核产出 + 分店货号/差价/防雷同首图轮换/标题差异化）。
// 每家分店产出完全独立的 review 计划与 SW 后台队列运行记录（ss-erp:jingpu:run:v1:<platform>:<productId>:<clientId>），
// 严格遵守 Ozon 低价最小折扣差（售价 <= 25 时原价至少高于售价 2.00）并避免店群同图同文互撞复制禁令。
import { buildAntiDupParams } from './anti-dup-canvas.js';

const OZON_LOW_PRICE_THRESHOLD = 25;
const OZON_LOW_PRICE_MIN_DISCOUNT = 2;
const OZON_LOW_PRICE_SAFE_GAP = 2.5;
const MAX_TITLE = 200;
const PREFIX_RE = /^[A-Za-z0-9_-]{0,24}$/u;

const text = (value) => String(value ?? '').trim();
const money = (value) => Math.round(value * 100) / 100;

function rotateImagesForStore(images, storeIndex) {
  const list = Array.isArray(images) ? images.filter(Boolean) : [];
  if (list.length <= 1 || storeIndex === 0) return [...list];
  const shift = storeIndex % list.length;
  return [...list.slice(shift), ...list.slice(0, shift)];
}

function adjustStorePrices(item, { priceMultiplierPct = 100, priceDeltaCny = 0 }) {
  const basePrice = Number(item.price);
  const pct = Number(priceMultiplierPct);
  const delta = Number(priceDeltaCny) || 0;
  if (!Number.isFinite(basePrice) || basePrice <= 0) return { price: item.price, oldPrice: item.oldPrice };
  const ratio = Number.isFinite(pct) && pct >= 30 && pct <= 500 ? pct / 100 : 1;
  const nextPrice = Math.max(0.5, money(basePrice * ratio + delta));
  let nextOld = null;
  const baseOld = Number(item.oldPrice);
  if (Number.isFinite(baseOld) && baseOld > basePrice) {
    const oldFactor = baseOld / basePrice;
    nextOld = money(nextPrice * oldFactor);
    if (nextPrice <= OZON_LOW_PRICE_THRESHOLD && money(nextOld - nextPrice) <= OZON_LOW_PRICE_MIN_DISCOUNT) {
      nextOld = money(nextPrice + OZON_LOW_PRICE_SAFE_GAP);
    }
  } else if (Number.isFinite(baseOld) && baseOld === basePrice) {
    nextOld = nextPrice;
  }
  return {
    price: nextPrice.toFixed(2),
    oldPrice: nextOld !== null ? nextOld.toFixed(2) : null,
  };
}

function adjustStoreTitle(name, suffix) {
  const base = text(name);
  const add = text(suffix);
  if (!add) return base.slice(0, MAX_TITLE);
  if (base.toLowerCase().includes(add.toLowerCase())) return base.slice(0, MAX_TITLE);
  const joined = `${base}, ${add}`;
  return joined.length <= MAX_TITLE ? joined : base.slice(0, MAX_TITLE);
}

/**
 * 基于单店已审核通过的 baseReview，为 1..N 个目标店铺生成独立防雷同上架计划。
 */
export function buildFleetStorePlans({ baseReview, targets, antiDup = true }) {
  if (!baseReview?.cards?.length) throw new Error('缺少审核通过的基础铺货计划');
  if (!Array.isArray(targets) || !targets.length) throw new Error('至少选择一个目标店铺');

  const seenClients = new Set();
  const plans = [];

  targets.forEach((target, storeIndex) => {
    const clientId = text(target?.clientId);
    if (!/^\d{4,12}$/u.test(clientId)) throw new Error(`店铺 Client-Id 无效：${clientId}`);
    if (seenClients.has(clientId)) throw new Error(`重复选择同一店铺：${clientId}`);
    seenClients.add(clientId);

    const rawPrefix = text(target.offerPrefix);
    if (!PREFIX_RE.test(rawPrefix)) throw new Error(`店铺 ${clientId} 货号前缀仅允许字母、数字、下划线或短横线`);
    const prefix = rawPrefix;
    const rotateImages = target.rotateImages !== false && antiDup;
    const antiDupParams = antiDup
      ? buildAntiDupParams({ storeIndex, seed: `${baseReview.offerBase}:${clientId}`, watermarkText: target.watermarkText || '' })
      : null;

    const cards = baseReview.cards.map((card) => ({
      cardBase: `${prefix}${card.cardBase}`,
      segment: card.segment,
      items: card.items.map((item) => {
        const prices = adjustStorePrices(item, target);
        return {
          ...structuredClone(item),
          offerId: `${prefix}${item.offerId}`,
          price: prices.price,
          oldPrice: prices.oldPrice,
          name: adjustStoreTitle(item.name, target.titleSuffix),
          images: rotateImages ? rotateImagesForStore(item.images, storeIndex) : [...item.images],
        };
      }),
    }));

    const stockCount = Number.isSafeInteger(Number(target.stock)) && Number(target.stock) >= 0
      ? Number(target.stock)
      : Number(baseReview.stock?.count) || 0;
    const warehouseId = Number(target.warehouseId) || Number(baseReview.stock?.warehouseId) || null;

    plans.push({
      storeIndex,
      clientId,
      erpShopId: text(target.erpShopId),
      label: text(target.label) || `店铺 ${clientId}`,
      offerPrefix: prefix,
      antiDupParams,
      review: {
        offerBase: `${prefix}${baseReview.offerBase}`,
        cards,
        stock: { count: stockCount, warehouseId: stockCount > 0 ? warehouseId : null },
      },
    });
  });

  return plans;
}

/** 为分店铺货计划构造独立的本地运行记录，供 SW 后台队列按 clientId 隔离并行推进第 8~9 阶段。 */
export function buildFleetRunRecord({ platform, productId, storePlan, baseRecord = null, now = Date.now() }) {
  const offers = {};
  for (const card of storePlan.review.cards) {
    for (const item of card.items) {
      offers[item.offerId] = {
        card: card.cardBase, state: 'new', taskId: null, productId: 0, priced: false, stocked: false, errors: [],
      };
    }
  }
  const doneStage = (output) => ({ status: 'done', attempts: 1, prepared: null, progress: null, output: output ?? null, error: null });
  return {
    platform: text(platform).toLowerCase(),
    productId: text(productId),
    fleetClientId: storePlan.clientId,
    createdAt: now,
    updatedAt: now,
    lock: null,
    stages: {
      collect: doneStage(baseRecord?.stages?.collect?.output ?? null),
      sku: doneStage(baseRecord?.stages?.sku?.output ?? null),
      category: doneStage(baseRecord?.stages?.category?.output ?? null),
      vision: { status: 'skipped', attempts: 0, prepared: null, progress: null, output: null, error: null },
      copy: doneStage(baseRecord?.stages?.copy?.output ?? null),
      images: doneStage(baseRecord?.stages?.images?.output ?? null),
      translate: { status: 'skipped', attempts: 0, prepared: null, progress: null, output: null, error: null },
      review: doneStage(storePlan.review),
      upload: { status: 'failed', attempts: 0, prepared: null, progress: { pictures: null, offers }, output: null, error: { message: '等待后台店群队列上传' } },
      sync: { status: 'pending', attempts: 0, prepared: null, progress: null, output: null, error: null },
    },
  };
}
