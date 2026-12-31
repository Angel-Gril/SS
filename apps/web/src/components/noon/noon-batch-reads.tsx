'use client';

import { useEffect, useRef, useState } from 'react';
import { Search } from 'lucide-react';
import { noonBatchLookup, type NoonBatchResult } from 'shared/noon-batch-reads';
import type { NoonMode } from 'shared/noon';
import { noonMarkets, type NoonMarket } from 'shared/noon-listing';
import { Field, selectInput, textArea } from '@/components/catalog-workspace/fields';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { api } from '@/lib/api';

export function NoonBatchReads({ mode, stock }: { mode: NoonMode; stock: boolean }) {
  const [skus, setSkus] = useState('');
  const [market, setMarket] = useState<NoonMarket>('ae');
  const [warehouse, setWarehouse] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<NoonBatchResult | null>(null);
  const [error, setError] = useState('');
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  function clear() {
    request.current?.abort(); request.current = null;
    setBusy(false); setResult(null); setError('');
  }
  async function read() {
    if (busy) return;
    clear();
    const parsed = noonBatchLookup.safeParse({
      mode, skus: skus.split(/\r?\n/u).map(s => s.trim()).filter(Boolean),
      ...(stock ? { action: 'warehouseStock', warehouse } : { action: 'prices', market }),
    });
    if (!parsed.success) { setError('请输入有效范围和 1 至 20 个不同的卖家 SKU，每行一个。'); return; }
    const controller = new AbortController(); request.current = controller;
    setBusy(true);
    try {
      const res = await api.post<NoonBatchResult>('/api/noon/batch-read', parsed.data, { signal: controller.signal,
        timeoutMs: 20_000, redirect: 'error', cache: 'no-store' });
      if (controller.signal.aborted) return;
      if (res.code === 1 && res.data) setResult(res.data);
      else setError(res.msg || '批量读取未完成');
    } catch { if (!controller.signal.aborted) setError('暂时无法读取，请稍后重试'); }
    finally { if (request.current === controller) { request.current = null; setBusy(false); } }
  }
  return <Card className="min-w-0 space-y-4 p-4 sm:p-6">
    <div><h2 className="font-semibold">{stock ? '批量核对分仓库存' : '批量核对站点售价'}</h2>
      <p className="mt-1 text-sm text-muted-foreground">{mode === 'sandbox' ? '静态沙箱数据，仅供校验。' : '按已知卖家 SKU 读取。'}
        每次最多 20 项。{stock ? '每次只核对一个仓库。' : 'Global 美元供货价请用上方单项查询。'}</p>
    </div>
    <div className="grid min-w-0 gap-3 md:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
      <Field title="批量卖家 SKU"><textarea className={textArea} placeholder="每行一个 SKU" maxLength={4020} value={skus}
        onChange={e => { clear(); setSkus(e.target.value); }} /></Field>
      <div className="min-w-0 space-y-3">
        {stock ? <Field title="批量查询仓库代码"><Input value={warehouse} maxLength={128} onChange={e => { clear(); setWarehouse(e.target.value); }}/></Field>
          : <Field title="查询站点"><select className={selectInput} value={market} onChange={e => { clear(); setMarket(e.target.value as NoonMarket); }}>
            {Object.entries(noonMarkets).map(([key, value]) => <option key={key} value={key}>{value.label} · {value.currency}</option>)}
          </select></Field>}
        <div className="flex gap-2"><Button size="sm" disabled={busy || !skus.trim() || (stock && !warehouse.trim())} onClick={() => void read()}>
          <Search className="h-4 w-4" />{busy ? '正在读取…' : '批量核对'}</Button>
          {busy && <Button size="sm" variant="outline" onClick={clear}>取消</Button>}</div>
      </div>
    </div>
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    {result && <ul className="min-w-0 divide-y rounded-md border" aria-label="批量核对结果">
      {result.rows.map(row => <li className="grid min-w-0 gap-1.5 p-3 text-sm [overflow-wrap:anywhere] sm:grid-cols-[1fr_2fr]" key={row.sku}>
        <span className="font-medium">{row.sku}</span>
        {row.state === 'confirmed' ? 'quantity' in row
          ? <span>库存 {row.quantity}{row.updatedAt ? ' · ' + row.updatedAt : ''}</span>
          : <span>{row.price == null ? '售价未返回' : noonMarkets[market].currency + ' ' + row.price}
            {' · '}{row.msrp == null ? '建议零售价未返回' : '建议零售价 ' + row.msrp}
            {' · '}{row.active == null ? '状态未知' : row.active ? '已启用' : '未启用'}</span>
          : <span className="text-muted-foreground">{row.state === 'missing' ? '平台没有返回这一项' : '平台未确认该项'}</span>}
      </li>)}
    </ul>}
  </Card>;
}
