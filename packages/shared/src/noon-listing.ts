
import { z } from 'zod';
import { catalogId, catalogRevision, catalogText, packageMeasurements } from './catalog-workspace';
import { noonCategoryCode, noonSku, noonWarehouseCode } from './noon';

export const noonMarkets = {
  ae: { label: '阿联酋', currency: 'AED' },
  sa: { label: '沙特阿拉伯', currency: 'SAR' },
  eg: { label: '埃及', currency: 'EGP' },
} as const;
export const noonMarket = z.enum(['ae', 'sa', 'eg']);
export type NoonMarket = z.infer<typeof noonMarket>;

const skuEntry = z.union([z.literal(''), noonSku]);
const decimal = z.string().trim().regex(/^(?:|(?:0|[1-9]\d{0,7})(?:\.\d{1,2})?)$/);
const contentFields = z.object({
  title: catalogText(500),
  description: catalogText(5000),
  keywords: z.array(catalogText(100).refine(Boolean)).max(16),
}).strict();
export const noonAttributeCode = z.string().min(1).max(120)
  .regex(/^[a-z][a-z0-9_]*$/).refine(code => !['constructor', 'prototype'].includes(code));
export const noonVariant = z.object({
  sourceVariantKey: catalogId.optional(),
  partnerSku: skuEntry,
  size: catalogText(100),
  packaging: packageMeasurements.optional(),
  hsCode: z.string().trim().regex(/^(?:|\d{6,12})$/).optional(),
}).strict();
const attributeEntry = z.object({
  code: noonAttributeCode,
  values: z.array(z.object({
    value: z.union([catalogText(3000).refine(Boolean), z.number().finite(), z.boolean()]),
    language: z.enum(['en', 'ar']).optional(),
    unit: catalogText(80).refine(Boolean).optional(),
  }).strict()).min(1).max(16),
}).strict();
export const noonListingInput = z.object({
  market: noonMarket, businessModel: z.enum(['domestic', 'global']),
  brand: catalogText(200), category: z.union([z.literal(''), noonCategoryCode]),
  content: z.object({ en: contentFields, ar: contentFields }).strict(),
  attributes: z.array(attributeEntry).max(60),
  images: z.array(z.string().min(1).max(2048)).max(16),
  mediaReviewed: z.boolean(),
  variants: z.array(noonVariant).min(1).max(20),
  pricing: z.array(z.object({ partnerSku: skuEntry, amount: decimal, msrp: decimal }).strict()).max(20),
  stock: z.array(z.object({
    partnerSku: skuEntry, warehouseCode: z.union([z.literal(''), noonWarehouseCode]),
    quantity: z.number().int().nonnegative().max(2_147_483_647).nullable(),
  }).strict()).max(20),
}).strict();
export type NoonListingInput = z.infer<typeof noonListingInput>;
export type NoonListingRecord = {
  id: string; catalogProductId: string; productTitle: string; sourceRevision: number;
  sourceChanged: boolean; revision: number; input: NoonListingInput; updatedAt: string;
  sourceVariants?: Array<{ key: string; label: string }>;
};
export type NoonListingSummary = Omit<NoonListingRecord, 'input' | 'sourceVariants'> & { market: NoonMarket; businessModel: NoonListingInput['businessModel'] };
export const createNoonListing = z.object({ productId: catalogId, sourceRevision: catalogRevision, market: noonMarket }).strict();
export const createNoonListingBatch = z.object({
  operationId: z.string().uuid().transform(value => value.toLowerCase()),
  market: noonMarket,
  businessModel: z.enum(['domestic', 'global']),
  items: z.array(z.object({ productId: catalogId, sourceRevision: catalogRevision }).strict()).min(1).max(20)
    .refine(items => new Set(items.map(item => item.productId)).size === items.length),
}).strict();
export type CreateNoonListingBatch = z.infer<typeof createNoonListingBatch>;
export type NoonListingBatchResult = { created: boolean; rows: NoonListingSummary[] };
export type NoonListingBatchReceipt = {
  operationId: string; market: NoonMarket; businessModel: NoonListingInput['businessModel'];
  expectedCount: number; availableDraftIds: string[]; createdAt: string;
};
export const rememberNoonCategory = z.object({ revision: catalogRevision, confirmed: z.literal(true) }).strict();
export type NoonCategoryMappingSuggestion = { category: string; checkedAt: string };
export type NoonCategoryMappingView = {
  sourcePath: string[]; eligible: boolean; suggestion: NoonCategoryMappingSuggestion | null;
};
export const updateNoonListing = z.object({ revision: catalogRevision, input: noonListingInput }).strict();
export const requestNoonPlan = z.object({ revision: catalogRevision, checkOfficial: z.boolean().default(false) }).strict();
export type NoonPlanIssue = { field: string; message: string };
export type NoonAttributeWireValue = { value: string | number | boolean; language?: 'LANGUAGE_AR' | 'LANGUAGE_EN'; sort?: number };
export type NoonContentRequest = {
  skus: Array<{ partner_sku: string; size?: string }>;
  brand: string; category: string; images: Array<{ url: string; sort: number }>;
  attributes: Record<string, { values: NoonAttributeWireValue[] }>;
};
export type NoonWritePreview = { method: 'POST'; path: string; body: Record<string, unknown> };
export type NoonListingPlan = {
  market: NoonMarket; currency: 'AED' | 'SAR' | 'EGP' | 'USD'; rules: 'unverified' | 'sandbox' | 'live-readonly';
  blocking: NoonPlanIssue[]; notes: string[];
  contentRequest: NoonContentRequest | null;
  packagingRequest: NoonWritePreview | null;
  pricingRequest: NoonWritePreview | null;
  stockRequest: NoonWritePreview | null;
};
export function defaultNoonDraft(market: NoonMarket): NoonListingInput {
  return {
    market, businessModel: 'domestic', brand: '', category: '',
    content: { en: { title: '', description: '', keywords: [] }, ar: { title: '', description: '', keywords: [] } },
    attributes: [], images: [], mediaReviewed: false, variants: [{ partnerSku: '', size: '' }], pricing: [], stock: [],
  };
}
