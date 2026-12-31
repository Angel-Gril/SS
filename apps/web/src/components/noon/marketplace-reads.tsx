'use client';

import { useEffect, useRef, useState } from 'react';
import { ArrowRight, Loader2, PlugZap } from 'lucide-react';
import { noonRead, type NoonMode, type NoonRead, type NoonResults } from 'shared/noon';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card } from '@/components/ui/card';
import { SelectMenu } from '@/components/ui/select-menu';
import { api } from '@/lib/api';
import { ReadResults, type QueryResult } from './read-results';
import { NoonStockAdjustmentForm } from './noon-stock-adjustment';

const operations = [
  { value: 'offer', label: '分站报价', hint: '查询 Noon 本地模式各站点的售价、净库存和未在售原因。跨境供货价请切换到 Global。' },
  { value: 'transferPrice', label: 'Global 供货价', hint: '查询 Noon Global 的美元供货价与建议零售价。各站点实际售价请另行核对。' },
  { value: 'content', label: '内容审核', hint: '使用平台返回的父商品编码（sku_parent）检查多语言内容和图片审核。' },
  { value: 'categories', label: '类目目录', hint: '读取完整目录后在本页搜索，选择类目查看必填属性。' },
  { value: 'requirements', label: '类目要求', hint: '输入 Noon 类目代码，检查必填属性、多语言和计量单位。' },
  { value: 'warehouses', label: '仓库列表', hint: '查看仓库代码、履约系统和启用状态。' },
  { value: 'stock', label: '分仓库存', hint: '按仓库和卖家 SKU 查询数量，库存未知时不会显示为零。' },
  { value: 'orders', label: 'FBPI 订单', hint: '仅适用于已配置集成的 FBPI 仓库，每页最多 50 单。' },
] as const;
export type NoonReadAction = typeof operations[number]['value'];
type Action = NoonReadAction;
const keyFields = {
  sku: { title: '卖家 SKU', placeholder: 'Partner SKU' },
  parent: { title: '父商品编码', placeholder: 'sku_parent' },
  category: { title: '类目代码', placeholder: 'family-type-subtype' },
  warehouse: { title: '仓库代码', placeholder: 'warehouse_code' },
};
type Field = keyof typeof keyFields;
const actionFields: Record<Action, Field[]> = {
  offer: ['sku'], transferPrice: ['sku'], content: ['parent'], categories: [], requirements: ['category'],
  warehouses: [], stock: ['warehouse', 'sku'], orders: ['warehouse'],
};

export function NoonMarketplaceReads({ mode, initialAction = 'offer', allowedActions }: { mode: NoonMode; initialAction?: Action; allowedActions?: Action[] }) {
  const [action, setAction] = useState<Action>(initialAction);
  const [fields, setFields] = useState({ sku: '', parent: '', warehouse: '', category: '' });
  const [checking, setChecking] = useState<'idle' | 'test' | 'read'>('idle');
  const [error, setError] = useState('');
  const [result, setResult] = useState<QueryResult | null>(null);
  const active = useRef<AbortController | null>(null);
  const busy = checking !== 'idle';
  const next = result?.action === 'orders' || result?.action === 'warehouses' ? result.data.next_token : null;
  useEffect(() => () => active.current?.abort(), []);

  function clear() {
    active.current?.abort();
    active.current = null;
    setChecking('idle');
    setError('');
    setResult(null);
  }

  function switchTo(value: Action, category?: string) {
    clear();
    setAction(value);
    if (category) setFields(previous => ({ ...previous, category }));
  }

  async function query(selected: NoonRead['action'], cursor?: string) {
    const values = selected === 'test' ? {} : Object.fromEntries(actionFields[selected].map(key => [key, fields[key]]));
    const parsed = noonRead.safeParse({ action: selected, mode, ...values, ...(cursor ? { cursor } : {}) });
    if (!parsed.success) { setError('请检查查询条件。类目使用完整代码，SKU 不能包含路径分隔符。'); return; }
    if (!cursor) setResult(null);
    setError('');
    const controller = new AbortController();
    active.current = controller;
    setChecking(selected === 'test' ? 'test' : 'read');
    try {
      const response = await api.post<NoonResults[typeof selected]>('/api/noon/preview', parsed.data, {
        signal: controller.signal, timeoutMs: 20_000, cache: 'no-store', redirect: 'error',
      });
      if (controller.signal.aborted) return;
      if (response.code !== 1 || !response.data) setError(response.msg || '读取失败，请稍后重试');
      else setResult({ action: selected, data: response.data } as QueryResult);
    } catch {
      if (!controller.signal.aborted) setError('查询未完成，请检查网络后再试。');
    } finally {
      if (active.current === controller) { active.current = null; setChecking('idle'); }
    }
  }

  return <Card className="min-w-0">
    <div className="space-y-4 p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1.5">
          <h2 className="font-semibold">{mode === 'sandbox' ? '官方静态沙箱' : '自有店铺 · 正式只读'}</h2>
          <p className="text-sm leading-6 text-muted-foreground">{mode === 'sandbox'
            ? '认证使用正式账号并消耗项目额度。查询仅返回官方模拟数据，无法确认业务权限。'
            : '每次点击都会向当前项目发起只读查询，不修改店铺或订单。'}</p>
        </div>
        <Button variant="outline" disabled={busy} onClick={() => void query('test')}>
          {checking === 'test' ? <Loader2 className="h-4 w-4 animate-spin" /> : <PlugZap className="h-4 w-4" />}测试连接
        </Button>
      </div>
      <form className="flex flex-wrap items-end gap-3" onSubmit={e => { e.preventDefault(); if (!busy) void query(action); }}>
        <div className="grid w-full min-w-0 gap-2 text-sm font-medium sm:w-44">
          查询内容
          <SelectMenu className="w-full" value={action} ariaLabel="查询内容"
            options={operations.filter(item => !allowedActions || allowedActions.includes(item.value)).map(({ label, value }) => ({ label, value }))} onChange={v => switchTo(v as Action)} />
        </div>
        {actionFields[action].map(field => <label key={field} className="grid min-w-0 basis-full gap-2 text-sm font-medium sm:flex-1 sm:basis-40">
          {keyFields[field].title}
          <Input className="h-9" placeholder={keyFields[field].placeholder} value={fields[field]}
            maxLength={field === 'category' ? 250 : field === 'warehouse' ? 128 : 200}
            onChange={e => { clear(); setFields({ ...fields, [field]: e.target.value }); }} required />
        </label>)}
        <Button type="submit" disabled={busy || actionFields[action].some(key => !fields[key].trim())}>
          {checking === 'read' && <Loader2 className="h-4 w-4 animate-spin" />}查询
        </Button>
        {busy && <Button type="button" variant="ghost" onClick={clear}>取消</Button>}
      </form>
      <p className="text-sm text-muted-foreground">{operations.find(item => item.value === action)?.hint}</p>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    </div>
    {result && <div aria-live="polite" className="space-y-4 border-t p-4 text-sm [overflow-wrap:anywhere] sm:p-6">
      <ReadResults result={result} chooseCategory={code => switchTo('requirements', code)} />
      {result.action === 'stock' && mode === 'live-readonly' &&
        <NoonStockAdjustmentForm stock={result.data} disabled={busy} />}
      {next && <Button variant="outline" disabled={busy} onClick={() => void query(action, next)}>下一页 <ArrowRight className="h-4 w-4" /></Button>}
    </div>}
  </Card>;
}
