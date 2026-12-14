'use client';

import { memo } from 'react';
import { ImageOff } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import {
  toFiniteNumber,
  type OzonStatusTone,
  type ProductProfitFilter,
} from './product-types';

export const ProductImage = memo(function ProductImage({ src }: { src?: string }) {
  if (!src) {
    return (
      <div className="h-11 w-11 rounded-md border bg-muted flex items-center justify-center">
        <ImageOff className="h-4 w-4 text-muted-foreground" />
      </div>
    );
  }
  return (
    <img
      src={src}
      alt=""
      className="h-11 w-11 rounded-md border object-cover bg-muted"
      onError={(e) => {
        (e.target as HTMLImageElement).style.display = 'none';
      }}
    />
  );
});

export function getStatusBadgeVariant(
  tone: OzonStatusTone,
): 'success' | 'warning' | 'destructive' | 'secondary' | 'default' {
  if (tone === 'success') return 'success';
  if (tone === 'warning') return 'warning';
  if (tone === 'danger') return 'destructive';
  if (tone === 'info') return 'default';
  return 'secondary';
}

export const StatusBadge = memo(function StatusBadge({
  status,
  visibility,
  syncStatus,
  ozonStatusName,
  ozonStatusDescription,
  ozonModerateStatus,
  ozonStatusTone,
}: {
  status: string | null;
  visibility: string | null;
  syncStatus?: string | null;
  ozonStatusName?: string | null;
  ozonStatusDescription?: string | null;
  ozonModerateStatus?: string | null;
  ozonStatusTone?: OzonStatusTone | null;
}) {
  const visibilityKey = String(visibility || '').toLowerCase();
  const syncKey = String(syncStatus || '').toLowerCase();
  if (visibilityKey === 'missing' || syncKey === 'missing') {
    return (
      <Badge variant="destructive" title="最近一次同步时 OZON 当前商品列表未返回该商品">
        同步缺失
      </Badge>
    );
  }
  if (visibilityKey === 'archived') return <Badge variant="secondary">已下架</Badge>;
  const label = ozonStatusName || ozonStatusDescription || status || '-';
  if (ozonStatusTone) {
    return (
      <Badge variant={getStatusBadgeVariant(ozonStatusTone)} title={ozonStatusDescription || undefined}>
        {label}
      </Badge>
    );
  }
  const key = `${status || ''} ${ozonStatusName || ''} ${ozonStatusDescription || ''} ${ozonModerateStatus || ''}`.toLowerCase();
  if (key.includes('failed') || key.includes('reject') || key.includes('ошиб') || key.includes('отклон')) {
    return (
      <Badge variant="destructive" title={ozonStatusDescription || undefined}>
        {label}
      </Badge>
    );
  }
  if (key.includes('moder') || key.includes('модерац') || key.includes('провер')) {
    return (
      <Badge variant="warning" title={ozonStatusDescription || undefined}>
        {label}
      </Badge>
    );
  }
  if (
    key.includes('price_sent') ||
    key.includes('processed') ||
    key.includes('sale') ||
    key.includes('прода') ||
    key.includes('готов')
  ) {
    return (
      <Badge variant="success" title={ozonStatusDescription || undefined}>
        {label}
      </Badge>
    );
  }
  return (
    <Badge variant="secondary" title={ozonStatusDescription || undefined}>
      {label}
    </Badge>
  );
});

export const ProfitBadge = memo(function ProfitBadge({
  tier,
  marginPct,
}: {
  tier?: ProductProfitFilter | null;
  marginPct?: string | null;
}) {
  if (!tier || tier === 'all' || tier === 'unknown') return null;
  const config: Record<
    Exclude<ProductProfitFilter, 'all' | 'unknown'>,
    { label: string; className: string }
  > = {
    unprofitable: {
      label: '不利',
      className: 'border-red-200 bg-red-50 text-red-700 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-300',
    },
    medium: {
      label: '中等',
      className: 'border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-300',
    },
    profitable: {
      label: '有利',
      className: 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-300',
    },
    very_profitable: {
      label: '超级有利',
      className: 'border-sky-200 bg-sky-50 text-sky-700 dark:border-sky-900/60 dark:bg-sky-950/30 dark:text-sky-300',
    },
  };
  const item = config[tier as keyof typeof config];
  if (!item) return null;
  const margin = toFiniteNumber(marginPct);
  return (
    <span className={`inline-flex w-fit shrink-0 items-center gap-1 whitespace-nowrap rounded border px-1.5 py-0.5 text-[10px] font-medium leading-none ${item.className}`}>
      {item.label}
      {margin != null && <span className="tabular-nums">{margin.toFixed(1)}%</span>}
    </span>
  );
});

export const OzonPriceIndexBadge = memo(function OzonPriceIndexBadge({
  tier,
  competitorPrice,
}: {
  tier?: ProductProfitFilter | null;
  competitorPrice?: string | null;
}) {
  if (!tier || tier === 'all' || tier === 'unknown') return null;
  const config: Record<
    Exclude<ProductProfitFilter, 'all' | 'unknown'>,
    { label: string; className: string }
  > = {
    unprofitable: {
      label: 'Ozon不利',
      className: 'border-red-200 bg-red-50 text-red-700 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-300',
    },
    medium: {
      label: 'Ozon中等',
      className: 'border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-300',
    },
    profitable: {
      label: 'Ozon有利',
      className: 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-300',
    },
    very_profitable: {
      label: 'Ozon超级有利',
      className: 'border-sky-200 bg-sky-50 text-sky-700 dark:border-sky-900/60 dark:bg-sky-950/30 dark:text-sky-300',
    },
  };
  const item = config[tier as keyof typeof config];
  if (!item) return null;
  return (
    <span
      className={`inline-flex w-fit shrink-0 items-center gap-1 whitespace-nowrap rounded border px-1.5 py-0.5 text-[10px] font-medium leading-none ${item.className}`}
      title={competitorPrice ? `对手价格：${competitorPrice}` : undefined}
    >
      {item.label}
      {competitorPrice && <span className="tabular-nums">{competitorPrice}</span>}
    </span>
  );
});
