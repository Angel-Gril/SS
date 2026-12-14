'use client';

import { Suspense, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { ExternalLink, Loader2, Package, RefreshCw, Rocket, ScrollText } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { ListingJobList } from '@/components/listing-job-list';
import { explainOzonError } from 'shared/ozon-error-hints';
import { normalizeListingLogJobId } from '@/lib/auth-return-to';
import { api } from '@/lib/api';
import { formatDate } from '@/lib/utils';

type LogChannel = 'collect' | 'jingpu' | 'catalog';

interface DirectSupplyRow {
  id: string;
  title: string;
  sourceUrl: string | null;
  sourcePlatform: string | null;
  createdAt: string;
  metadata?: {
    directListing?: {
      shopId?: string;
      syncedAt?: string;
      itemCount?: number;
      items?: Array<{ offerId: string; productId?: string; price?: string; currency?: string }>;
    };
  } | null;
}

interface CatalogDistributionLogRow {
  id: string;
  skuCode: string;
  titleZh: string;
  shopName: string;
  offerId: string;
  ozonTaskId: string | null;
  sellPriceCny: number;
  status: string;
  errorMessage: string | null;
  createdAt: string;
}

const CATALOG_STATUS_LABEL: Record<string, { text: string; cls: string }> = {
  submitted: { text: '待 Ozon 审核', cls: 'border-blue-200 bg-blue-50 text-blue-700' },
  active: { text: '已开售', cls: 'border-emerald-200 bg-emerald-50 text-emerald-700' },
  imported_no_warehouse: { text: '待配仓设库存', cls: 'border-amber-200 bg-amber-50 text-amber-700' },
  failed: { text: '铺货失败', cls: 'border-red-200 bg-red-50 text-red-700' },
};

function ListingLogsContent() {
  const searchParams = useSearchParams();
  const [channel, setChannel] = useState<LogChannel>('collect');
  const [filter, setFilter] = useState<'all' | 'follow' | 'clone'>('all');
  const initialJobId = normalizeListingLogJobId(searchParams.get('jobId'));

  const [jingpuRows, setJingpuRows] = useState<DirectSupplyRow[]>([]);
  const [jingpuLoading, setJingpuLoading] = useState(false);
  const [catalogRows, setCatalogRows] = useState<CatalogDistributionLogRow[]>([]);
  const [catalogLoading, setCatalogLoading] = useState(false);

  const loadJingpuLogs = useCallback(async () => {
    setJingpuLoading(true);
    try {
      const res = await api.get<{ rows: DirectSupplyRow[] }>('/api/supply?offset=0&limit=50');
      if (res.code === 1 && res.data?.rows) {
        setJingpuRows(
          res.data.rows.filter((row) => Array.isArray(row.metadata?.directListing?.items) && row.metadata!.directListing!.items!.length > 0),
        );
      }
    } finally {
      setJingpuLoading(false);
    }
  }, []);

  const loadCatalogLogs = useCallback(async () => {
    setCatalogLoading(true);
    try {
      const res = await api.get<CatalogDistributionLogRow[]>('/api/catalog/my-listings');
      if (res.code === 1 && Array.isArray(res.data)) {
        setCatalogRows(res.data);
      }
    } finally {
      setCatalogLoading(false);
    }
  }, []);

  useEffect(() => {
    if (channel === 'jingpu') void loadJingpuLogs();
    if (channel === 'catalog') void loadCatalogLogs();
  }, [channel, loadJingpuLogs, loadCatalogLogs]);

  // ListingJobList 接收 modeFilter: 'follow' | 'clone' | null
  const modeFilter = filter === 'all' ? null : filter;

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight flex items-center gap-2">
            <ScrollText className="h-6 w-6 text-primary" /> 上架日志
          </h1>
          <p className="text-muted-foreground mt-1 text-sm">
            统一查看 SKU 采集改款、精铺直连上架与精选货盘铺货的全部上架记录
          </p>
        </div>
      </div>

      <Card>
        <CardContent className="p-3 flex flex-wrap items-center justify-between gap-2.5">
          <div className="inline-flex flex-wrap items-center gap-1 rounded-lg bg-muted/60 p-1">
            <button
              type="button"
              onClick={() => setChannel('collect')}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                channel === 'collect' ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              SKU 采集与改款
            </button>
            <button
              type="button"
              onClick={() => setChannel('jingpu')}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                channel === 'jingpu' ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              精铺直连上架
            </button>
            <button
              type="button"
              onClick={() => setChannel('catalog')}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                channel === 'catalog' ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              精选货盘铺货
            </button>
          </div>

          {channel === 'collect' && (
            <div className="flex items-center gap-1" role="group" aria-label="上架模式筛选">
              {(['all', 'follow', 'clone'] as const).map((m) => (
                <Button
                  key={m}
                  size="sm"
                  variant={filter === m ? 'default' : 'outline'}
                  onClick={() => setFilter(m)}
                  aria-pressed={filter === m}
                  className="h-8 text-xs"
                >
                  {m === 'all' ? '全部' : m === 'follow' ? '跟卖' : '复制'}
                </Button>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {channel === 'collect' && (
        <ListingJobList
          modeFilter={modeFilter}
          title="任务列表"
          limit={50}
          initialJobId={initialJobId}
        />
      )}

      {channel === 'jingpu' && (
        <Card>
          <CardHeader className="pb-3 flex flex-row items-center justify-between">
            <CardTitle className="text-base flex items-center gap-2">
              <Package className="h-4 w-4 text-primary" /> 精铺直连上架记录
            </CardTitle>
            <Button size="sm" variant="outline" onClick={() => void loadJingpuLogs()} disabled={jingpuLoading}>
              {jingpuLoading ? <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5 mr-1" />}
              刷新
            </Button>
          </CardHeader>
          <CardContent className="p-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>商品名称</TableHead>
                  <TableHead>来源平台</TableHead>
                  <TableHead>已同步货号</TableHead>
                  <TableHead>同步时间</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {jingpuLoading ? (
                  <TableRow><TableCell colSpan={4} className="text-center py-8"><Loader2 className="h-5 w-5 animate-spin mx-auto" /></TableCell></TableRow>
                ) : jingpuRows.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={4} className="text-center py-10 text-sm text-muted-foreground">
                      暂无精铺扩展直连上架记录
                    </TableCell>
                  </TableRow>
                ) : jingpuRows.map((row) => {
                  const dl = row.metadata?.directListing;
                  const items = dl?.items || [];
                  const first = items[0];
                  return (
                    <TableRow key={row.id}>
                      <TableCell className="max-w-sm">
                        <div className="font-medium text-sm truncate">{row.title}</div>
                        {row.sourceUrl && (
                          <a href={row.sourceUrl} target="_blank" rel="noopener noreferrer" className="text-xs text-primary hover:underline inline-flex items-center gap-1 mt-0.5">
                            打开源链接 <ExternalLink className="h-3 w-3" />
                          </a>
                        )}
                      </TableCell>
                      <TableCell><Badge variant="outline">{row.sourcePlatform || '货源'}</Badge></TableCell>
                      <TableCell className="text-xs">
                        <Badge variant="outline" className="border-emerald-200 bg-emerald-50 text-emerald-700 mr-2">
                          共 {dl?.itemCount || items.length} 货号
                        </Badge>
                        {first && (
                          <span className="font-mono text-muted-foreground">
                            {first.offerId}{first.price ? ` · ${first.price} ${first.currency || 'CNY'}` : ''}
                          </span>
                        )}
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        {formatDate(dl?.syncedAt || row.createdAt)}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}

      {channel === 'catalog' && (
        <Card>
          <CardHeader className="pb-3 flex flex-row items-center justify-between">
            <CardTitle className="text-base flex items-center gap-2">
              <Rocket className="h-4 w-4 text-primary" /> 精选货盘铺货记录
            </CardTitle>
            <div className="flex items-center gap-2">
              <Button asChild size="sm" variant="ghost">
                <Link href="/catalog">前往精选货盘</Link>
              </Button>
              <Button size="sm" variant="outline" onClick={() => void loadCatalogLogs()} disabled={catalogLoading}>
                {catalogLoading ? <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5 mr-1" />}
                刷新
              </Button>
            </div>
          </CardHeader>
          <CardContent className="p-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>货盘商品</TableHead>
                  <TableHead>目标店铺</TableHead>
                  <TableHead>Offer ID</TableHead>
                  <TableHead className="text-right">售价</TableHead>
                  <TableHead>状态</TableHead>
                  <TableHead>提交时间</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {catalogLoading ? (
                  <TableRow><TableCell colSpan={6} className="text-center py-8"><Loader2 className="h-5 w-5 animate-spin mx-auto" /></TableCell></TableRow>
                ) : catalogRows.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={6} className="text-center py-10 text-sm text-muted-foreground">
                      暂无精选货盘铺货记录
                    </TableCell>
                  </TableRow>
                ) : catalogRows.map((row) => {
                  const st = CATALOG_STATUS_LABEL[row.status] || { text: row.status, cls: '' };
                  return (
                    <TableRow key={row.id}>
                      <TableCell className="max-w-xs">
                        <div className="font-medium text-sm truncate">{row.titleZh}</div>
                        <div className="text-[11px] font-mono text-muted-foreground">{row.skuCode}</div>
                      </TableCell>
                      <TableCell className="text-sm">{row.shopName}</TableCell>
                      <TableCell className="font-mono text-xs">{row.offerId}</TableCell>
                      <TableCell className="text-right text-sm tabular-nums">¥{row.sellPriceCny}</TableCell>
                      <TableCell>
                        <Badge variant="outline" className={st.cls}>{st.text}</Badge>
                        {row.errorMessage && (() => {
                          const hint = explainOzonError(row.errorMessage);
                          return (
                            <div className="mt-1 space-y-0.5 max-w-xs">
                              {hint && (
                                <div className="text-[11px] font-medium text-amber-700 dark:text-amber-400">
                                  {hint.label}：{hint.message}
                                </div>
                              )}
                              <div className="text-[11px] text-destructive truncate" title={row.errorMessage}>
                                {row.errorMessage}
                              </div>
                            </div>
                          );
                        })()}
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">{formatDate(row.createdAt)}</TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}
    </div>
  );
}

export default function ListingLogsPage() {
  return (
    <Suspense fallback={<div className="py-8 text-center text-sm text-muted-foreground">加载中...</div>}>
      <ListingLogsContent />
    </Suspense>
  );
}
