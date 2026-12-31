import { catalogId, catalogRevision, type CatalogProduct } from 'shared/catalog-workspace';

export const TAKEALOT_LISTING_PAGE = '/takealot/listings';

type Target = { productId: string; sourceRevision: number };
type Selection = { kind: 'none' } | { kind: 'invalid' } | { kind: 'valid'; target: Target };

export function listingLink(product: Pick<CatalogProduct, 'id' | 'revision'>): string | null {
  if (!catalogId.safeParse(product.id).success || !catalogRevision.safeParse(product.revision).success) return null;
  const params = new URLSearchParams({ productId: product.id, sourceRevision: String(product.revision) });
  return TAKEALOT_LISTING_PAGE + '?' + params.toString();
}

export function parseListingSelection(params: Pick<URLSearchParams, 'entries'>): Selection {
  const entries = [...params.entries()];
  if (entries.length === 0) return { kind: 'none' };
  const accepted = new Map(entries);
  const id = catalogId.safeParse(accepted.get('productId'));
  const revision = accepted.get('sourceRevision');
  if (entries.length !== 2 || !id.success || !revision || !/^[1-9]\d{0,9}$/u.test(revision)) return { kind: 'invalid' };
  const sourceRevision = catalogRevision.safeParse(Number(revision));
  return sourceRevision.success ? { kind: 'valid', target: { productId: id.data, sourceRevision: sourceRevision.data } } : { kind: 'invalid' };
}

export const listingReadOptions = { timeoutMs: 10_000, noCache: true, cache: 'no-store', redirect: 'error' } as const;

type ReadOptions = typeof listingReadOptions & { headers: { 'x-catalog-owner-id': string }; signal: AbortSignal };
type Outcome = { kind: 'ready'; product: CatalogProduct } | { kind: 'unavailable' | 'cancelled' | 'account-changed' };

export async function readListingSelection(target: Target, owner: string, signal: AbortSignal, access: {
  get: (path: string, options: ReadOptions) => Promise<{ code: number | string; data?: CatalogProduct }>;
  account: (signal: AbortSignal) => Promise<string | null>;
}): Promise<Outcome> {
  if (signal.aborted) return { kind: 'cancelled' };
  try {
    const response = await access.get('/api/catalog-workspace/' + encodeURIComponent(target.productId), {
      ...listingReadOptions, headers: { 'x-catalog-owner-id': owner }, signal,
    });
    if (signal.aborted) return { kind: 'cancelled' };
    const product = response.data;
    if (response.code !== 1 || product?.id !== target.productId || product.revision !== target.sourceRevision) {
      return { kind: 'unavailable' };
    }
    const current = await access.account(signal);
    if (signal.aborted) return { kind: 'cancelled' };
    return current === owner ? { kind: 'ready', product } : { kind: 'account-changed' };
  } catch {
    return { kind: signal.aborted ? 'cancelled' : 'unavailable' };
  }
}
