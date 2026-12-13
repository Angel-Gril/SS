'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Activity, ArrowRight, Loader2, Upload } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { api } from '@/lib/api';
import { formatDate } from '@/lib/utils';

interface ActivityEntry {
  id: string;
  channel: '精铺直连' | '采集上架' | '货盘铺货';
  title: string;
  subtitle: string;
  statusLabel: string;
  statusTone: 'ok' | 'warn' | 'err' | 'muted';
  createdAt: string;
  href: string;
}

interface ListingTaskRow {
  id: string;
  status: string;
  createdAt: string;
  shop?: { name?: string };
  payload?: { itemCount?: number; mode?: string; offerIds?: string[]; sourceSkus?: string[] } | null;
}

interface SupplyRow {
  id: string;
  title: string;
  createdAt: string;
  metadata?: {
    directListing?: {
      syncedAt?: string;
      itemCount?: number;
      items?: Array<{ offerId?: string }>;
    };
  } | null;
}

interface CatalogRow {
  id: string;
  titleZh: string;
  shopName: string;
  offerId: string;
  status: string;
  createdAt: string;
}

function statusBadgeClass(tone: ActivityEntry['statusTone']): string {
  if (tone === 'ok') return 'border-emerald-200 bg-emerald-50 text-emerald-700';
  if (tone === 'err') return 'border-red-200 bg-red-50 text-red-700';
  if (tone === 'warn') return 'border-amber-200 bg-amber-50 text-amber-700';
  return 'border-border bg-muted text-muted-foreground';
}

export function RecentActivityCard() {
  const [entries, setEntries] = useState<ActivityEntry[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      api.get<{ rows?: ListingTaskRow[] }>('/api/listing/tasks?limit=5').catch(() => ({ code: 0, data: undefined })),
      api.get<{ rows?: SupplyRow[] }>('/api/supply?offset=0&limit=5').catch(() => ({ code: 0, data: undefined })),
      api.get<CatalogRow[]>('/api/catalog/my-listings').catch(() => ({ code: 0, data: undefined })),
    ]).then(([tasksRes, supplyRes, catalogRes]) => {
      if (cancelled) return;
      const merged: ActivityEntry[] = [];

      if (tasksRes.code === 1 && Array.isArray(tasksRes.data?.rows)) {
        for (const t of tasksRes.data.rows) {
          const count = t.payload?.itemCount || t.payload?.offerIds?.length || t.payload?.sourceSkus?.length || 1;
          const tone: ActivityEntry['statusTone'] =
            t.status === 'SUCCESS' ? 'ok' : t.status === 'FAILED' ? 'err' : 'warn';
          const statusLabel =
            t.status === 'SUCCESS' ? '成功' : t.status === 'FAILED' ? '失败' : t.status === 'RUNNING' ? '上架中' : '待执行';
          merged.push({
            id: `task-${t.id}`,
            channel: '采集上架',
            title: `${t.shop?.name || 'Ozon 店铺'} · ${t.payload?.mode === 'follow' ? '跟卖' : '改款复制'} ${count} 件`,
            subtitle: t.payload?.offerIds?.[0] || t.payload?.sourceSkus?.[0] || t.id.slice(0, 10),
            statusLabel,
            statusTone: tone,
            createdAt: t.createdAt,
            href: `/listing-logs?jobId=${encodeURIComponent(t.id)}`,
          });
        }
      }

      if (supplyRes.code === 1 && Array.isArray(supplyRes.data?.rows)) {
        for (const s of supplyRes.data.rows) {
          const dl = s.metadata?.directListing;
          const items = Array.isArray(dl?.items) ? dl.items : [];
          if (!items.length) continue;
          merged.push({
            id: `jingpu-${s.id}`,
            channel: '精铺直连',
            title: s.title,
            subtitle: `已同步 ${dl?.itemCount || items.length} 货号${items[0]?.offerId ? ` · ${items[0].offerId}` : ''}`,
            statusLabel: '已上架',
            statusTone: 'ok',
            createdAt: dl?.syncedAt || s.createdAt,
            href: '/listing-logs',
          });
        }
      }

      if (catalogRes.code === 1 && Array.isArray(catalogRes.data)) {
        for (const c of catalogRes.data.slice(0, 5)) {
          const tone: ActivityEntry['statusTone'] =
            c.status === 'active' ? 'ok' : c.status === 'failed' ? 'err' : 'warn';
          const statusLabel =
            c.status === 'active' ? '已开售' : c.status === 'failed' ? '失败' : c.status === 'imported_no_warehouse' ? '待配仓' : '审核中';
          merged.push({
            id: `catalog-${c.id}`,
            channel: '货盘铺货',
            title: c.titleZh,
            subtitle: `${c.shopName} · ${c.offerId}`,
            statusLabel,
            statusTone: tone,
            createdAt: c.createdAt,
            href: '/listing-logs',
          });
        }
      }

      merged.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
      setEntries(merged.slice(0, 6));
      setLoading(false);
    });
    return () => { cancelled = true; };
  }, []);

  return (
    <Card>
      <CardHeader className="pb-2.5 flex flex-row items-center justify-between">
        <CardTitle className="text-sm font-semibold flex items-center gap-2">
          <Activity className="h-4 w-4 text-primary" />
          最近上架与同步动态
        </CardTitle>
        <Link href="/listing-logs" className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
          全部日志
          <ArrowRight className="h-3 w-3" />
        </Link>
      </CardHeader>
      <CardContent>
        {loading ? (
          <div className="flex items-center justify-center py-8 text-xs text-muted-foreground gap-2">
            <Loader2 className="h-4 w-4 animate-spin" />
            加载最近动态...
          </div>
        ) : entries.length === 0 ? (
          <div className="py-8 text-center space-y-3">
            <p className="text-xs text-muted-foreground">暂无近期上架或精铺同步记录</p>
            <Button asChild size="sm" variant="outline" className="h-8 gap-1.5 text-xs">
              <Link href="/collect/batch">
                <Upload className="h-3.5 w-3.5" />
                去批量采集上架
              </Link>
            </Button>
          </div>
        ) : (
          <div className="divide-y">
            {entries.map((item) => (
              <Link
                key={item.id}
                href={item.href}
                className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0 hover:bg-muted/40 -mx-2 px-2 rounded-md transition-colors"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <Badge variant="secondary" className="text-[10px] px-1.5 py-0 font-normal shrink-0">
                      {item.channel}
                    </Badge>
                    <span className="truncate text-xs font-medium text-foreground">{item.title}</span>
                  </div>
                  <div className="mt-0.5 truncate text-[11px] text-muted-foreground">
                    {item.subtitle} · {formatDate(item.createdAt)}
                  </div>
                </div>
                <Badge variant="outline" className={`shrink-0 text-[10px] px-1.5 py-0 ${statusBadgeClass(item.statusTone)}`}>
                  {item.statusLabel}
                </Badge>
              </Link>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
