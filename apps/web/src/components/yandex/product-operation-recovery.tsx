
'use client';

import { useState } from 'react';
import type { YandexPendingProductOperation, YandexProductOperationResult } from 'shared/yandex-product-operation';
import { api } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Loader2 } from 'lucide-react';

const labels = { PRICE: '价格', STOCK: '库存', HIDE: '隐藏商品', SHOW: '恢复展示' };

export function YandexProductOperationRecovery({ shopId, onUpdated }: { shopId: string; onUpdated: () => void }) {
  const [operations, setOperations] = useState<YandexPendingProductOperation[] | null>(null);
  const [selected, setSelected] = useState('');
  const [isLoading, setLoading] = useState(false);
  const [result, setResult] = useState<YandexProductOperationResult | null>(null);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  async function load() {
    setLoading(true); setError(''); setResult(null); setNotice('');
    try {
      const response = await api.get<YandexPendingProductOperation[]>(`/api/yandex-market/${encodeURIComponent(shopId)}/product-operations/pending`, { cache: 'no-store' });
      if (response.code !== 1 || !response.data) throw Error(response.msg || '无法加载待核对操作');
      setOperations(response.data);
      setSelected(response.data[0]?.id ?? '');
    } catch (e) { setError(e instanceof Error ? e.message : '无法加载待核对操作'); }
    finally { setLoading(false); }
  }

  async function check() {
    if (!selected) return;
    setLoading(true); setError(''); setResult(null); setNotice('');
    try {
      const response = await api.post<YandexProductOperationResult>(
        `/api/yandex-market/${encodeURIComponent(shopId)}/product-operations/${encodeURIComponent(selected)}/reconcile`, {}, { timeoutMs: 60_000 },
      );
      if (response.code !== 1 || !response.data) throw Error(response.msg || '无法核对原请求');
      setResult(response.data); setNotice(response.data.message || response.msg || '');
      if (['SUCCEEDED', 'PARTIAL', 'REJECTED'].includes(response.data.state)) {
        const remaining = operations?.filter(operation => operation.id !== selected) ?? [];
        setOperations(remaining); setSelected(remaining[0]?.id ?? '');
        if (response.data.state !== 'REJECTED') onUpdated();
      }
    } catch (e) { setError(e instanceof Error ? e.message : '无法核对原请求'); }
    finally { setLoading(false); }
  }

  const selectedOperation = operations?.find(operation => operation.id === selected);
  const outcome = result?.outcome ?? selectedOperation?.outcome;
  return <details className="w-full rounded-md border bg-muted/20 px-3 py-2 text-sm">
    <summary className="cursor-pointer font-medium">恢复待核对的商品操作</summary>
    <div className="mt-2 space-y-3">
      <p className="text-xs text-muted-foreground">换浏览器或关闭页面后，可从当前店铺的服务端记录找回操作。核对仅查询 Yandex 结果。</p>
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" variant="outline" disabled={isLoading} onClick={() => void load()}>
          {isLoading && <Loader2 aria-hidden className="mr-1.5 size-4 animate-spin" />}读取待核对操作
        </Button>
        {!!operations?.length && <><label className="sr-only" htmlFor="ym-saved-product-operation">已保存的商品操作</label>
          <select id="ym-saved-product-operation" className="min-w-0 max-w-full rounded-md border bg-background p-2 text-xs"
            disabled={isLoading} value={selected} onChange={event => { setSelected(event.target.value); setResult(null); setNotice(''); setError(''); }}>
            {operations.map(operation => <option key={operation.id} value={operation.id}>
              {labels[operation.action]} · {operation.productCount} 件 · {new Date(operation.createdAt).toLocaleString()}
            </option>)}
          </select>
          <Button size="sm" variant="outline" disabled={!selected || isLoading} onClick={() => void check()}>核对已保存操作</Button>
        </>}
      </div>
      {operations?.length === 0 && !notice && <p role="status">当前店铺没有待核对的商品操作。</p>}
      {!notice && selectedOperation?.message && <p role="status" className="leading-5">{selectedOperation.message}</p>}
      {notice && <p role="status">{notice}</p>}
      {outcome && <div className="space-y-1 text-xs">
        <p>平台已接收 {outcome.accepted} 件 · 拒绝 {outcome.rejected.length} 件</p>
        {!!outcome.rejected.length && <ul aria-label="已保存操作中的拒绝商品" className="max-h-32 space-y-1 overflow-auto">
          {outcome.rejected.map(item => <li key={item.offerId} className="break-all">{item.offerId} · {item.codes.join('、')}</li>)}
        </ul>}
      </div>}
      {error && <p role="alert" className="text-destructive">{error}</p>}
    </div>
  </details>;
}
