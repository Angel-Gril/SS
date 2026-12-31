
'use client';

import { useEffect, useRef, useState } from 'react';
import { ClipboardCheck } from 'lucide-react';
import type { NoonStock } from 'shared/noon';
import { noonStockAdjustmentInput, type NoonStockAdjustment } from 'shared/noon-stock-adjustment';
import { api } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Field } from '@/components/catalog-workspace/fields';

export function NoonStockAdjustmentForm({ stock, disabled }: { stock: NoonStock; disabled: boolean }) {
  const [quantity, setQuantity] = useState('');
  const [result, setResult] = useState<NoonStockAdjustment | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const active = useRef<AbortController | null>(null);
  useEffect(() => () => active.current?.abort(), []);
  const parsed = noonStockAdjustmentInput.safeParse({
    action: 'stockAdjustment', mode: 'live-readonly', sku: stock.partner_sku, warehouse: stock.warehouse_code,
    expectedQuantity: stock.qty, targetQuantity: /^(?:0|[1-9]\d{0,9})$/u.test(quantity) ? Number(quantity) : null,
  });
  async function preview() {
    if (!parsed.success || busy || disabled) return;
    const controller = new AbortController();
    active.current = controller;
    setResult(null); setError(''); setBusy(true);
    try {
      const res = await api.post<NoonStockAdjustment>('/api/noon/stock-adjustment/preview', parsed.data,
        { signal: controller.signal, redirect: 'error', timeoutMs: 20_000 });
      if (controller.signal.aborted) return;
      if (res.code === 1 && res.data) setResult(res.data);
      else setError(res.msg || '暂未取得库存调整预检');
    } catch { if (!controller.signal.aborted) setError('无法完成预检，请重新查询库存。'); }
    finally { if (!controller.signal.aborted) { active.current = null; setBusy(false); } }
  }
  return <div className="min-w-0 space-y-3 rounded-lg border bg-muted/30 p-3 sm:p-4">
    <div><h3 className="text-sm font-semibold">库存调整预检</h3>
      <p className="mt-1 text-xs leading-5 text-muted-foreground">预检时重新读取同一仓库及卖家 SKU。只有数量仍一致，才会生成目标数量示例。此处不会写入 Noon。</p></div>
    <form className="flex flex-wrap items-end gap-2" onSubmit={e => { e.preventDefault(); void preview(); }}>
      <Field title="目标可售数量">
        <Input inputMode="numeric" maxLength={10} value={quantity} disabled={busy || disabled} placeholder="绝对数量，允许为 0"
          onChange={e => { setQuantity(e.target.value); setError(''); setResult(null); }}/>
      </Field>
      <Button type="submit" variant="outline" size="sm" disabled={disabled || busy || !parsed.success}><ClipboardCheck className="h-4 w-4" />{busy ? '正在复查…' : '复查并预检'}</Button>
    </form>
    {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
    {result && <div aria-live="polite" className="min-w-0 space-y-2 text-xs">
      <p>{result.state === 'unchanged' ? '目标数量与当前相同，无需调整。' : ['当前数量 ' + result.current, '目标数量 ' + result.target, '差异 ' + result.delta].join(' · ')}</p>
      <p className="text-muted-foreground">本次读回 {new Date(result.observedAt).toLocaleString()}</p>
      {result.request && <details className="min-w-0 rounded-md border bg-background">
        <summary className="cursor-pointer p-2 font-medium">查看库存请求示例</summary>
        <pre className="max-h-80 overflow-auto whitespace-pre-wrap p-2 leading-5 [overflow-wrap:anywhere]">{JSON.stringify(result.request, null, 2)}</pre>
      </details>}
    </div>}
  </div>;
}
