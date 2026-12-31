
import { z } from 'zod';

export const catalogId = z.string().min(1).max(100).regex(/^[A-Za-z0-9_-]+$/);
export const catalogRevision = z.number().int().min(1).max(2_147_483_646);
export const pageLimit = 20;
export const catalogText = (max: number) => z.string().trim().max(max)
  .refine(value => !/[\p{Cc}\p{Cf}]/u.test(value.replace(/[\r\n\t]/gu, ''))
    && !/<\/?[a-z!][^>]*>/iu.test(value));
export const packageMeasurements = z.object({
  lengthMm: z.number().finite().positive().max(100_000).nullable(),
  widthMm: z.number().finite().positive().max(100_000).nullable(),
  heightMm: z.number().finite().positive().max(100_000).nullable(),
  weightG: z.number().finite().positive().max(1_000_000).nullable(),
}).strict();
export type PackageMeasurements = z.infer<typeof packageMeasurements>;
export const emptyPackage: PackageMeasurements = { lengthMm: null, widthMm: null, heightMm: null, weightG: null };
export const catalogVariant = z.object({
  key: catalogId,
  internalSku: catalogText(120),
  label: catalogText(200).refine(Boolean),
  packaging: packageMeasurements,
  options: z.array(z.object({ name: catalogText(50).refine(Boolean), value: catalogText(100).refine(Boolean) }).strict()).max(12),
}).strict().refine(row => new Set(row.options.map(option => option.name.normalize('NFKC').toLowerCase())).size === row.options.length);
export type CatalogVariant = z.infer<typeof catalogVariant>;
export const catalogVariants = z.array(catalogVariant).max(20).refine(rows => {
  const skus = rows.map(row => row.internalSku.normalize('NFKC').toLowerCase()).filter(Boolean);
  return new Set(rows.map(row => row.key)).size === rows.length && new Set(skus).size === skus.length;
});
export const catalogImages = z.array(z.string().trim().min(1).max(2048).refine(v => !!publicImageCandidate(v)))
  .max(16).refine(rows => new Set(rows.map(publicImageCandidate)).size === rows.length);
export const catalogItemInput = z.object({
  title: catalogText(500).refine(Boolean),
  description: catalogText(5000).optional(),
  brand: catalogText(200).optional(),
  internalSku: catalogText(120).optional(),
  packaging: packageMeasurements.optional(),
  variants: catalogVariants.optional(),
  images: catalogImages.optional(),
}).strict();
export const updateCatalogItem = catalogItemInput.extend({ revision: catalogRevision });
export const catalogSnapshotImport = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('capture'), id: catalogId }).strict(),
  z.object({ kind: z.literal('shop'), id: catalogId, shopId: catalogId }).strict(),
]);
export const catalogListQuery = z.object({
  search: catalogText(120).optional(),
  after: catalogId.optional(),
  limit: z.string().regex(/^(?:[1-9]|1[0-9]|20)$/).transform(Number).optional(),
}).strict();
export const catalogSourceQuery = catalogListQuery.extend({
  source: z.enum(['capture', 'shop']),
  shopId: catalogId.optional(),
}).refine(row => (row.source === 'shop') === Boolean(row.shopId));
export type CatalogItemInput = z.infer<typeof catalogItemInput>;
export type CatalogSnapshotImport = z.infer<typeof catalogSnapshotImport>;
export type CatalogListQuery = z.infer<typeof catalogListQuery>;
export type CatalogHints = { category: string[]; options: Array<{ name: string; values: string[] }>; images: number; variants: number };
export type CatalogProduct = Required<CatalogItemInput> & {
  id: string; revision: number;
  origin: { type: 'manual' | 'capture' | 'shop'; label: string | null; observedAt: string | null };
  hints: CatalogHints; updatedAt: string;
};
export type CatalogSourceShop = { id: string; name: string; platform: string };
export type CatalogSourceItem = { id: string; title: string; sku: string | null; label: string | null; observedAt: string };
export type CatalogPage<T> = { rows: T[]; next: string | null };

export function publicImageCandidate(raw: string): string | null {
  try {
    if (/[\s\\\p{Cc}\p{Cf}]/u.test(raw) || raw.includes('?') || raw.includes('#')) return null;
    const url = new URL(raw);
    // Just a format check for preview. No address is fetched automatically.
    if (url.protocol !== 'https:' || url.username || url.password || url.port || url.hash || url.search
      || !/^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,63}$/i.test(url.hostname)
      || /\.(?:local|localhost|internal|test|invalid|example|onion)$/i.test(url.hostname)
      || !/\.(?:png|jpe?g|webp)$/i.test(url.pathname)) return null;
    return url.href;
  } catch { return null; }
}
