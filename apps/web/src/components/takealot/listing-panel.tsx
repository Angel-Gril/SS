'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { ArrowLeft, ClipboardCheck, Download, FileText, Loader2, ShieldCheck, Tag } from 'lucide-react';
import type { CatalogProduct, PackageMeasurements } from 'shared/catalog-workspace';
import {
  takealotListingPreviewRequest, type TakealotListingPreview, type TakealotListingRequest, type TakealotPreparationDocument,
} from 'shared/takealot-listing';
import { CatalogPicker, catalogOriginLabel } from '@/components/catalog-workspace/catalog-picker';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { api } from '@/lib/api';
import { loadDashboardSession } from '@/lib/dashboard-session';
import { cn } from '@/lib/utils';
import { takealotCatalogOwner } from './catalog-copy';
import { listingReadOptions, parseListingSelection, readListingSelection, TAKEALOT_LISTING_PAGE } from './listing-selection';

type Mode = TakealotListingRequest['mode'];
const checks = listingReadOptions;
const endpoint = '/api/takealot/listing-preview';

function englishCandidate(value: string) {
  return /[a-z]/iu.test(value) && !/[\p{Script=Han}\p{Script=Cyrillic}\p{Script=Arabic}]/u.test(value) ? value : '';
}

function amount(value: string) {
  if (!value.trim()) return null;
  const number = /^\d+(?:\.\d+)?$/u.test(value.trim()) ? Number(value) : NaN;
  return Number.isFinite(number) ? number : -1;
}

function fromList(value: string) {
  return value.split(/\r?\n/u).map(row => row.trim()).filter(Boolean);
}

function downloadDocument(value: TakealotPreparationDocument) {
  const blob = new Blob([JSON.stringify(value, null, 2) + '\n'], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = 'ss-erp-takealot-' + value.mode + '.json';
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
}

function Field({ label, help, children }: { label: string; help?: string; children: React.ReactNode }) {
  return <Label className="grid min-w-0 gap-2 text-sm font-medium">
    <span>{label}</span>
    {children}
    {help && <span className="text-xs font-normal leading-5 text-muted-foreground">{help}</span>}
  </Label>;
}

const area = 'w-full min-w-0 resize-y rounded-md border border-input bg-background px-3 py-2 text-sm font-normal leading-6 shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';
const checkbox = 'mt-0.5 h-4 w-4 shrink-0 accent-primary';

function Parcel({ pack }: { pack: PackageMeasurements }) {
  const { lengthMm, widthMm, heightMm, weightG } = pack;
  return <p className="text-xs leading-5 text-muted-foreground">
    {lengthMm === null || widthMm === null || heightMm === null || weightG === null
      ? '包裹尺寸或重量待补齐'
      : `包裹 ${lengthMm} × ${widthMm} × ${heightMm} 毫米 · ${weightG} 克`}
  </p>;
}

function ListingEditor({ owner, product, reset, onAccountLost }: {
  owner: string; product: CatalogProduct; reset: () => void; onAccountLost: () => void;
}) {
  const initial = product.variants[0];
  const specs = product.variants.length ? product.variants : [{
    key: '', internalSku: product.internalSku, label: '单规格', options: [], packaging: product.packaging,
  }];
  const [mode, setMode] = useState<Mode>('catalog');
  const [title, setTitle] = useState(() => englishCandidate(product.title));
  const [description, setDescription] = useState(() => englishCandidate(product.description));
  const [brand, setBrand] = useState(product.brand);
  const [categoryNote, setCategoryNote] = useState('');
  const [keywords, setKeywords] = useState('');
  const [images, setImages] = useState(() => product.images.join('\n'));
  const [mediaReviewed, setMediaReviewed] = useState(false);
  const [selected, setSelected] = useState<string[]>(() => specs.map(row => row.key));
  const [barcodes, setBarcodes] = useState(() => new Map<string, string>());
  const [offerKey, setOfferKey] = useState(initial?.key ?? '');
  const [sellerSku, setSellerSku] = useState('');
  const [offerBarcode, setOfferBarcode] = useState('');
  const [price, setPrice] = useState('');
  const [rrp, setRrp] = useState('');
  const [catalogMatched, setCatalogMatched] = useState(false);
  const [preview, setPreview] = useState<TakealotListingPreview>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [downloaded, setDownloaded] = useState(false);
  const pending = useRef<AbortController | undefined>(undefined);

  useEffect(() => {
    const abort = () => pending.current?.abort();
    window.addEventListener('pagehide', abort);
    return () => { window.removeEventListener('pagehide', abort); abort(); };
  }, []);

  const clearResult = () => { setPreview(undefined); setError(''); setDownloaded(false); };
  const field = <T,>(save: (value: T) => void, value: T) => { clearResult(); save(value); };
  const offerVariant = specs.find(row => row.key === offerKey);

  async function check({ download }: { download: boolean }) {
    if (pending.current) return;
    clearResult();
    const source = { productId: product.id, sourceRevision: product.revision };
    const draft = mode === 'catalog' ? {
      ...source, mode,
      content: { title, description, brand, keywords: fromList(keywords), categoryNote, images: fromList(images), mediaReviewed },
      variants: specs.filter(row => selected.includes(row.key)).map(row => ({ variantKey: row.key || null, barcode: barcodes.get(row.key) ?? '' })),
    } : {
      ...source, mode, variantKey: offerKey || null, sellerSku, barcode: offerBarcode,
      sellingPriceRand: amount(price), rrpRand: amount(rrp), catalogMatched,
    };
    const parsed = takealotListingPreviewRequest.safeParse(draft);
    if (!parsed.success) {
      setError(mode === 'catalog' ? '请至少选一个规格。最多 16 条搜索词和 16 张图片，请检查字段长度。' : '请检查报价格式和字段长度。');
      return;
    }

    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    try {
      const options = { ...checks, signal: controller.signal };
      const current = takealotCatalogOwner(await loadDashboardSession(options));
      if (controller.signal.aborted) return;
      if (!current || current !== owner) {
        onAccountLost();
        return;
      }
      const result = await api.post<TakealotListingPreview>(endpoint, parsed.data, {
        ...options, headers: { 'x-catalog-owner-id': owner },
      });
      if (controller.signal.aborted) return;
      const afterRead = takealotCatalogOwner(await loadDashboardSession(options));
      if (controller.signal.aborted) return;
      if (afterRead !== owner) {
        onAccountLost();
        return;
      }
      const data = result.data;
      if (result.code !== 1 || !data || data.mode !== mode || data.checked !== 'local' || data.sent !== false) {
        setError(result.msg || '未能完成资料检查，请重新选择商品后再试。');
        return;
      }
      setPreview(data);
      if (download && data.exportData?.officialTemplate === false && data.exportData.format === 'ss-erp-takealot-preparation') {
        downloadDocument(data.exportData);
        setDownloaded(true);
      }
    } catch {
      if (!controller.signal.aborted) setError('暂时无法检查刊登资料，请稍后重试。');
    } finally {
      if (pending.current === controller) {
        pending.current = undefined;
        if (!controller.signal.aborted) setBusy(false);
      }
    }
  }

  return <div className="grid min-w-0 gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(17rem,22rem)]">
    <Card className="min-w-0 space-y-5 p-4 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b pb-4">
        <div className="min-w-0 space-y-1 [overflow-wrap:anywhere]">
          <p className="text-xs text-muted-foreground">来源商品 · 版本 {product.revision}</p>
          <h3 className="text-base font-semibold">{product.title}</h3>
          <p className="text-xs text-muted-foreground">{catalogOriginLabel(product)}</p>
        </div>
        <Button type="button" size="sm" variant="outline" disabled={busy} onClick={reset}><ArrowLeft className="h-4 w-4" />更换商品</Button>
      </div>
      <div className="grid min-w-0 gap-2 sm:grid-cols-2" role="group" aria-label="刊登准备类型">
        <Button type="button" variant={mode === 'catalog' ? 'default' : 'outline'} disabled={busy} aria-pressed={mode === 'catalog'}
          onClick={() => field(setMode, 'catalog')} className="min-w-0"><FileText className="h-4 w-4" />新商品资料</Button>
        <Button type="button" variant={mode === 'offer' ? 'default' : 'outline'} disabled={busy} aria-pressed={mode === 'offer'}
          onClick={() => field(setMode, 'offer')} className="min-w-0"><Tag className="h-4 w-4" />已有目录商品报价</Button>
      </div>
      <form className="min-w-0 space-y-4" onSubmit={event => { event.preventDefault(); void check({ download: false }); }}>
        <fieldset className="min-w-0 space-y-4 disabled:opacity-70" disabled={busy}>
          {mode === 'catalog' ? <>
            <p className="text-sm leading-6 text-muted-foreground">整理南非站英文资料。类目、类目属性和正式图片要求仍须在卖家后台核对。</p>
            <div className="grid min-w-0 gap-4 sm:grid-cols-2">
              <Field label="英文标题"><Input lang="en-ZA" value={title} maxLength={500} onChange={e => field(setTitle, e.target.value)} /></Field>
              <Field label="品牌"><Input value={brand} maxLength={200} onChange={e => field(setBrand, e.target.value)} /></Field>
            </div>
            <Field label="英文描述"><textarea className={area} rows={4} lang="en-ZA" value={description} onChange={e => field(setDescription, e.target.value)} maxLength={5_000} /></Field>
            <div className="grid min-w-0 gap-4 sm:grid-cols-2">
              <Field label="搜索词候选" help="一行一条，最多 16 条。用于后台审核时参考。">
                <textarea className={area} rows={2} lang="en-ZA" value={keywords} maxLength={1_936} onChange={e => field(setKeywords, e.target.value)} />
              </Field>
              <Field label="后台类目备注" help="记录待核对的类目或模板名称，留空也可。">
                <textarea className={area} rows={2} value={categoryNote} maxLength={300} onChange={e => field(setCategoryNote, e.target.value)} />
              </Field>
            </div>
            <Field label="候选图片地址" help="每行一个 HTTPS 图片地址，第一行为主图候选。页面不会自动访问地址。">
              <textarea className={area} rows={3} value={images} spellCheck={false} maxLength={32_784}
                onChange={e => { field(setImages, e.target.value); setMediaReviewed(false); }} />
            </Field>
            <label className="flex items-start gap-2 text-sm leading-5">
              <input className={checkbox} type="checkbox" checked={mediaReviewed} onChange={e => field(setMediaReviewed, e.target.checked)} />
              我已核对图片权属、规格和主图顺序。
            </label>
            <div className="space-y-2 pt-2">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h4 className="text-sm font-semibold">规格与条码</h4>
                <Link href="/product-library" className="text-xs font-medium text-primary underline-offset-4 hover:underline">在商品库维护规格和实测包裹</Link>
              </div>
              <div className="grid gap-2">
                {specs.map((row, index) => <div key={row.key || 'single'} className="grid min-w-0 gap-3 rounded-md border p-3 md:grid-cols-[minmax(0,1fr)_minmax(0,15rem)]">
                  <div className="min-w-0 space-y-1 [overflow-wrap:anywhere]">
                    <label className="flex items-start gap-2 text-sm leading-5">
                      <input className={checkbox} type="checkbox" checked={selected.includes(row.key)} onChange={e => {
                        clearResult();
                        const enabled = e.target.checked;
                        setSelected(keys => enabled ? [...keys, row.key] : keys.filter(key => key !== row.key));
                      }} />
                      <span>{row.label}{row.internalSku ? ' · ' + row.internalSku : ''}</span>
                    </label>
                    <Parcel pack={row.packaging} />
                  </div>
                  <Field label={`规格 ${index + 1} 的条码`}>
                    <Input disabled={!selected.includes(row.key)} value={barcodes.get(row.key) ?? ''} maxLength={255} spellCheck={false}
                      onChange={e => field(setBarcodes, new Map(barcodes).set(row.key, e.target.value))} />
                  </Field>
                </div>)}
              </div>
            </div>
          </> : <>
            <p className="text-sm leading-6 text-muted-foreground">仅整理已在 Takealot 目录中的商品报价。请先在卖家后台核对该实物规格和条码，确认本店没有重复报价。</p>
            <Field label="商品库规格">
              <select className="h-10 w-full min-w-0 rounded-md border border-input bg-background px-3 text-sm font-normal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                value={offerKey} onChange={e => { field(setOfferKey, e.target.value); setCatalogMatched(false); setOfferBarcode(''); }}>
                {specs.map(row => <option key={row.key || 'single'} value={row.key}>{row.label}{row.internalSku ? ' · ' + row.internalSku : ''}</option>)}
              </select>
            </Field>
            {offerVariant && <Parcel pack={offerVariant.packaging} />}
            <div className="grid min-w-0 gap-4 sm:grid-cols-2">
              <Field label="卖家 SKU" help="填写 Takealot 卖家 SKU，商品库内部 SKU 独立维护。">
                <Input value={sellerSku} spellCheck={false} maxLength={255} onChange={e => field(setSellerSku, e.target.value)} />
              </Field>
              <Field label="目录条码" help="保留前导零，可填写后台确认的非纯数字条码。">
                <Input value={offerBarcode} spellCheck={false} maxLength={255}
                  onChange={e => { field(setOfferBarcode, e.target.value); setCatalogMatched(false); }} />
              </Field>
              <Field label="售价（整兰特 ZAR）"><Input value={price} maxLength={16} inputMode="numeric" onChange={e => field(setPrice, e.target.value)} /></Field>
              <Field label="建议零售价（可选）"><Input value={rrp} maxLength={16} inputMode="numeric" onChange={e => field(setRrp, e.target.value)} /></Field>
            </div>
            <label className="flex items-start gap-2 text-sm leading-5">
              <input className={checkbox} type="checkbox" checked={catalogMatched} onChange={e => field(setCatalogMatched, e.target.checked)} />
              我已在卖家后台核对目录条码和商品规格。
            </label>
          </>}
        </fieldset>
        <Button type="submit" disabled={busy}>
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <ClipboardCheck className="h-4 w-4" />}
          {busy ? '检查中…' : '检查资料'}
        </Button>
      </form>
      {error && <p role="alert" className="text-sm leading-6 text-destructive">{error}</p>}
    </Card>
    <Card className="min-w-0 space-y-4 self-start p-4 sm:p-6" aria-label="检查结果">
      <div className="space-y-2" aria-live="polite">
        <Badge variant="secondary">{preview ? (preview.issues.length ? '资料待补齐' : '本地检查通过') : '等待检查'}</Badge>
        <h3 className="text-lg font-semibold">检查结果</h3>
        <p className="text-sm leading-6 text-muted-foreground">导出文件仅供人工核对，与 Seller Portal 官方导入模板分开使用。</p>
      </div>
      {preview && <>
        {preview.issues.length > 0 && <ul role="alert" className="list-disc space-y-2 pl-4 text-sm leading-6 text-destructive">
          {preview.issues.map(issue => <li key={issue.field}>{issue.message}</li>)}
        </ul>}
        {preview.exportData?.mode === 'offer' && <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-2 rounded-md border bg-muted/30 p-3 text-sm [overflow-wrap:anywhere]">
          <dt className="text-muted-foreground">目录条码</dt><dd>{preview.exportData.proposal.barcode}</dd>
          <dt className="text-muted-foreground">卖家 SKU</dt><dd>{preview.exportData.proposal.sellerSku}</dd>
          <dt className="text-muted-foreground">售价</dt><dd className="font-medium">{preview.exportData.proposal.sellingPriceRand} ZAR</dd>
        </dl>}
        <div className="space-y-2 border-t pt-3">
          <p className="text-sm font-medium">卖家后台仍需核对</p>
          <ul className="list-disc space-y-1.5 pl-4 text-sm leading-6 text-muted-foreground">
            {preview.portalChecks.map(item => <li key={item}>{item}</li>)}
          </ul>
        </div>
        {preview.exportData && <Button type="button" variant="outline" disabled={busy} onClick={() => void check({ download: true })}>
          <Download className="h-4 w-4" />下载 ERP 清单
        </Button>}
        {downloaded && <p role="status" className="text-sm leading-6 text-muted-foreground">已生成 ERP JSON 清单，当前商品库内容未修改。</p>}
      </>}
    </Card>
  </div>;
}

export function TakealotListingPanel() {
  const router = useRouter();
  const query = useSearchParams().toString();
  const [owner, setOwner] = useState<string | null>();
  const [retry, setRetry] = useState(0);
  const [selection, setSelection] = useState<{ owner: string; query: string; product: CatalogProduct }>();
  const [notice, setNotice] = useState('');
  const account = useRef<string | null>(null);
  const handled = useRef<string | undefined>(undefined);

  useEffect(() => {
    let active: AbortController | undefined;
    const target = parseListingSelection(new URLSearchParams(query));
    if (!query) handled.current = undefined;
    function check() {
      if (document.visibilityState === 'hidden') return;
      active?.abort();
      const controller = new AbortController();
      active = controller;
      const { signal } = controller;
      const currentPage = () => !signal.aborted && new URLSearchParams(window.location.search).toString() === query;
      const clearLink = (message: string) => {
        if (!currentPage()) return;
        handled.current = query;
        setSelection(undefined);
        setNotice(message);
        if (query) router.replace(TAKEALOT_LISTING_PAGE, { scroll: false });
      };
      void (async () => {
        const id = takealotCatalogOwner(await loadDashboardSession({ ...checks, signal }));
        if (!currentPage()) return;
        const previous = account.current;
        account.current = id;
        setOwner(id);
        if (previous !== id) setSelection(undefined);
        if (previous && previous !== id) {
          clearLink('账号已切换，请重新从商品库选择。');
          return;
        }
        if (target.kind === 'none' || handled.current === query) return;
        if (!id || target.kind === 'invalid') {
          clearLink('商品链接无效或当前账号不可带入，请重新从商品库选择。');
          return;
        }
        setNotice('');
        const result = await readListingSelection(target.target, id, signal, {
          get: (path, options) => api.get<CatalogProduct>(path, options),
          account: async signal => takealotCatalogOwner(await loadDashboardSession({ ...checks, signal })),
        });
        if (!currentPage() || result.kind === 'cancelled') return;
        if (result.kind === 'ready') {
          handled.current = query;
          setSelection({ owner: id, query, product: result.product });
        } else if (result.kind === 'account-changed') {
          account.current = null;
          setOwner(null);
          clearLink('账号已切换，请重新从商品库选择。');
        } else {
          clearLink('商品链接已失效、版本已变化或当前账号不可查看。请重新从商品库选择。');
        }
      })();
    }
    check();
    document.addEventListener('visibilitychange', check);
    window.addEventListener('focus', check);
    window.addEventListener('pageshow', check);
    return () => {
      active?.abort();
      document.removeEventListener('visibilitychange', check);
      window.removeEventListener('focus', check);
      window.removeEventListener('pageshow', check);
    };
  }, [query, retry, router]);

  const product = selection && selection.owner === owner && selection.query === query ? selection.product : undefined;
  const reset = () => {
    setSelection(undefined);
    setNotice('');
    if (query) router.replace(TAKEALOT_LISTING_PAGE, { scroll: false });
  };

  return <div className="min-w-0 space-y-4">
    <Card className="min-w-0 space-y-2 p-4 sm:p-6">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <h2 className="text-xl font-semibold">刊登准备</h2>
        <Badge variant="outline">南非站 · ZA</Badge>
      </div>
      <p className="text-sm leading-6 text-muted-foreground">从 ERP 商品库选择商品，整理新商品资料或核对已有目录商品的报价。</p>
      <p className="flex items-start gap-2 text-sm leading-6 text-muted-foreground"><ShieldCheck className="mt-1 h-4 w-4 shrink-0" aria-hidden />全程本地检查，无需平台密钥，也不会提交到 Takealot。</p>
    </Card>
    {notice && <p role="status" className="rounded-lg border bg-card px-4 py-3 text-sm leading-6 text-muted-foreground">{notice}</p>}
    {owner && product ? <ListingEditor key={owner + ':' + product.id + ':' + product.revision} owner={owner} product={product} reset={reset}
      onAccountLost={() => {
        account.current = null;
        setOwner(null);
        setSelection(undefined);
        setNotice('账号已切换，请重新从商品库选择。');
        if (query) router.replace(TAKEALOT_LISTING_PAGE, { scroll: false });
      }} />
      : <Card className={cn('min-w-0 space-y-3 p-4 sm:p-6', !owner && 'text-sm leading-6')}>
        {owner === undefined ? <p role="status" className="flex items-center gap-2 text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />核对 ERP 主账号…</p>
          : owner === null ? <>
            <p role="alert">未确认当前 ERP 主账号，或账号已切换。请用主账号登录后重新选择商品。</p>
            <Button type="button" variant="outline" size="sm" onClick={() => { setOwner(undefined); setRetry(n => n + 1); }}>重新检查账号</Button>
          </> : query ? <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden />正在核对商品链接…
          </p> : <>
            <h3 className="text-base font-semibold">从商品库选择</h3>
            <CatalogPicker key={owner} owner={owner} choose={product => {
              setNotice('');
              setSelection({ owner, query, product });
            }} label="准备刊登" />
          </>}
      </Card>}
  </div>;
}
