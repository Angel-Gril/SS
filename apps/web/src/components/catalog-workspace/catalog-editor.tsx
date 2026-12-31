
'use client';

import { useRef, useState } from 'react';
import { Check, Save } from 'lucide-react';
import { catalogItemInput, emptyPackage, type CatalogItemInput, type CatalogProduct } from 'shared/catalog-workspace';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card } from '@/components/ui/card';
import { api } from '@/lib/api';
import { Field, MeasureFields, textArea } from './fields';
import { CatalogVariantEditor } from './catalog-variant-editor';

export function CatalogEditor({ product, saved, cancel }: {
  product: CatalogProduct | null; saved: (value: CatalogProduct) => void; cancel: () => void;
}) {
  const [draft, setDraft] = useState<CatalogItemInput>({
    title: product?.title ?? '', brand: product?.brand ?? '', internalSku: product?.internalSku ?? '',
    description: product?.description ?? '', packaging: product?.packaging ?? emptyPackage,
    variants: product?.variants ?? [],
  });
  const [images, setImages] = useState((product?.images ?? []).join('\n'));
  const operation = useRef<{ id: string; content: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const change = (patch: Partial<CatalogItemInput>) => { setDraft(row => ({ ...row, ...patch })); setError(''); };
  async function submit() {
    const checked = catalogItemInput.safeParse({ ...draft, images: images.split(/\r?\n/u).map(url => url.trim()).filter(Boolean) });
    if (!checked.success) { setError('请核对商品名称、包装、图片地址和规格。内部 SKU、规格键及同一规格的属性名称不能重复。'); return; }
    setBusy(true); setError('');
    try {
      const path = '/api/catalog-workspace';
      const content = JSON.stringify(checked.data);
      if (!operation.current || content !== operation.current.content) operation.current = { id: crypto.randomUUID(), content };
      const res = product
        ? await api.put<CatalogProduct>(path + '/' + product.id, { ...checked.data, revision: product.revision }, { timeoutMs: 15_000 })
        : await api.post<CatalogProduct>(path, checked.data, {
          timeoutMs: 15_000, redirect: 'error', headers: { 'x-catalog-request-id': operation.current.id },
        });
      if (res.code === 1 && res.data) saved(res.data);
      else setError(res.msg || '保存失败，请重试');
    } catch { setError('没有收到保存结果，请先刷新商品库核对版本。'); }
    finally { setBusy(false); }
  }
  return <Card className="min-w-0 space-y-4 p-4 sm:p-6">
    <div>
      <h2 className="font-semibold">{product ? '编辑商品资料' : '手工建档'}</h2>
      <p className="mt-1 text-sm text-muted-foreground">各平台可复用这些商品事实。售价、可售量和平台货号在对应工作区管理。</p>
    </div>
    <form className="space-y-4" onSubmit={e => { e.preventDefault(); if (!busy) void submit(); }}>
      <fieldset disabled={busy} className="min-w-0 space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field title="商品名称" className="sm:col-span-2"><Input required maxLength={500} value={draft.title} onChange={e => change({ title: e.target.value })} /></Field>
          <Field title="内部 SKU"><Input maxLength={120} value={draft.internalSku} onChange={e => change({ internalSku: e.target.value })} /></Field>
          <Field title="品牌"><Input maxLength={200} value={draft.brand} onChange={e => change({ brand: e.target.value })} /></Field>
        </div>
        <Field title="商品事实与描述" help="记录真实材质、用途、净含量等。各语言销售文案在刊登草稿中编辑。">
          <textarea className={textArea} maxLength={5000} value={draft.description} onChange={e => change({ description: e.target.value })} />
        </Field>
        <div>
          <div className="mb-2 text-sm font-medium">共用包裹实测值 <span className="font-normal text-muted-foreground">· 可留空</span></div>
          <MeasureFields value={draft.packaging ?? emptyPackage} change={value => change({ packaging: value })} />
        </div>
        <Field title="商品图片候选" help="每行一个公开 HTTPS 图片地址，支持 JPG、PNG、WebP，最多 16 张。请勿粘贴签名或带凭据的链接。">
          <textarea className={textArea} value={images} onChange={e => { setError(''); setImages(e.target.value); }} dir="ltr" maxLength={32784} />
        </Field>
        {product?.hints.category.length ? <p className="text-xs text-muted-foreground">来源类目参考 · {product.hints.category.join(' / ')}</p> : null}
        <CatalogVariantEditor variants={draft.variants ?? []} change={variants => change({ variants })} importedCount={product?.hints.variants}/>
      </fieldset>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" disabled={busy || !draft.title.trim()}><Save className="h-4 w-4" />{busy ? '保存中…' : '保存商品'}</Button>
        <Button type="button" variant="ghost" disabled={busy} onClick={cancel}><Check className="h-4 w-4" />返回商品库</Button>
      </div>
    </form>
  </Card>;
}
