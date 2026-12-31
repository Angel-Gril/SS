import { catalogId, catalogRevision, type CatalogProduct } from 'shared/catalog-workspace';

type RequestedProduct = { kind: 'product'; productId: string; revision: number };
export type WbListingSource = { kind: 'manual' } | { kind: 'invalid' } | RequestedProduct;
type Query = Pick<URLSearchParams, 'keys' | 'getAll'>;

// These static GET paths share the product detail prefix.
const reserved = new Set(['source-shops', 'sources', 'market-read']);
const usableId = (input: unknown): input is string => catalogId.safeParse(input).success
  && !reserved.has(input as string);

export function wbListingHref(product: Pick<CatalogProduct, 'id' | 'revision'>) {
  if (!usableId(product.id) || !catalogRevision.safeParse(product.revision).success) return null;
  const query = new URLSearchParams({ productId: product.id, sourceRevision: String(product.revision) });
  return '/wildberries/listings?' + query;
}

export function parseWbListingSource(query: Query): WbListingSource {
  const keys = Array.from(query.keys());
  if (!keys.length) return { kind: 'manual' };
  if (keys.length !== 2 || !keys.includes('productId') || !keys.includes('sourceRevision')) return { kind: 'invalid' };
  const productId = query.getAll('productId')[0];
  const revision = query.getAll('sourceRevision')[0] ?? '';
  if (!usableId(productId) || !/^[1-9]\d{0,9}$/u.test(revision) || !catalogRevision.safeParse(Number(revision)).success) {
    return { kind: 'invalid' };
  }
  return { kind: 'product', productId, revision: Number(revision) };
}

export function matchingWbListingSource<T extends Pick<CatalogProduct, 'id' | 'revision'>>(
  record: T | null | undefined, source: RequestedProduct,
): T | null {
  return record?.id === source.productId && record.revision === source.revision ? record : null;
}
