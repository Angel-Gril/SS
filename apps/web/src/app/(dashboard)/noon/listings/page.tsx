
'use client';

import Link from 'next/link';
import { Suspense, useEffect, useState } from 'react';
import { ArrowRight, ExternalLink, Plus } from 'lucide-react';
import type { CatalogPage, CatalogProduct } from 'shared/catalog-workspace';
import type { NoonStatus } from 'shared/noon';
import { noonMarkets, type CreateNoonListingBatch, type NoonListingBatchResult, type NoonListingBatchReceipt, type NoonListingRecord, type NoonListingSummary, type NoonMarket } from 'shared/noon-listing';
import { Field, selectInput } from '@/components/catalog-workspace/fields';
import { useCatalogListingHandoff } from '@/components/catalog-workspace/use-listing-handoff';
import { CatalogPicker } from '@/components/catalog-workspace/catalog-picker';
import { NoonOfferEditor } from '@/components/noon/noon-offer-editor';
import { NoonDraftPreflight } from '@/components/noon/draft-preflight';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { api } from '@/lib/api';
import { formatDate } from '@/lib/utils';

const base = '/api/noon/listings';
function NoonListingsContent() {
  const handoff = useCatalogListingHandoff();
  const [drafts, setDrafts] = useState<CatalogPage<NoonListingSummary> | null>(null);
  const [mode, setMode] = useState<NoonStatus['mode']>('off');
  const [reload, setReload] = useState(0);
  const [history, setHistory] = useState<string[]>([]);
  const [typed, setTyped] = useState('');
  const [search, setSearch] = useState('');
  const [market, setMarket] = useState<NoonMarket>('ae');
  const [editor, setEditor] = useState<NoonListingRecord | null>(null);
  const [handoffDismissed, setHandoffDismissed] = useState(false);
  const [creating, setCreating] = useState<'' | 'single' | 'batch'>('');
  const [batch, setBatch] = useState<CatalogProduct[]>([]);
  const [businessModel, setBusinessModel] = useState<CreateNoonListingBatch['businessModel']>('domestic');
  const [retry, setRetry] = useState<CreateNoonListingBatch | null>(null);
  const [notice, setNotice] = useState('');
  const [legacy, setLegacy] = useState(false);
  const [receiptsOpen, setReceiptsOpen] = useState(false);
  const [receipts, setReceipts] = useState<NoonListingBatchReceipt[] | null>(null);
  const [receiptsError, setReceiptsError] = useState(false);
  const [receiptAttempt, setReceiptAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const cursor = history.at(-1) ?? '';
  useEffect(() => {
    const controller = new AbortController();
    void api.get<NoonStatus>('/api/noon/status', { signal: controller.signal, noCache: true })
      .then(res => { if (!controller.signal.aborted && res.code === 1 && res.data) setMode(res.data.mode); })
      .catch(() => {});
    return () => controller.abort();
  }, []);
  useEffect(() => {
    if (editor || creating) return;
    const controller = new AbortController();
    const params = new URLSearchParams();
    if (cursor) params.set('after', cursor);
    if (search) params.set('search', search);
    setDrafts(null); setError('');
    void api.get<CatalogPage<NoonListingSummary>>(base + (params.size ? '?' + params : ''), { noCache: true, signal: controller.signal })
      .then(res => { if (!controller.signal.aborted) {
        if (res.code === 1 && res.data) setDrafts(res.data);
        else setError(res.msg || '无法读取刊登草稿');
      } }).catch(() => { if (!controller.signal.aborted) setError('无法读取刊登草稿'); });
    return () => controller.abort();
  }, [reload, cursor, search, editor, creating]);

  useEffect(() => {
    if (!receiptsOpen || creating || editor) return;
    const controller = new AbortController();
    setReceipts(null);
    setReceiptsError(false);
    void api.get<NoonListingBatchReceipt[]>(base + '/batch', { signal: controller.signal, noCache: true })
      .then(res => {
        if (controller.signal.aborted) return;
        if (res.code === 1 && Array.isArray(res.data)) setReceipts(res.data);
        else setReceiptsError(true);
      }).catch(() => { if (!controller.signal.aborted) setReceiptsError(true); });
    return () => controller.abort();
  }, [receiptsOpen, creating, editor, reload, receiptAttempt]);

  async function create(product: CatalogProduct, expectedOwner?: string) {
    if (busy) return;
    setBusy(true); setError('');
    try {
      const res = await api.post<NoonListingRecord>(base, { productId: product.id, sourceRevision: product.revision, market }, {
        timeoutMs: 15_000, redirect: 'error', ...(expectedOwner ? { headers: { 'x-catalog-owner-id': expectedOwner } } : {}),
      });
      if (res.code === 1 && res.data) { setEditor(res.data); if (expectedOwner) setHandoffDismissed(true); }
      else setError(res.msg || '无法创建草稿');
    } catch { setError('未收到创建结果，请在草稿列表核对后再试。'); }
    finally { setBusy(false); }
  }
  async function createBatch() {
    if (busy || !batch.length) return;
    let payload = retry;
    if (!payload) {
      if (!globalThis.crypto.randomUUID) { setError('请通过 HTTPS 或本机浏览器打开工作区'); return; }
      payload = {
        operationId: globalThis.crypto.randomUUID(),
        market, businessModel,
        items: batch.map(product => ({ productId: product.id, sourceRevision: product.revision })),
      };
      setRetry(payload);
    }
    setBusy(true); setError('');
    try {
      const res = await api.post<NoonListingBatchResult>(base + '/batch', payload, { timeoutMs: 15_000 });
      if (res.code === 1 && res.data) {
        setNotice((res.data.created ? '已创建 ' : '已找回同批 ') + res.data.rows.length + ' 份刊登草稿。');
        setRetry(null); setBatch([]); setCreating(''); setHistory([]); setSearch(''); setTyped(''); setReload(v => v + 1);
      } else {
        setError(res.msg || '暂未确认批量建档结果');
        if (res.msg?.includes('商品资料已更新') || res.msg?.includes('商品不可用')) { setRetry(null); setBatch([]); }
      }
    } catch { setError('未收到批次回执。可以用同一批次重试，请勿另建重复批次。'); }
    finally { setBusy(false); }
  }
  function toggle(product: CatalogProduct) {
    if (busy || retry) return;
    if (!batch.some(row => row.id === product.id) && batch.length === 20) { setError('每批最多 20 件'); return; }
    setError('');
    setBatch(rows => rows.some(row => row.id === product.id) ? rows.filter(row => row.id !== product.id) : [...rows, product]);
  }
  async function open(id: string) {
    if (busy) return;
    setBusy(true); setError('');
    try {
      const res = await api.get<NoonListingRecord>(base + '/' + id, { noCache: true, timeoutMs: 15_000 });
      if (res.code === 1 && res.data) setEditor(res.data);
      else setError(res.msg || '无法打开草稿');
    } catch { setError('无法读取草稿'); }
    finally { setBusy(false); }
  }
  if (editor) return <NoonOfferEditor key={editor.id} initial={editor} mode={mode}
    back={() => { setEditor(null); setCreating(''); }} />;
  const resume = handoffDismissed || creating ? null : handoff;
  return <div className="min-w-0 space-y-4">
    {(resume?.kind === 'loading' || (resume?.kind === 'ready' && resume.verifying)) && <p role="status" className="rounded-md border bg-card p-3 text-sm">正在核对从商品库带入的版本…</p>}
    {(resume?.kind === 'invalid' || resume?.kind === 'unavailable') &&
      <p role="status" className="rounded-md border bg-card p-3 text-sm">商品链接已过期或当前账号无法访问。可以从商品库重新选择。</p>}
    {resume?.kind === 'ready' && !resume.verifying && <Card className="min-w-0 space-y-3 p-4 sm:p-6">
      <div>
        <h2 className="font-semibold">从商品库带入</h2>
        <p className="mt-1 text-sm [overflow-wrap:anywhere]">{resume.product.title} · v{resume.product.revision}</p>
        <p className="mt-1 text-xs text-muted-foreground">选择站点后创建 ERP 草稿。打开链接没有向 Noon 发送资料。</p>
      </div>
      <Field title="带入商品的目标站点"><select aria-label="带入商品的目标站点" className={selectInput + ' max-w-xs'} value={market} disabled={busy}
        onChange={event => setMarket(event.target.value as NoonMarket)}>
        {Object.entries(noonMarkets).map(([key, meta]) => <option key={key} value={key}>{meta.label} · {meta.currency}</option>)}
      </select></Field>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" disabled={busy} onClick={() => void create(resume.product, resume.owner)}>创建此商品的 Noon 草稿</Button>
        <Button size="sm" variant="outline" disabled={busy} onClick={() => setHandoffDismissed(true)}>返回普通草稿列表</Button>
      </div>
    </Card>}
    <Card className="min-w-0 space-y-4 p-4 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div><h2 className="font-semibold">{creating === 'batch' ? '从商品库批量建草稿' : creating ? '从商品库建草稿' : '刊登草稿'}</h2>
          <p className="mt-1 text-sm text-muted-foreground">同一商品可面向不同站点准备内容、类目、变体和库存方案。预检无需发布权限。</p></div>

        {creating ? <Button variant="outline" size="sm" disabled={busy} onClick={() => {
          if (retry && !window.confirm('批次结果可能待确认。请返回列表核对，再决定是否新建。')) return;
          setCreating(''); setBatch([]); setRetry(null); setError('');
        }}>返回列表</Button> : <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" disabled={busy} onClick={() => { setCreating('batch'); setError(''); setNotice(''); }}><Plus className="h-4 w-4" />批量建草稿</Button>
          <Button size="sm" disabled={busy} onClick={() => { setCreating('single'); setError(''); setNotice(''); }}><Plus className="h-4 w-4" />新建刊登草稿</Button>
        </div>}
      </div>
      {notice && <p role="status" className="rounded-md bg-accent px-3 py-2 text-sm text-accent-foreground">{notice}</p>}
      {error && <div className="flex flex-wrap items-center gap-2 text-sm text-destructive" role="alert">{error}
        {!creating && <Button variant="outline" size="sm" onClick={() => setReload(v => v + 1)}>重试</Button>}</div>}
      {creating ? <>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field title="目标站点"><select className={selectInput} disabled={busy || Boolean(retry)} value={market} onChange={e => setMarket(e.target.value as NoonMarket)}>
            {Object.entries(noonMarkets).map(([key, meta]) => <option key={key} value={key}>{meta.label} · {meta.currency}</option>)}
          </select></Field>
          {creating === 'batch' && <Field title="目标模式"><select className={selectInput} disabled={busy || Boolean(retry)} value={businessModel}
            onChange={e => setBusinessModel(e.target.value === 'global' ? 'global' : 'domestic')}>
            <option value="domestic">本地销售</option><option value="global">Global 跨境</option>
          </select></Field>}
        </div>
        {creating === 'batch' && <div className="space-y-2 rounded-lg border bg-muted/30 p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p aria-live="polite" className="text-sm">已选 {batch.length} / 20 件。可跨页选择。</p>
            <Button size="sm" disabled={!batch.length || busy} onClick={() => void createBatch()}>{busy ? '正在保存…' : retry ? '核对原批次' : '创建本批草稿'}</Button>
          </div>
          <div className="flex flex-wrap gap-1.5">{batch.map(product => <Button key={product.id} variant="outline" size="sm" className="h-auto max-w-full whitespace-normal break-all py-1 text-left"
            disabled={busy || Boolean(retry)} onClick={() => toggle(product)} aria-label={'移出批次 ' + product.title}>{product.title}</Button>)}</div>
        </div>}
        <CatalogPicker label={creating === 'batch' ? '选择商品' : '用于刊登'} choose={creating === 'batch' ? toggle : product => void create(product)}
          disabled={busy || Boolean(retry)} selected={creating === 'batch' ? batch.map(row => row.id) : undefined} />
        <Button variant="outline" size="sm" asChild><Link href="/product-library">管理商品库<ExternalLink className="h-3.5 w-3.5" /></Link></Button>
      </> : <>
        <form className="flex flex-wrap gap-2" onSubmit={e => { e.preventDefault(); setHistory([]); setSearch(typed.trim()); setReload(v => v + 1); }}>
          <Input aria-label="搜索刊登草稿" className="w-full sm:max-w-xs" maxLength={120} placeholder="按商品名称搜索" value={typed} onChange={e => setTyped(e.target.value)} />
          <Button type="submit" variant="outline" size="sm">搜索</Button>
        </form>
        {!drafts && !error && <p role="status" className="text-sm text-muted-foreground">读取刊登草稿…</p>}
        {drafts?.rows.length === 0 && <p className="rounded-lg border border-dashed p-5 text-sm text-muted-foreground">{search ? '未找到匹配的草稿。' : '暂无刊登草稿。可先从商品库选择资料创建。'}</p>}
        {drafts && drafts.rows.length > 0 && <ul className="divide-y rounded-lg border">
          {drafts.rows.map(item => <li key={item.id} className="grid min-w-0 gap-3 p-3 sm:grid-cols-[1fr_auto] sm:items-center">
            <div className="min-w-0 space-y-1 [overflow-wrap:anywhere]">
              <span className="text-sm font-medium">{item.productTitle}</span>
              <div className="flex flex-wrap gap-1.5"><Badge variant="secondary">{noonMarkets[item.market].label}</Badge>
                <Badge variant="outline">{item.businessModel === 'global' ? 'Global' : '本地销售'}</Badge>
                {item.sourceChanged && <Badge variant="warning">来源已更新</Badge>}</div>
            </div>
            <Button variant="outline" size="sm" className="w-fit" disabled={busy} aria-label={'编辑草稿 ' + item.productTitle}
              onClick={() => void open(item.id)}>编辑草稿 <ArrowRight className="h-4 w-4" /></Button>
          </li>)}
        </ul>}
        {drafts && (history.length > 0 || drafts.next) && <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" disabled={!history.length || busy} onClick={() => setHistory(v => v.slice(0, -1))}>上一页</Button>
          <Button size="sm" variant="outline" disabled={!drafts.next || busy} onClick={() => setHistory(v => [...v, drafts.next!])}>下一页</Button>
        </div>}
      </>}
    </Card>
    {!creating && <Card className="space-y-3 p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="font-semibold">草稿批次记录</h2>
          <p className="mt-1 text-sm text-muted-foreground">没有收到保存结果时，从这里核对最近 10 批，不会重新创建。</p>
        </div>
        <Button size="sm" variant="outline" aria-expanded={receiptsOpen} aria-controls="noon-batch-receipts"
          onClick={() => { setReceipts(null); setReceiptsOpen(value => !value); }}>
          {receiptsOpen ? '收起批次记录' : '查看批次记录'}
        </Button>
      </div>
      {receiptsOpen && <div id="noon-batch-receipts">
        {receiptsError ? <div className="flex flex-wrap items-center gap-2">
          <p role="alert" className="text-sm text-destructive">暂时无法读取批次记录。</p>
          <Button size="sm" variant="outline" onClick={() => setReceiptAttempt(value => value + 1)}>重试读取</Button>
        </div> : !receipts ? <p className="text-sm text-muted-foreground" role="status">正在读取批次记录…</p>
          : receipts.length === 0 ? <p className="text-sm text-muted-foreground">没有带回执的草稿批次。</p>
          : <ul className="divide-y rounded-md border">
            {receipts.map(item => <li key={item.operationId} className="min-w-0 space-y-2 p-3 text-sm">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <time dateTime={item.createdAt} className="tabular-nums">{formatDate(item.createdAt)}</time>
                <Badge variant="secondary">{noonMarkets[item.market].label}</Badge>
                <Badge variant="outline">{item.businessModel === 'global' ? 'Global' : '本地销售'}</Badge>
                <Badge variant={item.availableDraftIds.length < item.expectedCount ? 'warning' : 'success'}>
                  {item.availableDraftIds.length} / {item.expectedCount} 份草稿
                </Badge>
              </div>
              {item.availableDraftIds.length < item.expectedCount && <p className="text-muted-foreground">部分原草稿不可用，请先核对来源资料。</p>}
              <div className="flex flex-wrap gap-2" aria-label="此批可打开的草稿">
                {item.availableDraftIds.map((id, index) => <Button size="sm" key={id} variant="outline" disabled={busy}
                  onClick={() => void open(id)}>打开草稿 {index + 1}</Button>)}
              </div>
            </li>)}
          </ul>}
      </div>}
    </Card>}
    {!creating && <div className="space-y-2">
      <Button variant="ghost" size="sm" aria-expanded={legacy} onClick={() => setLegacy(v => !v)}>{legacy ? '收起' : '打开'}旧版店铺批量预检</Button>
      {legacy && <NoonDraftPreflight />}
    </div>}
  </div>;
}

export default function NoonListingsPage() {
  return <Suspense fallback={<p role="status" className="text-sm text-muted-foreground">正在读取 Noon 刊登草稿…</p>}>
    <NoonListingsContent />
  </Suspense>;
}
