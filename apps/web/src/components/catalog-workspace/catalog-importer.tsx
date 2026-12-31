
'use client';

import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Import, Search } from 'lucide-react';
import type { CatalogPage, CatalogProduct, CatalogSourceItem, CatalogSourceShop } from 'shared/catalog-workspace';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { api } from '@/lib/api';
import { Field, selectInput } from './fields';

export function CatalogImporter({ imported }: { imported: (value: CatalogProduct, message: string) => void }) {
  const [source, setSource] = useState<'capture' | 'shop'>('capture');
  const [shops, setShops] = useState<CatalogSourceShop[]>([]);
  const [shopId, setShopId] = useState('');
  const [typed, setTyped] = useState('');
  const [search, setSearch] = useState('');
  const [reload, setReload] = useState(0);
  const [history, setHistory] = useState<string[]>([]);
  const [rows, setRows] = useState<CatalogPage<CatalogSourceItem> | null>(null);
  const [error, setError] = useState('');
  const [shopError, setShopError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [importing, setImporting] = useState('');
  const request = useRef<AbortController | null>(null);
  const cursor = history.at(-1) ?? '';

  useEffect(() => {
    if (source !== 'shop') return;
    const controller = new AbortController();
    setShopError(false);
    void api.get<CatalogSourceShop[]>('/api/catalog-workspace/source-shops', { signal: controller.signal, noCache: true })
      .then(res => { if (!controller.signal.aborted) {
        if (res.code === 1 && res.data) setShops(res.data);
        else setShopError(true);
      } })
      .catch(() => { if (!controller.signal.aborted) setShopError(true); });
    return () => controller.abort();
  }, [source, reload]);

  useEffect(() => {
    setError(''); setRows(null);
    if (source === 'shop' && !shopId) { setBusy(false); return; }
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    const params = new URLSearchParams({ source });
    if (source === 'shop') params.set('shopId', shopId);
    if (search) params.set('search', search);
    if (cursor) params.set('after', cursor);
    void api.get<CatalogPage<CatalogSourceItem>>('/api/catalog-workspace/sources?' + params, { signal: controller.signal, noCache: true })
      .then(res => {
        if (controller.signal.aborted) return;
        if (res.code === 1 && res.data) setRows(res.data);
        else setError(res.msg || '暂时无法读取来源商品');
      }).catch(() => { if (!controller.signal.aborted) setError('暂时无法读取来源商品'); })
      .finally(() => { if (!controller.signal.aborted) setBusy(false); });
    return () => controller.abort();
  }, [source, shopId, search, cursor, reload]);
  const reset = () => { request.current?.abort(); setRows(null); setHistory([]); setTyped(''); setSearch(''); setError(''); };

  async function importRow(item: CatalogSourceItem) {
    if (importing) return;
    setImporting(item.id); setError('');
    try {
      const res = await api.post<CatalogProduct>('/api/catalog-workspace/imports',
        source === 'shop' ? { kind: source, id: item.id, shopId } : { kind: source, id: item.id }, { timeoutMs: 15_000 });
      if (res.code === 1 && res.data) imported(res.data, res.msg || '已导入商品库');
      else setError(res.msg || '导入失败');
    } catch { setError('暂未确认导入。可刷新商品库后重试，同一来源不会覆盖已有资料。'); }
    finally { setImporting(''); }
  }

  return <Card className="min-w-0 space-y-4 p-4 sm:p-6">
    <div>
      <h2 className="font-semibold">导入已有资料</h2>
      <p className="mt-1 text-sm text-muted-foreground">从自己的采集与供货台账或已同步店铺创建商品。原资料和已经导入过的商品会保留。</p>
    </div>
    <div className="grid gap-3 sm:grid-cols-2">
      <Field title="资料来源">
        <select className={selectInput} value={source} disabled={Boolean(importing)} onChange={e => {
          reset(); setShopId(''); setSource(e.target.value === 'shop' ? 'shop' : 'capture');
        }}>
          <option value="capture">采集与供货台账</option><option value="shop">已同步的店铺商品</option>
        </select>
      </Field>
      {source === 'shop' && <Field title="来源店铺">
        <select className={selectInput} value={shopId} disabled={Boolean(importing) || !shops.length} onChange={e => { reset(); setShopId(e.target.value); }}>
          <option value="">{shops.length ? '选择店铺' : '没有可用店铺'}</option>
          {shops.map(shop => <option key={shop.id} value={shop.id}>{shop.platform} · {shop.name}</option>)}
        </select>
      </Field>}
    </div>
    {shopError && <div role="alert" className="flex flex-wrap items-center gap-2 text-sm text-destructive">
      店铺列表暂不可用<Button size="sm" variant="outline" onClick={() => setReload(v => v + 1)}>重试</Button>
    </div>}
    {(source === 'capture' || shopId) && <form className="flex flex-wrap gap-2" onSubmit={e => {
      e.preventDefault(); request.current?.abort(); setRows(null); setHistory([]); setSearch(typed.trim()); setReload(v => v + 1);
    }}>
      <Input aria-label="搜索来源商品" className="w-full sm:max-w-xs" placeholder="名称或来源货号" maxLength={120} value={typed}
        disabled={Boolean(importing)} onChange={e => setTyped(e.target.value)} />
      <Button size="sm" type="submit" variant="outline" disabled={Boolean(importing)}><Search className="h-4 w-4" />查询</Button>
    </form>}
    {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
    {busy && <p role="status" className="text-sm text-muted-foreground">读取来源资料…</p>}
    {rows?.rows.length === 0 && <p className="text-sm text-muted-foreground">没有可导入的匹配商品。</p>}
    {rows && rows.rows.length > 0 && <ul className="divide-y rounded-lg border">
      {rows.rows.map(item => <li key={item.id} className="grid min-w-0 gap-3 p-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
        <div className="min-w-0 [overflow-wrap:anywhere]"><div className="text-sm font-medium">{item.title || '来源标题缺失'}</div>
          <div className="mt-1 text-xs text-muted-foreground">{[item.label, item.sku].filter(Boolean).join(' · ')}</div></div>
        <Button variant="outline" className="w-fit" size="sm" aria-label={'导入 ' + item.title} disabled={Boolean(importing) || !item.title} onClick={() => void importRow(item)}>
          <Import className="h-4 w-4" />{importing === item.id ? '导入中…' : '导入商品库'}
        </Button>
      </li>)}
    </ul>}
    {rows && (history.length > 0 || rows.next) && <div className="flex gap-2">
      <Button size="sm" variant="outline" disabled={!history.length || Boolean(importing)} onClick={() => { setRows(null); setHistory(h => h.slice(0, -1)); }}>
        <ArrowLeft className="h-4 w-4" />上一页
      </Button>
      <Button size="sm" variant="outline" disabled={!rows.next || Boolean(importing)} onClick={() => { setRows(null); setHistory(h => [...h, rows.next!]); }}>
        下一页 <ArrowRight className="h-4 w-4" />
      </Button>
    </div>}
  </Card>;
}
