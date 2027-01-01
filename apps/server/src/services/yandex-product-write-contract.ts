import { z } from 'zod';
import { yandexCategoryId } from './yandex-market-contract.js';

const supportedRejectionCodes = new Set([
  'OFFER_NOT_FOUND', 'INVALID_OFFER_ID', 'DUPLICATE_OFFER', 'DUPLICATE_SHOP_SKU',
  'INVALID_CURRENCY', 'INVALID_REQUEST', 'INVALID_QUERY_PARAMETER', 'BAD_REQUEST',
  'INVALID_WAREHOUSE_ID', 'GROUPED_WAREHOUSE', 'INVALID_GROUP_IDS',
  'CAMPAIGN_NOT_FOUND', 'CAMPAIGN_TYPE_NOT_SUPPORTED', 'BUSINESS_NOT_FOUND',
  'FORBIDDEN', 'LOCKED', 'CONSTRAINT_VIOLATION', 'API_DISABLED', 'REQUEST_LIMIT_EXCEEDED',
]);

export function publicYandexRejectionCodes(codes: string[]) {
  return [...new Set(codes.map(code => supportedRejectionCodes.has(code) ? code : 'OTHER'))];
}

export const productOfferId = z.string().min(1).max(255)
  .refine(value => value === value.trim() && !/[\p{Cc}]/u.test(value));
export const yandexProductOfferIds = z.array(productOfferId).min(1).max(100)
  .refine(ids => new Set(ids).size === ids.length);
const currencyId = z.string().regex(/^[A-Z]{3}$/u);
const positiveMoney = z.number().finite().positive().max(100000000);
export const productPrice = z.object({
  value: positiveMoney, currencyId, discountBase: positiveMoney.optional(),
  vat: z.union([z.literal(2), z.literal(5), z.literal(6), z.literal(10), z.literal(11), z.literal(14)]).optional(),
  minimumForBestseller: positiveMoney.optional(),
}).strict();
export type ProductPrice = z.infer<typeof productPrice>;

/** Official strike price is an integer and must represent a 5–99% discount. */
export function validYandexDiscountBase(value: number, discountBase: number) {
  const cents = Math.round(value * 100);
  return Number.isSafeInteger(discountBase) && discountBase > 0 && discountBase <= 100000000
    && cents >= discountBase && cents <= discountBase * 95;
}
export const priceWriteScope = z.enum(['BUSINESS', 'CAMPAIGN']);
export type PriceWriteScope = z.infer<typeof priceWriteScope>;

export const productPriceReadResponse = z.object({
  status: z.literal('OK'),
  result: z.object({
    paging: z.object({ nextPageToken: z.string().max(1000).nullish() }).nullish(),
    offers: z.array(z.object({
      offerId: productOfferId,
      price: z.object({
        value: positiveMoney.optional(), currencyId: currencyId.optional(), discountBase: positiveMoney.nullish(),
        vat: z.number().int().nullish(), minimumForBestseller: positiveMoney.nullish(),
        excludedFromBestsellers: z.boolean().nullish(),
      }).nullish(),
    })).max(100),
  }),
});

const mutationReceiptSchema = z.object({
  status: z.literal('OK'),
  operation: z.never().optional(),
  operationId: z.never().optional(),
  result: z.object({
    operation: z.never().optional(),
    operationId: z.never().optional(),
    rejectedOffers: z.array(z.object({
      offerId: productOfferId,
      campaignId: yandexCategoryId.nullish(),
      partnerWarehouseId: yandexCategoryId.nullish(),
      errors: z.array(z.object({ code: z.string().min(1).max(100) })).min(1).max(20),
    })).max(100).nullish(),
  }),
});
const rejectedOffersSchema = z.array(z.object({ offerId: productOfferId, codes: z.array(z.string().max(100)).min(1).max(20) })).max(100);
export const productMutationReceipt = z.object({ acceptedOfferIds: z.array(productOfferId).max(100), rejectedOffers: rejectedOffersSchema });
export type ProductMutationReceipt = z.infer<typeof productMutationReceipt>;

/** Accepted items are the complement of this request's exact rejected targets. */
export function parseProductMutationReceipt(
  raw: unknown, offerIds: string[], target: { campaignId?: number; partnerWarehouseId?: number },
): ProductMutationReceipt | null {
  const parsed = mutationReceiptSchema.safeParse(raw);
  if (!parsed.success) return null;
  const rejected = new Set<string>();
  const rejectedOffers: ProductMutationReceipt['rejectedOffers'] = [];
  for (const item of parsed.data.result.rejectedOffers ?? []) {
    if (!offerIds.includes(item.offerId) || rejected.has(item.offerId)
      || (item.campaignId ?? undefined) !== target.campaignId
      || (item.partnerWarehouseId ?? undefined) !== target.partnerWarehouseId) return null;
    rejected.add(item.offerId);
    const codes = publicYandexRejectionCodes(item.errors.map(({ code }) => code));
    rejectedOffers.push({ offerId: item.offerId, codes });
  }
  return { acceptedOfferIds: offerIds.filter(id => !rejected.has(id)), rejectedOffers };
}
