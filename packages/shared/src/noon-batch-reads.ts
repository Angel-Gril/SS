import { z } from 'zod';
import { noonMode, noonSku, noonWarehouseCode } from './noon';
import { noonMarket } from './noon-listing';

const lookup = z.object({
  mode: noonMode,
  skus: z.array(noonSku).min(1).max(20).refine(values => new Set(values).size === values.length),
}).strict();
export const noonBatchLookup = z.discriminatedUnion('action', [
  lookup.extend({ action: z.literal('prices'), market: noonMarket }),
  lookup.extend({ action: z.literal('warehouseStock'), warehouse: noonWarehouseCode }),
]);

export type NoonBatchLookup = z.infer<typeof noonBatchLookup>;
export type NoonBatchResult = {
  rows: Array<{ sku: string } & (
    { state: 'missing' | 'rejected' } |
    { state: 'confirmed'; quantity: number; updatedAt: string | null } |
    { state: 'confirmed'; price: number | null; msrp: number | null; active: boolean | null }
  )>;
};
