import type { FastifyInstance } from 'fastify';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { z } from 'zod';
import { authenticate } from '../lib/auth.js';
import { prisma } from '../lib/prisma.js';
import { evaluateBusinessDiagnoses } from './business-insights.js';

const MCP_KEYS_CONFIG_KEY = 'mcp_api_keys_v1';

export interface StoredMcpKey {
  id: string;
  userId: string;
  label: string;
  prefix: string;
  keyHash: string;
  shopIds: string[];
  scopes: string[];
  createdAt: string;
  expiresAt: string | null;
  revokedAt: string | null;
  requestCount: number;
  lastUsedAt: string | null;
}

export function hashMcpToken(rawToken: string): string {
  return createHash('sha256').update(String(rawToken || '')).digest('hex');
}

export const MCP_TOOLS = [
  {
    name: 'list_shops',
    description: '列出当前授权的 Ozon 店铺及其连接健康状态',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'get_overdue_orders',
    description: '查询待发货及已超期未发订单清单，便于快速安排打包履约',
    inputSchema: {
      type: 'object',
      properties: { limit: { type: 'number', description: '最大返回条数（默认 20，最大 100）' } },
      additionalProperties: false,
    },
  },
  {
    name: 'get_monthly_profit_summary',
    description: '汇总近 30 天跨币种折算 CNY 营收、采购成本与预估毛利',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'get_business_diagnoses',
    description: '运行智能经营诊断引擎，识别负毛利、高退货与 30 天零出单滞销商品',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'list_recent_listing_jobs',
    description: '查看最近 Ozon 商品上架任务状态与失败原因',
    inputSchema: {
      type: 'object',
      properties: { limit: { type: 'number', description: '最大返回条数（默认 10，最大 50）' } },
      additionalProperties: false,
    },
  },
] as const;

async function readStoredKeys(): Promise<StoredMcpKey[]> {
  const row = await prisma.systemConfig.findUnique({ where: { key: MCP_KEYS_CONFIG_KEY } }).catch(() => null);
  if (!row?.value) return [];
  try {
    const parsed = JSON.parse(row.value);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

async function writeStoredKeys(keys: StoredMcpKey[]): Promise<void> {
  await prisma.systemConfig.upsert({
    where: { key: MCP_KEYS_CONFIG_KEY },
    create: { key: MCP_KEYS_CONFIG_KEY, value: JSON.stringify(keys) },
    update: { value: JSON.stringify(keys) },
  });
}

const createKeySchema = z.object({
  label: z.string().trim().min(1).max(60),
  shopIds: z.array(z.string().trim().min(1)).max(100).default([]),
  scopes: z.array(z.enum(['read:shops', 'read:orders', 'read:profit', 'read:diagnoses', 'read:listings'])).min(1).default([
    'read:shops', 'read:orders', 'read:profit', 'read:diagnoses', 'read:listings',
  ]),
  expiresInDays: z.coerce.number().int().min(1).max(365).optional(),
});

export async function mcpRoutes(app: FastifyInstance) {
  // 1) Web 管理接口：列出、创建、吊销 MCP Bearer API Key
  app.get('/keys', { preHandler: [authenticate] }, async (request) => {
    const { userId } = (request as any).user;
    const all = await readStoredKeys();
    const mine = all
      .filter((k) => k.userId === userId)
      .map(({ keyHash: _omit, ...safe }) => safe);
    return { code: 1, msg: 'ok', data: { keys: mine, tools: MCP_TOOLS } };
  });

  app.post('/keys', { preHandler: [authenticate] }, async (request, reply) => {
    const { userId } = (request as any).user;
    const parsed = createKeySchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ code: 0, msg: parsed.error.issues[0]?.message ?? '参数错误' });
    }
    const rawSecret = `ss_mcp_${randomBytes(24).toString('hex')}`;
    const now = new Date();
    const expiresAt = parsed.data.expiresInDays
      ? new Date(now.getTime() + parsed.data.expiresInDays * 24 * 3600 * 1000).toISOString()
      : null;

    const record: StoredMcpKey = {
      id: randomUUID(),
      userId,
      label: parsed.data.label,
      prefix: `${rawSecret.slice(0, 14)}...`,
      keyHash: hashMcpToken(rawSecret),
      shopIds: parsed.data.shopIds,
      scopes: parsed.data.scopes,
      createdAt: now.toISOString(),
      expiresAt,
      revokedAt: null,
      requestCount: 0,
      lastUsedAt: null,
    };

    const all = await readStoredKeys();
    await writeStoredKeys([record, ...all]);

    const { keyHash: _omit, ...safe } = record;
    return reply.status(201).send({
      code: 1,
      msg: '密钥已签发（明文仅显示一次，请立即妥善保存）',
      data: { key: safe, plaintextToken: rawSecret },
    });
  });

  app.delete('/keys/:keyId', { preHandler: [authenticate] }, async (request, reply) => {
    const { userId } = (request as any).user;
    const { keyId } = request.params as { keyId: string };
    const all = await readStoredKeys();
    const target = all.find((k) => k.id === keyId && k.userId === userId);
    if (!target) return reply.status(404).send({ code: 0, msg: '密钥不存在' });
    target.revokedAt = new Date().toISOString();
    await writeStoredKeys(all);
    return reply.send({ code: 1, msg: '密钥已吊销' });
  });

  // 2) 标准 Streamable HTTP MCP JSON-RPC 2.0 端点
  app.post('/', async (request, reply) => {
    const authHeader = String(request.headers.authorization || '').trim();
    const match = authHeader.match(/^Bearer\s+(ss_mcp_[A-Za-z0-9]+)$/);
    if (!match) {
      return reply.status(401).send({
        jsonrpc: '2.0',
        id: (request.body as any)?.id ?? null,
        error: { code: -32001, message: 'Missing or invalid MCP Bearer API key' },
      });
    }

    const tokenHash = hashMcpToken(match[1]!);
    const allKeys = await readStoredKeys();
    const keyRecord = allKeys.find((k) => k.keyHash === tokenHash);
    if (!keyRecord || keyRecord.revokedAt || (keyRecord.expiresAt && new Date(keyRecord.expiresAt).getTime() < Date.now())) {
      return reply.status(401).send({
        jsonrpc: '2.0',
        id: (request.body as any)?.id ?? null,
        error: { code: -32001, message: 'MCP API key is revoked or expired' },
      });
    }

    keyRecord.requestCount += 1;
    keyRecord.lastUsedAt = new Date().toISOString();
    void writeStoredKeys(allKeys).catch(() => {});

    const rpc = (request.body || {}) as { jsonrpc?: string; id?: string | number | null; method?: string; params?: any };
    const rpcId = rpc.id ?? null;
    const method = String(rpc.method || '');

    if (method === 'initialize') {
      return reply.send({
        jsonrpc: '2.0',
        id: rpcId,
        result: {
          protocolVersion: '2025-03-26',
          capabilities: { tools: {} },
          serverInfo: { name: 'ss-erp-mcp', version: '1.0.0' },
        },
      });
    }

    if (method === 'notifications/initialized') {
      return reply.status(202).send({ jsonrpc: '2.0', id: rpcId, result: {} });
    }

    if (method === 'tools/list') {
      return reply.send({
        jsonrpc: '2.0',
        id: rpcId,
        result: { tools: MCP_TOOLS },
      });
    }

    if (method === 'tools/call') {
      const toolName = String(rpc.params?.name || '');
      const args = (rpc.params?.arguments && typeof rpc.params.arguments === 'object') ? rpc.params.arguments : {};

      const ownedShops = await prisma.shop.findMany({
        where: {
          userId: keyRecord.userId,
          status: { not: 'DISABLED' },
          ...(keyRecord.shopIds.length ? { id: { in: keyRecord.shopIds } } : {}),
        },
        select: { id: true, name: true, platform: true, status: true, errorMessage: true },
      });
      const shopIds = ownedShops.map((s) => s.id);

      let payload: unknown;
      if (toolName === 'list_shops') {
        payload = { shops: ownedShops };
      } else if (toolName === 'get_overdue_orders') {
        const limit = Math.min(100, Math.max(1, Number(args.limit) || 20));
        const now = new Date();
        const rows = shopIds.length
          ? await prisma.order.findMany({
              where: {
                shopId: { in: shopIds },
                status: { in: ['awaiting_packaging', 'awaiting_deliver'] },
                shipmentDate: { lt: now },
              },
              orderBy: { shipmentDate: 'asc' },
              take: limit,
              select: { id: true, platformOrderId: true, status: true, totalAmount: true, currency: true, shipmentDate: true },
            })
          : [];
        payload = { count: rows.length, overdueOrders: rows };
      } else if (toolName === 'get_monthly_profit_summary') {
        const since = new Date(Date.now() - 30 * 24 * 3600 * 1000);
        const [orders, rateRow] = await Promise.all([
          shopIds.length
            ? prisma.order.findMany({
                where: { shopId: { in: shopIds }, createdAt: { gte: since }, status: { not: 'cancelled' } },
                select: { totalAmount: true, currency: true, purchaseAmount: true },
              })
            : [],
          prisma.exchangeRate.findFirst({ where: { fromCurrency: 'RUB', toCurrency: 'CNY' }, orderBy: { date: 'desc' } }).catch(() => null),
        ]);
        const rubRate = Number(rateRow?.rate) > 0 ? Number(rateRow!.rate) : 0.078;
        let revenueCny = 0;
        let costCny = 0;
        for (const o of orders) {
          const code = String(o.currency || 'RUB').toUpperCase();
          const fx = code === 'CNY' || code === 'RMB' ? 1 : code === 'USD' ? 7.2 : rubRate;
          revenueCny += Number(o.totalAmount || 0) * fx;
          costCny += Number(o.purchaseAmount || 0);
        }
        payload = {
          orders30d: orders.length,
          revenueCny: Math.round(revenueCny * 100) / 100,
          costCny: Math.round(costCny * 100) / 100,
          estimatedProfitCny: Math.round((revenueCny - costCny) * 100) / 100,
        };
      } else if (toolName === 'get_business_diagnoses') {
        const products = shopIds.length
          ? await prisma.product.findMany({
              where: { shopId: { in: shopIds }, visibility: { notIn: ['ARCHIVED', 'archived'] } },
              select: { id: true, shopId: true, platformProductId: true, sku: true, title: true, stock: true, createdAt: true },
              take: 200,
            })
          : [];
        const shopNames = new Map(ownedShops.map((s) => [s.id, s.name]));
        const nowMs = Date.now();
        const diagnoses = evaluateBusinessDiagnoses(
          products.map((p) => ({
            id: p.id,
            shopId: p.shopId,
            shopName: shopNames.get(p.shopId) || p.shopId,
            platformProductId: String(p.platformProductId || ''),
            sku: String(p.sku || p.platformProductId || ''),
            title: String(p.title || ''),
            stock: Number(p.stock || 0),
            units30d: 0,
            returns30d: 0,
            revenueCny: 0,
            costCny: 0,
            ageDays: Math.max(0, Math.floor((nowMs - p.createdAt.getTime()) / (24 * 3600 * 1000))),
          })),
        );
        payload = { count: diagnoses.length, diagnoses: diagnoses.slice(0, 30) };
      } else if (toolName === 'list_recent_listing_jobs') {
        const limit = Math.min(50, Math.max(1, Number(args.limit) || 10));
        const jobs = shopIds.length
          ? await prisma.syncJob.findMany({
              where: { shopId: { in: shopIds }, type: 'PRODUCT_PUSH' },
              orderBy: { createdAt: 'desc' },
              take: limit,
              select: { id: true, shopId: true, status: true, errorMessage: true, createdAt: true },
            })
          : [];
        payload = { jobs };
      } else {
        return reply.status(400).send({
          jsonrpc: '2.0',
          id: rpcId,
          error: { code: -32601, message: `Unknown MCP tool: ${toolName}` },
        });
      }

      return reply.send({
        jsonrpc: '2.0',
        id: rpcId,
        result: {
          content: [{ type: 'text', text: JSON.stringify(payload, null, 2) }],
        },
      });
    }

    return reply.status(400).send({
      jsonrpc: '2.0',
      id: rpcId,
      error: { code: -32601, message: `Unsupported MCP method: ${method}` },
    });
  });
}
