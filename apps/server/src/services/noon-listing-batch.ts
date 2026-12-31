
import { createHash } from 'node:crypto';
import { Prisma, type CatalogWorkspaceProduct } from '@prisma/client';
import { createNoonListingBatch, type CreateNoonListingBatch, type NoonListingBatchReceipt, type NoonListingBatchResult } from 'shared/noon-listing';
import { prisma } from '../lib/prisma.js';
import { CatalogError } from './catalog-workspace.js';
import { seedNoonListingInput, summarizeNoonListing } from './noon-listing-store.js';

function draftIds(ownerUserId: string, body: CreateNoonListingBatch) {
  const scope = ['noon-listing-batch/v1', ownerUserId, body.operationId, body.market, body.businessModel, body.items];
  return body.items.map((_, index) => 'nb-' + createHash('sha256').update(JSON.stringify([scope, index])).digest('hex').slice(0, 40));
}

function sameIds(left: string[], right: string[]) {
  return left.length === right.length && left.every((id, index) => id === right[index]);
}

export async function listNoonListingBatches(
  ownerUserId: string, db: Pick<Prisma.TransactionClient, 'noonListingBatch' | 'noonListingDraft'> = prisma,
): Promise<NoonListingBatchReceipt[]> {
  const receipts = await db.noonListingBatch.findMany({
    where: { ownerUserId }, orderBy: [{ createdAt: 'desc' }, { operationId: 'desc' }], take: 10,
  });
  const parsed = receipts.flatMap(row => {
    const stored = createNoonListingBatch.safeParse(row.request);
    if (!stored.success || stored.data.operationId !== row.operationId
        || !sameIds(row.draftIds, draftIds(ownerUserId, stored.data))) return [];
    return [{ row, request: stored.data }];
  });
  const ids = parsed.flatMap(({ row }) => row.draftIds);
  if (!ids.length) return [];
  const available = new Set((await db.noonListingDraft.findMany({
    where: { ownerUserId, id: { in: ids } }, select: { id: true },
  })).map(({ id }) => id));
  return parsed.map(({ row, request }) => ({
    operationId: row.operationId, createdAt: row.createdAt.toISOString(), market: request.market,
    businessModel: request.businessModel, expectedCount: request.items.length, availableDraftIds: row.draftIds.filter(id => available.has(id)),
  }));
}

export function prepareNoonListingBatch(ownerUserId: string, body: CreateNoonListingBatch, products: CatalogWorkspaceProduct[]) {
  const sources = new Map(products.map(row => [row.id, row]));
  const ids = draftIds(ownerUserId, body);
  return body.items.map((selected, index) => {
    const product = sources.get(selected.productId);
    if (!product || product.ownerUserId !== ownerUserId) throw new CatalogError(404, '本批部分商品不可用，请重新选择');
    if (product.revision !== selected.sourceRevision) throw new CatalogError(409, '本批部分商品资料已更新，请重新选择版本');
    return { id: ids[index]!, ownerUserId, catalogProductId: product.id, sourceRevision: product.revision,
      input: seedNoonListingInput(product, body.market, body.businessModel) };
  });
}

export async function saveNoonListingBatch(tx: Prisma.TransactionClient, ownerUserId: string, body: CreateNoonListingBatch): Promise<NoonListingBatchResult> {
  const ids = draftIds(ownerUserId, body);
  const where = { ownerUserId, id: { in: ids } };
  const include = { catalogProduct: { select: { title: true, revision: true, hintData: true } } } as const;
  const byId = <T extends { id: string }>(rows: T[]) => {
    const map = new Map(rows.map(row => [row.id, row]));
    return ids.map(id => {
      const row = map.get(id);
      if (!row) throw new CatalogError(409, '该批次不完整，请先核对草稿列表');
      return row;
    });
  };
  const existing = await tx.noonListingBatch.findUnique({
    where: { ownerUserId_operationId: { ownerUserId, operationId: body.operationId } },
  });
  if (existing) {
    const original = createNoonListingBatch.safeParse(existing.request);
    if (!original.success || !sameIds(draftIds(ownerUserId, original.data), ids) || !sameIds(existing.draftIds, ids)) {
      throw new CatalogError(409, '同一批次编号已绑定原站点、模式和商品版本，请先核对已有批次');
    }
  }
  const saveReceipt = () => tx.noonListingBatch.create({
    data: { ownerUserId, operationId: body.operationId, draftIds: ids, request: body as Prisma.InputJsonValue },
  });
  const previous = await tx.noonListingDraft.findMany({ where, include });
  if (existing || previous.length) {
    if (previous.length !== ids.length) throw new CatalogError(409, '该批次状态不完整，请先核对草稿列表');
    const rows = byId(previous).map(summarizeNoonListing);
    // An exact replay can also recover batches created before receipts were introduced.
    if (!existing) await saveReceipt();
    return { created: false, rows };
  }
  const products = await tx.catalogWorkspaceProduct.findMany({ where: { ownerUserId, id: { in: body.items.map(row => row.productId) } } });
  const entries = prepareNoonListingBatch(ownerUserId, body, products);
  await saveReceipt();
  const created = await tx.noonListingDraft.createMany({
    // Handling an equivalent race this way leaves all records created once, in one transaction.
    data: entries.map(row => ({ ...row, input: row.input as Prisma.InputJsonValue })), skipDuplicates: true,
  });
  if (created.count !== 0 && created.count !== ids.length) throw new CatalogError(409, '该批次已变化，请先核对草稿列表');
  const rows = await tx.noonListingDraft.findMany({ where, include });
  return { created: created.count === ids.length, rows: byId(rows).map(summarizeNoonListing) };
}

export async function createNoonDraftsBatch(ownerUserId: string, body: CreateNoonListingBatch) {
  for (let i = 0; i < 2; i++) {
    try {
      return await prisma.$transaction(tx => saveNoonListingBatch(tx, ownerUserId, body), {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 8_000,
      });
    } catch (error) {
      if (!(error instanceof Prisma.PrismaClientKnownRequestError) || !['P2002', 'P2034'].includes(error.code)) throw error;
      if (i === 1) throw new CatalogError(409, '该批次正被同时处理，请稍后用相同批次重试');
    }
  }
  throw new CatalogError(409, '无法确认批次结果');
}
