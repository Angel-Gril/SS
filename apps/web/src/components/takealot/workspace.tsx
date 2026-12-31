'use client';

import { Suspense, useEffect, useRef, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { ArrowRight, Boxes, ExternalLink, Loader2, Package, ReceiptText, Store, Truck, Warehouse } from 'lucide-react';
import type { TakealotPreview, TakealotWarehouseRow } from 'shared/takealot';
import { TakealotResults, offerStatusOptions } from '@/components/shops/takealot-preview';
import { regions, shipmentStates, shipmentTypes, TakealotShipmentDetails, TakealotShipmentsResults, TakealotStockResult, TakealotWarehouseResults } from '@/components/shops/takealot-operations';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { SelectMenu, type SelectMenuOption } from '@/components/ui/select-menu';
import { api } from '@/lib/api';
import { loadDashboardSession } from '@/lib/dashboard-session';
import { takealotCatalogOwner } from './catalog-copy';

const tabs = [
  { action: 'seller', title: '店铺信息', submit: '测试连接', icon: Store },
  { action: 'offers', title: '商品报价', submit: '查询报价', icon: Package },
  { action: 'catalog', title: '商品同步', submit: '读取一批', icon: Boxes },
  { action: 'warehouse', title: '仓库对账', submit: '读取仓库', icon: Warehouse },
  { action: 'sales', title: '销售明细', submit: '查询销售', icon: ReceiptText },
  { action: 'shipments', title: '发货任务', submit: '查询任务', icon: Truck },
] as const;
type Tab = typeof tabs[number];
type Detail = Extract<TakealotPreview, { action: 'stock-check' | 'shipment-detail' }>;
type List = Exclude<TakealotPreview, Detail>;
type DetailTarget = {
  action: 'stock-check'; warehouseId: number; offerId: number; sellerId: number; expected: number;
} | { action: 'shipment-detail'; shipmentId: number; sellerId: number };

function sastDate(daysAgo: number) {
  return new Date(Date.now() + 2 * 3_600_000 - daysAgo * 86_400_000).toISOString().slice(0, 10);
}

function positiveId(value: string, max = Number.MAX_SAFE_INTEGER) {
  return /^[1-9]\d*$/u.test(value) && Number.isSafeInteger(Number(value)) && Number(value) <= max ? Number(value) : undefined;
}

function Filter({ label, value, options, onChange, disabled }: {
  label: string; value: string; options: SelectMenuOption[]; onChange: (value: string) => void; disabled: boolean;
}) {
  return <div className="grid w-full gap-2 sm:w-40">
    <span className="text-sm font-medium">{label}</span>
    <SelectMenu ariaLabel={label} options={options} value={value} disabled={disabled} menuClassName="w-full" onChange={onChange} />
  </div>;
}

function TakealotWorkbench({ fixed }: { fixed?: Tab['action'] }) {
  const search = useSearchParams();
  const tab = tabs.find(item => item.action === (fixed ?? search.get('tab'))) ?? tabs[0];

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-3">
            {fixed ? <h2 className="text-lg font-semibold tracking-tight">{tab.title}</h2> : <h1 className="text-2xl font-semibold tracking-tight">Takealot 店铺</h1>}
            <Badge variant="secondary">只读与预检</Badge>
          </div>
          <p className="mt-1 text-sm text-muted-foreground">读取商品、仓库、销售及发货任务。预检库存调整时不会提交平台变更。</p>
        </div>
        <div className="flex flex-wrap gap-2">
        {!fixed && <Button variant="outline" size="sm" asChild><Link href="/takealot/products">打开 Takealot 工作区</Link></Button>}
        {fixed === 'catalog' && <Button variant="outline" size="sm" asChild><Link href="/shops/takealot?tab=offers">按状态查询报价</Link></Button>}
        <Button variant="outline" size="sm" asChild>
          <a href="https://sellers.takealot.com/api/seller-api" target="_blank" rel="noopener noreferrer">
            Takealot 卖家后台 <ExternalLink className="h-3.5 w-3.5" />
          </a>
        </Button>
        </div>
      </header>
      {!fixed && <nav className="grid grid-cols-3 gap-1 rounded-lg border bg-card p-1 sm:grid-cols-6" aria-label="Takealot 工作区">
        {tabs.map(item => (
          <Button key={item.action} variant={tab.action === item.action ? 'default' : 'ghost'}
            className="px-1 text-xs sm:px-2 sm:text-sm" asChild>
            <Link href={`/shops/takealot?tab=${item.action}`} prefetch={false} scroll={false}
              aria-current={tab.action === item.action ? 'page' : undefined}>
              <item.icon className="hidden h-4 w-4 xl:block" aria-hidden />{item.title}
            </Link>
          </Button>
        ))}
      </nav>}
      <TakealotQuery key={tab.action} tab={tab} />
    </div>
  );
}

function TakealotQuery({ tab }: { tab: Tab }) {
  const { action } = tab;
  const [status, setStatus] = useState('');
  const [from, setFrom] = useState(() => sastDate(6));
  const [to, setTo] = useState(() => sastDate(0));
  const [offerId, setOfferId] = useState('');
  const [saleOrder, setSaleOrder] = useState('');
  const [region, setRegion] = useState('');
  const [shipmentType, setShipmentType] = useState('');
  const [shipmentState, setShipmentState] = useState('');
  const [wantCsv, setWantCsv] = useState(false);
  const [catalogOwner, setCatalogOwner] = useState<string | null>(null);
  const [result, setResult] = useState<List | null>(null);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [selection, setSelection] = useState<DetailTarget | null>(null);
  const [target, setTarget] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const credential = useRef<HTMLInputElement>(null);
  const pending = useRef<AbortController | null>(null);
  const nextCursor = result && 'nextCursor' in result ? result.nextCursor : null;

  useEffect(() => {
    const input = credential.current;
    const clear = () => {
      pending.current?.abort();
      pending.current = null;
      if (input) input.value = '';
    };
    function onPageHide() {
      clear();
      setBusy(false);
      setResult(null);
      setCatalogOwner(null);
      setSelection(null);
      setDetail(null);
      setTarget('');
      setError('');
    }
    window.addEventListener('pagehide', onPageHide);
    return () => {
      clear();
      window.removeEventListener('pagehide', onPageHide);
    };
  }, []);

  function clearDetail() {
    setSelection(null);
    setDetail(null);
    setTarget('');
    setError('');
  }

  function clearResults() {
    setResult(null);
    setCatalogOwner(null);
    clearDetail();
  }

  function reset() {
    pending.current?.abort();
    pending.current = null;
    if (credential.current) credential.current.value = '';
    setBusy(false);
    clearResults();
  }

  function selectWarehouse(row: TakealotWarehouseRow) {
    if (result?.action !== 'warehouse' || !result.offer || row.quantity === null) return;
    clearDetail();
    setSelection({ action: 'stock-check', sellerId: result.seller.seller_id, offerId: result.offer.offer_id,
      warehouseId: row.seller_warehouse_id, expected: row.quantity });
    setTarget(String(row.quantity));
    credential.current?.focus();
  }

  function selectShipment(shipmentId: number) {
    if (result?.action !== 'shipments') return;
    clearDetail();
    setSelection({ action: 'shipment-detail', sellerId: result.seller.seller_id, shipmentId });
    credential.current?.focus();
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const input = credential.current;
    if (!input || pending.current) return;
    const button = (event.nativeEvent as SubmitEvent).submitter?.getAttribute('value');
    const selectDetail = button === 'detail' ? selection : null;
    setError('');
    if (!/^[!-~]+$/u.test(input.value)) {
      setError('请输入不含空格的 Takealot API Key。');
      input.focus();
      return;
    }
    const filters: Record<string, unknown> = {};
    if (action === 'sales') {
      if (!from || !to || to < from || Date.parse(to) - Date.parse(from) >= 30 * 86_400_000) {
        setError('结束日期不能早于开始日期，查询范围最多 30 天。');
        return;
      }
      if (saleOrder && !positiveId(saleOrder)) {
        setError('请输入有效的销售订单 ID。');
        return;
      }
      Object.assign(filters, { from, to, orderId: positiveId(saleOrder), stockSourceRegion: region || undefined });
    }
    if (action === 'offers' || action === 'catalog') Object.assign(filters, { status: status || undefined });
    if (action === 'catalog' && wantCsv) filters.exportCsv = true;
    if (action === 'warehouse' && offerId) {
      filters.offerId = positiveId(offerId, 2_147_483_647);
      if (!filters.offerId) { setError('请输入有效的 Offer ID。'); return; }
    }
    if (action === 'shipments') Object.assign(filters, { shipmentType: shipmentType || undefined, state: shipmentState || undefined });
    if (selectDetail?.action === 'stock-check' && (!/^\d+$/u.test(target) || Number(target) > 2_147_483_647)) {
      setError('请输入 0 至 2147483647 之间的整数库存。');
      return;
    }

    let body: Record<string, unknown> = { action, ...filters, apiKey: input.value, cursor: button === 'next' ? nextCursor || undefined : undefined };
    if (selectDetail) {
      body = { ...selectDetail, apiKey: input.value, target: selectDetail.action === 'stock-check' ? Number(target) : undefined };
      setDetail(null);
    } else if (button !== 'next') {
      clearResults();
    } else {
      clearDetail();
    }
    input.value = '';
    const request = new AbortController();
    pending.current = request;
    setBusy(true);
    try {
      const actor = action === 'catalog' ? loadDashboardSession({
        signal: request.signal, noCache: true, cache: 'no-store', timeoutMs: 10_000, redirect: 'error',
      }).then(takealotCatalogOwner) : null;
      const response = await api.post<TakealotPreview>('/api/takealot/preview', body, {
        signal: request.signal, timeoutMs: 16_000, cache: 'no-store', redirect: 'error',
      });
      if (request.signal.aborted) return;
      if (response.code !== 1 || !response.data || response.data.action !== (selectDetail ? selectDetail.action : action)) {
        setError(response.msg || '查询失败，请稍后重试。');
        return;
      }
      if (response.data.action === 'stock-check' || response.data.action === 'shipment-detail') setDetail(response.data);
      else {
        const owner = await actor;
        if (request.signal.aborted) return;
        setCatalogOwner(owner);
        setResult(response.data);
      }
    } catch {
      if (!request.signal.aborted) setError('暂时无法读取 Takealot 数据，请检查网络后重试。');
    } finally {
      if (pending.current === request) {
        pending.current = null;
        setBusy(false);
      }
    }
  }

  return (
    <>
      <Card>
        <CardContent className="p-4 sm:p-6">
          <form onSubmit={submit} autoComplete="off" className="space-y-4">
            <div className="flex flex-wrap items-end gap-3">
              <div className="w-full min-w-0 space-y-2 sm:max-w-72 sm:flex-1">
                <Label htmlFor="takealot-key">Takealot API Key</Label>
                <Input id="takealot-key" type="password" className="h-9" autoComplete="new-password" required
                  ref={credential} disabled={busy} maxLength={512} placeholder="粘贴卖家后台生成的 API Key"
                  aria-describedby="takealot-hint" onChange={() => setError('')} />
              </div>
              {(action === 'offers' || action === 'catalog') && (
                <Filter label="报价状态" options={offerStatusOptions} value={status} disabled={busy}
                  onChange={value => { setStatus(value); clearResults(); }} />
              )}
              {action === 'warehouse' && <div className="w-full space-y-2 sm:w-44">
                <Label htmlFor="takealot-offer-id">Offer ID（选填）</Label>
                <Input id="takealot-offer-id" inputMode="numeric" className="h-9" disabled={busy}
                  value={offerId} onChange={e => { setOfferId(e.target.value); clearResults(); }} placeholder="填写后对账或预检" />
              </div>}
              {action === 'sales' && <>
                <div className="grid w-full grid-cols-1 gap-2 min-[370px]:grid-cols-2 sm:w-auto">
                  <div className="min-w-0 space-y-2">
                    <Label htmlFor="takealot-from">开始日期</Label>
                    <Input id="takealot-from" type="date" className="h-9 min-w-0 px-2" disabled={busy}
                      required value={from} onChange={e => { setFrom(e.target.value); clearResults(); }} />
                  </div>
                  <div className="min-w-0 space-y-2">
                    <Label htmlFor="takealot-to">结束日期</Label>
                    <Input id="takealot-to" type="date" className="h-9 min-w-0 px-2" disabled={busy}
                      required value={to} onChange={e => { setTo(e.target.value); clearResults(); }} />
                  </div>
                </div>
                <div className="w-full space-y-2 sm:w-40">
                  <Label htmlFor="takealot-sale-order">订单 ID（选填）</Label>
                  <Input id="takealot-sale-order" inputMode="numeric" className="h-9" disabled={busy}
                    value={saleOrder} onChange={e => { setSaleOrder(e.target.value); clearResults(); }} />
                </div>
                <Filter label="出货区域" options={regions} value={region} disabled={busy}
                  onChange={value => { setRegion(value); clearResults(); }} />
              </>}
              {action === 'shipments' && <>
                <Filter label="任务类型" options={shipmentTypes} value={shipmentType} disabled={busy}
                  onChange={value => { setShipmentType(value); clearResults(); }} />
                <Filter label="任务状态" options={shipmentStates} value={shipmentState} disabled={busy}
                  onChange={value => { setShipmentState(value); clearResults(); }} />
              </>}
              <div className="flex flex-wrap items-center gap-2">
                <Button type="submit" disabled={busy}>
                  {busy && <Loader2 className="h-4 w-4 animate-spin" />} {tab.submit}
                </Button>
                {nextCursor && <Button type="submit" value="next" variant="outline" disabled={busy}>
                  {action === 'catalog' ? '下一批' : '下一页'} <ArrowRight className="h-4 w-4" />
                </Button>}
                <Button type="button" variant="ghost" onClick={reset}>{busy ? '取消' : '清空'}</Button>
              </div>
            </div>
            {action === 'catalog' && <Label className="flex items-center gap-2 text-sm">
              <input type="checkbox" className="h-4 w-4 accent-primary" checked={wantCsv} disabled={busy}
                onChange={event => { setWantCsv(event.target.checked); setError(''); }} />
              生成本批 CSV
            </Label>}
            <p id="takealot-hint" className="text-xs leading-5 text-muted-foreground">
              {action === 'seller' && '在卖家后台的 API Integrations → Seller API 获取密钥。'}
              密钥仅用于本次查询，提交后立即清空。{nextCursor && '继续读取请重新输入同店密钥。'}
              {action === 'sales' && '日期范围按南非时间计算，含首尾两天，最多 30 天。'}
              {action === 'catalog' && '每批最多 5 页（100 条）。这次读取不绑定店铺、不写入 ERP。'}
              {action === 'shipments' && '这里查看发往 Takealot 的任务、预约及收货情况。客户销售记录请查看「销售明细」。'}
            </p>
            {selection && <div className="flex flex-wrap items-end gap-3 rounded-md border bg-muted/30 p-3">
              <div className="w-full space-y-1 text-sm sm:min-w-56 sm:flex-1">
                <p className="font-medium">{selection.action === 'stock-check'
                  ? `Offer ${selection.offerId} · 卖家仓 #${selection.warehouseId}`
                  : `发货任务 #${selection.shipmentId}`}</p>
                <p className="text-xs text-muted-foreground">{selection.action === 'stock-check'
                  ? `此前可用库存为 ${selection.expected}。预检会重新读取，同一卖家且数量未变才会生成示例。`
                  : '请再次输入相同卖家密钥，以读取任务预约及明细。'}</p>
              </div>
              {selection.action === 'stock-check' && <div className="w-full space-y-1 sm:w-36">
                <Label htmlFor="takealot-target">目标库存</Label>
                <Input id="takealot-target" className="h-9" inputMode="numeric" disabled={busy}
                  value={target} onChange={e => { setTarget(e.target.value); setDetail(null); setError(''); }} />
              </div>}
              <Button type="submit" value="detail" variant="secondary" disabled={busy}>
                {selection.action === 'stock-check' ? '预检库存调整' : '读取任务详情'}
              </Button>
              <Button type="button" variant="ghost" onClick={clearDetail} disabled={busy}>取消选择</Button>
            </div>}
          </form>
        </CardContent>
      </Card>
      {error && <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">{error}</p>}
      {busy && <p role="status" className="text-sm text-muted-foreground">正在向 Takealot 查询…</p>}
      {detail?.action === 'stock-check' && <TakealotStockResult data={detail} />}
      {detail?.action === 'shipment-detail' && <TakealotShipmentDetails data={detail} />}
      {result?.action === 'warehouse' && <TakealotWarehouseResults data={result} select={selectWarehouse} busy={busy} />}
      {result?.action === 'shipments' && <TakealotShipmentsResults data={result} select={selectShipment} busy={busy} />}
      {result && result.action !== 'warehouse' && result.action !== 'shipments' && <TakealotResults data={result} busy={busy} catalogOwner={catalogOwner} />}
    </>
  );
}

export function TakealotWorkspace({ tab }: { tab?: Tab['action'] }) {
  return <Suspense fallback={<div role="status" className="py-8 text-sm text-muted-foreground">正在加载 Takealot 工作区…</div>}>
    <TakealotWorkbench fixed={tab} />
  </Suspense>;
}
