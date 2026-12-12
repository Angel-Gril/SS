import type { FastifyReply } from 'fastify';
import { Prisma } from '@prisma/client';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { prisma } from '../../lib/prisma.js';
import {
  BROWSER_ONE_CLICK_MAX_ITEMS,
  parseBrowserOneClickReviewHandoff,
} from '../../services/browser-one-click-review-handoff.js';

export const BROWSER_ONE_CLICK_STAGE_STALE_MS = 15 * 60 * 1000;

export const browserOneClickJobSchema = z.object({
  shopId: z.string().min(1),
  clientRequestId: z.string().trim().min(16).max(200).regex(/^[A-Za-z0-9_-]+$/u).optional(),
  entry: z.string().trim().optional(),
  mode: z.string().trim().optional(),
  sourceSkus: z.array(z.union([z.string(), z.number()])).max(BROWSER_ONE_CLICK_MAX_ITEMS).optional(),
  productUrls: z.array(z.string().trim()).max(BROWSER_ONE_CLICK_MAX_ITEMS).optional(),
  rows: z.array(z.record(z.any())).max(BROWSER_ONE_CLICK_MAX_ITEMS).optional(),
  itemCount: z.coerce.number().int().positive().max(BROWSER_ONE_CLICK_MAX_ITEMS).optional(),
  watermark: z.record(z.any()).optional().nullable(),
  publish: z.record(z.any()).optional(),
  markupPct: z.coerce.number().optional(),
  followBrand: z.boolean().optional(),
  randomOfferId: z.boolean().optional(),
  categoryId: z.coerce.number().optional(),
  typeId: z.coerce.number().optional(),
  costs: z.record(z.any()).optional(),
  prices: z.record(z.any()).optional(),
  fxRate: z.coerce.number().optional(),
  commissionRate: z.coerce.number().optional(),
  logisticsFeeCny: z.coerce.number().optional(),
  deferStart: z.boolean().optional(),
  legacyWorkflowFallback: z.boolean().optional(),
});

export const browserOneClickJobPatchSchema = z.object({
  status: z.enum(['PENDING', 'RUNNING', 'SUCCESS', 'FAILED']).optional(),
  payload: z.record(z.any()).optional(),
  result: z.any().optional(),
  errorMessage: z.string().trim().optional().nullable(),
});

export const browserOneClickEvidencePatchSchema = z.object({
  stage: z.enum(['collecting', 'submitted', 'collect_failed']).optional(),
  browserPayloadBatch: z.boolean().optional(),
  browserPayloadReady: z.boolean().optional(),
  browserPayloadBatchAt: z.string().max(100).optional(),
  browserPayloadComplete: z.boolean().optional(),
  browserPayloadReadyAt: z.string().max(100).optional(),
  browserPayloadStream: z.record(z.any()).optional(),
  browserPayloadRetrying: z.boolean().optional(),
  browserPayloadRetryAt: z.string().max(100).optional(),
  browserPayloadLastError: z.string().max(260).optional(),
  rows: z.array(z.record(z.any())).max(BROWSER_ONE_CLICK_MAX_ITEMS).optional(),
}).strict();

export function objectRecord(value: unknown): Record<string, any> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, any> : {};
}

export function inputJson(value: unknown): Prisma.InputJsonValue {
  return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
}

export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) return `[${value.map((item) => canonicalJson(item)).join(',')}]`;
  const record = value as Record<string, unknown>;
  return `{${Object.keys(record)
    .filter((key) => record[key] !== undefined)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${canonicalJson(record[key])}`)
    .join(',')}}`;
}

export function rowSku(row: Record<string, any>): string {
  return String(row.sku || row.productId || '').trim();
}

const BROWSER_ONE_CLICK_ROW_IDENTITY_KEYS = new Set([
  'supplyGoodsId',
  'browserOneClickSkuGoodsIds',
  'sourceListingDraftRefs',
  'snapshotId',
  'draftId',
  'taskId',
]);

export function browserOneClickEvidenceRow(value: unknown): Record<string, any> {
  return Object.fromEntries(Object.entries(objectRecord(value))
    .filter(([key]) => !BROWSER_ONE_CLICK_ROW_IDENTITY_KEYS.has(key)));
}

export function mergeRowsBySku(existingRows: Record<string, any>[], nextRows: Record<string, any>[]): Record<string, any>[] {
  const bySku = new Map<string, Record<string, any>>();
  for (const value of existingRows) {
    const row = browserOneClickEvidenceRow(value);
    const sku = rowSku(row);
    if (sku) bySku.set(sku, row);
  }
  for (const value of nextRows) {
    const row = browserOneClickEvidenceRow(value);
    const sku = rowSku(row);
    if (sku) bySku.set(sku, row);
  }
  return Array.from(bySku.values());
}

export function uniqueStrings(values: unknown[]): string[] {
  return Array.from(new Set(values.map((value) => String(value || '').trim()).filter(Boolean)));
}

export function stringList(value: unknown): string[] {
  return Array.isArray(value)
    ? value.map((item) => String(item || '').trim()).filter(Boolean)
    : [];
}

export function browserOneClickProductUrl(
  payload: Record<string, any>,
  sku: string,
  row: Record<string, any>,
): string {
  const sourceSkus = stringList(payload.sourceSkus);
  const productUrls = Array.isArray(payload.productUrls)
    ? payload.productUrls.map((url) => String(url || '').trim())
    : [];
  const index = sourceSkus.indexOf(sku);
  return String(row.sourceUrl || (index >= 0 ? productUrls[index] : '') || '').trim();
}

export function positiveNumber(value: unknown): number | null {
  const num = Number(value);
  return Number.isFinite(num) && num > 0 ? num : null;
}

export function browserOneClickExpectedSkus(payload: Record<string, any>): string[] {
  return uniqueStrings(stringList(payload.sourceSkus));
}

export function browserOneClickRowBySku(rows: Record<string, any>[]) {
  const bySku = new Map<string, Record<string, any>>();
  const duplicates = new Set<string>();
  for (const row of rows) {
    const sku = rowSku(row);
    if (!sku) continue;
    if (bySku.has(sku)) duplicates.add(sku);
    bySku.set(sku, row);
  }
  return { bySku, duplicates: [...duplicates] };
}

export function browserOneClickCaptureItem(
  sku: string,
  row: Record<string, any>,
  payload: Record<string, any>,
): Record<string, unknown> {
  const publish = objectRecord(payload.publish);
  const sourceUrl = browserOneClickProductUrl(payload, sku, row)
    || `https://www.ozon.ru/product/${encodeURIComponent(sku)}/`;
  const images = Array.isArray(row.images)
    ? row.images
    : [row.image, row.img, row.picture];
  const cnyPrice = positiveNumber(objectRecord(publish.costs)[sku])
    ?? positiveNumber(row.costCny)
    ?? positiveNumber(row.priceCny)
    ?? (String(row.currency || '').trim().toUpperCase() === 'CNY'
      ? positiveNumber(row.price) : null);
  const candidateVariants = Array.isArray(row.variants) ? row.variants.map(objectRecord) : [];
  const selectedVariant = candidateVariants.find((variant) => [
    variant.sku,
    variant.skuId,
    variant.sourceSkuId,
    variant.productId,
    variant.id,
  ].some((value) => String(value || '').trim() === sku)) || objectRecord(row.selectedSku);
  const variants = [{
    ...selectedVariant,
    sku,
    price: cnyPrice,
    stock: Number.isFinite(Number(selectedVariant.stock ?? row.stock))
      ? Math.max(0, Math.floor(Number(selectedVariant.stock ?? row.stock)))
      : null,
    attrs: objectRecord(selectedVariant.attrs || selectedVariant.attributes
      || row.selectedSku?.attrs || row.attrs || row.attributes),
  }];
  return {
    ...row,
    sourcePlatform: 'ozon',
    sourceProductId: sku,
    sourceUrl,
    sku,
    title: String(row.title || row.name || `Ozon SKU ${sku}`).trim(),
    sourceTitleRaw: String(row.title || row.name || `Ozon SKU ${sku}`).trim(),
    images: images.map((image) => String(image || '').trim()).filter(Boolean),
    variants,
    currency: cnyPrice == null
      ? String(row.currency || row.pagePriceCurrency || row.priceCurrency || 'RUB').trim().toUpperCase()
      : 'CNY',
    price: cnyPrice,
    sourceCategoryId: row.sourceCategoryId ?? row.categoryId ?? row.descriptionCategoryId,
    categoryName: row.categoryName ?? row.categoryPath,
    weightG: row.weightG ?? row.weightGrams ?? row.grossWeightGrams ?? row.weight,
    lengthMm: row.lengthMm ?? row.depth ?? row.length,
    widthMm: row.widthMm ?? row.width,
    heightMm: row.heightMm ?? row.height,
  };
}

const BROWSER_ONE_CLICK_EVIDENCE_PAYLOAD_KEYS = new Set([
  'stage',
  'browserPayloadBatch',
  'browserPayloadReady',
  'browserPayloadBatchAt',
  'browserPayloadComplete',
  'browserPayloadReadyAt',
  'browserPayloadStream',
  'browserPayloadRetrying',
  'browserPayloadRetryAt',
  'browserPayloadLastError',
  'rows',
]);

export function browserOneClickEvidencePayload(value: unknown): Record<string, any> {
  const payload = objectRecord(value);
  return Object.fromEntries(Object.entries(payload)
    .filter(([key]) => BROWSER_ONE_CLICK_EVIDENCE_PAYLOAD_KEYS.has(key)));
}

export function browserOneClickPatchBoundaryError(
  data: z.infer<typeof browserOneClickJobPatchSchema>,
): 'forbidden' | 'too_many_items' | null {
  if (data.status === 'PENDING' || data.status === 'SUCCESS' || 'result' in data) {
    return 'forbidden';
  }
  const payload = objectRecord(data.payload);
  if (Array.isArray(payload.rows) && payload.rows.length > BROWSER_ONE_CLICK_MAX_ITEMS) {
    return 'too_many_items';
  }
  return browserOneClickEvidencePatchSchema.safeParse(payload).success ? null : 'forbidden';
}

export function browserOneClickPayloadRevision(payload: Record<string, any>): number | null {
  const revision = Number(payload.browserPayloadRevision);
  return Number.isSafeInteger(revision) && revision >= 0 ? revision : null;
}

export interface BrowserOneClickListingJobReceipt {
  jobId: string;
  status: string;
  stage: string;
  browserPayloadRevision: number | null;
  acceptedSkus: string[];
  acceptedRowHashes: Record<string, string>;
  handoff?: NonNullable<ReturnType<typeof parseBrowserOneClickReviewHandoff>>;
}

export function browserOneClickListingJobReceipt(job: {
  id: string;
  status: string;
  payload: unknown;
}): BrowserOneClickListingJobReceipt {
  const payload = objectRecord(job.payload);
  const acceptedSkus = uniqueStrings(
    (Array.isArray(payload.rows) ? payload.rows : [])
      .map((row) => rowSku(objectRecord(row))),
  );
  const acceptedRowHashes = Object.fromEntries(
    (Array.isArray(payload.rows) ? payload.rows : [])
      .map((value) => browserOneClickEvidenceRow(value))
      .map((row) => {
        const sku = rowSku(row);
        return sku
          ? [sku, createHash('sha256').update(canonicalJson(row)).digest('hex')]
          : null;
      })
      .filter((entry): entry is [string, string] => Boolean(entry)),
  );
  const handoff = parseBrowserOneClickReviewHandoff(
    payload.browserOneClickPublishHandoff,
  );
  return {
    jobId: job.id,
    status: String(job.status || ''),
    stage: String(payload.stage || 'unknown').trim(),
    browserPayloadRevision: browserOneClickPayloadRevision(payload),
    acceptedSkus,
    acceptedRowHashes,
    ...(handoff ? { handoff } : {}),
  };
}

export async function persistBrowserOneClickPayload(input: {
  job: { id: string; status: string; finishedAt?: Date | null };
  expectedRevision: number;
  payload: Record<string, any>;
  status: 'RUNNING' | 'FAILED';
  errorMessage: string | null;
  finishedAt?: Date;
}) {
  const payload = {
    ...input.payload,
    browserPayloadRevision: input.expectedRevision + 1,
  };
  const updated = await prisma.syncJob.updateMany({
    where: {
      id: input.job.id,
      status: input.job.status as any,
      payload: {
        path: ['browserPayloadRevision'],
        equals: input.expectedRevision,
      } as any,
    },
    data: {
      status: input.status,
      payload: inputJson(payload),
      errorMessage: input.errorMessage,
      ...(input.finishedAt ? { finishedAt: input.finishedAt } : {}),
    },
  });
  if (!updated || updated.count !== 1) return null;
  return {
    id: input.job.id,
    status: input.status,
    finishedAt: input.finishedAt || input.job.finishedAt || null,
    payload,
  };
}

export async function persistBrowserOneClickTerminalFailure(input: {
  job: { id: string; status: string; finishedAt?: Date | null };
  previousPayload: Record<string, any>;
  errorCode: string;
  errorMessage: string;
  stage: 'collect_failed' | 'review_handoff_failed';
}) {
  const failedAt = new Date();
  const expectedRevision = browserOneClickPayloadRevision(input.previousPayload);
  const payload = {
    ...input.previousPayload,
    stage: input.stage,
    browserOneClickTerminalFailure: {
      errorCode: input.errorCode,
      failedAt: failedAt.toISOString(),
    },
    publishOutcome: {
      state: 'FAILED',
      doNotRetry: true,
      reason: input.errorCode,
      observedAt: failedAt.toISOString(),
    },
    ...(input.stage === 'review_handoff_failed' ? {
      browserOneClickReviewFailure: {
        errorCode: input.errorCode,
        failures: [{ errorCode: input.errorCode }],
        missingSkus: [],
        unknownSkus: [],
        duplicateSkus: [],
      },
    } : {}),
  };
  if (expectedRevision != null) {
    return persistBrowserOneClickPayload({
      job: input.job,
      expectedRevision,
      payload,
      status: 'FAILED',
      errorMessage: input.errorMessage,
      finishedAt: failedAt,
    });
  }

  const terminalPayload = { ...payload, browserPayloadRevision: 0 };
  const updated = await prisma.syncJob.updateMany({
    where: {
      id: input.job.id,
      status: input.job.status as any,
      payload: { equals: inputJson(input.previousPayload) } as any,
    },
    data: {
      status: 'FAILED',
      payload: inputJson(terminalPayload),
      errorMessage: input.errorMessage,
      finishedAt: failedAt,
    },
  });
  if (!updated || updated.count !== 1) return null;
  return {
    id: input.job.id,
    status: 'FAILED' as const,
    finishedAt: failedAt,
    payload: terminalPayload,
  };
}

export async function sendBrowserOneClickTerminalFailure(input: {
  reply: FastifyReply;
  job: { id: string; status: string; finishedAt?: Date | null };
  previousPayload: Record<string, any>;
  errorCode: string;
  message: string;
  stage: 'collect_failed' | 'review_handoff_failed';
  statusCode: 404 | 409;
}) {
  const updated = await persistBrowserOneClickTerminalFailure({
    job: input.job,
    previousPayload: input.previousPayload,
    errorCode: input.errorCode,
    errorMessage: `${input.errorCode}: ${input.message}`.slice(0, 260),
    stage: input.stage,
  });
  if (!updated) {
    return input.reply.status(409).send({
      code: 0,
      errorCode: 'browser_payload_conflict',
      terminal: false,
      msg: '任务状态已被另一个请求更新，请重试以读取最新状态',
    });
  }
  return input.reply.status(input.statusCode).send({
    code: 0,
    errorCode: input.errorCode,
    terminal: true,
    msg: input.message,
    data: browserOneClickListingJobReceipt(updated),
  });
}
