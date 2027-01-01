import { Queue, Worker } from 'bullmq';
import { prisma } from '../lib/prisma.js';
import { redisDisabled } from '../lib/redis.js';
import { connection } from '../lib/bullmq-connection.js';
import { registerWorker } from '../lib/worker-registry.js';
import {
  computePreSearchPurchaseBudget,
  computeUnifiedOzonCosting,
  DEFAULT_UNIFIED_COSTING_CONFIG,
  type UnifiedCostingResult,
} from 'shared/ozon-costing-engine';
import {
  queryPluggableCloudImageSearch,
  readCachedSourceImageSearch,
  writeCachedSourceImageSearch,
  type SourceImageOffer,
} from '../services/source-image-search.js';

export interface CostingBatchConfig {
  vatPct: number;
  targetMarginPct: number;
  maxMarginPct: number;
  commissionPct: number;
  domesticFeeCny: number;
  otherRatePct: number;
  cnyToRubRate: number;
  rateSource: 'explicit' | 'db' | 'fallback';
  enablePreSearchPrune: boolean;
  minViablePurchaseCostCny: number;
  lookupL0Mappings: boolean;
  lookupCachedImageQuotes: boolean;
  allowCloudImageSearch: boolean;
}

const QUEUE_NAME = 'costing-batch';
const PAGE_SIZE = 20;
const ROW_CONCURRENCY = 6;

export const costingBatchQueue: Queue | null = redisDisabled
  ? null
  : new Queue(QUEUE_NAME, { connection });

function toPositive(value: unknown): number | null {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function toNonNeg(value: unknown, fallback: number): number {
  if (value === null || value === undefined || value === '') return fallback;
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

export async function resolveBatchCnyToRubRate(
  explicit?: number | null,
): Promise<{ rate: number; source: 'explicit' | 'db' | 'fallback' }> {
  const exp = toPositive(explicit);
  if (exp) {
    return { rate: Math.round(exp * 10000) / 10000, source: 'explicit' };
  }
  try {
    const rateRow = await prisma.exchangeRate.findFirst({
      where: { fromCurrency: 'RUB', toCurrency: 'CNY' },
      orderBy: { date: 'desc' },
      select: { rate: true },
    });
    const rubToCny = Number(rateRow?.rate);
    if (Number.isFinite(rubToCny) && rubToCny > 0) {
      return { rate: Math.round((1 / rubToCny) * 10000) / 10000, source: 'db' };
    }
  } catch {
    /* fallback below */
  }
  return { rate: DEFAULT_UNIFIED_COSTING_CONFIG.cnyToRubRate, source: 'fallback' };
}

export function normalizeCostingBatchConfig(
  raw: Partial<CostingBatchConfig> | Record<string, unknown> | null | undefined,
  resolvedRate: { rate: number; source: 'explicit' | 'db' | 'fallback' },
): CostingBatchConfig {
  const cfg = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const targetMarginPct = Math.min(80, Math.max(0, toNonNeg(cfg.targetMarginPct, DEFAULT_UNIFIED_COSTING_CONFIG.targetMarginPct)));
  const maxMarginPct = Math.min(
    95,
    Math.max(targetMarginPct + 10, toNonNeg(cfg.maxMarginPct, DEFAULT_UNIFIED_COSTING_CONFIG.maxMarginPct)),
  );
  return {
    vatPct: Math.min(50, Math.max(0, toNonNeg(cfg.vatPct, DEFAULT_UNIFIED_COSTING_CONFIG.vatPct))),
    targetMarginPct,
    maxMarginPct,
    commissionPct: Math.min(60, Math.max(0, toNonNeg(cfg.commissionPct, DEFAULT_UNIFIED_COSTING_CONFIG.commissionPct))),
    domesticFeeCny: toNonNeg(cfg.domesticFeeCny, DEFAULT_UNIFIED_COSTING_CONFIG.domesticFeeCny),
    otherRatePct: Math.min(30, Math.max(0, toNonNeg(cfg.otherRatePct, DEFAULT_UNIFIED_COSTING_CONFIG.otherRatePct))),
    cnyToRubRate: resolvedRate.rate,
    rateSource: resolvedRate.source,
    enablePreSearchPrune: cfg.enablePreSearchPrune !== false,
    minViablePurchaseCostCny: toNonNeg(
      cfg.minViablePurchaseCostCny,
      DEFAULT_UNIFIED_COSTING_CONFIG.minViablePurchaseCostCny,
    ),
    lookupL0Mappings: cfg.lookupL0Mappings !== false,
    lookupCachedImageQuotes: cfg.lookupCachedImageQuotes !== false,
    allowCloudImageSearch: cfg.allowCloudImageSearch === true,
  };
}

export function parseCandidatesList(raw: unknown): SourceImageOffer[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((entry): entry is Record<string, unknown> => Boolean(entry && typeof entry === 'object'))
    .map((entry) => ({
      platform: String(entry.platform || '1688'),
      offerId: String(entry.offerId || ''),
      title: String(entry.title || ''),
      priceCny: toPositive(entry.priceCny),
      minOrderQty: toPositive(entry.minOrderQty) ? Math.trunc(Number(entry.minOrderQty)) : null,
      shopName: String(entry.shopName || ''),
      salesText: String(entry.salesText || ''),
      imageUrl: String(entry.imageUrl || ''),
      detailUrl: String(entry.detailUrl || ''),
    }))
    .slice(0, 12);
}

export function buildPrunedCostingResult(
  item: {
    ozonPriceRub: number | null;
    ozonPriceCny: number | null;
    weightGrams: number | null;
    lengthMm: number | null;
    widthMm: number | null;
    heightMm: number | null;
    commissionPct: number | null;
    ozonTitle: string;
  },
  cfg: CostingBatchConfig,
  pruneReason: string,
): UnifiedCostingResult {
  const base = computeUnifiedOzonCosting({
    ozonPriceRub: item.ozonPriceRub,
    ozonPriceCny: item.ozonPriceCny,
    cnyToRubRate: cfg.cnyToRubRate,
    purchaseCostCny: null,
    weightGrams: item.weightGrams,
    lengthMm: item.lengthMm,
    widthMm: item.widthMm,
    heightMm: item.heightMm,
    commissionPct: item.commissionPct ?? cfg.commissionPct,
    vatPct: cfg.vatPct,
    domesticFeeCny: cfg.domesticFeeCny,
    otherRatePct: cfg.otherRatePct,
    targetMarginPct: cfg.targetMarginPct,
    maxMarginPct: cfg.maxMarginPct,
    ozonTitle: item.ozonTitle,
  });
  return {
    ...base,
    verdict: 'REJECT',
    verdictLabel: '搜前剪枝淘汰',
    allowListing: false,
    riskFlags: Array.from(new Set([...base.riskFlags, 'pre_search_pruned'])),
    reason: pruneReason,
  };
}

export async function refreshCostingBatchStats(
  batchId: string,
  extra?: { status?: string; lastError?: string | null; finishedAt?: Date | null; startedAt?: Date },
) {
  const items = await prisma.costingBatchItem.findMany({
    where: { batchId },
    select: {
      stage: true,
      reviewStatus: true,
      verdict: true,
      selectedPurchaseCostCny: true,
    },
  });

  let processedItems = 0;
  let prunedItems = 0;
  let matchedItems = 0;
  let recommendItems = 0;
  let reviewItems = 0;
  let rejectItems = 0;
  let failedItems = 0;
  let approvedItems = 0;
  let importedItems = 0;

  for (const row of items) {
    if (row.stage !== 'PENDING') processedItems += 1;
    if (row.stage === 'PRUNED') prunedItems += 1;
    if (row.stage === 'FAILED') failedItems += 1;
    if (row.selectedPurchaseCostCny && row.selectedPurchaseCostCny > 0) matchedItems += 1;
    if (row.verdict === 'RECOMMEND') recommendItems += 1;
    else if (row.verdict === 'REVIEW') reviewItems += 1;
    else rejectItems += 1;
    if (row.reviewStatus === 'APPROVED' || row.reviewStatus === 'IMPORTED') approvedItems += 1;
    if (row.reviewStatus === 'IMPORTED') importedItems += 1;
  }

  return prisma.costingBatch.update({
    where: { id: batchId },
    data: {
      totalItems: items.length,
      processedItems,
      prunedItems,
      matchedItems,
      recommendItems,
      reviewItems,
      rejectItems,
      failedItems,
      approvedItems,
      importedItems,
      ...(extra?.status ? { status: extra.status } : {}),
      ...(extra?.lastError !== undefined ? { lastError: extra.lastError } : {}),
      ...(extra?.startedAt ? { startedAt: extra.startedAt } : {}),
      ...(extra?.finishedAt !== undefined ? { finishedAt: extra.finishedAt } : {}),
    },
  });
}

async function processSinglePendingItem(
  item: {
    id: string;
    userId: string;
    ozonSku: string;
    ozonTitle: string;
    ozonImage: string;
    ozonPriceRub: number | null;
    ozonPriceCny: number | null;
    weightGrams: number | null;
    lengthMm: number | null;
    widthMm: number | null;
    heightMm: number | null;
    commissionPct: number | null;
    inputPurchaseCostCny: number | null;
    inputSourceUrl: string;
    inputSourcePlatform: string;
    inputSupplierTitle: string;
  },
  cfg: CostingBatchConfig,
  l2Circuit: { rateLimited: boolean },
) {
  try {
    const effectiveCommissionPct = item.commissionPct ?? cfg.commissionPct;
    const budget = computePreSearchPurchaseBudget({
      ozonPriceRub: item.ozonPriceRub,
      ozonPriceCny: item.ozonPriceCny,
      cnyToRubRate: cfg.cnyToRubRate,
      weightGrams: item.weightGrams,
      lengthMm: item.lengthMm,
      widthMm: item.widthMm,
      heightMm: item.heightMm,
      commissionPct: effectiveCommissionPct,
      vatPct: cfg.vatPct,
      domesticFeeCny: cfg.domesticFeeCny,
      otherRatePct: cfg.otherRatePct,
      targetMarginPct: cfg.targetMarginPct,
      minViablePurchaseCostCny: cfg.minViablePurchaseCostCny,
    });

    const hasInputCost = Boolean(item.inputPurchaseCostCny && item.inputPurchaseCostCny > 0);

    // 1. 搜前最高采购价剪枝（仅针对无手工采购价的行）
    if (!hasInputCost && cfg.enablePreSearchPrune && budget.shouldPrune) {
      const prunedCosting = buildPrunedCostingResult(item, cfg, budget.pruneReason);
      await prisma.costingBatchItem.updateMany({
        where: { id: item.id, stage: 'PENDING', reviewStatus: 'UNREVIEWED' },
        data: {
          stage: 'PRUNED',
          maxBreakEvenPurchaseCostCny: budget.maxBreakEvenPurchaseCostCny,
          maxAcceptablePurchaseCostCny: budget.maxAcceptablePurchaseCostCny,
          prunedReason: budget.pruneReason,
          quoteSource: 'none',
          candidates: [] as any,
          selectedCandidateIndex: null,
          selectedPurchaseCostCny: null,
          verdict: 'REJECT',
          profitAfterVatCny: prunedCosting.profitAfterVatCny,
          marginAfterVatPct: prunedCosting.marginAfterVatPct,
          costingResult: prunedCosting as any,
          errorMessage: null,
        },
      });
      return;
    }

    let purchaseCostCny: number | null = hasInputCost ? item.inputPurchaseCostCny : null;
    let quoteSource: 'input' | 'l0_mapping' | 'l1_cache' | 'l2_cloud' | 'none' = hasInputCost ? 'input' : 'none';
    let candidates: SourceImageOffer[] = [];
    let selectedCandidateIndex: number | null = null;
    let selectedSourceUrl = item.inputSourceUrl || '';
    let selectedSourcePlatform = item.inputSourcePlatform || '';
    let selectedSupplierTitle = item.inputSupplierTitle || '';
    let quotePrices: number[] = [];

    // 2. L0 自有人工确认映射库（零延迟、零风控、越用越准）
    if (!purchaseCostCny && cfg.lookupL0Mappings && item.ozonSku) {
      const mapping = await prisma.verifiedSourceMapping.findUnique({
        where: { userId_ozonSku: { userId: item.userId, ozonSku: item.ozonSku } },
      });
      if (mapping && mapping.confirmedPurchaseCostCny > 0) {
        quoteSource = 'l0_mapping';
        purchaseCostCny = mapping.confirmedPurchaseCostCny;
        selectedSourceUrl = mapping.sourceUrl || selectedSourceUrl;
        selectedSourcePlatform = mapping.sourcePlatform || '1688';
        selectedSupplierTitle = mapping.sourceTitle || selectedSupplierTitle;
        selectedCandidateIndex = 0;
        candidates = [{
          platform: mapping.sourcePlatform || '1688',
          offerId: mapping.sourceOfferId || '',
          title: mapping.sourceTitle || '历史已确认同款',
          priceCny: mapping.confirmedPurchaseCostCny,
          minOrderQty: 1,
          shopName: mapping.shopName || '自有映射库 (L0)',
          salesText: `已复用 ${mapping.hitCount + 1} 次`,
          imageUrl: mapping.sourceImage || '',
          detailUrl: mapping.sourceUrl || '',
        }];
        await prisma.verifiedSourceMapping.update({
          where: { id: mapping.id },
          data: { hitCount: { increment: 1 }, lastUsedAt: new Date() },
        }).catch(() => {});
      }
    }

    // 3. L1 24h 团队缓存 / L2 商用图搜 API
    if (!purchaseCostCny && item.ozonImage && /^https?:\/\//i.test(item.ozonImage)) {
      let matchedOffers: SourceImageOffer[] = [];
      if (cfg.lookupCachedImageQuotes) {
        const cached = await readCachedSourceImageSearch('1688', item.ozonImage);
        if (cached.hit && cached.items.length > 0) {
          matchedOffers = cached.items.slice(0, 12);
          quoteSource = 'l1_cache';
        }
      }
      if (!matchedOffers.length && cfg.allowCloudImageSearch && !l2Circuit.rateLimited) {
        const cloud = await queryPluggableCloudImageSearch({ platform: '1688', imageUrl: item.ozonImage });
        if (cloud.ok && cloud.items.length > 0) {
          matchedOffers = cloud.items.slice(0, 12);
          quoteSource = 'l2_cloud';
          await writeCachedSourceImageSearch({
            userId: item.userId,
            platform: '1688',
            imageUrl: item.ozonImage,
            provider: 'cloud_api',
            items: matchedOffers,
          }).catch(() => {});
        } else if (
          cloud.cloudConfigured
          && cloud.error
          && /HTTP\s+(?:429|502)\b/i.test(cloud.error)
        ) {
          // 上游触发 429/502：立刻熔断本次批次剩余 L2 调用，避免继续冲击风控
          l2Circuit.rateLimited = true;
          await prisma.costingBatchItem.updateMany({
            where: { id: item.id, stage: 'PENDING', reviewStatus: 'UNREVIEWED' },
            data: {
              stage: 'FAILED',
              maxBreakEvenPurchaseCostCny: budget.maxBreakEvenPurchaseCostCny,
              maxAcceptablePurchaseCostCny: budget.maxAcceptablePurchaseCostCny,
              errorMessage: cloud.error.slice(0, 300),
            },
          });
          return;
        } else if (
          cloud.cloudConfigured
          && cloud.error
          && /timeout|fetch|network|ECONN|ENOTFOUND|abort/i.test(cloud.error)
        ) {
          await prisma.costingBatchItem.updateMany({
            where: { id: item.id, stage: 'PENDING', reviewStatus: 'UNREVIEWED' },
            data: {
              stage: 'FAILED',
              maxBreakEvenPurchaseCostCny: budget.maxBreakEvenPurchaseCostCny,
              maxAcceptablePurchaseCostCny: budget.maxAcceptablePurchaseCostCny,
              errorMessage: cloud.error.slice(0, 300),
            },
          });
          return;
        }
      }
      if (matchedOffers.length > 0) {
        candidates = matchedOffers;
        quotePrices = matchedOffers
          .map((o) => Number(o.priceCny))
          .filter((n) => Number.isFinite(n) && n > 0)
          .slice(0, 12);
        const first = matchedOffers[0]!;
        selectedCandidateIndex = 0;
        if (!selectedSourceUrl && first.detailUrl) selectedSourceUrl = first.detailUrl;
        if (!selectedSourcePlatform) selectedSourcePlatform = first.platform || '1688';
        if (!selectedSupplierTitle && first.title) selectedSupplierTitle = first.title;
      }
    }

    const costing = computeUnifiedOzonCosting({
      ozonPriceRub: item.ozonPriceRub,
      ozonPriceCny: item.ozonPriceCny,
      cnyToRubRate: cfg.cnyToRubRate,
      purchaseCostCny,
      supplierQuotePricesCny: quotePrices,
      weightGrams: item.weightGrams,
      lengthMm: item.lengthMm,
      widthMm: item.widthMm,
      heightMm: item.heightMm,
      commissionPct: effectiveCommissionPct,
      vatPct: cfg.vatPct,
      domesticFeeCny: cfg.domesticFeeCny,
      otherRatePct: cfg.otherRatePct,
      targetMarginPct: cfg.targetMarginPct,
      maxMarginPct: cfg.maxMarginPct,
      ozonTitle: item.ozonTitle,
      supplierTitle: selectedSupplierTitle || null,
    });

    // 条件更新：仅覆盖仍处于 PENDING 且未被人工快审接管的条目，杜绝后台 Worker 覆盖人工决策
    await prisma.costingBatchItem.updateMany({
      where: { id: item.id, stage: 'PENDING', reviewStatus: 'UNREVIEWED' },
      data: {
        stage: 'SEARCHED',
        maxBreakEvenPurchaseCostCny: budget.maxBreakEvenPurchaseCostCny,
        maxAcceptablePurchaseCostCny: budget.maxAcceptablePurchaseCostCny,
        prunedReason: null,
        quoteSource,
        candidates: candidates as any,
        selectedCandidateIndex,
        selectedSourceUrl,
        selectedSourcePlatform: selectedSourcePlatform || (selectedSourceUrl ? '1688' : ''),
        selectedSupplierTitle,
        selectedPurchaseCostCny: costing.purchaseCostCny > 0 ? costing.purchaseCostCny : null,
        verdict: costing.verdict,
        profitAfterVatCny: costing.profitAfterVatCny,
        marginAfterVatPct: costing.marginAfterVatPct,
        costingResult: costing as any,
        errorMessage: null,
      },
    });
  } catch (err) {
    const message = String((err as Error)?.message || err).slice(0, 300);
    await prisma.costingBatchItem.updateMany({
      where: { id: item.id, stage: 'PENDING', reviewStatus: 'UNREVIEWED' },
      data: {
        stage: 'FAILED',
        errorMessage: message,
      },
    }).catch(() => {});
  }
}

export async function processCostingBatchJob(batchId: string): Promise<{ status: string; processedInRun: number }> {
  const batch = await prisma.costingBatch.findUnique({ where: { id: batchId } });
  if (!batch) return { status: 'NOT_FOUND', processedInRun: 0 };
  if (batch.status === 'PAUSED') return { status: 'PAUSED', processedInRun: 0 };

  const rawCfg = (batch.config && typeof batch.config === 'object' ? batch.config : {}) as Partial<CostingBatchConfig>;
  const resolvedRate = await resolveBatchCnyToRubRate(rawCfg.cnyToRubRate ?? null);
  const cfg = normalizeCostingBatchConfig(rawCfg, resolvedRate);

  // 原子抢占 QUEUED/FAILED -> RUNNING，防止双 Worker 并发处理同一批次重复消耗 L2 图搜额度
  if (typeof prisma.costingBatch.updateMany === 'function') {
    const claimed = await prisma.costingBatch.updateMany({
      where: { id: batchId, status: { in: ['QUEUED', 'FAILED'] } },
      data: {
        status: 'RUNNING',
        config: cfg as any,
        startedAt: batch.startedAt ?? new Date(),
        lastError: null,
      },
    });
    if (claimed.count === 0) {
      return { status: batch.status, processedInRun: 0 };
    }
  } else {
    await prisma.costingBatch.update({
      where: { id: batchId },
      data: {
        status: 'RUNNING',
        config: cfg as any,
        startedAt: batch.startedAt ?? new Date(),
        lastError: null,
      },
    });
  }

  let processedInRun = 0;
  const l2Circuit = { rateLimited: false };

  try {
    while (true) {
      const latest = await prisma.costingBatch.findUnique({
        where: { id: batchId },
        select: { status: true },
      });
      if (!latest || latest.status === 'PAUSED') {
        await refreshCostingBatchStats(batchId, { status: 'PAUSED' });
        return { status: 'PAUSED', processedInRun };
      }

      const pendingItems = await prisma.costingBatchItem.findMany({
        where: { batchId, userId: batch.userId, stage: 'PENDING' },
        orderBy: { rowIndex: 'asc' },
        take: PAGE_SIZE,
      });

      if (!pendingItems.length) break;

      let cursor = 0;
      const runLane = async () => {
        while (cursor < pendingItems.length) {
          const item = pendingItems[cursor++]!;
          await processSinglePendingItem(item, cfg, l2Circuit);
          processedInRun += 1;
        }
      };
      const lanes = Math.min(ROW_CONCURRENCY, pendingItems.length);
      await Promise.all(Array.from({ length: lanes }, () => runLane()));

      // 每批 20 条落一次进度汇总，前端实时可见进度条
      await refreshCostingBatchStats(batchId);
    }

    const finalCheck = await prisma.costingBatch.findUnique({
      where: { id: batchId },
      select: { status: true },
    });
    const refreshed = await refreshCostingBatchStats(batchId);
    const allFailed = refreshed.totalItems > 0 && refreshed.failedItems === refreshed.totalItems;
    const finalStatus = finalCheck?.status === 'PAUSED'
      ? 'PAUSED'
      : allFailed
        ? 'FAILED'
        : 'COMPLETED';
    await refreshCostingBatchStats(batchId, {
      status: finalStatus,
      ...(allFailed ? { lastError: '全部条目处理失败，请检查上游图搜配置后点击重试失败' } : {}),
      finishedAt: finalStatus === 'COMPLETED' || finalStatus === 'FAILED' ? new Date() : null,
    });
    return { status: finalStatus, processedInRun };
  } catch (err) {
    const msg = String((err as Error)?.message || err).slice(0, 300);
    await refreshCostingBatchStats(batchId, { status: 'FAILED', lastError: msg }).catch(() => {});
    throw err;
  }
}

/**
 * 重算与搜图彻底解耦：基于已入库的候选报价/人工确认价，0 次图搜秒级重算整批含税核价。
 */
export async function recalculateCostingBatch(
  batchId: string,
  nextConfigPatch: Partial<CostingBatchConfig>,
) {
  const batch = await prisma.costingBatch.findUnique({ where: { id: batchId } });
  if (!batch) return null;

  const prevCfg = (batch.config && typeof batch.config === 'object' ? batch.config : {}) as Partial<CostingBatchConfig>;
  const explicitRate = nextConfigPatch.cnyToRubRate !== undefined ? nextConfigPatch.cnyToRubRate : prevCfg.cnyToRubRate;
  const resolvedRate = await resolveBatchCnyToRubRate(explicitRate ?? null);
  const cfg = normalizeCostingBatchConfig({ ...prevCfg, ...nextConfigPatch }, resolvedRate);

  const items = await prisma.costingBatchItem.findMany({
    where: { batchId, userId: batch.userId },
    orderBy: { rowIndex: 'asc' },
  });

  let unprunedToPending = 0;

  for (const item of items) {
    const effectiveCommissionPct = item.commissionPct ?? cfg.commissionPct;
    const budget = computePreSearchPurchaseBudget({
      ozonPriceRub: item.ozonPriceRub,
      ozonPriceCny: item.ozonPriceCny,
      cnyToRubRate: cfg.cnyToRubRate,
      weightGrams: item.weightGrams,
      lengthMm: item.lengthMm,
      widthMm: item.widthMm,
      heightMm: item.heightMm,
      commissionPct: effectiveCommissionPct,
      vatPct: cfg.vatPct,
      domesticFeeCny: cfg.domesticFeeCny,
      otherRatePct: cfg.otherRatePct,
      targetMarginPct: cfg.targetMarginPct,
      minViablePurchaseCostCny: cfg.minViablePurchaseCostCny,
    });

    const candidates = parseCandidatesList(item.candidates);
    const hasManualOrSelectedPrice = Boolean(
      item.selectedPurchaseCostCny && item.selectedPurchaseCostCny > 0
      && (item.quoteSource === 'manual' || item.quoteSource === 'input' || item.quoteSource === 'l0_mapping' || item.reviewStatus === 'APPROVED'),
    );
    const candidateQuotePrices = candidates
      .map((c) => Number(c.priceCny))
      .filter((n) => Number.isFinite(n) && n > 0);

    // 若原先被剪枝且未经人工审核，但在新参数下不再满足剪枝条件，则释放回 PENDING 供后续补搜
    if (
      item.stage === 'PRUNED'
      && item.reviewStatus === 'UNREVIEWED'
      && (!cfg.enablePreSearchPrune || !budget.shouldPrune)
    ) {
      unprunedToPending += 1;
      await prisma.costingBatchItem.update({
        where: { id: item.id },
        data: {
          stage: 'PENDING',
          maxBreakEvenPurchaseCostCny: budget.maxBreakEvenPurchaseCostCny,
          maxAcceptablePurchaseCostCny: budget.maxAcceptablePurchaseCostCny,
          prunedReason: null,
        },
      });
      continue;
    }

    if (item.stage === 'PRUNED' && !hasManualOrSelectedPrice) {
      const prunedCosting = buildPrunedCostingResult(item, cfg, budget.pruneReason);
      await prisma.costingBatchItem.update({
        where: { id: item.id },
        data: {
          maxBreakEvenPurchaseCostCny: budget.maxBreakEvenPurchaseCostCny,
          maxAcceptablePurchaseCostCny: budget.maxAcceptablePurchaseCostCny,
          prunedReason: budget.pruneReason,
          verdict: 'REJECT',
          profitAfterVatCny: prunedCosting.profitAfterVatCny,
          marginAfterVatPct: prunedCosting.marginAfterVatPct,
          costingResult: prunedCosting as any,
        },
      });
      continue;
    }

    const explicitPurchaseCost = hasManualOrSelectedPrice
      ? item.selectedPurchaseCostCny
      : (item.inputPurchaseCostCny && item.inputPurchaseCostCny > 0 ? item.inputPurchaseCostCny : null);

    const costing = computeUnifiedOzonCosting({
      ozonPriceRub: item.ozonPriceRub,
      ozonPriceCny: item.ozonPriceCny,
      cnyToRubRate: cfg.cnyToRubRate,
      purchaseCostCny: explicitPurchaseCost,
      supplierQuotePricesCny: explicitPurchaseCost ? undefined : candidateQuotePrices,
      weightGrams: item.weightGrams,
      lengthMm: item.lengthMm,
      widthMm: item.widthMm,
      heightMm: item.heightMm,
      commissionPct: effectiveCommissionPct,
      vatPct: cfg.vatPct,
      domesticFeeCny: cfg.domesticFeeCny,
      otherRatePct: cfg.otherRatePct,
      targetMarginPct: cfg.targetMarginPct,
      maxMarginPct: cfg.maxMarginPct,
      ozonTitle: item.ozonTitle,
      supplierTitle: item.selectedSupplierTitle || item.inputSupplierTitle || null,
    });

    await prisma.costingBatchItem.update({
      where: { id: item.id },
      data: {
        maxBreakEvenPurchaseCostCny: budget.maxBreakEvenPurchaseCostCny,
        maxAcceptablePurchaseCostCny: budget.maxAcceptablePurchaseCostCny,
        selectedPurchaseCostCny: costing.purchaseCostCny > 0 ? costing.purchaseCostCny : item.selectedPurchaseCostCny,
        verdict: costing.verdict,
        profitAfterVatCny: costing.profitAfterVatCny,
        marginAfterVatPct: costing.marginAfterVatPct,
        costingResult: costing as any,
      },
    });
  }

  await prisma.costingBatch.update({
    where: { id: batchId },
    data: { config: cfg as any },
  });

  const updated = await refreshCostingBatchStats(batchId, unprunedToPending > 0
    ? { status: 'PAUSED', finishedAt: null }
    : undefined);
  return { batch: updated, unprunedToPending };
}

export async function enqueueCostingBatchJob(batchId: string) {
  const id = String(batchId || '').trim();
  if (!id) throw new Error('缺少核价批次 ID');
  if (redisDisabled || !costingBatchQueue) {
    // 无 Redis 时异步 inline 后台执行，兼容本地开发和单元测试
    setImmediate(() => {
      processCostingBatchJob(id).catch((err) => {
        console.error(`[costing-batch inline] ${id} failed:`, (err as Error)?.message || err);
      });
    });
    return { mode: 'inline' as const, jobId: id };
  }
  // 按 batchId 去重：清理已终态旧 job 后用固定 jobId 入队，避免同一批次重复入队并发消费
  const dedupJobId = `costing-batch-${id}`;
  try {
    const existingJob = await costingBatchQueue.getJob(dedupJobId);
    if (existingJob) {
      const state = await existingJob.getState();
      if (state === 'completed' || state === 'failed') {
        await existingJob.remove();
      } else if (state === 'active' || state === 'waiting' || state === 'delayed') {
        return { mode: 'queue' as const, jobId: dedupJobId };
      }
    }
  } catch {
    /* ignore lookup failure and enqueue below */
  }
  const job = await costingBatchQueue.add(
    'process-costing-batch',
    { batchId: id },
    {
      jobId: dedupJobId,
      attempts: 2,
      backoff: { type: 'exponential', delay: 3000 },
      removeOnComplete: 100,
      removeOnFail: 100,
    },
  );
  return { mode: 'queue' as const, jobId: String(job.id ?? id) };
}

export function startCostingBatchWorker() {
  if (redisDisabled) return null;
  const worker = new Worker(
    QUEUE_NAME,
    async (job) => {
      const batchId = String((job.data as { batchId?: string })?.batchId || '').trim();
      if (!batchId) return { skipped: true };
      return processCostingBatchJob(batchId);
    },
    {
      connection,
      concurrency: 2,
    },
  );
  worker.on('failed', (job, err) => {
    console.error(`[costing-batch worker] job ${job?.id} failed:`, err?.message || err);
  });
  registerWorker(worker);
  return worker;
}
