'use client';

import Link from 'next/link';
import { Suspense, useEffect, useState } from 'react';
import type { CatalogProduct } from 'shared/catalog-workspace';
import { CatalogPicker } from '@/components/catalog-workspace/catalog-picker';
import { useCatalogListingHandoff } from '@/components/catalog-workspace/use-listing-handoff';
import { Field, selectInput } from '@/components/catalog-workspace/fields';
import { YandexLibraryDraftEditor, type YandexLibraryShop } from '@/components/yandex/catalog-library-preview';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { api } from '@/lib/api';

type ListedShop = YandexLibraryShop & { platform: string };

function YandexListings() {
  const handoff = useCatalogListingHandoff();
  const [shops, setShops] = useState<YandexLibraryShop[] | null>(null);
  const [shopId, setShopId] = useState('');
  const [choice, setChoice] = useState<CatalogProduct | null>(null);
  const [manual, setManual] = useState(false);
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const owner = handoff.kind === 'ready' ? handoff.owner : undefined;
  useEffect(() => {
    const controller = new AbortController();
    setShops(null); setFailed(false); setShopId('');
    void api.get<ListedShop[]>('/api/shops', { signal: controller.signal, cache: 'no-store', noCache: true, timeoutMs: 10_000 })
      .then(response => {
        if (controller.signal.aborted) return;
        if (response.code === 1 && Array.isArray(response.data)) {
          setShops(response.data.filter(shop => shop.platform === 'YANDEX' && shop.status === 'ACTIVE'));
        } else setFailed(true);
      }).catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [owner, retry]);
  const shop = shops?.find(row => row.id === shopId);
  const linked = manual ? null : handoff.kind === 'ready' ? handoff.product : null;
  const product = linked ?? choice;
  const verifying = Boolean(linked && handoff.kind === 'ready' && handoff.verifying);

  return <div className="min-w-0 space-y-4">
    <Card className="min-w-0 space-y-3 p-4 sm:p-6">
      <h2 className="font-semibold">Yandex 刊登预检</h2>
      <p className="text-sm leading-6 text-muted-foreground">从 ERP 商品库准备俄语目录。选定店铺、实际规格及官方末级类目后检查。此页不发送商品、价格或库存。</p>
      <Field title="目标 Yandex 店铺">
        <select aria-label="目标 Yandex 店铺" className={selectInput + ' max-w-md'} value={shopId} disabled={!shops?.length}
          onChange={event => { setShopId(event.target.value); }}>
          <option value="">{shops?.length ? '请选择店铺' : '暂无可用店铺'}</option>
          {shops?.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select>
      </Field>
      {failed ? <p role="alert" className="flex flex-wrap items-center gap-2 text-sm">无法读取店铺。
        <Button variant="outline" size="sm" onClick={() => setRetry(n => n + 1)}>重试</Button>
      </p> : !shops ? <p role="status" className="text-sm text-muted-foreground">正在读取已授权店铺…</p>
        : !shops.length && <Button size="sm" variant="outline" asChild><Link href="/yandex/shops">连接 Yandex 店铺</Link></Button>}
      {!manual && handoff.kind === 'loading' && <p role="status" className="text-sm">正在核对商品库版本…</p>}
      {!manual && (handoff.kind === 'invalid' || handoff.kind === 'unavailable') &&
        <p role="status" className="text-sm">商品链接已过期或当前账号无法访问。可以从商品库重新选择。</p>}
      {linked && !shop && !verifying && <p className="text-sm [overflow-wrap:anywhere]">已带入 {linked.title} · v{linked.revision}。请选择目标店铺。</p>}
    </Card>
    {verifying && shop && <p role="status" className="text-sm text-muted-foreground">正在复核账号与版本，暂时隐藏资料。</p>}
    {shop && <Card hidden={verifying} inert={verifying ? true : undefined} className="min-w-0 space-y-3 p-4 sm:p-6">
      {product ? <YandexLibraryDraftEditor key={shop.id + ':' + product.id + ':' + product.revision} shop={shop} product={product}
        ownerId={linked ? owner : undefined} back={() => { setChoice(null); setManual(true); }}/>
        : <><h3 className="font-semibold">从商品库选择资料</h3><CatalogPicker label="选择资料" choose={item => { setManual(true); setChoice(item); }}/></>}
    </Card>}
  </div>;
}

export default function Page() {
  return <Suspense fallback={<p role="status">正在读取刊登预检…</p>}><YandexListings /></Suspense>;
}
