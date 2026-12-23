import { randomBytes } from 'node:crypto';
import { getConfig } from '../config/system-config-schema.js';

export type MembershipTier = 'FREE' | 'PRO' | 'ENTERPRISE';

export type ErpFeatureKey =
  | 'promotion_guard'
  | 'follow_patrol'
  | 'competitor_monitor'
  | 'advertising'
  | 'business_insights'
  | 'agent_mcp'
  | 'batch_export';

export interface ErpFeatureMeta {
  key: ErpFeatureKey;
  label: string;
  description: string;
}

export const ERP_FEATURE_CATALOG: readonly ErpFeatureMeta[] = Object.freeze([
  { key: 'promotion_guard', label: '促销自动防守', description: '自动识别亏本促销并退出，保护单品毛利' },
  { key: 'follow_patrol', label: '跟卖巡查', description: '定时巡查恶意跟卖并记录竞对信息' },
  { key: 'competitor_monitor', label: '竞品店铺监控', description: '跟踪竞品价格、上新与销量变化' },
  { key: 'advertising', label: '广告分析', description: '同步 Ozon 广告花费、ROI 与投放诊断' },
  { key: 'business_insights', label: '智能经营诊断', description: '全店利润结构、动销与滞销品智能诊断' },
  { key: 'agent_mcp', label: 'Agent / MCP 接入', description: '通过 MCP Token 接入外部自动化工作流' },
  { key: 'batch_export', label: '数据批量导出', description: '订单、流水、利润报表批量 CSV 导出' },
]);

const VALID_FEATURE_SET = new Set<string>(ERP_FEATURE_CATALOG.map((f) => f.key));

export interface MembershipPlanSpec {
  tier: MembershipTier;
  label: string;
  badge: string;
  monthlyPriceCny: number;
  maxShops: number;
  maxSubAccounts: number;
  dailyImageHostLimit: number;
  promoAutoGuard: boolean;
  features: ErpFeatureKey[];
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
    features: ['batch_export'],
    highlights: ['最多绑定 3 个店铺', '支持 2 个员工子账号', '精铺直连上架与基础订单/商品管理'],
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
    features: ['promotion_guard', 'follow_patrol', 'competitor_monitor', 'advertising', 'business_insights', 'batch_export'],
    highlights: ['最多绑定 20 个多平台店铺', '支持 10 个子账号协同', '开放促销防守、跟卖巡查、竞品监控与广告/经营分析'],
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
    features: ['promotion_guard', 'follow_patrol', 'competitor_monitor', 'advertising', 'business_insights', 'agent_mcp', 'batch_export'],
    highlights: ['最多绑定 200 个多平台店铺', '支持 50 个子账号协同', '全量 ERP 运营功能 + Agent / MCP 自动化接口'],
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
  features: ErpFeatureKey[];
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

function clampInt(val: unknown, min: number, max: number, fallback: number): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
}

function sanitizeFeatures(raw: unknown, fallback: ErpFeatureKey[]): ErpFeatureKey[] {
  if (!Array.isArray(raw)) return [...fallback];
  const dedup = new Set<ErpFeatureKey>();
  for (const item of raw) {
    const key = String(item || '').trim();
    if (VALID_FEATURE_SET.has(key)) dedup.add(key as ErpFeatureKey);
  }
  return [...dedup];
}

function buildPlanHighlights(plan: Omit<MembershipPlanSpec, 'highlights'>): string[] {
  const featureLabels = plan.features
    .map((k) => ERP_FEATURE_CATALOG.find((m) => m.key === k)?.label)
    .filter(Boolean) as string[];
  const list = [
    `最多绑定 ${plan.maxShops} 个多平台店铺`,
    `支持 ${plan.maxSubAccounts} 个子账号协同`,
  ];
  if (featureLabels.length > 0) {
    list.push(`包含功能：${featureLabels.slice(0, 4).join('、')}${featureLabels.length > 4 ? ` 等 ${featureLabels.length} 项` : ''}`);
  } else {
    list.push('精铺直连上架与基础订单/商品管理');
  }
  return list;
}

export function parseMembershipPlansConfig(rawJson: unknown): Record<MembershipTier, MembershipPlanSpec> {
  const base: Record<MembershipTier, MembershipPlanSpec> = {
    FREE: { ...MEMBERSHIP_PLANS.FREE, features: [...MEMBERSHIP_PLANS.FREE.features], highlights: [...MEMBERSHIP_PLANS.FREE.highlights] },
    PRO: { ...MEMBERSHIP_PLANS.PRO, features: [...MEMBERSHIP_PLANS.PRO.features], highlights: [...MEMBERSHIP_PLANS.PRO.highlights] },
    ENTERPRISE: { ...MEMBERSHIP_PLANS.ENTERPRISE, features: [...MEMBERSHIP_PLANS.ENTERPRISE.features], highlights: [...MEMBERSHIP_PLANS.ENTERPRISE.highlights] },
  };
  if (typeof rawJson !== 'string' || !rawJson.trim()) return base;

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    return base;
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return base;

  const obj = parsed as Record<string, any>;
  for (const tier of ['FREE', 'PRO', 'ENTERPRISE'] as const) {
    const patch = obj[tier];
    if (!patch || typeof patch !== 'object' || Array.isArray(patch)) continue;
    const def = base[tier];
    const label = typeof patch.label === 'string' && patch.label.trim() ? patch.label.trim().slice(0, 24) : def.label;
    const badge = typeof patch.badge === 'string' && patch.badge.trim() ? patch.badge.trim().slice(0, 12) : def.badge;
    const monthlyPriceCny = tier === 'FREE' ? 0 : clampInt(patch.monthlyPriceCny, 0, 99999, def.monthlyPriceCny);
    const maxShops = clampInt(patch.maxShops, 1, 10000, def.maxShops);
    const maxSubAccounts = clampInt(patch.maxSubAccounts, 0, 1000, def.maxSubAccounts);
    const dailyImageHostLimit = clampInt(patch.dailyImageHostLimit, 10, 100000, def.dailyImageHostLimit);
    const features = sanitizeFeatures(patch.features, def.features);
    const promoAutoGuard = features.includes('promotion_guard');
    const customHighlights = Array.isArray(patch.highlights)
      ? patch.highlights.map((x: unknown) => String(x || '').trim()).filter(Boolean).slice(0, 6)
      : [];
    const nextCore = {
      tier,
      label,
      badge,
      monthlyPriceCny,
      maxShops,
      maxSubAccounts,
      dailyImageHostLimit,
      promoAutoGuard,
      features,
    };
    base[tier] = {
      ...nextCore,
      highlights: customHighlights.length > 0 ? customHighlights : buildPlanHighlights(nextCore),
    };
  }
  return base;
}

const PLANS_CACHE_TTL_MS = 30_000;
let cachedPlans: { value: Record<MembershipTier, MembershipPlanSpec>; expiresAt: number } | null = null;

export function invalidateMembershipPlansCache(): void {
  cachedPlans = null;
}

export async function getLiveMembershipPlans(): Promise<Record<MembershipTier, MembershipPlanSpec>> {
  const isTestEnv = process.env.NODE_ENV === 'test' || Boolean(process.env.VITEST);
  if (!isTestEnv && cachedPlans && cachedPlans.expiresAt > Date.now()) {
    return cachedPlans.value;
  }
  try {
    const raw = await getConfig('membership_plans_config').catch(() => '');
    const plans = parseMembershipPlansConfig(raw);
    if (!isTestEnv) {
      cachedPlans = { value: plans, expiresAt: Date.now() + PLANS_CACHE_TTL_MS };
    }
    return plans;
  } catch {
    return parseMembershipPlansConfig('');
  }
}

export function resolveEffectiveMembership(input: {
  rawTier?: unknown;
  expiresAt?: Date | string | null;
  role?: string | null;
  isSuperAdmin?: boolean;
  now?: Date;
  plans?: Record<MembershipTier, MembershipPlanSpec>;
}): ResolvedMembership {
  const now = input.now ?? new Date();
  const plans = input.plans ?? MEMBERSHIP_PLANS;
  const rawTier = normalizeMembershipTier(input.rawTier);
  const expDate = input.expiresAt ? new Date(input.expiresAt) : null;
  const hasValidExpiry = Boolean(expDate && Number.isFinite(expDate.getTime()));

  if (input.isSuperAdmin || String(input.role || '').toUpperCase() === 'ADMIN') {
    const plan = plans.ENTERPRISE;
    return {
      tier: 'ENTERPRISE',
      rawTier: rawTier === 'FREE' ? 'ENTERPRISE' : rawTier,
      label: plan.label,
      badge: plan.badge,
      expiresAt: hasValidExpiry ? expDate!.toISOString() : null,
      daysRemaining: null,
      expired: false,
      features: ERP_FEATURE_CATALOG.map((f) => f.key),
      limits: {
        maxShops: plan.maxShops,
        maxSubAccounts: plan.maxSubAccounts,
        dailyImageHostLimit: plan.dailyImageHostLimit,
        promoAutoGuard: true,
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

  const plan = plans[effectiveTier];
  return {
    tier: effectiveTier,
    rawTier,
    label: plan.label,
    badge: plan.badge,
    expiresAt: hasValidExpiry ? expDate!.toISOString() : null,
    daysRemaining,
    expired,
    features: [...plan.features],
    limits: {
      maxShops: plan.maxShops,
      maxSubAccounts: plan.maxSubAccounts,
      dailyImageHostLimit: plan.dailyImageHostLimit,
      promoAutoGuard: plan.features.includes('promotion_guard'),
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

export function checkFeatureEntitlement(input: {
  membership: ResolvedMembership;
  feature: ErpFeatureKey;
  enforced: boolean;
}): { allowed: boolean; warning?: string; reason?: string } {
  const { membership, feature, enforced } = input;
  if (membership.features.includes(feature)) {
    return { allowed: true };
  }
  const meta = ERP_FEATURE_CATALOG.find((f) => f.key === feature);
  const label = meta?.label || feature;
  const msg = `当前「${membership.label}」暂未包含「${label}」功能，请前往「财务管理 → 余额与会员」升级或兑换时长`;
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
  plans?: Record<MembershipTier, MembershipPlanSpec>;
}): { newTier: 'PRO' | 'ENTERPRISE'; newExpiresAt: Date; totalCny: number; daysAdded: number } {
  const now = input.now ?? new Date();
  const plans = input.plans ?? MEMBERSHIP_PLANS;
  const plan = plans[input.targetTier];
  const daysAdded = input.months * 30;
  const currentTier = normalizeMembershipTier(input.currentTier);
  const currentExp = input.currentExpiresAt ? new Date(input.currentExpiresAt) : null;
  const hasFutureExpiry = Boolean(currentExp && Number.isFinite(currentExp.getTime()) && currentExp.getTime() > now.getTime());
  const isPermanentPaid = currentTier !== 'FREE' && !currentExp;
  const isActivePaid = currentTier !== 'FREE' && (hasFutureExpiry || isPermanentPaid);

  if (isPermanentPaid) {
    throw new Error('当前已是长期有效会员，如需调整套餐档位请联系管理员处理');
  }
  if (isActivePaid && TIER_RANK[currentTier] > TIER_RANK[input.targetTier]) {
    throw new Error('当前高档会员尚未到期，暂不支持直接降档续费');
  }

  const anchorMs = currentTier === input.targetTier && hasFutureExpiry
    ? currentExp!.getTime()
    : now.getTime();
  return {
    newTier: input.targetTier,
    newExpiresAt: new Date(anchorMs + daysAdded * 86400000),
    totalCny: Math.round(plan.monthlyPriceCny * input.months * 100) / 100,
    daysAdded,
  };
}

const TIER_RANK: Record<MembershipTier, number> = { FREE: 0, PRO: 1, ENTERPRISE: 2 };

/**
 * 管理员快捷延长时长 / 兑换码叠加时长计算：
 * - 若当前已有未到期付费会员，从现有到期日叠加（绝不吞剩余天数）
 * - 若当前已是同档或更高档「长期有效会员」（membershipExpiresAt === null），保持长期有效绝不覆写为有限天数
 * - 套餐等级取 max(当前未到期等级, 目标等级)，避免高档用户兑换低档体验卡时被意外降档
 */
export function computeMembershipExtension(input: {
  currentTier?: unknown;
  currentExpiresAt?: Date | string | null;
  targetTier?: 'PRO' | 'ENTERPRISE';
  days: number;
  now?: Date;
}): { newTier: 'PRO' | 'ENTERPRISE'; newExpiresAt: Date | null; daysAdded: number; alreadyPermanent?: boolean } {
  const now = input.now ?? new Date();
  const days = Math.min(3650, Math.max(1, Math.round(input.days)));
  const currentTier = normalizeMembershipTier(input.currentTier);
  const currentExp = input.currentExpiresAt ? new Date(input.currentExpiresAt) : null;
  const hasFutureExpiry = Boolean(currentExp && Number.isFinite(currentExp.getTime()) && currentExp.getTime() > now.getTime());
  const isPermanentPaid = currentTier !== 'FREE' && !currentExp;
  const activeCurrentTier: MembershipTier = currentTier !== 'FREE' && (hasFutureExpiry || isPermanentPaid) ? currentTier : 'FREE';

  const desired: 'PRO' | 'ENTERPRISE' = input.targetTier
    ?? (activeCurrentTier === 'ENTERPRISE' ? 'ENTERPRISE' : 'PRO');
  const finalTier: 'PRO' | 'ENTERPRISE' =
    TIER_RANK[activeCurrentTier] > TIER_RANK[desired]
      ? (activeCurrentTier as 'PRO' | 'ENTERPRISE')
      : desired;

  if (isPermanentPaid) {
    return {
      newTier: finalTier,
      newExpiresAt: null,
      daysAdded: 0,
      alreadyPermanent: true,
    };
  }

  const anchorMs = activeCurrentTier !== 'FREE' && hasFutureExpiry ? currentExp!.getTime() : now.getTime();
  return {
    newTier: finalTier,
    newExpiresAt: new Date(anchorMs + days * 86400000),
    daysAdded: days,
  };
}

const CODE_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';

export function generateRedeemCode(prefix = 'SS'): string {
  const bytes = randomBytes(12);
  let raw = '';
  for (let i = 0; i < 12; i++) {
    raw += CODE_ALPHABET[bytes[i]! % CODE_ALPHABET.length];
  }
  return `${prefix}-${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8, 12)}`;
}

export function normalizeRedeemCode(input: unknown): string {
  const cleaned = String(input || '').trim().toUpperCase().replace(/[^A-Z0-9-]/g, '');
  return cleaned.slice(0, 32);
}

export interface SignupTrialConfig {
  days: number;
  tier: 'PRO' | 'ENTERPRISE';
}

export interface SignupTrialGrant {
  granted: boolean;
  days: number;
  membershipTier: MembershipTier;
  membershipExpiresAt: Date | null;
  membershipNote: string | null;
}

export function computeSignupTrialGrant(input: {
  trialDays: unknown;
  trialTier?: unknown;
  now?: Date;
}): SignupTrialGrant {
  const days = clampInt(input.trialDays, 0, 365, 0);
  if (days <= 0) {
    return {
      granted: false,
      days: 0,
      membershipTier: 'FREE',
      membershipExpiresAt: null,
      membershipNote: null,
    };
  }
  const now = input.now ?? new Date();
  const tier: 'PRO' | 'ENTERPRISE' = String(input.trialTier || 'PRO').trim().toUpperCase() === 'ENTERPRISE'
    ? 'ENTERPRISE'
    : 'PRO';
  return {
    granted: true,
    days,
    membershipTier: tier,
    membershipExpiresAt: new Date(now.getTime() + days * 86400000),
    membershipNote: `新用户注册赠送 ${days} 天免费试用`,
  };
}

export async function getLiveSignupTrialConfig(): Promise<SignupTrialConfig> {
  try {
    const [rawDays, rawTier] = await Promise.all([
      getConfig('membership_signup_trial_days').catch(() => 7),
      getConfig('membership_signup_trial_tier').catch(() => 'PRO'),
    ]);
    return {
      days: clampInt(rawDays, 0, 365, 7),
      tier: String(rawTier || 'PRO').trim().toUpperCase() === 'ENTERPRISE' ? 'ENTERPRISE' : 'PRO',
    };
  } catch {
    return { days: 7, tier: 'PRO' };
  }
}
