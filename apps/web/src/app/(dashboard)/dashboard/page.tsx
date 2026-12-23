'use client';

import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Clock,
  Crown,
  DollarSign,
  Package,
  RefreshCw,
  ShoppingCart,
  Store,
  TrendingDown,
  TrendingUp,
  Upload,
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api';
import { formatCurrency } from '@/lib/utils';
import { OrderChart } from '@/components/dashboard/order-chart';
import { NoticeList } from '@/components/dashboard/notice-list';
import { RecentActivityCard } from '@/components/dashboard/recent-activity-card';
import { ProfitRankingCard } from '@/components/dashboard/profit-ranking-card';
import { EcosystemGridCard } from '@/components/dashboard/ecosystem-grid-card';
import { InvalidShopKeyBanner, type ShopHealthSummary } from '@/components/shops/invalid-shop-key-banner';

interface DashboardStats {
  shopCount: number;
  productCount: number;
  orderCount: number;
  pendingOrders: number;
  overdueOrders?: number;
  failedListingJobs?: number;
  runningListingJobs?: number;
  promotionGuardDeactivated24h?: number;
  promotionGuardErrorCount?: number;
  todayRevenue: string;
  monthOrderCount?: number;
  prevMonthOrderCount?: number;
  monthOverdueOrders?: number;
  prevMonthOverdueOrders?: number;
  monthRevenueCny?: number;
  prevMonthRevenueCny?: number;
  monthPurchaseCostCny?: number;
  monthEstimatedProfitCny?: number;
  avgOrderValueCny?: number;
}

function getGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return '早上好';
  if (hour < 18) return '下午好';
  return '晚上好';
}

function formatMomDelta(current: number, previous: number): { label: string; positive: boolean } | null {
  if (previous <= 0 && current <= 0) return null;
  if (previous <= 0) return { label: '+100% 较上月', positive: true };
  const pct = ((current - previous) / previous) * 100;
  const sign = pct >= 0 ? '+' : '';
  return { label: `${sign}${pct.toFixed(1)}% 较上月`, positive: pct >= 0 };
}

interface DashboardMembershipSummary {
  tier: 'FREE' | 'PRO' | 'ENTERPRISE';
  label: string;
  badge: string;
  expiresAt: string | null;
  daysRemaining: number | null;
  expired: boolean;
  limits?: { maxShops: number; maxSubAccounts: number };
  usage?: { shops: number };
}

export default function DashboardPage() {
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [shops, setShops] = useState<ShopHealthSummary[] | null>(null);
  const [membership, setMembership] = useState<DashboardMembershipSummary | null>(null);
  const [userRole, setUserRole] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const loadSeqRef = useRef(0);

  async function loadAll(forceRefresh = false) {
    const seq = ++loadSeqRef.current;
    setLoading(true);
    setLoadError('');
    try {
      const options = forceRefresh ? { noCache: true } : undefined;
      const [statsRes, shopsRes, meRes] = await Promise.allSettled([
        api.get<DashboardStats>(forceRefresh ? '/api/dashboard/stats?refresh=1' : '/api/dashboard/stats', options),
        api.get<ShopHealthSummary[]>('/api/shops', options),
        api.get<{ role?: string; membership?: DashboardMembershipSummary }>('/api/user/me', options),
      ]);
      if (seq !== loadSeqRef.current) return;

      const failed: string[] = [];
      if (statsRes.status === 'fulfilled' && statsRes.value.code === 1 && statsRes.value.data) {
        setStats(statsRes.value.data);
      } else {
        setStats(null);
        failed.push('经营统计');
      }
      if (shopsRes.status === 'fulfilled' && shopsRes.value.code === 1 && Array.isArray(shopsRes.value.data)) {
        setShops(shopsRes.value.data);
      } else {
        setShops(null);
        failed.push('店铺状态');
      }
      if (meRes.status === 'fulfilled' && meRes.value.code === 1 && meRes.value.data) {
        setUserRole(meRes.value.data.role || '');
        setMembership(meRes.value.data.membership ?? null);
      } else {
        setMembership(null);
        failed.push('账号信息');
      }
      if (failed.length) setLoadError(`${failed.join('、')}加载失败，请重试`);
    } catch {
      if (seq === loadSeqRef.current) setLoadError('工作台数据加载失败，请重试');
    } finally {
      if (seq === loadSeqRef.current) setLoading(false);
    }
  }

  useEffect(() => {
    void loadAll();
    return () => { loadSeqRef.current += 1; };
  }, []);

  const todayLabel = useMemo(() => {
    const d = new Date();
    return new Intl.DateTimeFormat('zh-CN', {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
      weekday: 'long',
    }).format(d);
  }, []);

  const invalidShops = useMemo(
    () => (shops ?? []).filter((s) => s.status === 'ERROR' || /401|403|deactivated|invalid/i.test(String(s.errorMessage || ''))),
    [shops],
  );

  const overdueOrders = stats?.overdueOrders ?? 0;
  const pendingOrders = stats?.pendingOrders ?? 0;
  const failedListingJobs = stats?.failedListingJobs ?? 0;
  const runningListingJobs = stats?.runningListingJobs ?? 0;
  const promotionGuardDeactivated24h = stats?.promotionGuardDeactivated24h ?? 0;
  const promotionGuardErrorCount = stats?.promotionGuardErrorCount ?? 0;
  const monthOrders = stats?.monthOrderCount ?? stats?.orderCount ?? 0;
  const monthRevenueCny = stats?.monthRevenueCny ?? 0;
  const monthCostCny = stats?.monthPurchaseCostCny ?? 0;
  const monthProfitCny = stats?.monthEstimatedProfitCny ?? 0;

  const orderDelta = formatMomDelta(monthOrders, stats?.prevMonthOrderCount ?? 0);
  const revenueDelta = formatMomDelta(monthRevenueCny, stats?.prevMonthRevenueCny ?? 0);

  const todoItems = useMemo(() => {
    const list: Array<{
      key: string;
      title: string;
      detail: string;
      href: string;
      actionLabel: string;
      tone: 'danger' | 'warn' | 'info';
    }> = [];
    if (overdueOrders > 0) {
      list.push({
        key: 'overdue',
        title: `${overdueOrders} 笔超期未发订单`,
        detail: '已超过最晚发货时间，请优先打包发运避免平台罚分',
        href: '/orders/ship',
        actionLabel: '立即发货',
        tone: 'danger',
      });
    }
    if (invalidShops.length > 0) {
      list.push({
        key: 'invalid-shops',
        title: `${invalidShops.length} 个店铺凭证异常`,
        detail: `${invalidShops.slice(0, 2).map((s) => s.name).join('、')} 需要重新检测或更新 API Key`,
        href: '/shops/ozon',
        actionLabel: '去修复',
        tone: 'danger',
      });
    }
    if (failedListingJobs > 0) {
      list.push({
        key: 'failed-listing',
        title: `近 24 小时有 ${failedListingJobs} 条上架失败`,
        detail: '点击查看详细报错并一键重新提交',
        href: '/listing-logs',
        actionLabel: '查日志',
        tone: 'warn',
      });
    }
    if (pendingOrders > 0) {
      list.push({
        key: 'pending-ship',
        title: `${pendingOrders} 笔待备货 / 待发货订单`,
        detail: '支持多店合并打单与快速回传物流单号',
        href: '/orders/ship',
        actionLabel: '去处理',
        tone: 'info',
      });
    }
    if (runningListingJobs > 0) {
      list.push({
        key: 'running-listing',
        title: `${runningListingJobs} 条上架任务执行中`,
        detail: '系统正在向 Ozon 推送并等待审核结果',
        href: '/listing-logs',
        actionLabel: '看进度',
        tone: 'info',
      });
    }
    if (promotionGuardErrorCount > 0) {
      list.push({
        key: 'promo-guard-err',
        title: `${promotionGuardErrorCount} 个店铺促销自动防守巡检异常`,
        detail: '定时踢亏本促销任务报错，请检查店铺凭证与促销红线设置',
        href: '/promotions',
        actionLabel: '去排查',
        tone: 'warn',
      });
    }
    if (promotionGuardDeactivated24h > 0) {
      list.push({
        key: 'promo-guard-deactivated',
        title: `近 24 小时已自动踢出 ${promotionGuardDeactivated24h} 件亏本促销品`,
        detail: '促销自动防守已在后台止损，点击复核最新促销商品红线',
        href: '/promotions',
        actionLabel: '看明细',
        tone: 'info',
      });
    }
    return list;
  }, [failedListingJobs, invalidShops, overdueOrders, pendingOrders, promotionGuardDeactivated24h, promotionGuardErrorCount, runningListingJobs]);

  const kpiCards = [
    {
      label: '本月订单量',
      value: loading ? '-' : monthOrders.toLocaleString(),
      sub: `累计订单 ${(stats?.orderCount ?? 0).toLocaleString()} · 授权 ${stats?.shopCount ?? 0} 店`,
      delta: orderDelta,
      icon: ShoppingCart,
      iconBg: 'bg-blue-50 text-blue-600 dark:bg-blue-950/50 dark:text-blue-400',
      href: '/orders',
    },
    {
      label: '待发货 / 超期单',
      value: loading ? '-' : pendingOrders.toLocaleString(),
      sub: overdueOrders > 0 ? `其中 ${overdueOrders} 笔已超期，需优先处理` : '当前无超期发货风险',
      delta: null,
      icon: Clock,
      iconBg: overdueOrders > 0
        ? 'bg-rose-50 text-rose-600 dark:bg-rose-950/50 dark:text-rose-400'
        : 'bg-amber-50 text-amber-600 dark:bg-amber-950/50 dark:text-amber-400',
      href: '/orders/ship',
    },
    {
      label: '本月销售额 (CNY)',
      value: loading ? '-' : formatCurrency(monthRevenueCny, 'CNY'),
      sub: `客单价 ${formatCurrency(stats?.avgOrderValueCny ?? 0, 'CNY')} · 在售 ${(stats?.productCount ?? 0).toLocaleString()} 品`,
      delta: revenueDelta,
      icon: DollarSign,
      iconBg: 'bg-emerald-50 text-emerald-600 dark:bg-emerald-950/50 dark:text-emerald-400',
      href: '/orders/stats',
    },
    {
      label: '本月预估毛利 (CNY)',
      value: loading ? '-' : formatCurrency(monthProfitCny, 'CNY'),
      sub: monthCostCny > 0 ? `采购成本 ${formatCurrency(monthCostCny, 'CNY')}` : '待补录采购成本（当前按 0 估算）',
      delta: null,
      icon: TrendingUp,
      iconBg: 'bg-cyan-50 text-cyan-600 dark:bg-cyan-950/50 dark:text-cyan-400',
      href: '/finance/profit',
    },
  ];

  return (
    <div className="space-y-6">
      {/* 顶部问候与快捷入口 */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-foreground">
            {getGreeting()}，欢迎回到松鼠跨境工作台
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {todayLabel} · 实时掌握多店订单履约、跨币种毛利与刊登状态
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => void loadAll(true)} disabled={loading}>
            <RefreshCw className={`h-3.5 w-3.5 mr-1.5 ${loading ? 'animate-spin' : ''}`} />
            刷新数据
          </Button>
          <Button asChild variant="outline" size="sm">
            <Link href="/products">
              <Package className="h-3.5 w-3.5 mr-1.5" />
              在售商品
            </Link>
          </Button>
          <Button asChild size="sm">
            <Link href="/collect/batch">
              <Upload className="h-3.5 w-3.5 mr-1.5" />
              SKU 批量采集
            </Link>
          </Button>
        </div>
      </div>

      {loadError && (
        <div role="alert" className="flex items-center justify-between gap-3 rounded-xl border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive">
          <span>{loadError}</span>
          <Button variant="outline" size="sm" onClick={() => void loadAll(true)} disabled={loading}>
            重试
          </Button>
        </div>
      )}
      {shops && <InvalidShopKeyBanner shops={shops} />}

      {membership && userRole !== 'ADMIN' && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card px-4 py-3 shadow-2xs">
          <div className="flex flex-wrap items-center gap-2.5 text-sm">
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-primary/10 text-primary">
              <Crown className="h-4 w-4" />
            </span>
            <div>
              <div className="flex items-center gap-2">
                <span className="font-medium text-foreground">当前会员：{membership.label}</span>
                {membership.expired ? (
                  <Badge variant="destructive" className="text-[11px]">已到期</Badge>
                ) : membership.daysRemaining !== null ? (
                  <Badge variant={membership.daysRemaining <= 7 ? 'warning' : 'secondary'} className="text-[11px]">
                    剩余 {membership.daysRemaining} 天
                  </Badge>
                ) : null}
              </div>
              <div className="text-xs text-muted-foreground mt-0.5">
                已绑定店铺 {membership.usage?.shops ?? stats?.shopCount ?? 0} / {membership.limits?.maxShops ?? 3}
                {membership.expiresAt ? ` · 有效期至 ${membership.expiresAt.slice(0, 10)}` : ' · 默认基础权益'}
              </div>
            </div>
          </div>
          <Button asChild size="sm" variant="outline">
            <Link href="/finance">
              {membership.tier === 'FREE' ? '升级套餐 / 兑换卡密' : '续费 / 兑换卡密'}
              <ArrowRight className="ml-1 h-3.5 w-3.5" />
            </Link>
          </Button>
        </div>
      )}

      {/* 4 张柔影彩底环比 KPI 卡 */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {kpiCards.map((card) => {
          const Icon = card.icon;
          return (
            <Link key={card.label} href={card.href} className="group block">
              <Card className="h-full border-border/60 shadow-[0_1px_3px_rgba(15,23,42,0.04),0_6px_18px_rgba(15,23,42,0.03)] transition-all group-hover:border-primary/30 group-hover:shadow-[0_4px_20px_rgba(37,99,235,0.08)]">
                <CardContent className="p-5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-muted-foreground">{card.label}</p>
                      <p className="mt-2 text-2xl font-bold tracking-tight tabular-nums text-foreground">
                        {stats ? card.value : '-'}
                      </p>
                    </div>
                    <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${card.iconBg}`}>
                      <Icon className="h-5 w-5" />
                    </span>
                  </div>
                  <div className="mt-3 space-y-1.5 text-xs">
                    <div className="text-muted-foreground leading-snug">
                      {stats ? card.sub : loading ? '加载中…' : '统计数据暂不可用'}
                    </div>
                    {card.delta && (
                      <span
                        className={`inline-flex shrink-0 items-center gap-0.5 rounded-full px-2 py-0.5 text-[11px] font-medium ${
                          card.delta.positive
                            ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                            : 'bg-rose-50 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300'
                        }`}
                      >
                        {card.delta.positive ? <TrendingUp className="h-3 w-3" /> : <TrendingDown className="h-3 w-3" />}
                        {card.delta.label}
                      </span>
                    )}
                  </div>
                </CardContent>
              </Card>
            </Link>
          );
        })}
      </div>

      {/* 中部 2:1：双轴趋势图 + 今日待办中心 */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <OrderChart />
        </div>

        <Card className="border-border/60 shadow-[0_1px_3px_rgba(15,23,42,0.04),0_6px_18px_rgba(15,23,42,0.03)] flex flex-col">
          <CardHeader className="pb-3">
            <div className="flex items-center justify-between">
              <div>
                <CardTitle className="text-base font-semibold">今日待办中心</CardTitle>
                <p className="text-xs text-muted-foreground mt-0.5">需优先关注的履约、店铺与刊登事项</p>
              </div>
              <Badge variant={todoItems.length > 0 ? 'secondary' : 'outline'} className="text-xs">
                {!todoItems.length && (loading || loadError) ? '-' : `${todoItems.length} 项`}
              </Badge>
            </div>
          </CardHeader>
          <CardContent className="flex-1 flex flex-col justify-between gap-3">
            {!todoItems.length && (loading || loadError) ? (
              <div className="flex flex-1 items-center justify-center py-10 text-sm text-muted-foreground">
                {loading ? '正在加载待办…' : '数据不完整，暂时无法确认待办状态'}
              </div>
            ) : todoItems.length === 0 ? (
              <div className="flex flex-1 flex-col items-center justify-center rounded-xl bg-emerald-50/50 dark:bg-emerald-950/20 py-10 px-4 text-center">
                <CheckCircle2 className="h-8 w-8 text-emerald-600 mb-2" />
                <p className="text-sm font-medium text-foreground">一切运转正常</p>
                <p className="mt-1 text-xs text-muted-foreground">暂无超期订单、异常店铺或失败上架任务</p>
              </div>
            ) : (
              <div className="space-y-2.5">
                {todoItems.map((todo) => (
                  <Link
                    key={todo.key}
                    href={todo.href}
                    className={`flex items-start justify-between gap-3 rounded-xl border p-3 transition-colors hover:bg-muted/40 ${
                      todo.tone === 'danger'
                        ? 'border-rose-200/80 bg-rose-50/40 dark:border-rose-900/60 dark:bg-rose-950/20'
                        : todo.tone === 'warn'
                          ? 'border-amber-200/80 bg-amber-50/40 dark:border-amber-900/60 dark:bg-amber-950/20'
                          : 'border-border/70 bg-muted/20'
                    }`}
                  >
                    <div className="flex items-start gap-2.5 min-w-0">
                      <AlertTriangle
                        className={`h-4 w-4 shrink-0 mt-0.5 ${
                          todo.tone === 'danger' ? 'text-rose-600' : todo.tone === 'warn' ? 'text-amber-600' : 'text-primary'
                        }`}
                      />
                      <div className="min-w-0">
                        <div className="text-sm font-medium text-foreground">{todo.title}</div>
                        <div className="text-xs text-muted-foreground mt-0.5 line-clamp-2">{todo.detail}</div>
                      </div>
                    </div>
                    <span className="inline-flex shrink-0 items-center gap-0.5 text-xs font-medium text-primary whitespace-nowrap">
                      {todo.actionLabel}
                      <ArrowRight className="h-3 w-3" />
                    </span>
                  </Link>
                ))}
              </div>
            )}

            <div className="pt-2 border-t flex items-center justify-between text-xs text-muted-foreground">
              <span className="inline-flex items-center gap-1.5">
                <Store className="h-3.5 w-3.5 text-primary" />
                活跃授权店铺：{shops ? `${shops.filter((s) => s.status === 'ACTIVE').length} / ${shops.length}` : '-'}
              </span>
              <Link href="/shops/ozon" className="text-primary hover:underline">管理店铺</Link>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* 下部 2:1：近 30 天赚钱王/亏钱王 TOP 5 + 5×2 Ozon 生态快捷宫格 */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <ProfitRankingCard />
        <EcosystemGridCard />
      </div>

      {/* 底部：三通道实时刊登动态 + 系统公告 */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <RecentActivityCard />
        </div>
        <NoticeList />
      </div>
    </div>
  );
}
