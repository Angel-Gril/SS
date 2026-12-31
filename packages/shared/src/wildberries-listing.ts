import { z } from 'zod';
import { catalogId, catalogRevision, catalogText, type PackageMeasurements } from './catalog-workspace';
import { wildberriesId, wildberriesPageSize } from './wildberries-preview';

const searchText = catalogText(80).refine(value => !/[\p{Cc}\p{Cf}]|https?:|www\.|@|(?:\d[\s().-]*){10,}|[\w-]+\.[\w-]+\.[\w-]+/iu.test(value));
export const wbSubjectSearch = z.object({
  name: searchText.optional(),
  parentId: wildberriesId.optional(),
  offset: z.number().int().min(0).max(980).multipleOf(wildberriesPageSize).default(0),
}).strict().refine(args => args.parentId !== undefined || Array.from(args.name ?? '').length >= 2);

const wbSubjectTarget = z.object({
  subjectId: wildberriesId, parentId: wildberriesId, search: wbSubjectSearch,
}).strict().refine(value => value.search.parentId === undefined || value.search.parentId === value.parentId);

const attributeValue = z.union([z.array(catalogText(250).refine(Boolean)).max(20), z.number().finite(), catalogText(250), z.array(z.number().finite()).max(20)]);
const attributeInput = z.object({ id: wildberriesId, value: attributeValue }).strict();

export const wbListingDraft = z.object({
  title: catalogText(500),
  description: catalogText(5500),
  vendorCode: catalogText(255),
  brand: catalogText(255),
  sizeApplies: z.boolean().nullable(),
  technicalSize: catalogText(80),
  russianSize: catalogText(80),
  barcode: catalogText(100),
  packagingReviewed: z.boolean(),
  coverIndex: z.number().int().min(0).max(15).nullable(),
  mediaReviewed: z.boolean(),
  attributes: z.array(attributeInput).max(80),
}).strict();

const connection = z.object({
  region: z.enum(['cn', 'ru']),
  environment: z.enum(['sandbox', 'live']),
  token: z.string().trim().min(1).max(8192),
}).strict();
export const wbListingRequest = z.discriminatedUnion('operation', [
  connection.extend({ operation: z.literal('parents') }),
  connection.extend({ operation: z.literal('subjects'), search: wbSubjectSearch }),
  connection.extend({ operation: z.literal('attributes'), target: wbSubjectTarget }),
  connection.extend({
    operation: z.literal('preflight'), target: wbSubjectTarget, productId: catalogId, revision: catalogRevision,
    variantKey: catalogId.nullable(), draft: wbListingDraft,
  }),
]);

const ruleText = z.string().trim().min(1).max(300);
export const wbParent = z.object({ id: wildberriesId, name: ruleText, isVisible: z.boolean() });
export const wbSubject = z.object({ subjectID: wildberriesId, parentID: wildberriesId, subjectName: ruleText, parentName: ruleText });
export const wbAttributeRule = z.object({
  charcID: wildberriesId, subjectID: wildberriesId, name: ruleText, required: z.boolean(),
  unitName: z.string().trim().max(64), maxCount: z.number().int().min(0).max(10_000), charcType: z.number().int().nonnegative().max(999),
  existNamedField: z.boolean().optional(), hasFilter: z.boolean().optional(), popular: z.boolean().optional(), isVariable: z.boolean().optional(),
});

export type WbSubjectSearch = z.infer<typeof wbSubjectSearch>;
export type WbSubjectTarget = z.infer<typeof wbSubjectTarget>;
export type WbListingDraft = z.infer<typeof wbListingDraft>;
export type WbListingRequest = z.infer<typeof wbListingRequest>;
export type WbParent = z.infer<typeof wbParent>;
export type WbSubject = z.infer<typeof wbSubject>;
export type WbAttributeRule = z.infer<typeof wbAttributeRule>;
export type WbListingIssue = { level: 'error' | 'review' | 'notice'; code: string; label: string; field?: string };
export type WbListingResult =
  | { kind: 'parents'; rows: WbParent[] }
  | { kind: 'subjects'; rows: WbSubject[]; nextOffset: number | null }
  | { kind: 'attributes'; subject: WbSubject; rules: WbAttributeRule[] }
  | {
    kind: 'preflight'; previewOnly: true; checkedAt: string; region: WbListingRequest['region']; environment: WbListingRequest['environment'];
    source: { id: string; revision: number; variantKey: string | null; variantLabel: string | null };
    subject: WbSubject; rules: WbAttributeRule[]; draft: WbListingDraft; structure: 'ready' | 'blocked';
    package: { source: PackageMeasurements; wb: { length: number; width: number; height: number; weightBrutto: number } | null };
    cover: { index: number; url: string; inspected: false } | null;
    issues: WbListingIssue[];
  };
