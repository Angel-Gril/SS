
'use client';

import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Loader2, Search } from 'lucide-react';
import type { CatalogPage, CatalogProduct } from 'shared/catalog-workspace';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { api } from '@/lib/api';
import { loadDashboardSession } from '@/lib/dashboard-session';

export const catalogOriginLabel = (product: CatalogProduct) => product.origin.type === 'manual'
  ? '手工创建' : [product.origin.type === 'capture' ? '采集与供货' : '店铺同步', product.origin.label].filter(Boolean).join(' · ');

export function CatalogPicker({ ownerId, onAccountChange, choose, label = '选择', refresh = 0, disabled = false, selected, owner, secondaryAction }: {
  ownerId?: string; onAccountChange?: () => void;
  choose: (product: CatalogProduct) => void; label?: string; refresh?: number; disabled?: boolean; selected?: string[]; owner?: string;
  secondaryAction?: (product: CatalogProduct) => React.ReactNode;
}) {
  const [typed, setTyped] = useState('');
  const [query, setQuery] = useState('');
  const [history, setHistory] = useState<string[]>([]);
  const [reload, setReload] = useState(0);
  const [result, setResult] = useState<CatalogPage<CatalogProduct> | null>(null);
  const [error, setError] = useState('');
  const latest = useRef(0);
  const changed = useRef(onAccountChange);
  changed.current = onAccountChange;
  const cursor = history.at(-1) ?? '';
  useEffect(() => {
    const controller = new AbortController();
    const generation = ++latest.current;
    const params = new URLSearchParams();
    if (query) params.set('search', query);
    if (cursor) params.set('after', cursor);
    setResult(null); setError('');
    const expected = ownerId ?? owner;
    const current = async () => {
      if (!ownerId) return true;
      const session = await loadDashboardSession({ signal: controller.signal, cache: 'no-store', noCache: true,
        noAuthRedirect: true, redirect: 'error', timeoutMs: 10_000 });
      if (controller.signal.aborted || generation !== latest.current) return false;
      const user = session.status === 'authenticated' ? session.user : null;
      if (user?.id === ownerId && user.status === 'ACTIVE' && user.isSubAccount === false
        && (user.role === 'USER' || user.role === 'ADMIN') && (!('activePortal' in user) || user.activePortal !== 'warehouse')) return true;
      setError('ERP 会话或账号已变化，请重新选择。');
      changed.current?.();
      return false;
    };
    void (async () => {
      if (ownerId && !await current()) return;
      const res = await api.get<CatalogPage<CatalogProduct>>('/api/catalog-workspace' + (params.size ? '?' + params : ''), {
        signal: controller.signal, noCache: true, headers: expected ? { 'x-catalog-owner-id': expected } : undefined,
        ...(ownerId ? { cache: 'no-store' as const, noAuthRedirect: true, redirect: 'error' as const } : {}),
      });
      if (controller.signal.aborted || generation !== latest.current || (ownerId && !await current())) return;
      if (res.code === 1 && res.data) setResult(res.data);
      else setError(ownerId ? '读取商品库失败，请重试。' : res.msg || '读取商品库失败');
    })().catch(() => { if (!controller.signal.aborted) setError('读取商品库失败，请重试'); });
    return () => controller.abort();
  }, [query, cursor, refresh, reload, owner, ownerId]);
  return <div className="min-w-0 space-y-3">
    <form className="flex flex-wrap items-center gap-2" onSubmit={e => { e.preventDefault(); setHistory([]); setQuery(typed.trim()); setReload(v => v + 1); }}>
      <Input className="w-full sm:max-w-xs" aria-label="搜索商品库" placeholder="商品名称、内部 SKU" maxLength={120} value={typed} onChange={e => setTyped(e.target.value)} />
      <Button variant="outline" size="sm" type="submit"><Search className="h-4 w-4" />搜索</Button>
    </form>
    {error ? <div role="alert" className="flex flex-wrap items-center gap-2 text-sm text-destructive">
      {error}<Button variant="outline" size="sm" onClick={() => setReload(v => v + 1)}>重试</Button>
    </div> : !result ? <p role="status" className="flex items-center gap-2 px-2 py-4 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />读取商品库…</p> :
      result.rows.length ? <ul className="divide-y rounded-lg border">
        {result.rows.map(product => <li key={product.id} className="grid min-w-0 gap-2 p-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-medium [overflow-wrap:anywhere]">{product.title}</span>
              <Badge variant="secondary">{catalogOriginLabel(product)}</Badge>
            </div>
            <p className="text-xs leading-5 text-muted-foreground [overflow-wrap:anywhere]">{[product.internalSku, product.brand, '版本 ' + product.revision].filter(Boolean).join(' · ')}</p>
          </div>
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <Button variant={selected?.includes(product.id) ? 'secondary' : 'outline'} size="sm" aria-label={label + ' ' + product.title}
              aria-pressed={selected ? selected.includes(product.id) : undefined} disabled={disabled} className="w-fit"
              onClick={() => choose(product)}>{selected?.includes(product.id) ? '已选择' : label}</Button>
            {secondaryAction?.(product)}
          </div>
        </li>)}
      </ul> : <p className="rounded-lg border border-dashed p-5 text-sm text-muted-foreground">
        {query ? '没有匹配的商品。' : '商品库暂无资料。可以从采集或店铺记录导入，也可以手工创建。'}
      </p>}
    {result && (history.length > 0 || result.next) && <div className="flex gap-2">
      <Button size="sm" variant="outline" disabled={!history.length} onClick={() => setHistory(path => path.slice(0, -1))}><ArrowLeft className="h-4 w-4" />上一页</Button>
      <Button size="sm" variant="outline" disabled={!result.next} onClick={() => setHistory(path => [...path, result.next!])}>下一页<ArrowRight className="h-4 w-4" /></Button>
    </div>}
  </div>;
}
