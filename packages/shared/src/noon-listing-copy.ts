
import { z } from 'zod';
import { catalogRevision, catalogText } from './catalog-workspace';
import { noonMarket } from './noon-listing';

export const NOON_COPY_PROMPT_CONTRACT = 'noon-listing-copy/v1';
export const noonCopyLanguage = z.enum(['en', 'ar']);
export type NoonCopyLanguage = z.infer<typeof noonCopyLanguage>;
export const noonCopyLanguages = { en: '英语', ar: '阿拉伯语' } as const;

const hexDigest = z.string().regex(/^[a-f0-9]{64}$/u);
export const noonCopyRequest = z.object({ revision: catalogRevision, language: noonCopyLanguage }).strict();
export const noonCopyResultRequest = noonCopyRequest.extend({ digest: hexDigest });
export const noonCopyGenerateRequest = noonCopyResultRequest.extend({ providerDigest: hexDigest, approved: z.literal(true) });

export const noonCopyContent = z.object({
  title: catalogText(200).refine(Boolean),
  description: catalogText(1800).refine(Boolean),
  keywords: z.array(catalogText(100).refine(Boolean)).max(12),
}).strict();
export type NoonCopyContent = z.infer<typeof noonCopyContent>;
export type NoonCopyContext = {
  revision: number;
  sourceRevision: number;
  language: NoonCopyLanguage;
  market: z.infer<typeof noonMarket>;
  category: string;
  facts: { title: string; description: string; brand: string };
  digest: string;
};
export type NoonCopyPreview = NoonCopyContext & {
  available: boolean;
  recipient?: { hostname: string; digest: string };
  prompt: string;
};
export const noonCopyReceipt = noonCopyResultRequest.extend({
  sourceRevision: catalogRevision,
  market: noonMarket,
  copy: noonCopyContent,
});
export type NoonCopyCandidate = z.infer<typeof noonCopyReceipt> & { replayed: boolean };
export type NoonCopyResult = { state: 'missing' } | { state: 'ready'; result: NoonCopyCandidate };
