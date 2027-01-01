import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import {
  computeUnifiedOzonCosting,
  DEFAULT_UNIFIED_COSTING_CONFIG,
} from 'shared/ozon-costing-engine';
import { inferOzonSourceSellerOrigin } from 'shared/ozon-seller-origin';
import {
  normalizeSourceImageOffers,
  resolveCloudImageSearchAvailability,
  writeCachedSourceImageSearch,
} from '../services/source-image-search.js';
import {
  enqueueCostingBatchJob,
  normalizeCostingBatchConfig,
  parseCandidatesList,
  processCostingBatchJob,
  recalculateCostingBatch,
  refreshCostingBatchStats,
  resolveBatchCnyToRubRate,
  type CostingBatchConfig,
} from '../workers/costing-batch.js';

const batchConfigInputSchema = z.object({
  vatPct: z.coerce.number().min(0).max(50).optional(),
  targetMarginPct: z.coerce.number().min(0).max(80).optional(),
  maxMarginPct: z.coerce.number().min(10).max(95).optional(),
  commissionPct: z.coerce.number().min(0).max(60).optional(),
  domesticFeeCny: z.coerce.number().min(0).max(500).optional(),
  otherRatePct: z.coerce.number().min(0).max(30).optional(),
  cnyToRubRate: z.coerce.number().positive().max(1000).optional(),
  enablePreSearchPrune: z.boolean().optional(),
  minViablePurchaseCostCny: z.coerce.number().min(0).max(500).optional(),
  lookupL0Mappings: z.boolean().optional(),
  lookupCachedImageQuotes: z.boolean().optional(),
  allowCloudImageSearch: z.boolean().optional(),
});

const batchItemInputSchema = z.object({
  rowIndex: z.coerce.number().int().min(1).optional(),
  ozonSku: z.string().max(64).optional(),
  ozonUrl: z.string().max(1000).optional(),
  ozonTitle: z.string().max(500).optional(),
  ozonImage: z.string().max(1000).optional(),
  ozonPriceRub: z.coerce.number().nonnegative().nullable().optional(),
  ozonPriceCny: z.coerce.number().nonnegative().nullable().optional(),
  weightGrams: z.coerce.number().nonnegative().nullable().optional(),
  lengthMm: z.coerce.number().nonnegative().nullable().optional(),
  widthMm: z.coerce.number().nonnegative().nullable().optional(),
  heightMm: z.coerce.number().nonnegative().nullable().optional(),
  commissionPct: z.coerce.number().min(0).max(60).nullable().optional(),
  purchaseCostCny: z.coerce.number().nonnegative().nullable().optional(),
  sourceUrl: z.string().max(1000).optional(),
  sourcePlatform: z.string().max(32).optional(),
  supplierTitle: z.string().max(500).optional(),
  salesSchema: z.string().max(64).optional(),
});

const createBatchSchema = z.object({
  name: z.string().trim().min(1).max(160).optional(),
  config: batchConfigInputSchema.optional(),
  runInline: z.boolean().optional(),
  items: z.array(batchItemInputSchema).min(1).max(2000),
});

const recalculateSchema = z.object({
  config: batchConfigInputSchema,
  resumeUnpruned: z.boolean().optional(),
});

const reviewItemSchema = z.object({
  decision: z.enum(['APPROVED', 'REJECTED', 'SKIPPED', 'UNREVIEWED']),
  selectedCandidateIndex: z.coerce.number().int().min(0).max(11).nullable().optional(),
  purchaseCostCny: z.coerce.number().positive().max(100000).nullable().optional(),
  sourceUrl: z.string().max(1000).optional(),
  sourcePlatform: z.string().max(32).optional(),
  supplierTitle: z.string().max(500).optional(),
  note: z.string().max(300).optional(),
  saveToL0Mapping: z.boolean().optional(),
});

const applyCandidatesSchema = z.object({
  quoteSource: z.enum(['l3_local', 'l2_cloud', 'l1_cache']).optional(),
  candidates: z.array(z.object({
    platform: z.string().max(24).optional(),
    offerId: z.string().max(64).optional(),
    title: z.string().max(200).optional(),
    priceCny: z.coerce.number().positive().max(1_000_000).nullable().optional(),
    minOrderQty: z.coerce.number().int().positive().max(1_000_000).nullable().optional(),
    shopName: z.string().max(120).optional(),
    salesText: z.string().max(60).optional(),
    imageUrl: z.string().max(500).optional(),
    detailUrl: z.string().max(500).optional(),
  })).min(1).max(25),
});

const importApprovedSchema = z.object({
  itemIds: z.array(z.string().min(1)).max(2000).optional(),
  includeRecommendUnreviewed: z.boolean().optional(),
  allowRejected: z.boolean().optional(),
});

const updateOzonImageSchema = z.object({
  ozonImage: z.string().trim().max(1000),
});

// 同一张 Ozon 主图只应被第一次补查写入，避免并发或重试覆盖
const LOCAL_RESEARCH_PLATFORMS = ['1688', 'taobao', 'pdd'] as const;
const QUOTE_SOURCE_PLATFORM_PRIORITY: Record<string, number> = { '1688': 0, pdd: 1, taobao: 2 };

function sanitizeHttpUrl(raw: unknown, maxLen = 1000): string {
  const s = String(raw || '').trim().slice(0, maxLen);
  if (!s) return '';
  return /^https?:\/\//i.test(s) ? s : '';
}

function parseOzonSkuFromUrl(url: string): string {
  const clean = String(url || '').trim().split(/[?#]/)[0] || '';
  const m = clean.match(/(?:-|\/)(\d{6,})\/?$/i);
  return m ? m[1]! : '';
}

function parseSourceProductIdFromUrl(url: string, platform: string): string {
  const clean = String(url || '').trim();
  if (!clean) return '';
  if (platform === '1688' || /1688\.com/i.test(clean)) {
    return clean.match(/offer\/(\d{6,})/i)?.[1] || '';
  }
  if (/pinduoduo|yangkeduo/i.test(clean)) {
    return clean.match(/[?&]goods_id=(\d{6,})/i)?.[1] || '';
  }
  if (/taobao|tmall/i.test(clean)) {
    return clean.match(/[?&]id=(\d{6,})/i)?.[1] || '';
  }
  return '';
}

function inferPlatformFromUrl(url: string, explicit?: string): string {
  const cleanExplicit = String(explicit || '').trim().toLowerCase();
  if (cleanExplicit) return cleanExplicit;
  const u = String(url || '').trim();
  if (/1688\.com/i.test(u)) return '1688';
  if (/pinduoduo|yangkeduo/i.test(u)) return 'pinduoduo';
  if (/taobao|tmall/i.test(u)) return 'taobao';
  return u ? '1688' : '';
}

export async function registerCostingBatchRoutes(app: FastifyInstance) {
  // POST /api/source-candidates/batches — 创建持久化核价批次（支持 1~2000 SKU 异步断点续跑）
  app.post('/batches', { bodyLimit: 15 * 1024 * 1024 }, async (request, reply) => {
    const { userId } = (request as any).user;
    const parsed = createBatchSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ code: 0, msg: parsed.error.issues[0]?.message || '创建核价批次参数错误' });
    }

    const rawCfg = parsed.data.config || {};
    const resolvedRate = await resolveBatchCnyToRubRate(rawCfg.cnyToRubRate ?? null);
    const config = normalizeCostingBatchConfig(rawCfg, resolvedRate);
    const batchName = parsed.data.name || `批量核价 ${new Date().toISOString().slice(0, 16).replace('T', ' ')}`;

    const batch = await prisma.costingBatch.create({
      data: {
        userId,
        name: batchName,
        status: 'QUEUED',
        config: config as any,
        totalItems: parsed.data.items.length,
      },
    });

    const rowsToInsert = parsed.data.items.map((item, idx) => {
      const ozonUrl = sanitizeHttpUrl(item.ozonUrl, 1000);
      const ozonSku = String(item.ozonSku || parseOzonSkuFromUrl(ozonUrl) || '').trim();
      const sellerOrigin = inferOzonSourceSellerOrigin({
        sourcePlatform: 'ozon',
        salesSchema: item.salesSchema,
      });
      const inputSourceUrl = sanitizeHttpUrl(item.sourceUrl, 1000);
      return {
        batchId: batch.id,
        userId,
        rowIndex: item.rowIndex ?? idx + 1,
        ozonSku,
        ozonUrl: ozonUrl || (ozonSku ? `https://www.ozon.ru/product/${ozonSku}/` : ''),
        ozonTitle: String(item.ozonTitle || '').trim().slice(0, 500),
        ozonImage: sanitizeHttpUrl(item.ozonImage, 1000),
        ozonPriceRub: item.ozonPriceRub && item.ozonPriceRub > 0 ? item.ozonPriceRub : null,
        ozonPriceCny: item.ozonPriceCny && item.ozonPriceCny > 0 ? item.ozonPriceCny : null,
        weightGrams: item.weightGrams && item.weightGrams > 0 ? Math.round(item.weightGrams) : null,
        lengthMm: item.lengthMm && item.lengthMm > 0 ? Math.round(item.lengthMm) : null,
        widthMm: item.widthMm && item.widthMm > 0 ? Math.round(item.widthMm) : null,
        heightMm: item.heightMm && item.heightMm > 0 ? Math.round(item.heightMm) : null,
        commissionPct: item.commissionPct != null ? item.commissionPct : null,
        salesSchema: String(item.salesSchema || '').trim().slice(0, 64),
        sellerOrigin,
        inputPurchaseCostCny: item.purchaseCostCny && item.purchaseCostCny > 0 ? item.purchaseCostCny : null,
        inputSourceUrl,
        inputSourcePlatform: inferPlatformFromUrl(inputSourceUrl, item.sourcePlatform),
        inputSupplierTitle: String(item.supplierTitle || '').trim().slice(0, 500),
        stage: 'PENDING',
        reviewStatus: 'UNREVIEWED',
        quoteSource: 'none',
        verdict: 'REJECT',
      };
    });

    await prisma.costingBatchItem.createMany({ data: rowsToInsert });

    if (parsed.data.runInline) {
      await processCostingBatchJob(batch.id);
      const finished = await prisma.costingBatch.findUnique({ where: { id: batch.id } });
      return reply.status(201).send({
        code: 1,
        msg: `核价批次已创建并完成（${rowsToInsert.length} 条）`,
        data: {
          batch: finished ?? batch,
          executionMode: 'inline',
          cloudImageSearchConfigured: (await resolveCloudImageSearchAvailability()).enabled,
        },
      });
    }

    const queued = await enqueueCostingBatchJob(batch.id);
    return reply.status(201).send({
      code: 1,
      msg: `核价批次已入队后台执行（共 ${rowsToInsert.length} 条）`,
      data: {
        batch,
        executionMode: queued.mode,
        jobId: queued.jobId,
        cloudImageSearchConfigured: (await resolveCloudImageSearchAvailability()).enabled,
      },
    });
  });

  // GET /api/source-candidates/batches — 列出当前用户历史核价批次
  app.get('/batches', async (request) => {
    const { userId } = (request as any).user;
    const query = (request.query || {}) as Record<string, string | undefined>;
    const limit = Math.min(50, Math.max(1, Number(query.limit) || 20));
    const batches = await prisma.costingBatch.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      take: limit,
    });
    const mappingCount = await prisma.verifiedSourceMapping.count({ where: { userId } });
    return {
      code: 1,
      msg: 'ok',
      data: {
        batches,
        l0MappingCount: mappingCount,
        cloudImageSearchConfigured: (await resolveCloudImageSearchAvailability()).enabled,
      },
    };
  });

  // GET /api/source-candidates/batches/:batchId — 获取批次详情与分页明细
  app.get('/batches/:batchId', async (request, reply) => {
    const { userId } = (request as any).user;
    const { batchId } = request.params as { batchId: string };
    const batch = await prisma.costingBatch.findFirst({ where: { id: batchId, userId } });
    if (!batch) return reply.status(404).send({ code: 0, msg: '核价批次不存在' });

    const query = (request.query || {}) as Record<string, string | undefined>;
    const page = Math.max(1, Number(query.page) || 1);
    const pageSize = Math.min(200, Math.max(10, Number(query.pageSize) || 50));
    const where: Record<string, unknown> = { batchId: batch.id, userId };

    if (query.stage && ['PENDING', 'PRUNED', 'SEARCHED', 'FAILED'].includes(query.stage)) {
      where.stage = query.stage;
    }
    if (query.verdict && ['RECOMMEND', 'REVIEW', 'REJECT'].includes(query.verdict)) {
      where.verdict = query.verdict;
    }
    if (query.reviewStatus && ['UNREVIEWED', 'APPROVED', 'REJECTED', 'SKIPPED', 'IMPORTED'].includes(query.reviewStatus)) {
      where.reviewStatus = query.reviewStatus;
    }
    if (query.quoteSource && ['input', 'l0_mapping', 'l1_cache', 'l2_cloud', 'l3_local', 'manual', 'none'].includes(query.quoteSource)) {
      where.quoteSource = query.quoteSource;
    }
    if (query.onlyActionable === 'true') {
      // 快审队列默认看未淘汰剪枝、且未最终审核的条目
      where.stage = { not: 'PRUNED' };
      where.reviewStatus = 'UNREVIEWED';
    }
    const q = String(query.search || '').trim();
    if (q) {
      where.OR = [
        { ozonSku: { contains: q, mode: 'insensitive' } },
        { ozonTitle: { contains: q, mode: 'insensitive' } },
        { selectedSupplierTitle: { contains: q, mode: 'insensitive' } },
      ];
    }

    const [total, items] = await Promise.all([
      prisma.costingBatchItem.count({ where: where as any }),
      prisma.costingBatchItem.findMany({
        where: where as any,
        orderBy: { rowIndex: 'asc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
    ]);

    return reply.send({
      code: 1,
      msg: 'ok',
      data: {
        batch,
        pagination: { page, pageSize, total, totalPages: Math.max(1, Math.ceil(total / pageSize)) },
        items,
      },
    });
  });

  // GET /api/source-candidates/batches/:batchId/local-research-queue — 本地多平台批量补查队列（未审核、非剪枝、非排队中、尚无采购价）
  app.get('/batches/:batchId/local-research-queue', async (request, reply) => {
    const { userId } = (request as any).user;
    const { batchId } = request.params as { batchId: string };
    const batch = await prisma.costingBatch.findFirst({ where: { id: batchId, userId } });
    if (!batch) return reply.status(404).send({ code: 0, msg: '核价批次不存在' });

    const query = (request.query || {}) as Record<string, string | undefined>;
    const limit = Math.min(1000, Math.max(1, Number(query.limit) || 200));
    // 与 Web 侧 isLocalResearchEligible 保持一致：未审核、已出结论（非剪枝/非排队）、非人工价、尚无有效采购价
    const eligibleWhere = {
      batchId: batch.id,
      userId,
      reviewStatus: 'UNREVIEWED',
      stage: { notIn: ['PRUNED', 'PENDING'] },
      quoteSource: { not: 'manual' },
      AND: [{
        OR: [{ selectedPurchaseCostCny: null }, { selectedPurchaseCostCny: { lte: 0 } }],
      }],
    } as any;
    const rows = await prisma.costingBatchItem.findMany({
      where: eligibleWhere,
      orderBy: { rowIndex: 'asc' },
      take: limit,
      select: {
        id: true,
        rowIndex: true,
        ozonSku: true,
        ozonTitle: true,
        ozonImage: true,
        stage: true,
        reviewStatus: true,
        selectedPurchaseCostCny: true,
        quoteSource: true,
      },
    });
    const total = await prisma.costingBatchItem.count({ where: eligibleWhere });
    return reply.send({
      code: 1,
      msg: 'ok',
      data: { items: rows, total, platforms: LOCAL_RESEARCH_PLATFORMS, cloudImageSearchConfigured: (await resolveCloudImageSearchAvailability()).enabled },
    });
  });

  // PATCH /api/source-candidates/batches/:batchId/items/:itemId/image — 回填按 SKU 取到的 Ozon 主图（已有主图不覆盖）
  app.patch('/batches/:batchId/items/:itemId/image', async (request, reply) => {
    const { userId } = (request as any).user;
    const { batchId, itemId } = request.params as { batchId: string; itemId: string };
    const parsed = updateOzonImageSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ code: 0, msg: '主图链接参数错误' });
    }
    const ozonImage = sanitizeHttpUrl(parsed.data.ozonImage, 1000);
    if (!ozonImage) return reply.status(400).send({ code: 0, msg: '主图链接必须是 http(s) 地址' });

    const batch = await prisma.costingBatch.findFirst({ where: { id: batchId, userId } });
    if (!batch) return reply.status(404).send({ code: 0, msg: '核价批次不存在' });
    const item = await prisma.costingBatchItem.findFirst({ where: { id: itemId, batchId: batch.id, userId } });
    if (!item) return reply.status(404).send({ code: 0, msg: '批次商品不存在' });

    if (item.ozonImage) {
      return reply.send({ code: 1, msg: '该商品已有主图，未覆盖', data: { item, updated: false } });
    }
    const updatedItem = await prisma.costingBatchItem.update({
      where: { id: item.id },
      data: { ozonImage },
    });
    return reply.send({ code: 1, msg: '已回填 Ozon 主图', data: { item: updatedItem, updated: true } });
  });

  // GET /api/source-candidates/batches/:batchId/export-rows — 导出整批二次核价数据（最多 2000 条）
  app.get('/batches/:batchId/export-rows', async (request, reply) => {
    const { userId } = (request as any).user;
    const { batchId } = request.params as { batchId: string };
    const batch = await prisma.costingBatch.findFirst({ where: { id: batchId, userId } });
    if (!batch) return reply.status(404).send({ code: 0, msg: '核价批次不存在' });

    const items = await prisma.costingBatchItem.findMany({
      where: { batchId: batch.id, userId },
      orderBy: { rowIndex: 'asc' },
      take: 2000,
    });

    return reply.send({
      code: 1,
      msg: 'ok',
      data: { batch, items },
    });
  });

  // POST /api/source-candidates/batches/:batchId/pause — 暂停后台运行批次
  app.post('/batches/:batchId/pause', async (request, reply) => {
    const { userId } = (request as any).user;
    const { batchId } = request.params as { batchId: string };
    const batch = await prisma.costingBatch.findFirst({ where: { id: batchId, userId } });
    if (!batch) return reply.status(404).send({ code: 0, msg: '核价批次不存在' });

    const updated = await prisma.costingBatch.update({
      where: { id: batch.id },
      data: { status: 'PAUSED' },
    });
    return reply.send({ code: 1, msg: '批次已暂停，当前进度已保留', data: { batch: updated } });
  });

  // POST /api/source-candidates/batches/:batchId/resume — 恢复暂停或中断的批次
  app.post('/batches/:batchId/resume', async (request, reply) => {
    const { userId } = (request as any).user;
    const { batchId } = request.params as { batchId: string };
    const batch = await prisma.costingBatch.findFirst({ where: { id: batchId, userId } });
    if (!batch) return reply.status(404).send({ code: 0, msg: '核价批次不存在' });

    const pendingCount = await prisma.costingBatchItem.count({
      where: { batchId: batch.id, stage: 'PENDING' },
    });
    if (pendingCount === 0) {
      const finished = await refreshCostingBatchStats(batch.id, { status: 'COMPLETED', finishedAt: new Date() });
      return reply.send({ code: 1, msg: '所有商品已处理完毕', data: { batch: finished } });
    }

    const staleRunningCutoff = Date.now() - 10 * 60 * 1000;
    if (batch.status === 'RUNNING' && batch.updatedAt && new Date(batch.updatedAt).getTime() > staleRunningCutoff) {
      return reply.send({
        code: 1,
        msg: '批次正在后台运行中，无需重复恢复',
        data: { batch, pendingCount },
      });
    }

    const updated = await prisma.costingBatch.update({
      where: { id: batch.id },
      data: { status: 'QUEUED', finishedAt: null, lastError: null },
    });
    await enqueueCostingBatchJob(batch.id);
    return reply.send({
      code: 1,
      msg: `已恢复执行剩余 ${pendingCount} 条商品`,
      data: { batch: updated, pendingCount },
    });
  });

  // POST /api/source-candidates/batches/:batchId/retry-failed — 只重试失败条目
  app.post('/batches/:batchId/retry-failed', async (request, reply) => {
    const { userId } = (request as any).user;
    const { batchId } = request.params as { batchId: string };
    const batch = await prisma.costingBatch.findFirst({ where: { id: batchId, userId } });
    if (!batch) return reply.status(404).send({ code: 0, msg: '核价批次不存在' });

    const reset = await prisma.costingBatchItem.updateMany({
      where: { batchId: batch.id, userId, stage: 'FAILED' },
      data: { stage: 'PENDING', errorMessage: null },
    });
    if (reset.count === 0) {
      return reply.send({ code: 1, msg: '当前批次没有失败条目需要重试', data: { batch, retriedCount: 0 } });
    }

    const updated = await refreshCostingBatchStats(batch.id, { status: 'QUEUED', finishedAt: null, lastError: null });
    await enqueueCostingBatchJob(batch.id);
    return reply.send({
      code: 1,
      msg: `已重新入队 ${reset.count} 条失败商品`,
      data: { batch: updated, retriedCount: reset.count },
    });
  });

  // POST /api/source-candidates/batches/:batchId/recalculate — 调参 0 搜图秒级重算整批利润
  app.post('/batches/:batchId/recalculate', async (request, reply) => {
    const { userId } = (request as any).user;
    const { batchId } = request.params as { batchId: string };
    const parsed = recalculateSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ code: 0, msg: parsed.error.issues[0]?.message || '重算参数错误' });
    }

    const batch = await prisma.costingBatch.findFirst({ where: { id: batchId, userId } });
    if (!batch) return reply.status(404).send({ code: 0, msg: '核价批次不存在' });
    if (batch.status === 'RUNNING' || batch.status === 'QUEUED') {
      return reply.status(409).send({ code: 0, msg: '批次正在排队或运行中，请先暂停或等待完成后再重算参数' });
    }

    const result = await recalculateCostingBatch(batch.id, parsed.data.config);
    if (!result) return reply.status(404).send({ code: 0, msg: '核价批次不存在' });

    if (parsed.data.resumeUnpruned && result.unprunedToPending > 0) {
      await prisma.costingBatch.update({
        where: { id: batch.id },
        data: { status: 'QUEUED', finishedAt: null },
      });
      await enqueueCostingBatchJob(batch.id);
    }

    return reply.send({
      code: 1,
      msg: result.unprunedToPending > 0
        ? `已基于本地报价 0 搜图完成重算，并释放 ${result.unprunedToPending} 条原剪枝商品为待补搜`
        : '已基于本地报价 0 搜图完成全批含税重算',
      data: result,
    });
  });

  // PATCH /api/source-candidates/batches/:batchId/items/:itemId/review — 人工候选快审 & 自动沉淀 L0 映射库
  app.patch('/batches/:batchId/items/:itemId/review', async (request, reply) => {
    const { userId } = (request as any).user;
    const { batchId, itemId } = request.params as { batchId: string; itemId: string };
    const parsed = reviewItemSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ code: 0, msg: parsed.error.issues[0]?.message || '审核参数错误' });
    }

    const batch = await prisma.costingBatch.findFirst({ where: { id: batchId, userId } });
    if (!batch) return reply.status(404).send({ code: 0, msg: '核价批次不存在' });

    const item = await prisma.costingBatchItem.findFirst({
      where: { id: itemId, batchId: batch.id, userId },
    });
    if (!item) return reply.status(404).send({ code: 0, msg: '批次商品不存在' });

    const cfg = (batch.config && typeof batch.config === 'object' ? batch.config : {}) as Partial<CostingBatchConfig>;
    const candidates = parseCandidatesList(item.candidates);
    const chosenIdx = parsed.data.selectedCandidateIndex !== undefined
      ? parsed.data.selectedCandidateIndex
      : item.selectedCandidateIndex;
    const chosenCandidate = chosenIdx != null && chosenIdx >= 0 && chosenIdx < candidates.length
      ? candidates[chosenIdx]!
      : null;

    const effectivePurchaseCost = parsed.data.purchaseCostCny
      ?? chosenCandidate?.priceCny
      ?? item.selectedPurchaseCostCny
      ?? item.inputPurchaseCostCny
      ?? null;

    if (parsed.data.decision === 'APPROVED' && !(effectivePurchaseCost && effectivePurchaseCost > 0)) {
      return reply.status(400).send({
        code: 0,
        msg: '确认同款前请先选择候选报价或填写有效的采购价（CNY）',
      });
    }

    const effectiveSourceUrl = sanitizeHttpUrl(
      parsed.data.sourceUrl !== undefined ? parsed.data.sourceUrl : (chosenCandidate?.detailUrl || item.selectedSourceUrl),
      1000,
    );
    const effectiveSourcePlatform = inferPlatformFromUrl(
      effectiveSourceUrl,
      parsed.data.sourcePlatform ?? chosenCandidate?.platform ?? item.selectedSourcePlatform,
    );
    const effectiveSupplierTitle = (
      parsed.data.supplierTitle !== undefined
        ? parsed.data.supplierTitle
        : (chosenCandidate?.title || item.selectedSupplierTitle)
    ).trim().slice(0, 500);

    const costing = computeUnifiedOzonCosting({
      ozonPriceRub: item.ozonPriceRub,
      ozonPriceCny: item.ozonPriceCny,
      cnyToRubRate: cfg.cnyToRubRate ?? DEFAULT_UNIFIED_COSTING_CONFIG.cnyToRubRate,
      purchaseCostCny: effectivePurchaseCost,
      weightGrams: item.weightGrams,
      lengthMm: item.lengthMm,
      widthMm: item.widthMm,
      heightMm: item.heightMm,
      commissionPct: item.commissionPct ?? cfg.commissionPct ?? DEFAULT_UNIFIED_COSTING_CONFIG.commissionPct,
      vatPct: cfg.vatPct ?? DEFAULT_UNIFIED_COSTING_CONFIG.vatPct,
      domesticFeeCny: cfg.domesticFeeCny ?? DEFAULT_UNIFIED_COSTING_CONFIG.domesticFeeCny,
      otherRatePct: cfg.otherRatePct ?? DEFAULT_UNIFIED_COSTING_CONFIG.otherRatePct,
      targetMarginPct: cfg.targetMarginPct ?? DEFAULT_UNIFIED_COSTING_CONFIG.targetMarginPct,
      maxMarginPct: cfg.maxMarginPct ?? DEFAULT_UNIFIED_COSTING_CONFIG.maxMarginPct,
      ozonTitle: item.ozonTitle,
      supplierTitle: effectiveSupplierTitle || null,
    });

    const changedManually = parsed.data.purchaseCostCny != null
      || parsed.data.sourceUrl !== undefined
      || parsed.data.selectedCandidateIndex !== undefined;

    const nextStage = (item.stage === 'PENDING' || (item.stage === 'PRUNED' && (parsed.data.decision === 'APPROVED' || Boolean(effectivePurchaseCost))))
      ? 'SEARCHED'
      : item.stage;

    const updatedItem = await prisma.costingBatchItem.update({
      where: { id: item.id },
      data: {
        stage: nextStage,
        ...(nextStage === 'SEARCHED' ? { prunedReason: null } : {}),
        reviewStatus: parsed.data.decision,
        quoteSource: changedManually ? 'manual' : item.quoteSource,
        selectedCandidateIndex: chosenCandidate ? chosenIdx : null,
        selectedSourceUrl: effectiveSourceUrl,
        selectedSourcePlatform: effectiveSourcePlatform,
        selectedSupplierTitle: effectiveSupplierTitle,
        selectedPurchaseCostCny: costing.purchaseCostCny > 0 ? costing.purchaseCostCny : effectivePurchaseCost,
        verdict: costing.verdict,
        profitAfterVatCny: costing.profitAfterVatCny,
        marginAfterVatPct: costing.marginAfterVatPct,
        costingResult: costing as any,
      },
    });

    // 确认同款时自动沉淀到 L0 自有 Ozon↔货源映射库，后续批次永久 0 成本命中
    let l0MappingSaved = false;
    const shouldSaveL0 = parsed.data.saveToL0Mapping ?? (parsed.data.decision === 'APPROVED');
    if (shouldSaveL0 && item.ozonSku && effectivePurchaseCost && effectivePurchaseCost > 0) {
      const offerId = chosenCandidate?.offerId || parseSourceProductIdFromUrl(effectiveSourceUrl, effectiveSourcePlatform);
      await prisma.verifiedSourceMapping.upsert({
        where: { userId_ozonSku: { userId, ozonSku: item.ozonSku } },
        create: {
          userId,
          ozonSku: item.ozonSku,
          ozonTitle: item.ozonTitle,
          ozonImage: item.ozonImage,
          sourcePlatform: effectiveSourcePlatform || '1688',
          sourceOfferId: offerId,
          sourceUrl: effectiveSourceUrl,
          sourceTitle: effectiveSupplierTitle,
          sourceImage: chosenCandidate?.imageUrl || '',
          shopName: chosenCandidate?.shopName || '',
          confirmedPurchaseCostCny: effectivePurchaseCost,
          note: parsed.data.note || null,
          hitCount: 0,
          lastUsedAt: new Date(),
        },
        update: {
          ozonTitle: item.ozonTitle || undefined,
          ozonImage: item.ozonImage || undefined,
          sourcePlatform: effectiveSourcePlatform || '1688',
          sourceOfferId: offerId,
          sourceUrl: effectiveSourceUrl,
          sourceTitle: effectiveSupplierTitle,
          sourceImage: chosenCandidate?.imageUrl || undefined,
          shopName: chosenCandidate?.shopName || undefined,
          confirmedPurchaseCostCny: effectivePurchaseCost,
          note: parsed.data.note ?? undefined,
          lastUsedAt: new Date(),
        },
      });
      l0MappingSaved = true;
    }

    const updatedBatch = await refreshCostingBatchStats(batch.id);
    return reply.send({
      code: 1,
      msg: l0MappingSaved ? '已确认同款并沉淀至 L0 自有映射库' : '审核状态已保存',
      data: { item: updatedItem, batch: updatedBatch, l0MappingSaved },
    });
  });

  // POST /api/source-candidates/batches/:batchId/items/:itemId/apply-candidates — 写入 L3 本地扩展补查 / 外部图搜回传的候选并权威重算核价
  app.post('/batches/:batchId/items/:itemId/apply-candidates', async (request, reply) => {
    const { userId } = (request as any).user;
    const { batchId, itemId } = request.params as { batchId: string; itemId: string };
    const parsed = applyCandidatesSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ code: 0, msg: parsed.error.issues[0]?.message || '候选报价参数错误' });
    }

    const batch = await prisma.costingBatch.findFirst({ where: { id: batchId, userId } });
    if (!batch) return reply.status(404).send({ code: 0, msg: '核价批次不存在' });

    const item = await prisma.costingBatchItem.findFirst({
      where: { id: itemId, batchId: batch.id, userId },
    });
    if (!item) return reply.status(404).send({ code: 0, msg: '批次商品不存在' });
    if (item.reviewStatus === 'IMPORTED') {
      return reply.status(409).send({ code: 0, msg: '该商品已导入待上架库，不能再替换候选报价' });
    }

    const cfg = (batch.config && typeof batch.config === 'object' ? batch.config : {}) as Partial<CostingBatchConfig>;
    const quoteSource = parsed.data.quoteSource || 'l3_local';

    // 多平台候选按批发优先排序（1688 → 拼多多批发 → 淘宝零售），同类平台内保持图搜相关度顺序。
    // 报价池只取 1688 批发价（没有 1688 时退到拼多多批发，再没有才用全部）：淘宝零售价是终端价、
    // 拼多多批发价常低于 1688，混进 1688 均值会抬高或压低采购价，它们只作为备选候选展示。
    const normalizedCandidates = normalizeSourceImageOffers(parsed.data.candidates, '1688')
      .map((offer, index) => ({ offer, index }))
      .sort((a, b) => {
        const pa = QUOTE_SOURCE_PLATFORM_PRIORITY[String(a.offer.platform || '').toLowerCase()] ?? 9;
        const pb = QUOTE_SOURCE_PLATFORM_PRIORITY[String(b.offer.platform || '').toLowerCase()] ?? 9;
        return pa - pb || a.index - b.index;
      })
      .slice(0, 12)
      .map((entry) => entry.offer);
    if (!normalizedCandidates.length) {
      return reply.status(400).send({ code: 0, msg: '候选列表中没有有效的货源报价' });
    }
    const wholesale1688 = normalizedCandidates.filter((c) => String(c.platform || '').toLowerCase() === '1688');
    const wholesalePdd = normalizedCandidates.filter((c) => String(c.platform || '').toLowerCase() === 'pdd');
    const pooledCandidates = wholesale1688.length ? wholesale1688 : (wholesalePdd.length ? wholesalePdd : normalizedCandidates);
    const quotePrices = pooledCandidates
      .map((c) => Number(c.priceCny))
      .filter((n) => Number.isFinite(n) && n > 0)
      .slice(0, 12);
    const first = normalizedCandidates[0]!;

    const costing = computeUnifiedOzonCosting({
      ozonPriceRub: item.ozonPriceRub,
      ozonPriceCny: item.ozonPriceCny,
      cnyToRubRate: cfg.cnyToRubRate ?? DEFAULT_UNIFIED_COSTING_CONFIG.cnyToRubRate,
      purchaseCostCny: null,
      supplierQuotePricesCny: quotePrices,
      weightGrams: item.weightGrams,
      lengthMm: item.lengthMm,
      widthMm: item.widthMm,
      heightMm: item.heightMm,
      commissionPct: item.commissionPct ?? cfg.commissionPct ?? DEFAULT_UNIFIED_COSTING_CONFIG.commissionPct,
      vatPct: cfg.vatPct ?? DEFAULT_UNIFIED_COSTING_CONFIG.vatPct,
      domesticFeeCny: cfg.domesticFeeCny ?? DEFAULT_UNIFIED_COSTING_CONFIG.domesticFeeCny,
      otherRatePct: cfg.otherRatePct ?? DEFAULT_UNIFIED_COSTING_CONFIG.otherRatePct,
      targetMarginPct: cfg.targetMarginPct ?? DEFAULT_UNIFIED_COSTING_CONFIG.targetMarginPct,
      maxMarginPct: cfg.maxMarginPct ?? DEFAULT_UNIFIED_COSTING_CONFIG.maxMarginPct,
      ozonTitle: item.ozonTitle,
      supplierTitle: first.title || null,
    });

    const updatedItem = await prisma.costingBatchItem.update({
      where: { id: item.id },
      data: {
        stage: 'SEARCHED',
        // 采购价和货源已被替换，旧的人工结论不再成立
        reviewStatus: 'UNREVIEWED',
        prunedReason: null,
        quoteSource,
        candidates: normalizedCandidates as any,
        selectedCandidateIndex: 0,
        selectedSourceUrl: first.detailUrl || item.selectedSourceUrl || '',
        selectedSourcePlatform: first.platform || '1688',
        selectedSupplierTitle: first.title || '',
        selectedPurchaseCostCny: costing.purchaseCostCny > 0 ? costing.purchaseCostCny : null,
        verdict: costing.verdict,
        profitAfterVatCny: costing.profitAfterVatCny,
        marginAfterVatPct: costing.marginAfterVatPct,
        costingResult: costing as any,
        errorMessage: null,
      },
    });

    // 同步回写 L1 24h 团队共享缓存：每个平台按自己的缓存 key 分开存，互不覆盖
    if (item.ozonImage && /^https?:\/\//i.test(item.ozonImage)) {
      const byPlatform = new Map<string, typeof normalizedCandidates>();
      for (const offer of normalizedCandidates) {
        const platform = String(offer.platform || '1688').toLowerCase();
        if (!LOCAL_RESEARCH_PLATFORMS.includes(platform as any)) continue;
        byPlatform.set(platform, [...(byPlatform.get(platform) || []), offer]);
      }
      for (const [platform, offers] of byPlatform) {
        await writeCachedSourceImageSearch({
          userId,
          platform,
          imageUrl: item.ozonImage,
          provider: quoteSource === 'l3_local'
            ? (platform === 'taobao' ? 'local_taobao' : platform === 'pdd' ? 'local_pdd' : 'local_mtop')
            : 'cloud_api',
          items: offers,
        }).catch(() => {});
      }
    }

    const updatedBatch = await refreshCostingBatchStats(batch.id);
    return reply.send({
      code: 1,
      msg: `已写入 ${normalizedCandidates.length} 个候选报价并完成权威重算`,
      data: { item: updatedItem, batch: updatedBatch },
    });
  });

  // POST /api/source-candidates/batches/:batchId/import-approved — 一键将审核通过/推荐项导入待上架库
  app.post('/batches/:batchId/import-approved', async (request, reply) => {
    const { userId } = (request as any).user;
    const { batchId } = request.params as { batchId: string };
    const parsed = importApprovedSchema.safeParse(request.body || {});
    if (!parsed.success) {
      return reply.status(400).send({ code: 0, msg: parsed.error.issues[0]?.message || '导入参数错误' });
    }

    const batch = await prisma.costingBatch.findFirst({ where: { id: batchId, userId } });
    if (!batch) return reply.status(404).send({ code: 0, msg: '核价批次不存在' });

    const where: Record<string, unknown> = { batchId: batch.id, userId };
    if (parsed.data.itemIds && parsed.data.itemIds.length > 0) {
      where.id = { in: parsed.data.itemIds };
    } else if (parsed.data.includeRecommendUnreviewed) {
      where.OR = [
        { reviewStatus: 'APPROVED' },
        { reviewStatus: 'UNREVIEWED', verdict: 'RECOMMEND', stage: 'SEARCHED' },
      ];
    } else {
      where.reviewStatus = 'APPROVED';
    }

    const rows = await prisma.costingBatchItem.findMany({
      where: where as any,
      orderBy: { rowIndex: 'asc' },
    });
    if (!rows.length) {
      return reply.status(400).send({ code: 0, msg: '没有符合条件的已审核或推荐上架商品' });
    }

    const cfg = (batch.config && typeof batch.config === 'object' ? batch.config : {}) as Partial<CostingBatchConfig>;
    const allowRejected = parsed.data.allowRejected === true;
    const createdIds: string[] = [];
    const updatedIds: string[] = [];
    const importedItemIds: string[] = [];
    const skippedRejected: Array<{ ozonSku: string; reason: string }> = [];
    let domesticPlatformCount = 0;
    let ozonPlatformCount = 0;

    const runImport = async (db: typeof prisma) => {
      for (const row of rows) {
        const costing = computeUnifiedOzonCosting({
          ozonPriceRub: row.ozonPriceRub,
          ozonPriceCny: row.ozonPriceCny,
          cnyToRubRate: cfg.cnyToRubRate ?? DEFAULT_UNIFIED_COSTING_CONFIG.cnyToRubRate,
          purchaseCostCny: row.selectedPurchaseCostCny ?? row.inputPurchaseCostCny ?? null,
          weightGrams: row.weightGrams,
          lengthMm: row.lengthMm,
          widthMm: row.widthMm,
          heightMm: row.heightMm,
          commissionPct: row.commissionPct ?? cfg.commissionPct ?? DEFAULT_UNIFIED_COSTING_CONFIG.commissionPct,
          vatPct: cfg.vatPct ?? DEFAULT_UNIFIED_COSTING_CONFIG.vatPct,
          domesticFeeCny: cfg.domesticFeeCny ?? DEFAULT_UNIFIED_COSTING_CONFIG.domesticFeeCny,
          otherRatePct: cfg.otherRatePct ?? DEFAULT_UNIFIED_COSTING_CONFIG.otherRatePct,
          targetMarginPct: cfg.targetMarginPct ?? DEFAULT_UNIFIED_COSTING_CONFIG.targetMarginPct,
          maxMarginPct: cfg.maxMarginPct ?? DEFAULT_UNIFIED_COSTING_CONFIG.maxMarginPct,
          ozonTitle: row.ozonTitle,
          supplierTitle: row.selectedSupplierTitle || row.inputSupplierTitle || null,
        });

        if (!allowRejected && costing.verdict === 'REJECT') {
          skippedRejected.push({ ozonSku: row.ozonSku || row.ozonTitle || row.id, reason: costing.reason });
          continue;
        }

        const sourceUrl = (row.selectedSourceUrl || row.inputSourceUrl || '').trim();
        const platform = inferPlatformFromUrl(sourceUrl, row.selectedSourcePlatform || row.inputSourcePlatform) || 'ozon';
        const sourceProductId = parseSourceProductIdFromUrl(sourceUrl, platform) || row.ozonSku;
        const targetSku = row.ozonSku || sourceProductId || null;

        let existing: { id: string; status: string; metadata: unknown } | null = null;
        if (targetSku) {
          existing = await db.supplyGoods.findFirst({
            where: { userId, sourcePlatform: platform, sku: targetSku },
            select: { id: true, status: true, metadata: true },
          });
        } else if (sourceUrl) {
          existing = await db.supplyGoods.findFirst({
            where: { userId, sourcePlatform: platform, sourceUrl },
            select: { id: true, status: true, metadata: true },
          });
        }

        const prevMeta = existing?.metadata && typeof existing.metadata === 'object' && !Array.isArray(existing.metadata)
          ? (existing.metadata as Record<string, unknown>)
          : {};
        const nextMeta: Record<string, unknown> = {
          ...prevMeta,
          batchCostingImported: true,
          costingBatchId: batch.id,
          ...(row.ozonSku ? { ozonReferenceSku: row.ozonSku } : {}),
          ...(row.ozonUrl ? { ozonReferenceUrl: row.ozonUrl } : {}),
          ...(row.weightGrams ? { weightG: row.weightGrams } : {}),
          ...(row.lengthMm ? { lengthMm: row.lengthMm } : {}),
          ...(row.widthMm ? { widthMm: row.widthMm } : {}),
          ...(row.heightMm ? { heightMm: row.heightMm } : {}),
          ...(row.salesSchema ? { salesSchema: row.salesSchema } : {}),
          ...(row.sellerOrigin && row.sellerOrigin !== 'unknown' ? { sourceSellerOrigin: row.sellerOrigin } : {}),
          ...(costing.suggestedSellPriceCny ? { suggestedSellPriceCny: costing.suggestedSellPriceCny } : {}),
          costingSnapshot: costing,
        };

        const baseData = {
          title: (row.selectedSupplierTitle || row.inputSupplierTitle || row.ozonTitle || `Ozon SKU ${row.ozonSku}`).slice(0, 500),
          sourceUrl: sourceUrl || row.ozonUrl || null,
          sourcePlatform: platform,
          sourceProductId: sourceProductId || null,
          purchasePrice: costing.purchaseCostCny > 0 ? costing.purchaseCostCny : null,
          currency: 'CNY',
          sku: targetSku,
          images: row.ozonImage && /^https?:\/\//i.test(row.ozonImage) ? ([row.ozonImage] as any) : undefined,
          metadata: nextMeta as any,
        };

        if (existing) {
          await db.supplyGoods.update({ where: { id: existing.id }, data: baseData });
          updatedIds.push(existing.id);
        } else {
          const created = await db.supplyGoods.create({
            data: { ...baseData, status: 'collected', user: { connect: { id: userId } } },
            select: { id: true },
          });
          createdIds.push(created.id);
        }

        importedItemIds.push(row.id);
        if (platform === 'ozon') ozonPlatformCount += 1;
        else domesticPlatformCount += 1;
      }

      if (importedItemIds.length > 0) {
        await db.costingBatchItem.updateMany({
          where: { id: { in: importedItemIds }, userId },
          data: { reviewStatus: 'IMPORTED' },
        });
      }
    };

    if (typeof prisma.$transaction === 'function') {
      await prisma.$transaction(async (tx: any) => {
        if (typeof tx.$queryRaw === 'function') {
          await tx.$queryRaw`SELECT id FROM "users" WHERE id = ${userId} FOR UPDATE`;
        }
        const txDb = tx?.supplyGoods ? tx : prisma;
        await runImport(txDb);
      });
    } else {
      await runImport(prisma);
    }

    const updatedBatch = await refreshCostingBatchStats(batch.id);
    const importedCount = createdIds.length + updatedIds.length;
    if (importedCount === 0 && skippedRejected.length > 0) {
      return reply.status(400).send({
        code: 0,
        msg: `所选 ${skippedRejected.length} 件商品均未通过含税核价（淘汰），已拦截导入`,
        data: { importedCount: 0, skippedRejectedCount: skippedRejected.length, skippedRejected, batch: updatedBatch },
      });
    }

    const redirectUrl = domesticPlatformCount > 0 ? '/collect/source' : '/collect';
    return reply.send({
      code: 1,
      msg: skippedRejected.length > 0
        ? `已导入 ${importedCount} 件商品至待上架库，拦截 ${skippedRejected.length} 件淘汰商品`
        : `已导入 ${importedCount} 件商品至待上架库`,
      data: {
        importedCount,
        createdIds,
        updatedIds,
        skippedRejectedCount: skippedRejected.length,
        domesticPlatformCount,
        ozonPlatformCount,
        redirectUrl,
        batch: updatedBatch,
      },
    });
  });

  // DELETE /api/source-candidates/batches/:batchId — 删除历史核价批次
  app.delete('/batches/:batchId', async (request, reply) => {
    const { userId } = (request as any).user;
    const { batchId } = request.params as { batchId: string };
    const existing = await prisma.costingBatch.findFirst({ where: { id: batchId, userId }, select: { id: true } });
    if (!existing) return reply.status(404).send({ code: 0, msg: '核价批次不存在' });

    await prisma.costingBatch.delete({ where: { id: existing.id } });
    return reply.send({ code: 1, msg: '已删除核价批次' });
  });

  // GET /api/source-candidates/mappings — 查询 L0 自有人工确认 Ozon↔货源映射库
  app.get('/mappings', async (request) => {
    const { userId } = (request as any).user;
    const query = (request.query || {}) as Record<string, string | undefined>;
    const limit = Math.min(200, Math.max(1, Number(query.limit) || 50));
    const q = String(query.search || '').trim();
    const where: Record<string, unknown> = { userId };
    if (q) {
      where.OR = [
        { ozonSku: { contains: q, mode: 'insensitive' } },
        { ozonTitle: { contains: q, mode: 'insensitive' } },
        { sourceTitle: { contains: q, mode: 'insensitive' } },
      ];
    }
    const [total, mappings] = await Promise.all([
      prisma.verifiedSourceMapping.count({ where: where as any }),
      prisma.verifiedSourceMapping.findMany({
        where: where as any,
        orderBy: { updatedAt: 'desc' },
        take: limit,
      }),
    ]);
    return { code: 1, msg: 'ok', data: { total, mappings } };
  });
}
