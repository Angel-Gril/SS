'use client';

import { useEffect, useState, useRef } from 'react';
import { Menu, Bell, LogOut, User, ArrowLeftRight, Key, Megaphone, Crown } from 'lucide-react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { api, tokenStore } from '@/lib/api';
import { formatDate } from '@/lib/utils';
import { GlobalSearch } from '@/components/global-search';
import { ExtensionTokenDialog } from '@/components/extension-token-dialog';
import { ExtensionDeviceAutoConnect } from '@/components/extension-device-auto-connect';
import { AccentThemeSwitcher } from '@/components/layout/accent-theme-switcher';
import { sendToExtension } from '@/lib/extension-device-bridge';
import { isSemverOlder } from '@/lib/semver';
import type { AuthUser } from 'shared';

interface TopbarProps {
  user: AuthUser;
  collapsed: boolean;
  onToggle: () => void;
}

interface NotifItem {
  id: string;
  type: string;
  title: string;
  content: string | null;
  link: string | null;
  read: boolean;
  createdAt: string;
}

export function Topbar({ user, onToggle }: TopbarProps) {
  const router = useRouter();
  const [unreadCount, setUnreadCount] = useState(0);
  const [announcementUnread, setAnnouncementUnread] = useState(0);
  const [notifOpen, setNotifOpen] = useState(false);
  const [recentNotifs, setRecentNotifs] = useState<NotifItem[]>([]);
  const [extensionConnected, setExtensionConnected] = useState(false);
  const [extensionOutdated, setExtensionOutdated] = useState(false);
  const [latestExtVersion, setLatestExtVersion] = useState('');
  const dropdownRef = useRef<HTMLDivElement>(null);
  const stableAccountLabel = user.accountCode || `ID ${user.id.slice(0, 8)}`;

  useEffect(() => {
    let cancelled = false;
    let latestCached = '';
    const checkStatus = () => {
      void Promise.all([
        sendToExtension<{ state?: string; version?: string }>({ type: 'ss-erp:extension-device-status' }, 2500).catch(() => ({ ok: false, data: undefined })),
        latestCached
          ? Promise.resolve({ code: 1, data: { version: latestCached } })
          : api.get<{ version?: string }>('/api/extensions/latest').catch(() => ({ code: 0, data: undefined })),
      ]).then(([extRes, latestRes]) => {
        if (cancelled) return;
        const latestVer = latestRes.code === 1 && latestRes.data?.version
          ? String(latestRes.data.version).trim().replace(/^v/i, '')
          : '';
        if (latestVer) {
          latestCached = latestVer;
          setLatestExtVersion(latestVer);
        }
        if (extRes.ok && extRes.data?.state === 'paired') {
          setExtensionConnected(true);
          const installed = String(extRes.data.version || '').trim().replace(/^v/i, '');
          setExtensionOutdated(Boolean(installed && latestVer && isSemverOlder(installed, latestVer)));
        }
      });
    };
    const onStatusUpdated = (event: Event) => {
      const detail = (event as CustomEvent<{ state?: string; version?: string }>).detail;
      if (detail?.state === 'paired') {
        setExtensionConnected(true);
        const installed = String(detail.version || '').trim().replace(/^v/i, '');
        if (installed && latestCached) {
          setExtensionOutdated(isSemverOlder(installed, latestCached));
        }
      } else {
        checkStatus();
      }
    };
    checkStatus();
    window.addEventListener('ss-erp:extension-status-updated', onStatusUpdated);
    window.addEventListener('ss-erp:extension-device-connected', checkStatus);
    return () => {
      cancelled = true;
      window.removeEventListener('ss-erp:extension-status-updated', onStatusUpdated);
      window.removeEventListener('ss-erp:extension-device-connected', checkStatus);
    };
  }, []);

  useEffect(() => {
    const refreshBadges = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      void loadUnreadCount();
      void loadAnnouncementUnread();
    };
    refreshBadges();
    const interval = setInterval(refreshBadges, 90_000);
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') refreshBadges();
    };
    const onNotificationsUpdated = () => { void loadUnreadCount(); };
    const onAnnouncementsUpdated = () => { void loadAnnouncementUnread(); };
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('ss-erp:notifications-updated', onNotificationsUpdated);
    window.addEventListener('ss-erp:announcements-updated', onAnnouncementsUpdated);
    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('ss-erp:notifications-updated', onNotificationsUpdated);
      window.removeEventListener('ss-erp:announcements-updated', onAnnouncementsUpdated);
    };
  }, []);

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setNotifOpen(false);
      }
    }
    if (notifOpen) document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [notifOpen]);

  async function loadUnreadCount() {
    const res = await api.get<{ count: number }>('/api/notifications/unread-count');
    if (res.code === 1 && res.data) setUnreadCount(res.data.count);
  }

  async function loadAnnouncementUnread() {
    const res = await api.get<{ count: number }>('/api/announcements/unread-count');
    if (res.code === 1 && res.data) setAnnouncementUnread(res.data.count);
  }

  async function handleBellClick() {
    if (!notifOpen) {
      const res = await api.get<{ total: number; rows: NotifItem[] }>('/api/notifications?limit=5');
      if (res.code === 1 && res.data) setRecentNotifs(res.data.rows);
    }
    setNotifOpen(!notifOpen);
  }

  async function handleLogout() {
    await api.post('/api/auth/logout');
    tokenStore.clear();
    router.replace('/login');
  }

  return (
    <header className="h-16 border-b bg-card/95 backdrop-blur supports-[backdrop-filter]:bg-card/80 flex items-center justify-between gap-1 px-2 min-[420px]:gap-3 min-[420px]:px-4 shrink-0 sticky top-0 z-30">
      <div className="flex items-center gap-1 min-[420px]:gap-3 min-w-0 flex-1 max-w-md">
        <Button variant="ghost" size="icon" className="shrink-0" onClick={onToggle} aria-label="切换导航菜单">
          <Menu className="h-5 w-5" />
        </Button>
        <div className="min-w-0 flex-1 whitespace-nowrap">
          <GlobalSearch />
        </div>
      </div>

      <div className="flex items-center gap-0 min-[420px]:gap-2 shrink-0 whitespace-nowrap">
        <ExtensionDeviceAutoConnect />

        {(user as any).role === 'USER' && (user as any).isTransitProvider && (
          <PortalSwitcher activePortal={(user as any).activePortal || 'user'} />
        )}

        {user.role === 'USER' && user.membership && (
          <Link
            href="/finance"
            title={
              user.membership.tier === 'FREE'
                ? '当前为基础版，点击查看专业版/企业版会员权益'
                : `当前为${user.membership.label}${user.membership.daysRemaining !== null ? `（剩余 ${user.membership.daysRemaining} 天）` : ''}`
            }
            className={`hidden md:inline-flex items-center gap-1 h-8 px-2.5 rounded-md border text-xs font-medium transition-colors ${
              user.membership.tier === 'ENTERPRISE'
                ? 'border-amber-300 bg-amber-50/80 text-amber-800 hover:bg-amber-100/80 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-300'
                : user.membership.tier === 'PRO'
                  ? 'border-primary/30 bg-primary/10 text-primary hover:bg-primary/15'
                  : 'border-border bg-muted/40 text-muted-foreground hover:bg-muted'
            }`}
          >
            <Crown className="h-3.5 w-3.5 shrink-0" />
            <span>{user.membership.label}</span>
          </Link>
        )}

        <ExtensionTokenDialog
          trigger={
            <Button
              variant="outline"
              size="sm"
              className={`h-8 gap-1.5 text-xs font-medium ${
                extensionOutdated
                  ? 'border-amber-300 bg-amber-50/80 text-amber-800 hover:bg-amber-50 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-300'
                  : extensionConnected
                    ? 'border-emerald-200 bg-emerald-50/70 text-emerald-700 hover:bg-emerald-50 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300'
                    : ''
              }`}
              title={extensionOutdated ? `发现新版扩展 v${latestExtVersion}，点击查看更新` : '查看浏览器扩展连接状态'}
            >
              {extensionOutdated ? (
                <span className="h-2 w-2 rounded-full bg-amber-500 shrink-0" aria-hidden />
              ) : extensionConnected ? (
                <span className="h-2 w-2 rounded-full bg-emerald-500 shrink-0" aria-hidden />
              ) : (
                <Key className="h-3.5 w-3.5 text-primary" />
              )}
              <span className="hidden sm:inline">
                {extensionOutdated ? `扩展可更新 v${latestExtVersion}` : extensionConnected ? '扩展已连' : '连接扩展'}
              </span>
            </Button>
          }
        />

        <Link href="/announcements" title="公告">
          <Button variant="ghost" size="icon" className="relative">
            <Megaphone className="h-4.5 w-4.5" />
            {announcementUnread > 0 && (
              <span className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] flex items-center justify-center rounded-full bg-destructive text-destructive-foreground text-[10px] font-bold px-1">
                {announcementUnread > 99 ? '99+' : announcementUnread}
              </span>
            )}
          </Button>
        </Link>

        <div className="relative" ref={dropdownRef}>
          <Button variant="ghost" size="icon" className="relative" onClick={handleBellClick}>
            <Bell className="h-4.5 w-4.5" />
            {unreadCount > 0 && (
              <span className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] flex items-center justify-center rounded-full bg-destructive text-destructive-foreground text-[10px] font-bold px-1">
                {unreadCount > 99 ? '99+' : unreadCount}
              </span>
            )}
          </Button>
          {notifOpen && (
            <div className="absolute right-0 top-full mt-2 w-80 bg-background border rounded-lg shadow-lg z-50 overflow-hidden">
              <div className="px-4 py-2.5 border-b font-medium text-sm">通知</div>
              {recentNotifs.length === 0 ? (
                <div className="py-6 text-center text-sm text-muted-foreground">暂无通知</div>
              ) : (
                <div className="max-h-[300px] overflow-y-auto">
                  {recentNotifs.map((n) => (
                    <div key={n.id} className={`px-4 py-2.5 border-b last:border-0 hover:bg-accent transition-colors ${!n.read ? 'bg-primary/5' : ''}`}>
                      <div className="text-sm font-medium truncate">{n.title}</div>
                      <div className="text-xs text-muted-foreground mt-0.5">{formatDate(n.createdAt)}</div>
                    </div>
                  ))}
                </div>
              )}
              <Link
                href="/notifications"
                onClick={() => setNotifOpen(false)}
                className="block px-4 py-2.5 text-center text-xs text-primary hover:bg-accent border-t"
              >
                查看全部
              </Link>
            </div>
          )}
        </div>

        <div className="flex items-center gap-0 min-[420px]:gap-2 min-[420px]:ml-2 min-[420px]:pl-2 min-[420px]:border-l shrink-0">
          <AccentThemeSwitcher />
          <div className="h-8 w-8 rounded-full bg-primary/10 hidden min-[420px]:flex items-center justify-center shrink-0">
            <User className="h-4 w-4 text-primary" />
          </div>
          <div className="hidden lg:flex flex-col leading-tight min-w-0 max-w-[170px]">
            <span className="text-sm font-medium truncate">
              {user.nickname || user.phone}
              {user.accountCode && (
                <span className="ml-1.5 text-[10px] font-mono px-1 py-0.5 rounded bg-muted text-muted-foreground">
                  {user.accountCode}
                </span>
              )}
            </span>
            <span className="text-[10px] text-muted-foreground truncate">
              {user.phone} · {stableAccountLabel}
            </span>
            {user.isSubAccount && user.parentAccountCode && (
              <span className="text-[10px] text-muted-foreground truncate">
                子账号 · 主账号 {user.parentAccountCode}{user.parentNickname ? `（${user.parentNickname}）` : ''}
              </span>
            )}
          </div>
          <Button variant="ghost" size="icon" className="shrink-0" onClick={handleLogout} title="退出登录">
            <LogOut className="h-4 w-4" />
          </Button>
        </div>
      </div>
    </header>
  );
}

function PortalSwitcher({ activePortal }: { activePortal: string }) {
  const [portal, setPortal] = useState(activePortal);
  const [switching, setSwitching] = useState(false);

  async function toggle() {
    const next = portal === 'user' ? 'warehouse' : 'user';
    setSwitching(true);
    const res = await api.post('/api/user/switch-portal', { portal: next });
    setSwitching(false);
    if (res.code === 1) {
      setPortal(next);
      // 硬跳：重新加载 /me 拿最新 activePortal，并落到目标端首页
      window.location.href = next === 'warehouse' ? '/warehouse' : '/orders';
    }
  }

  return (
    <Button
      variant="outline"
      size="sm"
      onClick={toggle}
      disabled={switching}
      aria-label={portal === 'warehouse' ? '切换到用户端' : '切换到仓库端'}
      className={`text-xs gap-1.5 max-[450px]:px-2 ${portal === 'warehouse' ? 'bg-primary/10 border-primary/30 text-primary' : ''}`}
    >
      <ArrowLeftRight className="h-3.5 w-3.5" />
      <span className="max-[450px]:sr-only">{portal === 'user' ? '用户端' : '仓库端'}</span>
    </Button>
  );
}
