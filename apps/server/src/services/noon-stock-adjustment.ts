
import { noonStock } from 'shared/noon';
import { noonQuantity, type NoonStockAdjustment, type NoonStockAdjustmentInput } from 'shared/noon-stock-adjustment';
import { NoonError, type NoonClient } from './noon-client.js';

export async function previewNoonStockAdjustment(
  client: Pick<NoonClient, 'getStock'>, input: NoonStockAdjustmentInput,
): Promise<NoonStockAdjustment> {
  const { sku, warehouse, expectedQuantity, targetQuantity } = input;
  const checked = noonStock.safeParse(await client.getStock(warehouse, sku));
  if (!checked.success || checked.data.warehouse_code !== warehouse || checked.data.partner_sku !== sku
    || !noonQuantity.safeParse(checked.data.qty).success) throw new NoonError(502, '平台库存未确认，请回到分仓库存重新查询');
  const { qty } = checked.data;
  if (qty !== expectedQuantity) throw new NoonError(409, '平台库存已变化，请重新读取并核对新数量后再预检');
  const request = qty === targetQuantity ? null : {
    method: 'POST' as const, path: '/stock/v1/stock-update' as const,
    body: { items: [{ warehouse_code: warehouse, partner_sku: sku, qty: targetQuantity }] },
  };
  return {
    readMode: 'live-readonly', state: request ? 'preview' : 'unchanged',
    observedAt: new Date().toISOString(), platformUpdatedAt: checked.data.stock_updated_at ?? null,
    current: qty, target: targetQuantity, delta: targetQuantity - qty, request,
  };
}
