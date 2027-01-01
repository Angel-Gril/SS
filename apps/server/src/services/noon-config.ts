import { createPrivateKey } from 'node:crypto';
import { open } from 'node:fs/promises';
import { isAbsolute } from 'node:path';
import { z } from 'zod';
import { noonMode, type NoonMode } from 'shared/noon';
import { NoonClient, NoonError } from './noon-client.js';

export const serviceAccount = z.object({
  type: z.literal('apijwt').optional(),
  key_id: z.string().min(1).max(500).regex(/^[!-~]+$/u),
  project_code: z.string().min(1).max(128).regex(/^[\w.-]+$/u),
  private_key: z.string().min(1).max(16_384),
});

function localBinding(ownerId: string) {
  const env = process.env;
  const file = env.NOON_SERVICE_ACCOUNT_FILE?.trim();
  const mode = noonMode.safeParse(env.NOON_API_MODE);
  if (env.RUNTIME_MODE !== 'local' || !ownerId || env.NOON_OWNER_USER_ID !== ownerId ||
      !mode.success || !file || !isAbsolute(file) || /^[/\\]{2}/u.test(file)) return null;
  return { file, mode: mode.data };
}

export function noonStatus(ownerId: string) {
  return { mode: localBinding(ownerId)?.mode ?? 'off' } as const;
}

// Only the local operator's own service account. SaaS seller delegation needs Noon OAuth.
export async function localNoonClient(ownerId: string, expected: NoonMode) {
  const binding = localBinding(ownerId);
  if (!binding) throw new NoonError(403, '当前账号未配置本地 Noon 只读连接');
  if (binding.mode !== expected) throw new NoonError(409, 'Noon 连接环境已变化，请刷新后重试');
  try {
    const handle = await open(binding.file, 'r');
    try {
      const stat = await handle.stat();
      if (!stat.isFile() || !stat.size || stat.size > 65_536) throw new Error();
      const bytes = Buffer.alloc(stat.size + 1);
      const read = await handle.read(bytes, 0, bytes.length, 0);
      if (read.bytesRead !== stat.size) throw new Error();
      const account = serviceAccount.parse(JSON.parse(bytes.toString('utf8', 0, read.bytesRead).replace(/^\uFEFF/u, '')));
      const key = createPrivateKey(account.private_key);
      if (key.asymmetricKeyType !== 'rsa' || (key.asymmetricKeyDetails?.modulusLength ?? 0) < 2048) throw new Error();
      return new NoonClient(account, binding.mode);
    } finally { await handle.close(); }
  } catch {
    throw new NoonError(503, 'Noon 服务账号文件不可用，请核对本机配置');
  }
}
