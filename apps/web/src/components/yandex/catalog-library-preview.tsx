'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Database, Loader2 } from 'lucide-react';
import type { CatalogProduct } from 'shared/catalog-workspace';
import { yandexLibraryTarget, type YandexLibraryPreview, type YandexLibraryTarget } from 'shared/yandex-catalog-preview';
import { CatalogPicker } from '@/components/catalog-workspace/catalog-picker';
import { Field, selectInput, textArea } from '@/components/catalog-workspace/fields';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { api } from '@/lib/api';

export type YandexLibraryShop = { id: string; name: string; status: string };
type Category = { id: number; path: string[] };
type Parameter = {
  id: number; name?: string; required: boolean; type: string; multivalue: boolean; allowCustomValues: boolean;
  values?: Array<{ id: number; value: string }> | null;
  unit?: { defaultUnitId: number; units: Array<{ id: number; name?: string }> } | null;
};
type Value = YandexLibraryTarget['parameterValues'][number];
const missingLabel: Record<string, string> = {
  offerId: '卖家 SKU', vendor: '品牌', name: '俄文标题', description: '俄文描述', pictures: '图片',
  barcodes: '商品条码', marketCategoryId: '目标类目', variantKey: '商品规格', imagesReviewed: '图片复核',
  weightDimensions: '请在商品库补齐对应规格的包裹尺寸和毛重', categoryNotChecked: '待官方类目核验', leafCategory: '需要有效的末级类目',
};
function ParameterInput({ rule, selected, change }: { rule: Parameter; selected: Value[]; change: (values: Value[]) => void }) {
  const [search, setSearch] = useState('');
  const dictionary = rule.values ?? [];
  const list = dictionary.filter(item => selected.some(current => current.valueId === item.id));
  const options = list.concat(dictionary.filter(row => !list.includes(row) && row.value.toLowerCase().includes(search.toLowerCase())).slice(0, 120));
  const unit = rule.unit?.units.find(item => item.id === rule.unit?.defaultUnitId)?.name;
  const title = (rule.name ?? String(rule.id)) + (rule.required ? ' *' : '') + (unit ? '（' + unit + '）' : '');
  const custom = selected.filter(item => item.valueId == null);
  const values = selected.filter(item => item.valueId != null);
  return <div className="min-w-0 space-y-2">
    {rule.type === 'ENUM' && dictionary.length > 120 && <Input aria-label={'搜索 ' + title} maxLength={120} value={search} placeholder="输入俄语筛选官方值" onChange={e => setSearch(e.target.value)} />}
    {rule.type === 'ENUM' && <Field title={title}>
      <select className={selectInput + (rule.multivalue ? ' h-24' : '')} multiple={rule.multivalue}
        value={rule.multivalue ? values.map(item => String(item.valueId)) : String(values[0]?.valueId ?? '')}
        onChange={e => {
          const ids = new Set([...e.target.selectedOptions].map(item => Number(item.value)));
          const next = options.filter(item => ids.has(item.id)).map(item => ({ parameterId: rule.id, valueId: item.id, value: item.value }));
          change(rule.multivalue ? [...next, ...custom] : next);
        }}>
        {!rule.multivalue && <option value="">请选择</option>}
        {options.map(item => <option key={item.id} value={String(item.id)}>{item.value}</option>)}
      </select>
    </Field>}
    {(rule.type !== 'ENUM' || rule.allowCustomValues) && <Field title={rule.type === 'ENUM' ? title + ' · 自定义值' : title}>
      <Input maxLength={5000} value={custom[0]?.value ?? ''} placeholder={rule.type === 'BOOLEAN' ? 'true / false' : '输入属性值'}
        onChange={e => change(e.target.value ? [{ parameterId: rule.id, value: e.target.value }] : [])} />
    </Field>}
  </div>;
}

export function YandexLibraryDraftEditor({ shop, product, back, ownerId }: { shop: YandexLibraryShop; product: CatalogProduct; back: () => void; ownerId?: string }) {
  const [variantKey, setVariantKey] = useState('');
  const [target, setTarget] = useState<YandexLibraryTarget>({
    offerId: '', name: /[а-яё]/iu.test(product.title) && product.title.length <= 256 ? product.title : '',
    description: /[а-яё]/iu.test(product.description) ? product.description : '',
    vendor: product.brand, barcodes: [], pictures: product.images, imagesReviewed: false, parameterValues: [],
  });
  const [pictures, setPictures] = useState(product.images.join('\n'));
  const [codes, setCodes] = useState('');
  const [preview, setPreview] = useState<YandexLibraryPreview | null>(null);
  const [categories, setCategories] = useState<Category[]>([]);
  const [search, setSearch] = useState('');
  const [parameters, setParameters] = useState<Parameter[]>([]);
  const [optional, setOptional] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const active = useRef<AbortController | null>(null);
  const prefix = '/api/yandex-market/' + encodeURIComponent(shop.id);
  useEffect(() => () => active.current?.abort(), []);
  function patch(next: Partial<YandexLibraryTarget>) {
    setTarget(current => ({ ...current, ...next })); setPreview(null); setError('');
  }
  async function load<T>(job: (signal: AbortSignal) => Promise<{ code: string | number; data?: T; msg: string }>, accept: (data: T) => void) {
    if (active.current) return;
    const controller = new AbortController();
    active.current = controller;
    setBusy(true); setError(''); setPreview(null);
    try {
      const result = await job(controller.signal);
      if (controller.signal.aborted) return;
      if (result.code === 1 && result.data) accept(result.data);
      else setError(result.msg || '未取得有效的检查结果');
    } catch { if (!controller.signal.aborted) setError('读取失败，请重新检查当前店铺和商品。'); }
    finally { if (active.current === controller) { active.current = null; setBusy(false); } }
  }
  function chooseCategory(categoryId: number) {
    patch({ marketCategoryId: categoryId || null, parameterValues: [] }); setParameters([]); setOptional(false);
    if (!categoryId) return;
    void load(signal => api.get<{ categoryId: number; parameters: Parameter[] }>(prefix + '/categories/' + categoryId + '/parameters',
      { signal, timeoutMs: 30000, noCache: true }), res => {
      if (res.categoryId === categoryId) setParameters(res.parameters);
      else setError('官方返回的类目不匹配，请重新选择');
    });
  }
  function check(verifyCategory: boolean) {
    const parsed = yandexLibraryTarget.safeParse({ ...target,
      pictures: pictures.split(/\r?\n/u).map(line => line.trim()).filter(Boolean),
      barcodes: codes.split(/[\s,，]+/u).filter(Boolean),
    });
    if (!parsed.success) {
      const field = String(parsed.error.issues[0]?.path[0]);
      setPreview(null);
      setError('请核对' + (missingLabel[field] ?? '类目属性') + '的格式、重复值或长度');
      return;
    }
    void load(signal => api.post<YandexLibraryPreview>(prefix + '/library/preview', {
      productId: product.id, sourceRevision: product.revision, ...(variantKey ? { variantKey } : {}),
      target: parsed.data, verifyCategory,
    }, { signal, timeoutMs: 50_000, cache: 'no-store', redirect: 'error',
      ...(ownerId ? { headers: { 'x-catalog-owner-id': ownerId } } : {}),
    }), setPreview);
  }
  const choices = categories.filter(item => item.id === target.marketCategoryId).concat(categories
    .filter(item => item.id !== target.marketCategoryId && item.path.join(' / ').toLowerCase().includes(search.trim().toLowerCase())).slice(0, 150));

  return <div className="min-w-0 space-y-4">
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3 text-sm">
      <span className="min-w-0 font-medium [overflow-wrap:anywhere]">{product.title} · v{product.revision}</span>
      <Button size="sm" variant="ghost" disabled={busy} onClick={back}><ArrowLeft className="h-3.5 w-3.5" />重新选择商品</Button>
      {product.description && <p className="w-full text-xs leading-5 text-muted-foreground [overflow-wrap:anywhere]">{product.description}</p>}
    </div>
    <fieldset className="grid min-w-0 gap-3 sm:grid-cols-2" disabled={busy}>
      {product.variants.length > 0 && <Field title="来源规格" className="sm:col-span-2" help="每次只预检一个规格，请在切换后重新核对目录内容。">
        <select className={selectInput} value={variantKey} onChange={e => {
          setVariantKey(e.target.value); setCodes(''); patch({ offerId: '', barcodes: [], parameterValues: [], imagesReviewed: false });
        }}>
          <option value="">选择商品库规格</option>
          {product.variants.map(row => <option key={row.key} value={row.key}>{row.label}</option>)}
        </select>
      </Field>}
      <Field title="Yandex 卖家 SKU"><Input maxLength={255} value={target.offerId} onChange={e => patch({ offerId: e.target.value })}/></Field>
      <Field title="品牌或制造商"><Input maxLength={200} value={target.vendor} onChange={e => patch({ vendor: e.target.value })}/></Field>
      <Field title="俄文商品名"><Input maxLength={256} lang="ru" value={target.name} onChange={e => patch({ name: e.target.value })}/></Field>
      <Field title="实际条码" help="多个条码用空格或逗号分隔，需核对类目的 GTIN 要求。"><Input maxLength={3300} value={codes} onChange={e => { setCodes(e.target.value); patch({}); }}/></Field>
      <Field title="俄文商品描述" className="sm:col-span-2"><textarea className={textArea} lang="ru" maxLength={6000} value={target.description}
        onChange={e => patch({ description: e.target.value })}/></Field>
      <Field title="稳定 HTTPS 图片地址" className="sm:col-span-2" help="每行一张，首张为主图。仅核对地址格式，不主动访问图片。">
        <textarea className={textArea + ' min-h-16'} rows={2} maxLength={61500} value={pictures}
          onChange={e => { setPictures(e.target.value); patch({ imagesReviewed: false }); }}/>
      </Field>
      <label className="flex items-start gap-2 text-sm sm:col-span-2"><input type="checkbox" className="mt-1" checked={target.imagesReviewed}
        onChange={e => patch({ imagesReviewed: e.target.checked })}/>已核对图片权属、有效性与顺序</label>
      <div className="flex flex-wrap items-center gap-2 sm:col-span-2">
        <Button size="sm" variant="outline" onClick={() => void load(signal => api.get<{ categories: Category[] }>(prefix + '/categories',
          { signal, timeoutMs: 30000, noCache: true }), data => { setCategories(data.categories); patch({ marketCategoryId: null, parameterValues: [] }); setParameters([]); })}>读取官方类目</Button>
        <span className="text-xs text-muted-foreground">选择类目后将通过已绑定店铺读取官方特性。</span>
      </div>
      {categories.length > 0 && <>
        <Field title="搜索俄语类目"><Input maxLength={100} value={search} onChange={e => setSearch(e.target.value)}/></Field>
        <Field title="Yandex 末级类目"><select className={selectInput} value={target.marketCategoryId ?? ''} onChange={e => chooseCategory(Number(e.target.value))}>
          <option value="">请选择</option>
          {choices.map(item => <option key={item.id} value={item.id}>{item.path.join(' / ')}</option>)}
        </select></Field>
      </>}
      {parameters.length > 0 && <div className="flex flex-wrap items-center gap-2 sm:col-span-2">
        <span className="text-sm">类目属性 · {parameters.filter(item => item.required).length} 项必填</span>
        <Button size="sm" variant="ghost" onClick={() => setOptional(!optional)}>{optional ? '隐藏选填项' : '显示选填项'}</Button>
      </div>}
      {parameters.filter(rule => rule.required || optional || target.parameterValues.some(row => row.parameterId === rule.id)).map(rule => <ParameterInput
        key={rule.id} rule={rule} selected={target.parameterValues.filter(item => item.parameterId === rule.id)}
        change={values => patch({ parameterValues: [...target.parameterValues.filter(row => row.parameterId !== rule.id), ...values] })}/>)}
    </fieldset>
    <div className="flex flex-wrap items-center gap-2">
      <Button size="sm" variant="outline" disabled={busy} onClick={() => check(false)}>本地预检</Button>
      <Button size="sm" disabled={busy || !target.marketCategoryId} onClick={() => check(true)}>按官方规则预检</Button>
      {busy && <span role="status" className="inline-flex items-center gap-2 text-xs"><Loader2 className="h-4 w-4 animate-spin"/>正在读取…</span>}
    </div>
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    {preview && <div className="min-w-0 space-y-2 rounded-lg border bg-card p-3 text-sm">
      <div className="flex flex-wrap gap-2"><Badge variant="secondary">{preview.checked === 'local' ? '仅本地检查' : '已读取官方类目'}</Badge>
        <Badge variant={preview.missing.length ? 'warning' : 'success'}>待补 {preview.missing.length} 项</Badge></div>
      {preview.measurements && <p>包装 {preview.measurements.length} × {preview.measurements.width} × {preview.measurements.height} cm · {preview.measurements.weight} kg</p>}
      {preview.missing.length > 0 && <ul className="list-inside list-disc text-xs leading-5">{preview.missing.map(field => <li key={field}>
        {missingLabel[field] ?? ('请核对类目属性 ' + field)}</li>)}</ul>}
      {preview.packet && <details open><summary className="cursor-pointer font-medium">俄语目录请求示例 · 未提交</summary>
        <pre className="mt-2 max-h-80 overflow-auto whitespace-pre-wrap rounded-md bg-muted p-3 text-xs leading-5 [overflow-wrap:anywhere]">{JSON.stringify(preview.packet, null, 2)}</pre>
      </details>}
      <p className="text-xs leading-5 text-muted-foreground">未检查卖家 SKU 是否已被占用、品牌资质、条码注册、类目特殊审批或图片实际内容。</p>
    </div>}
  </div>;
}

export function YandexCatalogLibraryPreview({ shop }: { shop: YandexLibraryShop }) {
  const [open, setOpen] = useState(false);
  const [product, setProduct] = useState<CatalogProduct | null>(null);
  return <Dialog open={open} onOpenChange={value => { setOpen(value); setProduct(null); }}>
    <DialogTrigger asChild><Button size="sm" variant="outline" disabled={shop.status !== 'ACTIVE'}><Database className="h-3.5 w-3.5" />商品库预检</Button></DialogTrigger>
    <DialogContent className="max-h-[92dvh] w-[calc(100%-1.25rem)] max-w-3xl grid-cols-[minmax(0,1fr)] overflow-y-auto rounded-lg p-4 sm:p-6">
      <DialogHeader className="min-w-0 pr-6">
        <DialogTitle className="break-words leading-6">Yandex 商品库预检 · {shop.name}</DialogTitle>
        <DialogDescription>检查俄语目录资料。此处的编辑仅保留到关闭，整个流程不提交商品、价格或库存。</DialogDescription>
      </DialogHeader>
      {open && (product ? <YandexLibraryDraftEditor shop={shop} product={product} back={() => setProduct(null)}/> : <div className="min-w-0 space-y-3">
        <CatalogPicker label="选择资料" choose={setProduct}/>
        <Button variant="outline" size="sm" asChild><Link href="/product-library">管理商品库</Link></Button>
      </div>)}
    </DialogContent>
  </Dialog>;
}
