'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import type { CatalogProduct } from 'shared/catalog-workspace';
import type { WildberriesPreview } from 'shared/wildberries-preview';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { api } from '@/lib/api';
import { loadDashboardSession } from '@/lib/dashboard-session';
import { currentWbOwner, prepareWbCatalogCopy } from './catalog-copy';

type CardRow = Extract<WildberriesPreview, { kind: 'cards' }>['rows'][number];

export function WbCatalogCopy({ row, owner, disabled }: { row: CardRow; owner: string; disabled: boolean }) {
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState(row.title ?? '');
  const [brand, setBrand] = useState(row.brand ?? '');
  const [includeSizes, setIncludeSizes] = useState(false);
  const [reviewed, setReviewed] = useState(false);
  const [status, setStatus] = useState<'ready' | 'saving' | 'saved' | 'unconfirmed'>('ready');
  const [error, setError] = useState('');
  const controller = useRef<AbortController | null>(null);
  const current = { title, brand, sizes: row.sizes };
  const sizesAllowed = Boolean(prepareWbCatalogCopy(current, true, true));
  const candidate = prepareWbCatalogCopy(current, true, includeSizes);
  const busy = status === 'saving';
  const done = status === 'saved' || status === 'unconfirmed';
  useEffect(() => () => controller.current?.abort(), []);
  function resetApproval() { setError(''); setReviewed(false); }
  async function save() {
    if (!candidate || !reviewed || controller.current || done || disabled) return;
    const active = new AbortController();
    controller.current = active;
    setStatus('saving'); setError('');
    let dispatched = false;
    try {
      const session = await loadDashboardSession({ noCache: true, cache: 'no-store', signal: active.signal, timeoutMs: 10_000, redirect: 'error' });
      if (active.signal.aborted) return;
      if (currentWbOwner(session) !== owner) {
        setStatus('ready'); setReviewed(false); setError('账号已变更，请重新查询商品卡。'); return;
      }
      const key = crypto.randomUUID();
      dispatched = true;
      const response = await api.post<CatalogProduct>('/api/catalog-workspace', candidate, {
        redirect: 'error', signal: active.signal, timeoutMs: 15_000, cache: 'no-store',
        headers: { 'x-catalog-owner-id': owner, 'x-catalog-request-id': key },
      });
      if (active.signal.aborted) return;
      setStatus(response.code === 1 && response.data?.origin?.type === 'manual'
        && response.data.title === candidate.title && response.data.id ? 'saved' : 'unconfirmed');
    } catch {
      if (!active.signal.aborted) {
        setStatus(dispatched ? 'unconfirmed' : 'ready');
        if (!dispatched) setError('无法确认 ERP 会话，请稍后再试。');
      }
    } finally { if (controller.current === active) controller.current = null; }
  }
  return <>
    <Button size="sm" variant="outline" disabled={disabled} onClick={() => setOpen(true)}>
      {status === 'saved' ? '已另存' : status === 'unconfirmed' ? '核对商品库' : '另存商品'}
    </Button>
    <Dialog open={open} onOpenChange={value => { if (!busy) { resetApproval(); setOpen(value); } }}>
      <DialogContent className="max-h-[90dvh] min-w-0 w-[calc(100%-2rem)] overflow-y-auto rounded-lg bg-card p-4 sm:p-6">
        <DialogHeader className="min-w-0 pr-6">
          <DialogTitle>另存到 ERP 商品库</DialogTitle>
          <DialogDescription>核对后建立手工商品。WB 编号、卖家货号、价格和库存不会复制。</DialogDescription>
        </DialogHeader>
        {done ? <>
          <p role="status" className="text-sm">{status === 'saved' ? '商品已保存，可在商品库补充其他资料。' : '暂未确认保存结果，请先核对商品库，避免重复建档。'}</p>
          <DialogFooter><Button asChild><Link href="/product-library">打开商品库</Link></Button></DialogFooter>
        </> : <>
          <fieldset className="grid min-w-0 gap-3 text-sm" disabled={busy}>
            <label className="grid min-w-0 gap-1.5">商品名称<Input value={title} maxLength={500} onChange={e => { setTitle(e.target.value); resetApproval(); }}/></label>
            <label className="grid min-w-0 gap-1.5">品牌<Input value={brand} maxLength={255} onChange={e => { setBrand(e.target.value); resetApproval(); }}/></label>
            {!!row.sizes?.length && (sizesAllowed ? <label className="flex items-start gap-2">
              <input type="checkbox" className="mt-1" checked={includeSizes} onChange={e => { setIncludeSizes(e.target.checked); resetApproval(); }}/>
              <span className="min-w-0 [overflow-wrap:anywhere]">保留尺码候选 · {row.sizes.map(s => s.techSize).join(' / ')}</span>
            </label> : <p className="text-xs leading-5 text-muted-foreground">尺码缺失、重复或超出可复制范围。请先另存商品资料，再在商品库逐个维护规格。</p>)}
            {!candidate && <p role="alert" className="text-xs text-destructive">请核对商品、品牌或尺码。请勿填写链接、联系方式或凭据。</p>}
            <label className="flex items-start gap-2"><input type="checkbox" className="mt-1" checked={reviewed} disabled={!candidate} onChange={e => setReviewed(e.target.checked)}/>
              我已核对这些资料，确认在当前 ERP 账号新建商品。</label>
          </fieldset>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <DialogFooter className="gap-2"><Button variant="outline" disabled={busy} onClick={() => { setOpen(false); resetApproval(); }}>取消</Button>
            <Button disabled={disabled || busy || !reviewed || !candidate} onClick={() => void save()}>{busy ? '保存中…' : '确认另存'}</Button>
          </DialogFooter>
        </>}
      </DialogContent>
    </Dialog>
  </>;
}
