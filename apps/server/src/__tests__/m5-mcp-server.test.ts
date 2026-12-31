import Fastify from 'fastify';
import { describe, expect, it, vi } from 'vitest';

const { mockConfigFind, mockConfigUpsert, mockShopFind } = vi.hoisted(() => ({
  mockConfigFind: vi.fn(),
  mockConfigUpsert: vi.fn(),
  mockShopFind: vi.fn(),
}));

vi.mock('../lib/prisma.js', () => ({
  prisma: {
    systemConfig: { findUnique: mockConfigFind, upsert: mockConfigUpsert },
    shop: { findMany: mockShopFind },
    user: { findUnique: vi.fn(async ({ where }) => where.id === 'user-1'
      ? { status: 'ACTIVE', role: 'USER', isSuperAdmin: false, membershipTier: 'FREE', membershipExpiresAt: null } : null) },
  },
}));

vi.mock('../lib/auth.js', () => ({
  authenticate: async (req: any) => { req.user = { userId: 'user-1', role: 'USER' }; },
}));

import { hashMcpToken, mcpRoutes } from '../routes/mcp.js';

describe('Stage M5 Streamable HTTP MCP Server', () => {
  it('rejects missing bearer token and responds to initialize + tools/list with valid hashed token', async () => {
    const rawToken = 'ss_mcp_0123456789abcdef0123456789abcdef0123456789abcdef';
    const keyList = {
      key: 'mcp_api_keys_v1',
      value: JSON.stringify([{
        id: 'key-1',
        userId: 'user-1',
        label: 'Claude Code',
        prefix: 'ss_mcp_0123456...',
        keyHash: hashMcpToken(rawToken),
        shopIds: [],
        scopes: ['read:shops'],
        createdAt: new Date().toISOString(),
        expiresAt: null,
        revokedAt: null,
        requestCount: 0,
        lastUsedAt: null,
      }]),
    };
    mockConfigFind.mockImplementation(async ({ where }) => where.key === keyList.key ? keyList : null);
    mockConfigUpsert.mockResolvedValue({});

    const app = Fastify();
    await app.register(mcpRoutes, { prefix: '/api/mcp' });
    try {
      const unauth = await app.inject({
        method: 'POST',
        url: '/api/mcp',
        payload: { jsonrpc: '2.0', id: 1, method: 'tools/list' },
      });
      expect(unauth.statusCode).toBe(401);

      const initRes = await app.inject({
        method: 'POST',
        url: '/api/mcp',
        headers: { Authorization: `Bearer ${rawToken}` },
        payload: { jsonrpc: '2.0', id: 2, method: 'initialize' },
      });
      expect(initRes.statusCode).toBe(200);
      expect(initRes.json().result.serverInfo.name).toBe('ss-erp-mcp');

      const toolsRes = await app.inject({
        method: 'POST',
        url: '/api/mcp',
        headers: { Authorization: `Bearer ${rawToken}` },
        payload: { jsonrpc: '2.0', id: 3, method: 'tools/list' },
      });
      expect(toolsRes.statusCode).toBe(200);
      expect(toolsRes.json().result.tools.map((t: any) => t.name)).toContain('list_shops');
    } finally {
      await app.close();
    }
  });
});
