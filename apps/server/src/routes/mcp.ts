import type { FastifyInstance } from 'fastify';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { z } from 'zod';
import { authenticate } from '../lib/auth.js';
import { requireFeatureEntitlement } from '../lib/entitlement.js';
import { prisma } from '../lib/prisma.js';
import { getStrictConfig } from '../config/system-config-schema.js';
import { checkFeatureEntitlement, getLiveMembershipPlans, resolveEffectiveMembership } from '../services/membership.js';
import { evaluateBusinessDiagnoses } from './business-insights.js';

const LEGACY_MCP_KEYS_CONFIG_KEY = 'mcp_api_keys_v1';
const MCP_TENANT_KEY_PREFIX = 'mcp_api_keys_v1:';
const MCP_HASH_KEY_PREFIX = 'mcp_api_key_hash_v1:';
const LEGACY_MCP_HASH_INDEX_KEY = 'mcp_api_key_hash_index_v1';

function tenantKeyConfigKey(userId: string): string {
  return `${MCP_TENANT_KEY_PREFIX}${userId}`;
}

function hashOwnerConfigKey(keyHash: string): string {
  return `${MCP_HASH_KEY_PREFIX}${keyHash}`;
}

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
  {
    name: 'trigger_shop_sync',
    description: '【受控写任务 · 需 write:sync 权限】触发指定授权店铺创建增量同步任务并写入审计日志',
    inputSchema: {
      type: 'object',
      properties: {
        shopId: { type: 'string', description: '目标 Ozon 店铺 ID' },
        syncType: { type: 'string', enum: ['ORDER_SYNC', 'PRODUCT_SYNC'], description: '同步类型（默认 ORDER_SYNC）' },
      },
      required: ['shopId'],
      additionalProperties: false,
    },
  },
  {
    name: 'create_catalog_listing_draft',
    description: '【受控写任务 · 需 write:drafts 权限】创建待人工确认的选品/上货草稿，在 /agent 页可视化追踪',
    inputSchema: {
      type: 'object',
      properties: {
        sku: { type: 'string', description: 'SKU 或货号' },
        title: { type: 'string', description: '商品标题' },
        sourceUrl: { type: 'string', description: '采购源链接（可选）' },
        purchasePrice: { type: 'number', description: '预估采购价 CNY（可选）' },
        note: { type: 'string', description: 'Agent 选品理由或改款建议（可选）' },
      },
      required: ['sku', 'title'],
      additionalProperties: false,
    },
  },
] as const;

async function readLegacyKeys(): Promise<StoredMcpKey[]> {
  const row = await prisma.systemConfig.findUnique({ where: { key: LEGACY_MCP_KEYS_CONFIG_KEY } }).catch(() => null);
  if (!row?.value) return [];
  try {
    const parsed = JSON.parse(row.value);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

async function readTenantKeys(userId: string): Promise<StoredMcpKey[]> {
  const row = await prisma.systemConfig.findUnique({ where: { key: tenantKeyConfigKey(userId) } }).catch(() => null);
  if (row?.value) {
    try {
      const parsed = JSON.parse(row.value);
      if (Array.isArray(parsed)) return parsed;
    } catch {
      /* ignore */
    }
  }
  const legacy = await readLegacyKeys();
  return legacy.filter((k) => k.userId === userId);
}

async function writeTenantKeys(userId: string, keys: StoredMcpKey[]): Promise<void> {
  const key = tenantKeyConfigKey(userId);
  await prisma.systemConfig.upsert({
    where: { key },
    create: { key, value: JSON.stringify(keys) },
    update: { value: JSON.stringify(keys) },
  });
}

async function readLegacyHashIndex(): Promise<Record<string, string>> {
  const row = await prisma.systemConfig.findUnique({ where: { key: LEGACY_MCP_HASH_INDEX_KEY } }).catch(() => null);
  if (!row?.value) return {};
  try {
    const parsed = JSON.parse(row.value);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

async function upsertHashOwnerEntry(keyHash: string, userId: string): Promise<void> {
  const key = hashOwnerConfigKey(keyHash);
  await prisma.systemConfig.upsert({
    where: { key },
    create: { key, value: userId },
    update: { value: userId },
  });
}

async function resolveKeyByHash(tokenHash: string): Promise<{ record: StoredMcpKey; tenantKeys: StoredMcpKey[]; isLegacy: boolean } | null> {
  // 1) 优先查单键隔离映射（零并发覆写）
  const directRow = await prisma.systemConfig.findUnique({ where: { key: hashOwnerConfigKey(tokenHash) } }).catch(() => null);
  const directUserId = String(directRow?.value || '').trim();
  if (directUserId) {
    const tenantKeys = await readTenantKeys(directUserId);
    const found = tenantKeys.find((k) => k.keyHash === tokenHash);
    if (found) return { record: found, tenantKeys, isLegacy: false };
  }
  // 2) 向下兼容旧全局索引（命中后懒迁移写入单键）
  const legacyIndex = await readLegacyHashIndex();
  const indexedUserId = legacyIndex[tokenHash];
  if (indexedUserId) {
    const tenantKeys = await readTenantKeys(indexedUserId);
    const found = tenantKeys.find((k) => k.keyHash === tokenHash);
    if (found) {
      void upsertHashOwnerEntry(tokenHash, indexedUserId).catch(() => {});
      return { record: found, tenantKeys, isLegacy: false };
    }
  }
  // 3) 向下兼容最初期全局单列表
  const legacy = await readLegacyKeys();
  const foundLegacy = legacy.find((k) => k.keyHash === tokenHash);
  if (foundLegacy) return { record: foundLegacy, tenantKeys: legacy.filter((k) => k.userId === foundLegacy.userId), isLegacy: true };
  return null;
}

const createKeySchema = z.object({
  label: z.string().trim().min(1).max(60),
  shopIds: z.array(z.string().trim().min(1)).max(100).default([]),
  scopes: z.array(z.enum(['read:shops', 'read:orders', 'read:profit', 'read:diagnoses', 'read:listings', 'write:sync', 'write:drafts'])).min(1).default([
    'read:shops', 'read:orders', 'read:profit', 'read:diagnoses', 'read:listings',
  ]),
  expiresInDays: z.coerce.number().int().min(1).max(365).optional(),
});

export async function mcpRoutes(app: FastifyInstance) {
  // 1) Web 管理接口：列出、创建、吊销 MCP Bearer API Key（按租户分键隔离，消除并发覆写）
  app.get('/keys', { preHandler: [authenticate] }, async (request) => {
    const { userId } = (request as any).user;
    const mine = (await readTenantKeys(userId))
      .map(({ keyHash: _omit, ...safe }) => safe);
    return { code: 1, msg: 'ok', data: { keys: mine, tools: MCP_TOOLS } };
  });

  app.get('/drafts', { preHandler: [authenticate] }, async (request) => {
    const { userId } = (request as any).user;
    const items = await prisma.supplyGoods.findMany({
      where: { userId, sourcePlatform: 'mcp_agent' },
      orderBy: { createdAt: 'desc' },
      take: 30,
      select: { id: true, sku: true, title: true, sourceUrl: true, purchasePrice: true, status: true, metadata: true, createdAt: true },
    }).catch(() => []);
    return { code: 1, msg: 'ok', data: { items } };
  });

  app.delete('/drafts/:id', { preHandler: [authenticate] }, async (request, reply) => {
    const { userId } = (request as any).user;
    const { id } = request.params as { id: string };
    const existing = await prisma.supplyGoods.findFirst({
      where: { id, userId, sourcePlatform: 'mcp_agent' },
      select: { id: true },
    });
    if (!existing) {
      return reply.status(404).send({ code: 0, msg: '草稿不存在或无权操作' });
    }
    await prisma.supplyGoods.delete({ where: { id: existing.id } });
    return reply.send({ code: 1, msg: '已驳回并删除草稿' });
  });

  app.post('/keys', { preHandler: [authenticate, requireFeatureEntitlement('agent_mcp')] }, async (request, reply) => {
    const { userId, isSubAccount } = (request as any).user;
    if (isSubAccount) {
      return reply.status(403).send({ code: 0, msg: '二级子账号无法签发主账号 MCP 密钥，请联系主账号操作' });
    }
    const parsed = createKeySchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ code: 0, msg: parsed.error.issues[0]?.message ?? '参数错误' });
    }
    const uniqueShopIds = [...new Set(parsed.data.shopIds)];
    if (uniqueShopIds.length > 0) {
      const ownedCount = await prisma.shop.count({
        where: { userId, id: { in: uniqueShopIds }, status: { not: 'DISABLED' } },
      });
      if (ownedCount !== uniqueShopIds.length) {
        return reply.status(403).send({ code: 0, msg: '包含无权访问的店铺 ID，请重新选择' });
      }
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
      shopIds: uniqueShopIds,
      scopes: parsed.data.scopes,
      createdAt: now.toISOString(),
      expiresAt,
      revokedAt: null,
      requestCount: 0,
      lastUsedAt: null,
    };

    const existing = await readTenantKeys(userId);
    await writeTenantKeys(userId, [record, ...existing]);
    await upsertHashOwnerEntry(record.keyHash, userId);

    const { keyHash: _omit, ...safe } = record;
    return reply.status(201).send({
      code: 1,
      msg: '密钥已签发（明文仅显示一次，请立即妥善保存）',
      data: { key: safe, plaintextToken: rawSecret },
    });
  });

  app.delete('/keys/:keyId', { preHandler: [authenticate] }, async (request, reply) => {
    const { userId, isSubAccount } = (request as any).user;
    if (isSubAccount) {
      return reply.status(403).send({ code: 0, msg: '二级子账号无法吊销主账号 MCP 密钥' });
    }
    const { keyId } = request.params as { keyId: string };
    const existing = await readTenantKeys(userId);
    const target = existing.find((k) => k.id === keyId && k.userId === userId);
    if (!target) return reply.status(404).send({ code: 0, msg: '密钥不存在' });
    target.revokedAt = new Date().toISOString();
    await writeTenantKeys(userId, existing);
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
    const resolved = await resolveKeyByHash(tokenHash);
    const keyRecord = resolved?.record;
    if (!keyRecord || keyRecord.revokedAt || (keyRecord.expiresAt && new Date(keyRecord.expiresAt).getTime() < Date.now())) {
      return reply.status(401).send({
        jsonrpc: '2.0',
        id: (request.body as any)?.id ?? null,
        error: { code: -32001, message: 'MCP API key is revoked or expired' },
      });
    }

    // 校验密钥归属账号是否仍为启用状态，且开启硬拦截时校验 agent_mcp 会员权益（配置读失败 fail-closed）
    let enforced = false;
    try {
      enforced = Boolean(await getStrictConfig('feature_membership_enforcement'));
    } catch {
      return reply.status(503).send({
        jsonrpc: '2.0',
        id: (request.body as any)?.id ?? null,
        error: { code: -32000, message: 'Membership configuration temporarily unavailable' },
      });
    }
    const [keyOwner, livePlans] = await Promise.all([
      prisma.user.findUnique({
        where: { id: keyRecord.userId },
        select: { status: true, role: true, isSuperAdmin: true, membershipTier: true, membershipExpiresAt: true },
      }),
      getLiveMembershipPlans(),
    ]);
    if (!keyOwner || keyOwner.status !== 'ACTIVE') {
      return reply.status(401).send({
        jsonrpc: '2.0',
        id: (request.body as any)?.id ?? null,
        error: { code: -32001, message: 'Account is suspended or inactive' },
      });
    }
    if (enforced && !keyOwner.isSuperAdmin && keyOwner.role !== 'ADMIN') {
      const membership = resolveEffectiveMembership({
        rawTier: keyOwner.membershipTier,
        expiresAt: keyOwner.membershipExpiresAt,
        role: keyOwner.role,
        isSuperAdmin: keyOwner.isSuperAdmin,
        plans: livePlans,
      });
      const ent = checkFeatureEntitlement({ membership, feature: 'agent_mcp', enforced: true });
      if (!ent.allowed) {
        return reply.status(403).send({
          jsonrpc: '2.0',
          id: (request.body as any)?.id ?? null,
          error: { code: -32003, message: ent.reason || 'Membership feature agent_mcp required' },
        });
      }
    }

    // 异步刷新使用统计时重读最新列表，避免覆写并发刚执行的密钥吊销状态
    if (resolved) {
      void (async () => {
        const latestKeys = await readTenantKeys(keyRecord.userId);
        const liveTarget = latestKeys.find((k) => k.id === keyRecord.id);
        if (!liveTarget || liveTarget.revokedAt) return;
        liveTarget.requestCount += 1;
        liveTarget.lastUsedAt = new Date().toISOString();
        await writeTenantKeys(keyRecord.userId, latestKeys);
        if (resolved.isLegacy) await upsertHashOwnerEntry(keyRecord.keyHash, keyRecord.userId);
      })().catch(() => {});
    }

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
      } else if (toolName === 'trigger_shop_sync') {
        if (!keyRecord.scopes.includes('write:sync')) {
          return reply.status(403).send({
            jsonrpc: '2.0',
            id: rpcId,
            error: { code: -32003, message: 'Scope write:sync is required for trigger_shop_sync' },
          });
        }
        const targetShopId = String(args.shopId || '').trim();
        const syncType = (args.syncType === 'PRODUCT_SYNC' || args.syncType === 'PRODUCT_PULL') ? 'PRODUCT_PULL' : 'ORDER_PULL';
        if (!targetShopId || !shopIds.includes(targetShopId)) {
          return reply.status(403).send({
            jsonrpc: '2.0',
            id: rpcId,
            error: { code: -32003, message: 'Shop not authorized for this MCP API key' },
          });
        }
        const job = await prisma.syncJob.create({
          data: {
            shopId: targetShopId,
            type: syncType,
            status: 'PENDING',
          },
          select: { id: true, shopId: true, type: true, status: true, createdAt: true },
        });
        payload = { ok: true, message: `已创建 ${syncType} 同步任务`, job };
      } else if (toolName === 'create_catalog_listing_draft') {
        if (!keyRecord.scopes.includes('write:drafts')) {
          return reply.status(403).send({
            jsonrpc: '2.0',
            id: rpcId,
            error: { code: -32003, message: 'Scope write:drafts is required for create_catalog_listing_draft' },
          });
        }
        const sku = String(args.sku || '').trim().slice(0, 80);
        const title = String(args.title || '').trim().slice(0, 300);
        if (!sku || !title) {
          return reply.status(400).send({
            jsonrpc: '2.0',
            id: rpcId,
            error: { code: -32602, message: 'sku and title are required' },
          });
        }
        const purchasePrice = Number(args.purchasePrice);
        const draft = await prisma.supplyGoods.create({
          data: {
            userId: keyRecord.userId,
            sourcePlatform: 'mcp_agent',
            sku,
            title,
            sourceUrl: typeof args.sourceUrl === 'string' ? args.sourceUrl.trim().slice(0, 1000) : undefined,
            purchasePrice: Number.isFinite(purchasePrice) && purchasePrice >= 0 ? purchasePrice : undefined,
            currency: 'CNY',
            status: 'collected',
            metadata: {
              createdByMcp: true,
              mcpKeyId: keyRecord.id,
              mcpKeyLabel: keyRecord.label,
              note: typeof args.note === 'string' ? args.note.trim().slice(0, 500) : '',
            } as any,
          },
          select: { id: true, sku: true, title: true, status: true, createdAt: true },
        });
        payload = { ok: true, message: '已创建待人工确认的上货草稿', draft };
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
