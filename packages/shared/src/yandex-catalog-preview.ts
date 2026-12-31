import { z } from 'zod';
import { catalogId, catalogRevision, catalogText, publicImageCandidate } from './catalog-workspace';

const id = z.number().int().positive().safe();
const unique = <T>(items: T[]) => new Set(items).size === items.length;
export const yandexLibraryTarget = z.object({
  offerId: z.string().max(255).refine(v => v.trim() === v && !/[\p{Cc}\p{Cf}]/u.test(v)),
  name: catalogText(256),
  description: catalogText(6000),
  vendor: catalogText(200),
  marketCategoryId: id.nullish(),
  barcodes: z.array(z.string().regex(/^\d{8,32}$/u)).max(100).refine(unique),
  pictures: z.array(z.string().min(1).max(2048).refine(v => publicImageCandidate(v) === v)).max(30).refine(unique),
  imagesReviewed: z.boolean(),
  parameterValues: z.array(z.object({
    parameterId: id, value: catalogText(5000).refine(Boolean), valueId: id.optional(), unitId: id.optional(),
  }).strict()).max(300),
}).strict();
export const yandexLibraryPreviewRequest = z.object({
  productId: catalogId, sourceRevision: catalogRevision, variantKey: catalogId.optional(),
  target: yandexLibraryTarget.optional(), verifyCategory: z.boolean().default(false),
}).strict().refine(row => !row.verifyCategory || !!row.target?.marketCategoryId);

export type YandexLibraryTarget = z.infer<typeof yandexLibraryTarget>;
export type YandexLibraryPreviewRequest = z.infer<typeof yandexLibraryPreviewRequest>;
export type YandexLibraryMeasurements = { length: number; width: number; height: number; weight: number };
export type YandexLibraryPreview = {
  checked: 'local' | 'official';
  target: YandexLibraryTarget;
  missing: string[];
  measurements: YandexLibraryMeasurements | null;
  packet: null | {
    method: 'POST'; path: string; body: {
      offerMappings: Array<{ offer: Omit<YandexLibraryTarget, 'marketCategoryId' | 'imagesReviewed' | 'parameterValues'> & {
        marketCategoryId: number; weightDimensions: YandexLibraryMeasurements;
        parameterValues?: YandexLibraryTarget['parameterValues'];
      } }>;
    };
  };
};
