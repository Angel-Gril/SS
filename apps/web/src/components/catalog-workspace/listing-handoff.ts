import type { CatalogProduct } from 'shared/catalog-workspace';

const idPattern = /^[A-Za-z0-9_-]{1,100}$/u;
const reservedIds = new Set(['source-shops', 'sources', 'market-read']);
const validId = (id: string) => idPattern.test(id) && !reservedIds.has(id);
const validRevision = (n: number) => Number.isSafeInteger(n) && n >= 1 && n <= 2_147_483_646;
export type CatalogListingHandoff =
  | { kind: 'none' | 'invalid' }
  | { kind: 'valid'; productId: string; sourceRevision: number };

export function catalogListingHref(platform: 'noon' | 'yandex', product: Pick<CatalogProduct, 'id' | 'revision'>) {
  if ((platform !== 'noon' && platform !== 'yandex') || !validId(product.id) || !validRevision(product.revision)) return null;
  const query = new URLSearchParams({ productId: product.id, sourceRevision: String(product.revision) });
  return '/' + platform + '/listings?' + query;
}

export function readCatalogListingHandoff(params: Pick<URLSearchParams, 'keys' | 'get'>): CatalogListingHandoff {
  const keys = [...params.keys()];
  if (!keys.length) return { kind: 'none' };
  const productId = params.get('productId');
  const revision = params.get('sourceRevision');
  if (keys.length !== 2 || !productId || !validId(productId) || !revision || !/^[1-9]\d{0,9}$/u.test(revision)) {
    return { kind: 'invalid' };
  }
  const sourceRevision = Number(revision);
  return validRevision(sourceRevision) ? { kind: 'valid', productId, sourceRevision } : { kind: 'invalid' };
}
