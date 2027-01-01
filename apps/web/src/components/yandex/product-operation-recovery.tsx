'use client';

import { useEffect, useRef, useState } from 'react';
import type { YandexPendingProductOperation, YandexProductOperationResult } from 'shared/yandex-product-operation';
import { ChevronLeft, ChevronRight, Loader2, RefreshCw } from 'lucide-react';
import { api } from '@/lib/api';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { outcomeSummary, pendingPageCursor, productOperationState } from './recovery-view';

const labels = { PRICE: '价格', STOCK: '库存', HIDE: '隐藏商品', SHOW: '恢复展示', UNVERIFIED: '待人工确认' };
const scopes = {
  BUSINESS_PRICE: '商家通用价', CAMPAIGN_PRICE: '店铺独立价', WAREHOUSE: '独立仓',
  WAREHOUSE_GROUP: '共享仓组', VISIBILITY: '商品展示', UNVERIFIED: '范围未确认',
};
const time = (value: string) => new Date(value).toLocaleString();
type Page = { rows: YandexPendingProductOperation[]; anchors: (string | null)[]; next: string | null };

export function YandexProductOperationRecovery({ shopId, onUpdated }: { shopId: string; onUpdated: () => void }) {
  const [page, setPage] = useState<Page | null>(null);
  const [selected, setSelected] = useState('');
  const [busy, setBusy] = useState<'page' | 'check' | null>(null);
  const [result, setResult] = useState<YandexProductOperationResult | null>(null);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const active = useRef<AbortController | null>(null);
  const prefix = '/api/yandex-market/' + encodeURIComponent(shopId) + '/product-operations';
  const current = page?.rows.find(item => item.id === selected);

  function reset() {
    active.current?.abort();
    active.current = null;
    setBusy(null); setPage(null); setSelected(''); setResult(null); setNotice(''); setError('');
  }

  useEffect(() => {
    const hide = () => { if (document.visibilityState === 'hidden') reset(); };
    document.addEventListener('visibilitychange', hide);
    window.addEventListener('pagehide', reset);
    return () => {
      active.current?.abort();
      document.removeEventListener('visibilitychange', hide);
      window.removeEventListener('pagehide', reset);
    };
  }, []);

  function select(id: string) {
    setSelected(id); setResult(null); setNotice(''); setError('');
  }

  async function load(anchors: (string | null)[] = [null]) {
    if (active.current) return;
    const cursor = anchors.at(-1);
    const controller = new AbortController();
    active.current = controller;
    setBusy('page'); setError('');
    try {
      const response = await api.get<YandexPendingProductOperation[]>(prefix + '/pending' + (cursor ? '?after=' + encodeURIComponent(cursor) : ''), {
        signal: controller.signal, cache: 'no-store', noCache: true, timeoutMs: 20_000,
      });
      if (controller.signal.aborted) return;
      if (response.code !== 1 || !Array.isArray(response.data)) {
        setError(response.msg || '无法读取待核对操作，请从第一页重试。');
        return;
      }
      const rows = response.data;
      setPage({ rows, anchors, next: pendingPageCursor(response.meta, rows, anchors) });
      select(rows[0]?.id ?? '');
    } catch {
      if (!controller.signal.aborted) setError('读取未完成，请从第一页重试。');
    } finally {
      if (active.current === controller) { active.current = null; setBusy(null); }
    }
  }

  async function check() {
    if (active.current || !current || current.review === 'MANUAL' || !page) return;
    const controller = new AbortController();
    active.current = controller;
    setBusy('check'); setError(''); setResult(null); setNotice('');
    try {
      const response = await api.post<YandexProductOperationResult>(prefix + '/' + encodeURIComponent(current.id) + '/reconcile',
        {}, { signal: controller.signal, timeoutMs: 60_000, cache: 'no-store', redirect: 'error' });
      if (controller.signal.aborted) return;
      if (response.code !== 1 || response.data?.id !== current.id) {
        setError(response.msg || '核对结果不可用，请重新读取操作记录。');
        return;
      }
      const value = response.data;
      const state = productOperationState(value);
      setResult(value);
      setNotice(state === 'PARTIAL' ? '部分完成。已接收项已读回，请核对拒绝项，勿整批重发。'
        : value.message || response.msg || '仍待核对，请稍后再试。');
      if (state === 'SUCCEEDED' || state === 'PARTIAL' || state === 'REJECTED') {
        const rows = page.rows.filter(operation => operation.id !== current.id);
        setPage({ ...page, rows });
        // Keep the completed receipt separate until the operator explicitly chooses another item.
        setSelected('');
        if (state !== 'REJECTED') onUpdated();
      }
    } catch {
      if (!controller.signal.aborted) setError('读取结果超时或暂不可用，保留原操作。请稍后核对。');
    } finally {
      if (active.current === controller) { active.current = null; setBusy(null); }
    }
  }

  const outcome = result?.outcome ?? current?.outcome;
  const count = page?.rows.length ?? 0;
  return <details className="w-full min-w-0 rounded-md border bg-muted/20 px-3 py-2 text-sm" onToggle={event => {
    if (!event.currentTarget.open) reset();
  }}>
    <summary className="cursor-pointer font-medium">恢复待核对的商品操作</summary>
    <div className="mt-3 min-w-0 space-y-3">
      <p className="text-xs leading-5 text-muted-foreground">按创建时间从早到晚列出当前店铺的待核对记录。核对只读取结果，不重新提交。</p>
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" variant="outline" disabled={!!busy} onClick={() => void load()}>
          {busy === 'page' ? <Loader2 aria-hidden className="mr-1.5 size-4 animate-spin" /> : <RefreshCw aria-hidden className="mr-1.5 size-4" />}
          {page ? '刷新第一页' : '读取待核对操作'}
        </Button>
        {page && <nav aria-label="待核对操作分页" className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="outline" disabled={!!busy || page.anchors.length <= 1}
            onClick={() => void load(page.anchors.slice(0, -1))}><ChevronLeft className="h-4 w-4" aria-hidden />上一页</Button>
          <span className="text-xs tabular-nums">第 {page.anchors.length} 页 · {count} 条</span>
          <Button size="sm" variant="outline" disabled={!!busy || !page.next}
            onClick={() => { if (page.next) void load([...page.anchors, page.next]); }}>下一页<ChevronRight className="h-4 w-4" aria-hidden /></Button>
        </nav>}
      </div>
      {page && !count && <p className="text-xs text-muted-foreground">
        {page.anchors.length === 1 && !page.next ? '当前页已没有待核对的商品操作。' : '这页已无待核对记录，可前后翻页或刷新。'}
      </p>}
      {page && count > 0 && <div className="flex min-w-0 flex-wrap items-center gap-2">
        <label className="sr-only" htmlFor="ym-saved-product-operation">已保存的商品操作</label>
        <select id="ym-saved-product-operation" className="w-full min-w-0 max-w-full rounded-md border bg-background p-2 text-xs sm:w-auto"
          disabled={!!busy} value={selected} onChange={event => select(event.target.value)}>
          {!selected && <option value="">选择下一条操作</option>}
          {page.rows.map(operation => <option key={operation.id} value={operation.id}>
            {labels[operation.action]} · {operation.productCount || '待查'} 件 · {time(operation.createdAt)} · {operation.id.slice(-6)}
          </option>)}
        </select>
        {current && current.review !== 'MANUAL' && <Button size="sm" variant="outline" disabled={!!busy} onClick={() => void check()}>
          {busy === 'check' && <Loader2 aria-hidden className="mr-1.5 size-4 animate-spin" />}核对已保存操作
        </Button>}
      </div>}
      {(current || notice || outcome) && <div className="min-w-0 space-y-2 rounded-md border bg-background p-3 text-xs leading-5 [overflow-wrap:anywhere]">
        {current && <>
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant={current.review === 'MANUAL' ? 'warning' : 'secondary'}>
              {current.review === 'MANUAL' ? '需人工核对' : current.state === 'UNKNOWN' ? '结果未知' : '待确认'}
            </Badge>
            <span>{current.scope ? scopes[current.scope] : labels[current.action]}</span>
            <span>{time(current.createdAt)}</span>
          </div>
          <p className="text-muted-foreground">操作编号 {current.id}</p>
        </>}
        {!notice && current?.message && <p role="status">{current.message}</p>}
        {notice && <p role="status">{notice}</p>}
        {outcome && <>
          <p>{outcomeSummary(outcome)}</p>
          {!!outcome.rejected.length && <ul aria-label="已保存操作中的拒绝商品" className="max-h-32 space-y-1 overflow-auto">
            {outcome.rejected.map(item => <li key={item.offerId}><bdi>{item.offerId}</bdi> · {item.codes.join('、')}</li>)}
          </ul>}
        </>}
      </div>}
      {error && <p role="alert" className="text-destructive">{error}</p>}
    </div>
  </details>;
}
