import { z } from 'zod';

// Only these fields may leave the Takealot read adapter.
export const takealotId = z.number().int().safe().positive();
export const takealotPrice = z.number().int().nonnegative().max(2_147_483_647);
export const takealotSeller = z.object({
  seller_id: takealotId,
  display_name: z.string().max(250).nullish(),
  account_verified: z.boolean().nullish(),
  on_vacation: z.boolean().nullish(),
});

export const takealotOfferStatus = z.enum(['buyable', 'not_buyable', 'disabled_by_seller', 'disabled_by_takealot']);
export const takealotOfferFields = z.object({
  offer_id: takealotId,
  tsin_id: takealotId.nullish(),
  sku: z.string().min(1).max(255).nullish(),
  title: z.string().max(1_024).nullish(),
  status: takealotOfferStatus.nullish(),
  selling_price: takealotPrice.nullish(),
  rrp: takealotPrice.nullish(),
});
export const takealotStock = z.object({
  seller_warehouse_stock: z.array(z.object({
    seller_warehouse_id: takealotId,
    quantity_available: z.number().int().safe().nullish(),
  })).max(100).nullish(),
  takealot_warehouse_stock: z.array(z.object({
    region: z.enum(['CPT', 'JHB', 'DBN']),
    quantity_available: z.number().int().safe().nullish(),
  })).max(3).nullish(),
});

export const takealotOffer = takealotOfferFields.merge(takealotStock);
export type TakealotOffer = z.infer<typeof takealotOffer>;
export const takealotSale = z.object({
  order_id: takealotId,
  order_item_id: takealotId,
  order_date: z.string().max(64).datetime({ offset: true }).refine(value => Number.isFinite(Date.parse(value))),
  sale_status: z.string().max(120).nullish(),
  offer_id: takealotId.nullish(),
  sku: takealotOfferFields.shape.sku,
  quantity: z.number().int().safe().nonnegative().nullish(),
  selling_price: takealotPrice.nullish(),
  stock_source_region: z.string().max(50).nullish(),
});
export type TakealotSale = z.infer<typeof takealotSale>;

type Page<T> = { items: T[]; count: number | null; nextCursor: string | null };
export type TakealotPreview = { seller: z.infer<typeof takealotSeller> } & (
  | { action: 'seller' }
  | ({ action: 'offers' } & Page<TakealotOffer>)
  | ({ action: 'sales' } & Page<TakealotSale>)
);
