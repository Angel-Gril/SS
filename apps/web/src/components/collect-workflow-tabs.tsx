'use client';

import Link from 'next/link';
import { cn } from '@/lib/utils';

type WorkflowTab = 'collect' | 'batch' | 'listing';

const TABS: { key: WorkflowTab; label: string; href: string }[] = [
  { key: 'collect', label: '单品 / 跟卖采集', href: '/collect' },
  { key: 'batch', label: 'SKU 批量采集', href: '/collect/batch' },
  { key: 'listing', label: 'SKU 改款工作台', href: '/listing' },
];

export function CollectWorkflowTabs({ active }: { active: WorkflowTab }) {
  return (
    <div className="inline-flex items-center gap-1 rounded-xl border bg-muted/40 p-1">
      {TABS.map((tab) => {
        const isCurrent = tab.key === active;
        return (
          <Link
            key={tab.key}
            href={tab.href}
            className={cn(
              'rounded-lg px-3 py-1.5 text-xs font-medium transition-colors',
              isCurrent
                ? 'bg-background text-primary shadow-sm ring-1 ring-primary/20'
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
