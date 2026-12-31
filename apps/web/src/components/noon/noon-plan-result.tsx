
'use client';

import { Download } from 'lucide-react';
import type { NoonListingPlan } from 'shared/noon-listing';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';

function exportPlan(plan: NoonListingPlan) {
  const uri = URL.createObjectURL(new Blob([JSON.stringify({ kind: 'noon-listing-plan', ...plan }, null, 2)], { type: 'application/json' }));
  const anchor = document.createElement('a');
  anchor.href = uri; anchor.download = 'noon-listing-plan.json'; anchor.click();
  setTimeout(() => URL.revokeObjectURL(uri), 1000);
}

export function NoonPlanResult({ plan }: { plan: NoonListingPlan }) {
  const requests = [
    ['双语商品内容', plan.contentRequest ? { method: 'POST', path: '/content/v1/product/upsert', body: plan.contentRequest } : null],
    ['Global 包裹资料', plan.packagingRequest],
    ['价格', plan.pricingRequest],
    ['分仓库存', plan.stockRequest],
  ] as const;
  return <Card className="min-w-0 space-y-4 p-4 sm:p-6" aria-label="预检结果">
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div className="space-y-1.5">
        <div className="flex flex-wrap items-center gap-2"><h2 className="font-semibold">预检结果</h2>
          <Badge variant={plan.rules === 'live-readonly' ? 'success' : 'secondary'}>
            {plan.rules === 'live-readonly' ? '已读取正式类目规则' : plan.rules === 'sandbox' ? '官方静态沙箱规则' : '本机检查'}
          </Badge>
          <Badge variant="outline">{plan.currency}</Badge>
        </div>
        <p className="text-sm text-muted-foreground">待处理 {plan.blocking.length} 项 · {requests.filter(([, value]) => Boolean(value)).length} 份请求示例</p>
      </div>
      <Button variant="outline" size="sm" onClick={() => exportPlan(plan)}><Download className="h-4 w-4" />导出预检报告</Button>
    </div>
    {plan.blocking.length > 0 && <ul className="space-y-2 rounded-lg border border-amber-300/40 bg-amber-50/40 p-3 text-sm dark:bg-amber-950/20">
      {plan.blocking.map(({ field, message }) => <li key={field + message} className="leading-6 [overflow-wrap:anywhere]">
        <code className="mr-2 text-xs text-muted-foreground">{field}</code>{message}
      </li>)}
    </ul>}
    <ul className="list-disc space-y-1 pl-5 text-xs leading-5 text-muted-foreground">{plan.notes.map((item, i) => <li key={i}>{item}</li>)}</ul>
    {requests.map(([title, value]) => value && <details key={title} className="min-w-0 rounded-lg border bg-background">
      <summary className="cursor-pointer px-3 py-2 text-sm font-medium focus-visible:ring-2 focus-visible:ring-ring">{title} · 示例报文</summary>
      <pre className="max-h-96 min-w-0 max-w-full overflow-auto whitespace-pre-wrap p-3 text-xs leading-5 [overflow-wrap:anywhere]">{JSON.stringify(value, null, 2)}</pre>
    </details>)}
  </Card>;
}
