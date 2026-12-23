'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Clock, X } from 'lucide-react';
import type { AuthUser } from 'shared';

const DISMISS_PREFIX = 'ss-erp:membership-expiry-dismissed:';

export function MembershipExpiryBanner({ user }: { user: AuthUser }) {
  const [dismissed, setDismissed] = useState(true);
  const membership = user.membership;

  const shouldShow = Boolean(
    user.role === 'USER'
      && membership
      && (membership.expired || (membership.tier !== 'FREE' && membership.daysRemaining !== null && membership.daysRemaining <= 7)),
  );

  const todayKey = `${DISMISS_PREFIX}${new Date().toISOString().slice(0, 10)}`;

  useEffect(() => {
    if (!shouldShow || typeof window === 'undefined') {
      setDismissed(true);
      return;
    }
    try {
      setDismissed(window.sessionStorage.getItem(todayKey) === '1');
    } catch {
      setDismissed(false);
    }
  }, [shouldShow, todayKey]);

  if (!shouldShow || dismissed || !membership) return null;

  function handleDismiss() {
    setDismissed(true);
    try {
      window.sessionStorage.setItem(todayKey, '1');
    } catch {
      /* ignore */
    }
  }

  const text = membership.expired
    ? '您的会员使用时长已到期，当前已自动切回基础版，续费或输入兑换码即可立即恢复完整功能。'
    : `您的「${membership.label}」剩余 ${membership.daysRemaining} 天到期${membership.expiresAt ? `（${membership.expiresAt.slice(0, 10)}）` : ''}，提前续费或兑换卡密可无缝叠加时长。`;

  return (
    <div className="border-b border-amber-200 bg-amber-50/90 px-4 py-2 text-xs text-amber-900 dark:border-amber-800/70 dark:bg-amber-950/50 dark:text-amber-200 flex items-center justify-between gap-3">
      <div className="flex items-center gap-2 min-w-0">
        <Clock className="h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
        <span className="truncate">{text}</span>
      </div>
      <div className="flex items-center gap-2 shrink-0">
        <Link
          href="/finance"
          className="rounded border border-amber-400/70 bg-background/80 px-2.5 py-0.5 font-medium text-amber-900 hover:bg-background dark:text-amber-200"
        >
          续费 / 兑换时长
        </Link>
        <button
          type="button"
          onClick={handleDismiss}
          className="rounded p-0.5 text-amber-700 hover:bg-amber-200/60 dark:text-amber-300 dark:hover:bg-amber-900/60"
          aria-label="暂时关闭提醒"
          title="本次会话不再提示"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}
