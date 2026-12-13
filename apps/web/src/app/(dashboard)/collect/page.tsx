'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  ArrowRight,
  Download,
  Image as ImageIcon,
  Loader2,
  RefreshCw,
  Search,
  ShoppingCart,
  Sparkles,
  Upload,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useSystemDialog } from '@/components/system-dialog-provider';
import { toast } from '@/components/ui/use-toast';
import { CollectWorkflowTabs } from '@/components/collect-workflow-tabs';
import {
  buildPublishOzonPayload,
  runAutoInheritFromOzon,
  sendToExtension,
} from '@/components/collect/collect-actions';
import {
  CollectEditImagesDialog,
  CollectEditItemDialog,
  CollectEnrichDialog,
  CollectExtFetchDialog,
  CollectOzonFetchDialog,
  CollectWatermarkDialog,
} from '@/components/collect/collect-dialogs';
import { CollectFilterBar } from '@/components/collect/collect-filter-bar';
import { CollectItemCard } from '@/components/collect/collect-item-card';
import {
  CollectBrandRiskCard,
  CollectPublishPreviewAside,
  CollectPublishPricingSection,
  CollectPublishThumbStrip,
} from '@/components/collect/collect-publish-preview';
import {
  buildPublishPreviewRows,
  formatErpCollectTargetLabel,
  type CollectedItem,
  type ExtensionPingStatus,
  type OzonCategoryCatalogEntry,
  type PublishPreviewRow,
  type RandomizeConfig,
  type Shop,
} from '@/components/collect/collect-types';
import { api } from '@/lib/api';
import {
  shouldDefaultUseItemCategoryForPublish,
  shouldHideManualOzonCategoryControls,
  shouldRequireManualOzonCategory,
} from '@/lib/collect-publish-context';
import {
  parseFiniteNumberOrDefault,
  parsePositiveNumber,
} from '@/lib/collect-publish-pricing';

const EMPTY_VARIANT_SKUS: string[] = [];
const EMPTY_PRICE_OVERRIDES: Record<string, string> = {};

export default function CollectPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const systemDialog = useSystemDialog();
  const poolSkusAppliedRef = useRef(false);
  const defaultCollectSourceGroup = 'ozon';
  const [items, setItems] = useState<CollectedItem[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [page, setPage] = useState(0);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [markupPct, setMarkupPct] = useState('');
  const [shops, setShops] = useState<Shop[]>([]);
  const [publishShopId, setPublishShopId] = useState(() => {
    if (typeof window === 'undefined') return '';
    try { return window.localStorage.getItem('ss-erp:collect:last-shop-id') || ''; } catch { return ''; }
  });
  const [publishing, setPublishing] = useState(false);
  const [showPublishDialog, setShowPublishDialog] = useState(false);
  const [publishCategoryId, setPublishCategoryId] = useState('');
  const [publishTypeId, setPublishTypeId] = useState('');
  const [publishWeight, setPublishWeight] = useState('500');
  const [publishHeight, setPublishHeight] = useState('100');
  const [publishDepth, setPublishDepth] = useState('100');
  const [publishWidth, setPublishWidth] = useState('100');
  const [publishMarkup, setPublishMarkup] = useState('');
  const [publishMarkupAmount, setPublishMarkupAmount] = useState('0');
  const [publishMode, setPublishMode] = useState<'follow' | 'clone'>('clone');
  const [publishBrandMode, setPublishBrandMode] = useState<'none' | 'own' | 'source'>('none');
  const [publishCustomBrand, setPublishCustomBrand] = useState('');
  const [copySourceRichMedia, setCopySourceRichMedia] = useState(true);
  const [pricePreviewExpanded, setPricePreviewExpanded] = useState(false);
  const [publishDiagnosticsExpanded, setPublishDiagnosticsExpanded] = useState(false);
  const [randomizeConfig, setRandomizeConfig] = useState<RandomizeConfig | null>(null);
  const [randomOfferIdEnabled, setRandomOfferIdEnabled] = useState(true);
  const [publishUseItemCategory, setPublishUseItemCategory] = useState(false);
  const [categoryCatalogQuery, setCategoryCatalogQuery] = useState('');
  const [categoryCatalogResults, setCategoryCatalogResults] = useState<OzonCategoryCatalogEntry[]>([]);
  const [categoryCatalogTotal, setCategoryCatalogTotal] = useState(0);
  const [categoryCatalogSearching, setCategoryCatalogSearching] = useState(false);
  const [categoryCatalogRefreshing, setCategoryCatalogRefreshing] = useState(false);
  const [categoryCatalogError, setCategoryCatalogError] = useState('');
  const [selectedOzonCategoryPath, setSelectedOzonCategoryPath] = useState('');
  const [inheriting, setInheriting] = useState(false);
  const [showEnrichDialog, setShowEnrichDialog] = useState(false);
  const [editItem, setEditItem] = useState<CollectedItem | null>(null);
  const [editImagesItem, setEditImagesItem] = useState<CollectedItem | null>(null);
  const [showOzonFetch, setShowOzonFetch] = useState(false);
  const [ozonFetchInput, setOzonFetchInput] = useState('');
  const [showExtFetch, setShowExtFetch] = useState(false);
  const [extFetchInput, setExtFetchInput] = useState('');
  const [extFetching, setExtFetching] = useState(false);
  const [extFetchResults, setExtFetchResults] = useState<any[] | null>(null);
  const [extFetchStatus, setExtFetchStatus] = useState('');
  const [extFetchErrors, setExtFetchErrors] = useState<string[]>([]);
  const [showWatermarkDialog, setShowWatermarkDialog] = useState(false);
  const [variantPriceOverrides, setVariantPriceOverrides] = useState<Record<string, Record<string, string>>>({});
  const [offerIdOverrides, setOfferIdOverrides] = useState<Record<string, string>>({});
  const [variantOfferIdOverrides, setVariantOfferIdOverrides] = useState<Record<string, Record<string, string>>>({});
  const [selectedVariantSkus, setSelectedVariantSkus] = useState<Record<string, string[]>>({});
  const limit = 20;

  const fetchData = useCallback(async () => {
    setLoading(true);
    const params = new URLSearchParams({
      offset: String(page * limit),
      limit: String(limit),
      sourceGroup: defaultCollectSourceGroup,
    });
    if (search) params.set('search', search);
    if (statusFilter) params.set('status', statusFilter);
    const res = await api.get<{ total: number; rows: CollectedItem[] }>(`/api/collect?${params}`);
    if (res.code === 1 && res.data) {
      setItems(res.data.rows);
      setTotal(res.data.total);
    }
    setLoading(false);
  }, [page, search, statusFilter]);

  useEffect(() => { fetchData(); }, [fetchData]);
  useEffect(() => {
    api.get<Shop[]>('/api/shops').then((res) => { if (res.code === 1 && res.data) setShops(res.data); });
    api.get<RandomizeConfig>('/api/collect/randomize-config').then((res) => {
      if (res.code === 1 && res.data) {
        setRandomizeConfig(res.data);
        setRandomOfferIdEnabled(res.data.enabled && res.data.randomOfferId);
      }
    });
  }, []);

  useEffect(() => {
    if (poolSkusAppliedRef.current) return;
    const poolSkus = searchParams.get('poolSkus');
    if (!poolSkus) return;
    const normalized = poolSkus.split(/\r?\n|,/).map((sku) => sku.trim()).filter(Boolean).join('\n');
    if (!normalized) return;
    poolSkusAppliedRef.current = true;
    setOzonFetchInput(normalized);
    setShowOzonFetch(true);
    toast({ title: `已从选品池带入 ${normalized.split('\n').length} 个 SKU` });
  }, [searchParams]);

  useEffect(() => {
    setCategoryCatalogResults([]);
    setCategoryCatalogTotal(0);
    setCategoryCatalogError('');
    setSelectedOzonCategoryPath('');
  }, [publishShopId, showPublishDialog]);

  useEffect(() => {
    function onExtBroadcast(event: MessageEvent) {
      if (event.source !== window) return;
      const d: any = event.data;
      if (!d || d.direction !== 'ss-erp:from-extension' || !d.broadcast) return;
      const evt = d.event;
      if (!evt || evt.type !== 'ss-erp:collect-completed') return;
      if (evt.phase !== 'enrichment') {
        const targetLabel = formatErpCollectTargetLabel(evt.connection);
        toast({
          title: `扩展采集完成：${evt.collected} 件${evt.errorCount ? `，${evt.errorCount} 件失败` : ''}`,
          description: targetLabel ? `写入：${targetLabel}` : undefined,
        });
      }
      fetchData();
    }
    window.addEventListener('message', onExtBroadcast);
    return () => window.removeEventListener('message', onExtBroadcast);
  }, [fetchData]);

  const handleDelete = useCallback(async (id: string) => {
    const res = await api.delete(`/api/collect/${id}`);
    if (res.code === 1) { toast({ title: '已删除' }); fetchData(); }
    else toast({ title: res.msg || '删除失败', variant: 'destructive' });
  }, [fetchData]);

  const clearVariantLocalState = useCallback((itemId: string, skus: string[]) => {
    setSelectedVariantSkus((prev) => {
      const next = { ...prev };
      const remaining = (next[itemId] || []).filter((sku) => !skus.includes(sku));
      if (remaining.length) next[itemId] = remaining;
      else delete next[itemId];
      return next;
    });
    const prune = (prev: Record<string, Record<string, string>>) => {
      const perItem = prev[itemId];
      if (!perItem) return prev;
      const next = { ...prev };
      const updated = { ...perItem };
      skus.forEach((sku) => delete updated[sku]);
      if (Object.keys(updated).length) next[itemId] = updated;
      else delete next[itemId];
      return next;
    };
    setVariantPriceOverrides(prune);
    setVariantOfferIdOverrides(prune);
  }, []);

  const toggleVariantSelect = useCallback((itemId: string, sku: string | undefined, checked: boolean) => {
    if (!sku) return;
    setSelectedVariantSkus((prev) => {
      const current = new Set(prev[itemId] || []);
      if (checked) current.add(sku);
      else current.delete(sku);
      const next = { ...prev };
      const values = Array.from(current);
      if (values.length) next[itemId] = values;
      else delete next[itemId];
      return next;
    });
  }, []);

  const toggleAllVariants = useCallback((item: CollectedItem, checked: boolean) => {
    const skus = (item.variants || []).map((v) => v.sku).filter((sku): sku is string => !!sku);
    setSelectedVariantSkus((prev) => {
      const next = { ...prev };
      if (checked && skus.length) next[item.id] = skus;
      else delete next[item.id];
      return next;
    });
  }, []);

  const setOfferIdOverride = useCallback((itemId: string, value: string) => {
    setOfferIdOverrides((prev) => {
      const next = { ...prev };
      if (value.trim()) next[itemId] = value;
      else delete next[itemId];
      return next;
    });
  }, []);

  const setVariantOfferIdOverride = useCallback((itemId: string, variantKey: string, value: string) => {
    setVariantOfferIdOverrides((prev) => {
      const next = { ...prev };
      const perItem = { ...(next[itemId] || {}) };
      if (value.trim()) perItem[variantKey] = value;
      else delete perItem[variantKey];
      if (Object.keys(perItem).length) next[itemId] = perItem;
      else delete next[itemId];
      return next;
    });
  }, []);

  const handleVariantPriceChange = useCallback((itemId: string, variantKey: string, val: string) => {
    setVariantPriceOverrides((prev) => ({
      ...prev,
      [itemId]: { ...(prev[itemId] || {}), [variantKey]: val },
    }));
  }, []);

  const handleDeleteVariant = useCallback(async (itemId: string, sku?: string) => {
    if (!sku) { toast({ title: '该变体缺少 SKU，无法删除', variant: 'destructive' }); return; }
    const confirmed = await systemDialog.confirm({
      title: '删除变体 SKU',
      message: `确认删除变体 SKU ${sku}？`,
      confirmText: '删除',
      tone: 'destructive',
    });
    if (!confirmed) return;
    const res = await api.delete(`/api/collect/${itemId}/variants/${encodeURIComponent(sku)}`);
    if (res.code === 1) {
      toast({ title: '已删除变体' });
      clearVariantLocalState(itemId, [sku]);
      fetchData();
    } else {
      toast({ title: res.msg || '删除变体失败', variant: 'destructive' });
    }
  }, [clearVariantLocalState, fetchData, systemDialog]);

  const handleBatchDeleteVariants = useCallback(async (item: CollectedItem) => {
    const skus = selectedVariantSkus[item.id] || [];
    if (!skus.length) { toast({ title: '请先选择要删除的变体', variant: 'destructive' }); return; }
    const confirmed = await systemDialog.confirm({
      title: '批量删除变体',
      message: `确认删除选中的 ${skus.length} 个变体？`,
      confirmText: '删除',
      tone: 'destructive',
    });
    if (!confirmed) return;
    const res = await api.post<{ removed?: number; missingSkus?: string[] }>(`/api/collect/${item.id}/variants/batch-delete`, { skus });
    if (res.code === 1) {
      clearVariantLocalState(item.id, skus);
      toast({ title: res.msg || `已删除 ${skus.length} 个变体` });
      fetchData();
    } else {
      toast({ title: res.msg || '批量删除变体失败', variant: 'destructive' });
    }
  }, [clearVariantLocalState, fetchData, selectedVariantSkus, systemDialog]);

  const handleSavePrice = useCallback(async (id: string, priceInput: string) => {
    const price = parseFloat(priceInput);
    if (isNaN(price)) { toast({ title: '请输入有效价格', variant: 'destructive' }); return false; }
    const res = await api.put(`/api/collect/${id}`, { purchasePrice: price });
    if (res.code === 1) { toast({ title: '价格已更新' }); fetchData(); return true; }
    toast({ title: res.msg || '更新失败', variant: 'destructive' });
    return false;
  }, [fetchData]);

  async function handleBatchMarkup() {
    if (!selectedIds.size) { toast({ title: '请先选择商品', variant: 'destructive' }); return; }
    const pct = parseFloat(markupPct);
    if (isNaN(pct)) { toast({ title: '请输入加价百分比', variant: 'destructive' }); return; }
    const batchItems = items
      .filter((i) => selectedIds.has(i.id) && i.purchasePrice)
      .map((i) => ({ id: i.id, price: parseFloat(i.purchasePrice!) }));
    const res = await api.post('/api/collect/batch-price', { items: batchItems, markupPct: pct });
    if (res.code === 1) { toast({ title: res.msg }); setSelectedIds(new Set()); fetchData(); }
    else toast({ title: res.msg || '操作失败', variant: 'destructive' });
  }

  async function pingExtensionForCollect(): Promise<ExtensionPingStatus> {
    const ping = await sendToExtension({ type: 'ss-erp:ping' }, 5000);
    if (!ping?.ok) {
      const error = String(ping?.error || ping?.msg || '').trim();
      const hint = !error || error === 'no response'
        ? '扩展未连接或版本过旧，请重新加载/更新 SS ERP 扩展后再试'
        : error;
      return { ok: false, error: hint };
    }
    return ping;
  }

  async function handleExtFetch() {
    if (!extFetchInput.trim()) { toast({ title: '请输入商品链接或Product ID', variant: 'destructive' }); return; }
    const lines = extFetchInput.trim().split('\n').map((s) => s.trim()).filter(Boolean);
    const productIds: string[] = [];
    const productUrls: string[] = [];
    for (const line of lines) {
      const match = line.match(/[-/](\d{6,})\/?(\?|$)/);
      if (match) { productIds.push(match[1]!); productUrls.push(line); continue; }
      if (/^\d{6,}$/.test(line)) { productIds.push(line); productUrls.push(''); continue; }
      toast({ title: `无法解析: ${line.slice(0, 40)}`, variant: 'destructive' });
      return;
    }
    if (!productIds.length) { toast({ title: '未解析到有效的 Product ID', variant: 'destructive' }); return; }

    setExtFetching(true);
    setExtFetchResults(null);
    setExtFetchErrors([]);
    setExtFetchStatus('正在检测浏览器扩展连接...');

    const ping = await pingExtensionForCollect();
    if (!ping.ok) {
      setExtFetching(false);
      setExtFetchStatus(`扩展未连接：${ping.error || '请确认已安装并启用 SS ERP 扩展'}`);
      toast({ title: ping.error || '扩展未连接，请确认已安装并启用 SS ERP 扩展', variant: 'destructive' });
      return;
    }
    if (!ping.hasCollectModule) {
      setExtFetching(false);
      setExtFetchStatus('扩展采集模块未加载，请在浏览器扩展管理页重新加载 SS ERP 扩展');
      toast({ title: '扩展采集模块未加载，请重新加载 SS ERP 扩展', variant: 'destructive' });
      return;
    }
    const deviceCollectReady = ping.deviceState === 'paired'
      && Array.isArray(ping.deviceScopes)
      && ping.deviceScopes.includes('capture:write');
    if (ping.deviceLegacyFallbackAllowed === false && !deviceCollectReady) {
      setExtFetching(false);
      setExtFetchStatus('设备采集授权已失效，请重新配对当前账号后再采集');
      toast({ title: '设备采集授权已失效', description: '请重新配对当前 ERP 账号和浏览器设备后再采集', variant: 'destructive' });
      return;
    }
    if ((!ping.hasEndpoint && !deviceCollectReady) || (!ping.hasToken && !deviceCollectReady)) {
      setExtFetching(false);
      const missing = !ping.hasEndpoint ? 'ERP 地址' : 'ERP Token 或设备采集授权';
      setExtFetchStatus(`扩展未配置 ${missing}，请先用右上角扩展同步登录/Token`);
      toast({ title: `扩展未配置 ${missing}`, description: '请先完成扩展自动连接或同步兼容 Token 后再采集', variant: 'destructive' });
      return;
    }

    setExtFetchStatus(`扩展已连接 v${ping.version || '-'}，正在采集并写入 ERP...`);
    const res = await sendToExtension({
      type: 'spb-self-hosted:fetch-ozon-product-to-erp',
      productIds,
      productUrls,
      collectMode: 'complete',
    }, 180000);

    setExtFetching(false);
    if (res.ok) {
      setExtFetchResults(res.data?.collected ? Array(res.data.collected).fill(null) : []);
      const errors = res.data?.errors?.map((e: any) => `${e.productId}: ${e.error}`) || [];
      setExtFetchErrors(errors);
      const connectionLabel = formatErpCollectTargetLabel(res.data?.connection);
      setExtFetchStatus(`采集完成：成功 ${res.data?.collected || 0} 件${errors.length ? `，失败 ${errors.length} 件` : ''}${connectionLabel ? `；写入 ${connectionLabel}` : ''}`);
      toast({
        title: `成功采集 ${res.data?.collected || 0} 件商品`,
        description: connectionLabel ? `写入：${connectionLabel}` : undefined,
      });
      fetchData();
    } else {
      const error = res.error || res.msg || '扩展采集失败';
      setExtFetchStatus(error);
      toast({ title: error, variant: 'destructive' });
    }
  }

  async function submitPublishRequest() {
    const payload = buildPublishOzonPayload({
      selectedIds,
      variantPriceOverrides,
      offerIdOverrides,
      variantOfferIdOverrides,
      publishShopId,
      publishCategoryId,
      publishTypeId,
      publishWeight,
      publishHeight,
      publishDepth,
      publishWidth,
      publishMarkup,
      publishMarkupAmount,
      publishMode,
      publishBrandMode,
      publishCustomBrand,
      copySourceRichMedia,
      randomOfferIdEnabled,
      useItemCategory: hideManualOzonCategoryControls || publishUseItemCategory,
    });
    const res = await api.post('/api/collect/publish-ozon', payload);
    setPublishing(false);
    if (res.code === 1) {
      toast({ title: res.msg });
      setSelectedIds(new Set());
      setShowPublishDialog(false);
      fetchData();
    } else {
      const errorMsg = res.msg || '上架失败';
      toast({ title: '上架失败', description: errorMsg, variant: 'destructive', duration: 8000 });
      console.error('[publish-ozon] error:', errorMsg);
    }
  }

  function validatePublishInputs() {
    if (!selectedIds.size) { toast({ title: '请先选择商品', variant: 'destructive' }); return false; }
    if (!publishShopId) { toast({ title: '请选择目标店铺', variant: 'destructive' }); return false; }
    if (manualOzonCategoryRequired && !publishCategoryId) { toast({ title: '请输入 OZON 分类 ID', variant: 'destructive' }); return false; }
    if (manualOzonCategoryRequired && !publishTypeId) { toast({ title: '请输入 OZON 类型 ID (type_id)', variant: 'destructive' }); return false; }
    return true;
  }

  async function handlePublish() {
    if (!validatePublishInputs()) return;
    setPublishing(true);
    await submitPublishRequest();
  }

  async function handleApplyTitleSuggestionsAndPublish() {
    if (!validatePublishInputs()) return;
    const targets = items.filter((item) => selectedIds.has(item.id) && !item.metadata?.publishTitleRu && item.titleSuggestion?.suggestedTitle);
    setPublishing(true);
    for (const item of targets) {
      const res = await api.put(`/api/collect/${item.id}`, { publishTitle: item.titleSuggestion!.suggestedTitle });
      if (res.code !== 1) {
        setPublishing(false);
        toast({
          title: '建议标题保存失败',
          description: `${item.sku || item.id}: ${res.msg || '保存失败'}`,
          variant: 'destructive',
          duration: 8000,
        });
        return;
      }
    }
    await submitPublishRequest();
  }

  async function handleAutoInherit() {
    if (!selectedIds.size) { toast({ title: '请先选择商品', variant: 'destructive' }); return; }
    setInheriting(true);
    const outcome = await runAutoInheritFromOzon(selectedPublishItems, publishShopId);
    setInheriting(false);
    for (const warning of outcome.warnings) toast({ title: warning, variant: 'destructive' });
    if (!outcome.ok) {
      toast({ title: outcome.errorTitle || '继承失败', variant: 'destructive' });
      return;
    }
    setPublishUseItemCategory(outcome.inheritedCount > 0);
    if (outcome.categoryId) setPublishCategoryId(outcome.categoryId);
    if (outcome.typeId) setPublishTypeId(outcome.typeId);
    if (outcome.weight) setPublishWeight(outcome.weight);
    if (outcome.height) setPublishHeight(outcome.height);
    if (outcome.depth) setPublishDepth(outcome.depth);
    if (outcome.width) setPublishWidth(outcome.width);
    if (outcome.successTitle) toast({ title: outcome.successTitle });
  }

  async function handleSearchOzonCategoryCatalog(refresh = false) {
    if (!publishShopId) { toast({ title: '请选择目标店铺', variant: 'destructive' }); return; }
    const first = selectedPublishItems[0];
    const meta = first?.metadata || {};
    const categoryPath = Array.isArray(meta.categoryPath) ? meta.categoryPath.filter(Boolean).join(' ') : '';
    const queryText = String(categoryCatalogQuery || meta.categoryName || categoryPath || first?.title || '').trim();
    if (!queryText && !refresh) { toast({ title: '请输入类目关键词', variant: 'destructive' }); return; }
    if (!categoryCatalogQuery && queryText) setCategoryCatalogQuery(queryText);
    setCategoryCatalogError('');
    setCategoryCatalogSearching(!refresh);
    setCategoryCatalogRefreshing(refresh);
    try {
      const params = new URLSearchParams({ shopId: publishShopId, q: queryText, limit: '8' });
      if (refresh) params.set('refresh', 'true');
      const res = await api.get<{ entries: OzonCategoryCatalogEntry[]; total: number; refreshed: boolean }>(`/api/collect/ozon-category-catalog/search?${params.toString()}`);
      if (res.code !== 1) { setCategoryCatalogError(res.msg || '搜索类目目录失败'); return; }
      setCategoryCatalogResults(res.data?.entries || []);
      setCategoryCatalogTotal(res.data?.total || 0);
      if (res.data?.refreshed) toast({ title: 'Ozon 类目目录已刷新' });
    } catch (e: any) {
      setCategoryCatalogError(`搜索类目目录失败: ${e?.message || '网络错误'}`);
    } finally {
      setCategoryCatalogSearching(false);
      setCategoryCatalogRefreshing(false);
    }
  }

  function applyOzonCategoryCatalogEntry(entry: OzonCategoryCatalogEntry) {
    setPublishUseItemCategory(false);
    setPublishCategoryId(String(entry.descriptionCategoryId));
    setPublishTypeId(String(entry.typeId));
    setSelectedOzonCategoryPath(entry.displayPathZh || entry.displayPathRu);
  }

  function handleGoToListing() {
    const selected = items.filter((i) => selectedIds.has(i.id));
    sessionStorage.setItem('listing_prefill', JSON.stringify(selected.map((i) => ({
      offerId: i.sku || '',
      title: i.title,
      price: i.purchasePrice || '',
      images: (i.images || []).join('\n'),
    }))));
    router.push(`/listing?ids=${encodeURIComponent(selected.map((i) => i.id).join(','))}`);
  }

  const toggleSelect = useCallback((id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const toggleAll = useCallback(() => {
    setSelectedIds((prev) => (prev.size === items.length ? new Set() : new Set(items.map((i) => i.id))));
  }, [items]);

  const handleStatusChange = useCallback((nextStatus: string) => {
    setStatusFilter(nextStatus);
    setPage(0);
  }, []);

  const handleSearchSubmit = useCallback((keyword: string) => {
    setSearch(keyword);
    setPage(0);
  }, []);

  const totalPages = Math.ceil(total / limit);
  const selectedPublishItems = useMemo(
    () => items.filter((item) => selectedIds.has(item.id)),
    [items, selectedIds],
  );
  const hideManualOzonCategoryControls = shouldHideManualOzonCategoryControls(selectedPublishItems);
  const manualOzonCategoryRequired = shouldRequireManualOzonCategory(selectedPublishItems);
  const publishSubmitDisabled = publishing
    || !publishShopId
    || (manualOzonCategoryRequired && (!publishCategoryId || !publishTypeId));

  const resolvePreviewCategory = useCallback((item: CollectedItem) => {
    const meta = item.metadata || {};
    const itemCategoryId = parsePositiveNumber(meta.descriptionCategoryId);
    const itemTypeId = parsePositiveNumber(meta.typeId);
    const fallbackCategoryId = parsePositiveNumber(publishCategoryId);
    const fallbackTypeId = parsePositiveNumber(publishTypeId);
    const useSourceCategory = hideManualOzonCategoryControls || publishUseItemCategory;
    return {
      categoryId: useSourceCategory ? itemCategoryId ?? fallbackCategoryId : fallbackCategoryId ?? itemCategoryId,
      typeId: useSourceCategory ? itemTypeId ?? fallbackTypeId : fallbackTypeId ?? itemTypeId,
    };
  }, [hideManualOzonCategoryControls, publishCategoryId, publishTypeId, publishUseItemCategory]);

  const publishPreviewRows = useMemo(
    () => (showPublishDialog
      ? buildPublishPreviewRows({
        selectedPublishItems,
        resolvePreviewCategory,
        variantPriceOverrides,
        offerIdOverrides,
        variantOfferIdOverrides,
        publishMarkup,
        publishMarkupAmount,
      })
      : []),
    [
      offerIdOverrides,
      publishMarkup,
      publishMarkupAmount,
      resolvePreviewCategory,
      selectedPublishItems,
      showPublishDialog,
      variantOfferIdOverrides,
      variantPriceOverrides,
    ],
  );

  const publishPreviewPrices = publishPreviewRows
    .map((row) => row.finalPrice)
    .filter((price): price is number => typeof price === 'number' && Number.isFinite(price));
  const publishPreviewMin = publishPreviewPrices.length ? Math.min(...publishPreviewPrices) : null;
  const publishPreviewMax = publishPreviewPrices.length ? Math.max(...publishPreviewPrices) : null;
  const publishFormulaText = `售价=基价×(1+${parseFiniteNumberOrDefault(publishMarkup, 0)}%)+${parseFiniteNumberOrDefault(publishMarkupAmount, 0)}`;
  const randomOfferIdAvailable = !!(randomizeConfig?.enabled && randomizeConfig.randomOfferId);
  const publishTitleSuggestionItems = selectedPublishItems.filter((item) => !item.metadata?.publishTitleRu && item.titleSuggestion?.suggestedTitle);

  function getOfferPreviewText(row: PublishPreviewRow): string {
    const explicit = row.offerOverride || row.savedOfferId;
    if (explicit) return explicit;
    if (randomOfferIdAvailable && randomOfferIdEnabled && row.sku) return `${row.sku}-随机`;
    if (row.sku) return `${row.sku}-后缀`;
    return '系统生成';
  }

  return (
    <div className="space-y-4">
      <div className="sticky top-0 z-20 -mx-2 border-b bg-background/95 px-2 py-2 backdrop-blur supports-[backdrop-filter]:bg-background/80">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">Ozon 采集上架</h1>
            <p className="text-muted-foreground text-sm mt-1">
              扩展采集 → 品牌策略 &amp; 改价 → 一键上架到 OZON
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <CollectWorkflowTabs active="collect" />
            <Button variant="default" size="sm" onClick={() => setShowExtFetch(true)}>
              <Download className="h-4 w-4 mr-1" />扩展采集
            </Button>
            <Button variant="outline" size="sm" onClick={() => setShowOzonFetch(true)}>
              <Download className="h-4 w-4 mr-1" />OZON采集(自家)
            </Button>
          </div>
        </div>

        {selectedIds.size > 0 && (
          <Card className="mt-3 border-primary/25 bg-primary/5 shadow-sm">
            <CardContent className="pt-3 pb-3">
              <div className="flex items-center gap-3 flex-wrap">
                <span className="text-sm font-medium">已选 {selectedIds.size} 件</span>
                <Input placeholder="加价%" value={markupPct} onChange={(e) => setMarkupPct(e.target.value)} className="h-8 w-24" type="number" />
                <Button size="sm" variant="outline" onClick={handleBatchMarkup}>批量加价</Button>
                <Button size="sm" variant="outline" onClick={() => setShowEnrichDialog(true)}>
                  <Sparkles className="h-4 w-4 mr-1" />从OZON补全信息
                </Button>
                <Button size="sm" variant="outline" onClick={() => setShowWatermarkDialog(true)}>
                  <ImageIcon className="h-4 w-4 mr-1" />打水印
                </Button>
                <div className="flex items-center gap-2 ml-auto">
                  <Button size="sm" variant="outline" onClick={handleGoToListing}>
                    <ArrowRight className="h-4 w-4 mr-1" />SKU 采集改款
                  </Button>
                  <Button
                    size="sm"
                    onClick={() => {
                      setPublishUseItemCategory(shouldDefaultUseItemCategoryForPublish(selectedPublishItems));
                      setShowPublishDialog(true);
                    }}
                  >
                    <Upload className="h-4 w-4 mr-1" />一键上架OZON
                  </Button>
                </div>
              </div>
            </CardContent>
          </Card>
        )}
      </div>

      <Card>
        <CardHeader className="pb-3">
          <CollectFilterBar
            statusFilter={statusFilter}
            search={search}
            total={total}
            allSelected={items.length > 0 && selectedIds.size === items.length}
            onStatusChange={handleStatusChange}
            onSearchSubmit={handleSearchSubmit}
            onToggleAll={toggleAll}
          />
        </CardHeader>
        <CardContent className="p-3 sm:p-4">
          {loading ? (
            <div className="flex justify-center py-16"><Loader2 className="h-6 w-6 animate-spin" /></div>
          ) : items.length === 0 ? (
            <div className="text-center py-16 text-muted-foreground">
              <ShoppingCart className="h-8 w-8 mx-auto mb-2 opacity-50" />
              <p>暂无数据，使用扩展采集或批量导入SKU</p>
            </div>
          ) : (
            <div className="space-y-3">
              {items.map((item) => (
                <CollectItemCard
                  key={item.id}
                  item={item}
                  selected={selectedIds.has(item.id)}
                  selectedVariantSkus={selectedVariantSkus[item.id] || EMPTY_VARIANT_SKUS}
                  variantPriceOverrides={variantPriceOverrides[item.id] || EMPTY_PRICE_OVERRIDES}
                  onToggleSelect={toggleSelect}
                  onSavePrice={handleSavePrice}
                  onOpenEditItem={setEditItem}
                  onOpenEditImages={setEditImagesItem}
                  onSingleWatermark={(row) => { setSelectedIds(new Set([row.id])); setShowWatermarkDialog(true); }}
                  onSingleClone={(row) => router.push(`/listing?ids=${encodeURIComponent(row.id)}`)}
                  onSinglePublish={(row) => { setSelectedIds(new Set([row.id])); setShowPublishDialog(true); }}
                  onDelete={handleDelete}
                  onToggleVariantSelect={toggleVariantSelect}
                  onToggleAllVariants={toggleAllVariants}
                  onBatchDeleteVariants={handleBatchDeleteVariants}
                  onDeleteVariant={handleDeleteVariant}
                  onVariantPriceChange={handleVariantPriceChange}
                />
              ))}
            </div>
          )}
          {totalPages > 1 && (
            <div className="flex items-center justify-between pt-4 mt-4 border-t">
              <span className="text-sm text-muted-foreground">第 {page + 1} / {totalPages} 页</span>
              <div className="flex gap-2">
                <Button size="sm" variant="outline" disabled={page === 0} onClick={() => setPage(page - 1)}>上一页</Button>
                <Button size="sm" variant="outline" disabled={page >= totalPages - 1} onClick={() => setPage(page + 1)}>下一页</Button>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {showPublishDialog && (
        <Dialog open={showPublishDialog} onOpenChange={setShowPublishDialog}>
          <DialogContent className="max-w-5xl overflow-hidden p-0">
            <DialogHeader className="px-6 pt-6">
              <DialogTitle>一键上架到 OZON</DialogTitle>
            </DialogHeader>
            <div className="grid max-h-[82vh] grid-cols-1 overflow-hidden lg:grid-cols-[minmax(0,1fr)_340px]">
              <div className="space-y-4 overflow-y-auto px-6 pb-6">
                <CollectPublishThumbStrip selectedItems={selectedPublishItems} totalCount={selectedIds.size} />

                <div className="space-y-2">
                  <Label>目标店铺 *</Label>
                  <select
                    value={publishShopId}
                    onChange={(e) => {
                      const next = e.target.value;
                      setPublishShopId(next);
                      try { window.localStorage.setItem('ss-erp:collect:last-shop-id', next); } catch { /* ignore */ }
                    }}
                    className="w-full h-9 rounded-md border border-input bg-background px-3 text-sm"
                  >
                    <option value="">选择店铺</option>
                    {shops.filter((s) => s.platform === 'OZON').map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                  </select>
                </div>

                <CollectBrandRiskCard
                  selectedItems={selectedPublishItems}
                  publishMode={publishMode}
                  publishBrandMode={publishBrandMode}
                  publishCustomBrand={publishCustomBrand}
                  copySourceRichMedia={copySourceRichMedia}
                  onModeChange={setPublishMode}
                  onBrandModeChange={setPublishBrandMode}
                  onCustomBrandChange={setPublishCustomBrand}
                  onCopySourceRichMediaChange={setCopySourceRichMedia}
                />

                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="w-full"
                  onClick={handleAutoInherit}
                  disabled={inheriting || !publishShopId || !selectedIds.size}
                >
                  {inheriting ? <Loader2 className="h-4 w-4 animate-spin mr-1" /> : <Download className="h-4 w-4 mr-1" />}
                  从源商品继承分类/重量/尺寸
                </Button>

                {!hideManualOzonCategoryControls && (
                  <>
                    <div className="rounded-md border bg-muted/20 p-3 space-y-3">
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <Label className="text-xs">OZON 类目目录</Label>
                          <p className="mt-1 text-[11px] text-muted-foreground">按中文/俄文关键词搜索，点选后自动填入分类和类型。</p>
                        </div>
                        {categoryCatalogTotal > 0 && (
                          <Badge variant="secondary" className="h-5 text-[11px]">{categoryCatalogTotal} 条</Badge>
                        )}
                      </div>
                      <div className="flex gap-2">
                        <Input
                          value={categoryCatalogQuery}
                          onChange={(e) => setCategoryCatalogQuery(e.target.value)}
                          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); handleSearchOzonCategoryCatalog(false); } }}
                          placeholder="如：牛仔裤 / футболка / 类目ID"
                          className="h-8 text-sm"
                        />
                        <Button type="button" variant="outline" size="sm" className="h-8 px-2" onClick={() => handleSearchOzonCategoryCatalog(false)} disabled={categoryCatalogSearching || categoryCatalogRefreshing || !publishShopId}>
                          {categoryCatalogSearching ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Search className="h-3.5 w-3.5" />}
                        </Button>
                        <Button type="button" variant="outline" size="sm" className="h-8 px-2" onClick={() => handleSearchOzonCategoryCatalog(true)} disabled={categoryCatalogSearching || categoryCatalogRefreshing || !publishShopId}>
                          {categoryCatalogRefreshing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
                        </Button>
                      </div>
                      {categoryCatalogError && <p className="text-xs text-destructive">{categoryCatalogError}</p>}
                      {selectedOzonCategoryPath && (
                        <p className="rounded border bg-background px-2 py-1.5 text-xs text-muted-foreground">
                          已选择：{selectedOzonCategoryPath}
                        </p>
                      )}
                      {categoryCatalogResults.length > 0 && (
                        <div className="max-h-44 space-y-1 overflow-y-auto pr-1">
                          {categoryCatalogResults.map((entry) => (
                            <button
                              key={`${entry.descriptionCategoryId}:${entry.typeId}`}
                              type="button"
                              onClick={() => applyOzonCategoryCatalogEntry(entry)}
                              className="w-full rounded-md border bg-background px-2 py-2 text-left transition hover:border-primary/60 hover:bg-primary/5"
                            >
                              <div className="line-clamp-1 text-xs font-medium">{entry.displayPathZh || entry.displayPathRu}</div>
                              <div className="mt-1 flex flex-wrap gap-2 text-[11px] text-muted-foreground">
                                <span>category {entry.descriptionCategoryId}</span>
                                <span>type {entry.typeId}</span>
                                {entry.typeNameRu && <span className="line-clamp-1">{entry.typeNameRu}</span>}
                              </div>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="space-y-2">
                      <Label>OZON 分类 ID *</Label>
                      <Input value={publishCategoryId} onChange={(e) => { setPublishUseItemCategory(false); setPublishCategoryId(e.target.value); }} placeholder="description_category_id" type="number" />
                    </div>
                    <div className="space-y-2">
                      <Label>OZON 类型 ID (type_id) *</Label>
                      <Input value={publishTypeId} onChange={(e) => { setPublishUseItemCategory(false); setPublishTypeId(e.target.value); }} placeholder="从分类树获取的 type_id" type="number" />
                      <p className="text-xs text-muted-foreground">
                        {publishUseItemCategory ? '已按每个商品自己的源分类上架；缺少源分类的商品会被服务端拦截。' : '点击上方按钮自动从 OZON 源商品继承，或手动从分类树获取（最后一级）'}
                      </p>
                    </div>
                  </>
                )}

                <CollectPublishPricingSection
                  weight={publishWeight}
                  depth={publishDepth}
                  width={publishWidth}
                  height={publishHeight}
                  markup={publishMarkup}
                  markupAmount={publishMarkupAmount}
                  randomizeConfig={randomizeConfig}
                  randomOfferIdEnabled={randomOfferIdEnabled}
                  titleSuggestionItems={publishTitleSuggestionItems}
                  onWeightChange={setPublishWeight}
                  onDepthChange={setPublishDepth}
                  onWidthChange={setPublishWidth}
                  onHeightChange={setPublishHeight}
                  onMarkupChange={setPublishMarkup}
                  onMarkupAmountChange={setPublishMarkupAmount}
                  onRandomOfferIdChange={setRandomOfferIdEnabled}
                />

                <p className="text-xs text-muted-foreground">将上架 {selectedIds.size} 件商品到 OZON（货币: CNY）</p>
                <div className="flex flex-wrap justify-end gap-2">
                  <Button variant="outline" onClick={() => setShowPublishDialog(false)}>取消</Button>
                  <Button onClick={handlePublish} disabled={publishSubmitDisabled}>
                    {publishing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4 mr-1" />}
                    确认上架
                  </Button>
                  {publishTitleSuggestionItems.length > 0 && (
                    <Button variant="secondary" onClick={handleApplyTitleSuggestionsAndPublish} disabled={publishSubmitDisabled}>
                      <Sparkles className="h-4 w-4 mr-1" />
                      使用建议标题并继续上架
                    </Button>
                  )}
                </div>
              </div>

              <CollectPublishPreviewAside
                rows={publishPreviewRows}
                minPrice={publishPreviewMin}
                maxPrice={publishPreviewMax}
                formulaText={publishFormulaText}
                expanded={pricePreviewExpanded}
                diagnosticsExpanded={publishDiagnosticsExpanded}
                onToggleExpanded={() => setPricePreviewExpanded((v) => !v)}
                onExpand={() => setPricePreviewExpanded(true)}
                onToggleDiagnostics={() => setPublishDiagnosticsExpanded((v) => !v)}
                onSetOfferIdOverride={setOfferIdOverride}
                onSetVariantOfferIdOverride={setVariantOfferIdOverride}
                getOfferPreviewText={getOfferPreviewText}
              />
            </div>
          </DialogContent>
        </Dialog>
      )}

      {editImagesItem && (
        <CollectEditImagesDialog
          item={editImagesItem}
          onClose={() => setEditImagesItem(null)}
          onSaved={fetchData}
        />
      )}

      {showExtFetch && (
        <CollectExtFetchDialog
          open={showExtFetch}
          input={extFetchInput}
          fetching={extFetching}
          status={extFetchStatus}
          results={extFetchResults}
          errors={extFetchErrors}
          onInputChange={setExtFetchInput}
          onClose={() => { setShowExtFetch(false); setExtFetchResults(null); setExtFetchErrors([]); setExtFetchStatus(''); }}
          onSubmit={handleExtFetch}
        />
      )}

      {showOzonFetch && (
        <CollectOzonFetchDialog
          shops={shops}
          input={ozonFetchInput}
          onInputChange={setOzonFetchInput}
          onClose={() => setShowOzonFetch(false)}
          onFetched={fetchData}
        />
      )}

      {showEnrichDialog && (
        <CollectEnrichDialog
          shops={shops}
          selectedItems={selectedPublishItems}
          onClose={() => setShowEnrichDialog(false)}
          onCompleted={() => { setSelectedIds(new Set()); fetchData(); }}
        />
      )}

      {editItem && (
        <CollectEditItemDialog
          item={editItem}
          onClose={() => setEditItem(null)}
          onSaved={fetchData}
        />
      )}

      {showWatermarkDialog && (
        <CollectWatermarkDialog
          selectedIds={Array.from(selectedIds)}
          shops={shops}
          onClose={() => setShowWatermarkDialog(false)}
          onCompleted={fetchData}
        />
      )}
    </div>
  );
}
