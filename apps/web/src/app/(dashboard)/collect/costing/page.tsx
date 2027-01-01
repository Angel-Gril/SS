'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  AlertTriangle,
  Calculator,
  CheckCircle2,
  Database,
  Download,
  Eye,
  FileSpreadsheet,
  Filter,
  Loader2,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  Scissors,
  Search,
  Send,
  Sparkles,
  Trash2,
  Upload,
  XCircle,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { toast } from '@/components/ui/use-toast';
import { CollectWorkflowTabs } from '@/components/collect-workflow-tabs';
import {
  CostingFastReviewDrawer,
  type FastReviewBatchConfig,
  type PersistedBatchItem,
  type ReviewSubmitPayload,
} from '@/components/collect/costing-fast-review-drawer';
import {
  runLocalResearchBatch,
  type LocalMainImageResponse,
  type LocalResearchPlatform,
  type LocalSearchResponse,
} from '@/lib/costing-local-research';
import { api } from '@/lib/api';
import { sendToExtension } from '@/lib/extension-device-bridge';
import {
  buildXlsxWorkbookBytes,
  parseCostingSpreadsheetRows,
  parseCsvOrTsvText,
  parseXlsxWorkbook,
  type NormalizedCostingSpreadsheetRow,
  type ParsedSheet,
} from 'shared/xlsx-codec';

interface PersistedBatch {
  id: string;
  name: string;
  status: 'QUEUED' | 'RUNNING' | 'PAUSED' | 'COMPLETED' | 'FAILED';
  config: FastReviewBatchConfig & {
    rateSource?: 'explicit' | 'db' | 'fallback';
    enablePreSearchPrune?: boolean;
    minViablePurchaseCostCny?: number;
    lookupL0Mappings?: boolean;
    lookupCachedImageQuotes?: boolean;
    allowCloudImageSearch?: boolean;
  };
  totalItems: number;
  processedItems: number;
  prunedItems: number;
  matchedItems: number;
  recommendItems: number;
  reviewItems: number;
  rejectItems: number;
  failedItems: number;
  approvedItems: number;
  importedItems: number;
  lastError: string | null;
  startedAt: string | null;
  finishedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

type BatchFilterTab =
  | 'ALL'
  | 'ACTIONABLE'
  | 'RECOMMEND'
  | 'REVIEW'
  | 'PRUNED'
  | 'REJECT'
  | 'APPROVED'
  | 'IMPORTED'
  | 'FAILED';

const VAT_PRESETS = [
  { label: '0%（免税对比）', value: 0 },
  { label: '5%（简易税率）', value: 5 },
  { label: '22%（俄跨境 VAT）', value: 22 },
] as const;

const QUOTE_SOURCE_BADGE: Record<string, { label: string; className: string }> = {
  l0_mapping: { label: 'L0 映射库', className: 'border-emerald-300 text-emerald-700 bg-emerald-50/70' },
  l1_cache: { label: 'L1 缓存池', className: 'border-blue-300 text-blue-700 bg-blue-50/70' },
  l2_cloud: { label: 'L2 云图搜', className: 'border-violet-300 text-violet-700 bg-violet-50/70' },
  l3_local: { label: 'L3 本地补查', className: 'border-fuchsia-300 text-fuchsia-700 bg-fuchsia-50/70' },
  manual: { label: '人工确认', className: 'border-teal-300 text-teal-700 bg-teal-50/70' },
  input: { label: '表内原价', className: 'border-slate-300 text-slate-700 bg-slate-50/70' },
  none: { label: '无报价', className: 'border-muted text-muted-foreground' },
};

// M65 本地批量补查：各平台单次调用间隔（毫秒）与停止原因文案
const LOCAL_RESEARCH_INTERVAL_MS = 3500;
const LOCAL_RESEARCH_PLATFORMS: Array<{ key: LocalResearchPlatform; label: string }> = [
  { key: '1688', label: '1688 批发' },
  { key: 'taobao', label: '淘宝' },
  { key: 'pdd', label: '拼多多批发（需登录）' },
];
const LOCAL_RESEARCH_STOP_LABELS: Record<string, string> = {
  completed: '补查完成',
  login_required: '需要登录',
  captcha_required: '触发滑块验证',
  rate_limited: '被限流（429/502）',
  error: '补查出错',
  ozon_risk: 'Ozon 风控熔断',
  cancelled: '已手动停止',
  no_platform: '未选择平台',
};

interface LocalResearchProgress {
  running: boolean;
  cancelRequested: boolean;
  platform: LocalResearchPlatform | null;
  searched: number;
  hits: number;
  missed: number;
  skippedMainImage: number;
  stopped: string;
  message: string;
}

function parseNonNegNumber(raw: string, fallback: number): number {
  const trimmed = String(raw ?? '').trim();
  if (trimmed === '') return fallback;
  const n = Number(trimmed);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

function downloadBytes(bytes: Uint8Array, filename: string, mimeType: string) {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blob = new Blob([copy], { type: mimeType });
  const url = URL.createObjectURL(blob);
  try {
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

export default function BatchCostingWorkbenchPage() {
  const router = useRouter();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const detailReqSeqRef = useRef(0);
  const localResearchStopRef = useRef(false);

  // 导入表格状态
  const [sheets, setSheets] = useState<ParsedSheet[]>([]);
  const [activeSheetIdx, setActiveSheetIdx] = useState(0);
  const [sourceFilename, setSourceFilename] = useState('');
  const [batchNameInput, setBatchNameInput] = useState('');
  const [rawItems, setRawItems] = useState<NormalizedCostingSpreadsheetRow[]>([]);
  const [pasteText, setPasteText] = useState('');
  const [showPasteBox, setShowPasteBox] = useState(false);

  // 统一核价与搜前剪枝参数
  const [vatPct, setVatPct] = useState<number>(22);
  const [targetMarginPct, setTargetMarginPct] = useState('20');
  const [commissionPct, setCommissionPct] = useState('18');
  const [domesticFeeCny, setDomesticFeeCny] = useState('3');
  const [otherRatePct, setOtherRatePct] = useState('3');
  const [enablePreSearchPrune, setEnablePreSearchPrune] = useState(true);
  const [minViablePurchaseCostCny, setMinViablePurchaseCostCny] = useState('3');
  const [lookupL0Mappings, setLookupL0Mappings] = useState(true);
  const [lookupCachedImageQuotes, setLookupCachedImageQuotes] = useState(true);
  const [allowCloudImageSearch, setAllowCloudImageSearch] = useState(false);

  // 持久化批次列表 & 当前激活批次
  const [batches, setBatches] = useState<PersistedBatch[]>([]);
  const [l0MappingCount, setL0MappingCount] = useState(0);
  const [cloudConfigured, setCloudConfigured] = useState(false);
  const [activeBatchId, setActiveBatchId] = useState<string | null>(null);
  const [activeBatch, setActiveBatch] = useState<PersistedBatch | null>(null);
  const [batchItems, setBatchItems] = useState<PersistedBatchItem[]>([]);
  const [pagination, setPagination] = useState({ page: 1, pageSize: 50, total: 0, totalPages: 1 });
  const [filterTab, setFilterTab] = useState<BatchFilterTab>('ALL');
  const [draftSearch, setDraftSearch] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const [selectedItemIds, setSelectedItemIds] = useState<Set<string>>(new Set());

  // 操作 loading 状态
  const [creatingBatch, setCreatingBatch] = useState(false);
  const [loadingBatches, setLoadingBatches] = useState(false);
  const [loadingItems, setLoadingItems] = useState(false);
  const [recalculating, setRecalculating] = useState(false);
  const [importing, setImporting] = useState(false);
  const [exporting, setExporting] = useState(false);

  // 快审抽屉状态
  const [reviewOpen, setReviewOpen] = useState(false);
  const [reviewIndex, setReviewIndex] = useState(0);
  const [savingReview, setSavingReview] = useState(false);
  const [researchingItemId, setResearchingItemId] = useState<string | null>(null);

  // M65 本地多平台批量补查
  const [localPlatforms, setLocalPlatforms] = useState<Record<LocalResearchPlatform, boolean>>({
    '1688': true,
    taobao: true,
    pdd: false,
  });
  const [localProgress, setLocalProgress] = useState<LocalResearchProgress>({
    running: false,
    cancelRequested: false,
    platform: null,
    searched: 0,
    hits: 0,
    missed: 0,
    skippedMainImage: 0,
    stopped: '',
    message: '',
  });

  const loadBatches = useCallback(async (selectNewestIfEmpty = false) => {
    setLoadingBatches(true);
    try {
      const res = await api.get<{
        batches: PersistedBatch[];
        l0MappingCount: number;
        cloudImageSearchConfigured: boolean;
      }>('/api/source-candidates/batches?limit=20');
      if (res.code === 1 && res.data) {
        setBatches(res.data.batches);
        setL0MappingCount(res.data.l0MappingCount);
        setCloudConfigured(res.data.cloudImageSearchConfigured);
        if (selectNewestIfEmpty && !activeBatchId && res.data.batches.length > 0) {
          setActiveBatchId(res.data.batches[0]!.id);
        }
      }
    } catch {
      /* ignore transient fetch failure */
    } finally {
      setLoadingBatches(false);
    }
  }, [activeBatchId]);

  const loadBatchDetail = useCallback(async (
    batchId: string,
    opts?: { page?: number; tab?: BatchFilterTab; search?: string; silent?: boolean },
  ) => {
    const seq = ++detailReqSeqRef.current;
    if (!opts?.silent) setLoadingItems(true);
    try {
      const tab = opts?.tab ?? filterTab;
      const page = opts?.page ?? pagination.page;
      const q = (opts?.search ?? appliedSearch).trim();
      const params = new URLSearchParams({ page: String(page), pageSize: '50' });
      if (tab === 'ACTIONABLE') params.set('onlyActionable', 'true');
      else if (tab === 'RECOMMEND' || tab === 'REVIEW' || tab === 'REJECT') params.set('verdict', tab);
      else if (tab === 'PRUNED' || tab === 'FAILED') params.set('stage', tab);
      else if (tab === 'APPROVED' || tab === 'IMPORTED') params.set('reviewStatus', tab);
      if (q) params.set('search', q);

      const res = await api.get<{
        batch: PersistedBatch;
        pagination: { page: number; pageSize: number; total: number; totalPages: number };
        items: PersistedBatchItem[];
      }>(`/api/source-candidates/batches/${batchId}?${params.toString()}`);

      if (detailReqSeqRef.current !== seq) return;
      if (res.code === 1 && res.data) {
        setActiveBatch(res.data.batch);
        setBatchItems(res.data.items);
        setPagination(res.data.pagination);
        setReviewIndex((prev) => (res.data!.items.length > 0 ? Math.min(prev, res.data!.items.length - 1) : 0));
        setBatches((prev) => prev.map((b) => (b.id === res.data!.batch.id ? res.data!.batch : b)));
      }
    } catch {
      /* ignore */
    } finally {
      if (!opts?.silent && detailReqSeqRef.current === seq) setLoadingItems(false);
    }
  }, [filterTab, pagination.page, appliedSearch]);

  useEffect(() => {
    void loadBatches(true);
  }, []);

  useEffect(() => {
    if (!activeBatchId) {
      setActiveBatch(null);
      setBatchItems([]);
      return;
    }
    setSelectedItemIds(new Set());
    void loadBatchDetail(activeBatchId, { page: 1 });
  }, [activeBatchId, filterTab]);

  // 批次运行中自动每 2.5s 轮询进度（打开快审抽屉时暂停覆盖列表，避免审核错位）
  useEffect(() => {
    if (!activeBatchId || !activeBatch || reviewOpen) return;
    if (activeBatch.status !== 'QUEUED' && activeBatch.status !== 'RUNNING') return;
    const timer = setInterval(() => {
      void loadBatchDetail(activeBatchId, { silent: true });
    }, 2500);
    return () => clearInterval(timer);
  }, [activeBatchId, activeBatch?.status, reviewOpen, loadBatchDetail]);

  function applySheetRows(rows: string[][], filenameLabel: string) {
    const parsed = parseCostingSpreadsheetRows(rows);
    setRawItems(parsed.items);
    setSourceFilename(filenameLabel);
    setBatchNameInput(filenameLabel.replace(/\.(xlsx|csv|tsv)$/i, '').slice(0, 80));
    if (!parsed.items.length) {
      toast({
        title: '未解析到有效商品行',
        description: '请确认表格至少包含 SKU / 详情页地址 / 售价 / 重量等列',
        variant: 'destructive',
      });
    } else if (parsed.items.length > 2000) {
      toast({
        title: `检测到 ${parsed.items.length} 条商品（单批上限 2,000 条）`,
        description: '创建批次时将自动截取前 2,000 条，其余可分批导入。',
      });
    } else {
      const withImg = parsed.items.filter((i) => i.ozonImage).length;
      toast({
        title: `已加载 ${parsed.items.length} 条商品（含主图 ${withImg} 条）`,
        description: '确认参数后点击「创建持久化核价批次」即可后台断点续跑。',
      });
    }
  }

  async function handleFileChange(file: File | null) {
    if (!file) return;
    try {
      const lower = file.name.toLowerCase();
      if (lower.endsWith('.xlsx')) {
        const buffer = await file.arrayBuffer();
        const parsedSheets = await parseXlsxWorkbook(new Uint8Array(buffer));
        if (!parsedSheets.length) throw new Error('工作簿中没有任何工作表');
        setSheets(parsedSheets);
        setActiveSheetIdx(0);
        applySheetRows(parsedSheets[0]!.rows, file.name);
      } else {
        const text = await file.text();
        const rows = parseCsvOrTsvText(text);
        setSheets([{ name: file.name, rows }]);
        setActiveSheetIdx(0);
        applySheetRows(rows, file.name);
      }
    } catch (err) {
      toast({
        title: '解析表格失败',
        description: err instanceof Error ? err.message : '请确认文件为标准 .xlsx 或 UTF-8 .csv',
        variant: 'destructive',
      });
    }
  }

  function handleSwitchSheet(index: number) {
    const target = sheets[index];
    if (!target) return;
    setActiveSheetIdx(index);
    applySheetRows(target.rows, `${sourceFilename.split(' / ')[0]} / ${target.name}`);
  }

  function handleParsePaste() {
    if (!pasteText.trim()) return;
    const rows = parseCsvOrTsvText(pasteText);
    setSheets([{ name: '粘贴清单', rows }]);
    setActiveSheetIdx(0);
    applySheetRows(rows, '粘贴清单');
    setShowPasteBox(false);
  }

  function handleDownloadTemplate() {
    const bytes = buildXlsxWorkbookBytes([{
      name: '核价清单模板',
      headers: ['详情页地址', 'SKU', 'Ozon标题', '主图链接', 'Ozon售价(RUB)', '重量(g)', '采购成本(CNY)', '货源链接', '货源标题', '发货模式'],
      rows: [
        ['https://www.ozon.ru/product/3246701037/', '3246701037', 'Термос стальной 500 мл', 'https://cdn1.ozone.ru/s3/multimedia-1/demo.jpg', 1700, 450, 22, 'https://detail.1688.com/offer/123456.html', '304不锈钢保温杯500ml', 'CROSSBORDER'],
        ['https://www.ozon.ru/product/1949732194/', '1949732194', 'Салфетки для уборки набор 5 шт', '', 260, 450, '', '', '', 'FBO'],
      ],
    }]);
    downloadBytes(
      bytes,
      'ss-erp-batch-costing-template.xlsx',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
  }

  function buildCurrentConfig() {
    return {
      vatPct,
      targetMarginPct: parseNonNegNumber(targetMarginPct, 20),
      commissionPct: parseNonNegNumber(commissionPct, 18),
      domesticFeeCny: parseNonNegNumber(domesticFeeCny, 3),
      otherRatePct: parseNonNegNumber(otherRatePct, 3),
      enablePreSearchPrune,
      minViablePurchaseCostCny: parseNonNegNumber(minViablePurchaseCostCny, 3),
      lookupL0Mappings,
      lookupCachedImageQuotes,
      allowCloudImageSearch,
    };
  }

  async function handleCreateBatch() {
    if (!rawItems.length) {
      toast({ title: '请先导入 .xlsx / .csv 或粘贴商品清单', variant: 'destructive' });
      return;
    }
    setCreatingBatch(true);
    try {
      const payloadItems = rawItems.slice(0, 2000);
      const res = await api.post<{ batch: PersistedBatch }>('/api/source-candidates/batches', {
        name: batchNameInput.trim() || sourceFilename || undefined,
        config: buildCurrentConfig(),
        items: payloadItems,
      });
      if (res.code !== 1 || !res.data?.batch) {
        throw new Error(res.msg || '创建核价批次失败');
      }
      const created = res.data.batch;
      setBatches((prev) => [created, ...prev]);
      setActiveBatchId(created.id);
      setActiveBatch(created);
      setFilterTab('ALL');
      toast({
        title: `核价批次已创建（${created.totalItems} 条）`,
        description: '后台队列已启动：先执行搜前最高采购价剪枝，再按 L0 映射 → L1 缓存 → L2 图搜漏斗核价。',
      });
      void loadBatchDetail(created.id, { page: 1, tab: 'ALL' });
    } catch (err) {
      toast({
        title: '创建核价批次失败',
        description: err instanceof Error ? err.message : '请求异常',
        variant: 'destructive',
      });
    } finally {
      setCreatingBatch(false);
    }
  }

  async function handleBatchControl(action: 'pause' | 'resume' | 'retry-failed') {
    if (!activeBatchId) return;
    try {
      const res = await api.post<{ batch?: PersistedBatch }>(`/api/source-candidates/batches/${activeBatchId}/${action}`, {});
      if (res.code !== 1) throw new Error(res.msg || '操作失败');
      toast({ title: res.msg || '操作成功' });
      void loadBatchDetail(activeBatchId);
    } catch (err) {
      toast({
        title: '批次控制失败',
        description: err instanceof Error ? err.message : '请稍后重试',
        variant: 'destructive',
      });
    }
  }

  async function handleRecalculateBatch() {
    if (!activeBatchId) return;
    setRecalculating(true);
    try {
      const res = await api.post<{ batch: PersistedBatch; unprunedToPending: number }>(
        `/api/source-candidates/batches/${activeBatchId}/recalculate`,
        { config: buildCurrentConfig(), resumeUnpruned: false },
      );
      if (res.code !== 1) throw new Error(res.msg || '重算失败');
      toast({ title: res.msg || '已 0 搜图重算全批含税利润' });
      void loadBatchDetail(activeBatchId);
    } catch (err) {
      toast({
        title: '免搜图重算失败',
        description: err instanceof Error ? err.message : '请稍后重试',
        variant: 'destructive',
      });
    } finally {
      setRecalculating(false);
    }
  }

  async function handleDeleteBatch(batchId: string) {
    try {
      const res = await api.delete(`/api/source-candidates/batches/${batchId}`);
      if (res.code !== 1) throw new Error(res.msg || '删除失败');
      const remaining = batches.filter((b) => b.id !== batchId);
      setBatches(remaining);
      if (activeBatchId === batchId) {
        setActiveBatchId(remaining[0]?.id ?? null);
      }
      toast({ title: '已删除历史核价批次' });
    } catch (err) {
      toast({
        title: '删除失败',
        description: err instanceof Error ? err.message : '请稍后重试',
        variant: 'destructive',
      });
    }
  }

  async function handleSubmitReview(itemId: string, payload: ReviewSubmitPayload, autoAdvance: boolean) {
    if (!activeBatchId) return;
    setSavingReview(true);
    try {
      const res = await api.patch<{
        item: PersistedBatchItem;
        batch: PersistedBatch;
        l0MappingSaved: boolean;
      }>(`/api/source-candidates/batches/${activeBatchId}/items/${itemId}/review`, payload);
      if (res.code !== 1 || !res.data) throw new Error(res.msg || '保存审核失败');

      const updatedItem = res.data.item;
      const updatedBatch = res.data.batch;
      setBatchItems((prev) => prev.map((it) => (it.id === updatedItem.id ? updatedItem : it)));
      setActiveBatch(updatedBatch);
      setBatches((prev) => prev.map((b) => (b.id === updatedBatch.id ? updatedBatch : b)));
      if (res.data.l0MappingSaved) {
        void loadBatches(false);
      }

      if (autoAdvance) {
        if (reviewIndex < batchItems.length - 1) {
          setReviewIndex((i) => i + 1);
        } else {
          toast({ title: '本页最后一条审核完毕', description: '可翻到下一页继续快审，或直接点击导入待上架库。' });
        }
      }
    } catch (err) {
      toast({
        title: '保存审核失败',
        description: err instanceof Error ? err.message : '请稍后重试',
        variant: 'destructive',
      });
    } finally {
      setSavingReview(false);
    }
  }

  async function handleLocalExtensionResearch(item: PersistedBatchItem) {
    if (!activeBatchId || !item.ozonImage) {
      toast({ title: '缺少 Ozon 主图链接，无法发起本地扩展补查', variant: 'destructive' });
      return;
    }
    if (researchingItemId) return;
    setResearchingItemId(item.id);
    try {
      const bridgeRes = await sendToExtension<any>({
        type: 'ss-erp:ozon-source-image-search',
        platform: '1688',
        imageUrl: item.ozonImage,
        ozonTitle: item.ozonTitle,
        ozonPriceRub: item.ozonPriceRub,
      }, 45000);

      const payload = bridgeRes as unknown as {
        ok?: boolean;
        items?: any[];
        error?: string;
        loginRequired?: boolean;
        captchaRequired?: boolean;
      };
      const items = Array.isArray(payload?.items) ? payload.items : [];
      if (!payload?.ok || !items.length) {
        const detail = String(payload?.error || '扩展未返回同款货源');
        const hint = payload?.loginRequired
          ? '（请先在本机 Chrome 打开 1688 登录一次后再试）'
          : payload?.captchaRequired
            ? '（1688 触发滑块验证，请先打开 1688 完成验证后再试）'
            : '';
        toast({ title: '本地扩展补查未命中', description: `${detail}${hint}`, variant: 'destructive' });
        return;
      }

      const res = await api.post<{ item: PersistedBatchItem; batch: PersistedBatch }>(
        `/api/source-candidates/batches/${activeBatchId}/items/${item.id}/apply-candidates`,
        { quoteSource: 'l3_local', candidates: items },
      );
      if (res.code !== 1 || !res.data) throw new Error(res.msg || '写入候选报价失败');
      const updated = res.data.item;
      const updatedBatch = res.data.batch;
      setBatchItems((prev) => prev.map((it) => (it.id === updated.id ? updated : it)));
      setActiveBatch(updatedBatch);
      setBatches((prev) => prev.map((b) => (b.id === updatedBatch.id ? updatedBatch : b)));
      toast({
        title: `本地扩展补查命中 ${items.length} 个候选`,
        description: `已写入 L1 团队缓存并权威重算：${updated.verdict === 'RECOMMEND' ? '允许上架' : updated.verdict === 'REVIEW' ? '需复核' : '淘汰'}（采购价 ¥${updated.selectedPurchaseCostCny ?? '-'}）`,
      });
    } catch (err) {
      toast({
        title: '本地扩展补查失败',
        description: err instanceof Error ? err.message : '请确认已安装并配对 SS ERP 扩展后重试',
        variant: 'destructive',
      });
    } finally {
      setResearchingItemId(null);
    }
  }

  // M65 本地多平台批量补查：串行、带间隔调用本机扩展（1688 / 淘宝 / 拼多多批发），遇未登录/滑块/429/502 立即停，可续跑
  async function handleLocalBatchResearch() {
    if (!activeBatchId || localProgress.running) return;
    const batchId = activeBatchId;
    const platforms = LOCAL_RESEARCH_PLATFORMS.map((p) => p.key).filter((key) => localPlatforms[key]);
    if (!platforms.length) {
      toast({ title: '请至少勾选一个本地补查平台', variant: 'destructive' });
      return;
    }
    localResearchStopRef.current = false;
    setLocalProgress({
      running: true, cancelRequested: false, platform: null,
      searched: 0, hits: 0, missed: 0, skippedMainImage: 0, stopped: '', message: '',
    });
    try {
      const queueRes = await api.get<{
        items: Array<PersistedBatchItem & { ozonTitle: string; ozonPriceRub: number | null }>;
        total: number;
      }>(`/api/source-candidates/batches/${batchId}/local-research-queue?limit=500`);
      if (queueRes.code !== 1 || !queueRes.data) throw new Error(queueRes.msg || '获取本地补查队列失败');
      const queue = queueRes.data.items;
      if (!queue.length) {
        toast({ title: '当前批次没有需要本地补查的条目', description: '只补查未审核、非剪枝、尚无采购价的商品。' });
        return;
      }
      let liveSearched = 0;
      let liveHits = 0;
      const outcome = await runLocalResearchBatch({
        items: queue,
        platforms,
        intervalMs: LOCAL_RESEARCH_INTERVAL_MS,
        shouldStop: () => localResearchStopRef.current,
        fetchMainImage: async (item) => {
          const res = await sendToExtension<{ imageUrl?: string }>({ type: 'ss-erp:ozon-product-main-image', sku: item.ozonSku }, 60000);
          const payload = res as unknown as LocalMainImageResponse;
          return {
            ok: Boolean(payload?.ok && payload.imageUrl),
            imageUrl: payload?.imageUrl,
            error: payload?.error,
            riskCircuitOpen: payload?.riskCircuitOpen,
          };
        },
        saveMainImage: async (item, imageUrl) => {
          const res = await api.patch(`/api/source-candidates/batches/${batchId}/items/${item.id}/image`, { ozonImage: imageUrl });
          if (res.code !== 1) throw new Error(res.msg || '回填 Ozon 主图失败');
        },
        searchPlatform: async (platform, item, imageUrl) => {
          setLocalProgress((prev) => ({ ...prev, platform }));
          const res = await sendToExtension<any>({
            type: 'ss-erp:ozon-source-image-search',
            platform,
            imageUrl,
            ozonTitle: item.ozonTitle,
            ozonPriceRub: item.ozonPriceRub,
          }, 90000);
          liveSearched += 1;
          setLocalProgress((prev) => ({ ...prev, searched: liveSearched }));
          return res as unknown as LocalSearchResponse;
        },
        applyCandidates: async (item, candidates) => {
          const res = await api.post(`/api/source-candidates/batches/${batchId}/items/${item.id}/apply-candidates`, {
            quoteSource: 'l3_local',
            candidates,
          });
          if (res.code !== 1) throw new Error(res.msg || '写入候选报价失败');
          liveHits += 1;
          setLocalProgress((prev) => ({ ...prev, hits: liveHits }));
          void loadBatchDetail(batchId, { silent: true });
        },
      });
      setLocalProgress({
        running: false,
        cancelRequested: false,
        platform: null,
        searched: outcome.searched,
        hits: outcome.hits,
        missed: outcome.missed,
        skippedMainImage: outcome.skippedMainImage,
        stopped: outcome.stopped,
        message: outcome.message || '',
      });
      const stopLabel = LOCAL_RESEARCH_STOP_LABELS[outcome.stopped] || outcome.stopped;
      toast({
        title: outcome.stopped === 'completed'
          ? `本地补查完成：命中 ${outcome.hits} 条`
          : `本地补查已停止：${stopLabel}${outcome.platform ? `（${outcome.platform}）` : ''}`,
        description: `已查 ${outcome.searched} 次，命中 ${outcome.hits} 条，无同款 ${outcome.missed} 条，缺主图跳过 ${outcome.skippedMainImage} 条。`
          + (outcome.message ? ` ${outcome.message}。` : '')
          + (outcome.stopped !== 'completed' ? '处理后再次点击即可从剩余条目续跑。' : ''),
        variant: outcome.stopped === 'completed' || outcome.stopped === 'cancelled' ? undefined : 'destructive',
      });
      void loadBatches(false);
      void loadBatchDetail(batchId, { silent: true });
    } catch (err) {
      const message = err instanceof Error ? err.message : '本地补查异常';
      setLocalProgress((prev) => ({ ...prev, running: false, platform: null, stopped: 'error', message }));
      toast({ title: '本地批量补查失败', description: message, variant: 'destructive' });
    }
  }

  function handleStopLocalBatchResearch() {
    localResearchStopRef.current = true;
    setLocalProgress((prev) => ({ ...prev, cancelRequested: true }));
  }

  async function handleExportBatchXlsx() {
    if (!activeBatchId || !activeBatch) return;
    setExporting(true);
    try {
      const res = await api.get<{ batch: PersistedBatch; items: PersistedBatchItem[] }>(
        `/api/source-candidates/batches/${activeBatchId}/export-rows`,
      );
      if (res.code !== 1 || !res.data?.items) throw new Error(res.msg || '导出数据获取失败');

      const bytes = buildXlsxWorkbookBytes([{
        name: '批量核价与快审结果',
        headers: [
          '行号', 'SKU', '详情页地址', 'Ozon标题', '主图链接', '原Ozon售价(RUB)', '核算售价(CNY)',
          '重量(g)', '达标最高采购价(CNY)', '保本采购上限(CNY)', '供数来源', '确认采购价(CNY)',
          '运费档位', '跨境运费(CNY)', 'VAT税率(%)', 'VAT税额(CNY)', '税后净利(CNY)', '税后毛利率(%)',
          '目标建议价(RUB)', '审核状态', '核价结论', '诊断与剪枝原因', '货源平台', '货源链接', '货源标题',
        ],
        rows: res.data.items.map((row) => {
          const c = row.costingResult;
          return [
            row.rowIndex,
            row.ozonSku,
            row.ozonUrl,
            row.ozonTitle,
            row.ozonImage,
            c?.ozonPriceRub ?? row.ozonPriceRub ?? '',
            c?.sellPriceCny ?? row.ozonPriceCny ?? '',
            row.weightGrams ?? '',
            row.maxAcceptablePurchaseCostCny ?? c?.maxAcceptablePurchaseCostCny ?? '',
            row.maxBreakEvenPurchaseCostCny ?? c?.maxBreakEvenPurchaseCostCny ?? '',
            QUOTE_SOURCE_BADGE[row.quoteSource]?.label ?? row.quoteSource,
            row.selectedPurchaseCostCny ?? c?.purchaseCostCny ?? '',
            c?.shipping?.tierLabel ?? '',
            c?.shipping?.shippingCny ?? '',
            c?.vatPct ?? activeBatch.config?.vatPct ?? 22,
            c?.vatAmountCny ?? '',
            row.profitAfterVatCny ?? c?.profitAfterVatCny ?? '',
            row.marginAfterVatPct ?? c?.marginAfterVatPct ?? '',
            c?.suggestedSellPriceRub ?? '',
            row.reviewStatus,
            c?.verdictLabel ?? row.verdict,
            row.prunedReason || c?.reason || row.errorMessage || '',
            row.selectedSourcePlatform || row.inputSourcePlatform,
            row.selectedSourceUrl || row.inputSourceUrl,
            row.selectedSupplierTitle || row.inputSupplierTitle,
          ];
        }),
      }]);
      const dateStr = new Date().toISOString().slice(0, 10);
      downloadBytes(
        bytes,
        `ss-erp-costing-batch-${dateStr}.xlsx`,
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      );
      toast({ title: `已导出 ${res.data.items.length} 条完整核价结果 (.xlsx)` });
    } catch (err) {
      toast({
        title: '导出 Excel 失败',
        description: err instanceof Error ? err.message : '请稍后重试',
        variant: 'destructive',
      });
    } finally {
      setExporting(false);
    }
  }

  async function handleImportApproved(includeRecommendUnreviewed = false) {
    if (!activeBatchId) return;
    setImporting(true);
    try {
      const explicitIds = selectedItemIds.size > 0 ? Array.from(selectedItemIds) : undefined;
      const res = await api.post<{
        importedCount: number;
        skippedRejectedCount: number;
        redirectUrl?: string;
        batch?: PersistedBatch;
      }>(`/api/source-candidates/batches/${activeBatchId}/import-approved`, {
        ...(explicitIds ? { itemIds: explicitIds } : { includeRecommendUnreviewed }),
      });
      if (res.code !== 1 || !res.data) throw new Error(res.msg || '导入待上架库失败');

      if (res.data.batch) setActiveBatch(res.data.batch);
      toast({
        title: res.msg || `已导入 ${res.data.importedCount} 件商品至待上架库`,
        description: '已附带确认采购价、货源链接与含税核价快照，正在跳转商品库。',
      });
      if (res.data.redirectUrl) {
        router.push(res.data.redirectUrl);
      } else {
        void loadBatchDetail(activeBatchId);
      }
    } catch (err) {
      toast({
        title: '导入待上架库失败',
        description: err instanceof Error ? err.message : '请确认至少有一条已确认同款或推荐上架商品',
        variant: 'destructive',
      });
    } finally {
      setImporting(false);
    }
  }

  const progressPct = useMemo(() => {
    if (!activeBatch || !activeBatch.totalItems) return 0;
    return Math.min(100, Math.round((activeBatch.processedItems / activeBatch.totalItems) * 100));
  }, [activeBatch]);

  const activeBatchConfig: FastReviewBatchConfig = useMemo(() => ({
    vatPct: activeBatch?.config?.vatPct ?? vatPct,
    targetMarginPct: activeBatch?.config?.targetMarginPct ?? parseNonNegNumber(targetMarginPct, 20),
    maxMarginPct: activeBatch?.config?.maxMarginPct ?? 80,
    commissionPct: activeBatch?.config?.commissionPct ?? parseNonNegNumber(commissionPct, 18),
    domesticFeeCny: activeBatch?.config?.domesticFeeCny ?? parseNonNegNumber(domesticFeeCny, 3),
    otherRatePct: activeBatch?.config?.otherRatePct ?? parseNonNegNumber(otherRatePct, 3),
    cnyToRubRate: activeBatch?.config?.cnyToRubRate ?? 12.5,
  }), [activeBatch, vatPct, targetMarginPct, commissionPct, domesticFeeCny, otherRatePct]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">批量核价批次中心 & 同款候选快审台</h1>
          <p className="text-sm text-muted-foreground mt-1">
            支持 200~2,000 SKU 后台持久化断点续跑：搜前反算「最高可接受采购价」自动剪枝，减少无效图搜 → L0 团队映射库 / L1 缓存 / L2 云端图搜 → 键盘极速快审沉淀自有货源库。
          </p>
        </div>
        <CollectWorkflowTabs active="costing" />
      </div>

      {/* 第一步：导入表格 + 统一参数 & 搜前剪枝 */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <Card className="lg:col-span-1">
          <CardHeader className="pb-3">
            <CardTitle className="text-base flex items-center gap-2">
              <FileSpreadsheet className="h-4 w-4" />
              1. 导入清单（扩展导出 .xlsx / .csv）
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <input
              ref={fileInputRef}
              type="file"
              accept=".xlsx,.csv,.tsv,.txt"
              className="hidden"
              onChange={(e) => void handleFileChange(e.target.files?.[0] ?? null)}
            />
            <div className="flex flex-wrap gap-2">
              <Button type="button" onClick={() => fileInputRef.current?.click()}>
                <Upload className="h-4 w-4 mr-1.5" />
                选择 .xlsx / .csv
              </Button>
              <Button type="button" variant="outline" onClick={() => setShowPasteBox((v) => !v)}>
                {showPasteBox ? '收起粘贴框' : '粘贴文本'}
              </Button>
              <Button type="button" variant="ghost" size="sm" onClick={handleDownloadTemplate}>
                <Download className="h-3.5 w-3.5 mr-1" />
                示例模板
              </Button>
            </div>

            {showPasteBox && (
              <div className="space-y-2">
                <textarea
                  value={pasteText}
                  onChange={(e) => setPasteText(e.target.value)}
                  rows={4}
                  placeholder="首行含表头（如 SKU、详情页地址、主图链接、售价、重量、采购成本）"
                  className="w-full rounded-md border bg-background p-2 text-xs font-mono"
                />
                <Button type="button" size="sm" onClick={handleParsePaste}>解析粘贴内容</Button>
              </div>
            )}

            {sheets.length > 1 && (
              <div className="space-y-1">
                <Label className="text-xs">切换工作表（多 Sheet）</Label>
                <div className="flex flex-wrap gap-1.5">
                  {sheets.map((s, idx) => (
                    <Button
                      key={`${s.name}-${idx}`}
                      type="button"
                      size="sm"
                      variant={idx === activeSheetIdx ? 'default' : 'outline'}
                      className="h-7 text-xs"
                      onClick={() => handleSwitchSheet(idx)}
                    >
                      {s.name} ({Math.max(0, s.rows.length - 1)})
                    </Button>
                  ))}
                </div>
              </div>
            )}

            <div className="space-y-1">
              <Label className="text-xs">核价批次名称</Label>
              <Input
                value={batchNameInput}
                onChange={(e) => setBatchNameInput(e.target.value)}
                placeholder="例如：宠物用品竞品店 800 SKU"
                className="h-8 text-xs"
              />
            </div>

            <div className="rounded-md bg-muted/40 px-3 py-2 text-xs text-muted-foreground space-y-1">
              <div>待建批次：<span className="font-semibold text-foreground">{rawItems.length}</span> 条（含主图 <span className="font-semibold text-foreground">{rawItems.filter((i) => i.ozonImage).length}</span> 条）</div>
              <div className="flex items-center gap-1.5">
                <Database className="h-3.5 w-3.5 text-emerald-600" />
                <span>L0 自有已确认映射库：<strong className="text-emerald-700">{l0MappingCount}</strong> 条（永久 0 成本复用）</span>
              </div>
            </div>
          </CardContent>
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader className="pb-3">
            <CardTitle className="text-base flex items-center gap-2">
              <Calculator className="h-4 w-4" />
              2. 含税核价参数 & 搜前最高采购价剪枝
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs text-muted-foreground">俄跨境 VAT（含税倒算）：</span>
              {VAT_PRESETS.map((p) => (
                <Button
                  key={p.value}
                  type="button"
                  size="sm"
                  variant={vatPct === p.value ? 'default' : 'outline'}
                  className="h-7 text-xs"
                  onClick={() => setVatPct(p.value)}
                >
                  {p.label}
                </Button>
              ))}
              {activeBatch?.config?.cnyToRubRate && (
                <Badge variant="outline" className="ml-auto text-xs">
                  当前批次汇率：1 CNY = {activeBatch.config.cnyToRubRate} RUB
                </Badge>
              )}
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
              <div className="space-y-1">
                <Label className="text-xs">目标毛利率 (%)</Label>
                <Input type="number" value={targetMarginPct} onChange={(e) => setTargetMarginPct(e.target.value)} className="h-8 text-sm" />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">默认佣金率 (%)</Label>
                <Input type="number" value={commissionPct} onChange={(e) => setCommissionPct(e.target.value)} className="h-8 text-sm" />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">国内运费/贴单</Label>
                <Input type="number" value={domesticFeeCny} onChange={(e) => setDomesticFeeCny(e.target.value)} className="h-8 text-sm" />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">汇损/退货 (%)</Label>
                <Input type="number" value={otherRatePct} onChange={(e) => setOtherRatePct(e.target.value)} className="h-8 text-sm" />
              </div>
              <div className="space-y-1">
                <Label className="text-xs flex items-center gap-1">
                  <Scissors className="h-3 w-3 text-amber-600" />
                  剪枝采购下限(¥)
                </Label>
                <Input type="number" value={minViablePurchaseCostCny} onChange={(e) => setMinViablePurchaseCostCny(e.target.value)} className="h-8 text-sm" />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
              <label className="flex items-center gap-1.5 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={enablePreSearchPrune}
                  onChange={(e) => setEnablePreSearchPrune(e.target.checked)}
                />
                <span><strong>开启搜前剪枝</strong>（最高可接受采购价 ≤ 阈值直接跳过图搜，节省图搜额度）</span>
              </label>
              <label className="flex items-center gap-1.5 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={lookupL0Mappings}
                  onChange={(e) => setLookupL0Mappings(e.target.checked)}
                />
                <span>优先命中 L0 自有已确认映射库（0 延迟 / 0 费用）</span>
              </label>
              <label className="flex items-center gap-1.5 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={lookupCachedImageQuotes}
                  onChange={(e) => setLookupCachedImageQuotes(e.target.checked)}
                />
                <span>缺采购价时查 L1 团队 24h 1688 缓存报价池</span>
              </label>
              <label className="flex items-center gap-1.5 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={allowCloudImageSearch}
                  onChange={(e) => setAllowCloudImageSearch(e.target.checked)}
                />
                <span>L1 未命中时调用 L2 商用图搜 API{cloudConfigured ? '（可用）' : '（不可用：需管理员在 后台设置 → 功能开关 → L2 云端图搜 开启，且服务器已配置接口与密钥）'}</span>
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <Button type="button" onClick={() => void handleCreateBatch()} disabled={creatingBatch || !rawItems.length}>
                {creatingBatch ? <Loader2 className="h-4 w-4 mr-1.5 animate-spin" /> : <Play className="h-4 w-4 mr-1.5" />}
                创建后台持久化核价批次（{Math.min(rawItems.length, 2000)} 条）
              </Button>
              {activeBatch && (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => void handleRecalculateBatch()}
                  disabled={recalculating || activeBatch.status === 'RUNNING'}
                  title="修改 VAT、毛利率或佣金后，直接用库内已存候选报价秒级重算，0 次重复图搜"
                >
                  {recalculating ? <Loader2 className="h-4 w-4 mr-1.5 animate-spin" /> : <RefreshCw className="h-4 w-4 mr-1.5" />}
                  按上方参数 0 搜图重算当前批次
                </Button>
              )}
            </div>
          </CardContent>
        </Card>
      </div>

      {/* 第二步：持久化历史批次选择栏 */}
      <Card>
        <CardHeader className="pb-3">
          <div className="flex items-center justify-between gap-2">
            <CardTitle className="text-base">3. 持久化核价批次中心（支持断点续跑、暂停与随时恢复）</CardTitle>
            <Button type="button" size="sm" variant="ghost" onClick={() => void loadBatches(false)} disabled={loadingBatches}>
              <RefreshCw className={`h-3.5 w-3.5 mr-1 ${loadingBatches ? 'animate-spin' : ''}`} />
              刷新批次
            </Button>
          </div>
        </CardHeader>
        <CardContent>
          {batches.length === 0 ? (
            <div className="text-xs text-muted-foreground py-4 text-center">
              暂无历史核价批次。请先在上方导入 `.xlsx` / `.csv` 清单并点击「创建后台持久化核价批次」。
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2.5">
              {batches.map((b) => {
                const isActive = b.id === activeBatchId;
                const pct = b.totalItems ? Math.round((b.processedItems / b.totalItems) * 100) : 0;
                return (
                  <div
                    key={b.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => setActiveBatchId(b.id)}
                    onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') setActiveBatchId(b.id); }}
                    className={`rounded-lg border p-3 cursor-pointer transition-all space-y-1.5 ${
                      isActive ? 'border-primary ring-2 ring-primary/20 bg-primary/5' : 'hover:border-primary/40'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-xs truncate" title={b.name}>{b.name}</span>
                      <div className="flex items-center gap-1 shrink-0">
                        <Badge
                          variant={b.status === 'COMPLETED' ? 'default' : b.status === 'FAILED' ? 'destructive' : 'secondary'}
                          className="text-[10px]"
                        >
                          {b.status === 'RUNNING' ? `运行中 ${pct}%` : b.status === 'QUEUED' ? '排队中' : b.status === 'PAUSED' ? '已暂停' : b.status === 'COMPLETED' ? '已完成' : '失败'}
                        </Badge>
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          className="h-6 w-6 text-muted-foreground hover:text-destructive"
                          onClick={(e) => { e.stopPropagation(); void handleDeleteBatch(b.id); }}
                          aria-label="删除批次"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </div>
                    <div className="w-full h-1.5 rounded-full bg-muted overflow-hidden">
                      <div className="h-full bg-primary transition-all" style={{ width: `${pct}%` }} />
                    </div>
                    <div className="flex flex-wrap gap-x-2.5 gap-y-0.5 text-[11px] text-muted-foreground">
                      <span>总 {b.totalItems}</span>
                      <span className="text-amber-700">剪枝 {b.prunedItems}</span>
                      <span className="text-emerald-700">允许 {b.recommendItems}</span>
                      <span className="text-blue-700">已确认 {b.approvedItems}</span>
                      <span>VAT {b.config?.vatPct ?? 22}%</span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>

      {/* 第三步：当前批次实时控制、统计与候选明细表 */}
      {activeBatch && (
        <Card>
          <CardHeader className="pb-3 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="space-y-0.5">
                <CardTitle className="text-base flex flex-wrap items-center gap-2">
                  <span>批次明细：{activeBatch.name}</span>
                  <Badge variant="outline" className="text-xs font-mono">
                    {activeBatch.processedItems} / {activeBatch.totalItems} ({progressPct}%)
                  </Badge>
                  <Badge variant="secondary" className="text-[11px] font-normal">
                    生效参数：VAT {activeBatch.config?.vatPct ?? 22}% · 毛利 {activeBatch.config?.targetMarginPct ?? 20}% · 佣金 {activeBatch.config?.commissionPct ?? 18}%
                  </Badge>
                </CardTitle>
                <div className="text-xs text-muted-foreground flex flex-wrap gap-x-3 gap-y-1">
                  <span>搜前剪枝省去图搜：<strong className="text-amber-700">{activeBatch.prunedItems}</strong> 条</span>
                  <span>有报价：<strong className="text-foreground">{activeBatch.matchedItems}</strong></span>
                  <span>允许上架：<strong className="text-emerald-700">{activeBatch.recommendItems}</strong></span>
                  <span>需复核：<strong className="text-amber-600">{activeBatch.reviewItems}</strong></span>
                  <span>已确认同款：<strong className="text-blue-700">{activeBatch.approvedItems}</strong></span>
                  <span>已导入：<strong className="text-primary">{activeBatch.importedItems}</strong></span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {(activeBatch.status === 'RUNNING' || activeBatch.status === 'QUEUED') && (
                  <Button type="button" size="sm" variant="outline" onClick={() => void handleBatchControl('pause')}>
                    <Pause className="h-3.5 w-3.5 mr-1" />
                    暂停
                  </Button>
                )}
                {(activeBatch.status === 'PAUSED' || activeBatch.processedItems < activeBatch.totalItems) && activeBatch.status !== 'RUNNING' && (
                  <Button type="button" size="sm" variant="outline" onClick={() => void handleBatchControl('resume')}>
                    <Play className="h-3.5 w-3.5 mr-1" />
                    继续运行
                  </Button>
                )}
                {activeBatch.failedItems > 0 && (
                  <Button type="button" size="sm" variant="outline" onClick={() => void handleBatchControl('retry-failed')}>
                    <RotateCcw className="h-3.5 w-3.5 mr-1" />
                    重试失败 ({activeBatch.failedItems})
                  </Button>
                )}
                <Button
                  type="button"
                  size="sm"
                  onClick={() => { setReviewIndex(0); setReviewOpen(true); }}
                  disabled={!batchItems.length}
                >
                  <Sparkles className="h-3.5 w-3.5 mr-1" />
                  键盘极速快审 ({batchItems.length})
                </Button>
                <Button type="button" size="sm" variant="outline" onClick={() => void handleExportBatchXlsx()} disabled={exporting}>
                  {exporting ? <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" /> : <Download className="h-3.5 w-3.5 mr-1" />}
                  导出二次核价表 (.xlsx)
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  disabled={importing || (selectedItemIds.size === 0 && activeBatch.approvedItems === 0 && activeBatch.recommendItems === 0)}
                  onClick={() => void handleImportApproved(selectedItemIds.size === 0 && activeBatch.approvedItems === 0)}
                >
                  {importing ? <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" /> : <Send className="h-3.5 w-3.5 mr-1" />}
                  {selectedItemIds.size > 0
                    ? `导入勾选 (${selectedItemIds.size})`
                    : activeBatch.approvedItems > 0
                      ? `导入已确认同款 (${activeBatch.approvedItems})`
                      : `导入允许上架 (${activeBatch.recommendItems})`}
                </Button>
              </div>
            </div>

            {/* M65 本地多平台批量补查（串行 + 间隔 + 遇未登录/滑块/429/502 立即停 + 可续跑） */}
            <div className="rounded-md border bg-muted/30 px-3 py-2 space-y-1.5">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="font-medium">本地批量补查（本机扩展，串行）</span>
                {LOCAL_RESEARCH_PLATFORMS.map((p) => (
                  <label key={p.key} className="flex items-center gap-1 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={localPlatforms[p.key]}
                      disabled={localProgress.running}
                      onChange={(e) => setLocalPlatforms((prev) => ({ ...prev, [p.key]: e.target.checked }))}
                    />
                    <span>{p.label}</span>
                  </label>
                ))}
                {localProgress.running ? (
                  <Button type="button" size="sm" variant="outline" className="h-7 text-xs" onClick={handleStopLocalBatchResearch} disabled={localProgress.cancelRequested}>
                    <Pause className="h-3.5 w-3.5 mr-1" />
                    {localProgress.cancelRequested ? '正在停止...' : '停止补查'}
                  </Button>
                ) : (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-7 text-xs"
                    onClick={() => void handleLocalBatchResearch()}
                  >
                    <Sparkles className="h-3.5 w-3.5 mr-1" />
                    {localProgress.stopped ? '继续本地补查' : '开始本地批量补查'}
                  </Button>
                )}
                <span className="text-muted-foreground">
                  每次调用间隔 {(LOCAL_RESEARCH_INTERVAL_MS / 1000).toFixed(1)} 秒；只补查未审核、非剪枝、尚无采购价的条目；缺主图时按 SKU 取 Ozon 主图。闲鱼网页版没有以图搜接口，未纳入。
                </span>
              </div>
              {(localProgress.running || localProgress.stopped) && (
                <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-muted-foreground">
                  {localProgress.running && <span className="text-primary">运行中{localProgress.platform ? ` · 当前 ${localProgress.platform}` : ''}</span>}
                  <span>已查 <strong className="text-foreground">{localProgress.searched}</strong> 次</span>
                  <span>命中 <strong className="text-emerald-700">{localProgress.hits}</strong> 条</span>
                  <span>无同款 {localProgress.missed} 条</span>
                  <span>缺主图跳过 {localProgress.skippedMainImage} 条</span>
                  {!localProgress.running && localProgress.stopped && (
                    <span className={localProgress.stopped === 'completed' ? 'text-emerald-700' : 'text-amber-700'}>
                      上次结果：{LOCAL_RESEARCH_STOP_LABELS[localProgress.stopped] || localProgress.stopped}
                      {localProgress.message ? ` — ${localProgress.message}` : ''}
                    </span>
                  )}
                </div>
              )}
            </div>

            {/* 筛选标签与搜索 */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <Filter className="h-3.5 w-3.5 text-muted-foreground mr-0.5" />
                {([
                  ['ALL', `全部 (${activeBatch.totalItems})`],
                  ['ACTIONABLE', '待快审'],
                  ['RECOMMEND', `允许上架 (${activeBatch.recommendItems})`],
                  ['REVIEW', `需复核 (${activeBatch.reviewItems})`],
                  ['PRUNED', `搜前剪枝 (${activeBatch.prunedItems})`],
                  ['APPROVED', `已确认 (${activeBatch.approvedItems})`],
                  ['IMPORTED', `已导入 (${activeBatch.importedItems})`],
                  ['REJECT', `淘汰 (${activeBatch.rejectItems})`],
                  ...(activeBatch.failedItems > 0 ? [['FAILED', `失败 (${activeBatch.failedItems})`]] : []),
                ] as Array<[BatchFilterTab, string]>).map(([key, label]) => (
                  <Button
                    key={key}
                    type="button"
                    size="sm"
                    variant={filterTab === key ? 'default' : 'outline'}
                    className="h-7 text-xs"
                    onClick={() => setFilterTab(key)}
                  >
                    {label}
                  </Button>
                ))}
              </div>
              <div className="flex items-center gap-1.5">
                <Input
                  value={draftSearch}
                  onChange={(e) => setDraftSearch(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && activeBatchId) {
                      setAppliedSearch(draftSearch);
                      void loadBatchDetail(activeBatchId, { page: 1, search: draftSearch });
                    }
                  }}
                  placeholder="搜 SKU / 标题"
                  className="h-7 w-44 text-xs"
                />
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-7 text-xs"
                  onClick={() => {
                    if (!activeBatchId) return;
                    setAppliedSearch(draftSearch);
                    void loadBatchDetail(activeBatchId, { page: 1, search: draftSearch });
                  }}
                >
                  <Search className="h-3.5 w-3.5" />
                </Button>
              </div>
            </div>
          </CardHeader>

          <CardContent className="p-0 overflow-x-auto">
            {loadingItems ? (
              <div className="py-12 flex items-center justify-center text-xs text-muted-foreground gap-2">
                <Loader2 className="h-4 w-4 animate-spin" />
                正在加载核价批次明细...
              </div>
            ) : batchItems.length === 0 ? (
              <div className="py-10 text-center text-xs text-muted-foreground">
                当前筛选条件下暂无商品行。
              </div>
            ) : (
              <table className="w-full text-xs">
                <thead className="bg-muted/60 border-y">
                  <tr>
                    <th className="px-3 py-2 text-left w-8">
                      <input
                        type="checkbox"
                        checked={
                          batchItems.some((r) => r.verdict !== 'REJECT')
                          && batchItems.filter((r) => r.verdict !== 'REJECT').every((r) => selectedItemIds.has(r.id))
                        }
                        onChange={(e) => {
                          const next = new Set(selectedItemIds);
                          batchItems.forEach((r) => {
                            if (r.verdict === 'REJECT') return;
                            if (e.target.checked) next.add(r.id);
                            else next.delete(r.id);
                          });
                          setSelectedItemIds(next);
                        }}
                      />
                    </th>
                    <th className="px-3 py-2 text-left">SKU / 主图 / 标题</th>
                    <th className="px-3 py-2 text-right">售价 / 重量</th>
                    <th className="px-3 py-2 text-right">最高可接受采购价</th>
                    <th className="px-3 py-2 text-right">采购价 / 来源</th>
                    <th className="px-3 py-2 text-right">税后净利 / 毛利</th>
                    <th className="px-3 py-2 text-left">结论与审核状态</th>
                    <th className="px-3 py-2 text-right">快审</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {batchItems.map((row, idx) => {
                    const c = row.costingResult;
                    const maxAcc = row.maxAcceptablePurchaseCostCny ?? c?.maxAcceptablePurchaseCostCny ?? null;
                    const sourceBadge = QUOTE_SOURCE_BADGE[row.quoteSource] ?? QUOTE_SOURCE_BADGE.none!;
                    const candCount = Array.isArray(row.candidates) ? row.candidates.length : 0;
                    return (
                      <tr key={row.id} className="hover:bg-muted/20">
                        <td className="px-3 py-2">
                          <input
                            type="checkbox"
                            disabled={row.verdict === 'REJECT'}
                            checked={selectedItemIds.has(row.id)}
                            onChange={(e) => {
                              const next = new Set(selectedItemIds);
                              if (e.target.checked) next.add(row.id);
                              else next.delete(row.id);
                              setSelectedItemIds(next);
                            }}
                          />
                        </td>
                        <td className="px-3 py-2 max-w-[260px]">
                          <div className="flex items-start gap-2">
                            {row.ozonImage ? (
                              <img
                                src={row.ozonImage}
                                alt={row.ozonSku}
                                className="w-10 h-10 rounded border bg-white object-contain shrink-0"
                              />
                            ) : (
                              <div className="w-10 h-10 rounded border bg-muted/40 flex items-center justify-center text-[9px] text-muted-foreground shrink-0">
                                无图
                              </div>
                            )}
                            <div className="min-w-0">
                              <div className="font-mono font-medium">
                                {row.ozonUrl ? (
                                  <a href={row.ozonUrl} target="_blank" rel="noreferrer" className="hover:underline text-primary">
                                    {row.ozonSku || `行 ${row.rowIndex}`}
                                  </a>
                                ) : (row.ozonSku || `行 ${row.rowIndex}`)}
                              </div>
                              <div className="text-muted-foreground truncate" title={row.ozonTitle || row.selectedSupplierTitle}>
                                {row.ozonTitle || row.selectedSupplierTitle || '—'}
                              </div>
                              {row.sellerOrigin === 'russia_local' && (
                                <Badge variant="outline" className="mt-0.5 text-[10px] border-amber-300 text-amber-700">
                                  俄本土 · 须独立建卡
                                </Badge>
                              )}
                            </div>
                          </div>
                        </td>
                        <td className="px-3 py-2 text-right whitespace-nowrap">
                          <div>{c?.ozonPriceRub ? `₽${c.ozonPriceRub}` : row.ozonPriceRub ? `₽${row.ozonPriceRub}` : '—'}</div>
                          <div className="text-muted-foreground">
                            {c?.sellPriceCny ? `¥${c.sellPriceCny}` : ''} · {row.weightGrams ? `${row.weightGrams}g` : '缺重'}
                          </div>
                        </td>
                        <td className="px-3 py-2 text-right whitespace-nowrap">
                          {maxAcc !== null ? (
                            <>
                              <div className={maxAcc > 0 ? 'font-semibold text-emerald-700' : 'font-semibold text-destructive'}>
                                ≤ ¥{maxAcc.toFixed(2)}
                              </div>
                              <div className="text-[10px] text-muted-foreground">
                                保本 ¥{(row.maxBreakEvenPurchaseCostCny ?? 0).toFixed(2)}
                              </div>
                            </>
                          ) : '—'}
                        </td>
                        <td className="px-3 py-2 text-right whitespace-nowrap">
                          <div className="font-medium">
                            {row.selectedPurchaseCostCny ? `¥${row.selectedPurchaseCostCny}` : row.stage === 'PRUNED' ? '已剪枝' : '缺失'}
                          </div>
                          <Badge variant="outline" className={`mt-0.5 text-[10px] ${sourceBadge.className}`}>
                            {sourceBadge.label}{candCount > 1 ? ` · ${candCount}候` : ''}
                          </Badge>
                        </td>
                        <td className="px-3 py-2 text-right whitespace-nowrap">
                          {row.stage === 'PENDING' ? (
                            <span className="text-muted-foreground">排队中</span>
                          ) : (
                            <>
                              <div className={(row.profitAfterVatCny ?? 0) > 0 ? 'font-semibold text-emerald-700' : 'font-semibold text-destructive'}>
                                ¥{(row.profitAfterVatCny ?? 0).toFixed(2)}
                              </div>
                              <div className="text-muted-foreground">{(row.marginAfterVatPct ?? 0).toFixed(1)}%</div>
                            </>
                          )}
                        </td>
                        <td className="px-3 py-2 max-w-[280px]">
                          <div className="flex flex-wrap items-center gap-1 mb-0.5">
                            {row.stage === 'PRUNED' ? (
                              <Badge variant="outline" className="text-[10px] border-amber-400 text-amber-800 bg-amber-50">
                                <Scissors className="h-3 w-3 mr-0.5" />搜前剪枝
                              </Badge>
                            ) : row.verdict === 'RECOMMEND' ? (
                              <Badge className="bg-emerald-600 text-white text-[10px]"><CheckCircle2 className="h-3 w-3 mr-0.5" />允许上架</Badge>
                            ) : row.verdict === 'REVIEW' ? (
                              <Badge className="bg-amber-500 text-white text-[10px]"><AlertTriangle className="h-3 w-3 mr-0.5" />需复核</Badge>
                            ) : (
                              <Badge variant="destructive" className="text-[10px]"><XCircle className="h-3 w-3 mr-0.5" />淘汰</Badge>
                            )}
                            {row.reviewStatus === 'APPROVED' && (
                              <Badge className="bg-blue-600 text-white text-[10px]">已确认同款</Badge>
                            )}
                            {row.reviewStatus === 'IMPORTED' && (
                              <Badge className="bg-indigo-600 text-white text-[10px]">已导入</Badge>
                            )}
                            {row.reviewStatus === 'REJECTED' && (
                              <Badge variant="outline" className="text-[10px] text-destructive border-destructive/40">人工淘汰</Badge>
                            )}
                          </div>
                          <div className="text-muted-foreground break-words leading-snug">
                            {row.prunedReason || c?.reason || row.errorMessage || '等待处理'}
                          </div>
                        </td>
                        <td className="px-3 py-2 text-right whitespace-nowrap">
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="h-7 text-xs"
                            onClick={() => { setReviewIndex(idx); setReviewOpen(true); }}
                          >
                            <Eye className="h-3.5 w-3.5 mr-1" />
                            快审
                          </Button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}

            {/* 分页条 */}
            {pagination.totalPages > 1 && activeBatchId && (
              <div className="px-4 py-3 border-t flex items-center justify-between text-xs text-muted-foreground">
                <span>共 {pagination.total} 条 · 第 {pagination.page} / {pagination.totalPages} 页</span>
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-7 text-xs"
                    disabled={pagination.page <= 1}
                    onClick={() => void loadBatchDetail(activeBatchId, { page: pagination.page - 1 })}
                  >
                    上一页
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-7 text-xs"
                    disabled={pagination.page >= pagination.totalPages}
                    onClick={() => void loadBatchDetail(activeBatchId, { page: pagination.page + 1 })}
                  >
                    下一页
                  </Button>
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* 供应商候选池左右对照快审抽屉 */}
      <CostingFastReviewDrawer
        open={reviewOpen}
        items={batchItems}
        currentIndex={reviewIndex}
        batchConfig={activeBatchConfig}
        saving={savingReview}
        researching={Boolean(researchingItemId && researchingItemId === batchItems[reviewIndex]?.id)}
        onClose={() => setReviewOpen(false)}
        onSelectIndex={(idx) => setReviewIndex(idx)}
        onSubmitReview={handleSubmitReview}
        onLocalExtensionResearch={handleLocalExtensionResearch}
      />
    </div>
  );
}
