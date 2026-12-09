'use client';

import { useEffect, useState } from 'react';
import { AlertTriangle, Loader2, Upload } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { toast } from '@/components/ui/use-toast';
import { api } from '@/lib/api';
import {
  BATCH_PRICE_FIELDS,
  BATCH_PRICE_MODES,
  calculateProductBatchPreview,
  formatCompactMoney,
  toFiniteNumber,
  type BatchPriceField,
  type BatchPriceMode,
  type OzonWarehouse,
  type Product,
} from './product-types';

export function BatchPriceDialog({
  open,
  onOpenChange,
  productIds,
  products,
  onSuccess,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  productIds: string[];
  products: Product[];
  onSuccess: () => void;
}) {
  const [value, setValue] = useState('');
  const [mode, setMode] = useState<BatchPriceMode>('set');
  const [priceField, setPriceField] = useState<BatchPriceField>('price');
  const [submitting, setSubmitting] = useState(false);
  const activeMode = BATCH_PRICE_MODES.find((item) => item.value === mode) || BATCH_PRICE_MODES[0]!;
  const activeField = BATCH_PRICE_FIELDS[priceField];
  const getFieldValue = (product: Product, field: BatchPriceField) => {
    if (field === 'oldPrice') return product.oldPrice;
    if (field === 'minPrice') return product.minPrice;
    return product.price;
  };
  const previewRows = products.map((product) => ({
    product,
    current: Number(getFieldValue(product, priceField)),
    next: calculateProductBatchPreview(getFieldValue(product, priceField), mode, value),
  }));
  const hasValidInput = value.trim() ? previewRows.some((row) => row.next != null) : false;

  useEffect(() => {
    if (!open) return;
    setValue('');
    setMode('set');
    setPriceField('price');
  }, [open]);

  function buildPriceItem(product: Product, nextValue: number) {
    const next = nextValue.toFixed(2);
    const currentPrice = toFiniteNumber(product.price);
    const currentOldPrice = toFiniteNumber(product.oldPrice);
    const currentMinPrice = toFiniteNumber(product.minPrice);
    if (priceField === 'price') {
      return {
        productId: product.id,
        price: next,
        oldPrice: (currentOldPrice ?? nextValue).toFixed(2),
        ...(currentMinPrice != null ? { minPrice: currentMinPrice.toFixed(2) } : {}),
      };
    }
    if (currentPrice == null || currentPrice <= 0) return null;
    if (priceField === 'oldPrice') {
      return {
        productId: product.id,
        price: currentPrice.toFixed(2),
        oldPrice: next,
        ...(currentMinPrice != null ? { minPrice: currentMinPrice.toFixed(2) } : {}),
      };
    }
    return {
      productId: product.id,
      price: currentPrice.toFixed(2),
      oldPrice: (currentOldPrice ?? currentPrice).toFixed(2),
      minPrice: next,
    };
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const numericValue = Number(value);
    if (!Number.isFinite(numericValue) || numericValue <= 0) return;
    if (mode === 'discount' && numericValue >= 100) {
      toast({ title: '折扣比例必须小于 100%', variant: 'destructive' });
      return;
    }
    setSubmitting(true);

    const items = previewRows
      .map(({ product, next }) => (next == null ? null : buildPriceItem(product, next)))
      .filter((item): item is NonNullable<ReturnType<typeof buildPriceItem>> => item != null);

    if (!items.length) {
      setSubmitting(false);
      toast({ title: '没有可计算新价格的商品', variant: 'destructive' });
      return;
    }

    const res = await api.post('/api/products/batch-price', { items });
    setSubmitting(false);
    if (res.code === 1) {
      toast({ title: res.msg });
      setValue('');
      setMode('set');
      setPriceField('price');
      onOpenChange(false);
      onSuccess();
    } else {
      toast({ title: res.msg, variant: 'destructive' });
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>批量修改价格</DialogTitle>
          <DialogDescription>
            将为选中的 {productIds.length} 件商品计算并同步售价、划线价或最低价
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-2">
            <Label>修改字段</Label>
            <div className="grid grid-cols-3 gap-2">
              {(
                Object.entries(BATCH_PRICE_FIELDS) as Array<
                  [BatchPriceField, { label: string; shortLabel: string }]
                >
              ).map(([field, item]) => (
                <Button
                  key={field}
                  type="button"
                  size="sm"
                  variant={priceField === field ? 'default' : 'outline'}
                  onClick={() => setPriceField(field)}
                >
                  {item.label}
                </Button>
              ))}
            </div>
          </div>
          <div className="grid grid-cols-4 gap-2">
            {BATCH_PRICE_MODES.map((item) => (
              <Button
                key={item.value}
                type="button"
                size="sm"
                variant={mode === item.value ? 'default' : 'outline'}
                onClick={() => setMode(item.value)}
              >
                {item.label}
              </Button>
            ))}
          </div>
          <div className="space-y-2">
            <Label>
              {activeField.shortLabel} · {activeMode.inputLabel}
            </Label>
            <Input
              type="number"
              step="0.01"
              min="0"
              value={value}
              onChange={(e) => setValue(e.target.value)}
              placeholder={activeMode.placeholder}
              required
            />
          </div>
          {value.trim() && (
            <div className="rounded-md border bg-muted/30 p-2">
              <div className="mb-1 text-xs font-medium">{activeField.label}变更预览</div>
              <div className="max-h-44 space-y-1 overflow-y-auto text-xs">
                {previewRows.slice(0, 10).map(({ product, current, next }) => (
                  <div
                    key={product.id}
                    className="grid grid-cols-[1fr_auto] gap-3 rounded bg-background/70 px-2 py-1"
                  >
                    <div className="min-w-0">
                      <div className="truncate">{product.title}</div>
                      <div className="font-mono text-[10px] text-muted-foreground truncate">
                        {product.offerId || product.sku || '-'}
                      </div>
                    </div>
                    <div className="text-right tabular-nums">
                      <div>
                        {Number.isFinite(current) ? current.toFixed(2) : '-'} →{' '}
                        {formatCompactMoney(next, product.currency) || '-'}
                      </div>
                      {next == null && (
                        <div className="text-[10px] text-destructive">
                          缺少有效当前{activeField.shortLabel}
                        </div>
                      )}
                      {next != null && priceField !== 'price' && !toFiniteNumber(product.price) && (
                        <div className="text-[10px] text-destructive">缺少售价，无法提交</div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
              {previewRows.length > 10 && (
                <div className="pt-1 text-[10px] text-muted-foreground">
                  还有 {previewRows.length - 10} 件未展示
                </div>
              )}
            </div>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              取消
            </Button>
            <Button type="submit" disabled={submitting || !hasValidInput}>
              {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
              确认修改
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function BatchStockDialog({
  open,
  onOpenChange,
  productIds,
  warehouses,
  defaultWarehouseId,
  onSuccess,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  productIds: string[];
  warehouses: OzonWarehouse[];
  defaultWarehouseId?: number | null;
  onSuccess: () => void;
}) {
  const [value, setValue] = useState('');
  const [warehouseId, setWarehouseId] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    const defaultWarehouse = defaultWarehouseId
      ? warehouses.find((warehouse) => warehouse.warehouse_id === defaultWarehouseId)
      : null;
    setWarehouseId(
      defaultWarehouse
        ? String(defaultWarehouse.warehouse_id)
        : warehouses[0]
          ? String(warehouses[0].warehouse_id)
          : '',
    );
  }, [open, warehouses, defaultWarehouseId]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const stock = parseInt(value);
    if (isNaN(stock) || stock < 0) return;
    const selectedWarehouse = Number(warehouseId);
    if (!Number.isInteger(selectedWarehouse) || selectedWarehouse <= 0) {
      toast({ title: '请选择仓库', variant: 'destructive' });
      return;
    }
    setSubmitting(true);

    const items = productIds.map((id) => ({ productId: id, stock }));
    const res = await api.post('/api/products/batch-stock', {
      items,
      warehouseId: selectedWarehouse,
    });
    setSubmitting(false);
    if (res.code === 1) {
      toast({ title: res.msg });
      setValue('');
      onOpenChange(false);
      onSuccess();
    } else {
      toast({ title: res.msg, variant: 'destructive' });
    }
  }
  const canSubmit = !!value.trim() && !!warehouseId && warehouses.length > 0 && !submitting;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>批量修改库存</DialogTitle>
          <DialogDescription>将为选中的 {productIds.length} 件商品在目标仓库设置新库存</DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-2">
            <Label>目标仓库</Label>
            <select
              value={warehouseId}
              onChange={(e) => setWarehouseId(e.target.value)}
              disabled={!warehouses.length || submitting}
              className="w-full h-10 rounded-md border border-input bg-background px-3 text-sm"
            >
              {!warehouses.length && <option value="">仓库加载中或未同步</option>}
              {warehouses.map((w) => (
                <option key={w.warehouse_id} value={w.warehouse_id}>
                  {w.name}
                </option>
              ))}
            </select>
            {!warehouses.length && (
              <p className="text-xs text-muted-foreground">请先刷新仓库或等待仓库列表加载完成</p>
            )}
          </div>
          <div className="space-y-2">
            <Label>新库存数量</Label>
            <Input
              type="number"
              min="0"
              value={value}
              onChange={(e) => setValue(e.target.value)}
              placeholder="输入统一库存数量"
              required
            />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              取消
            </Button>
            <Button type="submit" disabled={!canSubmit}>
              {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
              确认修改
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function StockSyncDialog({
  open,
  shopId,
  warehouses,
  onClose,
  onSynced,
}: {
  open: boolean;
  shopId: string;
  warehouses: OzonWarehouse[];
  onClose: () => void;
  onSynced: () => void;
}) {
  const [diffs, setDiffs] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [checked, setChecked] = useState(0);

  useEffect(() => {
    if (!open || !shopId) return;
    setLoading(true);
    api.get(`/api/products/stock-diff?shopId=${shopId}`).then((res: any) => {
      if (res.code === 1 && res.data) {
        setDiffs(res.data.diffs || []);
        setChecked(res.data.checked || 0);
      }
      setLoading(false);
    });
  }, [open, shopId]);

  async function handleSyncAll() {
    const wh = warehouses[0];
    if (!wh) {
      toast({ title: '未找到仓库', variant: 'destructive' });
      return;
    }
    setSyncing(true);
    const res = await api.post('/api/products/stock-sync-all', {
      shopId,
      warehouseId: wh.warehouse_id,
    });
    setSyncing(false);
    if (res.code === 1) {
      toast({ title: res.msg });
      onSynced();
      onClose();
    } else {
      toast({ title: res.msg, variant: 'destructive' });
    }
  }

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-w-2xl max-h-[80vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>库存推送到 OZON</DialogTitle>
          <DialogDescription>对比本地库存与 OZON 平台库存差异，一键推送同步</DialogDescription>
        </DialogHeader>
        {loading ? (
          <div className="py-12 flex justify-center">
            <Loader2 className="h-6 w-6 animate-spin" />
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex items-center justify-between text-sm">
              <span className="text-muted-foreground">已检查 {checked} 件商品</span>
              {diffs.length > 0 ? (
                <Badge variant="warning" className="gap-1">
                  <AlertTriangle className="h-3 w-3" /> {diffs.length} 件库存不一致
                </Badge>
              ) : (
                <Badge variant="success">库存一致</Badge>
              )}
            </div>

            {diffs.length > 0 && (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>商品</TableHead>
                    <TableHead className="text-right">本地库存</TableHead>
                    <TableHead className="text-right">平台库存</TableHead>
                    <TableHead className="text-right">差异</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {diffs.slice(0, 50).map((d) => (
                    <TableRow key={d.id}>
                      <TableCell className="text-sm max-w-xs truncate">
                        <div>{d.title}</div>
                        <div className="text-xs text-muted-foreground">{d.offerId || d.sku}</div>
                      </TableCell>
                      <TableCell className="text-right tabular-nums font-medium">{d.localStock}</TableCell>
                      <TableCell className="text-right tabular-nums">{d.platformStock}</TableCell>
                      <TableCell
                        className={`text-right tabular-nums font-medium ${d.diff > 0 ? 'text-green-600' : 'text-red-600'}`}
                      >
                        {d.diff > 0 ? '+' : ''}
                        {d.diff}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}

            {diffs.length > 50 && (
              <p className="text-xs text-muted-foreground text-center">仅显示前 50 条差异</p>
            )}
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>关闭</Button>
          <Button onClick={handleSyncAll} disabled={syncing || loading}>
            {syncing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
            推送全部本地库存到 OZON
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
