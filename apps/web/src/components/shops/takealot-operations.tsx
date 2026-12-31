import type { TakealotPreview, TakealotShipment, TakealotWarehouseRow } from 'shared/takealot';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { TakealotRows, TakealotSellerSummary, southAfricaDate, type TakealotColumn } from './takealot-preview';

export const shipmentTypes = [
  { value: '', label: '全部类型' },
  { value: 'customer_order', label: '客户订单' },
  { value: 'replenishment', label: '平台补货' },
  { value: 'mixed', label: '混合任务' },
];
export const shipmentStates = [
  { value: '', label: '全部状态' },
  { value: 'pending', label: '未发出' },
  { value: 'shipped', label: '已发出' },
  { value: 'cancelled', label: '已取消' },
];
export const regions = [
  { value: '', label: '全部区域' },
  { value: 'CPT', label: 'CPT' },
  { value: 'JHB', label: 'JHB' },
  { value: 'DBN', label: 'DBN' },
];

const dash = '—';
const nativeStatus: Record<string, string> = {
  shipped: '已发出',
  receiving: '收货中',
  partially_received: '部分收货',
  received_full_quantity: '全量收货',
  closed_partially_received: '部分收货后关闭',
  cancelled: '已取消',
  unloaded: '已卸货',
};
const replenishStatus = { Allowed: '允许补货', Blocked: '禁止补货', Limited: '限量补货' };
const taskLabel = (value?: string | null) => shipmentTypes.find(opt => opt.value === value)?.label ?? dash;
const dateTime = (value?: string | null) => value ? southAfricaDate.format(new Date(value)) : dash;

type WarehouseResult = Extract<TakealotPreview, { action: 'warehouse' }>;
type StockCheckResult = Extract<TakealotPreview, { action: 'stock-check' }>;
type ShipmentsResult = Extract<TakealotPreview, { action: 'shipments' }>;
type ShipmentDetailResult = Extract<TakealotPreview, { action: 'shipment-detail' }>;

export function TakealotWarehouseResults({ data, select, busy }: {
  data: WarehouseResult; select: (row: TakealotWarehouseRow) => void; busy: boolean;
}) {
  const offer = data.offer;
  const eligible = data.leadtimeEnabled === true && data.seller.on_vacation !== true && !!offer && offer.status !== 'disabled_by_takealot';
  const columns: TakealotColumn<TakealotWarehouseRow>[] = [
    { label: '卖家仓', render: row => <><span>{row.name || '仓库'}</span> <span className="text-muted-foreground">#{row.seller_warehouse_id}</span></> },
    { label: '区域', render: row => row.region ?? dash },
    { label: '可用库存', render: row => row.quantity ?? dash },
    { label: '操作', render: row => eligible && row.quantity !== null && row.quantity >= 0 && row.quantity <= 2_147_483_647 ? (
      <Button type="button" size="sm" variant="outline" disabled={busy}
        aria-label={`预检仓库 ${row.seller_warehouse_id} 的库存`} onClick={() => select(row)}>选择预检</Button>
    ) : <span className="text-xs text-muted-foreground">不可预检</span> },
  ];
  const facilities = offer?.takealot_warehouse_stock ?? [];
  const blocks = offer?.replenishment_blocks ?? [];
  const byRegion = [...new Set([...facilities, ...blocks].map(row => row.region))].map(region => ({
    region, stock: facilities.find(row => row.region === region), block: blocks.find(row => row.region === region),
  }));
  return (
    <Card className="overflow-hidden">
      <TakealotSellerSummary seller={data.seller} />
      <div className="space-y-2 border-t p-4 sm:px-6">
        <h2 className="font-semibold">仓库对账 {offer && `· Offer ${offer.offer_id}`}</h2>
        {offer && <p className="text-sm [overflow-wrap:anywhere]">{offer.title || offer.sku || '商品报价'}</p>}
        <p className="text-xs text-muted-foreground">Leadtime {data.leadtimeEnabled == null ? '未知' : data.leadtimeEnabled ? '已启用' : '未启用'} · 缺失数量以「—」显示</p>
        {!data.warehousesReturned && <p className="text-sm text-muted-foreground">平台未返回卖家仓清单。</p>}
        {data.warehousesReturned && !data.warehouses.length && <p className="text-sm text-muted-foreground">当前没有卖家仓。</p>}
        {data.unlistedStockWarehouseIds.length > 0 && <p role="status" className="text-sm font-medium">报价库存引用了清单外的卖家仓 {data.unlistedStockWarehouseIds.join('、')}。请在卖家后台核对。</p>}
      </div>
      {!!data.warehouses.length && <TakealotRows items={data.warehouses} columns={columns} rowKey={row => row.seller_warehouse_id} />}
      {offer && <div className="border-t p-4 sm:px-6">
        <h3 className="mb-2 text-sm font-semibold">平台仓库与补货限制</h3>
        <p className="mb-3 text-xs text-muted-foreground">平台仓库存只供对账。预检只覆盖卖家仓可用库存。</p>
        {byRegion.length ? (
          <div className="grid gap-2 md:grid-cols-3">
            {byRegion.map(({ region, stock, block }) => (
              <div key={region} className="space-y-1 rounded-md border p-3 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-1">
                  <strong>{region}</strong>
                  <Badge variant="outline">{block?.status ? replenishStatus[block.status] : '补货状态未知'}</Badge>
                </div>
                <div className="text-xs text-muted-foreground">可用 {stock?.quantity_available ?? dash} · 在途 {stock?.stock_on_way ?? dash} · 收货中 {stock?.stock_in_receiving ?? dash}</div>
                {block?.status === 'Limited' && <div className="text-xs text-muted-foreground">补货上限 {block.replenishment_limit ?? dash}</div>}
              </div>
            ))}
          </div>
        ) : <p className="text-sm text-muted-foreground">平台未返回区域库存或补货信息。</p>}
      </div>}
    </Card>
  );
}

export function TakealotStockResult({ data }: { data: StockCheckResult }) {
  return (
    <Card>
      <CardContent className="space-y-2 p-4 sm:px-6">
        <h2 className="font-semibold">库存预检 · 未发送</h2>
        <p className="text-sm">Offer {data.offerId} · 卖家仓 #{data.warehouseId} · 当前 {data.current} → 目标 {data.target}（差值 {data.difference > 0 ? '+' : ''}{data.difference}）</p>
        {data.request ? <>
          <p className="text-xs text-muted-foreground">以下是官方请求示例。平台未说明单仓更新是否影响数组中其他仓库，正式调整前需另行验证。</p>
          <pre className="max-w-full overflow-auto rounded-md bg-muted p-3 text-xs">{data.request.method} {data.request.path}{'\n'}{JSON.stringify(data.request.body, null, 2)}</pre>
        </> : <p className="text-sm text-muted-foreground">数量相同，无需调整。</p>}
      </CardContent>
    </Card>
  );
}

function shipmentShipped(row: TakealotShipment) {
  if (row.cancelled === true) return '已取消';
  if (row.shipped === true) return '已发出';
  return row.shipped === false && row.cancelled === false ? '未发出' : '标记未知';
}

export function TakealotShipmentsResults({ data, select, busy }: {
  data: ShipmentsResult; select: (shipmentId: number) => void; busy: boolean;
}) {
  const columns: TakealotColumn<TakealotShipment>[] = [
    { label: '任务 / PO', render: row => <>
      <span className="font-medium">#{row.shipment_id}</span>
      <div className="text-xs text-muted-foreground">PO {row.purchase_order_number ?? dash}</div>
    </> },
    { label: '类型', render: row => taskLabel(row.shipment_type) },
    { label: '目的地', render: row => `${row.destination_region ?? dash} · 仓 ${row.destination_facility_id ?? dash}` },
    { label: '到仓日期', render: row => row.due_date ?? dash },
    { label: '状态', render: row => <>
      <span>{shipmentShipped(row)}</span>
      {row.purchase_order_state && <div className="text-xs text-muted-foreground">{nativeStatus[row.purchase_order_state] || row.purchase_order_state}</div>}
    </> },
    { label: '操作', render: row => <Button type="button" size="sm" variant="outline" disabled={busy}
      onClick={() => select(row.shipment_id)}>选择任务 #{row.shipment_id}</Button> },
  ];
  return (
    <Card className="overflow-hidden">
      <TakealotSellerSummary seller={data.seller} />
      <div className="flex flex-wrap items-center justify-between gap-2 border-t px-4 py-3 sm:px-6">
        <h2 className="text-sm font-semibold">发往 Takealot 的任务</h2>
        <span className="text-xs text-muted-foreground">本页 {data.items.length} 条{data.count != null && ` / 平台匹配 ${data.count} 条`}</span>
      </div>
      {data.items.length ? <TakealotRows items={data.items} columns={columns} rowKey={row => row.shipment_id} />
        : <p className="border-t p-8 text-center text-sm text-muted-foreground">没有符合条件的发货任务</p>}
    </Card>
  );
}

type ShipmentItem = NonNullable<ShipmentDetailResult['shipment']['shipment_items']>[number];
const itemColumns: TakealotColumn<ShipmentItem>[] = [
  { label: '明细 / Offer', render: row => <>{row.shipment_item_id} <span className="text-xs text-muted-foreground">Offer {row.offer_id ?? dash}</span></> },
  { label: '类型 / 状态', render: row => <>{taskLabel(row.shipment_item_type)}{row.cancelled === true && ' · 已取消'}</> },
  { label: '应发', render: row => row.quantity_required ?? dash },
  { label: '发货数量', render: row => row.quantity_sending ?? dash },
  { label: '实收', render: row => row.purchase_order_quantity_received ?? dash },
  { label: '损坏', render: row => row.purchase_order_quantity_damaged ?? dash },
];

export function TakealotShipmentDetails({ data }: { data: ShipmentDetailResult }) {
  const row = data.shipment;
  const booking = row.booking;
  return (
    <Card className="overflow-hidden">
      <CardContent className="space-y-2 p-4 sm:px-6">
        <h2 className="font-semibold">发货任务 #{row.shipment_id} · {taskLabel(row.shipment_type)}</h2>
        <p className="text-sm text-muted-foreground [overflow-wrap:anywhere]">PO {row.purchase_order_number ?? dash} · {row.reference || dash} · 到仓 {row.due_date ?? dash} · {shipmentShipped(row)}</p>
        <p className="text-sm text-muted-foreground">{booking
          ? `预约 #${booking.booking_id} · ${dateTime(booking.booking_start_date)} 至 ${dateTime(booking.booking_end_date)}（南非时间）· ${booking.booking_status === 'created' ? '已建立' : booking.booking_status === 'cancelled' ? '已取消' : '状态未知'}`
          : '平台未返回预约。'}</p>
      </CardContent>
      {row.shipment_items?.length ? (
        <TakealotRows items={row.shipment_items} columns={itemColumns} rowKey={item => item.shipment_item_id} />
      ) : <p className="border-t p-4 text-sm text-muted-foreground">平台未返回任务明细。</p>}
    </Card>
  );
}
