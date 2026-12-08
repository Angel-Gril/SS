// 精铺扩展 ERP 图床转存配额与开关守卫（防脚本刷爆 R2/OSS 流量与存储）。
// 仅对已通过 authenticateCollectDevice 的合法 ERP 账号生效；非 ERP 账号在鉴权层已被拒绝。

export interface ExtensionImageHostQuotaResult {
  allowed: boolean;
  reason?: 'disabled' | 'quota_exceeded';
  used: number;
  limit: number;
}

export interface ExtensionImageHostQuotaGuardDeps {
  isEnabled: () => Promise<boolean>;
  getDailyLimit: () => Promise<number>;
  incrementDailyCount: (redisKey: string, ttlSeconds: number) => Promise<number>;
  now?: () => Date;
}

const DAILY_COUNTER_TTL_SECONDS = 90_000;

function utcDayKey(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function createExtensionImageHostQuotaGuard(deps: ExtensionImageHostQuotaGuardDeps) {
  const now = deps.now || (() => new Date());
  return {
    async check(ownerUserId: string): Promise<ExtensionImageHostQuotaResult> {
      const enabled = await deps.isEnabled();
      if (!enabled) {
        return { allowed: false, reason: 'disabled', used: 0, limit: 0 };
      }
      const rawLimit = Number(await deps.getDailyLimit());
      const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.floor(rawLimit) : 0;
      if (limit === 0) {
        return { allowed: true, used: 0, limit: 0 };
      }
      const key = `ext-img-host:${ownerUserId}:${utcDayKey(now())}`;
      const used = await deps.incrementDailyCount(key, DAILY_COUNTER_TTL_SECONDS);
      if (used > limit) {
        return { allowed: false, reason: 'quota_exceeded', used, limit };
      }
      return { allowed: true, used, limit };
    },
  };
}
