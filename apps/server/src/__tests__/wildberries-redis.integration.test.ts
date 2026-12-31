import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';

const redisUrl = process.env.WB_VERIFY_REDIS_URL;
const run = redisUrl ? it : it.skip;
let state: typeof import('../lib/redis.js') | undefined;
let preview: typeof import('../services/wildberries-client.js').previewWildberries;
beforeAll(async () => {
  if (!redisUrl) return;
  const parsed = new URL(redisUrl);
  if (parsed.protocol !== 'redis:' || parsed.hostname !== '127.0.0.1' || !parsed.port || parsed.port === '6379') {
    throw new Error('WB_VERIFY_REDIS_URL must identify an isolated Redis on a non-default loopback port');
  }
  vi.stubEnv('REDIS_URL', redisUrl);
  vi.stubEnv('REDIS_DISABLED', '0');
  vi.stubEnv('RUNTIME_MODE', 'local');
  vi.stubEnv('WB_ENABLE_SANDBOX_WRITES', '1');
  state = await import('../lib/redis.js');
  ({ previewWildberries: preview } = await import('../services/wildberries-client.js'));
  await state.redis.ping();
});
afterAll(async () => {
  if (state) await state.redis.quit();
  vi.unstubAllEnvs();
});

run('reopens a sandbox receipt through its original account, proves one send, and keeps Redis keys free of tokens', async () => {
  if (!state) throw new Error('Isolated Redis is required');
  const sid = randomUUID(), tenant = randomUUID(), actor = randomUUID();
  const token = ['fixture', Buffer.from(JSON.stringify({
    sid, exp: Math.floor(Date.now() / 1000) + 300, acc: 2, t: true,
  })).toString('base64url'), 'fixture'].join('.');
  const cred = { region: 'cn', environment: 'sandbox', token };
  let quantity = 2;
  let writes = 0;
  const warehouse = 8123, chrtId = 58128;
  const upstream = vi.fn(async (href: string, opts?: RequestInit) => {
    const url = new URL(href);
    expect(url.origin).toBe('https://marketplace-api-sandbox.wildberries.cn');
    if (url.pathname === '/api/v3/warehouses') return Response.json([
      { id: warehouse, name: 'Fixture', deliveryType: 1, isProcessing: false, isDeleting: false },
    ]);
    expect(url.pathname).toBe('/api/v3/stocks/' + warehouse);
    if (opts?.method === 'PUT') {
      writes++;
      quantity = 7;
      throw new Error('lost receipt after synthetic write');
    }
    return Response.json({ stocks: [{ chrtId, amount: quantity }] });
  });
  vi.stubGlobal('fetch', upstream);
  try {
    const plan = await preview({ ...cred, operation: 'preview-stock-change', warehouseId: warehouse, chrtId, expectedAmount: 2, amount: 7 }, { tenant, actor });
    expect(plan).toMatchObject({ kind: 'change-preview', changeId: expect.any(String) });
    if (plan.kind !== 'change-preview' || !plan.changeId) throw new Error('Expected a receipt');
    const lookup = { ...cred, change: 'stock', changeId: plan.changeId };
    await new Promise(resolve => setTimeout(resolve, 1100));
    const submitted = await preview({ ...lookup, operation: 'confirm-change', confirm: true }, { tenant, actor });
    expect(submitted).toMatchObject({ kind: 'change-result', state: 'unknown' });
    await expect(preview({ ...lookup, operation: 'inspect-change' }, { tenant, actor: randomUUID() })).rejects.toMatchObject({ status: 404 });
    expect(await preview({ ...lookup, operation: 'confirm-change', confirm: true }, { tenant, actor })).toEqual(submitted);
    const receiptKey = 'wb-sandbox-change:attempt:' + plan.changeId;
    expect(await state.redis.pttl(receiptKey)).toBeGreaterThan(0);
    const ticket = await state.redis.get('wb-sandbox-change:ticket:' + plan.changeId);
    expect(ticket).not.toContain(token);
    await new Promise(resolve => setTimeout(resolve, 1100));
    expect(await preview({ ...lookup, operation: 'inspect-change' }, { tenant, actor })).toMatchObject({ kind: 'change-result', state: 'verified' });
    expect(JSON.parse(await state.redis.get(receiptKey)).result.state).toBe('verified');
    expect(writes).toBe(1);
  } finally {
    vi.unstubAllGlobals();
  }
}, 15_000);
