import type { FastifyReply, FastifyRequest } from 'fastify';
import { prisma } from './prisma.js';
import { getStrictConfig } from '../config/system-config-schema.js';
import {
  checkFeatureEntitlement,
  getLiveMembershipPlans,
  resolveEffectiveMembership,
  type ErpFeatureKey,
} from '../services/membership.js';

/**
 * 轻量 ERP 功能权益门禁：
 * - 当系统开关 feature_membership_enforcement 关闭（默认）时直接放行，零数据库额外开销
 * - 管理员始终豁免
 * - 开启硬拦截后，校验用户有效套餐（含到期自动降级）是否包含目标 ERP 功能
 * - 读取系统开关发生异常时 fail-closed 返回 503，防止数据库/配置故障导致权益门禁被静默绕过
 */
export function requireFeatureEntitlement(feature: ErpFeatureKey) {
  return async function featureEntitlementPreHandler(request: FastifyRequest, reply: FastifyReply) {
    const user = (request as any).user;
    if (!user) return;
    if (user.isSuperAdmin || String(user.role || '').toUpperCase() === 'ADMIN') return;

    let enforced = false;
    try {
      enforced = Boolean(await getStrictConfig('feature_membership_enforcement'));
    } catch {
      return reply.status(503).send({
        code: 0,
        errorCode: 'MEMBERSHIP_CONFIG_UNAVAILABLE',
        msg: '会员权益配置暂时不可用，请稍后重试',
      });
    }
    if (!enforced) return;

    const [owner, plans] = await Promise.all([
      prisma.user.findUnique({
        where: { id: user.userId },
        select: { role: true, isSuperAdmin: true, membershipTier: true, membershipExpiresAt: true },
      }),
      getLiveMembershipPlans(),
    ]);

    const membership = resolveEffectiveMembership({
      rawTier: owner?.membershipTier,
      expiresAt: owner?.membershipExpiresAt,
      role: owner?.role ?? user.role,
      isSuperAdmin: owner?.isSuperAdmin ?? user.isSuperAdmin,
      plans,
    });
    const check = checkFeatureEntitlement({ membership, feature, enforced: true });
    if (!check.allowed) {
      return reply.status(403).send({
        code: 0,
        errorCode: 'MEMBERSHIP_FEATURE_REQUIRED',
        msg: check.reason || '当前套餐暂未包含该 ERP 功能，请升级会员或兑换时长',
        data: { feature, currentTier: membership.tier },
      });
    }
  };
}
