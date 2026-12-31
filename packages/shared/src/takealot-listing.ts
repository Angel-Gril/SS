import { z } from 'zod';
import { catalogId, catalogRevision, type CatalogVariant, type PackageMeasurements } from './catalog-workspace';

const selection = z.object({ productId: catalogId, sourceRevision: catalogRevision }).strict();

const displayText = (max: number) => z.string().trim().max(max);
const variantDraft = z.object({ variantKey: catalogId.nullable(), barcode: displayText(255) }).strict();

export const takealotCatalogContent = z.object({
  title: displayText(500),
  description: displayText(5_000),
  brand: displayText(200),
  keywords: z.array(displayText(120)).max(16),
  categoryNote: displayText(300),
  images: z.array(displayText(2_048)).max(16),
  mediaReviewed: z.boolean(),
}).strict();

export const takealotListingPreviewRequest = z.discriminatedUnion('mode', [
  selection.extend({
    mode: z.literal('catalog'), content: takealotCatalogContent,
    variants: z.array(variantDraft).min(1).max(20).refine(rows => new Set(rows.map(row => row.variantKey)).size === rows.length),
  }),
  selection.extend({
    mode: z.literal('offer'), variantKey: catalogId.nullable(),
    sellerSku: displayText(255), barcode: displayText(255),
    sellingPriceRand: z.number().finite().nullable(), rrpRand: z.number().finite().nullable(),
    catalogMatched: z.boolean(),
  }),
]);

export type TakealotListingRequest = z.infer<typeof takealotListingPreviewRequest>;
export type TakealotCatalogContent = z.infer<typeof takealotCatalogContent>;
export type TakealotIssue = { field: string; message: string };
export type TakealotPreparationSpec = {
  variantKey: string | null;
  internalSku: string;
  label: string;
  options: CatalogVariant['options'];
  packaging: PackageMeasurements;
};
type DocumentInfo = {
  format: 'ss-erp-takealot-preparation';
  version: 1;
  market: 'ZA';
  officialTemplate: false;
  productId: string;
  sourceRevision: number;
};
export type TakealotPreparationDocument = DocumentInfo & (
  | {
    mode: 'catalog';
    content: TakealotCatalogContent;
    variants: Array<TakealotPreparationSpec & { barcode: string }>;
  }
  | {
    mode: 'offer';
    sourceSpec: TakealotPreparationSpec;
    proposal: {
      barcode: string;
      sellerSku: string;
      sellingPriceRand: number;
      rrpRand: number | null;
      currency: 'ZAR';
      catalogMatch: 'seller-confirmed';
    };
  }
);
export type TakealotListingPreview = {
  mode: TakealotListingRequest['mode'];
  checked: 'local';
  sent: false;
  issues: TakealotIssue[];
  portalChecks: string[];
  exportData: TakealotPreparationDocument | null;
};
