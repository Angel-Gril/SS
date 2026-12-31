import { createHash } from 'node:crypto';
import { z } from 'zod';
import { decrypt, encrypt } from '../lib/crypto.js';
import {
  takealotOffer, takealotOfferFields, takealotOfferStatus, takealotSeller,
  takealotSale, takealotStock, type TakealotPreview,
} from 'shared/takealot';

const failures = {
  TAKEALOT_CURSOR_INVALID: [400, '翻页信息不匹配或已过期，请使用同一店铺的 API Key 重新查询'],
  TAKEALOT_ACCESS_DENIED: [422, 'Takealot 拒绝访问，请核对 API Key 和店铺权限'],
  TAKEALOT_RATE_LIMITED: [429, 'Takealot 请求频率已达上限，请稍后重试'],
  TAKEALOT_TIMEOUT: [504, 'Takealot 响应超时，请稍后重试'],
  TAKEALOT_INVALID_RESPONSE: [502, 'Takealot 返回的数据格式或大小异常，请稍后重试'],
  TAKEALOT_UNAVAILABLE: [502, '暂时无法读取 Takealot 数据，请稍后重试'],
} as const;

export class TakealotError extends Error {
  readonly status: number;
  constructor(readonly code: keyof typeof failures) {
    super(failures[code][1]);
    this.status = failures[code][0];
  }
}

const apiKey = z.string().min(1).max(512).regex(/^[!-~]+$/u);
const cursor = z.string().min(1).max(6_144).optional();
export const takealotInput = z.discriminatedUnion('action', [
  z.object({ action: z.literal('seller'), apiKey }).strict(),
  z.object({ action: z.literal('offers'), apiKey, cursor, status: takealotOfferStatus.optional() }).strict(),
  z.object({ action: z.literal('sales'), apiKey, cursor, from: z.string().date(), to: z.string().date() }).strict(),
]).refine(input => {
  if (input.action !== 'sales') return true;
  const span = Date.parse(input.to) - Date.parse(input.from);
  return span >= 0 && span < 30 * 86_400_000;
});
const PAGE_SIZE = 20;
const continuation = z.string().min(1).max(2_048).regex(/^[!-~]+$/u);
const pageFields = z.object({
  continuation_token: continuation.nullish(),
  count: z.number().int().safe().nonnegative().nullish(),
});

type Access = { owner: string; actor: string; session: string };
type Input = z.infer<typeof takealotInput>;
const cursorData = z.object({
  scope: z.string(),
  seller: takealotSeller.shape.seller_id,
  token: continuation,
  expires: z.number().int(),
}).strict();

function readCursor(value: string, scope: string) {
  try {
    const result = cursorData.parse(JSON.parse(decrypt(value)));
    if (result.scope === scope && result.expires > Date.now()) return result;
  } catch { /* Never expose decoder details. */ }
  throw new TakealotError('TAKEALOT_CURSOR_INVALID');
}

const salesPage = pageFields.extend({ items: z.array(takealotSale).max(PAGE_SIZE) });
const offersPage = pageFields.extend({ items: z.array(takealotOffer).max(PAGE_SIZE) });
const MAX_BYTES = 512 * 1024;

async function readJson(response: Response): Promise<unknown> {
  if (!response.body || Number(response.headers.get('content-length')) > MAX_BYTES
    || response.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() !== 'application/json') {
    void response.body?.cancel().catch(() => {});
    throw new TakealotError('TAKEALOT_INVALID_RESPONSE');
  }
  const reader = response.body.getReader();
  const parts: Uint8Array[] = [];
  let bytes = 0;
  try {
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      bytes += part.value.byteLength;
      if (bytes > MAX_BYTES) {
        void reader.cancel().catch(() => {});
        throw new TakealotError('TAKEALOT_INVALID_RESPONSE');
      }
      parts.push(part.value);
    }
  } finally {
    reader.releaseLock();
  }
  return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(parts)));
}

const ENDPOINT = 'https://marketplace-api.takealot.com/v1/';

// Scan only the validated, bounded projection, never traverse arbitrary upstream objects.
function echoesKey(value: unknown, key: string): boolean {
  if (typeof value === 'string') return value.includes(key);
  return value !== null && typeof value === 'object' && Object.values(value).some(item => echoesKey(item, key));
}

async function readTakealot<T>(url: URL, key: string, signal: AbortSignal, schema: z.ZodType<T>): Promise<T> {
  const response = await fetch(url, {
    method: 'GET',
    headers: { Accept: 'application/json', 'X-API-Key': key, 'Cache-Control': 'no-store' },
    redirect: 'error',
    credentials: 'omit',
    signal,
  });
  if (response.status !== 200) {
    void response.body?.cancel().catch(() => {});
    if (response.status === 401 || response.status === 403) throw new TakealotError('TAKEALOT_ACCESS_DENIED');
    if (response.status === 429) throw new TakealotError('TAKEALOT_RATE_LIMITED');
    throw new TakealotError('TAKEALOT_UNAVAILABLE');
  }
  const result = schema.safeParse(await readJson(response));
  if (!result.success || echoesKey(result.data, key)) throw new TakealotError('TAKEALOT_INVALID_RESPONSE');
  return result.data;
}

export async function previewTakealot(input: Input, access: Access): Promise<TakealotPreview> {
  // Keep the platform token opaque. Only a digest of the account, session and request is encrypted with it.
  const scope = createHash('sha256').update(JSON.stringify(['takealot-v1', access, { ...input, cursor: undefined }])).digest('hex');
  const previous = input.action !== 'seller' && input.cursor ? readCursor(input.cursor, scope) : undefined;
  const signal = AbortSignal.timeout(12_000);
  const identity = new URL('seller', ENDPOINT);
  for (const field of Object.keys(takealotSeller.shape)) identity.searchParams.append('fields', field);
  const seller = await readTakealot(identity, input.apiKey, signal, takealotSeller);
  if (input.action === 'seller') return { action: input.action, seller };

  if (previous && previous.seller !== seller.seller_id) throw new TakealotError('TAKEALOT_CURSOR_INVALID');
  const url = new URL(input.action, ENDPOINT);
  if (previous) url.searchParams.set('continuation_token', previous.token);
  const nextCursor = (token?: string | null) => {
    if (!token) return null;
    if (token === previous?.token) throw new TakealotError('TAKEALOT_INVALID_RESPONSE');
    return encrypt(JSON.stringify({ scope, seller: seller.seller_id, token, expires: Date.now() + 10 * 60_000 }));
  };
  url.searchParams.set('limit', String(PAGE_SIZE));
  url.searchParams.set('include_count', 'true');
  if (input.action === 'sales') {
    url.searchParams.set('order_date__gte', input.from);
    url.searchParams.set('order_date__lte', input.to);
    for (const field of Object.keys(takealotSale.shape)) url.searchParams.append('fields', field);
    const page = await readTakealot(url, input.apiKey, signal, salesPage);
    return { action: input.action, seller, items: page.items, count: page.count ?? null, nextCursor: nextCursor(page.continuation_token) };
  }
  if (input.status) url.searchParams.set('status', input.status);
  for (const field of Object.keys(takealotOfferFields.shape)) url.searchParams.append('fields', field);
  for (const field of Object.keys(takealotStock.shape)) url.searchParams.append('expands', field);
  const page = await readTakealot(url, input.apiKey, signal, offersPage);
  return { action: input.action, seller, items: page.items, count: page.count ?? null, nextCursor: nextCursor(page.continuation_token) };
}
