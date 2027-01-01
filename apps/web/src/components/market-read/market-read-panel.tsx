'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Archive, History, RefreshCw, ShieldCheck } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { apiFetch } from '@/lib/api';
import { loadDashboardSession } from '@/lib/dashboard-session';
import { formatDate } from '@/lib/utils';
import { hasPartialCoverage, ownAccount, readView, runLabel, snapshotFields, type MarketReadView, type MarketSnapshot } from './market-read-model';

const path = '/api/catalog-workspace/market-read';

type Reading = { owner: string; view: MarketReadView; canReadAt: number };
type Panel = { kind: 'loading' } | { kind: 'error'; message: string } | { kind: 'ready'; reading: Reading };

export function SnapshotItems({ snapshot, extra }: { snapshot: MarketSnapshot; extra?: (key: string) => React.ReactNode }) {
  if (!snapshot.rows.length) return <p className="text-sm text-muted-foreground">这个范围内没有返回可展示的记录。</p>;
  return <ul aria-label="快照明细" className="min-w-0 divide-y rounded-md border">
    {snapshot.rows.map(item => <li key={item.key} className="min-w-0 space-y-2 p-3 text-sm [overflow-wrap:anywhere] sm:px-4">
      <div className="min-w-0">
        {item.title?.trim() && <p className="font-medium">{item.title}</p>}
        <p className="text-xs text-muted-foreground">{item.key}</p>
      </div>
      <dl className="flex min-w-0 flex-wrap gap-x-5 gap-y-2">
        {snapshotFields(item).map(({ label, value }) => <div key={label} className="min-w-0">
          <dt className="text-xs text-muted-foreground">{label}</dt>
          <dd className="mt-0.5 tabular-nums">{value}</dd>
        </div>)}
      </dl>
      {extra?.(item.key)}
    </li>)}
  </ul>;
}

function Timestamp({ value }: { value: string }) {
  return <time dateTime={value} className="tabular-nums">{formatDate(value)}</time>;
}

export function MarketReadPanel({ scopeHelp }: { scopeHelp: string }) {
  const [panel, setPanel] = useState<Panel>({ kind: 'loading' });
  const [refreshing, setRefreshing] = useState(false);
  const [clock, setClock] = useState(0);
  const active = useRef<AbortController | null>(null);

  const request = useCallback(async (expectedOwner?: string) => {
    if (active.current && expectedOwner) return;
    active.current?.abort();
    const controller = new AbortController();
    const { signal } = controller;
    active.current = controller;
    const options = { signal, cache: 'no-store', noCache: true, noAuthRedirect: true, redirect: 'error' } as const;
    setRefreshing(Boolean(expectedOwner));
    if (!expectedOwner) setPanel({ kind: 'loading' });
    const fail = (message: string) => { if (!signal.aborted) setPanel({ kind: 'error', message }); };
    const checkOwner = () => loadDashboardSession({ ...options, timeoutMs: 10_000 }).then(ownAccount);
    try {
      const owner = await checkOwner();
      if (signal.aborted) return;
      if (!owner) {
        fail('请使用 ERP 主账号登录，或稍后重新检查会话。');
        return;
      }
      if (expectedOwner && expectedOwner !== owner) {
        fail('ERP 账号已切换，请重新查看快照。');
        return;
      }
      const response = await apiFetch<unknown>(path, {
        ...options, method: expectedOwner ? 'POST' : 'GET', timeoutMs: 60_000,
        headers: { 'x-catalog-owner-id': owner },
      });
      if (signal.aborted) return;
      const data = response.code === 1 ? readView(response.data) : null;
      if (!data) {
        fail('本机只读连接未启用或暂时不可用。');
        return;
      }
      const receivedAt = Date.now();
      if (await checkOwner() !== owner) {
        fail('当前 ERP 会话失效或账号已切换，请重新查看快照。');
        return;
      }
      if (signal.aborted) return;
      setClock(receivedAt);
      setPanel({ kind: 'ready', reading: { owner, view: data, canReadAt: receivedAt + data.retryAfter * 1000 } });
    } catch {
      fail('暂时无法读取只读同步状态，请稍后重试。');
    } finally {
      if (active.current === controller) { active.current = null; setRefreshing(false); }
    }
  }, []);

  useEffect(() => {
    const reload = () => { if (document.visibilityState !== 'hidden') void request(); };
    const clear = () => {
      active.current?.abort();
      active.current = null;
      setPanel({ kind: 'loading' });
      setRefreshing(false);
    };
    const visibilityChanged = () => {
      if (document.visibilityState === 'hidden') clear();
      else reload();
    };
    reload();
    document.addEventListener('visibilitychange', visibilityChanged);
    window.addEventListener('focus', reload);
    window.addEventListener('pagehide', clear);
    window.addEventListener('pageshow', reload);
    return () => {
      document.removeEventListener('visibilitychange', visibilityChanged);
      window.removeEventListener('focus', reload);
      window.removeEventListener('pagehide', clear);
      window.removeEventListener('pageshow', reload);
      active.current?.abort();
      active.current = null;
    };
  }, [request]);

  const reading = panel.kind === 'ready' ? panel.reading : null;
  const unlock = reading?.canReadAt ?? 0;
  const cooldown = Math.max(0, Math.ceil((unlock - clock) / 1000));
  useEffect(() => {
    if (!cooldown) return;
    const timer = window.setTimeout(() => setClock(Date.now()), Math.min(15, cooldown) * 1000);
    return () => window.clearTimeout(timer);
  }, [clock, cooldown]);

  const result = reading?.view;
  const snapshot = result?.lastRead;
  const latest = result?.runs[0];
  const partial = snapshot ? hasPartialCoverage(snapshot) : false;
  return <div className="min-w-0 space-y-4">
    <Card className="min-w-0 space-y-4 p-4 sm:p-6">
      <header className="flex min-w-0 flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1.5">
          <p className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
            <ShieldCheck className="h-3.5 w-3.5 text-primary" aria-hidden="true" />本机配置
          </p>
          <h2 className="text-xl font-semibold tracking-tight">只读同步</h2>
          <p className="max-w-2xl text-sm leading-6 text-muted-foreground">{scopeHelp}读取结果单独保留，可用于人工核对。不会修改平台商品、库存或价格。</p>
        </div>
        {reading && <div className="flex min-w-0 flex-wrap gap-2">
          <Button type="button" onClick={() => void request(reading.owner)} disabled={refreshing || cooldown > 0}>
            <RefreshCw className="h-4 w-4" aria-hidden="true" />{refreshing ? '读取中…' : '立即读取'}
          </Button>
          <Button type="button" variant="outline" onClick={() => void request()} disabled={refreshing}>查看最新快照</Button>
        </div>}
      </header>
      {panel.kind === 'loading' && <p role="status" className="text-sm text-muted-foreground">正在检查本机连接和快照…</p>}
      {panel.kind === 'error' && <div className="space-y-3 rounded-md border bg-muted/30 p-3">
        <p role="alert" className="text-sm font-medium">{panel.message}</p>
        <p className="text-sm leading-6 text-muted-foreground">此功能默认关闭。请在本机服务端设置读取范围和凭据。页面不接收凭据。</p>
        <Button type="button" variant="outline" size="sm" onClick={() => void request()}>重新检查</Button>
      </div>}
      {result && <div className="grid min-w-0 grid-cols-1 gap-x-6 gap-y-3 border-t pt-4 sm:grid-cols-2 lg:grid-cols-3">
        <div className="min-w-0"><p className="text-xs text-muted-foreground">读取范围</p>
          <p className="mt-1 text-sm font-medium [overflow-wrap:anywhere]">{result.scope}</p></div>
        <div><p className="text-xs text-muted-foreground">同步方式</p>
          <p className="mt-1 text-sm font-medium">{result.automatic ? '定期读取已启用' : '手动读取'}</p>
          <p className="text-xs leading-5 text-muted-foreground">两次读取至少间隔 {result.intervalMinutes} 分钟</p></div>
        <div><p className="text-xs text-muted-foreground">下次可手动读取</p>
          <p className="mt-1 text-sm font-medium tabular-nums">{refreshing ? '正在读取' : cooldown > 0 ? '约 ' + Math.ceil(cooldown / 60) + ' 分钟后' : '现在'}</p></div>
      </div>}
    </Card>
    {result && <div className="grid min-w-0 items-start gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
      <Card className="min-w-0 space-y-4 p-4 sm:p-6">
        <header className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="flex items-center gap-2 font-semibold"><Archive className="h-4 w-4 text-primary" aria-hidden="true" />最近快照</h3>
            {snapshot && <Badge variant={partial ? 'warning' : 'success'}>{partial ? '部分读取' : '本范围读取完成'}</Badge>}
          </div>
          {snapshot && <p className="text-xs text-muted-foreground"><Timestamp value={snapshot.at} /> · {snapshot.rows.length} 条记录</p>}
        </header>
        {snapshot ? <>
          {partial && <p className="rounded-md bg-muted p-3 text-sm leading-6 text-muted-foreground">有记录未返回，或结果超过本次读取范围。空值不能按零库存处理。</p>}
          {latest && latest.at !== snapshot.at && latest.status !== 'success' && latest.status !== 'partial'
            && <p className="rounded-md bg-muted p-3 text-sm leading-6 text-muted-foreground">最新一次读取未成功，仍显示此前的快照。</p>}
          <SnapshotItems snapshot={snapshot} />
        </> : <p className="text-sm leading-6 text-muted-foreground">这个配置尚无可展示的快照。可在限频间隔允许时尝试立即读取。</p>}
        {result.lastComplete && !hasPartialCoverage(result.lastComplete) && result.lastComplete.at !== snapshot?.at &&
          <details className="min-w-0 rounded-md border p-3" key={result.lastComplete.at}>
            <summary className="cursor-pointer rounded text-sm font-medium focus-visible:ring-2 focus-visible:ring-ring">查看上次完整快照</summary>
            <p className="my-3 text-xs text-muted-foreground"><Timestamp value={result.lastComplete.at} /> · 本配置范围内 {result.lastComplete.rows.length} 条记录</p>
            <SnapshotItems snapshot={result.lastComplete} />
          </details>}
      </Card>
      <Card className="min-w-0 space-y-3 p-4 sm:p-6">
        <h3 className="flex items-center gap-2 font-semibold"><History className="h-4 w-4 text-primary" aria-hidden="true" />近期读取记录</h3>
        <p className="text-xs leading-5 text-muted-foreground">最多显示最近 10 次尝试。时间按本机时区显示。</p>
        {result.runs.length
          ? <ol aria-label="近期读取记录" className="divide-y">
            {result.runs.map((run, index) => <li key={run.at + ':' + index} className="flex min-w-0 flex-wrap items-center justify-between gap-2 py-2.5 text-sm">
              <span>{runLabel(run.status)}</span>
              <span className="text-xs text-muted-foreground"><Timestamp value={run.at} /></span>
            </li>)}
          </ol>
          : <p className="text-sm text-muted-foreground">暂无读取记录。</p>}
      </Card>
    </div>}
  </div>;
}
