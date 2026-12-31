'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { ClipboardCheck, Download, Package, Search, ShieldCheck, Tag } from 'lucide-react';
import type { CatalogProduct } from 'shared/catalog-workspace';
import { checkWildberriesToken } from 'shared/wildberries-preview';
import {
  wbListingRequest, wbSubjectSearch, type WbAttributeRule, type WbListingDraft, type WbListingRequest, type WbListingResult,
  type WbParent, type WbSubject, type WbSubjectSearch, type WbSubjectTarget,
} from 'shared/wildberries-listing';
import { Field, selectInput, textArea } from '@/components/catalog-workspace/fields';
import { CatalogPicker, catalogOriginLabel } from '@/components/catalog-workspace/catalog-picker';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { api } from '@/lib/api';
import { loadDashboardSession } from '@/lib/dashboard-session';
import { currentWbOwner } from './catalog-copy';
import { matchingWbListingSource, parseWbListingSource, type WbListingSource } from './listing-handoff';

type Connection = Pick<WbListingRequest, 'region' | 'environment' | 'token'>;
type DiscardConnection<T> = T extends Connection ? Omit<T, keyof Connection> : never;
type Operation = DiscardConnection<WbListingRequest>;
type Details = Extract<WbListingResult, { kind: 'attributes' }>;
type Preflight = Extract<WbListingResult, { kind: 'preflight' }>;
type Search = { query: WbSubjectSearch; rows: WbSubject[]; next: number | null };
type State = Omit<WbListingDraft, 'attributes'>;

const baseDraft: State = {
  title: '', description: '', vendorCode: '', brand: '', sizeApplies: null, technicalSize: '', russianSize: '',
  barcode: '', packagingReviewed: false, coverIndex: null, mediaReviewed: false,
};
const requestOptions = {
  cache: 'no-store', noCache: true, noAuthRedirect: true, redirect: 'error', timeoutMs: 10_000,
} as const;
const fieldLength = (value: string) => Array.from(value).length;

function downloadChecklist(result: Preflight) {
  const { checkedAt, region, environment, source, subject, draft, structure, package: packaging, cover, issues } = result;
  const json = JSON.stringify({
    report: 'SS ERP · Wildberries 刊登预检', previewOnly: true, sentToWildberries: false,
    checkedAt, region, environment, source, subject, draft, structure, packaging, cover, issues,
  }, null, 2);
  const url = URL.createObjectURL(new Blob([json], { type: 'application/json;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'ss-erp-wildberries-preflight.json';
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 2000);
}

function ResultPanel({ result }: { result: Preflight }) {
  const { source: box, wb } = result.package;
  return <Card className="min-w-0 space-y-4 p-4 sm:p-6">
    <header className="flex min-w-0 flex-wrap items-start justify-between gap-3">
      <div className="space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="flex items-center gap-2 font-semibold">
            <ClipboardCheck className="h-4 w-4 text-primary" aria-hidden="true" />刊登预检结果
          </h2>
          <Badge role="status" variant={result.structure === 'ready' ? 'success' : 'destructive'}>
            {result.structure === 'ready' ? '结构检查完成' : '需修改输入'}</Badge>
          <Badge variant="outline">未发送</Badge>
        </div>
        <p className="text-sm leading-6 text-muted-foreground">
          {result.subject.parentName} / {result.subject.subjectName} · {result.subject.subjectID}
        </p>
      </div>
      <Button variant="outline" type="button" onClick={() => downloadChecklist(result)}>
        <Download className="h-4 w-4" aria-hidden="true" />下载离线清单
      </Button>
    </header>
    <div className="grid min-w-0 gap-3 rounded-md border p-3 text-sm [overflow-wrap:anywhere] sm:grid-cols-2">
      <div>
        <h3 className="font-medium">目标文案和规格</h3>
        <p lang="ru" className="mt-1 font-medium">{result.draft.title || '标题未填写'}</p>
        <p lang="ru" className="mt-1 whitespace-pre-wrap text-muted-foreground">{result.draft.description || '描述未填写'}</p>
        <p className="mt-2 text-xs text-muted-foreground">{[result.draft.vendorCode, result.source.variantLabel,
          result.draft.technicalSize && '生产尺码 ' + result.draft.technicalSize,
          result.draft.russianSize && '俄罗斯尺码 ' + result.draft.russianSize].filter(Boolean).join(' · ')}</p>
      </div>
      <div>
        <h3 className="font-medium">包装与图片候选</h3>
        <p className="mt-1 text-muted-foreground">
          {[box.lengthMm, box.widthMm, box.heightMm].map(value => value ?? '—').join(' × ')} mm · {box.weightG ?? '—'} g
        </p>
        <p className="mt-1">{wb ? [wb.length, wb.width, wb.height].join(' × ') + ' cm · ' + wb.weightBrutto + ' kg' : 'WB 包装数值待确认'}</p>
        <p className="mt-2 text-xs text-muted-foreground">{result.cover ? '主图候选 ' + (result.cover.index + 1) + ' · 未检查文件' : '未选择主图候选'}</p>
      </div>
    </div>
    <div className="grid min-w-0 gap-4 lg:grid-cols-2">
      {(['error', 'review', 'notice'] as const).map(level => {
        const matches = result.issues.filter(issue => issue.level === level);
        if (!matches.length) return null;
        return <div className="min-w-0 space-y-2" key={level}>
          <h3 className="text-sm font-semibold">{level === 'error' ? '需修改' : level === 'review' ? '需人工核对' : '换算说明'}</h3>
          <ul className="space-y-1.5 text-sm leading-6 text-muted-foreground">
            {matches.map((issue, index) => <li key={issue.code + ':' + index} className="rounded-md bg-muted/60 px-3 py-2 [overflow-wrap:anywhere]">{issue.label}</li>)}
          </ul>
        </div>;
      })}
    </div>
  </Card>;
}

export function WbListingPage() {
  const raw = useSearchParams();
  const source = useMemo(() => parseWbListingSource(raw), [raw]);
  const sourceKey = source.kind === 'product' ? source.productId + ':' + source.revision : source.kind;
  const [owner, setOwner] = useState<string | null>();
  const [checking, setChecking] = useState(true);
  const controller = useRef<AbortController | null>(null);
  const verify = useCallback(async () => {
    if (document.visibilityState === 'hidden') return;
    controller.current?.abort();
    const next = new AbortController();
    controller.current = next;
    setChecking(true);
    const current = currentWbOwner(await loadDashboardSession({ ...requestOptions, signal: next.signal }));
    if (next.signal.aborted) return;
    setOwner(current);
    setChecking(false);
  }, []);

  useEffect(() => {
    const hide = () => {
      controller.current?.abort();
      setChecking(true);
    };
    const visibility = () => {
      if (document.visibilityState === 'hidden') hide();
      else void verify();
    };
    void verify();
    window.addEventListener('focus', verify);
    window.addEventListener('pagehide', hide);
    window.addEventListener('pageshow', verify);
    document.addEventListener('visibilitychange', visibility);
    return () => {
      controller.current?.abort();
      window.removeEventListener('focus', verify);
      window.removeEventListener('pagehide', hide);
      window.removeEventListener('pageshow', verify);
      document.removeEventListener('visibilitychange', visibility);
    };
  }, [verify]);

  return <div className="min-w-0 space-y-4">
    {checking && <Card className="p-4 text-sm text-muted-foreground" role="status">正在确认当前 ERP 账号…</Card>}
    {!checking && !owner && <Card className="space-y-3 p-4 sm:p-6">
      <h2 className="font-semibold">刊登预检</h2>
      <p role="alert" className="text-sm text-muted-foreground">请用 ERP 主账号登录，或重新检查会话。</p>
      <Button type="button" variant="outline" size="sm" onClick={() => void verify()}>重新检查</Button>
    </Card>}
    {owner && <div hidden={checking}><WbListingEntry key={owner + ':' + sourceKey} owner={owner}
      recheckAccount={verify} source={source} /></div>}
  </div>;
}

function WbListingEntry({ owner, recheckAccount, source }: {
  owner: string; recheckAccount: () => Promise<void>; source: WbListingSource;
}) {
  const [loaded, setLoaded] = useState<CatalogProduct | null>();
  useEffect(() => {
    if (source.kind !== 'product') return;
    const cancel = new AbortController();
    const options = { ...requestOptions, signal: cancel.signal };
    void (async () => {
      try {
        const res = await api.get<CatalogProduct>('/api/catalog-workspace/' + source.productId, {
          ...options, headers: { 'x-catalog-owner-id': owner },
        });
        if (cancel.signal.aborted) return;
        if (currentWbOwner(await loadDashboardSession(options)) !== owner) {
          if (!cancel.signal.aborted) {
            setLoaded(null);
            void recheckAccount();
          }
          return;
        }
        if (!cancel.signal.aborted) setLoaded(res.code === 1 ? matchingWbListingSource(res.data, source) : null);
      } catch {
        if (!cancel.signal.aborted) setLoaded(null);
      }
    })();
    return () => cancel.abort();
  }, [source, owner, recheckAccount]);
  if (source.kind === 'product' && loaded === undefined) {
    return <Card className="p-4 text-sm text-muted-foreground" role="status">正在核对当前账号的商品和版本…</Card>;
  }
  const issue = source.kind === 'invalid' ? '商品链接无效，请从商品库手动选择。' : source.kind === 'product' && !loaded
    ? '链接对应的商品或版本不可用，请从当前商品库手动选择。' : '';
  return <div className="min-w-0 space-y-4">
    {issue && <p role="status" className="rounded-md border bg-card px-4 py-3 text-sm text-muted-foreground">{issue}</p>}
    <WbListingForm owner={owner} recheckAccount={recheckAccount} initialProduct={loaded ?? null} />
  </div>;
}

function WbListingForm({ owner, recheckAccount, initialProduct }: {
  owner: string; recheckAccount: () => Promise<void>; initialProduct: CatalogProduct | null;
}) {
  const [region, setRegion] = useState<Connection['region']>('cn');
  const [environment, setEnvironment] = useState<Connection['environment']>('sandbox');
  const [tokenReady, setTokenReady] = useState(false);
  const [product, setProduct] = useState<CatalogProduct | null>(initialProduct);
  const [variantKey, setVariantKey] = useState<string | null>(null);
  const [selecting, setSelecting] = useState(!initialProduct);
  const [editor, setEditor] = useState<State>(baseDraft);
  const [values, setValues] = useState<Record<number, string>>({});
  const [parents, setParents] = useState<WbParent[] | null>(null);
  const [parent, setParent] = useState('');
  const [name, setName] = useState('');
  const [search, setSearch] = useState<Search | null>(null);
  const [target, setTarget] = useState<WbSubjectTarget | null>(null);
  const [details, setDetails] = useState<Details | null>(null);
  const [result, setResult] = useState<Preflight | null>(null);
  const [busy, setBusy] = useState<Operation['operation'] | null>(null);
  const [error, setError] = useState('');
  const token = useRef<HTMLInputElement | null>(null);
  const active = useRef<AbortController | null>(null);
  const variant = product?.variants.find(item => item.key === variantKey);
  const measurements = product && (variant?.packaging ?? (!product.variants.length ? product.packaging : null));

  function discardRequest() {
    active.current?.abort();
    active.current = null;
    setBusy(null);
    setError('');
    setResult(null);
  }

  function clearSelection() {
    setTarget(null); setDetails(null); setValues({});
  }

  function clearConnection() {
    discardRequest(); clearSelection(); setParents(null); setParent(''); setSearch(null);
  }

  useEffect(() => {
    const hide = () => { if (document.visibilityState === 'hidden') discardRequest(); };
    const leave = () => {
      if (token.current) token.current.value = '';
      setTokenReady(false);
      clearConnection();
    };
    document.addEventListener('visibilitychange', hide);
    window.addEventListener('pagehide', leave);
    return () => {
      document.removeEventListener('visibilitychange', hide);
      window.removeEventListener('pagehide', leave);
      active.current?.abort();
    };
  }, []);

  async function call(operation: Operation, use: (data: WbListingResult) => void) {
    if (!token.current || active.current) return;
    setError('');
    const credential = token.current.value.trim();
    const parsed = wbListingRequest.safeParse({ ...operation, region, environment, token: credential });
    if (!parsed.success) { setError('请检查输入、连接和当前类目。'); return; }
    const checked = checkWildberriesToken(credential, environment, 'check-content');
    if (!checked.ok) { setError(checked.message); return; }
    const controller = new AbortController();
    active.current = controller;
    setBusy(operation.operation);
    try {
      const options = { ...requestOptions, signal: controller.signal };
      if (currentWbOwner(await loadDashboardSession(options)) !== owner) {
        if (!controller.signal.aborted) void recheckAccount();
        return;
      }
      if (controller.signal.aborted) return;
      const response = await api.post<WbListingResult>('/api/wildberries/listing', parsed.data, {
        ...options, timeoutMs: 25_000, headers: { 'x-catalog-owner-id': owner },
      });
      if (controller.signal.aborted) return;
      if (currentWbOwner(await loadDashboardSession(options)) !== owner) {
        if (!controller.signal.aborted) void recheckAccount();
        return;
      }
      if (controller.signal.aborted) return;
      if (response.code !== 1 || !response.data) {
        setError(response.msg || '暂时无法完成 WB 读取，请稍后重试。');
        return;
      }
      use(response.data);
    } catch {
      if (!controller.signal.aborted) setError('暂时无法完成 WB 读取，请稍后重试。');
    } finally {
      if (active.current === controller) { active.current = null; setBusy(null); }
    }
  }

  function loadParents() {
    void call({ operation: 'parents' }, data => { if (data.kind === 'parents') setParents(data.rows); });
  }

  function findSubjects(raw: WbSubjectSearch) {
    const query = wbSubjectSearch.safeParse(raw);
    if (!query.success) { setError('请选择父类目，或输入至少两个字符。'); return; }
    clearSelection();
    setSearch(null); setResult(null);
    void call({ operation: 'subjects', search: query.data }, data => {
      if (data.kind === 'subjects') setSearch({ query: query.data, rows: data.rows, next: data.nextOffset });
    });
  }

  function pickSubject(subject: WbSubject) {
    if (!search || busy) return;
    clearSelection(); setResult(null);
    const next = { subjectId: subject.subjectID, parentId: subject.parentID, search: search.query };
    void call({ operation: 'attributes', target: next }, data => {
      if (data.kind === 'attributes') { setDetails(data); setTarget(next); }
    });
  }

  function chooseProduct(next: CatalogProduct) {
    discardRequest(); clearSelection(); setSearch(null); setName('');
    setProduct(next); setVariantKey(null); setEditor(baseDraft); setSelecting(false);
  }

  function edit<K extends keyof State>(field: K, value: State[K]) {
    setEditor(current => ({ ...current, [field]: value }));
    setResult(null);
  }

  function preflight() {
    if (!product || !target || !details || (product.variants.length > 0 && !variant)) return;
    const attributes: WbListingDraft['attributes'] = [];
    for (const rule of details.rules) {
      const raw = values[rule.charcID]?.trim();
      if (!raw || rule.existNamedField !== false) continue;
      if (rule.charcType === 1) attributes.push({ id: rule.charcID, value: raw.split(/\r?\n/u).map(value => value.trim()).filter(Boolean) });
      else if (rule.charcType === 4) {
        attributes.push({ id: rule.charcID, value: /^-?\d+(?:[.,]\d+)?$/u.test(raw) ? Number(raw.replace(',', '.')) : raw });
      }
    }
    setResult(null);
    void call({
      operation: 'preflight', target, productId: product.id, revision: product.revision,
      variantKey: variant?.key ?? null, draft: { ...editor, attributes },
    }, data => { if (data.kind === 'preflight') {
      setResult(data);
      setDetails({ kind: 'attributes', subject: data.subject, rules: data.rules });
    } });
  }

  function attributeField(rule: WbAttributeRule) {
    const label = rule.name + (rule.unitName ? ' (' + rule.unitName + ')' : '') + (rule.required ? ' · 必填' : '');
    return <Field key={rule.charcID} title={label} help={rule.charcType === 1
      ? '每行一个值。最多 ' + Math.min(rule.maxCount || 20, 20) + ' 项。' : '按所示单位填写一个数字。'}>
      {rule.charcType === 1
        ? <textarea className={textArea + ' min-h-16'} maxLength={1800} value={values[rule.charcID] ?? ''} onChange={event => {
          setValues(current => ({ ...current, [rule.charcID]: event.target.value })); setResult(null);
        }} />
        : <Input inputMode="decimal" maxLength={70} value={values[rule.charcID] ?? ''} onChange={event => {
          setValues(current => ({ ...current, [rule.charcID]: event.target.value })); setResult(null);
        }} />}
    </Field>;
  }

  const onlyFields = (details?.rules ?? []).filter(rule => rule.existNamedField === false && [1, 4].includes(rule.charcType));
  const dedicated = (details?.rules ?? []).filter(rule => rule.charcType !== 0 && (rule.existNamedField === true
    || (rule.required && (rule.existNamedField === undefined || ![1, 4].includes(rule.charcType)))));
  const canCheck = Boolean(product && (!product.variants.length || variant) && target && tokenReady);

  return <div className="min-w-0 space-y-4">
    <Card className="min-w-0 space-y-2 p-4 sm:p-6">
      <p className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
        <ShieldCheck className="h-3.5 w-3.5 text-primary" aria-hidden="true" />本机预检</p>
      <h2 className="text-xl font-semibold tracking-tight">俄语刊登预检</h2>
      <p className="max-w-2xl text-sm leading-6 text-muted-foreground">
        从商品库选择一件商品和一个规格，核对 WB 官方目录、俄语文案与实物资料。可下载清单供运营复核。预检不会创建商品、上传图片或写入平台。
      </p>
    </Card>

    <div className="grid min-w-0 items-start gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <Card className="min-w-0 space-y-3 p-4 sm:p-6">
        <h2 className="flex items-center gap-2 font-semibold"><Package className="h-4 w-4 text-primary" aria-hidden="true" />1. 商品与规格</h2>
        {!selecting && product ? <>
          <div className="min-w-0 rounded-md border p-3 [overflow-wrap:anywhere]">
            <p className="font-medium">{product.title}</p>
            <p className="mt-1 text-xs text-muted-foreground">{[catalogOriginLabel(product), product.brand, product.internalSku,
              '版本 ' + product.revision].filter(Boolean).join(' · ')}</p>
            {product.description && <details className="mt-2 text-sm text-muted-foreground">
              <summary className="cursor-pointer">查看原始描述</summary>
              <p className="mt-2 whitespace-pre-wrap">{product.description}</p>
            </details>}
          </div>
          <Button type="button" size="sm" variant="outline" onClick={() => setSelecting(true)}>更换商品</Button>
          {product.variants.length > 0 && <Field title="选择商品库规格" help="每次检查一个规格。原始选项仅供核对。">
            <select className={selectInput} value={variantKey ?? ''} onChange={event => {
              discardRequest(); clearSelection(); setSearch(null); setVariantKey(event.target.value || null);
              setEditor(current => ({ ...current, sizeApplies: null, technicalSize: '', russianSize: '', barcode: '',
                packagingReviewed: false, coverIndex: null, mediaReviewed: false }));
            }}>
              <option value="">请选择</option>
              {product.variants.map(item => <option key={item.key} value={item.key}>{item.label}{item.internalSku && ' · ' + item.internalSku}</option>)}
            </select>
          </Field>}
          {variant && variant.options.length > 0 && <p className="text-xs text-muted-foreground [overflow-wrap:anywhere]">{variant.options.map(option => option.name + ' ' + option.value).join(' · ')}</p>}
          {measurements && <p className="text-xs text-muted-foreground">包装资料 {[
            measurements.lengthMm ?? '—', measurements.widthMm ?? '—', measurements.heightMm ?? '—',
          ].join(' × ')} mm · {measurements.weightG ?? '—'} g</p>}
        </> : <>
          <CatalogPicker choose={chooseProduct} label="选择商品" disabled={Boolean(busy)} />
          {product && <Button type="button" size="sm" variant="ghost" onClick={() => setSelecting(false)}>保留当前商品</Button>}
        </>}
      </Card>

      <Card className="min-w-0 space-y-3 p-4 sm:p-6">
        <h2 className="flex items-center gap-2 font-semibold"><Tag className="h-4 w-4 text-primary" aria-hidden="true" />2. 官方叶类目</h2>
        <div className="grid min-w-0 gap-3 sm:grid-cols-2">
          <Field title="连接站点"><select className={selectInput} value={region} onChange={event => {
            setRegion(event.target.value === 'ru' ? 'ru' : 'cn'); clearConnection();
            if (token.current) token.current.value = ''; setTokenReady(false);
          }}><option value="cn">中国站</option><option value="ru">俄罗斯站</option></select></Field>
          <Field title="环境"><select className={selectInput} value={environment} onChange={event => {
            setEnvironment(event.target.value === 'live' ? 'live' : 'sandbox'); clearConnection();
            if (token.current) token.current.value = ''; setTokenReady(false);
          }}><option value="sandbox">沙箱 · Test</option><option value="live">正式 · 只读 Base</option></select></Field>
        </div>
        <Field title="WB Content 令牌" help="仅在当前页面使用，切换站点或环境会清空。正式 Base 需 Content 只读权限。">
          <Input ref={token} type="password" autoComplete="off" spellCheck={false} maxLength={8192} onChange={event => {
            setTokenReady(Boolean(event.target.value.trim())); clearConnection();
          }} />
        </Field>
        <div className="flex flex-wrap gap-2">
          <Button type="button" size="sm" variant="outline" disabled={!tokenReady || Boolean(busy)} onClick={loadParents}>
            {busy === 'parents' ? '正在读取…' : '读取父类目'}
          </Button>
          {parents && <span className="self-center text-xs text-muted-foreground">已返回 {parents.length} 个父类目</span>}
        </div>
        <form className="min-w-0 space-y-2" onSubmit={event => {
          event.preventDefault(); findSubjects({ name: name.trim() || undefined, parentId: parent ? Number(parent) : undefined, offset: 0 });
        }}>
          {parents && <Field title="父类目筛选"><select className={selectInput} value={parent} onChange={event => {
            discardRequest(); setParent(event.target.value); setSearch(null); clearSelection();
          }}><option value="">不限定</option>
            {parents.map(item => <option key={item.id} disabled={!item.isVisible} value={item.id}>
              {item.name}{item.isVisible ? '' : ' · 平台未公开'}</option>)}</select></Field>}
          <div className="flex min-w-0 flex-wrap items-end gap-2">
            <Field title="搜索叶类目" className="min-w-[min(100%,12rem)] grow"><Input value={name} maxLength={80}
              placeholder="输入已知商品用语"
              onChange={event => { discardRequest(); setName(event.target.value); setSearch(null); clearSelection(); }} /></Field>
            <Button type="submit" size="sm" variant="outline" disabled={!tokenReady || Boolean(busy) || (!parent && fieldLength(name.trim()) < 2)}>
              <Search className="h-4 w-4" aria-hidden="true" />{busy === 'subjects' ? '正在搜索…' : '搜索'}
            </Button>
          </div>
        </form>
        {search && <div className="space-y-2">
          {search.rows.length > 0 ? <ul aria-label="叶类目搜索结果" className="max-h-64 divide-y overflow-y-auto rounded-md border">
            {search.rows.map(subject => <li key={subject.subjectID} className="flex min-w-0 flex-wrap items-center justify-between gap-2 p-2.5 text-sm">
              <div className="min-w-0 [overflow-wrap:anywhere]">
                <p>{subject.subjectName}</p><p className="text-xs text-muted-foreground">{subject.parentName} · {subject.subjectID}</p>
              </div>
              <Button type="button" variant="outline" size="sm" disabled={Boolean(busy)}
                aria-label={'选择叶类目 ' + subject.subjectName + ' ' + subject.subjectID} aria-pressed={target?.subjectId === subject.subjectID}
                onClick={() => pickSubject(subject)}>{target?.subjectId === subject.subjectID ? '已选择' : '选择'}</Button>
            </li>)}
          </ul> : <p className="text-sm text-muted-foreground">没有匹配的叶类目，可换个用语再查。</p>}
          {(search.query.offset > 0 || search.next !== null) && <div className="flex flex-wrap gap-2">
            <Button type="button" size="sm" variant="ghost" disabled={Boolean(busy) || search.query.offset === 0}
              onClick={() => findSubjects({ ...search.query, offset: search.query.offset - 20 })}>上一页</Button>
            <Button type="button" size="sm" variant="outline" disabled={Boolean(busy) || search.next === null}
              onClick={() => findSubjects({ ...search.query, offset: search.next ?? 0 })}>下一页</Button>
          </div>}
        </div>}
        {busy === 'attributes' && <p role="status" className="text-sm text-muted-foreground">正在核对叶类目并读取属性…</p>}
        {details && <p className="rounded-md bg-muted px-3 py-2 text-sm [overflow-wrap:anywhere]">已选 {details.subject.parentName} / {details.subject.subjectName} · {details.subject.subjectID}</p>}
      </Card>
    </div>

    <Card className="min-w-0 space-y-4 p-4 sm:p-6">
      <h2 className="font-semibold">3. 俄语文案与刊登资料</h2>
      <p className="text-sm leading-6 text-muted-foreground">使用已核对的事实。把相关用语写进自然句子，描述中避免标签、搜索词列表、竞品和联系方式。</p>
      <fieldset className="grid min-w-0 gap-3 sm:grid-cols-2" disabled={Boolean(busy)}>
        <Field title="俄语标题" help={fieldLength(editor.title) + ' / 60 字符'}>
          <Input lang="ru" value={editor.title} maxLength={500} onChange={event => edit('title', event.target.value)} />
        </Field>
        <Field title="WB 卖家货号" help="卡级货号，最多 72 字符。需核对店铺内唯一。">
          <Input value={editor.vendorCode} maxLength={255} onChange={event => edit('vendorCode', event.target.value)} />
        </Field>
        <Field title="俄语描述" className="sm:col-span-2" help={fieldLength(editor.description) + ' 字符 · 类目具体上限以 WB 卖家后台为准'}>
          <textarea lang="ru" className={textArea} value={editor.description} maxLength={5500} onChange={event => edit('description', event.target.value)} />
        </Field>
        <Field title="品牌" help="按商品标识及授权填写。" >
          <Input value={editor.brand} maxLength={255} onChange={event => edit('brand', event.target.value)} />
        </Field>
        <Field title="包装条码" help="按实物录入，保留前导零。不是内部 SKU 或尺码 ID。">
          <Input value={editor.barcode} maxLength={100} onChange={event => edit('barcode', event.target.value)} />
        </Field>
        <Field title="是否有尺码" help="按商品实物和叶类目要求选择。">
          <select className={selectInput} value={editor.sizeApplies === null ? '' : editor.sizeApplies ? 'sized' : 'no-size'}
            onChange={event => {
              const value = event.target.value;
              setEditor(current => ({ ...current, sizeApplies: value === 'sized' ? true : value === 'no-size' ? false : null,
                ...(value === 'sized' ? {} : { technicalSize: '', russianSize: '' }) }));
              setResult(null);
            }}>
            <option value="">待确认</option>
            <option value="sized">有尺码</option>
            <option value="no-size">无尺码</option>
          </select>
        </Field>
        {editor.sizeApplies && <>
          <Field title="生产尺码"><Input value={editor.technicalSize} maxLength={80} onChange={event => edit('technicalSize', event.target.value)} /></Field>
          <Field title="俄罗斯尺码" help="按实际规格和适用尺码表填写，不自动换算。"><Input value={editor.russianSize} maxLength={80} onChange={event => edit('russianSize', event.target.value)} /></Field>
        </>}
        <label className="flex items-start gap-2 text-sm sm:col-span-2">
          <input type="checkbox" className="mt-1" checked={editor.packagingReviewed} disabled={!measurements} onChange={event => edit('packagingReviewed', event.target.checked)} />
          我已核对选中规格的实测包装尺寸和毛重
        </label>
        <Field title="主图候选" help="只读取商品库的地址文本，不下载或上传。">
          <select className={selectInput} disabled={!product?.images.length} value={editor.coverIndex ?? ''} onChange={event => {
            setEditor(current => ({ ...current, coverIndex: event.target.value ? Number(event.target.value) : null, mediaReviewed: false }));
            setResult(null);
          }}><option value="">请选择</option>
            {product?.images.map((url, index) => <option key={url} value={index}>图片候选 {index + 1}</option>)}</select>
        </Field>
        <label className="flex items-start gap-2 self-center text-sm">
          <input type="checkbox" className="mt-1" checked={editor.mediaReviewed} disabled={editor.coverIndex === null}
            onChange={event => edit('mediaReviewed', event.target.checked)} />我已核对该主图候选与商品相符
        </label>
        {editor.coverIndex !== null && product?.images[editor.coverIndex] && <p className="text-xs text-muted-foreground [overflow-wrap:anywhere] sm:col-span-2">
          {product.images[editor.coverIndex]}</p>}
      </fieldset>

      <div className="space-y-3 border-t pt-4">
        <h3 className="text-sm font-semibold">类目属性</h3>
        {!details && <p className="text-sm text-muted-foreground">选择叶类目后显示当前官方属性。</p>}
        {details && !onlyFields.length && <p className="text-sm text-muted-foreground">没有可直接录入的普通字段。请在 WB 卖家后台核对类目要求。</p>}
        <fieldset className="grid min-w-0 gap-3 sm:grid-cols-2" disabled={Boolean(busy)}>
          {onlyFields.filter(rule => rule.required).map(attributeField)}
        </fieldset>
        {onlyFields.some(rule => !rule.required) && <details className="space-y-3 rounded-md border p-3">
          <summary className="cursor-pointer text-sm font-medium">选填属性</summary>
          <fieldset className="grid min-w-0 gap-3 sm:grid-cols-2" disabled={Boolean(busy)}>
            {onlyFields.filter(rule => !rule.required).map(attributeField)}
          </fieldset>
        </details>}
        {dedicated.length > 0 && <p className="text-xs leading-5 text-muted-foreground [overflow-wrap:anywhere]">
          下列字段需在 WB 卖家后台单独核对。{dedicated.map(rule => rule.name).join('、')}</p>}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" disabled={!canCheck || Boolean(busy)} onClick={preflight}>
          <ClipboardCheck className="h-4 w-4" aria-hidden="true" />{busy === 'preflight' ? '正在预检…' : '运行刊登预检'}</Button>
        {busy && <Button type="button" size="sm" variant="outline" onClick={discardRequest}>取消本次读取</Button>}
      </div>
      {!canCheck && <p className="text-xs text-muted-foreground">先选择商品、对应规格和官方叶类目。</p>}
      {error && <p role="alert" className="rounded-md bg-muted p-3 text-sm text-destructive">{error}</p>}
    </Card>
    {result && <ResultPanel result={result} />}
  </div>;
}
