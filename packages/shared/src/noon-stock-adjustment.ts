
import { z } from 'zod';
import { noonSku, noonWarehouseCode } from './noon';

export const noonQuantity = z.number().int().nonnegative().max(2_147_483_647);
export const noonStockAdjustmentInput = z.object({
  action: z.literal('stockAdjustment'),
  mode: z.literal('live-readonly'),
  sku: noonSku,
  warehouse: noonWarehouseCode,
  expectedQuantity: noonQuantity,
  targetQuantity: noonQuantity,
}).strict();
export type NoonStockAdjustmentInput = z.infer<typeof noonStockAdjustmentInput>;

export type NoonStockAdjustment = {
  state: 'preview' | 'unchanged';
  readMode: 'live-readonly';
  observedAt: string;
  platformUpdatedAt: string | null;
  current: number;
  target: number;
  delta: number;
  request: null | {
    method: 'POST'; path: '/stock/v1/stock-update';
    body: { items: Array<{ warehouse_code: string; partner_sku: string; qty: number }> };
  };
};
