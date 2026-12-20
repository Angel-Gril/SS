import crypto from 'node:crypto';
import { prisma } from '../lib/prisma.js';

export const CATEGORY_MAPPING_TTL_MS = 90 * 24 * 60 * 60 * 1000;
export const CATEGORY_MAPPING_SOURCE = 'category-mapping:user-confirmed';

export interface CategoryMappingMatch {
  categoryId: number;
  typeId: number;
  zhName: string;
  ruName: string;
  hits: number;
  updatedAt: string;
}

export function normalizeSourceCategoryKey(platform: string, sourceCategory: string): string {
  const cleanPlatform = String(platform || '1688').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 24) || '1688';
  const cleanCat = String(sourceCategory || '')
    .normalize('NFKC')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
    .slice(0, 160);
  if (cleanCat.length < 2) return '';
  const digest = crypto.createHash('sha256').update(`${cleanPlatform}:${cleanCat}`).digest('hex').slice(0, 32);
  return `catmap:${cleanPlatform}:${digest}`;
}

export function mergeCategoryMappingMatches(
  existing: CategoryMappingMatch[],
  incoming: { categoryId: number; typeId: number; zhName?: string; ruName?: string },
  nowIso = new Date().toISOString(),
  maxEntries = 5,
): CategoryMappingMatch[] {
  const cid = Math.trunc(Number(incoming.categoryId));
  const tid = Math.trunc(Number(incoming.typeId));
  if (!Number.isSafeInteger(cid) || cid <= 0 || !Number.isSafeInteger(tid) || tid <= 0) {
    return Array.isArray(existing) ? existing.slice(0, maxEntries) : [];
  }
  const byKey = new Map<string, CategoryMappingMatch>();
  for (const row of Array.isArray(existing) ? existing : []) {
    const rcid = Math.trunc(Number(row?.categoryId));
    const rtid = Math.trunc(Number(row?.typeId));
    if (!Number.isSafeInteger(rcid) || rcid <= 0 || !Number.isSafeInteger(rtid) || rtid <= 0) continue;
    byKey.set(`${rcid}:${rtid}`, {
      categoryId: rcid,
      typeId: rtid,
      zhName: String(row.zhName || '').trim().slice(0, 120),
      ruName: String(row.ruName || '').trim().slice(0, 120),
      hits: Math.max(1, Math.trunc(Number(row.hits) || 1)),
      updatedAt: String(row.updatedAt || nowIso),
    });
  }
  const key = `${cid}:${tid}`;
  const prev = byKey.get(key);
  byKey.set(key, {
    categoryId: cid,
    typeId: tid,
    zhName: String(incoming.zhName || prev?.zhName || '').trim().slice(0, 120),
    ruName: String(incoming.ruName || prev?.ruName || '').trim().slice(0, 120),
    hits: (prev?.hits || 0) + 1,
    updatedAt: nowIso,
  });
  return [...byKey.values()]
    .sort((a, b) => b.hits - a.hits || b.updatedAt.localeCompare(a.updatedAt))
    .slice(0, maxEntries);
}

export async function readCrowdsourcedCategoryMapping(
  platform: string,
  sourceCategory: string,
): Promise<{ matches: CategoryMappingMatch[]; hit: boolean }> {
  const skuKey = normalizeSourceCategoryKey(platform, sourceCategory);
  if (!skuKey) return { matches: [], hit: false };
  const row = await prisma.ozonAnalyticsCache.findFirst({
    where: { sku: skuKey, expiresAt: { gt: new Date() } },
    orderBy: { capturedAt: 'desc' },
  });
  if (!row || !row.metrics || typeof row.metrics !== 'object') {
    return { matches: [], hit: false };
  }
  const rawList = Array.isArray((row.metrics as any).matches) ? (row.metrics as any).matches : [];
  const matches: CategoryMappingMatch[] = rawList
    .map((m: any) => ({
      categoryId: Math.trunc(Number(m?.categoryId)),
      typeId: Math.trunc(Number(m?.typeId)),
      zhName: String(m?.zhName || '').trim().slice(0, 120),
      ruName: String(m?.ruName || '').trim().slice(0, 120),
      hits: Math.max(1, Math.trunc(Number(m?.hits) || 1)),
      updatedAt: String(m?.updatedAt || row.capturedAt.toISOString()),
    }))
    .filter((m: CategoryMappingMatch) => Number.isSafeInteger(m.categoryId) && m.categoryId > 0 && Number.isSafeInteger(m.typeId) && m.typeId > 0)
    .sort((a: CategoryMappingMatch, b: CategoryMappingMatch) => b.hits - a.hits)
    .slice(0, 3);
  return { matches, hit: matches.length > 0 };
}

export async function recordCrowdsourcedCategoryMapping(input: {
  userId: string;
  platform: string;
  sourceCategory: string;
  categoryId: number;
  typeId: number;
  zhName?: string;
  ruName?: string;
}): Promise<{ matches: CategoryMappingMatch[]; expiresAt: string }> {
  const skuKey = normalizeSourceCategoryKey(input.platform, input.sourceCategory);
  if (!skuKey) throw new Error('来源类目为空或过短');
  const existing = await readCrowdsourcedCategoryMapping(input.platform, input.sourceCategory);
  const nowIso = new Date().toISOString();
  const merged = mergeCategoryMappingMatches(existing.matches, input, nowIso, 5);
  const expiresAt = new Date(Date.now() + CATEGORY_MAPPING_TTL_MS);
  if (merged.length > 0) {
    await prisma.ozonAnalyticsCache.create({
      data: {
        userId: input.userId,
        sku: skuKey,
        metrics: {
          platform: String(input.platform || '1688').trim().toLowerCase().slice(0, 24),
          sourceCategory: String(input.sourceCategory || '').trim().slice(0, 160),
          matches: merged,
        } as any,
        source: CATEGORY_MAPPING_SOURCE,
        expiresAt,
      },
    });
  }
  return { matches: merged.slice(0, 3), expiresAt: expiresAt.toISOString() };
}
