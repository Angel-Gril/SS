import { z } from 'zod';

// Wire contracts shared by the server projection and the Noon workbench.
// No API credentials or seller identity fields belong in these responses.
const label = z.string().max(500);
const code = z.string().min(1).max(200);
export const noonSku = z.string().trim().min(1).max(200)
  .refine(value => value !== '.' && value !== '..' && !/[\\/\p{Cc}]/u.test(value));

export const noonOffer = z.object({
  partner_sku: code, sku: code, title: z.string().max(2000), brand: label,
  offers: z.array(z.object({
    offer_code: code, country_code: z.string().regex(/^[a-z]{2}$/i), business_model: code,
    price: z.object({ amount: z.number().finite(), currency: z.string().regex(/^[A-Z]{3}$/) }).nullish(),
    is_active: z.boolean(), active_net_stock: z.number().int().safe(), live_status: z.boolean(),
    offer_issues: z.array(z.object({ reason: label, subreason: label, description: z.string().max(4000) })).max(100),
  })).max(50),
});
export type NoonOffer = z.infer<typeof noonOffer>;
export const noonTransferPrice = z.object({
  partner_sku: code, transfer_price_usd: z.number().finite().nullish(),
  msrp_usd: z.number().finite().nullish(), is_active: z.boolean().nullish(),
});

const issue = z.object({ code: label, message: z.string().max(4000) });
const attributeNames = z.array(code).max(1000);
export const noonContent = z.object({
  sku_parent: code,
  images: z.array(z.object({
    sort: z.number().int().safe(), visibility: code, review_status: code, issues: z.array(issue).max(100),
  })).max(100),
  statuses: z.array(z.object({
    language: code, overall_status: code,
    content: z.object({ completeness: label, missing_attributes: attributeNames, invalid_attributes: attributeNames }),
    qc: z.object({ status: code, rejection_reasons: z.array(label).max(100), comment: z.string().max(4000).optional() }),
    errors: z.array(issue).max(100),
  })).max(10),
});
export const noonCategoryCode = z.string().trim().min(1).max(250).regex(/^[a-z0-9_-]+$/i);
export const noonCategories = z.object({
  categories: z.array(noonCategoryCode).max(50_000).refine(rows => new Set(rows).size === rows.length),
});
export const noonAttribute = z.object({
    attribute_code: code, attribute_type: code, is_mandatory: z.boolean(),
    is_localizable: z.boolean(), is_multivalued: z.boolean(),
    min_characters: z.number().int().nonnegative().nullish(), max_characters: z.number().int().nonnegative().nullish(),
    max_values: z.number().int().nonnegative().nullish(),
    number_min: z.number().finite().nullish(), number_max: z.number().finite().nullish(),
    is_negative_allowed: z.boolean().nullish(), additional_validation_regex: z.string().max(1000).nullish(),
    date_min: z.string().datetime({ offset: true }).nullish(), date_max: z.string().datetime({ offset: true }).nullish(),
    attribute_options: z.array(label).max(10_000), attribute_metric_units: z.array(label).max(500),
});
const distinctRules = (rows: Array<{ attribute_code: string }>) => new Set(rows.map(row => row.attribute_code)).size === rows.length;
export const noonAttributes = z.object({ attributes: z.array(noonAttribute).max(2000).refine(distinctRules) });
export const noonAttributeSchema = z.object({
  category: noonCategoryCode,
  attributes: z.array(noonAttribute.omit({ additional_validation_regex: true }).extend({ hasAdditionalFormat: z.boolean() })).max(2000).refine(distinctRules),
});
export type NoonAttributeSchema = z.infer<typeof noonAttributeSchema>;
export type NoonContent = z.infer<typeof noonContent>;
export type NoonRequirements = { required: z.infer<typeof noonAttributes>['attributes']; total: number };

export const noonCursor = z.string().max(2048).refine(s => !/\p{Cc}/u.test(s));
export const noonWarehouseCode = z.string().trim().min(1).max(128).refine(s => !/\p{Cc}/u.test(s));
export const noonWarehouses = z.object({
  warehouses: z.array(z.object({
    warehouse_code: noonWarehouseCode, display_name: label, fulfillment_system_code: code, is_active: z.boolean(),
  })).max(1000),
  next_token: noonCursor.nullish(),
});
export const noonOrders = z.object({
  orders: z.array(z.object({
    fbpi_order_nr: code, mp_order_nr: code, mp_code: code, mp_country_code: code,
    warehouse_code: noonWarehouseCode, order_created_at: code,
    items: z.array(z.object({
      partner_sku: code, mp_status: code, integration_status: code, delivery_status: code,
    })).max(1000),
  })).max(50),
  next_token: noonCursor,
});
export const noonStock = z.object({
  warehouse_code: noonWarehouseCode, partner_sku: code, qty: z.number().int().safe(),
  stock_updated_at: z.string().max(64).nullish(),
});
export type NoonStock = z.infer<typeof noonStock>;
export type NoonWarehouses = z.infer<typeof noonWarehouses>;
export type NoonOrders = z.infer<typeof noonOrders>;

export const noonMode = z.enum(['sandbox', 'live-readonly']);
export type NoonMode = z.infer<typeof noonMode>;
export type NoonStatus = { mode: NoonMode | 'off' };
const query = z.object({ mode: noonMode }).strict();
export const noonRead = z.discriminatedUnion('action', [
  query.extend({ action: z.literal('test') }),
  query.extend({ action: z.literal('offer'), sku: noonSku }),
  query.extend({ action: z.literal('transferPrice'), sku: noonSku }),
  query.extend({ action: z.literal('content'), parent: noonSku }),
  query.extend({ action: z.literal('categories') }),
  query.extend({ action: z.literal('requirements'), category: noonCategoryCode }),
  query.extend({ action: z.literal('attributeSchema'), category: noonCategoryCode }),
  query.extend({ action: z.literal('warehouses'), cursor: noonCursor.optional() }),
  query.extend({ action: z.literal('stock'), warehouse: noonWarehouseCode, sku: noonSku }),
  query.extend({ action: z.literal('orders'), warehouse: noonWarehouseCode, cursor: noonCursor.optional() }),
]);
export type NoonRead = z.infer<typeof noonRead>;
export interface NoonResults {
  test: { connected: true };
  offer: NoonOffer;
  transferPrice: z.infer<typeof noonTransferPrice>;
  content: NoonContent;
  categories: z.infer<typeof noonCategories>;
  requirements: NoonRequirements;
  attributeSchema: NoonAttributeSchema;
  warehouses: NoonWarehouses;
  stock: NoonStock;
  orders: NoonOrders;
}

const sourceId = z.string().trim().min(1).max(100);
const edit = z.object({
  sourceProductId: sourceId,
  partnerSku: z.union([z.literal(''), noonSku]).optional(),
  brand: z.string().trim().max(200).optional(),
  category: z.union([z.literal(''), noonCategoryCode]).optional(),
  titleEn: z.string().trim().max(500).optional(),
  titleAr: z.string().trim().max(500).optional(),
}).strict();
export const noonDraftInput = z.object({
  sourceShopId: sourceId,
  productIds: z.array(sourceId).min(1).max(20),
  edits: z.array(edit).max(20).default([]),
}).strict().refine(({ productIds, edits }) =>
  new Set(productIds).size === productIds.length &&
  new Set(edits.map(row => row.sourceProductId)).size === edits.length &&
  edits.every(row => productIds.includes(row.sourceProductId))
);
export type NoonEdit = z.infer<typeof edit>;
export type NoonDraftIssue = 'partnerSku' | 'brand' | 'images' | 'category' | 'titleEn' | 'titleAr' | 'duplicateSku';
export type NoonDraft = Required<NoonEdit> & {
  sourceTitle: string; imageCount: number; missing: NoonDraftIssue[];
};
