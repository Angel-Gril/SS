'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowRight, CheckCircle2, ExternalLink, Loader2, Package, Plug, ShoppingCart, Tags, Trash2, Warehouse } from 'lucide-react';
import {
  checkWildberriesToken, wildberriesCategory, wildberriesPageSize,
  type WildberriesChangePreview, type WildberriesChangeResult, type WildberriesLabel,
  type WildberriesPreview, type WildberriesRequest,
} from 'shared/wildberries-preview';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { SelectMenu } from '@/components/ui/select-menu';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { ChangeDialog, LabelDialog, PriceRows, StockRows, type ChangeTarget } from '@/components/wildberries/operation-panels';
import { api } from '@/lib/api';
import { loadDashboardSession } from '@/lib/dashboard-session';
import { currentWbOwner } from './catalog-copy';
import { WbCatalogCopy } from './catalog-copy-dialog';

const regions = [{ value: 'cn', label: '中国站 · .cn' }, { value: 'ru', label: '俄罗斯站 · .ru' }];
const environments = [{ value: 'sandbox', label: '沙箱 · Test' }, { value: 'live', label: '正式 · Base' }];
const tabs = {
  cards: { name: '商品卡', icon: Package, check: 'check-content', description: '按更新时间升序读取商品卡，不含回收站。' },
  prices: { name: '价格与折扣', icon: Tags, check: 'check-prices', description: '展示平台币种和各尺码价格。未带服务密钥的正式 Base 价格接口每 15 分钟最多一次。' },
  inventory: { name: '仓库与库存', icon: Warehouse, check: 'check-marketplace', description: '读取卖家仓和指定尺码库存。没有库存记录与可售数量为零分别显示。' },
  orders: { name: 'FBS 订单', icon: ShoppingCart, check: 'check-marketplace', description: '查看最近 7 天 FBS 配货单、卖家和 WB 状态。已有配货或配送中的订单才可能取得面单。' },
} as const;
type Tab = keyof typeof tabs;
type ExistingPage = Extract<WildberriesPreview, { kind: 'cards' | 'orders' }>;
type MainResult = Extract<WildberriesPreview, { kind: 'cards' | 'orders' | 'prices' | 'stocks' }>;
type WarehouseRow = Extract<WildberriesPreview, { kind: 'warehouses' }>['rows'][number];
type Check = Extract<WildberriesPreview, { kind: 'check' }>;
type Credentials = Pick<WildberriesRequest, 'region' | 'environment' | 'token'>;
type RequestBody<T = WildberriesRequest> = T extends Credentials ? Omit<T, keyof Credentials> : never;
const formatTime = (value: string | number) => new Date(value).toLocaleString('zh-CN', { hour12: false });

function readId(raw: string | null | undefined) {
  if (!raw || !/^[1-9]\d{0,15}$/u.test(raw.trim())) return null;
  const id = Number(raw);
  return Number.isSafeInteger(id) ? id : null;
}
function readQuery() {
  const params = new URLSearchParams(window.location.search);
  const value = params.get('tab');
  return {
    tab: value === 'prices' || value === 'orders' || value === 'inventory' ? value : 'cards',
    nmId: readId(params.get('nmId')),
    chrtIds: params.get('chrtIds')?.slice(0, 400) ?? '',
  } as const;
}

export default function WildberriesWorkbench({ workspaceTab }: { workspaceTab?: Tab }) {
  const router = useRouter();
  const [region, setRegion] = useState<WildberriesRequest['region']>('cn');
  const [environment, setEnvironment] = useState<WildberriesRequest['environment']>('sandbox');
  const [tab, setTab] = useState<Tab>(workspaceTab ?? 'cards');
  const [filled, setFilled] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<MainResult | null>(null);
  const [catalogOwner, setCatalogOwner] = useState<string | null>(null);
  const [check, setCheck] = useState<Check | null>(null);
  const [page, setPage] = useState(1);
  const [priceFilter, setPriceFilter] = useState('');
  const [warehouses, setWarehouses] = useState<WarehouseRow[]>([]);
  const [loadedWarehouses, setLoadedWarehouses] = useState(false);
  const [warehouseId, setWarehouseId] = useState('');
  const [sizes, setSizes] = useState('');
  const [orderCursor, setOrderCursor] = useState<{ next: number; until: number }>();
  const [label, setLabel] = useState<WildberriesLabel | null>(null);
  const [changeTarget, setChangeTarget] = useState<ChangeTarget | null>(null);
  const [plan, setPlan] = useState<WildberriesChangePreview | null>(null);
  const [receipt, setReceipt] = useState<WildberriesChangeResult | null>(null);
  const [recheckId, setRecheckId] = useState('');
  const [recheck, setRecheck] = useState<WildberriesChangeResult | null>(null);
  const field = useRef<HTMLInputElement>(null);
  const pending = useRef<AbortController | null>(null);
  const recheckDetails = useRef<HTMLDetailsElement>(null);
  const selected = tabs[tab];
  const category = wildberriesCategory(selected.check);
  const sandbox = environment === 'sandbox';
  const chosen = warehouses.find(row => String(row.id) === warehouseId);
  const rawSizeIds = sizes.trim().split(/[\s,，]+/u).filter(Boolean);
  const sizeIds = rawSizeIds.map(readId).filter((id): id is number => id !== null);
  const validSizes = sizeIds.length === rawSizeIds.length && sizeIds.length >= 1 && sizeIds.length <= 20
    && new Set(sizeIds).size === sizeIds.length;

  function closeChange(returnReceipt = false) {
    if (returnReceipt && plan?.changeId && plan.changeId === recheckId) {
      if (recheckDetails.current) recheckDetails.current.open = true;
      if (receipt) setRecheck(receipt);
    }
    setChangeTarget(null);
    setPlan(null);
    setReceipt(null);
    setError('');
  }

  function reset(clearToken: boolean) {
    pending.current?.abort();
    pending.current = null;
    if (clearToken && field.current) field.current.value = '';
    setFilled(Boolean(field.current?.value.trim()));
    setBusy(false);
    setResult(null);
    setCatalogOwner(null);
    setError('');
    setCheck(null);
    setWarehouses([]);
    setLoadedWarehouses(false);
    setWarehouseId('');
    setOrderCursor(undefined);
    setLabel(null);
    setRecheckId('');
    setRecheck(null);
    closeChange();
    setPage(1);
  }

  useEffect(() => {
    const discard = () => reset(true);
    const locationChanged = () => {
      const current = workspaceTab ? { tab: workspaceTab, nmId: null, chrtIds: '' } : readQuery();
      reset(false);
      setTab(current.tab);
      setPriceFilter(current.nmId ? String(current.nmId) : '');
      setSizes(current.chrtIds);
    };
    locationChanged();
    window.addEventListener('popstate', locationChanged);
    window.addEventListener('pagehide', discard);
    return () => {
      window.removeEventListener('popstate', locationChanged);
      window.removeEventListener('pagehide', discard);
      pending.current?.abort();
    };
  }, [workspaceTab]);

  function choose(next: Tab, related?: { nmId?: number; chrtIds?: number[] }) {
    if (tab === next && !related) return;
    if (workspaceTab) {
      if (next !== 'prices' && next !== 'inventory') return;
      // Platform route changes always clear the token. An item number is not a URL parameter.
      reset(true);
      router.push('/wildberries/' + next);
      return;
    }
    reset(false);
    setTab(next);
    setPriceFilter(related?.nmId ? String(related.nmId) : '');
    setSizes(related?.chrtIds?.join(', ') ?? '');
    const url = new URL(window.location.href);
    url.searchParams.set('tab', next);
    url.searchParams.delete('nmId');
    url.searchParams.delete('chrtIds');
    // Row shortcuts do not expose WB item IDs in browsing history or telemetry.
    window.history.pushState(null, '', url);
  }

  async function perform(action: RequestBody, handle: (data: WildberriesPreview) => void) {
    const token = field.current?.value.trim() ?? '';
    if (pending.current || !token) return;
    setError('');
    const gate = checkWildberriesToken(token, environment, action.operation, 'change' in action ? action.change : undefined);
    if (!gate.ok) {
      setError(gate.message);
      return;
    }
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    try {
      const actor = action.operation === 'cards' ? await loadDashboardSession({
        signal: controller.signal, noCache: true, cache: 'no-store', timeoutMs: 10_000, redirect: 'error',
      }).then(currentWbOwner) : null;
      if (controller.signal.aborted) return;
      const response = await api.post<WildberriesPreview>('/api/wildberries/preview', {
        ...action, region, environment, token,
      }, { signal: controller.signal, timeoutMs: 60_000, cache: 'no-store', redirect: 'error' });
      if (controller.signal.aborted) return;
      if (response.code !== 1 || !response.data) {
        setError(response.msg || '暂时无法读取 WB 数据。');
        return;
      }
      if (response.data.kind === 'cards') setCatalogOwner(actor);
      handle(response.data);
    } catch {
      if (!controller.signal.aborted) setError(action.operation === 'confirm-change'
        ? '未收到确认回执，请复查原操作，勿重复提交。'
        : '请求超时或网络不可用，请稍后重试。');
    } finally {
      if (pending.current === controller) {
        pending.current = null;
        setBusy(false);
      }
    }
  }

  function load(action?: RequestBody, nextPage = false) {
    const nmId = readId(priceFilter);
    if (!action && tab === 'prices' && priceFilter.trim() && !nmId) {
      setError('请输入有效的 WB 商品编号。');
      return;
    }
    const operation: RequestBody = action ?? (tab === 'prices' ? { operation: 'prices', ...(nmId ? { nmId } : {}) }
      : tab === 'orders' ? { operation: 'orders' } : { operation: 'cards' });
    if (!nextPage) setResult(null);
    void perform(operation, data => {
      if (data.kind !== 'cards' && data.kind !== 'orders' && data.kind !== 'prices') return;
      if (data.kind === 'orders') {
        const cursor = operation.operation === 'orders' ? operation.cursor : undefined;
        setOrderCursor(data.windowEnd ? { next: cursor?.next ?? 0, until: data.windowEnd } : undefined);
      }
      setResult(data);
      setPage(current => nextPage ? current + 1 : 1);
    });
  }

  function loadWarehouseList() {
    setResult(null);
    void perform({ operation: 'warehouses' }, data => {
      if (data.kind !== 'warehouses') return;
      setWarehouses(data.rows);
      setLoadedWarehouses(true);
      if (!data.rows.some(row => String(row.id) === warehouseId)) setWarehouseId('');
    });
  }

  function loadStocks() {
    const id = readId(warehouseId);
    if (!id || !validSizes) return;
    setResult(null);
    void perform({ operation: 'stocks', warehouseId: id, chrtIds: sizeIds }, data => {
      if (data.kind === 'stocks') setResult(data);
    });
  }

  function next() {
    if (result?.kind === 'cards' && result.next) load({ operation: 'cards', cursor: result.next }, true);
    else if (result?.kind === 'orders' && result.next) load({ operation: 'orders', cursor: result.next }, true);
    else if (result?.kind === 'prices' && result.next) load({ operation: 'prices', cursor: result.next }, true);
  }

  function openChange(target: ChangeTarget) {
    setError('');
    setPlan(null);
    setReceipt(null);
    setChangeTarget(target);
  }

  function prepare(value?: number, discount?: number) {
    if (!changeTarget) return;
    let action: RequestBody;
    if (changeTarget.change === 'stock') {
      if (value == null) return;
      const { warehouseId, chrtId, amount: expectedAmount } = changeTarget;
      action = { operation: 'preview-stock-change', warehouseId, chrtId, amount: value, expectedAmount };
    } else {
      const { row } = changeTarget;
      const expectedPrice = row.sizes[0]?.price;
      if (expectedPrice == null) return;
      action = { operation: 'preview-price-change', nmId: row.nmID, currency: row.currencyIsoCode4217,
        expectedPrice, expectedDiscount: row.discount, price: value, discount };
    }
    void perform(action, data => { if (data.kind === 'change-preview') setPlan(data); });
  }

  function advanceChange(confirm: boolean) {
    if (!plan?.changeId || !sandbox) return;
    const args = { change: plan.change, changeId: plan.changeId };
    if (confirm) setRecheckId(plan.changeId);
    void perform(confirm ? { ...args, operation: 'confirm-change', confirm: true } : { ...args, operation: 'inspect-change' }, data => {
      if (data.kind === 'change-result') {
        setReceipt(data);
        if (!['not-sent', 'rejected'].includes(data.state)) setResult(null);
      }
    });
  }

  const Heading = workspaceTab ? 'h2' : 'h1';
  return (
    <div className="min-w-0 space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <Heading className="text-2xl font-semibold tracking-tight">{workspaceTab ? selected.name : 'Wildberries 店铺'}</Heading>
            <Badge variant="secondary">{sandbox ? 'Test 沙箱' : '正式店铺只读'}</Badge>
          </div>
          <p className="mt-1 text-sm text-muted-foreground">检查连接，读取商品、价格、库存和 FBS 订单。ERP 不保存店铺凭据，正式店铺始终只读。</p>
        </div>
        <Button size="sm" variant="outline" asChild>
          <a href={region === 'cn' ? 'https://seller.wildberries.cn/api-integrations' : 'https://seller.wildberries.ru/api-integrations'}
            target="_blank" rel="noopener noreferrer">WB 令牌管理 <ExternalLink className="h-3.5 w-3.5" /></a>
        </Button>
      </div>

      <Card>
        <CardHeader className="p-4 pb-0 sm:p-5 sm:pb-0">
          <div className="flex items-center justify-between gap-2">
            <CardTitle className="text-base">连接设置</CardTitle>
            <Button variant="ghost" size="sm" onClick={() => reset(true)} disabled={!filled && !busy && !result}>
              <Trash2 className="h-3.5 w-3.5" />清空
            </Button>
          </div>
          <CardDescription>令牌仅在当前页临时保留。离页、切换站点或环境时清空。请勿提交个人令牌或服务令牌。</CardDescription>
        </CardHeader>
        <CardContent className="grid grid-cols-2 gap-3 p-4 sm:gap-4 sm:p-5 xl:grid-cols-[180px_220px_minmax(0,1fr)]">
          <div className="grid min-w-0 gap-2">
            <span className="text-sm font-medium">WB 站点</span>
            <SelectMenu value={region} options={regions} ariaLabel="WB 站点" className="w-full"
              onChange={value => { reset(true); setRegion(value === 'ru' ? 'ru' : 'cn'); }} />
          </div>
          <div className="grid min-w-0 gap-2">
            <span className="text-sm font-medium">读取环境</span>
            <SelectMenu value={environment} options={environments} ariaLabel="读取环境" className="w-full" menuClassName="left-auto right-0"
              onChange={value => { reset(true); setEnvironment(value === 'live' ? 'live' : 'sandbox'); }} />
          </div>
          <div className="col-span-2 grid gap-2 xl:col-span-1">
            <Label htmlFor="wb-token" className="leading-5">WB API 令牌</Label>
            <Input id="wb-token" ref={field} type="password" autoComplete="off" spellCheck={false} maxLength={8192}
              className="h-9" placeholder={sandbox ? '粘贴 Test 令牌' : '粘贴只读 Base 令牌'} onChange={() => reset(false)} />
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="gap-3 p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            {!workspaceTab && <nav aria-label="Wildberries 业务" className="flex flex-wrap gap-1 rounded-lg bg-muted p-1">
              {(Object.keys(tabs) as Tab[]).map(value => {
                const item = tabs[value];
                return <Button key={value} size="sm" variant={value === tab ? 'default' : 'ghost'} aria-pressed={value === tab}
                  onClick={() => choose(value)}><item.icon className="h-4 w-4" />{item.name}</Button>;
              })}
            </nav>}
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" size="sm" disabled={!filled || busy}
                onClick={() => void perform(selected.check ? { operation: selected.check } : { operation: 'check-content' }, data => {
                  if (data.kind === 'check') setCheck(data);
                })}>
                <Plug className="h-4 w-4" />测试连接
              </Button>
              <Button size="sm" disabled={!filled || busy} onClick={() => tab === 'inventory' ? loadWarehouseList() : load()}>
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <ArrowRight className="h-4 w-4" />}
                {tab === 'inventory' ? '读取卖家仓' : tab === 'orders' ? '读取 FBS 订单' : tab === 'prices' ? '读取价格' : '读取商品卡'}
              </Button>
            </div>
          </div>
          <CardDescription>
            {sandbox ? '此处使用 WB 测试数据。' : '仅接受已授权的只读 Base 令牌。'}{selected.description}
            {tab !== 'inventory' && '每页最多 ' + wildberriesPageSize + ' 条。'}
            {workspaceTab && tab === 'cards' && ' 切换工作区页面会清除令牌，查询编号需重新填写。'}
          </CardDescription>
          {tab === 'prices' && <div className="grid max-w-sm gap-2">
            <Label htmlFor="wb-price-filter">按 WB 商品编号查询（选填）</Label>
            <Input id="wb-price-filter" inputMode="numeric" maxLength={16} disabled={busy} placeholder="留空按页读取报价"
              value={priceFilter} onChange={e => { setPriceFilter(e.target.value); setResult(null); }} />
          </div>}
          {tab === 'inventory' && loadedWarehouses && (warehouses.length ? <div className="grid gap-3 sm:grid-cols-2">
            <div className="grid gap-2">
              <span className="text-sm font-medium">当前卖家仓</span>
              <SelectMenu value={warehouseId} options={warehouses.map(row => ({
                value: String(row.id), label: row.name + ' · ' + row.id,
                description: row.isDeleting || row.isProcessing ? '处理中' : row.deliveryType === 1 ? 'FBS' : '配送类型 ' + (row.deliveryType ?? '未知'),
              }))} className="w-full" ariaLabel="当前卖家仓" placeholder="选择卖家仓" searchable disabled={busy}
                onChange={value => { setWarehouseId(value); setResult(null); }} />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="wb-size-ids">尺码 ID（chrtId，最多 20 项）</Label>
              <Input id="wb-size-ids" maxLength={400} disabled={busy} placeholder="用逗号分隔，如 123456, 123457" value={sizes}
                onChange={e => { setSizes(e.target.value); setResult(null); }} />
            </div>
            <Button size="sm" variant="outline" disabled={!filled || busy || !chosen || !validSizes}
              onClick={loadStocks} className="justify-self-start"><Warehouse className="h-4 w-4" />读取库存在售量</Button>
          </div> : <p className="text-sm text-muted-foreground">WB 未返回卖家仓。</p>)}
          {sandbox && (tab === 'prices' || tab === 'inventory') && (
            <details ref={recheckDetails} className="rounded border p-3 text-sm">
              <summary className="cursor-pointer">复查已提交的沙箱{tab === 'prices' ? '调价' : '库存'}操作</summary>
              <div className="mt-3 space-y-2">
                <Label htmlFor="wb-recheck-id">确认记录编号</Label>
                <div className="flex flex-wrap gap-2">
                  <Input id="wb-recheck-id" value={recheckId} onChange={event => { setRecheckId(event.target.value); setRecheck(null); }}
                    maxLength={36} className="w-full font-mono text-sm sm:max-w-xs" placeholder="粘贴先前确认记录编号" />
                  <Button variant="outline" disabled={!filled || busy || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/iu.test(recheckId.trim())}
                    onClick={() => void perform({ operation: 'inspect-change', change: tab === 'prices' ? 'price' : 'stock', changeId: recheckId.trim() },
                      data => {
                        if (data.kind !== 'change-result') return;
                        setRecheck(data);
                        if (!['not-sent', 'rejected'].includes(data.state)) setResult(null);
                      })}>查原操作</Button>
                </div>
                <p className="text-xs text-muted-foreground">使用原站点、ERP 会话账号和 Test 令牌复查，操作记录最多保留 24 小时。</p>
                {recheck && <p role="status" className="rounded bg-muted p-2">{recheck.message}{recheck.uploadId ? ' · 任务 ' + recheck.uploadId : ''}</p>}
              </div>
            </details>
          )}
          {error && !changeTarget && <p role="alert" className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">{error}</p>}
          {check && <div aria-live="polite" className="flex flex-wrap items-center gap-2 text-sm">
            <Badge variant="success"><CheckCircle2 className="mr-1 h-3.5 w-3.5" />{check.category} 连接成功</Badge>
            <span className="text-muted-foreground">检查 {formatTime(check.checkedAt)} · 到期 {formatTime(check.expiresAt * 1000)}</span>
          </div>}
        </CardHeader>
        <div className="border-t" aria-live="polite" aria-busy={busy}>
          {result?.kind === 'prices' ? <PriceRows result={result} busy={busy} next={next} edit={row => openChange({ change: 'price', row })} />
            : result?.kind === 'stocks' ? <StockRows result={result} busy={busy} edit={row => openChange({ change: 'stock', ...row, warehouseId: result.warehouseId })}
              editable={chosen?.deliveryType === 1 && chosen.isDeleting === false && chosen.isProcessing === false} />
            : result ? <PreviewRows result={result} catalogOwner={catalogOwner} page={page} busy={busy} next={next} sandbox={sandbox} separated={Boolean(workspaceTab)}
              onLabel={orderId => void perform({ operation: 'order-label', orderId, cursor: orderCursor }, data => {
                if (data.kind === 'order-label') setLabel(data);
              })} onPrice={nmId => choose('prices', { nmId })} onStock={chrtIds => choose('inventory', { chrtIds })} />
            : <div className="flex flex-col items-center gap-2 p-8 text-center text-sm text-muted-foreground">
              {busy ? <Loader2 className="h-6 w-6 animate-spin" /> : <selected.icon className="h-6 w-6" />}
              {busy ? '正在连接 WB…' : filled ? '可测试 ' + category + ' 连接或直接读取' : '请先填写' + (sandbox ? ' Test 令牌' : '带 ' + category + ' 权限的只读 Base 令牌')}
            </div>}
        </div>
      </Card>
      {label && <LabelDialog label={label} close={() => setLabel(null)} />}
      {changeTarget && <ChangeDialog target={changeTarget} preview={plan} result={receipt} error={error} busy={busy}
        close={() => closeChange(true)} prepare={prepare} confirm={() => advanceChange(true)} inspect={() => advanceChange(false)} />}
    </div>
  );
}

const responsiveTable = 'max-xl:block max-xl:[&_thead]:sr-only max-xl:[&_tbody]:block max-xl:[&_tr]:block max-xl:[&_tr]:p-3 max-xl:[&_td]:block max-xl:[&_td]:p-1';

function MobileLabel({ text }: { text: string }) {
  return <span aria-hidden="true" className="inline-block w-20 text-xs font-normal text-muted-foreground xl:hidden">{text}</span>;
}

function PreviewRows({ result, catalogOwner, page, busy, next, onLabel, onStock, onPrice, sandbox, separated }: {
  catalogOwner: string | null;
  result: ExistingPage; page: number; busy: boolean; next: () => void;
  onLabel: (orderId: number) => void; onStock: (ids: number[]) => void; onPrice: (nmId: number) => void; sandbox: boolean; separated: boolean;
}) {
  return (
    <>
      {result.kind === 'orders' && result.statusNotice && (
        <p role="status" className="m-4 rounded-md bg-amber-500/10 p-3 text-sm">{result.statusNotice}</p>
      )}
      {!result.rows.length ? (
        <p className="p-8 text-center text-sm text-muted-foreground">本页没有{result.kind === 'cards' ? '商品卡' : ' FBS 订单'}。</p>
      ) : result.kind === 'cards' ? (
        <Table className={responsiveTable}>
          <TableHeader><TableRow>
            <TableHead>商品 / WB 编号</TableHead><TableHead>商家货号</TableHead><TableHead>类目</TableHead>
            <TableHead>品牌</TableHead><TableHead>更新时间</TableHead><TableHead>相关数据</TableHead>
          </TableRow></TableHeader>
          <TableBody>
            {result.rows.map(row => (
              <TableRow key={row.nmID} className="break-words [overflow-wrap:anywhere]">
                <TableCell className="min-w-40 max-w-sm font-medium">{row.title || '未命名'}<div className="text-xs text-muted-foreground"><MobileLabel text="WB 编号" />{row.nmID}</div></TableCell>
                <TableCell><MobileLabel text="商家货号" />{row.vendorCode || '—'}</TableCell>
                <TableCell><MobileLabel text="类目" />{row.subjectName || '—'}</TableCell>
                <TableCell><MobileLabel text="品牌" />{row.brand || '—'}</TableCell>
                <TableCell className="whitespace-nowrap"><MobileLabel text="更新时间" />{formatTime(row.updatedAt)}</TableCell>
                <TableCell><div className="flex flex-wrap gap-1">
                  {catalogOwner && <WbCatalogCopy key={catalogOwner + '/' + row.updatedAt} row={row} owner={catalogOwner} disabled={busy} />}
                  <Button size="sm" variant="ghost" onClick={() => onPrice(row.nmID)}>{separated ? '前往价格' : '查价格'}</Button>
                  {row.sizes?.length ? <Button size="sm" variant="ghost" onClick={() => onStock(row.sizes!.slice(0, 20).map(size => size.chrtID))}>{separated ? '前往库存' : '查库存'}</Button> : null}
                  {separated && row.sizes?.length ? <details className="w-full text-xs text-muted-foreground">
                    <summary className="cursor-pointer">查看尺码 ID</summary>
                    <span>{row.sizes.slice(0, 20).map(size => size.chrtID).join(', ')}</span>
                  </details> : null}
                </div></TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      ) : (
        <Table className={responsiveTable}>
          <TableHeader><TableRow>
            <TableHead>订单编号</TableHead><TableHead>商家货号 / WB 编号</TableHead><TableHead>仓库 / 配送方式</TableHead>
            <TableHead>卖家状态</TableHead><TableHead>WB 状态</TableHead><TableHead>创建时间</TableHead><TableHead>面单</TableHead>
          </TableRow></TableHeader>
          <TableBody>
            {result.rows.map(row => (
              <TableRow key={row.id} className="[overflow-wrap:anywhere]">
                <TableCell className="font-medium"><MobileLabel text="订单编号" />{row.id}</TableCell>
                <TableCell><MobileLabel text="商家货号" />{row.article}<div className="text-xs text-muted-foreground"><MobileLabel text="WB 编号" />{row.nmId}</div></TableCell>
                <TableCell><MobileLabel text="仓库 / 配送" />{row.warehouseId} · {row.deliveryType}</TableCell>
                <TableCell><MobileLabel text="卖家状态" />{row.supplierStatus || '未返回'}</TableCell>
                <TableCell><MobileLabel text="WB 状态" />{row.wbStatus || '未返回'}</TableCell>
                <TableCell className="whitespace-nowrap"><MobileLabel text="创建时间" />{formatTime(row.createdAt)}</TableCell>
                <TableCell>
                  {row.deliveryType !== 'fbs' || row.crossBorderType == null ? <span className="text-xs text-muted-foreground">类型待确认</span>
                    : sandbox && row.crossBorderType === 1 ? <span className="text-xs text-muted-foreground">沙箱无跨境 PDF</span>
                    : row.supplierStatus === 'confirm' || row.supplierStatus === 'complete'
                      ? <Button variant="outline" size="sm" disabled={busy} onClick={() => onLabel(row.id)}>读取{row.crossBorderType === 1 ? ' PDF' : ' PNG'} 面单</Button>
                      : <span className="text-xs text-muted-foreground">待配货或配送状态</span>}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t px-4 py-3 text-sm text-muted-foreground">
        <span>第 {page} 页 · 本页 {result.rows.length} 条</span>
        {result.next && <Button size="sm" variant="outline" disabled={busy} onClick={next}>下一页 <ArrowRight className="h-4 w-4" /></Button>}
      </div>
    </>
  );
}
