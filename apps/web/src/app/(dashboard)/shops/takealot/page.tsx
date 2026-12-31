'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ArrowRight, ExternalLink, Loader2, Package, ReceiptText, Store } from 'lucide-react';
import type { TakealotPreview } from 'shared/takealot';
import { TakealotResults, offerStatusOptions } from '@/components/shops/takealot-preview';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { SelectMenu } from '@/components/ui/select-menu';
import { api } from '@/lib/api';

const actions = [
  { action: 'seller', title: '店铺信息', submit: '测试连接', icon: Store },
  { action: 'offers', title: '商品报价', submit: '查询报价', icon: Package },
  { action: 'sales', title: '销售明细', submit: '查询销售', icon: ReceiptText },
] as const;

function sastDate(daysAgo: number) {
  return new Date(Date.now() + 2 * 3_600_000 - daysAgo * 86_400_000).toISOString().slice(0, 10);
}

export default function TakealotShopsPage() {
  const [action, setAction] = useState<TakealotPreview['action']>('seller');
  const [status, setStatus] = useState('');
  const [from, setFrom] = useState(() => sastDate(6));
  const [to, setTo] = useState(() => sastDate(0));
  const [result, setResult] = useState<TakealotPreview | null>(null);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const credential = useRef<HTMLInputElement>(null);
  const pending = useRef<AbortController | null>(null);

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
      setError('');
      setNextCursor(null);
    }
    window.addEventListener('pagehide', onPageHide);
    return () => {
      clear();
      window.removeEventListener('pagehide', onPageHide);
    };
  }, []);

  function clearResults() {
    setResult(null);
    setNextCursor(null);
    setError('');
  }

  function reset() {
    pending.current?.abort();
    pending.current = null;
    if (credential.current) credential.current.value = '';
    setBusy(false);
    clearResults();
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const input = credential.current;
    if (!input || pending.current) return;
    setResult(null);
    setError('');
    if (!/^[!-~]+$/u.test(input.value)) {
      setError('请输入不含空格的 Takealot API Key。');
      input.focus();
      return;
    }
    if (action === 'sales' && (to < from || Date.parse(to) - Date.parse(from) >= 30 * 86_400_000)) {
      setError('结束日期不能早于开始日期，查询范围最多 30 天。');
      return;
    }

    const more = (event.nativeEvent as SubmitEvent).submitter?.getAttribute('value') === 'next';
    const filters = action === 'sales' ? { from, to } : action === 'offers' && status ? { status } : {};
    const body = { apiKey: input.value, action, ...filters, cursor: more ? nextCursor : undefined };
    input.value = '';
    setNextCursor(null);
    const request = new AbortController();
    pending.current = request;
    setBusy(true);
    try {
      const response = await api.post<TakealotPreview>('/api/takealot/preview', body, {
        signal: request.signal, timeoutMs: 16_000, cache: 'no-store', redirect: 'error',
      });
      if (request.signal.aborted) return;
      if (response.code !== 1 || response.data?.action !== action) {
        setError(response.msg || '查询失败，请稍后重试。');
        return;
      }
      setResult(response.data);
      if (response.data.action !== 'seller') setNextCursor(response.data.nextCursor);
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
    <div className="space-y-5">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="text-2xl font-semibold tracking-tight">Takealot 店铺</h1>
            <Badge variant="secondary">只读预览</Badge>
          </div>
          <p className="mt-1 text-sm text-muted-foreground">核对卖家身份、商品报价和销售明细。查询不会绑定店铺或同步到 ERP。</p>
        </div>
        <Button variant="outline" size="sm" asChild>
          <a href="https://sellers.takealot.com/api/seller-api" target="_blank" rel="noopener noreferrer">
            Takealot 卖家后台 <ExternalLink className="h-3.5 w-3.5" />
          </a>
        </Button>
      </header>
      <Card>
        <CardContent className="space-y-5 p-4 sm:p-6">
          <div className="grid grid-cols-3 gap-1 rounded-lg bg-muted p-1 sm:inline-grid" role="group" aria-label="查询内容">
            {actions.map(item => (
              <Button key={item.action} type="button" variant={action === item.action ? 'default' : 'ghost'}
                className="px-2 text-xs sm:px-4 sm:text-sm" aria-pressed={action === item.action}
                onClick={() => { if (action !== item.action) { reset(); setAction(item.action); } }}>
                <item.icon className="hidden h-4 w-4 sm:block" />{item.title}
              </Button>
            ))}
          </div>
          <form onSubmit={submit} autoComplete="off" className="space-y-3">
            <div className="flex flex-wrap items-end gap-3">
              <div className="w-full min-w-0 space-y-2 sm:w-auto sm:min-w-56 sm:flex-1">
                <Label htmlFor="takealot-key">Takealot API Key</Label>
                <Input id="takealot-key" type="password" className="h-9" autoComplete="new-password" required
                  ref={credential} disabled={busy} maxLength={512} placeholder="粘贴卖家后台生成的 API Key"
                  aria-describedby="takealot-hint" onChange={() => { setResult(null); setError(''); }} />
              </div>
              {action === 'offers' && (
                <div className="grid w-full gap-2 sm:w-44">
                  <span className="text-sm font-medium">报价状态</span>
                  <SelectMenu ariaLabel="报价状态" options={offerStatusOptions} value={status} disabled={busy}
                    menuClassName="w-full" onChange={value => { setStatus(value); clearResults(); }} />
                </div>
              )}
              {action === 'sales' && (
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
              )}
              <div className="flex flex-wrap items-center gap-2">
                <Button type="submit" disabled={busy}>
                  {busy && <Loader2 className="h-4 w-4 animate-spin" />}
                  {actions.find(item => item.action === action)?.submit}
                </Button>
                {nextCursor && <Button type="submit" value="next" variant="outline">下一页 <ArrowRight className="h-4 w-4" /></Button>}
                <Button type="button" variant="ghost" onClick={reset}>{busy ? '取消' : '清空'}</Button>
              </div>
            </div>
            <p id="takealot-hint" className="text-xs leading-5 text-muted-foreground">
              {action === 'seller' && '在卖家后台的 API Integrations → Seller API 获取密钥。'}
              密钥仅用于本次查询，提交后立即清空。{nextCursor && '翻页时请重新输入同一店铺的密钥。'}
              {action === 'sales' && '销售日期按南非时间计算，含首尾两天，最多 30 天。'}
            </p>
          </form>
        </CardContent>
      </Card>
      {error && <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">{error}</p>}
      {busy && <p role="status" className="text-sm text-muted-foreground">正在向 Takealot 查询…</p>}
      {result && <TakealotResults data={result} />}
    </div>
  );
}
