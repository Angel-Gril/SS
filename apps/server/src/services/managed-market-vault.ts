import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { z } from 'zod';
import { MarketReadError } from './market-read-contract.js';

export class ManagedMarketFailure extends Error {
  constructor(readonly status: 400 | 403 | 404 | 409 | 429 | 503, message: string) { super(message); }
}

const profile = z.object({
  ownerUserId: z.string().min(1).max(100).regex(/^[a-z0-9_-]+$/iu),
  platform: z.enum(['noon', 'wildberries', 'takealot']),
  name: z.string().trim().min(1).max(80).regex(/^[\p{L}\p{N} ()（）._·-]+$/u),
  intervalMinutes: z.number().int().min(15).max(1440).default(60),
  source: z.record(z.unknown()),
  connectionId: z.string().uuid().optional(),
  revision: z.number().int().min(1).max(2147483646).optional(),
}).strict().refine(item => Boolean(item.connectionId) === Boolean(item.revision));

export function parseManagedImport(raw: unknown, platform: string) {
  const checked = profile.safeParse(raw);
  if (!checked.success || checked.data.platform !== platform || Buffer.byteLength(JSON.stringify(checked.data), 'utf8') > 65536) {
    throw new ManagedMarketFailure(400, '请核对连接配置、平台、版本与允许的文件大小');
  }
  return checked.data;
}

function vaultKey() {
  const encoded = process.env.MARKET_CONNECTIONS_KEY ?? '';
  const key = Buffer.from(encoded, 'base64');
  if (key.length !== 32 || encoded !== key.toString('base64') || key.every(byte => byte === key[0])) {
    throw new ManagedMarketFailure(503, '缺少有效的独立托管密钥');
  }
  return key;
}

export function managedEnabled() {
  if (process.env.RUNTIME_MODE !== 'local' || process.env.MARKET_CONNECTIONS_ENABLED !== '1' ||
      ['1', 'true'].includes(process.env.REDIS_DISABLED ?? '') || !process.env.REDIS_URL?.trim()) return false;
  try { vaultKey(); return true; } catch { return false; }
}
export function managedAutomatic() {
  return managedEnabled() && process.env.MARKET_CONNECTIONS_AUTOMATIC === '1';
}
export function requireManaged() {
  if (!managedEnabled()) throw new ManagedMarketFailure(503, '本机多连接同步未配置或已停用');
}

export type SourceContext = {
  ownerUserId: string; platform: string; id: string; credentialRevision: number; scopeKey: string; identityKey: string;
};

function aad(ctx: SourceContext) {
  return Buffer.from(JSON.stringify(['ss-erp:market-source:v1', ctx.platform, 'local', ctx.ownerUserId, ctx.id,
    ctx.identityKey, ctx.scopeKey, ctx.credentialRevision]), 'utf8');
}

export function sealSource(ctx: SourceContext, value: unknown) {
  const key = vaultKey();
  const nonce = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, nonce);
  cipher.setAAD(aad(ctx));
  const ciphertext = Buffer.concat([cipher.update(JSON.stringify(value), 'utf8'), cipher.final()]);
  return 'v1.' + Buffer.concat([nonce, cipher.getAuthTag(), ciphertext]).toString('base64');
}

export function openSource(ctx: SourceContext, sealed: string): unknown {
  try {
    if (!sealed.startsWith('v1.') || sealed.length > 90_000) throw Error();
    const bytes = Buffer.from(sealed.slice(3), 'base64');
    if (bytes.length <= 28 || bytes.toString('base64') !== sealed.slice(3)) throw Error();
    const decipher = createDecipheriv('aes-256-gcm', vaultKey(), bytes.subarray(0, 12));
    decipher.setAAD(aad(ctx));
    decipher.setAuthTag(bytes.subarray(12, 28));
    return JSON.parse(Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString('utf8'));
  } catch { throw new MarketReadError('invalid'); }
}

const row = z.object({
  key: z.string().min(1).max(255),
  sellerSku: z.string().max(255).optional(),
  title: z.string().max(1024).optional(),
  price: z.number().finite().nonnegative().nullish(),
  currency: z.string().regex(/^[A-Z]{3}$/u).optional(),
  stock: z.number().int().nonnegative().max(2147483647).nullish(),
  warehouse: z.string().max(128).optional(),
  state: z.string().max(64).optional(),
});
const snapshot = z.object({
  rows: z.array(row).max(200).refine(rows => new Set(rows.map(item => item.key)).size === rows.length),
  hasMore: z.boolean(),
});

export function snapshotValue(value: unknown, at = new Date()) {
  const parsed = snapshot.safeParse(value);
  if (!parsed.success || Buffer.byteLength(JSON.stringify(parsed.data), 'utf8') > 524288) throw new MarketReadError('invalid-response');
  const { rows, hasMore } = parsed.data;
  const partial = hasMore || rows.some(item => item.stock === null || item.price === null);
  return { rows, hasMore, at: at.toISOString(), coverage: partial ? 'partial' as const : 'complete' as const };
}
