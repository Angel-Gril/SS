
import { Prisma, type CatalogWorkspaceProduct } from '@prisma/client';
import { createHash } from 'node:crypto';
import {
  catalogText, catalogVariant, catalogVariants, emptyPackage, pageLimit, packageMeasurements, publicImageCandidate,
  type CatalogHints, type CatalogItemInput, type CatalogListQuery, type CatalogSnapshotImport, type CatalogVariant,
} from 'shared/catalog-workspace';
import { prisma } from '../lib/prisma.js';
import { isEphemeralListingMetadata, visibleSupplyGoodsWhereSql } from './visible-supply-goods.js';
import { extractSourceBrandNames } from './ozon-attributes.js';
import { matchesProductStatusFilter } from './product-sync-metadata.js';
import { cleanSourceProfileText } from './source-product-profile.js';

export class CatalogError extends Error {
  constructor(readonly status: 400 | 403 | 404 | 409 | 422 | 429 | 502 | 503 | 504, message: string) { super(message); }
}

function plain(value: unknown, max: number) {
  if (typeof value !== 'string') return '';
  const safe = cleanSourceProfileText(value.slice(0, 16_000), max).replace(/[\p{Cc}\p{Cf}]/gu, '').trim();
  const checked = catalogText(max).safeParse(safe);
  return checked.success ? checked.data : '';
}

type RecordValue = Record<string, unknown>;
function object(value: unknown): RecordValue {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as RecordValue : {};
}
const array = (value: unknown): unknown[] => Array.isArray(value) ? value : [];
const stringList = (value: unknown, max: number) => Array.from(new Set(array(value).slice(0, 100).map(v => plain(v, max)).filter(Boolean)));
const sourceFromDate = (value: Date | null) => value?.toISOString() ?? null;
const sourceLabel = (value: unknown) => plain(value, 32) || null;

function asHints(value: unknown): CatalogHints & { imageCandidates: string[] } {
  const raw = object(value);
  const images = array(raw.imageCandidates).slice(0, 16).flatMap(item => {
    const accepted = typeof item === 'string' && item.length < 2049 ? publicImageCandidate(item) : null;
    return accepted ? [accepted] : [];
  });
  const options = array(raw.options).slice(0, 24).map(object).flatMap(({ name, values }) => {
    const label = plain(name, 80);
    const list = stringList(values, 100).slice(0, 16);
    return label && list.length ? [{ name: label, values: list }] : [];
  });
  return {
    category: stringList(raw.category, 100).slice(0, 12), options, variants: typeof raw.variants === 'number'
      && Number.isSafeInteger(raw.variants) && raw.variants >= 0 && raw.variants <= 10_000 ? raw.variants : 0,
    imageCandidates: [...new Set(images)], images: Number.isInteger(raw.images) ? Math.min(100, Math.max(0, Number(raw.images))) : images.length,
  };
}

export function projectCatalogItem(row: CatalogWorkspaceProduct) {
  const { imageCandidates, ...hints } = asHints(row.hintData);
  const type: 'manual' | 'capture' | 'shop' = row.originType === 'capture' || row.originType === 'shop' ? row.originType : 'manual';
  return {
    id: row.id, revision: row.revision, title: row.title, description: row.description, brand: row.brand, internalSku: row.internalSku,
    origin: { type, label: row.originLabel, observedAt: sourceFromDate(row.originRevision) }, hints,
    updatedAt: row.updatedAt.toISOString(), variants: catalogVariantsOf(row), images: imageCandidates,
    packaging: {
      lengthMm: row.packageLengthMm, widthMm: row.packageWidthMm, heightMm: row.packageHeightMm, weightG: row.packageWeightG,
    },
  };
}

export function catalogVariantsOf(row: Pick<CatalogWorkspaceProduct, 'hintData'>): CatalogVariant[] {
  const variants = catalogVariants.safeParse(object(row.hintData).reviewedVariants);
  return variants.success ? variants.data : [];
}

export function catalogImageCandidates(row: CatalogWorkspaceProduct) {
  return asHints(row.hintData).imageCandidates;
}

function hintsFromImages(images: unknown, variants: unknown, category: unknown) {
  // Don't persist opaque, signed or cookie-dependent source URLs. They remain in the source snapshot.
  const rows = array(images).slice(0, 100);
  const counts = new Set<string>();
  const candidates = new Set<string>();
  for (const raw of rows) {
    const entry = typeof raw === 'string' ? raw : (object(raw).url ?? object(raw).src ?? object(raw).original ?? object(raw).full);
    if (typeof entry !== 'string' || entry.length > 2048) continue;
    const valid = publicImageCandidate(entry);
    if (valid) { counts.add(valid); candidates.add(valid); continue; }
    try {
      const url = new URL(entry);
      const withoutQuery = publicImageCandidate(url.origin + url.pathname);
      if (!url.username && !url.password && withoutQuery) counts.add(withoutQuery);
    } catch { /* Bad legacy image URL. */ }
  }
  const choices = new Map<string, Set<string>>();
  const observed = array(variants).filter(row => object(object(row).captureEvidence).synthetic !== true).slice(0, 100);
  const reviewedVariants: CatalogVariant[] = [];
  const identifiers = new Set<string>();
  for (const raw of observed) {
    const item = object(raw);
    const options: CatalogVariant['options'] = [];
    const optionNames = new Set<string>();
    for (const [name, value] of Object.entries(object(item.attrs)).slice(0, 24)) {
      const safeName = plain(name, 80), safeValue = plain(value, 100);
      if (!safeName || !safeValue) continue;
      const n = plain(safeName, 50);
      const uniqueName = n.normalize('NFKC').toLowerCase();
      if (n && options.length < 12 && !optionNames.has(uniqueName)) {
        options.push({ name: n, value: safeValue });
        optionNames.add(uniqueName);
      }
      const existing = choices.get(safeName);
      if (existing) existing.add(safeValue);
      else if (choices.size < 24) choices.set(safeName, new Set([safeValue]));
    }
    if (!options.length || reviewedVariants.length >= 20) continue;
    // Source digits, inventory, price and platform identifiers are never promoted to internal or selling SKUs.
    const key = 'src-' + createHash('sha256').update(JSON.stringify([plain(item.key ?? item.sku, 120), options])).digest('hex').slice(0, 24);
    if (identifiers.has(key)) continue;
    const candidate = catalogVariant.safeParse({ key, label: options.map(row => row.value).join(' / ').slice(0, 200),
      internalSku: '', options, packaging: emptyPackage });
    if (candidate.success) { reviewedVariants.push(candidate.data); identifiers.add(key); }
  }
  return {
    images: counts.size, imageCandidates: [...candidates].slice(0, 16),
    category: stringList(category, 100).slice(0, 12),
    variants: observed.length,
    reviewedVariants,
    options: [...choices].map(([name, values]) => ({ name, values: [...values].slice(0, 16) })),
  };
}

function scalarFields(input: CatalogItemInput) {
  const packageData = input.packaging ?? emptyPackage;
  return {
    title: input.title, description: input.description ?? '', brand: input.brand ?? '', internalSku: input.internalSku ?? '',
    packageLengthMm: packageData.lengthMm, packageWidthMm: packageData.widthMm,
    packageHeightMm: packageData.heightMm, packageWeightG: packageData.weightG,
  };
}

export async function readCatalogProduct(ownerUserId: string, id: string) {
  const row = await prisma.catalogWorkspaceProduct.findFirst({ where: { ownerUserId, id } });
  if (!row) throw new CatalogError(404, '商品库中未找到这个商品');
  return row;
}
export async function createCatalogProduct(ownerUserId: string, input: CatalogItemInput, requestId?: string) {
  const originKey = requestId ? 'manual:' + requestId : null;
  const fingerprint = createHash('sha256').update(JSON.stringify(input)).digest('hex');
  const existing = async () => {
    if (!originKey) return null;
    const row = await prisma.catalogWorkspaceProduct.findFirst({ where: { ownerUserId, originKey } });
    if (!row) return null;
    if (object(row.hintData).creationHash !== fingerprint) throw new CatalogError(409, '该编号已用于其他商品内容，请先核对原记录');
    return { created: false, product: projectCatalogItem(row) };
  };
  const prior = await existing();
  if (prior) return prior;
  try {
    const saved = await prisma.catalogWorkspaceProduct.create({
      data: { ownerUserId, originType: 'manual', originKey, ...scalarFields(input), hintData: {
        reviewedVariants: input.variants ?? [], imageCandidates: input.images ?? [], ...(requestId ? { creationHash: fingerprint } : {}),
      } },
    });
    return { created: true, product: projectCatalogItem(saved) };
  } catch (error) {
    if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== 'P2002') throw error;
    const winner = await existing();
    if (!winner) throw error;
    return winner;
  }
}
export async function updateCatalogProduct(ownerUserId: string, id: string, revision: number, input: CatalogItemInput) {
  const current = await readCatalogProduct(ownerUserId, id);
  const hintData = { ...object(current.hintData),
    ...(input.images !== undefined ? { imageCandidates: input.images, images: input.images.length } : {}),
    ...(input.variants !== undefined ? { reviewedVariants: input.variants } : {}) };
  const saved = await prisma.catalogWorkspaceProduct.updateMany({
    where: { ownerUserId, id, revision }, data: { ...scalarFields(input), hintData: hintData as Prisma.InputJsonValue, revision: { increment: 1 } },
  });
  if (saved.count !== 1) throw new CatalogError(409, '商品已在其他页面修改，请刷新后再编辑');
  return projectCatalogItem(await readCatalogProduct(ownerUserId, id));
}
export function pageOf<T extends { id: string }>(items: T[], limit: number) {
  const rows = items.slice(0, limit);
  return { rows, next: items.length > limit ? rows.at(-1)!.id : null };
}
function range<T>(query: CatalogListQuery, extraWhere: T) {
  return { ...extraWhere, ...(query.after ? { id: { gt: query.after } } : {}) };
}
function searchColumns(query: CatalogListQuery, sku: string) {
  const contains = { contains: query.search, mode: 'insensitive' as const };
  return query.search ? { OR: [{ title: contains }, { [sku]: contains }] } : {};
}
function limitOf(query: CatalogListQuery) { return query.limit ?? pageLimit; }

export async function listCatalogProducts(ownerUserId: string, query: CatalogListQuery) {
  const limit = limitOf(query);
  const items = await prisma.catalogWorkspaceProduct.findMany({
    where: range(query, { ownerUserId, ...searchColumns(query, 'internalSku') }),
    orderBy: { id: 'asc' }, take: limit + 1,
  });
  return pageOf(items.map(projectCatalogItem), limit);
}
const activeSource = ['active', 'collected', 'listed', 'pending', 'draft'];

export async function listCatalogSourceShops(ownerUserId: string) {
  const rows = await prisma.shop.findMany({
    where: { userId: ownerUserId, status: 'ACTIVE' },
    orderBy: [{ name: 'asc' }, { id: 'asc' }], take: 200,
    select: { id: true, name: true, platform: true },
  });
  return rows.map(row => ({ ...row, name: plain(row.name, 120) || row.platform }));
}
export async function listCatalogSources(ownerUserId: string, query: CatalogListQuery & { source: 'capture' | 'shop'; shopId?: string }) {
  const limit = limitOf(query);
  const orderBy = { id: 'asc' as const };
  if (query.source === 'capture') {
    const visible = visibleSupplyGoodsWhereSql({ userId: ownerUserId, search: query.search });
    const after = query.after ? Prisma.sql`AND id > ${query.after}` : Prisma.empty;
    const rows = await prisma.$queryRaw<Array<{ id: string; title: string; sku: string | null; sourcePlatform: string | null; updatedAt: Date }>>(Prisma.sql`
      SELECT id, title, sku, source_platform AS "sourcePlatform", updated_at AS "updatedAt"
      FROM supply_goods WHERE ${visible} AND status IN (${Prisma.join(activeSource)}) ${after}
      ORDER BY id ASC LIMIT ${limit + 1}
    `);
    return pageOf(rows.map(row => ({ id: row.id, title: plain(row.title, 500), sku: plain(row.sku, 120) || null,
      label: sourceLabel(row.sourcePlatform), observedAt: row.updatedAt.toISOString() })), limit);
  }
  const rows = await prisma.product.findMany({
    where: range(query, {
      shopId: query.shopId, shop: { userId: ownerUserId, status: 'ACTIVE' }, ...searchColumns(query, 'offerId'),
      AND: [
        { OR: [{ visibility: null }, { visibility: { notIn: ['ARCHIVED', 'MISSING'], mode: 'insensitive' } }] },
        { OR: [{ syncStatus: null }, { syncStatus: { notIn: ['MISSING'], mode: 'insensitive' } }] },
      ],
    }),
    orderBy, take: limit + 1, select: { id: true, title: true, sku: true, offerId: true, updatedAt: true, shop: { select: { platform: true } } },
  });
  return pageOf(rows.map(row => ({ id: row.id, title: plain(row.title, 500), sku: plain(row.offerId || row.sku, 120) || null,
    label: row.shop.platform, observedAt: row.updatedAt.toISOString() })), limit);
}

export async function importCatalogProduct(ownerUserId: string, input: CatalogSnapshotImport) {
  let data: Prisma.CatalogWorkspaceProductUncheckedCreateInput;
  if (input.kind === 'capture') {
    const source = await prisma.supplyGoods.findFirst({
      where: { id: input.id, userId: ownerUserId, status: { in: activeSource } },
      select: { id: true, title: true, sku: true, sourcePlatform: true, images: true, variants: true, metadata: true, updatedAt: true,
        sourceCaptureSubject: { select: { ownerUserId: true, snapshots: { take: 1, orderBy: { version: 'desc' },
          select: { profile: true, capturedAt: true } } } } },
    });
    if (!source || isEphemeralListingMetadata(source.metadata) || (source.sourceCaptureSubject && source.sourceCaptureSubject.ownerUserId !== ownerUserId)) {
      throw new CatalogError(404, '找不到可导入的采集或供货资料');
    }
    const meta = object(source.metadata);
    const snapshot = source.sourceCaptureSubject?.snapshots[0];
    const profile = object(snapshot?.profile);
    const description = plain(object(profile.textEvidence).description ?? meta.sourceDescriptionRaw ?? meta.sourceDescription, 5000);
    data = {
      ownerUserId, originKey: 'capture:' + source.id, originType: 'capture', originLabel: sourceLabel(source.sourcePlatform),
      originRevision: snapshot?.capturedAt ?? source.updatedAt,
      ...scalarFields({ title: plain(source.title, 500), description }),
      hintData: hintsFromImages(source.images, source.variants, profile.categoryPath ?? meta.categoryPath),
    };
  } else {
    const source = await prisma.product.findFirst({
      where: { id: input.id, shopId: input.shopId, shop: { userId: ownerUserId, status: 'ACTIVE' } },
      select: { id: true, title: true, description: true, images: true, attributes: true, updatedAt: true, visibility: true,
        syncStatus: true, shop: { select: { platform: true } } },
    });
    if (!source || !matchesProductStatusFilter(source, 'current')) {
      throw new CatalogError(404, '找不到可导入的店铺商品');
    }
    const attrs = object(source.attributes);
    const brand = source.shop.platform === 'OZON' ? extractSourceBrandNames({
      metadata: Array.isArray(source.attributes) ? { ozonAttributes: source.attributes } : source.attributes,
    })[0] : attrs.brand ?? attrs.vendor;
    data = {
      ownerUserId, originKey: 'shop:' + input.shopId + ':' + source.id, originType: 'shop', originLabel: source.shop.platform,
      originRevision: source.updatedAt,
      ...scalarFields({ title: plain(source.title, 500), description: plain(source.description, 5000), brand: plain(brand, 200) }),
      hintData: hintsFromImages(source.images, [], []),
    };
  }
  if (!data.title) throw new CatalogError(422, '来源标题为空，请使用手工建档');
  const where = { ownerUserId, originKey: data.originKey! };
  const existing = await prisma.catalogWorkspaceProduct.findFirst({ where });
  if (existing) return { created: false, product: projectCatalogItem(existing) };
  try {
    return { created: true, product: projectCatalogItem(await prisma.catalogWorkspaceProduct.create({ data })) };
  } catch (error) {
    if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== 'P2002') throw error;
    const winner = await prisma.catalogWorkspaceProduct.findFirst({ where });
    if (!winner) throw error;
    return { created: false, product: projectCatalogItem(winner) };
  }
}

export function catalogPackaging(row: CatalogWorkspaceProduct) {
  return packageMeasurements.parse(projectCatalogItem(row).packaging);
}
