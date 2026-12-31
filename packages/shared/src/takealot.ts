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
export const takealotRegion = z.enum(['CPT', 'JHB', 'DBN']);
const takealotRegionStock = z.object({
  region: takealotRegion,
  quantity_available: z.number().int().safe().nullish(),
});

export const takealotStock = z.object({
  seller_warehouse_stock: z.array(z.object({
    seller_warehouse_id: takealotId,
    quantity_available: z.number().int().safe().nullish(),
  })).max(100).nullish(),
  takealot_warehouse_stock: z.array(takealotRegionStock).max(3).nullish(),
});

export const takealotOffer = takealotOfferFields.merge(takealotStock);
export type TakealotOffer = z.infer<typeof takealotOffer>;
const takealotTimestamp = z.string().max(64).datetime({ offset: true }).refine(value => Number.isFinite(Date.parse(value)));

export const takealotCatalogFields = takealotOfferFields.extend({
  barcode: z.string().max(255).nullish(),
  updated_at: takealotTimestamp.nullish(),
});
export const takealotCatalogOffer = takealotCatalogFields.merge(takealotStock);
export type TakealotCatalogOffer = z.infer<typeof takealotCatalogOffer>;

export const takealotSale = z.object({
  order_id: takealotId,
  order_item_id: takealotId,
  order_date: takealotTimestamp,
  sale_status: z.string().max(120).nullish(),
  offer_id: takealotId.nullish(),
  sku: takealotOfferFields.shape.sku,
  quantity: z.number().int().safe().nonnegative().nullish(),
  selling_price: takealotPrice.nullish(),
  stock_source_region: z.string().max(50).nullish(),
});
export type TakealotSale = z.infer<typeof takealotSale>;

export const takealotWarehouse = z.object({
  seller_warehouse_id: takealotId,
  name: z.string().max(250).nullish(),
  region: takealotRegion.nullish(),
});
export const takealotWarehouseSeller = takealotSeller.extend({
  leadtime_enabled: z.boolean().nullish(),
  warehouses: z.array(takealotWarehouse).max(100).nullish(),
});
export const takealotWarehouseOffer = takealotCatalogOffer.extend({
  takealot_warehouse_stock: z.array(takealotRegionStock.extend({
    stock_on_way: z.number().int().safe().nullish(),
    stock_in_receiving: z.number().int().safe().nullish(),
  })).max(3).nullish(),
  replenishment_blocks: z.array(z.object({
    region: takealotRegion,
    status: z.enum(['Allowed', 'Blocked', 'Limited']).nullish(),
    replenishment_limit: z.number().int().safe().nonnegative().nullish(),
  })).max(3).nullish(),
});

export type TakealotWarehouseRow = z.infer<typeof takealotWarehouse> & { quantity: number | null };
export type TakealotWarehousePreview = {
  action: 'warehouse';
  offer: z.infer<typeof takealotWarehouseOffer> | null;
  warehouses: TakealotWarehouseRow[];
  warehousesReturned: boolean;
  leadtimeEnabled: boolean | null;
  unlistedStockWarehouseIds: number[];
};

export type TakealotStockCheck = {
  action: 'stock-check';
  offerId: number;
  warehouseId: number;
  current: number;
  target: number;
  difference: number;
  request: {
    method: 'PATCH';
    path: string;
    body: { seller_warehouse_stock: Array<{ seller_warehouse_id: number; quantity_available: number }> };
  } | null;
  dispatched: false;
};

export const takealotShipmentType = z.enum(['customer_order', 'replenishment', 'mixed']);
export const takealotShipmentFilter = z.enum(['pending', 'shipped', 'cancelled']);
export const takealotShipment = z.object({
  shipment_id: takealotId,
  reference: z.string().max(250).nullish(),
  purchase_order_number: takealotId.nullish(),
  shipment_type: takealotShipmentType.nullish(),
  shipped: z.boolean().nullish(),
  cancelled: z.boolean().nullish(),
  destination_region: takealotRegion.nullish(),
  destination_facility_id: takealotId.nullish(),
  due_date: z.string().date().nullish(),
  purchase_order_state: z.string().max(100).nullish(),
});
export type TakealotShipment = z.infer<typeof takealotShipment>;

const takealotShipmentQuantity = z.number().int().safe().nonnegative().nullish();
export const takealotShipmentDetail = takealotShipment.extend({
  shipment_items: z.array(z.object({
    shipment_item_id: takealotId,
    offer_id: takealotId.nullish(),
    shipment_item_type: takealotShipmentType.nullish(),
    due_date: takealotTimestamp.nullish(),
    cancelled: z.boolean().nullish(),
    quantity_required: takealotShipmentQuantity,
    quantity_sending: takealotShipmentQuantity,
    purchase_order_quantity_received: takealotShipmentQuantity,
    purchase_order_quantity_damaged: takealotShipmentQuantity,
  })).max(500).nullish(),
  booking: z.object({
    booking_id: takealotId,
    booking_start_date: takealotTimestamp.nullish(),
    booking_end_date: takealotTimestamp.nullish(),
    booking_status: z.enum(['created', 'cancelled']).nullish(),
  }).nullish(),
});
export type TakealotShipmentDetail = z.infer<typeof takealotShipmentDetail>;

type Page<T> = { items: T[]; count: number | null; nextCursor: string | null };
export type TakealotPreview = { seller: z.infer<typeof takealotSeller> } & (
  | { action: 'seller' }
  | ({ action: 'offers' } & Page<TakealotOffer>)
  | ({ action: 'catalog'; pagesRead: number; csv?: string } & Page<TakealotCatalogOffer>)
  | ({ action: 'sales' } & Page<TakealotSale>)
  | TakealotWarehousePreview
  | TakealotStockCheck
  | ({ action: 'shipments' } & Page<TakealotShipment>)
  | { action: 'shipment-detail'; shipment: TakealotShipmentDetail }
);
