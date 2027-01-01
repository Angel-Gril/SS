'use client';

import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { Suspense } from 'react';
import { Button } from '@/components/ui/button';
import { managedTab } from './managed-market-model';
import { ManagedMarketPanel } from './managed-market-panel';
import { MarketReadPanel } from './market-read-panel';

function SyncTabs({ scopeHelp }: { scopeHelp: string }) {
  const path = usePathname();
  const managed = managedTab(useSearchParams());
  return <div className="min-w-0 space-y-4">
    <nav aria-label="同步方式" className="flex flex-wrap gap-1 rounded-lg border bg-card p-1">
      <Button asChild size="sm" variant={managed ? 'ghost' : 'secondary'}>
        <Link href={path} prefetch={false} scroll={false} aria-current={!managed ? 'page' : undefined}>本机单连接</Link>
      </Button>
      <Button asChild size="sm" variant={managed ? 'secondary' : 'ghost'}>
        <Link href={path + '?tab=managed'} prefetch={false} scroll={false} aria-current={managed ? 'page' : undefined}>多店铺同步</Link>
      </Button>
    </nav>
    {managed ? <ManagedMarketPanel /> : <MarketReadPanel scopeHelp={scopeHelp} />}
  </div>;
}

export function MarketSyncPage({ scopeHelp }: { scopeHelp: string }) {
  return <Suspense fallback={<p role="status" className="text-sm text-muted-foreground">正在打开只读同步…</p>}>
    <SyncTabs scopeHelp={scopeHelp} />
  </Suspense>;
}
