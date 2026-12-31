'use client';

import { useEffect, useRef, useState } from 'react';
import { Loader2, RefreshCw, ShieldCheck } from 'lucide-react';
import type { YandexMarketDiagnostics } from 'shared/yandex-market-diagnostics';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { api } from '@/lib/api';

const availability = {
  AVAILABLE: 'API 可用',
  DISABLED_BY_INACTIVITY: '超过 90 天未展示商品，API 已停用',
  DISABLED_BY_NO_ACTIVE_CONTRACT: '未找到有效合同，API 已停用',
  MANUALLY_DISABLED: '店铺已手动停用 API',
  DISABLED_BY_NO_PLACEMENT_TYPE: '尚未接入履约模式，API 已停用',
};

function Results({ data }: { data: YandexMarketDiagnostics }) {
  const { campaign, qualification: check, scopeChecks, token } = data;
  const model = campaign.placementType === 'FBS' ? 'FBS / Express' : campaign.placementType;
  const tasks = [
    ['商品同步', check.productSyncReadReady],
    ['订单同步', check.orderSyncReadReady],
    ['交接批次查询', check.shipmentReadReady],
  ] as const;
  const permissions = [
    ['商品目录与库存', scopeChecks.catalogRead && scopeChecks.stockRead, '查看商品和卡片'],
    ['仓库与交接批次', scopeChecks.warehouseRead, '查看订单信息'],
    ['订单', scopeChecks.orderRead, '查看订单信息或查看财务信息和报告'],
    ['独立价格查询', scopeChecks.pricingRead, '查看价格'],
    ['改价接口', scopeChecks.pricingWrite, '价格管理'],
    ['库存写入接口', scopeChecks.stockWrite, '商品和卡片管理'],
  ] as const;
  const checkedAt = new Date(data.checkedAt);
  return <div className="min-w-0 space-y-4 text-sm">
    <div className="flex flex-wrap items-center gap-2 rounded-lg bg-muted/60 p-3">
      <Badge variant={campaign.apiAvailability === 'AVAILABLE' ? 'success' : 'warning'}>
        {campaign.apiAvailability ? availability[campaign.apiAvailability] : '未返回 API 准入状态'}
      </Badge>
      <span>{model || '履约模式未知'}</span>
      <span className="text-xs text-muted-foreground">商家 ID {campaign.businessId}</span>
      <time dateTime={data.checkedAt} className="text-xs text-muted-foreground sm:ml-auto">
        {checkedAt.toLocaleTimeString('zh-CN')} 检查
      </time>
    </div>
    {(!check.shopActive || check.businessMapping !== 'MATCHED') &&
      <p role="status" className="text-amber-800 dark:text-amber-300">
        {!check.shopActive ? 'ERP 店铺连接异常。' : 'ERP 尚未确认商家绑定。'}请在店铺列表测试连接后重新诊断。
      </p>}
    <section className="space-y-2">
      <h3 className="font-semibold">读取条件</h3>
      <div className="grid gap-2 sm:grid-cols-3">
        {tasks.map(([label, ready]) => <div key={label} className="flex items-center justify-between gap-2 rounded-md border px-3 py-2 sm:flex-col sm:items-start sm:py-3">
          <span>{label}</span>
          <Badge variant={ready ? 'success' : 'warning'}>{!ready ? '条件未满足' : label === '交接批次查询' ? '仅限 FBS' : '条件满足'}</Badge>
        </div>)}
      </div>
      <p className="text-xs leading-5 text-muted-foreground">
        商品同步会读取商品、库存和仓库，价格取自店铺商品列表。
        {!check.warehouseModelSupported && '当前仓库查询仅支持 FBS、Express 和 DBS。'}
        {check.shipmentModelSupported ? '店铺资料未区分 FBS 和 Express，交接批次查询仅限 FBS。' : '交接批次查询仅限 FBS。'}
      </p>
    </section>
    <section className="space-y-2">
      <h3 className="font-semibold">令牌权限</h3>
      <ul className="divide-y">
        {permissions.map(([label, granted, required]) => <li key={label} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-2">
          <span>{label}</span>
          <Badge variant={granted ? 'success' : 'warning'}>{granted ? '已声明' : '未声明'}</Badge>
          {!granted && <span className="basis-full text-xs text-muted-foreground">所需权限为「{required}」</span>}
        </li>)}
      </ul>
      {token.unknownScopeCount > 0 && <p className="text-xs text-muted-foreground">另有 {token.unknownScopeCount} 项未识别权限，未计入结果。</p>}
      <details className="text-xs">
        <summary className="cursor-pointer py-1 font-medium text-primary">查看令牌声明（{token.authScopes.length} 项）</summary>
        <ul className="mt-2 space-y-1 break-all rounded-md bg-muted p-3 font-mono">
          {token.authScopes.map(scope => <li key={scope}>{scope}</li>)}
          {!token.authScopes.length && <li>未返回已识别的权限</li>}
        </ul>
      </details>
    </section>
    <p className="text-xs leading-5 text-muted-foreground">请在 Yandex 卖家后台按需调整权限，变更可能需要 10 分钟生效。诊断仅核对声明和店铺信息。改价还需读取商品，库存修改还需读取仓库，实际结果以平台响应为准。</p>
  </div>;
}

type Shop = { id: string; name: string; clientId: string | null; status: string };

export function YandexShopDiagnostics({ shop, disabled }: { shop: Shop; disabled: boolean }) {
  const [open, setOpen] = useState(false);
  const [data, setData] = useState<YandexMarketDiagnostics | null>(null);
  const [error, setError] = useState('');
  const active = useRef<AbortController | null>(null);
  useEffect(() => () => active.current?.abort(), []);

  async function diagnose() {
    active.current?.abort();
    const controller = new AbortController();
    active.current = controller;
    setData(null);
    setError('');
    try {
      const response = await api.get<YandexMarketDiagnostics>(`/api/yandex-market/${encodeURIComponent(shop.id)}/diagnostics`, {
        signal: controller.signal, cache: 'no-store',
      });
      if (controller.signal.aborted) return;
      if (response.code !== 1 || !response.data) setError(response.msg || '诊断失败，请稍后再试。');
      else if (response.data.campaign.id !== shop.clientId?.trim()) setError('店铺配置已变更，请刷新页面。');
      else setData(response.data);
    } catch {
      if (!controller.signal.aborted) setError('无法完成诊断，请检查网络后重试。');
    }
  }

  function changeOpen(value: boolean) {
    setOpen(value);
    if (value) void diagnose();
    else {
      active.current?.abort();
      setData(null);
      setError('');
    }
  }

  const loading = !data && !error;
  return <Dialog open={open} onOpenChange={changeOpen}>
    <DialogTrigger asChild>
      <Button size="sm" variant="outline" disabled={disabled || shop.status === 'DISABLED'}>
        <ShieldCheck className="h-3.5 w-3.5" />权限诊断
      </Button>
    </DialogTrigger>
    <DialogContent className="max-h-[90dvh] w-[calc(100%-2rem)] max-w-xl grid-cols-[minmax(0,1fr)] grid-rows-[auto_minmax(0,1fr)_auto] rounded-lg bg-card p-4 sm:p-6">
      <DialogHeader className="pr-5 text-left">
        <DialogTitle>店铺权限诊断</DialogTitle>
        <DialogDescription className="break-words">{shop.name} · Campaign ID {shop.clientId || '未配置'}</DialogDescription>
      </DialogHeader>
      <div className="min-h-0 overflow-y-auto overscroll-contain" aria-live="polite">
        {loading && <p role="status" className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" />正在读取店铺信息和令牌权限…
        </p>}
        {error && <p role="alert" className="py-3 text-sm text-destructive">{error}</p>}
        {data && <Results data={data} />}
      </div>
      <DialogFooter className="flex-row justify-end gap-2 sm:space-x-0">
        <Button variant="outline" onClick={() => changeOpen(false)}>关闭</Button>
        <Button disabled={loading} onClick={() => void diagnose()}><RefreshCw className="h-4 w-4" />重新诊断</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}
