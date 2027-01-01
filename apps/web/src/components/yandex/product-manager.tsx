'use client';

import { useEffect, useRef, useState } from 'react';
import type { YandexProductOperationOutcome, YandexProductOperationResult } from 'shared/yandex-product-operation';
import { Loader2, RefreshCw } from 'lucide-react';
import { api } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { toast } from '@/components/ui/use-toast';
import { YandexProductOperationRecovery } from './product-operation-recovery';
import { outcomeSummary, productOperationState } from './recovery-view';

type Product = { id: string; title: string; price?: string | null; oldPrice?: string | null };
type Context = { onlyDefaultPrice: boolean; currency: string; warehouseModel: string; warehouses: { id: number; name: string; groupInfo?: { id: number; name: string } | null }[] };
type PriceChange = { mode: 'set' | 'multiply' | 'discount' | 'increase' | 'add'; value: string };
type Preview = { previewHash: string; currency: string; onlyDefaultPrice: boolean; targets: { productId: string; offerId: string; previousPrice: number | null; price: { value: number } }[] };
type Command = { action: string; productIds: string[]; confirm: true; idempotencyKey: string; price?: string; priceChange?: PriceChange; pricePreviewHash?: string; oldPrice?: string; stock?: number; warehouseId?: number; expectedWarehouseGroupId?: number | null; allowBusinessPrice: boolean; allowWarehouseGroup: boolean };

function OperationReceipt({ outcome, notice }: { outcome: YandexProductOperationOutcome | null; notice: string }) {
  if (!outcome && !notice) return null;
  return <section className="w-full space-y-2 rounded-md border bg-muted/30 px-3 py-2 text-sm" aria-live="polite">
    {notice && <p role="status">{notice}</p>}
    {outcome && <><p>平台{outcomeSummary(outcome)}</p>
      {!!outcome.rejected.length && <ul aria-label="被拒绝的商品" className="max-h-36 space-y-1 overflow-auto text-xs">
        {outcome.rejected.map(item => <li key={item.offerId} className="break-all">{item.offerId} · {item.codes.join('、')}</li>)}
      </ul>}
    </>}
  </section>;
}

export function YandexProductManager({ shopId, products, selectedIds, editingId, onEditingClose, onUpdated }: {
  shopId: string; products: Product[]; selectedIds: string[]; editingId: string | null; onEditingClose: () => void; onUpdated: () => void;
}) {
  const [open, setOpen] = useState(false), [busy, setBusy] = useState(''), [context, setContext] = useState<Context | null>(null);
  const [contextLoading, setContextLoading] = useState(false), [contextReloadTick, setContextReloadTick] = useState(0);
  const [action, setAction] = useState('PRICE'), [price, setPrice] = useState(''), [oldPrice, setOldPrice] = useState(''), [stock, setStock] = useState('');
  const [warehouse, setWarehouse] = useState(''), [businessConsent, setBusinessConsent] = useState(false), [error, setError] = useState('');
  const [groupConsent, setGroupConsent] = useState(false);
  const [priceMode, setPriceMode] = useState<PriceChange['mode']>('set'), [preview, setPreview] = useState<(Preview & { inputKey: string }) | null>(null);
  const [pending, setPending] = useState<Command | null>(null), [job, setJob] = useState(''), [jobState, setJobState] = useState('');
  const [outcome, setOutcome] = useState<YandexProductOperationOutcome | null>(null), [notice, setNotice] = useState('');
  const [missingJournal, setMissingJournal] = useState(false);
  const operationInFlight = useRef(false);
  const epoch = useRef(0); const key = `ss-erp:yandex-products:${shopId}`;
  const ids = editingId ? [editingId] : selectedIds;
  const previewInput = { productIds: ids, priceChange: { mode: priceMode, value: price }, ...(oldPrice.trim() ? { oldPrice } : {}) };
  const inputKey = JSON.stringify(previewInput), currentInput = useRef(inputKey); currentInput.current = inputKey;
  const currentPreview = preview?.inputKey === inputKey ? preview : null;
  useEffect(() => {
    epoch.current++; setContext(null); setError(''); setBusy(''); setOpen(false); setJob(''); setJobState(''); setPreview(null); setOutcome(null); setNotice(''); setMissingJournal(false);
    operationInFlight.current = false;
    try { const value = sessionStorage.getItem(key); setPending(value ? JSON.parse(value) : null); } catch { setPending(null); }
    return () => { epoch.current++; };
  }, [shopId, key]);
  useEffect(() => { if (editingId) setOpen(true); }, [editingId]);
  useEffect(() => {
    if (!open) return;
    const version = epoch.current; setContext(null); setContextLoading(true); setBusinessConsent(false); setGroupConsent(false); setError(''); setPreview(null); setPriceMode('set');
    if (!pending) { setOutcome(null); setNotice(''); }
    const single = ids.length === 1 ? products.find(p => p.id === ids[0]) : null;
    setPrice(single?.price ?? ''); setOldPrice(single?.oldPrice ?? ''); setStock('');
    void api.get<Context>(`/api/yandex-market/${encodeURIComponent(shopId)}/product-context`).then(r => {
      if (epoch.current !== version) return;
      if (r.code === 1 && r.data) { setContext(r.data); setWarehouse(String(r.data.warehouses[0]?.id ?? '')); }
      else setError(r.msg || '读取 Yandex 操作范围失败');
    }).catch(() => { if (epoch.current === version) setError('读取 Yandex 操作范围失败，请重新打开管理窗口'); })
      .finally(() => { if (epoch.current === version) setContextLoading(false); });
  }, [open, shopId, contextReloadTick]);
  useEffect(() => {
    if (!job) return;
    let cancelled = false; let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      const r = await api.get<{ status: string; result?: { totalSynced?: number }; errorMessage?: string }>(`/api/yandex-market/${encodeURIComponent(shopId)}/sync-jobs/${encodeURIComponent(job)}`);
      if (cancelled) return;
      if (r.code !== 1 || !r.data) { setError(r.msg || '同步进度读取失败，可稍后刷新核对'); return; }
      setJobState(r.data.status);
      if (r.data.status === 'SUCCESS') { setJob(''); onUpdated(); toast({ title: `Yandex 同步完成：${r.data.result?.totalSynced ?? 0} 件` }); }
      else if (r.data.status === 'FAILED') { setJob(''); setError(r.data.errorMessage || '同步失败，原数据保留'); }
      else timer = setTimeout(poll, 2000);
    };
    void poll(); return () => { cancelled = true; clearTimeout(timer); };
  }, [job, shopId]);
  async function sync() {
    const version = epoch.current; setBusy('sync'); setError('');
    try {
      const r = await api.post<{ syncJobId: string }>(`/api/yandex-market/${encodeURIComponent(shopId)}/sync-products`, {});
      if (epoch.current !== version) return;
      if (r.code !== 1 || !r.data?.syncJobId) throw Error(r.msg || '同步任务创建失败');
      setJob(r.data.syncJobId); setJobState('PENDING');
    } catch (e) { if (epoch.current === version) setError(e instanceof Error ? e.message : '同步失败'); }
    finally { if (epoch.current === version) setBusy(''); }
  }
  async function submit(resendConfirmed = false) {
    if (operationInFlight.current || (!pending && invalid)) return;
    if (resendConfirmed && (!pending || !missingJournal)) return;
    const checkOnly = !!pending && !resendConfirmed;
    const request: Command = pending ?? { action, productIds: ids, confirm: true, idempotencyKey: crypto.randomUUID(), allowBusinessPrice: businessConsent, allowWarehouseGroup: groupConsent,
      ...(action === 'PRICE' ? { priceChange: { mode: priceMode, value: price }, pricePreviewHash: currentPreview?.previewHash, ...(oldPrice.trim() ? { oldPrice } : {}) } : {}),
      ...(action === 'STOCK' ? { stock: Number(stock), warehouseId: Number(warehouse), expectedWarehouseGroupId: selectedGroup?.id ?? null } : {}),
    };
    const version = epoch.current; setError(''); setBusy('submit'); operationInFlight.current = true; setMissingJournal(false);
    if (!checkOnly) { setOutcome(null); setNotice(''); }
    try {
      // If local persistence fails, the command is never sent.
      if (!checkOnly) { sessionStorage.setItem(key, JSON.stringify(request)); setPending(request); }
      const r = await api.post<YandexProductOperationResult>(`/api/yandex-market/${encodeURIComponent(shopId)}/product-operations`,
        checkOnly ? { ...request, checkOnly: true } : request, { timeoutMs: 120000, headers: { 'x-yandex-operation-response': '2' } });
      if (epoch.current !== version) return;
      const state = productOperationState(r.data);
      if (r.data?.outcome) setOutcome(r.data.outcome);
      if (state === 'SUCCEEDED' || state === 'PARTIAL' || state === 'REJECTED' || (!checkOnly && (r.meta as { notDispatched?: boolean } | undefined)?.notDispatched === true)) {
        sessionStorage.removeItem(key); setPending(null);
        if (state === 'SUCCEEDED') {
          const message = request.action === 'PRICE' || request.action === 'STOCK' ? '已核对 Yandex 平台结果。请同步商品/库存刷新 ERP 数据。' : r.msg;
          setNotice(message || 'Yandex 操作完成'); toast({ title: message || 'Yandex 操作完成' });
          setOpen(false); onEditingClose(); onUpdated();
        } else if (state === 'PARTIAL') {
          setNotice('部分完成。已接收项已读回，拒绝项请检查后单独处理。'); setPreview(null); onUpdated();
        } else { setNotice(''); setError(r.msg || '平台拒绝操作'); setPreview(null); }
      } else if (state === 'SUBMITTING' || state === 'NOT_FOUND') {
        setNotice(r.msg || '原请求仍待核对');
        setMissingJournal(state === 'NOT_FOUND');
      } else {
        setNotice(''); setError(r.msg || '结果未确认，已保留原请求。请核对，不要新建请求。');
      }
    } catch (e) { if (epoch.current === version) setError(e instanceof Error ? e.message : '结果未确认，请核对原请求'); }
    finally { if (epoch.current === version) { setBusy(''); operationInFlight.current = false; } }
  }
  async function previewPrices() {
    const version = epoch.current, capturedKey = inputKey; setBusy('preview'); setError(''); setPreview(null);
    try {
      const r = await api.post<Preview>(`/api/yandex-market/${encodeURIComponent(shopId)}/product-price-preview`, previewInput);
      if (epoch.current !== version || currentInput.current !== capturedKey) return;
      if (r.code !== 1 || !r.data) throw Error(r.msg || '价格预览失败');
      setPreview({ ...r.data, inputKey: capturedKey });
      setContext(previous => previous ? { ...previous, currency: r.data!.currency, onlyDefaultPrice: r.data!.onlyDefaultPrice } : previous);
      setBusinessConsent(false);
    } catch (e) { if (epoch.current === version && currentInput.current === capturedKey) setError(e instanceof Error ? e.message : '价格预览失败'); }
    finally { if (epoch.current === version) setBusy(''); }
  }
  const selectedGroup = context?.warehouses.find(w => String(w.id) === warehouse)?.groupInfo;
  const currencyLabel = context?.currency || (contextLoading ? '读取币种中…' : '待读取店铺币种');
  const invalidPriceInput = !Number.isFinite(Number(price)) || price.trim() === '' || (priceMode === 'add' ? Number(price) === 0 : Number(price) <= 0) || (priceMode === 'discount' && Number(price) >= 100);
  const invalid = !context || !ids.length || ids.length > 100 || (action === 'PRICE' && (invalidPriceInput || !currentPreview || (context.onlyDefaultPrice && !businessConsent))) || (action === 'STOCK' && (!warehouse || stock.trim() === '' || !Number.isInteger(Number(stock)) || Number(stock) < 0 || Number(stock) > 2_000_000_000 || (!!selectedGroup && !groupConsent)));
  const priceStepHint = !context
    ? (contextLoading ? '正在读取 Yandex 店铺币种与仓库配置…' : '尚未获取到 Yandex 店铺配置，请先点击重试读取。')
    : invalidPriceInput
      ? '第 1 步：请填写有效的调价数值，再点击「读取平台现价并预览」。'
      : !currentPreview
        ? '第 2 步：请先点击「读取平台现价并预览」校验平台现价，确认无误后方可提交。'
        : context.onlyDefaultPrice && !businessConsent
          ? '第 3 步：请勾选下方共用价格确认框后再提交。'
          : '';
  return <div className="flex max-w-full flex-wrap items-center gap-2">
    <Button size="sm" onClick={sync} disabled={!!busy || !!job}>{job ? `Yandex 同步中 · ${jobState}` : '同步 Yandex 商品/库存'}</Button>
    <Button size="sm" variant="outline" onClick={() => setOpen(true)} disabled={!selectedIds.length || !!busy || !!pending}>管理所选商品</Button>
    {pending && <Button size="sm" variant="outline" disabled={!!busy} onClick={() => void submit()}>核对上次 Yandex 操作</Button>}
    {error && !open && <p role="alert" className="w-full text-xs text-destructive">{error}</p>}
    {!open && <OperationReceipt outcome={outcome} notice={notice} />}
    {!open && missingJournal && <Button size="sm" variant="outline" disabled={!!busy} onClick={() => void submit(true)}>确认提交同一请求</Button>}
    <YandexProductOperationRecovery key={shopId} shopId={shopId} onUpdated={onUpdated} />
    <Dialog open={open} onOpenChange={value => { if (!busy) { setOpen(value); if (!value) onEditingClose(); } }}><DialogContent className="max-h-[90dvh] w-[calc(100%-2rem)] max-w-2xl grid-rows-[auto_minmax(0,1fr)_auto] overflow-hidden rounded-lg p-4 motion-reduce:!animate-none sm:p-6"><DialogHeader className="pr-5 text-left"><DialogTitle>Yandex 商品管理</DialogTitle><DialogDescription>已选 {ids.length} 件，每批最多 100 件。平台接收后可能需要几分钟生效。核对原请求只读取平台数据。</DialogDescription></DialogHeader>
      <div className="min-h-0 space-y-3 overflow-y-auto overscroll-contain">
      {contextLoading && <div className="flex items-center gap-2 rounded-md border bg-muted/30 px-3 py-2 text-xs text-muted-foreground"><Loader2 className="h-3.5 w-3.5 animate-spin" />正在读取 Yandex 店铺币种与仓库配置…</div>}
      {!contextLoading && !context && <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800"><span>未能读取到 Yandex 店铺币种与仓库配置，暂无法预览或提交。</span><Button type="button" size="sm" variant="outline" className="h-7 text-xs" onClick={() => setContextReloadTick(t => t + 1)}><RefreshCw className="mr-1 h-3 w-3" />重新读取店铺配置</Button></div>}
      <fieldset disabled={!!pending || !!busy} className="min-w-0 space-y-3">
        <div><Label htmlFor="ym-action">操作</Label><select id="ym-action" className="h-10 w-full rounded-md border bg-background px-3" value={action} onChange={e => { setAction(e.target.value); setStock(''); setGroupConsent(false); }}><option value="PRICE">修改售价</option><option value="STOCK">修改可售库存</option><option value="HIDE">隐藏商品</option><option value="SHOW">恢复展示</option></select></div>
        {action === 'PRICE' && <><div><Label htmlFor="ym-price-mode">调价方式</Label><select id="ym-price-mode" className="h-10 w-full rounded-md border bg-background px-3" value={priceMode} onChange={e => { setPriceMode(e.target.value as PriceChange['mode']); setPrice(''); setPreview(null); }}><option value="set">统一售价</option><option value="multiply">按倍率</option><option value="discount">降价百分比</option><option value="increase">加价百分比</option><option value="add">加减金额</option></select></div><div><Label htmlFor="ym-price">{({ set: `售价（${currencyLabel}）`, multiply: '价格倍率', discount: '降价比例 %', increase: '加价比例 %', add: `加减金额（${currencyLabel}，减价填负数）` })[priceMode]}</Label><Input id="ym-price" type="number" step="0.01" placeholder={priceMode === 'set' ? '请输入目标售价' : '请输入调价数值'} value={price} onChange={e => setPrice(e.target.value)} /></div><div><Label htmlFor="ym-old-price">统一划线价（整数，选填）</Label><Input id="ym-old-price" type="number" min="1" step="1" value={oldPrice} onChange={e => setOldPrice(e.target.value)} /></div>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" onClick={previewPrices} disabled={!context || !ids.length || ids.length > 100 || invalidPriceInput}>{busy === 'preview' ? <><Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />正在读取平台现价…</> : '读取平台现价并预览'}</Button>
            {priceStepHint && <span className="text-xs text-muted-foreground">{priceStepHint}</span>}
          </div>
          <p className="text-xs text-muted-foreground">按平台现价计算。价格或范围变化时需重新预览。划线价留空会清除已有划线价，填写时折扣需在 5% 至 99% 之间。</p>
          {context && <p className="text-xs text-muted-foreground">{context.onlyDefaultPrice ? '作用范围为商家通用价格。' : '作用范围为当前店铺的独立价格。'}</p>}
          {currentPreview && <div className="max-h-52 overflow-auto rounded-md border"><table className="w-full text-sm"><thead><tr className="border-b bg-muted/40"><th className="p-2 text-left">SKU</th><th className="p-2 text-right">平台现价</th><th className="p-2 text-right">调整后</th></tr></thead><tbody>{currentPreview.targets.map(t => <tr key={t.productId} className="border-b last:border-0"><td className="break-all p-2">{t.offerId}</td><td className="p-2 text-right">{t.previousPrice?.toFixed(2) ?? '未知'}</td><td className="p-2 text-right font-medium">{t.price.value.toFixed(2)}</td></tr>)}</tbody></table></div>}
          {context?.onlyDefaultPrice && <label className="flex items-start gap-2 rounded-md border p-3 text-sm"><input type="checkbox" checked={businessConsent} onChange={e => setBusinessConsent(e.target.checked)} /><span>此柜台使用共用价格。我确认本次价格对同一 Yandex 柜台的所有店铺生效。</span></label>}</>}
        {action === 'STOCK' && <><div><Label htmlFor="ym-warehouse">Yandex 仓库</Label><select id="ym-warehouse" className="h-10 w-full rounded-md border bg-background px-3" value={warehouse} onChange={e => { setWarehouse(e.target.value); setStock(''); setGroupConsent(false); }}><option value="">选择仓库</option>{context?.warehouses.map(w => <option key={w.id} value={w.id}>{w.name}{w.groupInfo ? ` · 共享组 ${w.groupInfo.name}` : ' · 独立仓'}</option>)}</select></div><div><Label htmlFor="ym-stock">可售数量（不含冻结）</Label><Input id="ym-stock" type="number" min="0" max="2000000000" step="1" value={stock} onChange={e => setStock(e.target.value)} /><p className="mt-1 text-xs text-muted-foreground">输入该仓或共享组的新可售总量，0 表示清零。</p></div></>}
        {action === 'STOCK' && selectedGroup && <label className="flex items-start gap-2 rounded-md border p-3 text-sm"><input type="checkbox" checked={groupConsent} onChange={e => setGroupConsent(e.target.checked)} /><span>我确认库存对共享仓库组「{selectedGroup.name}」内的仓库同步生效。</span></label>}
      </fieldset>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <OperationReceipt outcome={outcome} notice={notice} />
      {missingJournal && <Button variant="outline" disabled={!!busy} onClick={() => void submit(true)}>确认提交同一请求</Button>}
      </div>
      <DialogFooter className="flex-row flex-wrap justify-end gap-2 sm:space-x-0"><Button variant="outline" disabled={!!busy} onClick={() => { setOpen(false); onEditingClose(); }}>关闭</Button><Button disabled={!!busy || (!pending && invalid)} onClick={() => void submit()}>{pending ? '核对原请求' : '确认提交 Yandex'}</Button></DialogFooter>
    </DialogContent></Dialog>
  </div>;
}
