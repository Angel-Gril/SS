export type MembershipTier = 'FREE' | 'PRO' | 'ENTERPRISE';

export interface MembershipPlanSpec {
  tier: MembershipTier;
  label: string;
  badge: string;
  monthlyPriceCny: number;
  maxShops: number;
  maxSubAccounts: number;
  dailyImageHostLimit: number;
  promoAutoGuard: boolean;
  highlights: string[];
}

export const MEMBERSHIP_PLANS: Record<MembershipTier, MembershipPlanSpec> = Object.freeze({
  FREE: {
    tier: 'FREE',
    label: '基础版',
    badge: '基础版',
    monthlyPriceCny: 0,
    maxShops: 3,
    maxSubAccounts: 2,
    dailyImageHostLimit: 100,
    promoAutoGuard: false,
    highlights: ['最多绑定 3 个店铺', '支持 2 个员工子账号', '精铺直连与每日 100 张图床转存'],
  },
  PRO: {
    tier: 'PRO',
    label: '专业版 VIP',
    badge: 'VIP',
    monthlyPriceCny: 99,
    maxShops: 20,
    maxSubAccounts: 10,
    dailyImageHostLimit: 1000,
    promoAutoGuard: true,
    highlights: ['最多绑定 20 个多平台店铺', '支持 10 个子账号协同', '每日 1,000 张精铺图床 + 促销自动防守'],
  },
  ENTERPRISE: {
    tier: 'ENTERPRISE',
    label: '旗舰版 SVIP',
    badge: 'SVIP',
    monthlyPriceCny: 299,
    maxShops: 200,
    maxSubAccounts: 50,
    dailyImageHostLimit: 10000,
    promoAutoGuard: true,
    highlights: ['最多绑定 200 个多平台店铺', '支持 50 个子账号协同', '高配额图床转存 + 全功能运营自动化'],
  },
});

export interface ResolvedMembership {
  tier: MembershipTier;
  rawTier: MembershipTier;
  label: string;
  badge: string;
  expiresAt: string | null;
  daysRemaining: number | null;
  expired: boolean;
  limits: {
    maxShops: number;
    maxSubAccounts: number;
    dailyImageHostLimit: number;
    promoAutoGuard: boolean;
  };
}

export function normalizeMembershipTier(value: unknown): MembershipTier {
  const upper = String(value || 'FREE').trim().toUpperCase();
  if (upper === 'PRO' || upper === 'ENTERPRISE') return upper;
  return 'FREE';
}

export function resolveEffectiveMembership(input: {
  rawTier?: unknown;
  expiresAt?: Date | string | null;
  role?: string | null;
  isSuperAdmin?: boolean;
  now?: Date;
}): ResolvedMembership {
  const now = input.now ?? new Date();
  const rawTier = normalizeMembershipTier(input.rawTier);
  const expDate = input.expiresAt ? new Date(input.expiresAt) : null;
  const hasValidExpiry = Boolean(expDate && Number.isFinite(expDate.getTime()));

  if (input.isSuperAdmin || String(input.role || '').toUpperCase() === 'ADMIN') {
    const plan = MEMBERSHIP_PLANS.ENTERPRISE;
    return {
      tier: 'ENTERPRISE',
      rawTier: rawTier === 'FREE' ? 'ENTERPRISE' : rawTier,
      label: plan.label,
      badge: plan.badge,
      expiresAt: hasValidExpiry ? expDate!.toISOString() : null,
      daysRemaining: null,
      expired: false,
      limits: {
        maxShops: plan.maxShops,
        maxSubAccounts: plan.maxSubAccounts,
        dailyImageHostLimit: plan.dailyImageHostLimit,
        promoAutoGuard: plan.promoAutoGuard,
      },
    };
  }

  let effectiveTier: MembershipTier = rawTier;
  let expired = false;
  let daysRemaining: number | null = null;

  if (rawTier !== 'FREE' && hasValidExpiry) {
    const diffMs = expDate!.getTime() - now.getTime();
    if (diffMs <= 0) {
      effectiveTier = 'FREE';
      expired = true;
      daysRemaining = 0;
    } else {
      daysRemaining = Math.ceil(diffMs / 86400000);
    }
  }

  const plan = MEMBERSHIP_PLANS[effectiveTier];
  return {
    tier: effectiveTier,
    rawTier,
    label: plan.label,
    badge: plan.badge,
    expiresAt: hasValidExpiry ? expDate!.toISOString() : null,
    daysRemaining,
    expired,
    limits: {
      maxShops: plan.maxShops,
      maxSubAccounts: plan.maxSubAccounts,
      dailyImageHostLimit: plan.dailyImageHostLimit,
      promoAutoGuard: plan.promoAutoGuard,
    },
  };
}

export function checkShopCreationQuota(input: {
  membership: ResolvedMembership;
  currentShopCount: number;
  enforced: boolean;
}): { allowed: boolean; warning?: string; reason?: string } {
  const { membership, currentShopCount, enforced } = input;
  if (currentShopCount < membership.limits.maxShops) {
    return { allowed: true };
  }
  const msg = `当前「${membership.label}」套餐建议绑定店铺上限为 ${membership.limits.maxShops} 个（已绑定 ${currentShopCount} 个），升级专业版 VIP 可解锁更多店铺额度`;
  if (!enforced) {
    return { allowed: true, warning: msg };
  }
  return { allowed: false, reason: msg };
}

export function computeMembershipRenewal(input: {
  currentTier?: unknown;
  currentExpiresAt?: Date | string | null;
  targetTier: 'PRO' | 'ENTERPRISE';
  months: 1 | 3 | 12;
  now?: Date;
}): { newTier: 'PRO' | 'ENTERPRISE'; newExpiresAt: Date; totalCny: number; daysAdded: number } {
  const now = input.now ?? new Date();
  const plan = MEMBERSHIP_PLANS[input.targetTier];
  const daysAdded = input.months * 30;
  const currentTier = normalizeMembershipTier(input.currentTier);
  const currentExp = input.currentExpiresAt ? new Date(input.currentExpiresAt) : null;
  const anchorMs = currentTier === input.targetTier && currentExp && Number.isFinite(currentExp.getTime()) && currentExp.getTime() > now.getTime()
    ? currentExp.getTime()
    : now.getTime();
  return {
    newTier: input.targetTier,
    newExpiresAt: new Date(anchorMs + daysAdded * 86400000),
    totalCny: Math.round(plan.monthlyPriceCny * input.months * 100) / 100,
    daysAdded,
  };
}
