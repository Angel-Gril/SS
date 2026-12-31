import { z } from 'zod';
import { catalogRevision, catalogText, publicImageCandidate } from './catalog-workspace';
import { noonCategoryCode, noonSku } from './noon';

export const noonSandboxContentEndpoint = '/content/v1/product/upsert' as const;
export const noonSandboxPreviewRequest = z.object({ revision: catalogRevision }).strict();
export const noonSandboxConfirmRequest = noonSandboxPreviewRequest.extend({
  confirmation: z.string().uuid(),
  approved: z.literal(true),
}).strict();

const text = (max: number) => catalogText(max).refine(value => Boolean(value) &&
  !/<\/?[a-z!][^>]*>|https?:\/\/|www\.|[\w.+-]+@[\w.-]+\.[a-z]{2,}/iu.test(value));
const duo = (max: number) => z.object({
  values: z.tuple([
    z.object({ value: text(max).refine(value => /[A-Za-z]/u.test(value)), language: z.literal('LANGUAGE_EN') }).strict(),
    z.object({ value: text(max).refine(value => /\p{Script=Arabic}/u.test(value)), language: z.literal('LANGUAGE_AR') }).strict(),
  ]),
}).strict();

export const noonSandboxContentRequest = z.object({
  brand: text(200),
  category: noonCategoryCode,
  skus: z.array(z.object({ partner_sku: noonSku, size: text(100).optional() }).strict()).min(1).max(20),
  images: z.array(z.object({
    url: z.string().min(1).max(2048).refine(input => publicImageCandidate(input) === input),
    sort: z.number().int().min(1).max(16),
  }).strict()).min(1).max(16),
  attributes: z.object({ product_title: duo(500), long_description: duo(5000) }).strict(),
}).strict().superRefine((body, ctx) => {
  for (const [index, item] of body.skus.entries()) {
    if (body.skus.slice(0, index).some(other => other.partner_sku === item.partner_sku)) {
      ctx.addIssue({ code: 'custom', path: ['skus', index, 'partner_sku'], message: '卖家 SKU 重复' });
    }
    if (body.skus.length > 1 && (!item.size || body.skus.slice(0, index).some(other => other.size === item.size))) {
      ctx.addIssue({ code: 'custom', path: ['skus', index, 'size'], message: '多变体需要分别填写不同尺码' });
    }
  }
  for (const [index, item] of body.images.entries()) {
    if (item.sort !== index + 1 || body.images.slice(0, index).some(other => other.url === item.url)) {
      ctx.addIssue({ code: 'custom', path: ['images', index], message: '图片顺序异常或有重复地址' });
    }
  }
});
export type NoonSandboxContentBody = z.infer<typeof noonSandboxContentRequest>;

export const noonSandboxOutcome = z.discriminatedUnion('state', [
  z.object({ state: z.literal('accepted'), variantCount: z.number().int().min(0).max(20) }).strict(),
  z.object({ state: z.literal('rejected'), reason: z.enum(['schema', 'auth', 'limit']) }).strict(),
  z.object({ state: z.literal('not_sent'), reason: z.enum(['auth', 'limit', 'unavailable']) }).strict(),
  z.object({ state: z.literal('unknown') }).strict(),
]);
export type NoonSandboxOutcome = z.infer<typeof noonSandboxOutcome>;

export type NoonSandboxReceipt = (NoonSandboxOutcome | { state: 'pending' }) & { revision: number; requestedAt: number };
export type NoonSandboxResult = NoonSandboxReceipt | { state: 'not_run'; revision: number };
export type NoonSandboxIssue = { field: string; message: string };
export type NoonSandboxPreview =
  | { state: 'disabled'; revision: number }
  | { state: 'incomplete'; revision: number; issues: NoonSandboxIssue[] }
  | { state: 'existing'; revision: number; receipt: NoonSandboxReceipt }
  | {
    state: 'ready'; revision: number; confirmation: string; expiresAt: number;
    endpoint: typeof noonSandboxContentEndpoint; payload: NoonSandboxContentBody;
  };
