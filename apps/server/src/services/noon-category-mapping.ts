import { createHash } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { catalogText } from 'shared/catalog-workspace';
import { noonCategoryCode } from 'shared/noon';
import { noonListingInput, type NoonCategoryMappingView, type NoonCategoryMappingSuggestion } from 'shared/noon-listing';
import { prisma } from '../lib/prisma.js';
import { CatalogError } from './catalog-workspace.js';
import { localNoonClient, noonStatus } from './noon-config.js';

const taxonomy = z.object({ category: z.array(catalogText(100).refine(Boolean)).min(1).max(12) });
const taxonomySource = z.string().trim().min(1).max(32).regex(/^[a-z0-9_.-]+$/iu);

async function scope(db: Pick<Prisma.TransactionClient, 'noonListingDraft'>, ownerUserId: string, id: string) {
  const row = await db.noonListingDraft.findFirst({
    where: { ownerUserId, id },
    select: {
      revision: true, sourceRevision: true, input: true,
      catalogProduct: { select: { revision: true, originType: true, originLabel: true, hintData: true } },
    },
  });
  if (!row) throw new CatalogError(404, '未找到 Noon 刊登草稿');
  const input = noonListingInput.safeParse(row.input);
  if (!input.success) throw new CatalogError(409, '请先修复草稿格式');
  const product = row.catalogProduct;
  const parsed = taxonomy.safeParse(product.hintData);
  const sourcePath = product.originType === 'capture' && parsed.success ? parsed.data.category : [];
  const source = taxonomySource.safeParse(product.originLabel);
  if (!sourcePath.length || !source.success || product.revision !== row.sourceRevision || noonStatus(ownerUserId).mode !== 'live-readonly') {
    return { scopeKey: null, sourcePath, input: input.data, revision: row.revision, client: null };
  }
  const client = await localNoonClient(ownerUserId, 'live-readonly');
  const scopeKey = createHash('sha256').update(JSON.stringify([
    'noon-category-v1', client.sandboxListingBinding(), source.data.toLowerCase(),
    sourcePath.map(part => part.normalize('NFKC').toLowerCase()), input.data.market, input.data.businessModel,
  ])).digest('hex');
  return { scopeKey, sourcePath, input: input.data, revision: row.revision, client };
}

export async function getNoonMapping(ownerUserId: string, id: string): Promise<NoonCategoryMappingView> {
  const target = await scope(prisma, ownerUserId, id);
  if (!target.scopeKey) return { eligible: false, sourcePath: target.sourcePath, suggestion: null };
  const key = { ownerUserId, scopeKey: target.scopeKey };
  const current = await prisma.noonCategoryMapping.findUnique({ where: { ownerUserId_scopeKey: key } });
  const category = noonCategoryCode.safeParse(current?.category);
  return { eligible: true, sourcePath: target.sourcePath,
    suggestion: current && category.success ? { category: category.data, checkedAt: current.updatedAt.toISOString() } : null };
}

export async function rememberNoonMapping(ownerUserId: string, id: string, revision: number): Promise<NoonCategoryMappingSuggestion> {
  const target = await scope(prisma, ownerUserId, id);
  const { scopeKey, client } = target;
  if (!scopeKey || !client || target.revision !== revision || !target.input.category) {
    throw new CatalogError(409, '请以未过期的采集来源、已保存类目和正式只读连接核对映射');
  }
  const category = target.input.category;
  const directory = await client.listCategories();
  if (!directory.categories.includes(category)) throw new CatalogError(409, 'Noon 当前目录未确认此类目，不保存映射');
  return prisma.$transaction(async tx => {
    const current = await scope(tx, ownerUserId, id);
    if (current.scopeKey !== scopeKey || current.revision !== revision || current.input.category !== category) {
      throw new CatalogError(409, '保存期间草稿、来源或连接已变化，请重新核对');
    }
    const key = { ownerUserId, scopeKey };
    const stored = await tx.noonCategoryMapping.upsert({
      where: { ownerUserId_scopeKey: key }, create: { ...key, category }, update: { category },
    });
    return { category: stored.category, checkedAt: stored.updatedAt.toISOString() };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 8000 });
}
