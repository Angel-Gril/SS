import type { ReactNode } from 'react';
import { CheckCircle2 } from 'lucide-react';
import type { TakealotOffer, TakealotPreview, TakealotSale } from 'shared/takealot';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';

const offerStatuses = {
  buyable: '可购买',
  not_buyable: '不可购买',
  disabled_by_seller: '卖家已停用',
  disabled_by_takealot: '平台已停用',
};

export const offerStatusOptions = [
  { value: '', label: '全部状态' },
  ...Object.entries(offerStatuses).map(([value, label]) => ({ value, label })),
];

const southAfricaDate = new Intl.DateTimeFormat('zh-CN', {
  dateStyle: 'medium', timeStyle: 'short', timeZone: 'Africa/Johannesburg',
});
const rand = new Intl.NumberFormat('zh-CN', { style: 'currency', currency: 'ZAR', maximumFractionDigits: 0 });

type Column<T> = { label: string; render: (row: T) => ReactNode };

const offerColumns: Column<TakealotOffer>[] = [
  { label: '商品 / SKU', render: row => <>
    <div className="font-medium">{row.title || '—'}</div>
    <div className="mt-1 font-mono text-xs text-muted-foreground">{row.sku || '—'}</div>
  </> },
  { label: '标识', render: row => <>
    <div>Offer {row.offer_id}</div>
    <div className="text-xs text-muted-foreground">TSIN {row.tsin_id ?? '—'}</div>
  </> },
  { label: '状态', render: row => row.status
    ? <Badge variant={row.status === 'buyable' ? 'success' : 'secondary'}>{offerStatuses[row.status]}</Badge>
    : '—' },
  { label: '售价 / 建议零售价', render: row => <>
    <div className="font-medium">{row.selling_price == null ? '—' : rand.format(row.selling_price)}</div>
    <div className="text-xs text-muted-foreground">{row.rrp == null ? '—' : rand.format(row.rrp)}</div>
  </> },
  { label: '卖家仓可用', render: row => row.seller_warehouse_stock?.length
    ? row.seller_warehouse_stock.map(warehouse => <div key={warehouse.seller_warehouse_id}>#{warehouse.seller_warehouse_id} · {warehouse.quantity_available ?? '—'}</div>)
    : '—' },
  { label: '平台仓可用', render: row => row.takealot_warehouse_stock?.length
    ? row.takealot_warehouse_stock.map(stock => <div key={stock.region}>{stock.region} · {stock.quantity_available ?? '—'}</div>)
    : '—' },
];

const saleColumns: Column<TakealotSale>[] = [
  { label: '订单 / 明细 ID', render: row => <>
    <div className="font-medium">{row.order_id}</div>
    <div className="text-xs text-muted-foreground">{row.order_item_id}</div>
  </> },
  { label: '下单时间（南非）', render: row => southAfricaDate.format(new Date(row.order_date)) },
  { label: 'SKU / 报价', render: row => <>
    <div className="font-mono">{row.sku || '—'}</div>
    <div className="text-xs text-muted-foreground">Offer {row.offer_id ?? '—'}</div>
  </> },
  { label: '销售状态', render: row => row.sale_status || '—' },
  { label: '数量', render: row => row.quantity ?? '—' },
  { label: '售价', render: row => row.selling_price == null ? '—' : rand.format(row.selling_price) },
  { label: '发货区域', render: row => row.stock_source_region || '—' },
];

function Rows<T>({ items, columns, rowKey }: { items: T[]; columns: Column<T>[]; rowKey: (row: T) => string | number }) {
  return (
    <Table className="block lg:table lg:table-fixed">
      <TableHeader className="hidden lg:table-header-group">
        <TableRow>{columns.map(column => <TableHead scope="col" key={column.label}>{column.label}</TableHead>)}</TableRow>
      </TableHeader>
      <TableBody className="block lg:table-row-group">
        {items.map(row => (
          <TableRow key={rowKey(row)} className="block space-y-2 p-4 lg:table-row lg:space-y-0 lg:p-0">
            {columns.map(column => (
              <TableCell key={column.label} className="grid grid-cols-[7rem_1fr] gap-2 p-0 lg:table-cell lg:p-3">
                <span className="text-xs text-muted-foreground lg:hidden">{column.label}</span>
                <div className="min-w-0 [overflow-wrap:anywhere]">{column.render(row)}</div>
              </TableCell>
            ))}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

export function TakealotResults({ data }: { data: TakealotPreview }) {
  const { seller } = data;
  return (
    <Card className="overflow-hidden">
      <CardContent className="p-0">
        <div className="flex flex-wrap items-center gap-3 p-4 sm:px-6">
          <span role="status" className="inline-flex items-center gap-1 text-sm font-medium text-emerald-700 dark:text-emerald-400">
            <CheckCircle2 className="h-4 w-4" />连接成功
          </span>
          <h2 className="font-semibold [overflow-wrap:anywhere]">{seller.display_name || 'Takealot 卖家'}</h2>
          <span className="text-sm text-muted-foreground">卖家 ID {seller.seller_id}</span>
          <Badge variant="outline">{seller.account_verified == null ? '认证状态未知' : seller.account_verified ? '已认证' : '未认证'}</Badge>
          <Badge variant={seller.on_vacation ? 'warning' : 'outline'}>
            {seller.on_vacation == null ? '休假状态未知' : seller.on_vacation ? '休假中' : '未休假'}
          </Badge>
        </div>
        {data.action !== 'seller' && <>
          <div className="flex flex-wrap items-center justify-between gap-2 border-t px-4 py-3 sm:px-6">
            <h2 className="text-sm font-semibold">{data.action === 'offers' ? '商品报价' : '销售明细'}</h2>
            <span className="text-xs text-muted-foreground">
              本页 {data.items.length} 条{data.count != null && ` / 共 ${data.count} 条`} · 南非兰特（ZAR）
            </span>
          </div>
          {!data.items.length ? (
            <p className="border-t px-4 py-10 text-center text-sm text-muted-foreground">没有符合条件的{data.action === 'offers' ? '报价' : '销售明细'}</p>
          ) : data.action === 'offers' ? (
            <Rows items={data.items} columns={offerColumns} rowKey={row => row.offer_id} />
          ) : (
            <Rows items={data.items} columns={saleColumns} rowKey={row => `${row.order_id}/${row.order_item_id}`} />
          )}
        </>}
      </CardContent>
    </Card>
  );
}
