
import Fastify from 'fastify';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { noonRoutes } from '../routes/noon.js';

const f = vi.hoisted(() => ({ mode: 'live-readonly', client: vi.fn(), stock: vi.fn(), offer: vi.fn() }));
vi.mock('../lib/auth.js', () => ({
  authenticate: async (req: { user: unknown }) => {
    req.user = { userId: 'member', actorUserId: 'member', effectiveUserId: 'member', tokenUse: 'account_session', role: 'USER', isSubAccount: false };
  },
}));
vi.mock('../services/noon-config.js', () => ({
  localNoonClient: f.client, noonStatus: () => ({ mode: f.mode }),
}));
vi.mock('../lib/prisma.js', () => ({ prisma: {} }));

const stock = { warehouse_code: 'WH-A', partner_sku: 'EXAMPLE', qty: 5, stock_updated_at: '2027-01-01T00:00:00Z' };
const adjust = { action: 'stockAdjustment', mode: 'live-readonly', sku: 'EXAMPLE', warehouse: 'WH-A', expectedQuantity: 5, targetQuantity: 0 };

let app: ReturnType<typeof Fastify>;
beforeEach(async () => {
  vi.resetAllMocks();
  f.mode = 'live-readonly';
  f.client.mockResolvedValue({ getStock: f.stock });
  f.stock.mockResolvedValue(stock);
  app = Fastify();
  await app.register(noonRoutes, { prefix: '/api/noon' });
});
afterEach(async () => app.close());
const preview = (payload: object) => app.inject({ method: 'POST', url: '/api/noon/stock-adjustment/preview', payload });

describe('Noon 分仓库存调整预检', () => {
  it('rechecks the exact SKU/warehouse, preserves zero, and builds a never dispatched absolute update', async () => {
    const res = await preview(adjust);
    expect(res.statusCode).toBe(200);
    expect(f.stock).toHaveBeenCalledExactlyOnceWith('WH-A', 'EXAMPLE');
    expect(res.json().data).toMatchObject({
      current: 5, target: 0, delta: -5, state: 'preview', readMode: 'live-readonly',
      request: { method: 'POST', path: '/stock/v1/stock-update', body: { items: [{ warehouse_code: 'WH-A', partner_sku: 'EXAMPLE', qty: 0 }] } },
    });
  });

  it('blocks changed inventory, wrong identity and no-op adjustments', async () => {
    for (const [sample, code] of [[{ ...stock, qty: 4 }, 409], [{ ...stock, partner_sku: 'OTHER' }, 502], [{ ...stock, qty: -1 }, 502]] as const) {
      f.stock.mockResolvedValueOnce(sample);
      expect((await preview(adjust)).statusCode).toBe(code);
    }
    expect((await preview({ ...adjust, targetQuantity: 5 })).json().data).toMatchObject({ state: 'unchanged', request: null });
  });

  it('never creates an adjustment request from sandbox placeholders', async () => {
    f.mode = 'sandbox';
    expect((await preview({ ...adjust, mode: 'sandbox' })).statusCode).toBe(400);
    expect(f.client).not.toHaveBeenCalled();
  });

  it.each([{ targetQuantity: -1 }, { expectedQuantity: '5' }, { targetQuantity: 2147483648 }, { baseUrl: 'https://wrong.example.org/' }])('rejects unsafe or unbounded adjustment fields', async patch => {
    expect((await preview({ ...adjust, ...patch })).statusCode).toBe(400);
    expect(f.client).not.toHaveBeenCalled();
  });
});
