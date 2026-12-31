'use client';

import { useEffect, useState } from 'react';
import { ArrowRight, Download, FileCheck2, PackageOpen, RotateCcw } from 'lucide-react';
import type { WildberriesChangePreview, WildberriesChangeResult, WildberriesLabel, WildberriesPreview } from 'shared/wildberries-preview';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

export type PricePage = Extract<WildberriesPreview, { kind: 'prices' }>;
export type InventoryPage = Extract<WildberriesPreview, { kind: 'stocks' }>;
export type PriceRow = PricePage['rows'][number];
export type ChangeTarget = { change: 'price'; row: PriceRow } | { change: 'stock'; warehouseId: number; chrtId: number; amount: number };

export function PriceRows({ result, busy, next, edit }: {
  result: PricePage; busy: boolean; next: () => void; edit: (row: PriceRow) => void;
}) {
  return (
    <>
      <ul className="grid gap-3 p-4 lg:grid-cols-2">
        {result.rows.map(row => (
          <li key={row.nmID} className="min-w-0 space-y-3 rounded-lg border px-4 py-3">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0 [overflow-wrap:anywhere]">
                <p className="text-sm font-semibold">{row.vendorCode || '未命名商家货号'}</p>
                <p className="text-xs text-muted-foreground">WB 编号 {row.nmID} · {row.currencyIsoCode4217}</p>
              </div>
              <Button variant="outline" size="sm" disabled={busy || row.editableSizePrice || !row.sizes.length} onClick={() => edit(row)}>预览调价</Button>
            </div>
            <div className="flex flex-wrap gap-2">
              <Badge variant="secondary">折扣 {row.discount}%</Badge>
              {row.clubDiscount != null && <Badge variant="outline">Club 折扣 {row.clubDiscount}%</Badge>}
              {row.editableSizePrice && <Badge variant="warning">支持分尺码定价</Badge>}
            </div>
            <details className="text-sm">
              <summary className="cursor-pointer">
                {row.sizes.length === 1 ? '价格 ' + row.sizes[0]!.price + ' → ' + row.sizes[0]!.discountedPrice + ' ' + row.currencyIsoCode4217
                  : '查看 ' + row.sizes.length + ' 个尺码的价格'}
              </summary>
              <ul className="mt-2 max-h-52 divide-y overflow-y-auto">
                {row.sizes.map(size => <li className="py-1.5 text-xs" key={size.sizeID}>{size.techSizeName || '默认尺码'} · {size.price} → {size.discountedPrice} {row.currencyIsoCode4217}
                  {size.clubDiscountedPrice != null && <span className="text-muted-foreground"> · Club {size.clubDiscountedPrice}</span>}
                </li>)}
              </ul>
            </details>
          </li>
        ))}
      </ul>
      {!result.rows.length && <p className="pb-5 text-center text-sm text-muted-foreground">WB 未返回报价。</p>}
      <div className="flex justify-between gap-2 border-t px-4 py-3 text-sm text-muted-foreground">
        <span>本页 {result.rows.length} 项报价</span>
        {result.next && <Button size="sm" variant="outline" disabled={busy} onClick={next}>下一页 <ArrowRight className="h-4 w-4" /></Button>}
      </div>
    </>
  );
}

export function StockRows({ result, busy, editable, edit }: {
  result: InventoryPage; busy: boolean; editable: boolean; edit: (row: { chrtId: number; amount: number }) => void;
}) {
  return (
    <div className="p-4">
      <div className="mb-2 flex items-center gap-2 text-sm font-medium"><PackageOpen className="h-4 w-4" />卖家仓 {result.warehouseId}</div>
      <ul className="divide-y rounded-lg border">
        {result.rows.map(({ chrtId, amount }) => (
          <li key={chrtId} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm">
            <div className="space-y-1">
              <div className="font-medium">尺码 {chrtId}</div>
              <div className="text-xs text-muted-foreground">{amount == null ? 'WB 未返回库存记录' : '可售库存 ' + amount}</div>
            </div>
            <Button variant="outline" size="sm" disabled={busy || !editable || amount == null}
              onClick={() => amount != null && edit({ chrtId, amount })}>预览改库存</Button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function labelBlob(file: string, format: WildberriesLabel['format']) {
  if (file.length > 1_400_000 || !/^[A-Za-z0-9+/]+={0,2}$/u.test(file)) return null;
  try {
    const buf = Uint8Array.from(atob(file), c => c.charCodeAt(0));
    const png = buf[0] === 137 && buf[1] === 80 && buf[2] === 78 && buf[3] === 71;
    const pdf = new TextDecoder().decode(buf.subarray(0, 5)) === '%PDF-';
    if (format === 'png' ? !png : !pdf) return null;
    return new Blob([buf], { type: format === 'png' ? 'image/png' : 'application/pdf' });
  } catch {
    return null;
  }
}

export function LabelDialog({ label, close }: { label: WildberriesLabel; close: () => void }) {
  const [preview, setPreview] = useState('');
  useEffect(() => {
    const blob = label.format === 'png' && label.file ? labelBlob(label.file, label.format) : null;
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [label]);

  function download() {
    const blob = label.file && labelBlob(label.file, label.format);
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'wb-fbs-' + label.orderId + '.' + label.format;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return (
    <Dialog open onOpenChange={open => !open && close()}>
      <DialogContent>
        <DialogTitle>FBS 面单 · {label.orderId}</DialogTitle>
        <DialogDescription>
          {label.state === 'pending' ? 'WB 暂未生成面单。请检查配货状态、运单号及必要的报关信息。'
            : label.format === 'pdf' ? '跨境 PDF 可安全下载，请在受信任的阅读器中打开。' : '普通 FBS 面单 · 58 × 40 mm'}
        </DialogDescription>
        {preview && label.format === 'png' && (
          <img src={preview} alt="WB FBS 面单" className="max-h-[56vh] w-auto max-w-full justify-self-center rounded border" />
        )}
        {label.state === 'ready' && <Button onClick={download}><Download className="h-4 w-4" />下载 {label.format.toUpperCase()}</Button>}
      </DialogContent>
    </Dialog>
  );
}

export function ChangeDialog({ target, preview, result, error, busy, close, prepare, confirm, inspect }: {
  target: ChangeTarget;
  preview: WildberriesChangePreview | null;
  result: WildberriesChangeResult | null;
  error: string;
  busy: boolean;
  close: () => void;
  prepare: (priceOrAmount?: number, discount?: number) => void;
  confirm: () => void;
  inspect: () => void;
}) {
  const [value, setValue] = useState('');
  const [discount, setDiscount] = useState('');
  const [approved, setApproved] = useState(false);
  const [requested, setRequested] = useState(false);
  const isPrice = target.change === 'price';
  const positiveNumber = /^(?:0|[1-9]\d{0,9})$/u;
  const validValue = value === '' ? isPrice : positiveNumber.test(value) && Number(value) >= (isPrice ? 1 : 0)
    && Number(value) <= (isPrice ? 1_000_000_000 : 100_000);
  const validDiscount = discount === '' || (positiveNumber.test(discount) && Number(discount) <= 99);
  const enabled = validValue && validDiscount && (value !== '' || discount !== '');
  const expected = target.change === 'price' ? (target.row.sizes[0]?.price + ' ' + target.row.currencyIsoCode4217 + ' / 折扣 ' + target.row.discount + '%')
    : '库存 ' + target.amount;
  const desc = target.change === 'price' ? 'WB 商品 ' + target.row.nmID : '卖家仓 ' + target.warehouseId + ' · 尺码 ' + target.chrtId;

  return (
    <Dialog open onOpenChange={open => { if (!open && !busy) close(); }}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto p-4 sm:p-6">
        <DialogTitle>{isPrice ? '预览价格与折扣变更' : '预览库存变更'}</DialogTitle>
        <DialogDescription>{desc} · 当前 {expected}</DialogDescription>
        {!preview && (
          <div className="grid gap-3">
            <div className="grid gap-2">
              <Label htmlFor="wb-change-value">{isPrice ? '新价格（整数，留空保留原价）' : '目标库存（0–100000）'}</Label>
              <Input id="wb-change-value" inputMode="numeric" value={value} onChange={e => setValue(e.target.value)} maxLength={10} />
            </div>
            {isPrice && <div className="grid gap-2">
              <Label htmlFor="wb-change-discount">新折扣（0–99%，留空保留）</Label>
              <Input id="wb-change-discount" inputMode="numeric" value={discount} onChange={e => setDiscount(e.target.value)} maxLength={2} />
            </div>}
            <Button disabled={!enabled || busy} onClick={() => prepare(value === '' ? undefined : Number(value), discount === '' ? undefined : Number(discount))}>
              <FileCheck2 className="h-4 w-4" />检查差异
            </Button>
          </div>
        )}
        {preview && (
          <div className="space-y-3">
            <div className="grid gap-2 rounded border p-3 text-sm">
              {preview.change === 'stock'
                ? <span>可售库存 {preview.before.amount} → {preview.after.amount}</span>
                : <><span>价格 {preview.before.price} → {preview.after.price} {preview.after.currency}</span>
                  <span>折扣 {preview.before.discount}% → {preview.after.discount}%</span></>}
              <p className="text-xs text-muted-foreground">{preview.note}</p>
            </div>
            <details className="rounded border p-3 text-xs">
              <summary className="cursor-pointer">查看官方请求</summary>
              <pre className="mt-2 max-h-40 overflow-auto whitespace-pre-wrap break-all">{preview.request.method} {preview.request.path}{'\n'}{JSON.stringify(preview.request.body, null, 2)}</pre>
            </details>
            {preview.changeId && !result && !requested && (
              <>
                <div className="flex items-center gap-2">
                  <input id="wb-confirm-sandbox" type="checkbox" checked={approved} disabled={busy} onChange={e => setApproved(e.target.checked)} />
                  <Label htmlFor="wb-confirm-sandbox">我确认只修改 WB 沙箱测试数据</Label>
                </div>
                <Button disabled={!approved || busy} onClick={() => { setRequested(true); confirm(); }}>提交沙箱变更</Button>
              </>
            )}
            {result && (
              <div role="status" className="space-y-1 rounded bg-muted p-3 text-sm">
                <div>{result.message}</div>
                {result.uploadId && <div className="text-xs">WB 上传任务 {result.uploadId}</div>}
              </div>
            )}
            {preview.changeId && (requested || result) && <p className="break-all font-mono text-xs">确认记录 {preview.changeId}</p>}
            {preview.changeId && (requested || result) && !['verified', 'rejected', 'not-sent'].includes(result?.state ?? '') && (
              <Button variant="outline" disabled={busy} onClick={inspect}><RotateCcw className="h-4 w-4" />复查原操作</Button>
            )}
          </div>
        )}
        {error && <p role="alert" className="rounded bg-destructive/10 p-3 text-sm text-destructive">{error}</p>}
        {busy && <div role="status" className="text-sm text-muted-foreground">正在等待 WB 返回…</div>}
      </DialogContent>
    </Dialog>
  );
}
