import { Prisma } from '@prisma/client';

export const DOMESTIC_SOURCE_PLATFORMS = ['1688', 'pdd', 'taobao', 'tmall', 'xianyu', 'goofish'];

function escapePostgresLike(value: string): string {
  return value.replace(/[\\%_]/g, '\\$&');
}

export function visibleSupplyGoodsWhereSql(input: {
  userId: string;
  status?: string;
  sourceGroup?: string;
  search?: string;
}): Prisma.Sql {
  const conditions: Prisma.Sql[] = [
    Prisma.sql`user_id = ${input.userId}`,
    Prisma.sql`coalesce((metadata->>'ephemeralListing')::boolean, false) is not true`,
  ];
  if (input.status) {
    conditions.push(Prisma.sql`status = ${input.status}`);
  }
  if (input.sourceGroup === 'source') {
    conditions.push(Prisma.sql`source_platform in (${Prisma.join(DOMESTIC_SOURCE_PLATFORMS)})`);
  } else if (input.sourceGroup === 'ozon') {
    conditions.push(Prisma.sql`source_platform = ${'ozon'}`);
  }
  if (input.search) {
    const pattern = `%${escapePostgresLike(input.search)}%`;
    conditions.push(Prisma.sql`(
      title ilike ${pattern} escape '\\'
      or sku ilike ${pattern} escape '\\'
      or source_product_id ilike ${pattern} escape '\\'
    )`);
  }
  return Prisma.join(conditions, ' AND ');
}

export function isEphemeralListingMetadata(value: unknown) {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value) && 'ephemeralListing' in value && value.ephemeralListing === true);
}
