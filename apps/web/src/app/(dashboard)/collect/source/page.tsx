'use client';

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Loader2, RefreshCw, Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { SourceListingWorkbench } from '@/components/source-listing/source-listing-workbench';
import { useScopedSystemConfirmation, useSystemDialog } from '@/components/system-dialog-provider';
import { toast } from '@/components/ui/use-toast';
import { api } from '@/lib/api';
import {
  confirmAiMediaInteractiveDraftDiscard,
  createLatestRequestGuard,
} from '@/components/ai-media/source-ai-media-state';
import {
  parseSourceListingHandoff,
  type SourceListingHandoff,
} from '@/lib/source-listing-workflow';
import {
  isSourceCollectItem,
  normalizePlatform,
  sourceDisplayTitle,
} from '@/components/collect-source/source-collect-helpers';
import {
  platformTabs,
  SOURCE_LISTING_HANDOFF_KEYS,
  type DetailSection,
  type PlatformFilter,
  type SourceCollectItem,
} from '@/components/collect-source/source-collect-types';
import { SourceDetailContent } from '@/components/collect-source/source-detail-sections';
import { SourceProductRow } from '@/components/collect-source/source-product-row';

function SourceCollectPageContent() {
  const searchParams = useSearchParams();
  const handoffQuery = searchParams.toString();
  const handoffState = useMemo<{ requested: boolean; handoff: SourceListingHandoff | null; error: string }>(() => {
    const query = new URLSearchParams(handoffQuery);
    if (!SOURCE_LISTING_HANDOFF_KEYS.some((key) => query.has(key))) {
      return { requested: false, handoff: null, error: '' };
    }
    try {
      return {
        requested: true,
        handoff: { ...parseSourceListingHandoff(query), section: 'listing' },
        error: '',
      };
    } catch (error) {
      return {
        requested: true,
        handoff: null,
        error: error instanceof Error ? error.message : '来源商品工作台链接无效',
      };
    }
  }, [handoffQuery]);

  const systemDialog = useSystemDialog();
  const [items, setItems] = useState<SourceCollectItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [platform, setPlatform] = useState<PlatformFilter>('all');
  const [error, setError] = useState('');
  const [detailItem, setDetailItem] = useState<SourceCollectItem | null>(null);
  const confirmDetailDiscard = useScopedSystemConfirmation(JSON.stringify([detailItem?.id, detailItem?.updatedAt]));
  const [activeDetailSection, setActiveDetailSection] = useState<DetailSection>('overview');
  const [aiMediaInteractiveDraftDirty, setAiMediaInteractiveDraftDirty] = useState(false);
  const aiMediaInteractiveDraftDiscardRef = useRef<(() => void) | null>(null);
  const loadItemsGuardRef = useRef(createLatestRequestGuard());
  const searchRef = useRef(search);
  searchRef.current = search;

  const handleAiMediaInteractiveDraftDirtyChange = useCallback((dirty: boolean, discard?: () => void) => {
    aiMediaInteractiveDraftDiscardRef.current = dirty && discard ? discard : null;
    setAiMediaInteractiveDraftDirty(dirty);
  }, []);

  const discardAiMediaInteractiveDraft = useCallback(() => {
    aiMediaInteractiveDraftDiscardRef.current?.();
    aiMediaInteractiveDraftDiscardRef.current = null;
    setAiMediaInteractiveDraftDirty(false);
  }, []);

  const loadItems = useCallback(async (refreshTargetId?: string): Promise<SourceCollectItem | null> => {
    const isCurrent = loadItemsGuardRef.current.begin();
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams({ limit: '50', sourceGroup: 'source' });
      if (searchRef.current.trim()) params.set('search', searchRef.current.trim());
      const res = await api.get<{ total: number; rows: SourceCollectItem[] }>(`/api/collect?${params}`);
      if (!isCurrent()) return null;
      if (res.code === 1 && res.data) {
        const nextItems = res.data.rows.filter(isSourceCollectItem);
        const refreshedTarget = refreshTargetId
          ? nextItems.find((row) => row.id === refreshTargetId) || null
          : null;
        setItems(nextItems);
        setDetailItem((current) => current ? nextItems.find((row) => row.id === current.id) || current : current);
        return refreshedTarget;
      } else {
        setError(res.msg || '读取货源采集列表失败');
      }
    } catch (caught) {
      if (isCurrent()) {
        setError(caught instanceof Error ? caught.message : '读取货源采集列表失败');
      }
    } finally {
      if (isCurrent()) setLoading(false);
    }
    return null;
  }, []);

  const updateItem = useCallback((next: SourceCollectItem) => {
    setItems((prev) => prev.map((item) => (item.id === next.id ? next : item)));
    setDetailItem((current) => (current?.id === next.id ? next : current));
  }, []);

  const handleDelete = useCallback(async (item: SourceCollectItem) => {
    const confirmed = await systemDialog.confirm({
      title: '删除采集记录',
      message: `确认删除采集记录「${sourceDisplayTitle(item)}」？`,
      confirmText: '删除',
      tone: 'destructive',
    });
    if (!confirmed) return;
    const id = item.id;
    const res = await api.delete(`/api/collect/${id}`);
    if (res.code === 1) {
      setItems((prev) => prev.filter((row) => row.id !== id));
      setDetailItem((current) => (current?.id === id ? null : current));
      toast({ title: '已删除采集记录' });
    } else {
      toast({ title: res.msg || '删除采集记录失败', variant: 'destructive' });
    }
  }, [systemDialog]);

  const handleOpenDetail = useCallback((next: SourceCollectItem, section: DetailSection = 'overview') => {
    setAiMediaInteractiveDraftDirty(false);
    setDetailItem(next);
    setActiveDetailSection(section);
  }, []);

  useEffect(() => {
    if (!handoffState.requested) loadItems();
  }, [handoffState.requested]);

  const filteredItems = useMemo(() => {
    return items.filter((item) => platform === 'all' || normalizePlatform(item.sourcePlatform) === platform);
  }, [items, platform]);

  const counts = useMemo(() => {
    return platformTabs.reduce<Record<string, number>>((acc, tab) => {
      acc[tab.key] = tab.key === 'all'
        ? items.length
        : items.filter((item) => normalizePlatform(item.sourcePlatform) === tab.key).length;
      return acc;
    }, {});
  }, [items]);

  async function closeDetail() {
    if (!await confirmAiMediaInteractiveDraftDiscard(aiMediaInteractiveDraftDirty, (message) => confirmDetailDiscard({
      message, confirmText: '放弃修改', tone: 'destructive',
    }))) return;
    discardAiMediaInteractiveDraft();
    setDetailItem(null);
  }

  if (handoffState.requested) {
    return (
      <div className="space-y-4">
        {handoffState.error ? (
          <div className="rounded-md border border-red-200 bg-red-50 px-3 py-3 text-sm text-red-700">
            无法打开来源商品上架工作台：{handoffState.error}
          </div>
        ) : null}
        {handoffState.handoff ? <SourceListingWorkbench handoff={handoffState.handoff} /> : null}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">1688商品采集</h1>
          <div className="text-sm text-muted-foreground mt-1">
            查看插件采集的 1688/淘宝/拼多多货源、精铺直连上架状态及待加工商品
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center rounded-lg border bg-muted/40 p-0.5 text-xs">
            <span className="rounded-md bg-background px-2.5 py-1 font-medium text-primary shadow-sm">
              1688商品采集
            </span>
            <Link
              href="/supply/goods"
              className="rounded-md px-2.5 py-1 text-muted-foreground transition-colors hover:text-foreground"
            >
              供货采购台账
            </Link>
          </div>
          <Button variant="outline" onClick={() => void loadItems()} disabled={loading}>
            {loading ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <RefreshCw className="h-4 w-4 mr-2" />}
            刷新
          </Button>
        </div>
      </div>

      <Card>
        <CardHeader className="pb-3">
          <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
            <div className="flex flex-wrap gap-2">
              {platformTabs.map((tab) => (
                <Button
                  key={tab.key}
                  type="button"
                  variant={platform === tab.key ? 'default' : 'outline'}
                  size="sm"
                  onClick={() => setPlatform(tab.key)}
                >
                  {tab.label}
                  <span className="ml-2 text-xs opacity-70">{counts[tab.key] || 0}</span>
                </Button>
              ))}
            </div>
            <div className="flex gap-2 md:w-80">
              <div className="relative flex-1">
                <Search className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                <Input
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') loadItems();
                  }}
                  className="pl-9"
                  placeholder="标题 / SKU / 商品ID"
                />
              </div>
              <Button variant="outline" onClick={() => void loadItems()}>搜索</Button>
            </div>
          </div>
        </CardHeader>
        <CardContent>
          {error && <div className="mb-3 rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</div>}
          <div className="space-y-3">
            {loading ? (
              <div className="rounded-md border px-3 py-10 text-center text-muted-foreground">
                <Loader2 className="mr-2 inline h-5 w-5 animate-spin" />
                读取中
              </div>
            ) : filteredItems.length === 0 ? (
              <div className="rounded-md border px-3 py-10 text-center text-muted-foreground">暂无货源采集记录</div>
            ) : filteredItems.map((item) => (
              <SourceProductRow
                key={item.id}
                item={item}
                onDetail={handleOpenDetail}
                onDelete={handleDelete}
              />
            ))}
          </div>
        </CardContent>
      </Card>

      {detailItem && (
        <Dialog open={!!detailItem} onOpenChange={(open) => { if (!open) closeDetail(); }}>
          <DialogContent className="max-w-4xl max-h-[85vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle>采集详情</DialogTitle>
              <DialogDescription className="sr-only">
                查看来源商品证据、SKU、素材、翻译和 Ozon 上架草稿状态。
              </DialogDescription>
            </DialogHeader>
            <SourceDetailContent
              item={detailItem}
              activeSection={activeDetailSection}
              onSectionChange={setActiveDetailSection}
              onItemUpdate={updateItem}
              onRefreshItem={() => loadItems(detailItem.id)}
              aiMediaInteractiveDraftDirty={aiMediaInteractiveDraftDirty}
              onAiMediaInteractiveDraftDirtyChange={handleAiMediaInteractiveDraftDirtyChange}
              onDiscardAiMediaInteractiveDraft={discardAiMediaInteractiveDraft}
            />
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}

export default function SourceCollectPage() {
  return (
    <Suspense fallback={<div className="rounded-md border px-3 py-10 text-center text-muted-foreground">正在读取来源商品工作台</div>}>
      <SourceCollectPageContent />
    </Suspense>
  );
}
