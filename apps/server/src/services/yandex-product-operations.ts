import { createHash, randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { YandexPendingProductOperation, YandexPendingProductPage, YandexProductOperationResult, YandexReviewReason } from 'shared/yandex-product-operation';
import type { Prisma, YandexOfferPublishOperation } from '@prisma/client';
import { prisma } from '../lib/prisma.js';
import { readYandexBusiness, readYandexShopContext, yandexUpdateAccepted } from './yandex-market-catalog.js';
import { YandexMarketApiError, type YandexMarketClient } from './yandex-market-client.js';
import { calculateBatchPrice } from './product-pricing.js';
import { productMutationReceipt, productPrice, publicYandexRejectionCodes, validYandexDiscountBase, yandexProductOfferIds, type ProductPrice } from './yandex-product-write-contract.js';

const productIds = z.array(z.string().min(1).max(100)).min(1).max(100).refine(ids => new Set(ids).size === ids.length);
const amount = z.string().regex(/^\d{1,9}(?:\.\d{1,2})?$/u);
const priceChange = z.object({ mode: z.enum(['set', 'multiply', 'discount', 'increase', 'add']),
  value: z.string().regex(/^-?\d{1,9}(?:\.\d{1,4})?$/u),
}).strict().superRefine((v, ctx) => {
  const n = Number(v.value);
  if ((v.mode === 'add' ? n === 0 : n <= 0) || (v.mode === 'discount' && n >= 100)) ctx.addIssue({ code: 'custom', message: '请输入有效调价数值；折扣须低于100%，加减额不能为零' });
});
const pricePreviewInput = z.object({ productIds, priceChange, oldPrice: amount.optional() }).strict();
type PriceTarget = { productId: string; offerId: string; previousPrice: number | null; price: ProductPrice };

export const yandexProductCommand = z.object({
  action: z.enum(['PRICE', 'STOCK', 'HIDE', 'SHOW']), productIds,
  confirm: z.literal(true), idempotencyKey: z.string().min(16).max(200), checkOnly: z.literal(true).optional(),
  price: z.string().regex(/^\d+(?:\.\d{1,2})?$/u).optional(), oldPrice: z.string().regex(/^\d+(?:\.\d{1,2})?$/u).optional(),
  priceChange: priceChange.optional(), pricePreviewHash: z.string().regex(/^[a-f0-9]{64}$/u).optional(),
  stock: z.number().int().min(0).max(2000000000).optional(), warehouseId: z.number().int().positive().safe().optional(), expectedWarehouseGroupId: z.number().int().positive().safe().nullable().optional(),
  allowBusinessPrice: z.boolean().default(false), allowWarehouseGroup: z.boolean().default(false),
}).strict().superRefine((c, ctx) => {
  if (c.priceChange && (c.action !== 'PRICE' || c.price !== undefined || !c.pricePreviewHash)) ctx.addIssue({ code: 'custom', message: '批量调价必须先预览，且不能同时传入固定售价' });
  if (c.pricePreviewHash && !c.priceChange) ctx.addIssue({ code: 'custom', message: '价格预览缺少调价参数' });
  if (c.action === 'PRICE' && !c.priceChange && (!c.price || Number(c.price) <= 0 || Number(c.price) > 100000000 || (c.oldPrice && (Number(c.oldPrice) < Number(c.price) || Number(c.oldPrice) > 100000000)))) ctx.addIssue({ code: 'custom', message: '售价必须为正数，划线价不能低于售价' });
  if (c.action === 'STOCK' && (c.stock === undefined || !c.warehouseId)) ctx.addIssue({ code: 'custom', message: '库存修改必须选择仓库并填写非负整数' });
});

type Input = { shop: { id: string; status: string; clientId: string | null; config: unknown; apiKeyEncrypted?: string }; client: Pick<YandexMarketClient, 'getCampaign' | 'getBusinessSettings' | 'getShopWarehouses' | 'getCampaignOffers' | 'getProductPrices' | 'getStocks' | 'updateProductPrices' | 'updateProductStocks' | 'setProductHidden'>; ownerUserId: string; actorUserId: string; body: unknown };
type Settings = Awaited<ReturnType<Input['client']['getBusinessSettings']>>;
type StockTarget = { warehouseId: number; groupId: number | null };
type ScopedPrices = Awaited<ReturnType<Input['client']['getProductPrices']>>;
type ProductCommand = Omit<z.infer<typeof yandexProductCommand>, 'checkOnly'>;
type RecoveryInput = Pick<Input, 'shop' | 'ownerUserId' | 'client'>;
const currency = (value: string | undefined) => value === 'RUR' ? 'RUB' : value;
const priceScope = (settings: { onlyDefaultPrice: boolean }) => settings.onlyDefaultPrice ? 'BUSINESS' : 'CAMPAIGN';

function preDispatch(message: string) {
  return Object.assign(new Error(message), { notDispatched: true });
}

async function beforeReservation<T>(read: () => Promise<T>): Promise<T> {
  try { return await read(); }
  catch (error) {
    if (error instanceof YandexMarketApiError) {
      if ([401, 403].includes(error.status)) throw preDispatch('Yandex 拒绝读取所需数据，请检查店铺和令牌权限');
      if ([420, 429].includes(error.status)) throw preDispatch('Yandex 暂时限流，请稍后重新预览或提交');
      throw preDispatch('暂时无法核对 Yandex 平台数据，本次变更未发送');
    }
    throw error;
  }
}

function preservedPriceFields(scoped: ScopedPrices[number]['price'] | undefined, settings: Settings): Partial<ProductPrice> {
  if (!scoped) return {};
  if (settings.onlyDefaultPrice) {
    if (scoped.excludedFromBestsellers && scoped.minimumForBestseller == null) throw preDispatch('平台未提供现有促销底价，无法在保留促销设置的情况下改价');
    return scoped.minimumForBestseller == null ? {} : { minimumForBestseller: scoped.minimumForBestseller };
  }
  if (scoped.vat == null) return {};
  const checked = productPrice.shape.vat.safeParse(scoped.vat);
  if (!checked.success) throw preDispatch('平台返回了无法原样保留的店铺税率，请在 Yandex 后台核对');
  return { vat: checked.data };
}

function computePriceTargets(products: { id: string; offerId: string | null }[], current: Awaited<ReturnType<Input['client']['getCampaignOffers']>>, scopedPrices: ScopedPrices, settings: Settings, change: z.infer<typeof priceChange>, oldPrice?: string): PriceTarget[] {
  return products.map(product => {
    const offer = current.offers.find(o => o.offerId === product.offerId);
    if (!offer) throw preDispatch('商品已不在当前 Yandex 店铺，请先同步');
    const scoped = scopedPrices.find(row => row.offerId === offer.offerId)?.price;
    const base = scoped?.value !== undefined ? scoped : settings.onlyDefaultPrice ? offer.basicPrice : offer.campaignPrice ?? offer.basicPrice;
    if (base && currency(base.currencyId ?? settings.currency) !== currency(settings.currency)) throw preDispatch('商品币种与店铺不一致，无法调价');
    const next = change.mode === 'add'
      ? base?.value !== undefined && (Math.round((base.value + Number(change.value)) * 100) / 100).toFixed(2)
      : calculateBatchPrice(base?.value, { mode: change.mode, value: Number(change.value) });
    const value = Number(next);
    if (!next || !Number.isFinite(value) || value <= 0 || value > 100000000) throw preDispatch('商品缺少有效平台售价或计算后售价超限，请核对调价预览');
    if (oldPrice && !validYandexDiscountBase(value, Number(oldPrice))) throw preDispatch('划线价须为整数，且每件商品折扣需在 5% 至 99% 之间');
    return { productId: product.id, offerId: product.offerId!, previousPrice: base?.value ?? null,
      price: { value, currencyId: settings.currency, ...preservedPriceFields(scoped, settings), ...(oldPrice ? { discountBase: Number(oldPrice) } : {}) } };
  }).sort((a, b) => a.productId.localeCompare(b.productId));
}
function pricePreviewHash(shopId: string, businessId: string, campaignId: string, settings: { currency: string; onlyDefaultPrice: boolean }, targets: PriceTarget[]) {
  return createHash('sha256').update(JSON.stringify({ shopId, businessId, campaignId, currency: settings.currency, onlyDefaultPrice: settings.onlyDefaultPrice, targets })).digest('hex');
}
/** Read-only price preview. Confirmation rechecks the same platform snapshot before any reservation. */
export async function prepareYandexProductPricePreview(input: Pick<Input, 'shop' | 'client' | 'ownerUserId' | 'body'>) {
  const command = pricePreviewInput.parse(input.body);
  const products = await prisma.product.findMany({ where: { id: { in: command.productIds }, shopId: input.shop.id, shop: { userId: input.ownerUserId, platform: 'YANDEX', status: 'ACTIVE' } }, select: { id: true, offerId: true } });
  if (products.length !== command.productIds.length || products.some(p => !p.offerId)) throw new Error('部分商品不存在或不属于当前店铺');
  const { businessId, campaign } = await readYandexShopContext(input.shop, input.client);
  const campaignId = campaign.id;
  const current = await input.client.getCampaignOffers(campaignId, { offerIds: products.map(p => p.offerId!) });
  const settings = await input.client.getBusinessSettings(businessId);
  const scoped = await beforeReservation(() => input.client.getProductPrices(businessId, campaignId, priceScope(settings), products.map(p => p.offerId!)));
  const targets = computePriceTargets(products, current, scoped, settings, command.priceChange, command.oldPrice);
  return { previewHash: pricePreviewHash(input.shop.id, businessId, campaignId, settings, targets), currency: settings.currency, onlyDefaultPrice: settings.onlyDefaultPrice, targets };
}

const journalPayload = z.object({
  kind: z.literal('PRODUCT_MANAGEMENT'),
  campaignId: z.string().optional(),
  offerIds: yandexProductOfferIds,
  priceTargets: z.array(z.object({
    offerId: z.string().min(1).max(255), price: productPrice, previousPrice: z.number().finite().positive().nullish(),
  })).max(100).optional(),
  command: yandexProductCommand.optional(),
  settings: z.object({ currency: z.string().optional(), onlyDefaultPrice: z.boolean(), warehouseModel: z.enum(['CAMPAIGN', 'WAREHOUSE']) }),
  stockTarget: z.object({ warehouseId: z.number().int().positive().safe(), groupId: z.number().int().positive().safe().nullable() }).optional(),
});
const journalReceipt = productMutationReceipt.extend({ kind: z.literal('PRODUCT_WRITE_RECEIPT'), observedAt: z.string().optional() });
const pendingStates = ['SUBMITTING', 'UNKNOWN'] as const;
const isPending = (state: string) => pendingStates.some(value => value === state);
const inFlightGraceMs = 120_000;

type JournalPayload = z.infer<typeof journalPayload>;
const verifyLegacyScopeManually = '旧版记录未保存原 Yandex 店铺或仓库组，无法自动确认。请在 Yandex 卖家后台人工核对原店铺及适用仓库，勿再次提交。';
function manualScopeMessage(command: ProductCommand, payload: JournalPayload) {
  // Earlier journals were bound to the ERP shop and Yandex business. That
  // business ID proves the target only for a business-wide price.
  if (command.action === 'PRICE' && payload.settings.onlyDefaultPrice) return undefined;
  return !payload.campaignId || (command.action === 'STOCK' && !payload.stockTarget)
    ? verifyLegacyScopeManually : undefined;
}

const reviewMessages: Record<YandexReviewReason, string> = {
  INVALID_JOURNAL: '原操作记录不完整，请按操作编号人工核对，勿再次提交。',
  INVALID_RECEIPT: '原回执与商品范围不一致，请人工核对，勿再次提交。',
  LEGACY_SCOPE: verifyLegacyScopeManually,
  SHOP_INACTIVE: '店铺连接不可用，请恢复原店铺连接后核对，或在卖家后台人工核对。',
  CAMPAIGN_CHANGED: '店铺已换绑，不能用当前店铺核对原操作。请人工核对原店铺。',
  BUSINESS_CHANGED: '商家绑定已变化，请在原商家后台人工核对，勿再次提交。',
  WAREHOUSE_CHANGED: '无法确认原仓库或仓组范围，请人工核对原仓库和共享组。',
  AWAITING_RECEIPT: '操作仍在等待平台回执，请稍后核对。',
  READBACK_UNAVAILABLE: '平台读取未完成，请检查店铺连接和读取额度后再核对。',
  INCOMPLETE_READ: '未取得完整且唯一的原范围数据，无法确认本次操作。',
  ORIGINAL_PRICE: '仍读到原售价，请等待平台生效后再次核对。',
  PRICE_CONFLICT: '读到的售价与目标不一致，请核对期间的其他价格调整。',
  PRICE_FIELDS_CONFLICT: '售价已匹配，但币种、划线价、税率或促销底价仍未匹配。',
  STOCK_CONFLICT: '当前可售库存与目标不一致，请核对期间的订单及其他库存变化。',
  VISIBILITY_CONFLICT: '当前商品展示状态尚未匹配，请稍后核对。',
  READBACK_CHANGED: '核对期间记录已更新，请重新加载待核对操作。',
};

function reasonInfo(reason: YandexReviewReason) {
  return { reason, message: reviewMessages[reason] };
}

function scopeProblem(
  shop: RecoveryInput['shop'], row: YandexOfferPublishOperation, command: ProductCommand, payload: JournalPayload,
): YandexReviewReason | undefined {
  if (manualScopeMessage(command, payload)) return 'LEGACY_SCOPE';
  if (shop.status !== 'ACTIVE' || !shop.clientId) return 'SHOP_INACTIVE';
  if (payload.campaignId && payload.campaignId !== shop.clientId) return 'CAMPAIGN_CHANGED';
  const config = z.object({ yandexMarket: z.object({
    campaignId: z.string().nullish(), businessId: z.string().nullish(),
  }).nullish() }).nullish().safeParse(shop.config);
  if (!config.success) return 'SHOP_INACTIVE';
  const binding = config.data?.yandexMarket;
  if (binding?.campaignId && binding.campaignId !== shop.clientId) return 'CAMPAIGN_CHANGED';
  if (binding?.businessId && binding.businessId !== row.businessId) return 'BUSINESS_CHANGED';
  if (row.response != null && !readReceipt(row.response, payload.offerIds)) return 'INVALID_RECEIPT';
  if (command.action === 'STOCK' && command.warehouseId !== payload.stockTarget?.warehouseId) return 'INVALID_JOURNAL';
  if (command.action === 'PRICE' && payload.priceTargets) {
    const targetIds = payload.priceTargets.map(item => item.offerId);
    if (targetIds.length !== payload.offerIds.length || new Set(targetIds).size !== targetIds.length
      || targetIds.some(id => !payload.offerIds.includes(id))) return 'INVALID_JOURNAL';
    const strike = command.oldPrice ? Number(command.oldPrice) : undefined;
    if (payload.priceTargets.some(({ price }) =>
      (!command.priceChange && Number(command.price) !== price.value)
      || price.discountBase !== strike
      || (payload.settings.currency && currency(price.currencyId) !== currency(payload.settings.currency))
    )) return 'INVALID_JOURNAL';
  }
  if (command.action === 'PRICE' && command.priceChange && !payload.priceTargets) return 'INVALID_JOURNAL';
  return undefined;
}

function operationScope(command: ProductCommand, payload: JournalPayload): YandexPendingProductOperation['scope'] {
  if (command.action === 'PRICE') return payload.settings.onlyDefaultPrice ? 'BUSINESS_PRICE' : 'CAMPAIGN_PRICE';
  if (command.action === 'STOCK') return !payload.stockTarget ? 'UNVERIFIED'
    : payload.stockTarget.groupId === null ? 'WAREHOUSE' : 'WAREHOUSE_GROUP';
  return 'VISIBILITY';
}

function awaitingReceipt(row: YandexOfferPublishOperation) {
  return row.state === 'SUBMITTING' && !row.response && (!row.createdAt || Date.now() - row.createdAt.getTime() < inFlightGraceMs);
}

function readReceipt(value: unknown, offerIds: string[]) {
  const read = journalReceipt.safeParse(value);
  if (!read.success) return null;
  const { acceptedOfferIds, rejectedOffers } = read.data;
  const ids = [...acceptedOfferIds, ...rejectedOffers.map(item => item.offerId)];
  if (ids.length !== offerIds.length || new Set(ids).size !== ids.length || !ids.every(id => offerIds.includes(id))) return null;
  return { ...read.data, rejectedOffers: rejectedOffers.map(item => ({
    offerId: item.offerId, codes: publicYandexRejectionCodes(item.codes),
  })) };
}

const sampleLimit = 5;
function reviewOutcome(outcome: NonNullable<YandexProductOperationResult['outcome']>) {
  return {
    accepted: outcome.accepted, rejectedCount: outcome.rejected.length,
    rejected: outcome.rejected.slice(0, sampleLimit).map(item => ({ offerId: item.offerId, codes: item.codes.slice(0, 4) })),
  };
}

async function verifyStockTarget(client: Input['client'], settings: Settings, businessId: string, campaignId: string, command: ProductCommand): Promise<StockTarget> {
  const warehouses = await client.getShopWarehouses(businessId, campaignId, settings.warehouseModel);
  const match = warehouses.find(w => w.id === command.warehouseId && String(w.campaignId) === campaignId);
  if (!match) throw preDispatch('仓库不属于当前 Yandex 店铺或 API 不可用');
  const groupId = match.groupInfo?.id ?? null;
  if (command.expectedWarehouseGroupId !== undefined && command.expectedWarehouseGroupId !== groupId) throw preDispatch('Yandex 仓库组已变化，请重新读取并确认范围');
  if (settings.warehouseModel === 'CAMPAIGN') {
    if (warehouses.length !== 1) throw preDispatch('当前店铺仓库映射存在歧义，不能自动修改库存');
    if (groupId && !command.allowWarehouseGroup) throw preDispatch('此仓库属于共享仓库组，修改会影响组内仓库，请明确确认');
  } else if (groupId !== null) throw preDispatch('仓库列表与独立仓设置不一致，请核对仓库组');
  return { warehouseId: match.id, groupId };
}

function matchesPrice(scoped: ScopedPrices[number]['price'] | undefined, target: ProductPrice) {
  return scoped?.value === target.value && currency(scoped.currencyId) === currency(target.currencyId)
    && (scoped.discountBase ?? undefined) === target.discountBase
    && (target.vat === undefined || target.vat === scoped.vat)
    && (target.minimumForBestseller === undefined || target.minimumForBestseller === scoped.minimumForBestseller);
}

async function reconcileProductOperation(input: RecoveryInput, command: ProductCommand, row: YandexOfferPublishOperation, requestHash: string): Promise<YandexProductOperationResult> {
  const { shop, client } = input;
  if (row.requestHash !== requestHash || row.shopId !== shop.id) throw preDispatch('幂等键已用于不同操作');
  const parsed = journalPayload.safeParse(row.requestPayload);
  const receipt = parsed.success ? readReceipt(row.response, parsed.data.offerIds) : null;
  const outcome = receipt ? { accepted: receipt.acceptedOfferIds.length, rejected: receipt.rejectedOffers } : undefined;
  const original = {
    id: row.id, state: row.state === 'SUCCEEDED' && receipt?.rejectedOffers.length ? 'PARTIAL' : row.state,
    replayed: true, ...(outcome ? { outcome } : {}),
  };
  if (!isPending(row.state) || !parsed.success) return original;
  const payload = parsed.data;
  const problem = scopeProblem(shop, row, command, payload);
  const unresolved = (reason: YandexReviewReason) => ({ ...original, ...reasonInfo(reason) });
  if (problem) return unresolved(problem);
  if (awaitingReceipt(row)) return unresolved('AWAITING_RECEIPT');
  const ids = receipt?.acceptedOfferIds ?? payload.offerIds;
  if (!ids.length) return original;
  try {
    const businessId = await readYandexBusiness(shop, client);
    if (businessId !== row.businessId) return unresolved('BUSINESS_CHANGED');
    const campaignId = shop.clientId!;
    let mismatch: YandexReviewReason | undefined;
    if (command.action === 'PRICE') {
      const read = await client.getProductPrices(businessId, campaignId, priceScope(payload.settings), ids);
      for (const offerId of ids) {
        const saved = payload.priceTargets?.find(item => item.offerId === offerId);
        const target = saved?.price ?? (!command.priceChange && payload.settings.currency ? {
          value: Number(command.price), currencyId: payload.settings.currency,
          ...(command.oldPrice ? { discountBase: Number(command.oldPrice) } : {}),
        } : null);
        const rows = read.filter(item => item.offerId === offerId);
        const scoped = rows.length === 1 ? rows[0]?.price : undefined;
        if (!target || !scoped?.value || !scoped.currencyId) return unresolved('INCOMPLETE_READ');
        if (matchesPrice(scoped, target)) continue;
        if (scoped.value === target.value) mismatch = 'PRICE_FIELDS_CONFLICT';
        else if (scoped.value === saved?.previousPrice && currency(scoped.currencyId) === currency(target.currencyId)) {
          mismatch ??= 'ORIGINAL_PRICE';
        } else mismatch = 'PRICE_CONFLICT';
      }
    } else if (command.action === 'STOCK') {
      const originalTarget = payload.stockTarget;
      if (!originalTarget) return unresolved('LEGACY_SCOPE');
      const live = await client.getBusinessSettings(businessId);
      if (live.warehouseModel !== payload.settings.warehouseModel) return unresolved('WAREHOUSE_CHANGED');
      const target = await verifyStockTarget(client, live, businessId, campaignId, command);
      if (target.warehouseId !== originalTarget.warehouseId || target.groupId !== originalTarget.groupId) return unresolved('WAREHOUSE_CHANGED');
      const model = target.groupId ? 'CAMPAIGN' : 'WAREHOUSE';
      const read = await client.getStocks(businessId, campaignId, model, ids, target.warehouseId);
      const warehouses = read.filter(w => w.warehouseId === target.warehouseId);
      if (warehouses.length !== 1) return unresolved('INCOMPLETE_READ');
      for (const offerId of ids) {
        const rows = warehouses[0]!.offers.filter(offer => offer.offerId === offerId);
        const available = rows.length === 1 ? rows[0]!.stocks.filter(stock => stock.type === 'AVAILABLE') : [];
        if (available.length !== 1) return unresolved('INCOMPLETE_READ');
        if (available[0]!.count !== command.stock) mismatch = 'STOCK_CONFLICT';
      }
    } else {
      const read = await client.getCampaignOffers(campaignId, { offerIds: ids });
      for (const id of ids) {
        const rows = read.offers.filter(o => o.offerId === id);
        if (rows.length !== 1 || !rows[0]?.status) return unresolved('INCOMPLETE_READ');
        if ((command.action === 'HIDE') !== (rows[0].status === 'DISABLED_BY_PARTNER')) mismatch = 'VISIBILITY_CONFLICT';
      }
    }
    if (mismatch) return unresolved(mismatch);
    const observedAt = new Date().toISOString();
    const response = receipt ? { ...receipt, observedAt } : { kind: 'READBACK_RECONCILIATION', observedAt, matchedCurrentState: true };
    const changed = await prisma.yandexOfferPublishOperation.updateMany({
      where: { id: row.id, state: row.state, updatedAt: row.updatedAt },
      data: { state: 'SUCCEEDED', response, errorMessage: null },
    });
    if (changed.count === 1) return { ...original, state: outcome?.rejected.length ? 'PARTIAL' : 'SUCCEEDED', reconciled: true };
  } catch (error) {
    // Inconclusive readback keeps the original reservation and response.
    return unresolved(command.action === 'STOCK' && error instanceof Error && 'notDispatched' in error
      ? 'WAREHOUSE_CHANGED' : 'READBACK_UNAVAILABLE');
  }
  return unresolved('READBACK_CHANGED');
}

function productRequestHash(shopId: string, command: ProductCommand) {
  return createHash('sha256').update(JSON.stringify({ kind: 'PRODUCT_MANAGEMENT', shopId, command })).digest('hex');
}

function savedCommand(row: YandexOfferPublishOperation, scope: Pick<RecoveryInput, 'shop' | 'ownerUserId'>) {
  if (row.ownerUserId !== scope.ownerUserId || row.shopId !== scope.shop.id || row.sourceShopId && row.sourceShopId !== scope.shop.id) return null;
  const payload = journalPayload.safeParse(row.requestPayload);
  if (!payload.success || !payload.data.command || payload.data.command.checkOnly) return null;
  const { checkOnly: _checkOnly, ...command } = payload.data.command;
  const hash = productRequestHash(row.shopId, command);
  if (row.idempotencyKey !== command.idempotencyKey || row.requestHash !== hash) return null;
  return { command, hash, payload: payload.data };
}

const productKindFilter = { path: ['kind'], equals: 'PRODUCT_MANAGEMENT' };

type QueueInput = Pick<RecoveryInput, 'shop' | 'ownerUserId'>;
const pageSize = 20;

export async function readPendingYandexProductPage(input: QueueInput & { after?: string }): Promise<YandexPendingProductPage | null> {
  const scope = { ownerUserId: input.ownerUserId, shopId: input.shop.id, requestPayload: productKindFilter };
  let cursor: Prisma.YandexOfferPublishOperationWhereInput = {};
  if (input.after !== undefined) {
    if (!z.string().uuid().safeParse(input.after).success) return null;
    // Retain a stable anchor even after reconciliation removes it from the pending set.
    const anchor = await prisma.yandexOfferPublishOperation.findFirst({
      where: { ...scope, id: input.after }, select: { id: true, createdAt: true },
    });
    if (!anchor) return null;
    cursor = { OR: [{ createdAt: { gt: anchor.createdAt } }, { createdAt: anchor.createdAt, id: { gt: anchor.id } }] };
  }
  const rows = await prisma.yandexOfferPublishOperation.findMany({
    where: { ...scope, state: { in: [...pendingStates] }, ...cursor },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], take: pageSize + 1,
  });
  const visible = rows.slice(0, pageSize).flatMap<YandexPendingProductOperation>(row => {
    if (row.ownerUserId !== input.ownerUserId || row.shopId !== input.shop.id) return [];
    const summary = { id: row.id, createdAt: row.createdAt.toISOString(), state: row.state };
    const saved = savedCommand(row, input);
    if (!saved) return [{ ...summary, action: 'UNVERIFIED', productCount: 0, scope: 'UNVERIFIED', review: 'MANUAL', ...reasonInfo('INVALID_JOURNAL') }];
    const receipt = readReceipt(row.response, saved.payload.offerIds);
    const problem = scopeProblem(input.shop, row, saved.command, saved.payload);
    const reason = problem ?? (awaitingReceipt(row) ? 'AWAITING_RECEIPT' : undefined);
    return [{ ...summary, action: saved.command.action, productCount: saved.payload.offerIds.length,
      scope: operationScope(saved.command, saved.payload), review: problem ? 'MANUAL' : reason ? 'WAIT' : 'READBACK',
      ...(reason ? reasonInfo(reason) : {}),
      ...(receipt ? { outcome: reviewOutcome({ accepted: receipt.acceptedOfferIds.length, rejected: receipt.rejectedOffers }) } : {}) }];
  });
  return { rows: visible, nextCursor: rows.length > pageSize ? rows[pageSize - 1]!.id : null };
}

export async function listPendingYandexProductOperations(input: QueueInput): Promise<YandexPendingProductOperation[]> {
  return (await readPendingYandexProductPage(input))?.rows ?? [];
}

export async function reconcileSavedYandexProductOperation(input: RecoveryInput, operationId: string) {
  const row = await prisma.yandexOfferPublishOperation.findFirst({
    where: { id: operationId, shopId: input.shop.id, ownerUserId: input.ownerUserId, requestPayload: productKindFilter },
  });
  const saved = row && savedCommand(row, input);
  if (!row || !saved) return null;
  const result = await reconcileProductOperation(input, saved.command, row, saved.hash);
  return result.outcome ? { ...result, outcome: reviewOutcome(result.outcome) } : result;
}

/** Existing Yandex journal, with a tagged direct-management payload and no catalogue publication. */
export async function executeYandexProductOperation(input: Input): Promise<YandexProductOperationResult> {
  const { shop, client, ownerUserId, actorUserId } = input;
  const { checkOnly, ...command } = yandexProductCommand.parse(input.body);
  // checkOnly is an ERP transport control. It does not change the legacy command fingerprint.
  const requestHash = productRequestHash(shop.id, command);
  const lookup = { ownerUserId_idempotencyKey: { ownerUserId, idempotencyKey: command.idempotencyKey } };
  const existing = await prisma.yandexOfferPublishOperation.findUnique({ where: lookup });
  if (existing) return reconcileProductOperation(input, command, existing, requestHash);
  if (checkOnly) return { state: 'NOT_FOUND', replayed: true };

  const products = await prisma.product.findMany({
    where: { id: { in: command.productIds }, shopId: shop.id, shop: { userId: ownerUserId, platform: 'YANDEX', status: 'ACTIVE' } },
    select: { id: true, offerId: true, currency: true },
  });
  if (products.length !== command.productIds.length || products.some(p => !p.offerId)) throw preDispatch('部分商品不存在或不属于当前店铺');
  const ids = yandexProductOfferIds.parse(products.map(product => product.offerId));
  const { businessId, campaign } = await readYandexShopContext(shop, client);
  const campaignId = campaign.id;
  if (command.action === 'STOCK' && !['FBS', 'DBS'].includes(campaign.placementType ?? '')) {
    throw preDispatch('当前 Yandex 履约模式不支持 ERP 库存修改');
  }
  const current = await client.getCampaignOffers(campaignId, { offerIds: ids });
  if (ids.some(id => !current.offers.some(o => o.offerId === id))) throw preDispatch('商品已不在当前 Yandex 店铺，请先同步');

  async function preparePrice(currentOffers: typeof current, settings: Settings): Promise<PriceTarget[]> {
    if (settings.onlyDefaultPrice && !command.allowBusinessPrice && !command.priceChange) {
      throw preDispatch('此柜台只能设置所有店铺通用价格，请明确确认影响范围');
    }
    const scoped = await beforeReservation(() => client.getProductPrices(businessId, campaignId, priceScope(settings), ids));
    const targets = computePriceTargets(products, currentOffers, scoped, settings, command.priceChange ?? { mode: 'set', value: command.price! }, command.oldPrice);
    if (command.priceChange && pricePreviewHash(shop.id, businessId, campaignId, settings, targets) !== command.pricePreviewHash) {
      throw preDispatch('平台售价或店铺设置已变化，请重新预览后确认');
    }
    if (settings.onlyDefaultPrice && !command.allowBusinessPrice) throw preDispatch('此柜台只能设置所有店铺通用价格，请明确确认影响范围');
    return targets;
  }
  if (command.priceChange) await preparePrice(current, await client.getBusinessSettings(businessId));

  const operation = await prisma.$transaction(async tx => {
    // Serialize overlapping writes by business, including prices shared by several campaigns.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`yandex-products:${ownerUserId}:${businessId}`}, 0))`;
    const previous = await tx.yandexOfferPublishOperation.findUnique({ where: lookup });
    if (previous) return { previous };
    const unresolved = await tx.yandexOfferPublishOperation.findFirst({
      where: { ownerUserId, businessId, state: { in: [...pendingStates] }, OR: ids.map(id => ({ requestPayload: { path: ['offerIds'], array_contains: [id] } })) },
      select: { id: true },
    });
    if (unresolved) throw preDispatch('这些商品存在结果未确认的操作，请先核对原请求');
    const settings = await beforeReservation(() => client.getBusinessSettings(businessId));
    // A completed writer may have changed the values after the initial confirmation check.
    const lockedRead = command.priceChange ? await client.getCampaignOffers(campaignId, { offerIds: ids }) : current;
    const priceTargets = command.action === 'PRICE' ? await preparePrice(lockedRead, settings) : undefined;
    const stockTarget = command.action === 'STOCK' ? await beforeReservation(() => verifyStockTarget(client, settings, businessId, campaignId, command)) : undefined;
    if (shop.apiKeyEncrypted !== undefined && !await tx.shop.findFirst({
      where: { id: shop.id, userId: ownerUserId, platform: 'YANDEX', status: 'ACTIVE', clientId: campaignId, apiKeyEncrypted: shop.apiKeyEncrypted },
      select: { id: true },
    })) throw preDispatch('操作期间店铺或凭据已变更，请重新打开商品管理');
    const row = await tx.yandexOfferPublishOperation.create({
      data: { id: randomUUID(), ownerUserId, actorUserId, shopId: shop.id, sourceShopId: shop.id, businessId,
        idempotencyKey: command.idempotencyKey, requestHash, state: 'SUBMITTING',
        requestPayload: { kind: 'PRODUCT_MANAGEMENT', campaignId, command, settings, productIds: command.productIds, offerIds: ids,
          ...(priceTargets ? { priceTargets } : {}), ...(stockTarget ? { stockTarget } : {}) },
      },
    });
    return { row, settings, priceTargets, stockTarget };
  }, { timeout: 60000 });
  if ('previous' in operation && operation.previous) return reconcileProductOperation(input, command, operation.previous, requestHash);
  const { row, settings, priceTargets, stockTarget } = operation;
  if (!row || !settings) throw new Error('Yandex 商品写操作预留失败');

  const persist = async (state: 'SUBMITTING' | 'SUCCEEDED' | 'REJECTED' | 'UNKNOWN', response?: Prisma.InputJsonValue, errorMessage?: string) => {
    await prisma.yandexOfferPublishOperation.update({ where: { id: row.id }, data: { state, response, errorMessage } });
  };
  try {
    if (command.action === 'PRICE' || command.action === 'STOCK') {
      const received = command.action === 'PRICE'
        ? await client.updateProductPrices(businessId, campaignId, priceScope(settings), priceTargets!.map(p => ({ offerId: p.offerId, price: p.price })))
        : await client.updateProductStocks(businessId, campaignId, stockTarget!.groupId ? 'CAMPAIGN' : 'WAREHOUSE', ids.map(offerId => ({ offerId, count: command.stock! })), stockTarget!.warehouseId);
      const receipt = readReceipt({ kind: 'PRODUCT_WRITE_RECEIPT', ...received }, ids);
      if (!receipt) throw new YandexMarketApiError(502, '无法确认 Yandex 商品变更回执');
      const outcome = { accepted: receipt.acceptedOfferIds.length, rejected: receipt.rejectedOffers };
      const state = outcome.accepted > 0 ? 'SUBMITTING' : 'REJECTED';
      await persist(state, receipt);
      return { id: row.id, state, replayed: false, outcome };
    }
    const response = await client.setProductHidden(campaignId, ids, command.action === 'HIDE');
    const state = yandexUpdateAccepted(response) ? 'SUCCEEDED' : 'REJECTED';
    await persist(state, { kind: 'PRODUCT_VISIBILITY_RECEIPT' });
    return { id: row.id, state, replayed: false };
  } catch (error) {
    const rejected = error instanceof z.ZodError || (error instanceof YandexMarketApiError
      && (!error.dispatched || [400, 401, 403, 404, 405, 413, 415, 422, 423].includes(error.status)));
    const state = rejected ? 'REJECTED' : 'UNKNOWN';
    const message = rejected && error instanceof YandexMarketApiError && error.status === 423 && command.action === 'PRICE'
      ? 'Yandex 商家正转移店铺，暂时禁止调价，本次请求未被接收'
      : rejected && error instanceof YandexMarketApiError && !error.dispatched && error.status === 429
        ? 'Yandex 本地额度暂不可用，未发送商品变更，请稍后再试'
        : rejected ? 'Yandex 未接收此次请求，请检查权限、配置和参数' : '平台结果未确认，请核对原请求，不要重新提交';
    try {
      await persist(state, undefined, message);
    } catch {
      // The durable SUBMITTING reservation still prevents a second write.
      console.error('[Yandex product operation] outcome persistence unavailable', { operationId: row.id });
      return { id: row.id, state: 'UNKNOWN', replayed: false };
    }
    return { id: row.id, state, replayed: false, message };
  }
}
