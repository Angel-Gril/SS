
'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { NoonCategoryPicker } from './noon-category-picker';
import { ArrowLeft, ClipboardCheck, ExternalLink, ListChecks, Plus, Save, Trash2 } from 'lucide-react';
import { emptyPackage } from 'shared/catalog-workspace';
import {
  noonListingInput, noonMarkets, type NoonListingInput, type NoonListingPlan, type NoonListingRecord, type NoonMarket,
} from 'shared/noon-listing';
import type { NoonMode } from 'shared/noon';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Field, MeasureFields, selectInput, textArea } from '@/components/catalog-workspace/fields';
import { api } from '@/lib/api';
import { NoonPlanResult } from './noon-plan-result';
import { NoonCostingCalculator } from './noon-costing-calculator';
import { NoonCategoryMapping } from './noon-category-mapping';
import { NoonAttributeEditor } from './noon-attribute-editor';
import { NoonCopyAssistant } from './noon-copy-assistant';
import { NoonImagePreparation } from './noon-image-preparation';
import { NoonSandboxCheck } from './noon-sandbox-check';

type Section = 'copy' | 'variants' | 'media' | 'commercial';
const sections = { copy: '内容与类目', variants: '变体与包装', media: '图片', commercial: '售价与库存' };
const listingPath = '/api/noon/listings/';
const newVariant = { partnerSku: '', size: '' };

export function NoonOfferEditor({ initial, mode, back }: { initial: NoonListingRecord; mode: NoonMode | 'off'; back: () => void }) {
  const [record, setRecord] = useState(initial);
  const [input, setInput] = useState(initial.input);
  const [section, setSection] = useState<Section>('copy');
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState<'save' | 'preview' | ''>('');
  const [error, setError] = useState('');
  const [plan, setPlan] = useState<NoonListingPlan | null>(null);
  const [notice, setNotice] = useState('');
  const [keywordText, setKeywordText] = useState({ en: initial.input.content.en.keywords.join('，'), ar: initial.input.content.ar.keywords.join('، ') });
  const [media, setMedia] = useState(initial.input.images.join('\n'));

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);
  function changed() { setDirty(true); setPlan(null); setError(''); setNotice(''); }
  function patch(partial: Partial<NoonListingInput>) { changed(); setInput(value => ({ ...value, ...partial })); }
  function setCopy(language: 'en' | 'ar', key: 'title' | 'description', value: string) {
    patch({ content: { ...input.content, [language]: { ...input.content[language], [key]: value } } });
  }
  function pricingTarget(next: Pick<NoonListingInput, 'market' | 'businessModel'>) {
    if ((input.pricing.length || input.stock.length) && !window.confirm('切换站点或模式会清空现有售价和库存方案，请确认。')) return;
    patch({ ...next, pricing: [], stock: [] });
  }
  async function save(checkOfficial?: boolean) {
    if (busy) return;
    setError(''); setPlan(null); setNotice('');
    const words = (value: string) => value.split(/[,，、،\n]+/u).map(v => v.trim()).filter(Boolean);
    const parsed = noonListingInput.safeParse({
      ...input, images: media.split(/\r?\n/u).map(v => v.trim()).filter(Boolean),
      content: { en: { ...input.content.en, keywords: words(keywordText.en) }, ar: { ...input.content.ar, keywords: words(keywordText.ar) } },
    });
    if (!parsed.success) {
      const path = parsed.error.issues[0]?.path.join('.');
      setError('请检查字段格式、条数或长度' + (path ? '（' + path + '）' : '')); return;
    }
    setBusy(checkOfficial === undefined ? 'save' : 'preview');
    try {
      let revision = record.revision;
      if (dirty || checkOfficial === undefined) {
        const saved = await api.put<NoonListingRecord>(listingPath + record.id, { revision, input: parsed.data }, { timeoutMs: 15_000 });
        if (saved.code !== 1 || !saved.data) { setError(saved.msg || '保存草稿失败'); return; }
        setRecord(saved.data); setInput(saved.data.input); setDirty(false);
        revision = saved.data.revision;
      }
      if (checkOfficial === undefined) { setNotice('草稿已保存'); return; }
      const res = await api.post<NoonListingPlan>(listingPath + record.id + '/plan', { revision, checkOfficial }, { timeoutMs: 22_000, redirect: 'error' });
      if (res.code === 1 && res.data) setPlan(res.data);
      else setError(res.msg || '预检没有完成');
    } catch { setError('请求没有返回，请在新页面核对草稿版本后再试。'); }
    finally { setBusy(''); }
  }

  const currency = input.businessModel === 'global' ? 'USD' : noonMarkets[input.market].currency;
  const availableSkus = [...new Set(input.variants.map(row => row.partnerSku.trim()).filter(Boolean))];

  return <div className="min-w-0 space-y-4">
    <Card className="min-w-0">
      <header className="space-y-3 border-b p-4 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 space-y-1.5">
            <Button size="sm" variant="ghost" className="-ml-2" disabled={Boolean(busy)}
              onClick={() => { if (!dirty || window.confirm('未保存的修改会丢失，是否返回草稿列表？')) back(); }}>
              <ArrowLeft className="h-4 w-4" />返回刊登草稿
            </Button>
            <h2 className="text-xl font-semibold [overflow-wrap:anywhere]">{record.productTitle}</h2>
            <div className="flex flex-wrap gap-1.5 text-xs">
              <Badge variant="outline">商品资料 v{record.sourceRevision}</Badge><Badge variant="secondary">草稿 v{record.revision}</Badge>
              <Badge variant={dirty ? 'warning' : 'outline'}>{dirty ? '有未保存修改' : '仅 ERP 草稿'}</Badge>
            </div>
          </div>
          <Button size="sm" variant="outline" asChild><Link href="/product-library" target="_blank" rel="noopener noreferrer">查看商品库<ExternalLink className="h-3.5 w-3.5" /></Link></Button>
        </div>
        {record.sourceChanged && <p role="status" className="rounded-md bg-muted p-2.5 text-xs">商品库已更新。草稿保持独立，可打开商品库对照内容。</p>}
      </header>
      <div className="space-y-4 p-4 sm:p-6">
        <fieldset disabled={Boolean(busy)} className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2">
          <Field title="销售站点"><select className={selectInput} value={input.market} onChange={e =>
            pricingTarget({ market: e.target.value as NoonMarket, businessModel: input.businessModel })}>
            {Object.entries(noonMarkets).map(([id, meta]) => <option key={id} value={id}>{meta.label} · {meta.currency}</option>)}
          </select></Field>
          <Field title="业务模式"><select className={selectInput} value={input.businessModel} onChange={e =>
            pricingTarget({ market: input.market, businessModel: e.target.value === 'global' ? 'global' : 'domestic' })}>
            <option value="domestic">本地销售</option><option value="global">Global 跨境</option>
          </select></Field>
        </fieldset>
        <nav aria-label="刊登编辑步骤" className="flex flex-wrap gap-1 rounded-lg bg-muted p-1">
          {(Object.entries(sections) as Array<[Section, string]>).map(([key, label], index) => <Button
            key={key} type="button" size="sm" variant={section === key ? 'default' : 'ghost'} aria-pressed={section === key}
            onClick={() => setSection(key)}>{index + 1}. {label}</Button>)}
        </nav>
        <fieldset disabled={Boolean(busy)} className="min-w-0 space-y-4">
          {section === 'copy' && <>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field title="品牌"><Input maxLength={200} value={input.brand} onChange={e => patch({ brand: e.target.value })}/></Field>
              <Field title="Noon 类目编码" help={input.attributes.length ? '已设置属性，手动更换类目前请先清除旧映射。' : '完整编码示例 apparel-shoes-sneakers。'}>
                <Input maxLength={250} value={input.category} readOnly={input.attributes.length > 0} onChange={e => patch({ category: e.target.value })}/>
              </Field>
            </div>
            {input.attributes.length > 0 && <Button type="button" variant="outline" size="sm"
              onClick={() => { if (window.confirm('清除当前类目的属性映射？')) patch({ attributes: [] }); }}>清除旧属性映射</Button>}
            {mode !== 'off' && <NoonCategoryPicker mode={mode} choose={category => {
              if (category !== input.category && input.attributes.length &&
                !window.confirm('切换类目后需重新映射已有属性，清除这些属性并继续？')) return false;
              patch({ category, attributes: input.category === category ? input.attributes : [] });
              return true;
            }}/>}
            {mode === 'live-readonly' && <NoonCategoryMapping key={record.id + ':' + record.revision + ':' + dirty}
              draftId={record.id} revision={record.revision} category={input.category} dirty={dirty} choose={category => {
                if (input.attributes.length && !window.confirm('采用候选将清除当前旧类目的属性映射，是否继续？')) return;
                patch({ category, attributes: [] });
              }}/>}
            <NoonCopyAssistant draftId={record.id} revision={record.revision} disabled={dirty || Boolean(busy)} onApply={(language, copy) => {
              patch({ content: { ...input.content, [language]: copy } });
              setKeywordText(current => ({ ...current, [language]: copy.keywords.join('\n') }));
            }} />
            <div className="grid min-w-0 gap-3 xl:grid-cols-2">
              {(['en', 'ar'] as const).map(language => <div key={language} className="min-w-0 space-y-3 rounded-lg border p-3 sm:p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold">{language === 'en' ? '英文内容' : '阿拉伯语内容'}</h3>
                </div>
                <Field title={language === 'en' ? '英文标题' : '阿语标题'}>
                  <Input dir={language === 'en' ? 'ltr' : 'rtl'} lang={language} maxLength={500} value={input.content[language].title}
                    onChange={e => setCopy(language, 'title', e.target.value)}/>
                </Field>
                <Field title={language === 'en' ? '英文描述' : '阿语描述'}>
                  <textarea className={textArea} dir={language === 'en' ? 'ltr' : 'rtl'} lang={language} maxLength={5000}
                    value={input.content[language].description} onChange={e => setCopy(language, 'description', e.target.value)}/>
                </Field>
                <Field title={language === 'en' ? '英文长尾词' : '阿语长尾词'} help="每种语言最多 16 条，逗号或换行分隔。用于编辑审核。">
                  <textarea className={textArea + ' min-h-16'} dir={language === 'en' ? 'ltr' : 'rtl'} lang={language} rows={2} maxLength={1700}
                    value={keywordText[language]} onChange={e => { changed(); setKeywordText(old => ({ ...old, [language]: e.target.value })); }}/>
                </Field>
              </div>)}
            </div>
            <NoonAttributeEditor key={mode + ':' + input.category} category={input.category} mode={mode} values={input.attributes} change={attributes => patch({ attributes })} />
          </>}
          {section === 'variants' && <>
            <p className="text-sm leading-6 text-muted-foreground">一个父商品可有多个尺码。卖家 SKU 需在 Noon 项目内唯一。每个变体的包裹实测数据单独确认。</p>
            {input.variants.map((row, i) => {
              const change = (next: typeof row) => patch({ variants: input.variants.map((v, idx) => i === idx ? next : v) });
              return <section key={i} className="min-w-0 space-y-3 rounded-lg border p-3 sm:p-4">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0"><h3 className="text-sm font-semibold">变体 {i + 1}</h3>
                    {row.sourceVariantKey && <p className="mt-1 text-xs text-muted-foreground [overflow-wrap:anywhere]">来源规格 {record.sourceVariants?.find(item => item.key === row.sourceVariantKey)?.label ?? '商品库中已更新，请核对'}</p>}
                  </div>
                  <Button disabled={input.variants.length === 1} variant="ghost" size="sm" aria-label={'移除变体 ' + (i + 1)}
                    onClick={() => patch({ variants: input.variants.filter((_, idx) => i !== idx) })}><Trash2 className="h-4 w-4" /></Button>
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field title={'卖家 SKU ' + (i + 1)}><Input maxLength={200} value={row.partnerSku} onChange={e => change({ ...row, partnerSku: e.target.value })}/></Field>
                  <Field title={'商品尺码 ' + (i + 1)}><Input maxLength={100} placeholder="如 EU 42 或 M" value={row.size} onChange={e => change({ ...row, size: e.target.value })}/></Field>
                </div>
                <MeasureFields group={'变体 ' + (i + 1)} value={row.packaging ?? emptyPackage} change={packaging => change({ ...row, packaging })} />
                {input.businessModel === 'global' && <Field title={'HS 编码 ' + (i + 1)} help="可选。请据申报资料核对。">
                  <Input maxLength={12} inputMode="numeric" value={row.hsCode ?? ''} onChange={e => change({ ...row, hsCode: e.target.value })}/></Field>}
              </section>;
            })}
            <Button variant="outline" size="sm" disabled={input.variants.length >= 20} onClick={() => patch({ variants: [...input.variants, newVariant] })}><Plus className="h-4 w-4" />添加变体</Button>
          </>}
          {section === 'media' && <>
            <p className="text-sm leading-6 text-muted-foreground">每行一个公开 HTTPS 图片地址，第一张作主图。可使用现有图片工具调整尺寸、水印或本地预览。此处不会自动访问图片地址。</p>
            <Field title="图片地址" help="支持 JPG、PNG、WebP，最多 16 张。请移除带临时签名的地址。">
              <textarea className={textArea + ' min-h-40'} dir="ltr" maxLength={32_784} value={media} onChange={e => {
                setMedia(e.target.value); patch({ mediaReviewed: false });
              }}/>
            </Field>
            <label className="flex items-start gap-2 text-sm"><input className="mt-1" type="checkbox" checked={input.mediaReviewed}
              onChange={e => patch({ mediaReviewed: e.target.checked })} />我已核对图片使用权、公开可访问性和排列顺序</label>
            <NoonImagePreparation disabled={Boolean(busy)} />
            <Button variant="outline" size="sm" asChild><Link href="/image-processing" target="_blank" rel="noopener noreferrer">打开图片与水印<ExternalLink className="h-4 w-4" /></Link></Button>
          </>}
          {section === 'commercial' && <>
            <NoonCostingCalculator key={input.market + '/' + input.businessModel} market={input.market} mode={input.businessModel}
              skus={availableSkus} apply={(partnerSku, amount) => {
                const row = input.pricing.find(entry => entry.partnerSku === partnerSku);
                if (row) patch({ pricing: input.pricing.map(entry => entry === row ? { ...entry, amount } : entry) });
                else if (input.pricing.length < 20) patch({ pricing: [...input.pricing, { partnerSku, amount, msrp: '' }] });
                else { setError('已达价格行上限，请移除一条再回填。'); return false; }
                return true;
              }} />
            <div className="space-y-1"><h3 className="text-sm font-semibold">{input.businessModel === 'global' ? 'Global 美元供货价' : '站点售价'} · {currency}</h3>
              <p className="text-xs leading-5 text-muted-foreground">手工输入该模式的价格。留空代表不提交该字段。现有店铺、汇率、平台佣金和物流费仍需核对。</p></div>
            {input.pricing.map((row, i) => {
              const edit = (next: typeof row) => patch({ pricing: input.pricing.map((value, idx) => i === idx ? next : value) });
              return <div key={i} className="grid items-end gap-2 rounded-lg border p-3 sm:grid-cols-[1fr_1fr_1fr_auto]">
                <Field title={'价格 SKU ' + (i + 1)}><SkuPicker value={row.partnerSku} options={availableSkus} change={partnerSku => edit({ ...row, partnerSku })}/></Field>
                <Field title={(input.businessModel === 'global' ? '供货价 ' : '售价 ') + (i + 1)}><Input inputMode="decimal" maxLength={12} value={row.amount} onChange={e => edit({ ...row, amount: e.target.value })}/></Field>
                <Field title={'建议零售价 ' + (i + 1)}><Input inputMode="decimal" maxLength={12} value={row.msrp} onChange={e => edit({ ...row, msrp: e.target.value })}/></Field>
                <Button size="icon" variant="ghost" aria-label={'移除价格 ' + (i + 1)} onClick={() => patch({ pricing: input.pricing.filter((_, idx) => i !== idx) })}><Trash2 className="h-4 w-4" /></Button>
              </div>;
            })}
            <Button size="sm" variant="outline" disabled={!availableSkus.length || input.pricing.length >= 20}
              onClick={() => patch({ pricing: [...input.pricing, { partnerSku: availableSkus[0]!, amount: '', msrp: '' }] })}><Plus className="h-4 w-4" />添加价格</Button>
            <div className="space-y-1 border-t pt-3"><h3 className="text-sm font-semibold">分仓可售库存</h3>
              <p className="text-xs leading-5 text-muted-foreground">填写目标可售数量。0 表示清零，空值表示待核对，所有库存仅做预检。</p></div>
            {input.stock.map((row, i) => {
              const edit = (next: typeof row) => patch({ stock: input.stock.map((value, idx) => i === idx ? next : value) });
              return <div key={i} className="grid items-end gap-2 rounded-lg border p-3 sm:grid-cols-[1fr_1fr_1fr_auto]">
                <Field title={'库存 SKU ' + (i + 1)}><SkuPicker value={row.partnerSku} options={availableSkus} change={partnerSku => edit({ ...row, partnerSku })}/></Field>
                <Field title={'仓库代码 ' + (i + 1)}><Input maxLength={128} value={row.warehouseCode} onChange={e => edit({ ...row, warehouseCode: e.target.value })}/></Field>
                <Field title={'可售数量 ' + (i + 1)}><Input type="number" min={0} max={2_147_483_647} inputMode="numeric" value={row.quantity ?? ''}
                  onChange={e => edit({ ...row, quantity: e.target.value === '' ? null : Number(e.target.value) })}/></Field>
                <Button size="icon" variant="ghost" aria-label={'移除库存 ' + (i + 1)} onClick={() => patch({ stock: input.stock.filter((_, idx) => i !== idx) })}><Trash2 className="h-4 w-4" /></Button>
              </div>;
            })}
            <Button size="sm" variant="outline" disabled={!availableSkus.length || input.stock.length >= 20}
              onClick={() => patch({ stock: [...input.stock, { partnerSku: availableSkus[0]!, warehouseCode: '', quantity: null }] })}><Plus className="h-4 w-4" />添加库存</Button>
          </>}
        </fieldset>
      </div>
      <footer className="space-y-2 border-t bg-muted/30 p-4 sm:p-6">
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        {notice && <p role="status" className="text-sm text-muted-foreground">{notice}</p>}
        {busy && <p role="status" className="text-sm text-muted-foreground">{busy === 'save' ? '正在保存草稿…' : '正在生成预检…'}</p>}
        <div className="flex flex-wrap gap-2">
          <Button size="sm" disabled={Boolean(busy) || !dirty} onClick={() => void save()}><Save className="h-4 w-4" />保存草稿</Button>
          <Button size="sm" variant="outline" disabled={Boolean(busy)} onClick={() => void save(false)}><ClipboardCheck className="h-4 w-4" />保存并本地预检</Button>
          <Button size="sm" variant="outline" disabled={Boolean(busy) || mode === 'off' || !input.category} onClick={() => void save(true)}><ListChecks className="h-4 w-4" />保存并按官方规则预检</Button>
        </div>
        <p className="text-xs text-muted-foreground">这些操作只保存 ERP 草稿或查阅规则。不会向 Noon 发布商品、改价或改库存。</p>
      </footer>
    </Card>
    {plan && <NoonPlanResult plan={plan} />}
    <NoonSandboxCheck draftId={record.id} revision={record.revision} disabled={dirty || Boolean(busy)} />
  </div>;
}

function SkuPicker({ value, options, change }: { value: string; options: string[]; change: (value: string) => void }) {
  return <select value={value} className={selectInput} onChange={e => change(e.target.value)}>
    <option value="">请选择变体</option>
    {value && !options.includes(value) && <option value={value}>{value}（已失效）</option>}
    {options.map(sku => <option key={sku} value={sku}>{sku}</option>)}
  </select>;
}
