import type { FastifyInstance } from 'fastify';
import { Prisma } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { authenticate } from '../lib/auth.js';
import { prisma } from '../lib/prisma.js';
import { transferSourceProductImages } from '../services/source-image-transfer.js';
import {
  queryPluggableCloudImageSearch,
  readCachedSourceImageSearch,
  resolveCloudImageSearchAvailability,
  writeCachedSourceImageSearch,
} from '../services/source-image-search.js';
import {
  computePreSearchPurchaseBudget,
  computeUnifiedOzonCosting,
  DEFAULT_UNIFIED_COSTING_CONFIG,
  type UnifiedCostingResult,
} from 'shared/ozon-costing-engine';
import { inferOzonSourceSellerOrigin } from 'shared/ozon-seller-origin';
import { registerCostingBatchRoutes } from './costing-batches.js';

type JsonRecord = Record<string, any>;

const syncSchema = z.object({
  ozon: z.record(z.any()).optional(),
  ozonProduct: z.record(z.any()).optional(),
  sourceProduct: z.record(z.any()).optional(),
  source: z.record(z.any()).optional(),
  product: z.record(z.any()).optional(),
  quote: z.record(z.any()).optional(),
  costCny: z.any().optional(),
  status: z.string().optional(),
  key: z.string().optional(),
});

const batchCostingConfigSchema = z.object({
  vatPct: z.coerce.number().min(0).max(50).optional(),
  targetMarginPct: z.coerce.number().min(0).max(80).optional(),
  maxMarginPct: z.coerce.number().min(10).max(95).optional(),
  commissionPct: z.coerce.number().min(0).max(60).optional(),
  domesticFeeCny: z.coerce.number().min(0).max(500).optional(),
  otherRatePct: z.coerce.number().min(0).max(30).optional(),
  cnyToRubRate: z.coerce.number().positive().max(1000).optional(),
  lookupCachedImageQuotes: z.boolean().optional(),
  allowCloudImageSearch: z.boolean().optional(),
  enablePreSearchPrune: z.boolean().optional(),
  minViablePurchaseCostCny: z.coerce.number().min(0).max(500).optional(),
});

const batchCostingItemSchema = z.object({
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
  supplierQuotePricesCny: z.array(z.coerce.number().positive()).max(30).optional(),
  sourceUrl: z.string().max(1000).optional(),
  sourcePlatform: z.string().max(32).optional(),
  supplierTitle: z.string().max(500).optional(),
  salesSchema: z.string().max(64).optional(),
});

const batchCostingSchema = z.object({
  config: batchCostingConfigSchema.optional(),
  items: z.array(batchCostingItemSchema).min(1).max(500),
});

const batchImportToCollectSchema = z.object({
  config: batchCostingConfigSchema.optional(),
  allowRejected: z.boolean().optional(),
  items: z.array(batchCostingItemSchema.refine(
    (item) => Boolean(
      String(item.ozonSku || '').trim()
      || String(item.ozonUrl || '').trim()
      || String(item.sourceUrl || '').trim()
      || String(item.ozonTitle || '').trim(),
    ),
    '每行商品至少需包含 SKU、链接或标题之一',
  )).min(1).max(200),
});

async function resolveLiveCnyToRubRate(explicit?: number): Promise<{ rate: number; source: 'explicit' | 'db' | 'fallback' }> {
  if (explicit && Number.isFinite(explicit) && explicit > 0) {
    return { rate: Math.round(explicit * 10000) / 10000, source: 'explicit' };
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

function toText(value: unknown): string {
  return value == null ? '' : String(value);
}

function normalizeUrl(value: unknown): string {
  let text = toText(value).trim();
  if (!text) return '';
  if (text.startsWith('//')) text = 'https:' + text;
  return text.split('#')[0]!.replace(/\/+$/, '');
}

function parseMoney(value: unknown): number {
  if (typeof value === 'number' && Number.isFinite(value)) return Math.round(value * 100) / 100;
  const text = toText(value).replace(/[\u00a0\u202f\s']/g, '');
  const match = text.match(/[-+]?\d[\d.,]*/);
  if (!match) return 0;
  let cleaned = match[0]!;
  const comma = cleaned.lastIndexOf(',');
  const dot = cleaned.lastIndexOf('.');
  if (comma >= 0 && dot >= 0) {
    cleaned = comma > dot ? cleaned.replace(/\./g, '').replace(',', '.') : cleaned.replace(/,/g, '');
  } else if (comma >= 0) {
    const decimals = cleaned.length - comma - 1;
    cleaned = decimals > 0 && decimals <= 2 ? cleaned.replace(',', '.') : cleaned.replace(/,/g, '');
  } else if (dot >= 0) {
    const decimals = cleaned.length - dot - 1;
    if (!(decimals > 0 && decimals <= 2)) cleaned = cleaned.replace(/\./g, '');
  }
  const number = Number(cleaned);
  return Number.isFinite(number) ? Math.round(number * 100) / 100 : 0;
}

function optionalMoney(value: unknown): number | null {
  const amount = parseMoney(value);
  return amount || value === 0 || value === '0' ? amount : null;
}

function uniqueUrls(value: unknown): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const append = (entry: unknown) => {
    if (Array.isArray(entry)) {
      entry.forEach(append);
      return;
    }
    const url = normalizeUrl(entry);
    if (!/^https?:\/\//i.test(url) || seen.has(url)) return;
    seen.add(url);
    out.push(url);
  };
  append(value);
  return out.slice(0, 100);
}

function normalizeCurrency(value: unknown, fallback: string): string {
  const text = toText(value || fallback).trim().toUpperCase();
  if (['RMB', '￥', '¥', '元', '人民币'].includes(text)) return 'CNY';
  if (['RUR', 'РУБ', '₽', '卢布'].includes(text)) return 'RUB';
  return text || fallback;
}

function parseOzonProductId(value: unknown): string {
  const text = toText(value).trim();
  if (/^[0-9]{6,}$/.test(text)) return text;
  const path = text.split(/[?#]/)[0] || '';
  const match = path.match(/(?:-|\/)([0-9]{6,})\/?$/i);
  return match ? match[1]! : '';
}

function normalizeOzonProduct(input: unknown) {
  const product = input && typeof input === 'object' ? input as JsonRecord : {};
  const price = product.price && typeof product.price === 'object' ? product.price as JsonRecord : {};
  const url = normalizeUrl(product.url || product.sourceUrl || product.tabUrl);
  const productId = toText(product.productId || product.sku || parseOzonProductId(url)).trim();
  const costingInputPriceCny = optionalMoney(product.costingInputPriceCny ?? product.priceRMB ?? product.priceCny ?? product.pagePriceCny);
  const priceValue = costingInputPriceCny ?? parseMoney(product.pagePriceValue ?? product.currentPriceValue ?? price.value ?? product.price);
  const currency = costingInputPriceCny != null ? 'CNY' : normalizeCurrency(product.pagePriceCurrency || price.currency || product.currency, 'RUB');
  return {
    productId,
    url,
    title: toText(product.title || product.sourceTitleRaw || product.name).trim(),
    priceValue,
    currency,
    raw: product,
  };
}

function normalizePlatform(input: unknown): string {
  const text = toText(input).trim().toLowerCase();
  if (text === 'pdd' || text.includes('pinduoduo') || text.includes('yangkeduo') || text.includes('拼多多')) return 'pinduoduo';
  if (text.includes('1688')) return '1688';
  if (text.includes('taobao') || text.includes('淘宝')) return 'taobao';
  if (text.includes('tmall') || text.includes('天猫')) return 'tmall';
  return text || 'source';
}

function inferSourceProductId(product: JsonRecord, url: string): string {
  const explicit = toText(product.sourceProductId || product.productId || product.goodsId || product.offerId || product.itemId).trim();
  if (explicit) return explicit;
  const match = url.match(/[?&](?:goods_id|id|itemId|item_id|offerId|offer_id)=(\d+)/i)
    || url.match(/\/(?:offer|goods|item)\/?(\d+)/i)
    || url.match(/\/(\d+)\.html/i);
  return match ? match[1]! : '';
}

function inferSelectedSku(product: JsonRecord): JsonRecord {
  const selected = product.selectedSku && typeof product.selectedSku === 'object' ? product.selectedSku as JsonRecord : {};
  const skuItems = Array.isArray(product.skuItems) ? product.skuItems as JsonRecord[] : [];
  return Object.keys(selected).length ? selected : (skuItems[0] || {});
}

function inferSourceSku(product: JsonRecord): string {
  const selected = inferSelectedSku(product);
  return toText(
    selected.skuId
    || selected.sku
    || selected.id
    || selected.name
    || selected.specText
    || product.sourceSku
    || product.sku
    || product.skuId
    || product.selectedSkuId,
  ).trim();
}

function inferSkuAttributes(product: JsonRecord): JsonRecord {
  const selected = inferSelectedSku(product);
  if (selected.attrs && typeof selected.attrs === 'object' && !Array.isArray(selected.attrs)) return { ...selected.attrs };
  const selectedText = toText(selected.name || selected.specText || selected.spec).trim();
  if (selectedText) return { spec: selectedText };
  const attrs = product.selectedSkuAttributes || product.skuAttributes;
  if (attrs && typeof attrs === 'object' && !Array.isArray(attrs)) return { ...(attrs as JsonRecord) };
  return {};
}

function normalizeSourceProduct(input: unknown) {
  const product = input && typeof input === 'object' ? input as JsonRecord : {};
  const url = normalizeUrl(product.sourceUrl || product.url || product.tabUrl);
  const host = (() => {
    try { return new URL(url).hostname; } catch { return ''; }
  })();
  const platform = normalizePlatform(product.sourcePlatform || product.platform || product.sourceHost || host);
  const selectedSku = inferSelectedSku(product);
  const productId = inferSourceProductId(product, url);
  const sku = inferSourceSku(product);
  const selectedPrice = selectedSku.price ?? selectedSku.priceCny;
  const unitPriceCny = parseMoney(product.priceCny ?? product.unitPriceCny ?? selectedPrice ?? product.price ?? product.priceText);
  const shippingCny = optionalMoney(product.shippingCny ?? product.freightCny ?? product.shippingFee ?? product.freightFee) ?? 0;
  const explicitTotal = optionalMoney(product.totalCostCny ?? product.purchaseCostCny ?? product.landedCostCny);
  const totalCostCny = explicitTotal ?? Math.round((unitPriceCny + shippingCny) * 100) / 100;
  const skuItems = Array.isArray(product.skuItems) ? product.skuItems.slice(0, 100) : [];
  return {
    platform,
    productId,
    sku,
    skuAttributes: inferSkuAttributes(product),
    selectedSku,
    url,
    title: toText(product.title || product.sourceTitleRaw || product.publishTitle || product.name).trim(),
    shopName: toText(product.shopName || product.supplier || product.shop).trim(),
    unitPriceCny,
    shippingCny,
    totalCostCny,
    priceText: toText(product.priceText || selectedSku.priceText || (unitPriceCny ? `¥${unitPriceCny}` : '')).trim(),
    priceSourceType: toText(product.priceSourceType).trim(),
    currency: normalizeCurrency(product.currency || product.priceCurrency, 'CNY'),
    images: uniqueUrls(product.images || product.imageUrls || product.image || product.mainImage),
    skuItems,
    grossWeightGrams: Number(product.grossWeightGrams || product.weightG) || null,
    lengthMm: Number(product.lengthMm) || null,
    widthMm: Number(product.widthMm) || null,
    heightMm: Number(product.heightMm) || null,
    raw: product,
  };
}

function normalizeQuote(input: unknown, source: ReturnType<typeof normalizeSourceProduct>) {
  const quote = input && typeof input === 'object' ? input as JsonRecord : {};
  const result = quote.result && typeof quote.result === 'object' ? quote.result as JsonRecord : {};
  return {
    status: toText(quote.status || 'selected_for_costing').trim() || 'selected_for_costing',
    costCny: parseMoney(quote.costCny ?? source.totalCostCny ?? source.unitPriceCny),
    profitCny: optionalMoney(quote.profitCny ?? result.profitCny ?? result.profit),
    marginPct: optionalMoney(quote.marginPct ?? result.marginPct),
    payload: quote,
  };
}

function buildCandidateKey(ozon: ReturnType<typeof normalizeOzonProduct>, source: ReturnType<typeof normalizeSourceProduct>, explicit?: unknown): string {
  const provided = toText(explicit).trim();
  if (provided) return provided;
  const ozonPart = ozon.productId || (ozon.url ? `url:${encodeURIComponent(ozon.url)}` : 'unknown-ozon');
  const sourcePart = source.productId || (source.url ? `url:${encodeURIComponent(source.url)}` : 'manual-source');
  return [ozonPart, source.platform || 'source', sourcePart, source.sku || 'default'].join('|');
}

export function normalizeSourceCandidateSyncPayload(input: unknown) {
  const payload = input && typeof input === 'object' ? input as JsonRecord : {};
  const quotePayload = payload.quote && typeof payload.quote === 'object' ? payload.quote as JsonRecord : {};
  const ozon = normalizeOzonProduct(payload.ozon || payload.ozonProduct || quotePayload.ozon);
  const source = normalizeSourceProduct(payload.sourceProduct || payload.source || payload.product || quotePayload.source);
  const quote = normalizeQuote({ ...quotePayload, costCny: payload.costCny ?? quotePayload.costCny, status: payload.status ?? quotePayload.status }, source);
  const key = buildCandidateKey(ozon, source, payload.key || quotePayload.key);
  return {
    ozon,
    source,
    quote,
    candidate: {
      key,
      metadata: {
        selectedSku: source.selectedSku,
        skuAttributes: source.skuAttributes,
        skuItems: source.skuItems,
        rawSourceProduct: source.raw,
        rawOzonProduct: ozon.raw,
      },
    },
  };
}

function csvEscape(value: unknown): string {
  const text = value instanceof Date ? value.toISOString() : toText(value);
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function exportSourceQuotesCsv(rowsInput: unknown[]): string {
  const rows = Array.isArray(rowsInput) ? rowsInput as JsonRecord[] : [];
  const header = [
    'ozonSku',
    'ozonUrl',
    'ozonTitle',
    'ozonCostingInputPriceCny',
    'sourcePlatform',
    'sourceProductId',
    'sourceSku',
    'sourceUrl',
    'sourceTitle',
    'purchaseCostCny',
    'sourceUnitPrice',
    'sourceShippingCny',
    'status',
    'createdAt',
    'updatedAt',
  ];
  return [
    header.join(','),
    ...rows.map((row) => [
      row.ozonProductId ?? row.ozon_product_id,
      row.ozonUrl ?? row.ozon_url,
      row.ozonTitle ?? row.ozon_title,
      row.ozonPrice ?? row.ozon_price,
      row.sourcePlatform ?? row.source_platform,
      row.sourceProductId ?? row.source_product_id,
      row.sourceSku ?? row.source_sku,
      row.sourceUrl ?? row.source_url,
      row.sourceTitle ?? row.source_title,
      row.costCny ?? row.cost_cny,
      row.sourceUnitPrice ?? row.source_unit_price,
      row.sourceShippingCny ?? row.source_shipping_cny,
      row.status,
      row.createdAt ?? row.created_at,
      row.updatedAt ?? row.updated_at,
    ].map(csvEscape).join(',')),
  ].join('\n');
}

function jsonb(value: unknown) {
  return Prisma.sql`CAST(${JSON.stringify(value ?? {})} AS jsonb)`;
}

async function upsertSupplyGoods(userId: string, source: ReturnType<typeof normalizeSourceProduct>) {
  let existing: { id: string } | null = null;
  if (source.productId && source.sku) {
    existing = await prisma.supplyGoods.findFirst({
      where: {
        userId,
        sourcePlatform: source.platform,
        sourceProductId: source.productId,
        sku: source.sku,
      },
      select: { id: true },
    });
  }
  if (!existing) {
    const lookupOr: Record<string, unknown>[] = [];
    if (!source.sku && source.productId) lookupOr.push({ sourceProductId: source.productId });
    if (!source.productId && source.sku) lookupOr.push({ sku: source.sku });
    if (!source.productId && !source.sku && source.url) lookupOr.push({ sourceUrl: source.url });
    existing = lookupOr.length
      ? await prisma.supplyGoods.findFirst({
          where: {
            userId,
            sourcePlatform: source.platform,
            OR: lookupOr as any,
          },
          select: { id: true },
        })
      : null;
  }
  const imageTransfer = await transferSourceProductImages({ images: source.images, sourcePlatform: source.platform, userId });
  const metadata: Record<string, unknown> = {
    sourceCandidateSynced: true,
    selectedSku: source.selectedSku,
    skuAttributes: source.skuAttributes,
    skuItems: source.skuItems,
    shippingCny: source.shippingCny,
    totalCostCny: source.totalCostCny,
    priceSourceType: source.priceSourceType,
    grossWeightGrams: source.grossWeightGrams,
    lengthMm: source.lengthMm,
    widthMm: source.widthMm,
    heightMm: source.heightMm,
    rawSourceProduct: source.raw,
  };
  if (imageTransfer.diagnostic) metadata.sourceImageTransfer = imageTransfer.diagnostic;
  const data = {
    title: source.title || '未命名货源',
    sourceUrl: source.url || null,
    sourcePlatform: source.platform,
    sourceProductId: source.productId || null,
    supplier: source.shopName || null,
    purchasePrice: source.totalCostCny || source.unitPriceCny || null,
    currency: 'CNY',
    originalPrice: source.unitPriceCny || null,
    originalCurrency: source.currency || 'CNY',
    exchangeRateUsed: 1,
    priceNeedsReview: false,
    sku: source.sku || source.productId || null,
    images: imageTransfer.images.length ? imageTransfer.images as any : undefined,
    variants: source.skuItems.length ? source.skuItems as any : undefined,
    metadata: metadata as any,
    status: 'collected',
  };
  if (existing) {
    return prisma.supplyGoods.update({
      where: { id: existing.id },
      data,
      select: { id: true },
    });
  }
  return prisma.supplyGoods.create({
    data: {
      ...data,
      user: { connect: { id: userId } },
    },
    select: { id: true },
  });
}

export async function sourceCandidateRoutes(app: FastifyInstance) {
  app.addHook('preHandler', authenticate);

  app.post('/sync', { bodyLimit: 10 * 1024 * 1024 }, async (request, reply) => {
    const { userId } = (request as any).user;
    const parsed = syncSchema.safeParse(request.body);
    if (!parsed.success) return reply.status(400).send({ code: 0, msg: parsed.error.issues[0]?.message || '参数错误' });
    const normalized = normalizeSourceCandidateSyncPayload(parsed.data);
    if (!normalized.ozon.productId && !normalized.ozon.url) return reply.status(400).send({ code: 0, msg: '缺少 Ozon 商品信息' });
    if (!normalized.source.productId && !normalized.source.url) return reply.status(400).send({ code: 0, msg: '缺少货源商品信息' });

    const supplyGoods = await upsertSupplyGoods(userId, normalized.source);
    const candidateId = randomUUID();
    const quoteId = randomUUID();
    const metadata = normalized.candidate.metadata;

    // 服务端权威重算核价（防客户端篡改利润值，并统一 22% VAT 含税倒算与多件装风控口径）
    const { rate: cnyToRubRate } = await resolveLiveCnyToRubRate();
    const rawOzon = normalized.ozon.raw || {};
    const rawQuote = normalized.quote.payload || {};
    const ozonWeightG = parseMoney(rawOzon.weightGrams ?? rawOzon.grossWeightGrams ?? rawOzon.weightG ?? normalized.source.grossWeightGrams);
    const ozonPriceVal = normalized.ozon.priceValue || 0;
    const ozonIsCny = normalized.ozon.currency === 'CNY';
    const rawVat = rawQuote.vatPct != null ? Number(rawQuote.vatPct) : DEFAULT_UNIFIED_COSTING_CONFIG.vatPct;
    const rawComm = rawQuote.commissionPct != null ? Number(rawQuote.commissionPct) : DEFAULT_UNIFIED_COSTING_CONFIG.commissionPct;
    const serverCosting: UnifiedCostingResult | null = ozonPriceVal > 0 && normalized.quote.costCny > 0
      ? computeUnifiedOzonCosting({
          ozonPriceCny: ozonIsCny ? ozonPriceVal : null,
          ozonPriceRub: ozonIsCny ? null : ozonPriceVal,
          cnyToRubRate,
          purchaseCostCny: normalized.quote.costCny,
          weightGrams: ozonWeightG > 0 ? ozonWeightG : null,
          lengthMm: normalized.source.lengthMm || null,
          widthMm: normalized.source.widthMm || null,
          heightMm: normalized.source.heightMm || null,
          commissionPct: Number.isFinite(rawComm) ? rawComm : DEFAULT_UNIFIED_COSTING_CONFIG.commissionPct,
          vatPct: Number.isFinite(rawVat) ? rawVat : DEFAULT_UNIFIED_COSTING_CONFIG.vatPct,
          ozonTitle: normalized.ozon.title,
          supplierTitle: normalized.source.title,
        })
      : null;

    const authoritativeProfitCny = serverCosting ? serverCosting.profitAfterVatCny : normalized.quote.profitCny;
    const authoritativeMarginPct = serverCosting ? serverCosting.marginAfterVatPct : normalized.quote.marginPct;

    const quotePayload = {
      ...normalized.quote.payload,
      serverCosting,
      serverCostingVerified: Boolean(serverCosting),
      normalized: {
        ozon: normalized.ozon,
        source: normalized.source,
        quote: {
          ...normalized.quote,
          profitCny: authoritativeProfitCny,
          marginPct: authoritativeMarginPct,
        },
      },
    };

    await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`
        INSERT INTO "source_candidates" (
          "id", "user_id", "key", "ozon_product_id", "ozon_url", "ozon_title", "ozon_price", "ozon_currency",
          "supply_goods_id", "source_platform", "source_product_id", "source_sku", "source_url", "source_title",
          "source_shop_name", "source_price", "source_shipping", "source_total_cost", "metadata", "created_at", "updated_at"
        ) VALUES (
          ${candidateId}, ${userId}, ${normalized.candidate.key}, ${normalized.ozon.productId || null}, ${normalized.ozon.url || null},
          ${normalized.ozon.title || null}, ${normalized.ozon.priceValue || null}, ${normalized.ozon.currency},
          ${supplyGoods.id}, ${normalized.source.platform}, ${normalized.source.productId || null}, ${normalized.source.sku || null},
          ${normalized.source.url || null}, ${normalized.source.title || null}, ${normalized.source.shopName || null},
          ${normalized.source.unitPriceCny || null}, ${normalized.source.shippingCny}, ${normalized.source.totalCostCny || null},
          ${jsonb(metadata)}, NOW(), NOW()
        )
        ON CONFLICT ("user_id", "key") DO UPDATE SET
          "ozon_product_id" = EXCLUDED."ozon_product_id",
          "ozon_url" = EXCLUDED."ozon_url",
          "ozon_title" = EXCLUDED."ozon_title",
          "ozon_price" = EXCLUDED."ozon_price",
          "ozon_currency" = EXCLUDED."ozon_currency",
          "supply_goods_id" = EXCLUDED."supply_goods_id",
          "source_platform" = EXCLUDED."source_platform",
          "source_product_id" = EXCLUDED."source_product_id",
          "source_sku" = EXCLUDED."source_sku",
          "source_url" = EXCLUDED."source_url",
          "source_title" = EXCLUDED."source_title",
          "source_shop_name" = EXCLUDED."source_shop_name",
          "source_price" = EXCLUDED."source_price",
          "source_shipping" = EXCLUDED."source_shipping",
          "source_total_cost" = EXCLUDED."source_total_cost",
          "metadata" = EXCLUDED."metadata",
          "updated_at" = NOW()
      `;
      const candidateRows = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "source_candidates" WHERE "user_id" = ${userId} AND "key" = ${normalized.candidate.key} LIMIT 1
      `;
      const persistedCandidateId = candidateRows[0]?.id || candidateId;
      await tx.$executeRaw`
        INSERT INTO "source_quotes" (
          "id", "user_id", "candidate_id", "supply_goods_id", "key", "status",
          "ozon_product_id", "ozon_url", "ozon_title", "ozon_price", "ozon_currency",
          "source_platform", "source_product_id", "source_sku", "source_url", "source_title",
          "cost_cny", "source_unit_price", "source_shipping_cny", "profit_cny", "margin_pct",
          "quote_payload", "created_at", "updated_at"
        ) VALUES (
          ${quoteId}, ${userId}, ${persistedCandidateId}, ${supplyGoods.id}, ${normalized.candidate.key}, ${normalized.quote.status},
          ${normalized.ozon.productId || null}, ${normalized.ozon.url || null}, ${normalized.ozon.title || null},
          ${normalized.ozon.priceValue || null}, ${normalized.ozon.currency},
          ${normalized.source.platform}, ${normalized.source.productId || null}, ${normalized.source.sku || null},
          ${normalized.source.url || null}, ${normalized.source.title || null},
          ${normalized.quote.costCny || null}, ${normalized.source.unitPriceCny || null}, ${normalized.source.shippingCny},
          ${authoritativeProfitCny}, ${authoritativeMarginPct}, ${jsonb(quotePayload)}, NOW(), NOW()
        )
        ON CONFLICT ("user_id", "key") DO UPDATE SET
          "candidate_id" = EXCLUDED."candidate_id",
          "supply_goods_id" = EXCLUDED."supply_goods_id",
          "status" = EXCLUDED."status",
          "ozon_product_id" = EXCLUDED."ozon_product_id",
          "ozon_url" = EXCLUDED."ozon_url",
          "ozon_title" = EXCLUDED."ozon_title",
          "ozon_price" = EXCLUDED."ozon_price",
          "ozon_currency" = EXCLUDED."ozon_currency",
          "source_platform" = EXCLUDED."source_platform",
          "source_product_id" = EXCLUDED."source_product_id",
          "source_sku" = EXCLUDED."source_sku",
          "source_url" = EXCLUDED."source_url",
          "source_title" = EXCLUDED."source_title",
          "cost_cny" = EXCLUDED."cost_cny",
          "source_unit_price" = EXCLUDED."source_unit_price",
          "source_shipping_cny" = EXCLUDED."source_shipping_cny",
          "profit_cny" = EXCLUDED."profit_cny",
          "margin_pct" = EXCLUDED."margin_pct",
          "quote_payload" = EXCLUDED."quote_payload",
          "updated_at" = NOW()
      `;
    });

    return reply.send({
      code: 1,
      msg: '货源候选和核价记录已同步到 ERP',
      data: {
        supplyGoodsId: supplyGoods.id,
        key: normalized.candidate.key,
        costing: serverCosting,
      },
    });
  });

  // POST /api/source-candidates/batch-costing — 批量 Excel/CSV 核价工作台（统一含税引擎 + L1/L2 报价缓存补齐）
  app.post('/batch-costing', { bodyLimit: 10 * 1024 * 1024 }, async (request, reply) => {
    const { userId } = (request as any).user;
    const parsed = batchCostingSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ code: 0, msg: parsed.error.issues[0]?.message || '批量核价参数错误' });
    }

    const cfg = parsed.data.config || {};
    const { rate: cnyToRubRate, source: rateSource } = await resolveLiveCnyToRubRate(cfg.cnyToRubRate);
    const vatPct = cfg.vatPct ?? DEFAULT_UNIFIED_COSTING_CONFIG.vatPct;
    const targetMarginPct = cfg.targetMarginPct ?? DEFAULT_UNIFIED_COSTING_CONFIG.targetMarginPct;
    const maxMarginPct = cfg.maxMarginPct ?? DEFAULT_UNIFIED_COSTING_CONFIG.maxMarginPct;
    const defaultCommissionPct = cfg.commissionPct ?? DEFAULT_UNIFIED_COSTING_CONFIG.commissionPct;
    const domesticFeeCny = cfg.domesticFeeCny ?? DEFAULT_UNIFIED_COSTING_CONFIG.domesticFeeCny;
    const otherRatePct = cfg.otherRatePct ?? DEFAULT_UNIFIED_COSTING_CONFIG.otherRatePct;
    const lookupCache = cfg.lookupCachedImageQuotes !== false;
    const enablePreSearchPrune = cfg.enablePreSearchPrune === true;
    const cloudAvailability = await resolveCloudImageSearchAvailability();
    // 后台总开关（feature_cloud_image_search）未开启时，即使本次勾选 L2 也不调用商用接口
    const allowCloudSearch = cfg.allowCloudImageSearch === true && cloudAvailability.enabled;
    const minViablePurchaseCostCny = cfg.minViablePurchaseCostCny ?? DEFAULT_UNIFIED_COSTING_CONFIG.minViablePurchaseCostCny;

    let recommendCount = 0;
    let reviewCount = 0;
    let rejectCount = 0;
    let prunedCount = 0;
    let cacheLookupErrors = 0;

    // 并发受限（6）评估每一行，避免数百行图搜缓存串行阻塞
    const rows = new Array(parsed.data.items.length);
    let nextIdx = 0;
    const worker = async () => {
      while (nextIdx < parsed.data.items.length) {
        const idx = nextIdx++;
        const item = parsed.data.items[idx]!;
        let purchaseCostCny = item.purchaseCostCny ?? null;
        let quotePrices = Array.isArray(item.supplierQuotePricesCny) ? [...item.supplierQuotePricesCny] : [];
        let sourceUrl = String(item.sourceUrl || '').trim();
        let sourcePlatform = String(item.sourcePlatform || '').trim().toLowerCase();
        let supplierTitle = String(item.supplierTitle || '').trim();
        let quoteSource: 'input' | 'l1_cache' | 'l2_cloud' | 'none' = purchaseCostCny && purchaseCostCny > 0
          ? 'input'
          : quotePrices.length > 0
            ? 'input'
            : 'none';
        let preSearchPruned = false;
        let prunedReason = '';
        let candidates: any[] = [];

        const effectiveCommissionPct = item.commissionPct ?? defaultCommissionPct;
        const budget = computePreSearchPurchaseBudget({
          ozonPriceRub: item.ozonPriceRub ?? null,
          ozonPriceCny: item.ozonPriceCny ?? null,
          cnyToRubRate,
          weightGrams: item.weightGrams ?? null,
          lengthMm: item.lengthMm ?? null,
          widthMm: item.widthMm ?? null,
          heightMm: item.heightMm ?? null,
          commissionPct: effectiveCommissionPct,
          vatPct,
          domesticFeeCny,
          otherRatePct,
          targetMarginPct,
          minViablePurchaseCostCny,
        });

        if (enablePreSearchPrune && !(purchaseCostCny && purchaseCostCny > 0) && !quotePrices.length && budget.shouldPrune) {
          preSearchPruned = true;
          prunedReason = budget.pruneReason;
          prunedCount += 1;
        } else if (!(purchaseCostCny && purchaseCostCny > 0) && !quotePrices.length && lookupCache && item.ozonImage && /^https?:\/\//i.test(item.ozonImage)) {
          let matchedOffers: any[] = [];
          try {
            const cached = await readCachedSourceImageSearch('1688', item.ozonImage);
            if (cached.hit && cached.items.length > 0) {
              matchedOffers = cached.items;
              quoteSource = 'l1_cache';
            } else if (allowCloudSearch) {
              const cloud = await queryPluggableCloudImageSearch({ platform: '1688', imageUrl: item.ozonImage });
              if (cloud.ok && cloud.items.length > 0) {
                matchedOffers = cloud.items;
                quoteSource = 'l2_cloud';
                await writeCachedSourceImageSearch({
                  userId,
                  platform: '1688',
                  imageUrl: item.ozonImage,
                  provider: 'cloud_api',
                  items: cloud.items,
                }).catch(() => {});
              }
            }
          } catch {
            cacheLookupErrors += 1;
          }
          if (matchedOffers.length > 0) {
            candidates = matchedOffers.slice(0, 12);
            quotePrices = matchedOffers
              .map((o: any) => Number(o.priceCny))
              .filter((n: number) => Number.isFinite(n) && n > 0)
              .slice(0, 12);
            const first = matchedOffers[0];
            if (first) {
              if (!sourceUrl && first.detailUrl) sourceUrl = String(first.detailUrl);
              if (!sourcePlatform) sourcePlatform = '1688';
              if (!supplierTitle && first.title) supplierTitle = String(first.title);
            }
          }
        }

        const rawCosting = computeUnifiedOzonCosting({
          ozonPriceRub: item.ozonPriceRub ?? null,
          ozonPriceCny: item.ozonPriceCny ?? null,
          cnyToRubRate,
          purchaseCostCny,
          supplierQuotePricesCny: quotePrices,
          weightGrams: item.weightGrams ?? null,
          lengthMm: item.lengthMm ?? null,
          widthMm: item.widthMm ?? null,
          heightMm: item.heightMm ?? null,
          commissionPct: effectiveCommissionPct,
          vatPct,
          domesticFeeCny,
          otherRatePct,
          targetMarginPct,
          maxMarginPct,
          ozonTitle: item.ozonTitle ?? null,
          supplierTitle: supplierTitle || null,
        });
        const costing = preSearchPruned
          ? {
              ...rawCosting,
              verdict: 'REJECT' as const,
              verdictLabel: '搜前剪枝淘汰',
              allowListing: false,
              riskFlags: Array.from(new Set([...rawCosting.riskFlags, 'pre_search_pruned'])),
              reason: prunedReason,
            }
          : rawCosting;

        if (costing.verdict === 'RECOMMEND') recommendCount += 1;
        else if (costing.verdict === 'REVIEW') reviewCount += 1;
        else rejectCount += 1;

        const sellerOrigin = inferOzonSourceSellerOrigin({
          sourcePlatform: 'ozon',
          salesSchema: item.salesSchema,
        });

        rows[idx] = {
          rowIndex: item.rowIndex ?? idx + 1,
          ozonSku: item.ozonSku || parseOzonProductId(item.ozonUrl),
          ozonUrl: item.ozonUrl || '',
          ozonTitle: item.ozonTitle || '',
          ozonImage: item.ozonImage || '',
          weightGrams: item.weightGrams ?? null,
          lengthMm: item.lengthMm ?? null,
          widthMm: item.widthMm ?? null,
          heightMm: item.heightMm ?? null,
          commissionPct: effectiveCommissionPct,
          supplierQuotePricesCny: quotePrices,
          candidates,
          preSearchPruned,
          prunedReason,
          salesSchema: item.salesSchema || '',
          sellerOrigin,
          sourceUrl,
          sourcePlatform: sourcePlatform || (sourceUrl ? '1688' : ''),
          supplierTitle,
          quoteSource,
          costing,
        };
      }
    };
    const concurrency = Math.min(6, parsed.data.items.length);
    await Promise.all(Array.from({ length: concurrency }, () => worker()));

    return reply.send({
      code: 1,
      msg: cacheLookupErrors > 0
        ? `已完成 ${rows.length} 件商品批量核价（${cacheLookupErrors} 条图搜缓存查询异常已跳过）`
        : `已完成 ${rows.length} 件商品批量核价`,
      data: {
        config: {
          cnyToRubRate,
          rateSource,
          vatPct,
          targetMarginPct,
          maxMarginPct,
          commissionPct: defaultCommissionPct,
          domesticFeeCny,
          otherRatePct,
          enablePreSearchPrune,
          minViablePurchaseCostCny,
          cloudImageSearchConfigured: cloudAvailability.enabled,
        },
        summary: {
          totalCount: rows.length,
          recommendCount,
          reviewCount,
          rejectCount,
          prunedCount,
          cacheLookupErrors,
        },
        rows,
      },
    });
  });

  // POST /api/source-candidates/batch-import-to-collect — 将通过批量核价的商品带货源与定价信息一键导入待上架库 (SupplyGoods)
  app.post('/batch-import-to-collect', { bodyLimit: 10 * 1024 * 1024 }, async (request, reply) => {
    const { userId } = (request as any).user;
    const parsed = batchImportToCollectSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ code: 0, msg: parsed.error.issues[0]?.message || '导入参数错误' });
    }

    const cfg = parsed.data.config || {};
    const allowRejected = parsed.data.allowRejected === true;
    const { rate: cnyToRubRate } = await resolveLiveCnyToRubRate(cfg.cnyToRubRate);
    const createdIds: string[] = [];
    const updatedIds: string[] = [];
    const skippedRejected: Array<{ ozonSku: string; reason: string }> = [];
    let domesticPlatformCount = 0;
    let ozonPlatformCount = 0;

    // 事务内串行按精确业务键落库，避免同 1688 链接下两个不同 Ozon SKU 互相覆盖或重置已上架状态
    const runImport = async (db: typeof prisma) => {
      for (const item of parsed.data.items) {
        const ozonSku = String(item.ozonSku || parseOzonProductId(item.ozonUrl) || '').trim();
        const sourceUrl = String(item.sourceUrl || '').trim();
        const platform = String(item.sourcePlatform || '').trim().toLowerCase()
          || (/1688\.com/i.test(sourceUrl) ? '1688'
            : /pinduoduo|yangkeduo/i.test(sourceUrl) ? 'pinduoduo'
              : /taobao|tmall/i.test(sourceUrl) ? 'taobao'
                : 'ozon');
        const sourceProductId = parseSourceProductIdFromUrl(sourceUrl, platform) || ozonSku;
        const costing = computeUnifiedOzonCosting({
          ozonPriceRub: item.ozonPriceRub ?? null,
          ozonPriceCny: item.ozonPriceCny ?? null,
          cnyToRubRate,
          purchaseCostCny: item.purchaseCostCny ?? null,
          supplierQuotePricesCny: item.supplierQuotePricesCny,
          weightGrams: item.weightGrams ?? null,
          lengthMm: item.lengthMm ?? null,
          widthMm: item.widthMm ?? null,
          heightMm: item.heightMm ?? null,
          commissionPct: item.commissionPct ?? cfg.commissionPct ?? DEFAULT_UNIFIED_COSTING_CONFIG.commissionPct,
          vatPct: cfg.vatPct ?? DEFAULT_UNIFIED_COSTING_CONFIG.vatPct,
          domesticFeeCny: cfg.domesticFeeCny ?? DEFAULT_UNIFIED_COSTING_CONFIG.domesticFeeCny,
          otherRatePct: cfg.otherRatePct ?? DEFAULT_UNIFIED_COSTING_CONFIG.otherRatePct,
          targetMarginPct: cfg.targetMarginPct ?? DEFAULT_UNIFIED_COSTING_CONFIG.targetMarginPct,
          maxMarginPct: cfg.maxMarginPct ?? DEFAULT_UNIFIED_COSTING_CONFIG.maxMarginPct,
          ozonTitle: item.ozonTitle ?? null,
          supplierTitle: item.supplierTitle ?? null,
        });

        if (!allowRejected && costing.verdict === 'REJECT') {
          skippedRejected.push({ ozonSku: ozonSku || item.ozonTitle || 'unknown', reason: costing.reason });
          continue;
        }

        const sellerOrigin = inferOzonSourceSellerOrigin({
          sourcePlatform: 'ozon',
          salesSchema: item.salesSchema,
        });

        // 优先按精确 SKU 去重（同一 1688 链接对应不同 Ozon SKU 各自保留独立记录）
        const targetSku = ozonSku || sourceProductId || null;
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
          ...(ozonSku ? { ozonReferenceSku: ozonSku } : {}),
          ...(item.ozonUrl ? { ozonReferenceUrl: item.ozonUrl } : {}),
          ...(item.weightGrams ? { weightG: Math.round(item.weightGrams) } : {}),
          ...(item.lengthMm ? { lengthMm: Math.round(item.lengthMm) } : {}),
          ...(item.widthMm ? { widthMm: Math.round(item.widthMm) } : {}),
          ...(item.heightMm ? { heightMm: Math.round(item.heightMm) } : {}),
          ...(item.salesSchema ? { salesSchema: item.salesSchema } : {}),
          ...(sellerOrigin !== 'unknown' ? { sourceSellerOrigin: sellerOrigin } : {}),
          ...(costing.suggestedSellPriceCny ? { suggestedSellPriceCny: costing.suggestedSellPriceCny } : {}),
          costingSnapshot: costing,
        };

        const baseData = {
          title: (item.supplierTitle || item.ozonTitle || (ozonSku ? `Ozon SKU ${ozonSku}` : '批量核价导入商品')).slice(0, 500),
          sourceUrl: sourceUrl || item.ozonUrl || null,
          sourcePlatform: platform,
          sourceProductId: sourceProductId || null,
          purchasePrice: costing.purchaseCostCny > 0 ? costing.purchaseCostCny : null,
          currency: 'CNY',
          sku: targetSku,
          images: item.ozonImage && /^https?:\/\//i.test(item.ozonImage) ? ([item.ozonImage] as any) : undefined,
          metadata: nextMeta as any,
        };

        if (existing) {
          // 保留原有非 collected 状态（如已上架 listed），绝不误重置
          await db.supplyGoods.update({ where: { id: existing.id }, data: baseData });
          updatedIds.push(existing.id);
        } else {
          const created = await db.supplyGoods.create({
            data: { ...baseData, status: 'collected', user: { connect: { id: userId } } },
            select: { id: true },
          });
          createdIds.push(created.id);
        }

        if (platform === 'ozon') ozonPlatformCount += 1;
        else domesticPlatformCount += 1;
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

    const importedCount = createdIds.length + updatedIds.length;
    if (importedCount === 0 && skippedRejected.length > 0) {
      return reply.status(400).send({
        code: 0,
        msg: `所选 ${skippedRejected.length} 件商品均未通过含税核价（淘汰），已拦截导入`,
        data: { importedCount: 0, skippedRejectedCount: skippedRejected.length, skippedRejected },
      });
    }

    // 国内货源在 /collect/source 展示，纯 Ozon 源在 /collect 展示
    const redirectUrl = domesticPlatformCount > 0 ? '/collect/source' : '/collect';
    return reply.send({
      code: 1,
      msg: skippedRejected.length > 0
        ? `已导入 ${importedCount} 件通过核价的商品，已拦截 ${skippedRejected.length} 件淘汰商品`
        : `已导入 ${importedCount} 件通过核价的商品至待上架库`,
      data: {
        importedCount,
        createdIds,
        updatedIds,
        skippedRejectedCount: skippedRejected.length,
        domesticPlatformCount,
        ozonPlatformCount,
        redirectUrl,
      },
    });
  });

  app.get('/quotes/export', async (request) => {
    const { userId } = (request as any).user;
    const rows = await prisma.$queryRaw<JsonRecord[]>`
      SELECT
        "ozon_product_id", "ozon_url", "ozon_title", "ozon_price",
        "source_platform", "source_product_id", "source_sku", "source_url", "source_title",
        "cost_cny", "source_unit_price", "source_shipping_cny", "status", "created_at", "updated_at"
      FROM "source_quotes"
      WHERE "user_id" = ${userId}
      ORDER BY "updated_at" DESC
      LIMIT 500
    `;
    return {
      code: 1,
      msg: 'ok',
      data: {
        filename: 'ss-erp-source-quotes.csv',
        mimeType: 'text/csv;charset=utf-8',
        count: rows.length,
        content: exportSourceQuotesCsv(rows),
      },
    };
  });

  // 注册 M63 持久化核价批次中心 & 候选人工快审 & L0 映射库路由
  await registerCostingBatchRoutes(app);
}
