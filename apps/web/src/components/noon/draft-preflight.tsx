'use client';

import { useEffect, useRef, useState } from 'react';
import { ArrowRight, ChevronLeft, ChevronRight, Download, Loader2, PackageOpen, Search } from 'lucide-react';
import type { NoonDraft, NoonDraftIssue, NoonEdit } from 'shared/noon';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { SelectMenu } from '@/components/ui/select-menu';
import { api } from '@/lib/api';

type Shop = { id: string; platform: string; name: string; status: string };
type Product = { id: string; title: string; offerId: string | null };
type Page = { rows: Product[]; total: number };
const pageSize = 20;
const labels: Record<NoonDraftIssue, string> = {
  partnerSku: '卖家 SKU', duplicateSku: '批内 SKU 重复', brand: '品牌', category: 'Noon 类目',
  images: '来源图片', titleEn: '英文标题', titleAr: '阿拉伯语标题',
};

const fields = ['partnerSku', 'brand', 'category', 'titleEn', 'titleAr'] as const;
function toEdit({ sourceProductId, partnerSku, brand, category, titleEn, titleAr }: NoonDraft): NoonEdit {
  return { sourceProductId, partnerSku, brand, category, titleEn, titleAr };
}

function saveReport(drafts: NoonDraft[]) {
  const report = { kind: 'noon-local-preflight', drafts };
  const url = URL.createObjectURL(new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'noon-preflight.json';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function NoonDraftPreflight() {
  const [shops, setShops] = useState<Shop[] | null>(null);
  const [source, setSource] = useState('');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState<Page | null>(null);
  const [offset, setOffset] = useState(0);
  const [chosen, setChosen] = useState<string[]>([]);
  const [drafts, setDrafts] = useState<NoonDraft[]>([]);
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const active = useRef<AbortController | null>(null);

  function cancel() {
    active.current?.abort();
    active.current = null;
    setBusy(false);
    setError('');
  }

  async function load<T>(read: (signal: AbortSignal) => Promise<{ code: string | number; data?: T; msg: string }>, accept: (data: T) => void) {
    cancel();
    const controller = new AbortController();
    active.current = controller;
    setBusy(true);
    try {
      const result = await read(controller.signal);
      if (controller.signal.aborted) return;
      if (result.code !== 1 || !result.data) setError(result.msg || '暂时无法读取数据');
      else accept(result.data);
    } catch {
      if (!controller.signal.aborted) setError('读取失败，请检查网络后重试。');
    } finally {
      if (active.current === controller) { active.current = null; setBusy(false); }
    }
  }

  function loadShops() {
    void load(signal => api.get<Shop[]>('/api/shops', { signal, noCache: true }), rows => {
      setShops(rows.filter(s => s.platform === 'OZON' && s.status === 'ACTIVE'));
    });
  }
  useEffect(() => {
    loadShops();
    return () => active.current?.abort();
  }, []);

  function resetSelection() {
    setChosen([]);
    setDrafts([]);
    setDirty(false);
  }
  function changeSource(id: string) {
    cancel();
    setSource(id);
    setQuery('');
    setPage(null);
    resetSelection();
  }
  function list(start = 0) {
    resetSelection();
    setPage(null);
    const params = new URLSearchParams({ offset: String(start), limit: String(pageSize), statusFilter: 'current', search: query.trim() });
    void load(signal => api.get<Page>('/api/shops/' + encodeURIComponent(source) + '/products?' + params, { signal, noCache: true }),
      data => { setPage(data); setOffset(start); });
  }

  function preview() {
    const body = { sourceShopId: source, productIds: chosen, edits: drafts.map(toEdit) };
    void load(signal => api.post<{ drafts: NoonDraft[] }>('/api/noon/drafts/preview', body, { signal, timeoutMs: 20_000 }),
      data => { setDrafts(data.drafts); setDirty(false); });
  }

  function patch(id: string, key: typeof fields[number], value: string) {
    setDirty(true);
    setDrafts(rows => rows.map(row => row.sourceProductId === id ? { ...row, [key]: value } : row));
  }

  const review = drafts.length > 0;
  return <Card className="min-w-0">
    <div className="space-y-4 p-4 sm:p-6">
      <div className="space-y-1.5">
        <h2 className="font-semibold">{review ? '核对 Noon 上架资料' : '选择 Ozon 来源商品'}</h2>
        <p className="text-sm leading-6 text-muted-foreground">{review
          ? '只检查本批基础字段。类目有效性、必填属性、品牌授权和图片可用性仍需核对。编辑仅保留在当前页面。'
          : '使用 ERP 已同步的当前商品，每次最多 20 件。无需 Noon 密钥，不会发布商品或复制价格和库存。'}</p>
      </div>
      {error && <div role="alert" className="flex flex-wrap items-center gap-2 text-sm text-destructive">{error}
        {!shops && <Button variant="outline" size="sm" disabled={busy} onClick={loadShops}>重新加载</Button>}</div>}
      {!review && <form onSubmit={e => { e.preventDefault(); if (source && !busy) list(); }}
        className="grid items-end gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_auto]">
        <div className="grid min-w-0 gap-2">
          <Label>来源店铺</Label>
          <SelectMenu className="w-full" ariaLabel="来源店铺" placeholder="选择 Ozon 店铺" searchable
            options={(shops ?? []).map(s => ({ value: s.id, label: s.name }))} value={source} onChange={changeSource} disabled={!shops?.length} />
        </div>
        <div className="grid min-w-0 gap-2">
          <Label htmlFor="noon-search">查找商品</Label>
          <Input id="noon-search" className="h-9" placeholder="标题、SKU 或货号" value={query} maxLength={120} disabled={!source || busy}
            onChange={e => { setQuery(e.target.value); setPage(null); resetSelection(); }} />
        </div>
        <Button type="submit" disabled={!source || busy}><Search className="h-4 w-4" />查询商品</Button>
      </form>}
      {busy && <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />正在读取…</p>}
    </div>

    {!review && !busy && !error && (!page || !page.rows.length) && <div className="border-t px-5 py-10 text-center text-sm text-muted-foreground">
      <PackageOpen className="mx-auto mb-3 h-7 w-7" />
      {page ? '没有找到匹配的当前商品' : shops?.length === 0 ? '请先在 Ozon 店铺里连接店铺并同步商品' : '选择来源店铺并查询，查看可预检的商品'}
    </div>}
    {!review && page && page.rows.length > 0 && <>
      <div className="flex flex-wrap items-center justify-between gap-2 border-y bg-muted/40 px-4 py-2.5 text-sm sm:px-6">
        <label className="flex items-center gap-2">
          <input type="checkbox" aria-label="全选本页" checked={chosen.length === page.rows.length} disabled={busy}
            onChange={e => setChosen(e.target.checked ? page.rows.map(p => p.id) : [])} />已选 {chosen.length} / {page.rows.length}
        </label>
        <Button size="sm" disabled={!chosen.length || busy} onClick={preview}>生成预检清单 <ArrowRight className="h-4 w-4" /></Button>
      </div>
      <ul className="divide-y">
        {page.rows.map(product => <li key={product.id}>
          <label className="flex cursor-pointer items-center gap-3 px-4 py-3 text-sm hover:bg-muted/30 sm:px-6">
            <input type="checkbox" checked={chosen.includes(product.id)} disabled={busy} onChange={e =>
              setChosen(ids => e.target.checked ? [...ids, product.id] : ids.filter(id => id !== product.id))} />
            <span className="grid min-w-0 flex-1 gap-1 [overflow-wrap:anywhere] sm:grid-cols-[2fr_1fr]">
              <span>{product.title}</span><span className="font-mono text-xs text-muted-foreground sm:text-right">{product.offerId || '无货号'}</span>
            </span>
          </label>
        </li>)}
      </ul>
      <div className="flex flex-wrap items-center justify-between gap-2 border-t p-4 text-xs text-muted-foreground">
        <span>第 {offset + 1}–{offset + page.rows.length} 件，共 {page.total} 件 · 翻页清空选择</span>
        <div className="flex gap-1">
          <Button size="icon" variant="outline" aria-label="上一页" disabled={busy || offset === 0} onClick={() => list(offset - pageSize)}><ChevronLeft className="h-4 w-4" /></Button>
          <Button size="icon" variant="outline" aria-label="下一页" disabled={busy || offset + page.rows.length >= page.total} onClick={() => list(offset + pageSize)}><ChevronRight className="h-4 w-4" /></Button>
        </div>
      </div>
    </>}

    {review && <>
      <div className="flex flex-wrap items-center justify-between gap-3 border-y bg-muted/40 px-4 py-3 sm:px-6">
        <p aria-live="polite" className="text-sm">{dirty ? '已修改，请重新预检' : '本批 ' + drafts.length + ' 件，' + drafts.filter(d => d.missing.length).length + ' 件待补充'}</p>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => { setDrafts([]); setDirty(false); setError(''); }}>清空编辑并返回</Button>
          <Button size="sm" variant="outline" disabled={busy || dirty} onClick={() => saveReport(drafts)}><Download className="h-4 w-4" />导出清单</Button>
          <Button size="sm" disabled={busy} onClick={preview}>重新预检</Button>
        </div>
      </div>
      <div className="divide-y">{drafts.map(row => <fieldset disabled={busy} key={row.sourceProductId} className="min-w-0 space-y-4 p-4 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-medium [overflow-wrap:anywhere]">{row.sourceTitle}</h3>
          <span className="text-xs text-muted-foreground">Ozon 图片候选 {row.imageCount} 张</span>
        </div>
        <div className="grid gap-3 md:grid-cols-6">
          {fields.map(key => <label key={key} className={'grid min-w-0 gap-1.5 text-xs font-medium ' + (key.startsWith('title') ? 'md:col-span-3' : 'md:col-span-2')}>
            {labels[key]}
            <Input dir={key === 'titleAr' ? 'rtl' : 'auto'} value={row[key]}
              maxLength={key.startsWith('title') ? 500 : key === 'category' ? 250 : 200}
              placeholder={key === 'category' ? 'family-type-subtype' : undefined}
              onChange={e => patch(row.sourceProductId, key, e.target.value)} />
          </label>)}
        </div>
        {!dirty && <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          {row.missing.length ? <>待核对{row.missing.map(issue => <Badge variant="warning" key={issue}>{labels[issue]}</Badge>)}</> : <Badge variant="success">本地基础项齐全</Badge>}
        </div>}
      </fieldset>)}</div>
    </>}
  </Card>;
}
