'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Box, ClipboardList, Package, RefreshCw, Store, Truck, Warehouse } from 'lucide-react';
import { cn } from '@/lib/utils';

export type ChannelLink = {
  key: 'listings' | 'products' | 'prices' | 'inventory' | 'orders' | 'fulfillment' | 'shops' | 'sync';
  label: string;
  href: string;
};
const icons = { listings: ClipboardList, products: Package, prices: Box, inventory: Warehouse, orders: ClipboardList, fulfillment: Truck, shops: Store, sync: RefreshCw };

export function ChannelWorkspace({ name, description, links, children }: {
  name: string; description: string; links: ChannelLink[]; children: React.ReactNode;
}) {
  const current = usePathname();
  return <div className="min-w-0 space-y-5">
    <section className="min-w-0 rounded-xl border bg-card">
      <div className="space-y-1 px-4 pt-4 sm:px-6 sm:pt-5">
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <Link href="/dashboard" className="rounded-sm hover:text-primary focus-visible:ring-2 focus-visible:ring-ring">工作台</Link>
          <span aria-hidden="true">/</span><span>平台</span>
        </div>
        <h1 className="text-2xl font-semibold tracking-tight">{name}</h1>
        <p className="text-sm leading-6 text-muted-foreground">{description}</p>
      </div>
      <nav className="mt-3 flex flex-wrap gap-x-4 gap-y-1 px-4 sm:gap-x-6 sm:px-6" aria-label={name + ' 平台工作区'}>
        {links.map(({ key, href, label }) => {
          const Icon = icons[key];
          const active = current === href || current.startsWith(href + '/');
          return <Link key={key} href={href} aria-current={active ? 'page' : undefined} prefetch={false}
            className={cn('inline-flex min-h-10 items-center gap-1.5 border-b-2 border-transparent text-sm font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring', active && 'border-primary text-primary')}>
            <Icon className="h-3.5 w-3.5" aria-hidden="true" />{label}
          </Link>;
        })}
      </nav>
    </section>
    {children}
  </div>;
}
