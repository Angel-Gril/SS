
import { Prisma, type NoonListingDraft, type CatalogWorkspaceProduct } from '@prisma/client';
import type { CatalogListQuery } from 'shared/catalog-workspace';
import {
  defaultNoonDraft, noonListingInput, type NoonListingRecord, type NoonListingSummary,
  type NoonListingInput, type NoonMarket, type NoonListingPlan,
} from 'shared/noon-listing';
import { prisma } from '../lib/prisma.js';
import { CatalogError, catalogImageCandidates, catalogPackaging, catalogVariantsOf, pageOf, readCatalogProduct } from './catalog-workspace.js';
import { localNoonClient, noonStatus } from './noon-config.js';
import { buildNoonListingPlan, type NoonCategoryRules } from './noon-listing-plan.js';

type WithProduct = NoonListingDraft & { catalogProduct: Pick<CatalogWorkspaceProduct, 'title' | 'revision' | 'hintData'> };
const productFields = { catalogProduct: { select: { title: true, revision: true, hintData: true } } } as const;

export function projectNoonListing(row: WithProduct): NoonListingRecord {
  const input = noonListingInput.safeParse(row.input);
  if (!input.success) throw new CatalogError(409, '此草稿的内容格式需要修复');
  return { id: row.id, catalogProductId: row.catalogProductId, productTitle: row.catalogProduct.title,
    sourceRevision: row.sourceRevision, sourceChanged: row.sourceRevision !== row.catalogProduct.revision,
    revision: row.revision, input: input.data, updatedAt: row.updatedAt.toISOString(),
    sourceVariants: catalogVariantsOf(row.catalogProduct).map(({ key, label }) => ({ key, label })),
  };
}

export async function getNoonListing(ownerUserId: string, id: string) {
  const row = await prisma.noonListingDraft.findFirst({ where: { id, ownerUserId }, include: productFields });
  if (!row) throw new CatalogError(404, '未找到 Noon 刊登草稿');
  return projectNoonListing(row);
}
export function summarizeNoonListing(row: WithProduct): NoonListingSummary {
  const { input, sourceVariants: _, ...rest } = projectNoonListing(row);
  return { ...rest, market: input.market, businessModel: input.businessModel };
}

export async function listNoonListings(ownerUserId: string, query: CatalogListQuery) {
  const limit = query.limit ?? 20;
  const rows = await prisma.noonListingDraft.findMany({
    where: { ownerUserId, ...(query.after ? { id: { gt: query.after } } : {}),
      ...(query.search ? { catalogProduct: { title: { contains: query.search, mode: 'insensitive' } } } : {}),
    },
    include: productFields, orderBy: { id: 'asc' }, take: limit + 1,
  });
  return pageOf(rows.map(summarizeNoonListing), limit);
}

export function seedNoonListingInput(product: CatalogWorkspaceProduct, market: NoonMarket, businessModel: NoonListingInput['businessModel'] = 'domestic') {
  const input = defaultNoonDraft(market);
  input.businessModel = businessModel;
  input.brand = product.brand;
  input.images = catalogImageCandidates(product);
  const variants = catalogVariantsOf(product);
  if (variants.length) {
    input.variants = variants.map(row => ({
      partnerSku: '', size: '', sourceVariantKey: row.key,
      // Keep observed sizing for comparison; the seller supplies the target platform's measured label.
      packaging: row.packaging,
    }));
  } else input.variants[0]!.packaging = catalogPackaging(product);
  return input;
}

export async function insertNoonListing(ownerUserId: string, productId: string, sourceRevision: number, market: NoonMarket) {
  const product = await readCatalogProduct(ownerUserId, productId);
  if (product.revision !== sourceRevision) throw new CatalogError(409, '商品资料已修改，请刷新后再创建刊登草稿');
  const input = seedNoonListingInput(product, market);
  return projectNoonListing(await prisma.noonListingDraft.create({
    data: { ownerUserId, catalogProductId: productId, sourceRevision, input: input as Prisma.InputJsonValue },
    include: productFields,
  }));
}

export async function editNoonListing(ownerUserId: string, id: string, revision: number, input: NoonListingInput) {
  const stored = await getNoonListing(ownerUserId, id);
  const allowed = new Set([...stored.input.variants.map(row => row.sourceVariantKey), ...(stored.sourceVariants ?? []).map(row => row.key)]);
  const keys = input.variants.flatMap(row => row.sourceVariantKey ? [row.sourceVariantKey] : []);
  if (keys.some(key => !allowed.has(key)) || new Set(keys).size !== keys.length) throw new CatalogError(400, '来源规格不存在或重复');
  if (stored.revision !== revision) throw new CatalogError(409, '刊登草稿已修改，请重新打开后再编辑');
  const saved = await prisma.noonListingDraft.updateMany({
    where: { id, ownerUserId, revision },
    data: { input: input as Prisma.InputJsonValue, revision: { increment: 1 } },
  });
  if (saved.count !== 1) throw new CatalogError(409, '刊登草稿已修改，请重新打开后再编辑');
  return getNoonListing(ownerUserId, id);
}

export async function previewStoredNoonListing(ownerUserId: string, id: string, revision: number, checkOfficial: boolean): Promise<NoonListingPlan> {
  const draft = await getNoonListing(ownerUserId, id);
  if (draft.revision !== revision) throw new CatalogError(409, '预检已过期，请刷新草稿');
  const { category } = draft.input;
  let rules: NoonCategoryRules | null = null;
  if (checkOfficial) {
    const mode = noonStatus(ownerUserId).mode;
    if (mode === 'off') throw new CatalogError(403, '请先配置 Noon 官方读取，再获取类目规则');
    if (!category) throw new CatalogError(400, '请先填写 Noon 类目代码并保存草稿');
    const client = await localNoonClient(ownerUserId, mode);
    const attributes = await client.listCategoryAttributes(category);
    const current = await getNoonListing(ownerUserId, id);
    if (current.revision !== revision || noonStatus(ownerUserId).mode !== mode) throw new CatalogError(409, '类目检查期间草稿或连接发生变化，请重新检查');
    rules = { source: mode, category, attributes };
  }
  const plan = buildNoonListingPlan(draft.input, rules);
  if (draft.sourceChanged) plan.notes.push('商品库资料已有新版本，当前草稿仍保留创建时的独立编辑，请人工对照。');
  return plan;
}
