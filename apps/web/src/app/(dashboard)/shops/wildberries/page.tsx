'use client';

import { useEffect, useRef, useState } from 'react';
import { ArrowRight, CheckCircle2, ExternalLink, Loader2, Package, Plug, ShoppingCart, Trash2 } from 'lucide-react';
import {
  checkWildberriesToken, wildberriesCategory, wildberriesPageSize,
  type WildberriesOperation, type WildberriesPreview, type WildberriesRequest,
} from 'shared/wildberries-preview';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { SelectMenu } from '@/components/ui/select-menu';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { api } from '@/lib/api';

const regions = [{ value: 'cn', label: '中国站 · .cn' }, { value: 'ru', label: '俄罗斯站 · .ru' }];
const environments = [{ value: 'sandbox', label: '沙箱 · Test' }, { value: 'live', label: '正式 · Base' }];
type Page = Exclude<WildberriesPreview, { kind: 'check' }>;
const formatTime = (value: string | number) => new Date(value).toLocaleString('zh-CN', { hour12: false });

export default function WildberriesShopsPage() {
  const [region, setRegion] = useState<WildberriesRequest['region']>('cn');
  const [environment, setEnvironment] = useState<WildberriesRequest['environment']>('sandbox');
  const [operation, setOperation] = useState<Page['kind']>('cards');
  const [filled, setFilled] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<WildberriesPreview | null>(null);
  const [page, setPage] = useState(1);
  const field = useRef<HTMLInputElement>(null);
  const pending = useRef<AbortController | null>(null);
  const category = wildberriesCategory(operation);
  const sandbox = environment === 'sandbox';
  const isCards = operation === 'cards';
  const label = isCards ? '商品卡' : 'FBS 订单';

  function reset(clearToken: boolean) {
    pending.current?.abort();
    pending.current = null;
    if (clearToken && field.current) field.current.value = '';
    setFilled(Boolean(field.current?.value.trim()));
    setBusy(false);
    setResult(null);
    setError('');
    setPage(1);
  }

  useEffect(() => {
    const discard = () => reset(true);
    window.addEventListener('pagehide', discard);
    return () => {
      window.removeEventListener('pagehide', discard);
      pending.current?.abort();
    };
  }, []);

  async function request(action: WildberriesOperation, cursor?: Page['next']) {
    const token = field.current?.value.trim() ?? '';
    if (pending.current || !token) return;
    setError('');
    if (!cursor) setResult(null);
    const check = checkWildberriesToken(token, environment, action);
    if (!check.ok) {
      setError(check.message);
      return;
    }
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    try {
      const response = await api.post<WildberriesPreview>('/api/wildberries/preview', {
        region, environment, operation: action, token, ...(cursor ? { cursor } : {}),
      }, { signal: controller.signal, timeoutMs: 28_000, cache: 'no-store', redirect: 'error' });
      if (controller.signal.aborted) return;
      if (response.code !== 1 || !response.data) {
        setError(response.msg || '暂时无法读取 WB 数据。');
        return;
      }
      setResult(response.data);
      setPage(current => cursor ? current + 1 : 1);
    } catch {
      if (!controller.signal.aborted) setError('请求超时或网络不可用，请稍后重试。');
    } finally {
      if (pending.current === controller) {
        pending.current = null;
        setBusy(false);
      }
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-semibold tracking-tight">Wildberries 店铺</h1>
            <Badge variant="secondary">只读预览</Badge>
          </div>
          <p className="mt-1 text-sm text-muted-foreground">测试 WB API 连接，查看商品卡和最近 7 天的 FBS 订单。预览不会绑定店铺或同步数据。</p>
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
              onChange={next => { reset(true); setRegion(next === 'ru' ? 'ru' : 'cn'); }} />
          </div>
          <div className="grid min-w-0 gap-2">
            <span className="text-sm font-medium">读取环境</span>
            <SelectMenu value={environment} options={environments} ariaLabel="读取环境" className="w-full" menuClassName="left-auto right-0"
              onChange={next => { reset(true); setEnvironment(next === 'live' ? 'live' : 'sandbox'); }} />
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
            <div className="inline-flex gap-1 rounded-lg bg-muted p-1">
              <Button size="sm" variant={isCards ? 'default' : 'ghost'} aria-pressed={isCards}
                onClick={() => { if (!isCards) { reset(false); setOperation('cards'); } }}>
                <Package className="h-4 w-4" />商品卡
              </Button>
              <Button size="sm" variant={isCards ? 'ghost' : 'default'} aria-pressed={!isCards}
                onClick={() => { if (isCards) { reset(false); setOperation('orders'); } }}>
                <ShoppingCart className="h-4 w-4" />FBS 订单
              </Button>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" size="sm" disabled={!filled || busy}
                onClick={() => void request(isCards ? 'check-content' : 'check-marketplace')}>
                <Plug className="h-4 w-4" />测试连接
              </Button>
              <Button size="sm" disabled={!filled || busy} onClick={() => void request(operation)}>
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <ArrowRight className="h-4 w-4" />}读取{isCards ? '商品卡' : ' FBS 订单'}
              </Button>
            </div>
          </div>
          <CardDescription>
            {sandbox ? '沙箱仅返回测试数据。' : '仅接受已授权的只读 Base 令牌。'}
            {isCards ? '商品卡按更新时间升序排列，不含回收站。' : '按创建时间查询，卖家状态和 WB 状态分别显示。'}
            每页最多 {wildberriesPageSize} 条。
          </CardDescription>
          {error && <p role="alert" className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">{error}</p>}
        </CardHeader>
        <div className="border-t" aria-live="polite" aria-busy={busy}>
          {result?.kind === 'check' ? (
            <div className="flex flex-wrap items-center gap-3 p-5 text-sm">
              <Badge variant="success"><CheckCircle2 className="mr-1 h-3.5 w-3.5" />{result.category} 连接成功</Badge>
              <span className="text-muted-foreground">检查时间 {formatTime(result.checkedAt)} · 令牌到期 {formatTime(result.expiresAt * 1000)}</span>
            </div>
          ) : result ? (
            <PreviewRows result={result} page={page} busy={busy} next={() => void request(operation, result.next)} />
          ) : (
            <div className="flex flex-col items-center gap-2 p-8 text-center text-sm text-muted-foreground">
              {busy ? <Loader2 className="h-6 w-6 animate-spin" /> : isCards ? <Package className="h-6 w-6" /> : <ShoppingCart className="h-6 w-6" />}
              {busy ? '正在连接 WB…' : filled ? '可测试 ' + category + ' 连接或直接读取 ' + label : '请先填写' + (sandbox ? ' Test 令牌' : '带 ' + category + ' 权限的只读 Base 令牌')}
            </div>
          )}
        </div>
      </Card>
    </div>
  );
}

const responsiveTable = 'max-xl:block max-xl:[&_thead]:sr-only max-xl:[&_tbody]:block max-xl:[&_tr]:block max-xl:[&_tr]:p-3 max-xl:[&_td]:block max-xl:[&_td]:p-1';

function MobileLabel({ text }: { text: string }) {
  return <span aria-hidden="true" className="inline-block w-20 text-xs font-normal text-muted-foreground xl:hidden">{text}</span>;
}

function PreviewRows({ result, page, busy, next }: { result: Page; page: number; busy: boolean; next: () => void }) {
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
            <TableHead>品牌</TableHead><TableHead>更新时间</TableHead>
          </TableRow></TableHeader>
          <TableBody>
            {result.rows.map(row => (
              <TableRow key={row.nmID} className="break-words [overflow-wrap:anywhere]">
                <TableCell className="min-w-40 max-w-sm font-medium">{row.title || '未命名'}<div className="text-xs text-muted-foreground"><MobileLabel text="WB 编号" />{row.nmID}</div></TableCell>
                <TableCell><MobileLabel text="商家货号" />{row.vendorCode || '—'}</TableCell>
                <TableCell><MobileLabel text="类目" />{row.subjectName || '—'}</TableCell>
                <TableCell><MobileLabel text="品牌" />{row.brand || '—'}</TableCell>
                <TableCell className="whitespace-nowrap"><MobileLabel text="更新时间" />{formatTime(row.updatedAt)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      ) : (
        <Table className={responsiveTable}>
          <TableHeader><TableRow>
            <TableHead>订单编号</TableHead><TableHead>商家货号 / WB 编号</TableHead><TableHead>仓库 / 配送方式</TableHead>
            <TableHead>卖家状态</TableHead><TableHead>WB 状态</TableHead><TableHead>创建时间</TableHead>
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
