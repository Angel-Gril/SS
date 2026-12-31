
import { createHash } from 'node:crypto';
import { Prisma, type CatalogWorkspaceProduct } from '@prisma/client';
import type { CreateNoonListingBatch, NoonListingBatchResult } from 'shared/noon-listing';
import { prisma } from '../lib/prisma.js';
import { CatalogError } from './catalog-workspace.js';
import { seedNoonListingInput, summarizeNoonListing } from './noon-listing-store.js';

function draftIds(ownerUserId: string, body: CreateNoonListingBatch) {
  const scope = ['noon-listing-batch/v1', ownerUserId, body.operationId, body.market, body.businessModel, body.items];
  return body.items.map((_, index) => 'nb-' + createHash('sha256').update(JSON.stringify([scope, index])).digest('hex').slice(0, 40));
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
  const previous = await tx.noonListingDraft.findMany({ where, include });
  if (previous.length) {
    if (previous.length !== ids.length) throw new CatalogError(409, '该批次状态不完整，请先核对草稿列表');
    return { created: false, rows: byId(previous).map(summarizeNoonListing) };
  }
  const products = await tx.catalogWorkspaceProduct.findMany({ where: { ownerUserId, id: { in: body.items.map(row => row.productId) } } });
  const entries = prepareNoonListingBatch(ownerUserId, body, products);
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
      if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== 'P2034') throw error;
      if (i === 1) throw new CatalogError(409, '该批次正被同时处理，请稍后用相同批次重试');
    }
  }
  throw new CatalogError(409, '无法确认批次结果');
}
