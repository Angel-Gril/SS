import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { authenticate, clearAuthContextCache, removeAllSessions } from '../lib/auth.js';
import { prisma } from '../lib/prisma.js';
import bcrypt from 'bcryptjs';
import { revokeExtensionDeviceSessionsForUserInTransaction } from '../services/extension-device-session-prisma.js';
import { getStrictConfig } from '../config/system-config-schema.js';
import { getLiveMembershipPlans, resolveEffectiveMembership } from '../services/membership.js';

const createStaffSchema = z.object({
  phone: z.string().min(5).max(20),
  password: z.string().min(6).max(50),
  nickname: z.string().min(1).max(50),
});

export async function staffRoutes(app: FastifyInstance) {
  app.addHook('preHandler', authenticate);

  // 二级账号不允许管理员工（员工属于根账号）
  app.addHook('preHandler', async (request, reply) => {
    const auth = (request as any).user;
    if (auth?.isSubAccount) {
      return reply.status(403).send({ code: 0, msg: '二级子账号无法管理员工' });
    }
  });

  app.get('/', async (request) => {
    // userId 已是 effectiveUserId（即根账号 ID）
    const { userId } = (request as any).user;

    const staff = await prisma.user.findMany({
      where: { parentId: userId },
      select: {
        id: true,
        phone: true,
        nickname: true,
        role: true,
        status: true,
        lastLoginAt: true,
        createdAt: true,
      },
      orderBy: { createdAt: 'desc' },
    });

    return { code: 1, msg: 'ok', data: staff };
  });

  app.post('/', async (request, reply) => {
    const { userId } = (request as any).user;
    const parsed = createStaffSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ code: 0, msg: parsed.error.issues[0]?.message ?? '参数错误' });
    }

    let enforced = false;
    try {
      enforced = Boolean(await getStrictConfig('feature_membership_enforcement'));
    } catch {
      return reply.status(503).send({ code: 0, msg: '会员配额配置暂时不可用，请稍后重试' });
    }
    const [owner, livePlans] = await Promise.all([
      prisma.user.findUnique({
        where: { id: userId },
        select: { role: true, isSuperAdmin: true, isTransitProvider: true, membershipTier: true, membershipExpiresAt: true },
      }),
      getLiveMembershipPlans(),
    ]);
    if (!owner) {
      return reply.status(404).send({ code: 0, msg: '主账号不存在' });
    }

    // 仅管理员或自建中转仓主允许创建仓库 STAFF；普通卖家创建的员工账号归属为 USER 子账号，避免获得仓库端权限
    const assignedRole = (owner.role === 'ADMIN' || owner.isTransitProvider) ? 'STAFF' : 'USER';

    const existing = await prisma.user.findUnique({ where: { phone: parsed.data.phone } });
    if (existing) {
      return reply.status(409).send({ code: 0, msg: '该手机号已注册' });
    }

    const passwordHash = await bcrypt.hash(parsed.data.password, 10);

    try {
      const staff = await prisma.$transaction(async (tx) => {
        if (enforced && owner.role !== 'ADMIN' && !owner.isSuperAdmin) {
          if (typeof (tx as any).$queryRaw === 'function') {
            await (tx as any).$queryRaw`SELECT id FROM "users" WHERE id = ${userId} FOR UPDATE`;
          }
          const lockedOwner = typeof tx.user.findUnique === 'function'
            ? (await tx.user.findUnique({
                where: { id: userId },
                select: { role: true, isSuperAdmin: true, membershipTier: true, membershipExpiresAt: true },
              })) ?? owner
            : owner;
          const activeCount = await tx.user.count({ where: { parentId: userId, status: { not: 'SUSPENDED' } } });
          const membership = resolveEffectiveMembership({
            rawTier: lockedOwner.membershipTier,
            expiresAt: lockedOwner.membershipExpiresAt,
            role: lockedOwner.role,
            isSuperAdmin: lockedOwner.isSuperAdmin,
            plans: livePlans,
          });
          if (activeCount >= membership.limits.maxSubAccounts) {
            throw new Error(`QUOTA_EXCEEDED:当前「${membership.label}」子账号/员工上限为 ${membership.limits.maxSubAccounts} 个（已用 ${activeCount} 个），请升级会员后再创建`);
          }
        }
        return tx.user.create({
          data: {
            phone: parsed.data.phone,
            passwordHash,
            nickname: parsed.data.nickname,
            role: assignedRole,
            parentId: userId,
          },
        });
      });

      return reply.send({
        code: 1,
        msg: '员工账号已创建',
        data: { id: staff.id, phone: staff.phone, nickname: staff.nickname, role: staff.role },
      });
    } catch (err: any) {
      if (String(err?.message || '').startsWith('QUOTA_EXCEEDED:')) {
        return reply.status(403).send({
          code: 0,
          errorCode: 'MEMBERSHIP_SUBACCOUNT_QUOTA_EXCEEDED',
          msg: String(err.message).slice('QUOTA_EXCEEDED:'.length),
        });
      }
      throw err;
    }
  });

  app.put('/:id', async (request, reply) => {
    const { userId } = (request as any).user;
    const { id } = request.params as { id: string };
    const body = request.body as { nickname?: string; status?: string; password?: string };

    const staff = await prisma.user.findFirst({ where: { id, parentId: userId } });
    if (!staff) {
      return reply.status(404).send({ code: 0, msg: '员工不存在' });
    }

    const data: Record<string, unknown> = {};
    if (body.nickname) data.nickname = body.nickname;
    if (body.status === 'ACTIVE' || body.status === 'SUSPENDED') data.status = body.status;
    if (body.password && body.password.length >= 6) {
      data.passwordHash = await bcrypt.hash(body.password, 10);
    }

    const securityReason = body.status === 'SUSPENDED'
      ? 'ACCOUNT_SUSPENDED'
      : body.password && body.password.length >= 6
        ? 'PASSWORD_RESET'
        : null;
    const isReactivating = staff.status === 'SUSPENDED' && body.status === 'ACTIVE';
    if (securityReason) data.authVersion = { increment: 1 };

    // 若从 SUSPENDED 恢复为 ACTIVE，开启硬拦截时在根账号行锁下复核 maxSubAccounts，防止「停用→新建→恢复」突破配额
    if (isReactivating) {
      let enforced = false;
      try {
        enforced = Boolean(await getStrictConfig('feature_membership_enforcement'));
      } catch {
        return reply.status(503).send({ code: 0, msg: '会员配额配置暂时不可用，请稍后重试' });
      }
      if (enforced) {
        const [owner, livePlans] = await Promise.all([
          prisma.user.findUnique({
            where: { id: userId },
            select: { role: true, isSuperAdmin: true, membershipTier: true, membershipExpiresAt: true },
          }),
          getLiveMembershipPlans(),
        ]);
        if (owner && owner.role !== 'ADMIN' && !owner.isSuperAdmin) {
          try {
            await prisma.$transaction(async (tx) => {
              if (typeof (tx as any).$queryRaw === 'function') {
                await (tx as any).$queryRaw`SELECT id FROM "users" WHERE id = ${userId} FOR UPDATE`;
              }
              // 持锁后重读员工状态与主账号最新套餐，防止并发重复恢复误计自己或读取旧套餐
              const lockedStaff = typeof tx.user.findUnique === 'function'
                ? await tx.user.findUnique({ where: { id }, select: { status: true } })
                : staff;
              if (lockedStaff && lockedStaff.status === 'SUSPENDED') {
                const lockedOwner = typeof tx.user.findUnique === 'function'
                  ? (await tx.user.findUnique({
                      where: { id: userId },
                      select: { role: true, isSuperAdmin: true, membershipTier: true, membershipExpiresAt: true },
                    })) ?? owner
                  : owner;
                const activeCount = await tx.user.count({ where: { parentId: userId, status: { not: 'SUSPENDED' } } });
                const membership = resolveEffectiveMembership({
                  rawTier: lockedOwner.membershipTier,
                  expiresAt: lockedOwner.membershipExpiresAt,
                  role: lockedOwner.role,
                  isSuperAdmin: lockedOwner.isSuperAdmin,
                  plans: livePlans,
                });
                if (activeCount >= membership.limits.maxSubAccounts) {
                  throw new Error(`QUOTA_EXCEEDED:当前「${membership.label}」子账号/员工上限为 ${membership.limits.maxSubAccounts} 个（已用 ${activeCount} 个），无法恢复该账号`);
                }
              }
              await tx.user.update({ where: { id }, data });
              if (securityReason) {
                await revokeExtensionDeviceSessionsForUserInTransaction(tx, id, securityReason);
              }
            });
            if (securityReason) {
              clearAuthContextCache(id);
              await removeAllSessions(id).catch(() => {});
            }
            return reply.send({ code: 1, msg: '已更新' });
          } catch (err: any) {
            if (String(err?.message || '').startsWith('QUOTA_EXCEEDED:')) {
              return reply.status(403).send({
                code: 0,
                errorCode: 'MEMBERSHIP_SUBACCOUNT_QUOTA_EXCEEDED',
                msg: String(err.message).slice('QUOTA_EXCEEDED:'.length),
              });
            }
            throw err;
          }
        }
      }
    }

    if (securityReason) {
      await prisma.$transaction(async (tx) => {
        await tx.user.update({ where: { id }, data });
        await revokeExtensionDeviceSessionsForUserInTransaction(tx, id, securityReason);
      }, { isolationLevel: 'Serializable' });
      clearAuthContextCache(id);
      await removeAllSessions(id).catch(() => {
        request.log.warn({ userId: id }, 'Staff security update could not purge cached web sessions');
      });
    } else {
      await prisma.user.update({ where: { id }, data });
    }
    return reply.send({ code: 1, msg: '已更新' });
  });

  app.delete('/:id', async (request, reply) => {
    const { userId } = (request as any).user;
    const { id } = request.params as { id: string };

    const staff = await prisma.user.findFirst({ where: { id, parentId: userId } });
    if (!staff) {
      return reply.status(404).send({ code: 0, msg: '员工不存在' });
    }

    await prisma.user.delete({ where: { id } });
    return reply.send({ code: 1, msg: '员工已删除' });
  });
}
