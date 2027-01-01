'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Keyboard,
  Loader2,
  SkipForward,
  Sparkles,
  X,
  XCircle,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  computeUnifiedOzonCosting,
  type UnifiedCostingResult,
} from 'shared/ozon-costing-engine';

export interface BatchCandidateOffer {
  platform: string;
  offerId: string;
  title: string;
  priceCny: number | null;
  minOrderQty: number | null;
  shopName: string;
  salesText: string;
  imageUrl: string;
  detailUrl: string;
}

export interface PersistedBatchItem {
  id: string;
  batchId: string;
  rowIndex: number;
  ozonSku: string;
  ozonUrl: string;
  ozonTitle: string;
  ozonImage: string;
  ozonPriceRub: number | null;
  ozonPriceCny: number | null;
  weightGrams: number | null;
  lengthMm: number | null;
  widthMm: number | null;
  heightMm: number | null;
  commissionPct: number | null;
  salesSchema: string;
  sellerOrigin: string;
  inputPurchaseCostCny: number | null;
  inputSourceUrl: string;
  inputSourcePlatform: string;
  inputSupplierTitle: string;
  stage: 'PENDING' | 'PRUNED' | 'SEARCHED' | 'FAILED';
  reviewStatus: 'UNREVIEWED' | 'APPROVED' | 'REJECTED' | 'SKIPPED' | 'IMPORTED';
  maxBreakEvenPurchaseCostCny: number | null;
  maxAcceptablePurchaseCostCny: number | null;
  prunedReason: string | null;
  quoteSource: 'input' | 'l0_mapping' | 'l1_cache' | 'l2_cloud' | 'l3_local' | 'manual' | 'none';
  candidates: BatchCandidateOffer[] | null;
  selectedCandidateIndex: number | null;
  selectedSourceUrl: string;
  selectedSourcePlatform: string;
  selectedSupplierTitle: string;
  selectedPurchaseCostCny: number | null;
  verdict: 'RECOMMEND' | 'REVIEW' | 'REJECT';
  profitAfterVatCny: number | null;
  marginAfterVatPct: number | null;
  costingResult: UnifiedCostingResult | null;
  errorMessage: string | null;
}

export interface FastReviewBatchConfig {
  vatPct: number;
  targetMarginPct: number;
  maxMarginPct?: number;
  commissionPct: number;
  domesticFeeCny: number;
  otherRatePct: number;
  cnyToRubRate: number;
}

export interface ReviewSubmitPayload {
  decision: 'APPROVED' | 'REJECTED' | 'SKIPPED' | 'UNREVIEWED';
  selectedCandidateIndex: number | null;
  purchaseCostCny: number | null;
  sourceUrl: string;
  sourcePlatform: string;
  supplierTitle: string;
  saveToL0Mapping: boolean;
}

interface CostingFastReviewDrawerProps {
  open: boolean;
  items: PersistedBatchItem[];
  currentIndex: number;
  batchConfig: FastReviewBatchConfig;
  saving: boolean;
  researching?: boolean;
  onClose: () => void;
  onSelectIndex: (nextIndex: number) => void;
  onSubmitReview: (itemId: string, payload: ReviewSubmitPayload, autoAdvance: boolean) => Promise<void>;
  onLocalExtensionResearch?: (item: PersistedBatchItem) => Promise<void>;
}

const QUOTE_SOURCE_LABELS: Record<string, string> = {
  input: '表格原价',
  l0_mapping: 'L0 自有映射库',
  l1_cache: 'L1 团队24h缓存',
  l2_cloud: 'L2 云端图搜',
  l3_local: 'L3 本地扩展补查',
  manual: '人工确认',
  none: '暂无报价',
};

// M65：候选来源平台标签（1688 批发 / 拼多多批发 / 淘宝零售）
const CANDIDATE_PLATFORM_LABELS: Record<string, string> = {
  '1688': '1688 批发',
  pdd: '拼多多批发',
  taobao: '淘宝零售',
};

export function CostingFastReviewDrawer({
  open,
  items,
  currentIndex,
  batchConfig,
  saving,
  researching = false,
  onClose,
  onSelectIndex,
  onSubmitReview,
  onLocalExtensionResearch,
}: CostingFastReviewDrawerProps) {
  const safeIndex = items.length > 0 ? Math.min(currentIndex, items.length - 1) : 0;
  const item = items[safeIndex] ?? null;
  const candidates = useMemo<BatchCandidateOffer[]>(
    () => (Array.isArray(item?.candidates) ? item.candidates.slice(0, 12) : []),
    [item],
  );

  const [selectedIdx, setSelectedIdx] = useState<number | null>(null);
  const [purchaseCostStr, setPurchaseCostStr] = useState('');
  const [sourceUrl, setSourceUrl] = useState('');
  const [sourcePlatform, setSourcePlatform] = useState('1688');
  const [supplierTitle, setSupplierTitle] = useState('');
  const [saveToL0Mapping, setSaveToL0Mapping] = useState(true);

  useEffect(() => {
    if (!open || !item) return;
    setSelectedIdx(item.selectedCandidateIndex ?? (candidates.length > 0 ? 0 : null));
    const initCost = item.selectedPurchaseCostCny ?? item.inputPurchaseCostCny ?? candidates[0]?.priceCny ?? null;
    setPurchaseCostStr(initCost && initCost > 0 ? String(initCost) : '');
    setSourceUrl(item.selectedSourceUrl || item.inputSourceUrl || candidates[0]?.detailUrl || '');
    setSourcePlatform(item.selectedSourcePlatform || item.inputSourcePlatform || candidates[0]?.platform || '1688');
    setSupplierTitle(item.selectedSupplierTitle || item.inputSupplierTitle || candidates[0]?.title || '');
    setSaveToL0Mapping(true);
  }, [open, item, candidates]);

  function handleSelectCandidate(index: number) {
    const offer = candidates[index];
    if (!offer) return;
    setSelectedIdx(index);
    if (offer.priceCny && offer.priceCny > 0) setPurchaseCostStr(String(offer.priceCny));
    if (offer.detailUrl) setSourceUrl(offer.detailUrl);
    if (offer.platform) setSourcePlatform(offer.platform);
    if (offer.title) setSupplierTitle(offer.title);
  }

  const parsedCost = useMemo(() => {
    const n = Number(purchaseCostStr);
    return Number.isFinite(n) && n > 0 ? n : null;
  }, [purchaseCostStr]);

  const livePreview = useMemo(() => {
    if (!item) return null;
    return computeUnifiedOzonCosting({
      ozonPriceRub: item.ozonPriceRub,
      ozonPriceCny: item.ozonPriceCny,
      cnyToRubRate: batchConfig.cnyToRubRate,
      purchaseCostCny: parsedCost,
      weightGrams: item.weightGrams,
      lengthMm: item.lengthMm,
      widthMm: item.widthMm,
      heightMm: item.heightMm,
      commissionPct: item.commissionPct ?? batchConfig.commissionPct,
      vatPct: batchConfig.vatPct,
      domesticFeeCny: batchConfig.domesticFeeCny,
      otherRatePct: batchConfig.otherRatePct,
      targetMarginPct: batchConfig.targetMarginPct,
      maxMarginPct: batchConfig.maxMarginPct ?? 80,
      ozonTitle: item.ozonTitle,
      supplierTitle: supplierTitle || null,
    });
  }, [item, batchConfig, parsedCost, supplierTitle]);

  async function submitDecision(decision: 'APPROVED' | 'REJECTED' | 'SKIPPED', autoAdvance = true) {
    if (!item || saving) return;
    await onSubmitReview(
      item.id,
      {
        decision,
        selectedCandidateIndex: selectedIdx,
        purchaseCostCny: parsedCost,
        sourceUrl: sourceUrl.trim(),
        sourcePlatform: sourcePlatform.trim() || '1688',
        supplierTitle: supplierTitle.trim(),
        saveToL0Mapping: decision === 'APPROVED' && saveToL0Mapping,
      },
      autoAdvance,
    );
  }

  // 键盘极速审核快捷键（焦点在输入框/按钮或组合键/输入法组合态时不拦截）
  useEffect(() => {
    if (!open || !item) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing || e.ctrlKey || e.metaKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || target?.isContentEditable) {
        if (e.key === 'Escape') onClose();
        return;
      }
      if ((tag === 'button' || tag === 'a') && (e.key === 'Enter' || e.key === ' ')) {
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'j' || e.key === 'J' || e.key === 'ArrowDown' || e.key === 'ArrowRight') {
        e.preventDefault();
        if (safeIndex < items.length - 1) onSelectIndex(safeIndex + 1);
      } else if (e.key === 'k' || e.key === 'K' || e.key === 'ArrowUp' || e.key === 'ArrowLeft') {
        e.preventDefault();
        if (safeIndex > 0) onSelectIndex(safeIndex - 1);
      } else if (e.key >= '1' && e.key <= '6') {
        const idx = Number(e.key) - 1;
        if (idx < candidates.length) {
          e.preventDefault();
          handleSelectCandidate(idx);
        }
      } else if (e.key === 'Enter') {
        e.preventDefault();
        if (parsedCost) void submitDecision('APPROVED', true);
      } else if (e.key === 'x' || e.key === 'X') {
        e.preventDefault();
        void submitDecision('REJECTED', true);
      } else if (e.key === 's' || e.key === 'S') {
        e.preventDefault();
        void submitDecision('SKIPPED', true);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, item, safeIndex, items.length, candidates, selectedIdx, parsedCost, sourceUrl, sourcePlatform, supplierTitle, saveToL0Mapping, saving]);

  if (!open || !item || !livePreview) return null;

  const maxAcceptable = item.maxAcceptablePurchaseCostCny ?? livePreview.maxAcceptablePurchaseCostCny;
  const maxBreakEven = item.maxBreakEvenPurchaseCostCny ?? livePreview.maxBreakEvenPurchaseCostCny;

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-[1px] flex items-center justify-center p-3 sm:p-5">
      <div className="bg-background border rounded-xl shadow-2xl w-full max-w-6xl max-h-[92vh] flex flex-col overflow-hidden">
        {/* 顶栏 */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-b bg-muted/30">
          <div className="flex items-center gap-2 min-w-0">
            <Sparkles className="h-4 w-4 text-primary shrink-0" />
            <span className="font-semibold text-sm">同款候选快审台</span>
            <Badge variant="outline" className="text-xs font-mono">
              {currentIndex + 1} / {items.length}
            </Badge>
            <Badge variant="secondary" className="text-xs">
              {QUOTE_SOURCE_LABELS[item.quoteSource] || item.quoteSource}
            </Badge>
            {item.reviewStatus === 'APPROVED' && (
              <Badge className="bg-emerald-600 text-white text-xs">已确认同款</Badge>
            )}
            {item.reviewStatus === 'IMPORTED' && (
              <Badge className="bg-blue-600 text-white text-xs">已导入上架库</Badge>
            )}
            {item.reviewStatus === 'REJECTED' && (
              <Badge variant="destructive" className="text-xs">已淘汰</Badge>
            )}
          </div>
          <div className="flex items-center gap-1.5">
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={currentIndex <= 0}
              onClick={() => onSelectIndex(currentIndex - 1)}
            >
              <ChevronLeft className="h-4 w-4 mr-0.5" />
              上一条 (K)
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={currentIndex >= items.length - 1}
              onClick={() => onSelectIndex(currentIndex + 1)}
            >
              下一条 (J)
              <ChevronRight className="h-4 w-4 ml-0.5" />
            </Button>
            <Button type="button" size="icon" variant="ghost" onClick={onClose} aria-label="关闭快审台">
              <X className="h-4 w-4" />
            </Button>
          </div>
        </div>

        {/* 主体左右分栏 */}
        <div className="flex-1 overflow-y-auto grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x">
          {/* 左侧：Ozon 目标款 + 最高可接受采购价 + 实时利润预览 */}
          <div className="lg:col-span-5 p-4 space-y-4 bg-muted/10">
            <div className="flex gap-3">
              <div className="w-28 h-28 rounded-lg border bg-white shrink-0 overflow-hidden flex items-center justify-center">
                {item.ozonImage ? (
                  <img src={item.ozonImage} alt={item.ozonTitle || item.ozonSku} className="w-full h-full object-contain" />
                ) : (
                  <span className="text-[11px] text-muted-foreground text-center px-2">无主图</span>
                )}
              </div>
              <div className="min-w-0 flex-1 space-y-1.5">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-mono font-semibold text-sm">{item.ozonSku || `行 #${item.rowIndex}`}</span>
                  {item.sellerOrigin === 'russia_local' && (
                    <Badge variant="outline" className="text-[10px] border-amber-400 text-amber-700">
                      俄本土 · 须独立建卡
                    </Badge>
                  )}
                </div>
                <p className="text-xs text-muted-foreground line-clamp-3 leading-relaxed">
                  {item.ozonTitle || '未提供 Ozon 标题'}
                </p>
                <div className="flex flex-wrap gap-2 pt-0.5">
                  {item.ozonUrl && (
                    <a
                      href={item.ozonUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-xs text-primary hover:underline"
                    >
                      打开 Ozon 原页
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  )}
                  {item.ozonImage && (
                    <a
                      href={`https://s.1688.com/youyuan/index.htm?tab=imageSearch&imageAddress=${encodeURIComponent(item.ozonImage)}`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-xs text-orange-600 hover:underline"
                    >
                      1688 网页图搜补查
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  )}
                  {item.ozonImage && onLocalExtensionResearch && (
                    <button
                      type="button"
                      disabled={researching}
                      onClick={() => void onLocalExtensionResearch(item)}
                      className="inline-flex items-center gap-1 text-xs text-violet-600 hover:underline disabled:opacity-50"
                      title="通过已配对的 SS ERP 浏览器扩展在本机执行 1688 图搜并回写 L1 团队缓存（无需打开 1688 网页）"
                    >
                      {researching ? <Loader2 className="h-3 w-3 animate-spin" /> : <Sparkles className="h-3 w-3" />}
                      本地扩展补查 (L3)
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* 搜前红线预算卡片 */}
            <div className="rounded-lg border p-3 bg-background space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="text-muted-foreground">Ozon 售价 / 运费档</span>
                <span className="font-medium">
                  ₽{livePreview.ozonPriceRub} (¥{livePreview.sellPriceCny}) · {item.weightGrams ? `${item.weightGrams}g` : '缺重'} / ¥{livePreview.shipping.shippingCny}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div className={`rounded-md p-2 border ${maxAcceptable > 0 ? 'bg-emerald-50/70 border-emerald-200' : 'bg-red-50/70 border-red-200'}`}>
                  <div className="text-[11px] text-muted-foreground">
                    达标最高采购价（{batchConfig.targetMarginPct}% 毛利）
                  </div>
                  <div className={`text-base font-bold ${maxAcceptable > 0 ? 'text-emerald-700' : 'text-red-700'}`}>
                    ¥{maxAcceptable.toFixed(2)}
                  </div>
                </div>
                <div className="rounded-md p-2 border bg-muted/40">
                  <div className="text-[11px] text-muted-foreground">
                    保本采购上限（0% 毛利）
                  </div>
                  <div className="text-base font-bold">
                    ¥{maxBreakEven.toFixed(2)}
                  </div>
                </div>
              </div>
            </div>

            {/* 当前选中采购价的实时含税核算预览 */}
            <div className="rounded-lg border p-3 bg-background space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-medium">实时含税利润试算（VAT {batchConfig.vatPct}%）</span>
                {livePreview.verdict === 'RECOMMEND' && (
                  <Badge className="bg-emerald-600 text-white text-[11px]"><CheckCircle2 className="h-3 w-3 mr-1" />允许上架</Badge>
                )}
                {livePreview.verdict === 'REVIEW' && (
                  <Badge className="bg-amber-500 text-white text-[11px]"><AlertTriangle className="h-3 w-3 mr-1" />需人工复核</Badge>
                )}
                {livePreview.verdict === 'REJECT' && (
                  <Badge variant="destructive" className="text-[11px]"><XCircle className="h-3 w-3 mr-1" />淘汰</Badge>
                )}
              </div>
              <div className="grid grid-cols-3 gap-2 pt-1 text-center">
                <div className="rounded bg-muted/40 p-1.5">
                  <div className="text-[10px] text-muted-foreground">确认采购价</div>
                  <div className="font-semibold text-sm">{parsedCost ? `¥${parsedCost}` : '待填'}</div>
                </div>
                <div className="rounded bg-muted/40 p-1.5">
                  <div className="text-[10px] text-muted-foreground">含税净利</div>
                  <div className={`font-semibold text-sm ${livePreview.profitAfterVatCny > 0 ? 'text-emerald-700' : 'text-destructive'}`}>
                    ¥{livePreview.profitAfterVatCny}
                  </div>
                </div>
                <div className="rounded bg-muted/40 p-1.5">
                  <div className="text-[10px] text-muted-foreground">税后毛利率</div>
                  <div className="font-semibold text-sm">{livePreview.marginAfterVatPct}%</div>
                </div>
              </div>
              <div className="text-[11px] text-muted-foreground flex justify-between pt-1">
                <span>VAT: ¥{livePreview.vatAmountCny} · 佣金({livePreview.commissionPct}%): ¥{livePreview.commissionCny}</span>
                {livePreview.suggestedSellPriceRub && (
                  <span>目标建议价: ₽{livePreview.suggestedSellPriceRub}</span>
                )}
              </div>
              {livePreview.quantityRisk.needsReview && (
                <div className="rounded border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-[11px] text-amber-900">
                  规格/件数风险：{livePreview.quantityRisk.reason}
                </div>
              )}
              <div className="text-[11px] text-muted-foreground leading-snug">
                诊断：{item.prunedReason || livePreview.reason}
              </div>
            </div>

            {/* 人工修正采购价 / 货源链接 */}
            <div className="rounded-lg border p-3 bg-background space-y-2.5">
              <div className="grid grid-cols-3 gap-2">
                <div className="col-span-1 space-y-1">
                  <Label className="text-xs">确认采购价 (CNY)</Label>
                  <Input
                    type="number"
                    step="0.01"
                    value={purchaseCostStr}
                    onChange={(e) => setPurchaseCostStr(e.target.value)}
                    placeholder="如 18.5"
                    className="h-8 text-sm"
                  />
                </div>
                <div className="col-span-2 space-y-1">
                  <Label className="text-xs">货源链接（1688 / PDD / 淘宝）</Label>
                  <Input
                    value={sourceUrl}
                    onChange={(e) => setSourceUrl(e.target.value)}
                    placeholder="https://detail.1688.com/offer/..."
                    className="h-8 text-xs"
                  />
                </div>
              </div>
              <div className="space-y-1">
                <Label className="text-xs">货源标题 / 规格备注</Label>
                <Input
                  value={supplierTitle}
                  onChange={(e) => setSupplierTitle(e.target.value)}
                  placeholder="可填写核对后的 SKU 规格或货源标题"
                  className="h-8 text-xs"
                />
              </div>
              <label className="flex items-center gap-1.5 text-xs cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={saveToL0Mapping}
                  onChange={(e) => setSaveToL0Mapping(e.target.checked)}
                />
                <span>确认同款时自动写入 L0 团队映射库（下次同 SKU 0 成本直接命中）</span>
              </label>
            </div>
          </div>

          {/* 右侧：候选供应商视觉对比网格 */}
          <div className="lg:col-span-7 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold">
                货源候选池（{candidates.length} 个候选 · 按数字键 1~6 快速切换）
              </h3>
              {sourceUrl && (
                <a
                  href={sourceUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-xs text-primary hover:underline"
                >
                  打开当前选中货源
                  <ExternalLink className="h-3 w-3" />
                </a>
              )}
            </div>

            {candidates.length === 0 ? (
              <div className="rounded-lg border border-dashed p-8 text-center space-y-2 text-xs text-muted-foreground">
                <div>当前条目暂无 L0/L1/L2 图搜候选结果。</div>
                <div>
                  可以用上方「本地批量补查（多平台）」按 1688 / 淘宝 / 拼多多批量补查，或点击左侧「1688 网页图搜补查」、用浏览器扩展单品搜图；找到真实同款后把采购价和链接填入左侧表单，点击「确认同款」即可同步沉淀进 L0 映射库。
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
                {candidates.map((offer, idx) => {
                  const isSelected = selectedIdx === idx;
                  const withinBudget = offer.priceCny != null && maxAcceptable > 0 && offer.priceCny <= maxAcceptable;
                  const breakEvenOnly = !withinBudget && offer.priceCny != null && maxBreakEven > 0 && offer.priceCny <= maxBreakEven;
                  return (
                    <button
                      key={`${offer.offerId || offer.detailUrl || idx}-${idx}`}
                      type="button"
                      onClick={() => handleSelectCandidate(idx)}
                      className={`text-left rounded-lg border p-2.5 transition-all space-y-2 hover:shadow-sm ${
                        isSelected
                          ? 'border-primary ring-2 ring-primary/25 bg-primary/5'
                          : 'border-border bg-background hover:border-primary/40'
                      }`}
                    >
                      <div className="relative aspect-square w-full rounded bg-muted/30 overflow-hidden flex items-center justify-center">
                        <span className="absolute top-1.5 left-1.5 z-10 flex items-center gap-1">
                          <span className="px-1.5 py-0.5 rounded bg-black/70 text-white text-[10px] font-mono">
                            #{idx + 1}
                          </span>
                          {offer.platform && (
                            <span className="px-1.5 py-0.5 rounded bg-white/90 border text-[10px] text-foreground">
                              {CANDIDATE_PLATFORM_LABELS[offer.platform] || offer.platform}
                            </span>
                          )}
                        </span>
                        {offer.priceCny != null && (
                          <span className={`absolute top-1.5 right-1.5 z-10 px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                            withinBudget
                              ? 'bg-emerald-600 text-white'
                              : breakEvenOnly
                                ? 'bg-amber-500 text-white'
                                : 'bg-red-600 text-white'
                          }`}>
                            {withinBudget ? '达标内' : breakEvenOnly ? '低于目标' : '超保本'}
                          </span>
                        )}
                        {offer.imageUrl ? (
                          <img src={offer.imageUrl} alt={offer.title} className="w-full h-full object-contain bg-white" />
                        ) : (
                          <span className="text-[11px] text-muted-foreground">无图</span>
                        )}
                      </div>
                      <div className="space-y-1">
                        <div className="flex items-baseline justify-between gap-1">
                          <span className="text-sm font-bold text-primary">
                            {offer.priceCny != null ? `¥${offer.priceCny}` : '价格待定'}
                          </span>
                          <span className="text-[10px] text-muted-foreground truncate">
                            {offer.minOrderQty ? `${offer.minOrderQty}件起` : ''} {offer.salesText}
                          </span>
                        </div>
                        <div className="text-xs line-clamp-2 leading-snug" title={offer.title}>
                          {offer.title || '未命名货源'}
                        </div>
                        <div className="text-[10px] text-muted-foreground truncate">
                          {offer.shopName || offer.platform}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* 底部极速决策快捷键栏 */}
        <div className="px-4 py-3 border-t bg-muted/30 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-[11px] text-muted-foreground">
            <Keyboard className="h-3.5 w-3.5" />
            <span>快捷键：1~6 选候选 · Enter 确认同款并下一条 · X 淘汰 · S 跳过 · J/K 切换 · Esc 关闭</span>
          </div>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={saving}
              onClick={() => void submitDecision('SKIPPED', true)}
            >
              <SkipForward className="h-3.5 w-3.5 mr-1" />
              跳过 (S)
            </Button>
            <Button
              type="button"
              variant="destructive"
              size="sm"
              disabled={saving}
              onClick={() => void submitDecision('REJECTED', true)}
            >
              <XCircle className="h-3.5 w-3.5 mr-1" />
              淘汰 (X)
            </Button>
            <Button
              type="button"
              size="sm"
              className="bg-emerald-600 hover:bg-emerald-700 text-white"
              disabled={saving || !parsedCost}
              onClick={() => void submitDecision('APPROVED', true)}
            >
              {saving ? <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5 mr-1" />}
              确认同款并下一条 (Enter)
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
