'use client';

import Link from 'next/link';
import { cn } from '@/lib/utils';

type WorkflowTab = 'batch' | 'collect' | 'listing' | 'pool';

const TABS: { key: WorkflowTab; label: string; href: string }[] = [
  { key: 'batch', label: 'SKU 批量采集', href: '/collect/batch' },
  { key: 'collect', label: '已采集商品库', href: '/collect' },
  { key: 'listing', label: 'SKU 改款工作台', href: '/listing' },
  { key: 'pool', label: '选品候选池', href: '/selection-pool' },
];

export function CollectWorkflowTabs({ active }: { active: WorkflowTab }) {
  return (
    <div className="inline-flex flex-wrap items-center gap-1 rounded-xl border bg-muted/40 p-1">
      {TABS.map((tab) => {
        const isCurrent = tab.key === active;
        return (
          <Link
            key={tab.key}
            href={tab.href}
            className={cn(
              'rounded-lg px-3 py-1.5 text-xs font-medium transition-colors',
              isCurrent
                ? 'bg-card text-foreground shadow-sm ring-1 ring-border'
                : 'text-muted-foreground hover:text-foreground',
            )}
          >
            {tab.label}
          </Link>
        );
      })}
    </div>
  );
}
