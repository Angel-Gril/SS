import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { authenticate } from '../lib/auth.js';
import { prisma } from '../lib/prisma.js';
import { logAudit, extractRequestMeta } from '../lib/audit-log.js';
import {
  computeMembershipExtension,
  computeMembershipRenewal,
  getLiveMembershipPlans,
  normalizeRedeemCode,
  resolveEffectiveMembership,
} from '../services/membership.js';

const rechargeSchema = z.object({
  userId: z.string().min(1, '用户ID不能为空'),
  amount: z.coerce.number().positive('充值金额必须大于0').max(1000000),
  description: z.string().optional(),
});

const deductSchema = z.object({
  userId: z.string().min(1, '用户ID不能为空'),
  amount: z.coerce.number().positive('扣款金额必须大于0'),
  type: z.enum(['deduct_service', 'deduct_shipping', 'adjustment']),
  orderId: z.string().optional(),
  description: z.string().optional(),
});

export async function accountRoutes(app: FastifyInstance) {
  app.addHook('preHandler', authenticate);

  // GET /api/account — 获取当前用户账户信息（不存在则自动创建）
  app.get('/', async (request, reply) => {
    const { userId } = (request as any).user;

    let account = await prisma.userAccount.findUnique({ where: { userId } });
    if (!account) {
      account = await prisma.userAccount.create({
        data: { userId, balance: 0, creditLimit: 0, billingMode: 'prepaid', frozenAmount: 0 },
      });
    }

    return reply.send({
      code: 1,
      msg: 'ok',
      data: {
        id: account.id,
        userId: account.userId,
        balance: account.balance.toString(),
        creditLimit: account.creditLimit.toString(),
        billingMode: account.billingMode,
        frozenAmount: account.frozenAmount.toString(),
        createdAt: account.createdAt,
        updatedAt: account.updatedAt,
      },
    });
  });

  // GET /api/account/transactions — 交易流水列表
  app.get('/transactions', async (request, reply) => {
    const { userId } = (request as any).user;
    const query = request.query as { offset?: string; limit?: string; type?: string };
    const offset = Math.max(0, Number(query.offset) || 0);
    const limit = Math.min(100, Math.max(1, Number(query.limit) || 20));

    const account = await prisma.userAccount.findUnique({ where: { userId } });
    if (!account) {
      return reply.send({ code: 1, msg: 'ok', data: { total: 0, rows: [] } });
    }

    const where: Record<string, unknown> = { accountId: account.id };
    if (query.type) where.type = query.type;

    const [total, rows] = await Promise.all([
      prisma.transaction.count({ where: where as any }),
      prisma.transaction.findMany({
        where: where as any,
        skip: offset,
        take: limit,
        orderBy: { createdAt: 'desc' },
      }),
    ]);

    return reply.send({
      code: 1,
      msg: 'ok',
      data: {
        total,
        rows: rows.map((r) => ({
          id: r.id,
          type: r.type,
          amount: r.amount.toString(),
          balanceAfter: r.balanceAfter.toString(),
          orderId: r.orderId,
          description: r.description,
          operator: r.operator,
          createdAt: r.createdAt,
        })),
      },
    });
  });

  // POST /api/account/recharge — 充值（管理员操作）
  app.post('/recharge', async (request, reply) => {
    const { role, userId: operatorId } = (request as any).user;
    if (role !== 'ADMIN') {
      return reply.status(403).send({ code: 0, msg: '无权限' });
    }

    const parsed = rechargeSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ code: 0, msg: parsed.error.errors[0]?.message ?? '参数错误' });
    }

    const { userId, amount, description } = parsed.data;

    const result = await prisma.$transaction(async (tx) => {
      let account = await tx.userAccount.findUnique({ where: { userId } });
      if (!account) {
        account = await tx.userAccount.create({
          data: { userId, balance: 0, creditLimit: 0, billingMode: 'prepaid', frozenAmount: 0 },
        });
      }

      const newBalance = account.balance.add(amount);
      await tx.userAccount.update({ where: { id: account.id }, data: { balance: newBalance } });

      const txn = await tx.transaction.create({
        data: {
          accountId: account.id,
          type: 'recharge',
          amount: amount,
          balanceAfter: newBalance,
          description: description || '管理员充值',
          operator: operatorId,
        },
      });

      return { balance: newBalance.toString(), transactionId: txn.id };
    });

    return reply.send({ code: 1, msg: '充值成功', data: result });
  });

  // POST /api/account/deduct — 手动扣款（管理员）
  app.post('/deduct', async (request, reply) => {
    const { role, userId: operatorId } = (request as any).user;
    if (role !== 'ADMIN') {
      return reply.status(403).send({ code: 0, msg: '无权限' });
    }

    const parsed = deductSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ code: 0, msg: parsed.error.errors[0]?.message ?? '参数错误' });
    }

    const { userId, amount, type, orderId, description } = parsed.data;

    const result = await prisma.$transaction(async (tx) => {
      const account = await tx.userAccount.findUnique({ where: { userId } });
      if (!account) {
        throw new Error('用户账户不存在');
      }

      const newBalance = account.balance.sub(amount);
      await tx.userAccount.update({ where: { id: account.id }, data: { balance: newBalance } });

      const txn = await tx.transaction.create({
        data: {
          accountId: account.id,
          type,
          amount: -amount,
          balanceAfter: newBalance,
          orderId: orderId || null,
          description: description || '管理员手动扣款',
          operator: operatorId,
        },
      });

      return { balance: newBalance.toString(), transactionId: txn.id };
    });

    return reply.send({ code: 1, msg: '扣款成功', data: result });
  });

  // GET /api/account/fee-templates — 获取当前适用的费用模板
  app.get('/fee-templates', async (_request, reply) => {
    const templates = await prisma.feeTemplate.findMany({
      where: { isActive: true },
      orderBy: { createdAt: 'desc' },
    });
    return reply.send({
      code: 1,
      msg: 'ok',
      data: templates.map((t) => ({ ...t, fee: t.fee.toString() })),
    });
  });

  // POST /api/account/membership/upgrade — 使用账户余额自助开通/续费轻量会员套餐
  app.post('/membership/upgrade', async (request, reply) => {
    const { userId, actorUserId, isSubAccount } = (request as any).user;
    if (isSubAccount) {
      return reply.status(403).send({
        code: 0,
        msg: '子账号无法直接使用主账号余额开通或续费会员，请联系主账号操作',
      });
    }
    const upgradeSchema = z.object({
      tier: z.enum(['PRO', 'ENTERPRISE']),
      months: z.union([z.literal(1), z.literal(3), z.literal(12)]),
    });
    const parsed = upgradeSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ code: 0, msg: '请选择有效的会员套餐与周期（1/3/12 个月）' });
    }
    const { tier, months } = parsed.data;
    const livePlans = await getLiveMembershipPlans();
    const plan = livePlans[tier];

    try {
      const outcome = await prisma.$transaction(async (tx) => {
        if (typeof (tx as any).$queryRaw === 'function') {
          await (tx as any).$queryRaw`SELECT id FROM "users" WHERE id = ${userId} FOR UPDATE`;
        }
        const user = await tx.user.findUnique({
          where: { id: userId },
          select: { id: true, role: true, isSuperAdmin: true, membershipTier: true, membershipExpiresAt: true },
        });
        if (!user) throw new Error('用户不存在');
        const renewal = computeMembershipRenewal({
          currentTier: user.membershipTier,
          currentExpiresAt: user.membershipExpiresAt,
          targetTier: tier,
          months,
          plans: livePlans,
        });
        if (!(renewal.totalCny > 0)) {
          throw new Error('该套餐暂未配置自助购买单价，请联系管理员或使用兑换码开通');
        }
        let account = await tx.userAccount.findUnique({ where: { userId } });
        if (!account) {
          account = await tx.userAccount.create({
            data: { userId, balance: 0, creditLimit: 0, billingMode: 'prepaid', frozenAmount: 0 },
          });
        }
        const debited = await tx.userAccount.updateMany({
          where: { id: account.id, balance: { gte: renewal.totalCny } },
          data: { balance: { decrement: renewal.totalCny } },
        });
        if (debited.count === 0) {
          const currentBalance = Number(account.balance);
          throw new Error(`账户余额不足（当前 ¥${currentBalance.toFixed(2)}，需 ¥${renewal.totalCny.toFixed(2)}），请先充值`);
        }
        const refreshedAccount = await tx.userAccount.findUnique({ where: { id: account.id } });
        const newBalance = refreshedAccount ? refreshedAccount.balance : account.balance.sub(renewal.totalCny);
        const txn = await tx.transaction.create({
          data: {
            accountId: account.id,
            type: 'deduct_service',
            amount: -renewal.totalCny,
            balanceAfter: newBalance,
            description: `开通/续费${plan.label}（${months}个月，有效期至 ${renewal.newExpiresAt.toISOString().slice(0, 10)}）`,
            operator: actorUserId || userId,
          },
        });
        const txnId = txn.id;
        await tx.user.update({
          where: { id: userId },
          data: {
            membershipTier: renewal.newTier,
            membershipExpiresAt: renewal.newExpiresAt,
          },
        });
        return {
          balance: newBalance.toString(),
          transactionId: txnId,
          membership: resolveEffectiveMembership({
            rawTier: renewal.newTier,
            expiresAt: renewal.newExpiresAt,
            role: user.role,
            isSuperAdmin: user.isSuperAdmin,
            plans: livePlans,
          }),
        };
      });

      await logAudit({
        actorId: actorUserId || userId,
        actorRole: ((request as any).user?.role || 'USER') as 'ADMIN' | 'USER' | 'STAFF',
        action: 'membership.upgrade',
        target: `user:${userId}`,
        after: { tier, months, amountCny: plan.monthlyPriceCny * months },
        ...extractRequestMeta(request),
      }).catch(() => undefined);

      return reply.send({ code: 1, msg: `已成功开通/续费 ${plan.label}（${months} 个月）`, data: outcome });
    } catch (err: any) {
      return reply.status(400).send({ code: 0, msg: err?.message || '开通会员失败' });
    }
  });

  // POST /api/account/membership/redeem — 使用兑换码（卡密）激活或叠加会员时长
  app.post('/membership/redeem', {
    config: {
      rateLimit: {
        max: 10,
        timeWindow: '1 minute',
      },
    },
  }, async (request, reply) => {
    const { userId, actorUserId, isSubAccount } = (request as any).user;
    if (isSubAccount) {
      return reply.status(403).send({
        code: 0,
        msg: '子账号无法核销会员兑换码，请使用主账号操作',
      });
    }
    const body = (request.body && typeof request.body === 'object') ? (request.body as { code?: unknown }) : {};
    const normalizedCode = normalizeRedeemCode(body.code);
    if (!normalizedCode || normalizedCode.length < 8) {
      return reply.status(400).send({ code: 0, msg: '请输入有效的会员兑换码' });
    }

    const livePlans = await getLiveMembershipPlans();
    const now = new Date();
    try {
      const outcome = await prisma.$transaction(async (tx) => {
        if (typeof (tx as any).$queryRaw === 'function') {
          await (tx as any).$queryRaw`SELECT id FROM "users" WHERE id = ${userId} FOR UPDATE`;
        }
        const record = await tx.membershipRedeemCode.findUnique({ where: { code: normalizedCode } });
        if (!record) throw new Error('兑换码不存在，请检查输入');
        if (record.status === 'USED') throw new Error('该兑换码已被使用');
        if (record.status !== 'UNUSED') throw new Error('该兑换码已失效或已作废');
        if (record.expiresAt && record.expiresAt.getTime() <= now.getTime()) {
          throw new Error('该兑换码已超过兑换有效期');
        }

        const user = await tx.user.findUnique({
          where: { id: userId },
          select: { id: true, role: true, isSuperAdmin: true, membershipTier: true, membershipExpiresAt: true },
        });
        if (!user) throw new Error('用户不存在');

        const targetTier: 'PRO' | 'ENTERPRISE' = record.tier === 'ENTERPRISE' ? 'ENTERPRISE' : 'PRO';
        const ext = computeMembershipExtension({
          currentTier: user.membershipTier,
          currentExpiresAt: user.membershipExpiresAt,
          targetTier,
          days: record.days,
          now,
        });
        if (ext.alreadyPermanent) {
          throw new Error('当前已是长期有效会员，无需核销该时长兑换码（卡密未消耗）');
        }

        // 条件原子核销，彻底杜绝并发双兑
        const claimed = await tx.membershipRedeemCode.updateMany({
          where: {
            id: record.id,
            status: 'UNUSED',
            OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
          },
          data: {
            status: 'USED',
            redeemedBy: userId,
            redeemedAt: now,
          },
        });
        if (claimed.count === 0) {
          throw new Error('该兑换码已被核销，请勿重复提交');
        }

        await tx.user.update({
          where: { id: userId },
          data: {
            membershipTier: ext.newTier,
            membershipExpiresAt: ext.newExpiresAt,
          },
        });

        return {
          code: record.code,
          daysAdded: ext.daysAdded,
          membership: resolveEffectiveMembership({
            rawTier: ext.newTier,
            expiresAt: ext.newExpiresAt,
            role: user.role,
            isSuperAdmin: user.isSuperAdmin,
            plans: livePlans,
            now,
          }),
        };
      });

      await logAudit({
        actorId: actorUserId || userId,
        actorRole: ((request as any).user?.role || 'USER') as 'ADMIN' | 'USER' | 'STAFF',
        action: 'membership.redeem_code',
        target: `user:${userId}`,
        after: { code: normalizedCode, daysAdded: outcome.daysAdded, newTier: outcome.membership.tier },
        ...extractRequestMeta(request),
      }).catch(() => undefined);

      return reply.send({
        code: 1,
        msg: `兑换成功！已叠加 ${outcome.daysAdded} 天「${outcome.membership.label}」使用时长`,
        data: outcome,
      });
    } catch (err: any) {
      return reply.status(400).send({ code: 0, msg: err?.message || '兑换失败' });
    }
  });
}

