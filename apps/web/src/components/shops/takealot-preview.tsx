'use client';

import { useState, type ReactNode } from 'react';
import Link from 'next/link';
import { TakealotCatalogCopyDialog } from '@/components/takealot/catalog-copy-dialog';
import { CheckCircle2, Download } from 'lucide-react';
import type { TakealotCatalogOffer, TakealotOffer, TakealotPreview, TakealotSale } from 'shared/takealot';
import { Button } from '@/components/ui/button';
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

export const southAfricaDate = new Intl.DateTimeFormat('zh-CN', {
  dateStyle: 'medium', timeStyle: 'short', timeZone: 'Africa/Johannesburg',
});
const rand = new Intl.NumberFormat('zh-CN', { style: 'currency', currency: 'ZAR', maximumFractionDigits: 0 });

export type TakealotColumn<T> = { label: string; render: (row: T) => ReactNode };

const offerColumns: TakealotColumn<TakealotOffer>[] = [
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

const catalogColumns: TakealotColumn<TakealotCatalogOffer>[] = [
  ...offerColumns,
  { label: '条码 / 更新时间', render: row => <>
    <div className="font-mono text-xs">{row.barcode || '—'}</div>
    <div className="text-xs text-muted-foreground">{row.updated_at ? southAfricaDate.format(new Date(row.updated_at)) : '—'}</div>
  </> },
];

const saleColumns: TakealotColumn<TakealotSale>[] = [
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

export function TakealotRows<T>({ items, columns, rowKey }: { items: T[]; columns: TakealotColumn<T>[]; rowKey: (row: T) => string | number }) {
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

export function TakealotSellerSummary({ seller }: Pick<TakealotPreview, 'seller'>) {
  return (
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
  );
}

function downloadCatalogue(csv: string, sellerId: number) {
  const url = URL.createObjectURL(new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `takealot-${sellerId}-catalogue-${new Date().toISOString().replace(/[:.]/g, '-')}.csv`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1_000);
}

type BasicResult = Extract<TakealotPreview, { action: 'seller' | 'offers' | 'sales' | 'catalog' }>;

function CatalogRows({ items, owner, disabled }: { items: TakealotCatalogOffer[]; owner: string | null; disabled: boolean }) {
  const [selected, setSelected] = useState<Pick<TakealotCatalogOffer, 'title' | 'offer_id'> | null>(null);
  const [copies, setCopies] = useState<Record<number, 'saved' | 'unconfirmed'>>({});
  const columns: TakealotColumn<TakealotCatalogOffer>[] = [...catalogColumns, {
    label: 'ERP 商品库', render: row => copies[row.offer_id]
      ? <Link className="text-xs font-medium text-primary underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-ring" href="/product-library" prefetch={false}>
          {copies[row.offer_id] === 'saved' ? '已保存 · 查看' : '待核对'}
        </Link>
      : <Button type="button" className="h-auto max-w-full whitespace-normal px-2 text-xs" size="sm" variant="outline"
          disabled={disabled} onClick={() => setSelected({ title: row.title, offer_id: row.offer_id })}>另存商品</Button>,
  }];
  return <>
    <TakealotRows items={items} columns={owner ? columns : catalogColumns} rowKey={row => row.offer_id} />
    {owner && selected && <TakealotCatalogCopyDialog owner={owner} initialTitle={selected.title ?? ''}
      close={() => setSelected(null)}
      onComplete={state => setCopies(previous => ({ ...previous, [selected.offer_id]: state }))} />}
  </>;
}

export function TakealotResults({ data, catalogOwner = null, busy = false }: {
  data: BasicResult; catalogOwner?: string | null; busy?: boolean;
}) {
  return (
    <Card className="overflow-hidden">
      <CardContent className="p-0">
        <TakealotSellerSummary seller={data.seller} />
        {data.action !== 'seller' && <>
          <div className="flex flex-wrap items-center justify-between gap-2 border-t px-4 py-3 sm:px-6">
            <h2 className="text-sm font-semibold">{data.action === 'offers' ? '商品报价' : data.action === 'catalog' ? '商品同步预览' : '销售明细'}</h2>
            <span className="text-xs text-muted-foreground">
              {data.action === 'catalog' ? `本批 ${data.pagesRead} 页 · ` : '本页 '}{data.items.length} 条
              {data.count != null && ` / 平台匹配 ${data.count} 条`} · 南非兰特（ZAR）
            </span>
          </div>
          {data.action === 'catalog' && (
            <div className="flex flex-wrap items-center justify-between gap-2 border-t px-4 py-3 sm:px-6">
              <p className="text-xs text-muted-foreground">
                {data.nextCursor ? '平台还有更多报价，可继续读取下一批。' : '已读到当前筛选范围末尾。'} 读取不会自动入库。{catalogOwner ? '可逐件核对名称并另存为手工商品。' : '另存商品需要 ERP 主账号，请登录后重新读取。'}
              </p>
              {data.csv && data.items.length > 0 && <Button size="sm" variant="outline" type="button"
                onClick={() => downloadCatalogue(data.csv!, data.seller.seller_id)}>
                <Download className="h-4 w-4" />下载本批 CSV
              </Button>}
            </div>
          )}
          {!data.items.length ? (
            <p className="border-t px-4 py-10 text-center text-sm text-muted-foreground">没有符合条件的{data.action === 'sales' ? '销售明细' : '报价'}</p>
          ) : data.action === 'catalog' ? (
            <CatalogRows key={data.seller.seller_id} items={data.items} owner={catalogOwner} disabled={busy} />
          ) : data.action === 'offers' ? (
            <TakealotRows items={data.items} columns={offerColumns} rowKey={row => row.offer_id} />
          ) : (
            <TakealotRows items={data.items} columns={saleColumns} rowKey={row => `${row.order_id}/${row.order_item_id}`} />
          )}
        </>}
      </CardContent>
    </Card>
  );
}
