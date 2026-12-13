'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  BarChart3,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ClipboardList,
  Download,
  ExternalLink,
  Loader2,
  Package,
  PlayCircle,
  RefreshCw,
  ShoppingCart,
  Sparkles,
  Store,
  TrendingUp,
  Truck,
  Upload,
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api';
import { formatCurrency, convertToCny } from '@/lib/utils';
import { OrderChart } from '@/components/dashboard/order-chart';
import { NoticeList } from '@/components/dashboard/notice-list';
import { RecentActivityCard } from '@/components/dashboard/recent-activity-card';
import { InvalidShopKeyBanner, type ShopHealthSummary } from '@/components/shops/invalid-shop-key-banner';
import { cn } from '@/lib/utils';

interface DashboardStats {
  shopCount: number;
  productCount: number;
  orderCount: number;
  pendingOrders: number;
  overdueOrders?: number;
  failedListingJobs?: number;
  runningListingJobs?: number;
  todayRevenue: string;
}

interface DashboardContentBlock {
  id: string;
  key: string;
  type: 'BANNER' | 'QUICK_LINKS' | 'STEP_GROUP' | 'TUTORIALS' | 'UPDATE_CARD' | 'SUPPORT_LINKS' | 'CHECKLIST';
  title: string;
  subtitle?: string | null;
  content: Record<string, unknown>;
  sortOrder: number;
}

interface QuickLinkItem {
  label: string;
  href: string;
  description?: string;
  icon?: string;
  external?: boolean;
}

interface StepGroup {
  title: string;
  tone?: 'blue' | 'violet' | 'orange' | 'green';
  items: Array<{ title: string; href?: string; description?: string } | string>;
}

interface TutorialItem {
  title: string;
  href: string;
  description?: string;
  duration?: string;
}

const fallbackStepGroups: StepGroup[] = [
  {
    title: '开店前',
    tone: 'blue',
    items: [
      { title: '绑定 Ozon 店铺', href: '/shops/ozon' },
      { title: '同步 Cookie / companyId', href: '/shops/ozon' },
      { title: '配置仓库和发运点', href: '/warehouses' },
    ],
  },
  {
    title: '出单前',
    tone: 'violet',
    items: [
      { title: '采集商品并定价', href: '/collect' },
      { title: '处理图片和水印', href: '/image-processing' },
      { title: '发布并查看上架日志', href: '/listing-logs' },
    ],
  },
  {
    title: '出单后',
    tone: 'orange',
    items: [
      { title: '处理订单和物流', href: '/orders' },
      { title: '打包发货', href: '/orders/ship' },
      { title: '复盘利润和活动', href: '/finance/profit' },
    ],
  },
];

const fallbackQuickLinks: QuickLinkItem[] = [
  { label: 'Ozon 店铺', href: '/shops/ozon', description: '授权、Cookie、API', icon: 'store' },
  { label: 'Ozon 同步中心', href: '/shops/ozon/sync-center', description: '通知触发、同步记录', icon: 'sync' },
  { label: '商品管理', href: '/products', description: '同步、价格、库存', icon: 'package' },
  { label: 'SKU采集跟卖', href: '/collect', description: '采集、改款、上架', icon: 'sparkles' },
  { label: '店铺分析', href: '/shops/ozon/analytics', description: '分析、图表、促销', icon: 'chart' },
  { label: '发运点查询', href: '/ozon-pickup-points', description: '按城市/承运商筛选', icon: 'truck' },
  { label: '图片处理', href: '/image-processing', description: '水印和分辨率', icon: 'play' },
  { label: '订单处理', href: '/orders', description: '打包发货和售后', icon: 'orders' },
  { label: '公告更新', href: '/announcements', description: '系统通知和版本更新', icon: 'book' },
];

const fallbackTutorials: TutorialItem[] = [
  { title: '插件安装与连接检查', href: '/help', description: '确认 ERP 后端、Ozon 登录态和扩展状态' },
  { title: 'Ozon 上品基本流程', href: '/listing', description: '从采集、图片、水印到发布日志' },
  { title: '发运点池同步与查询', href: '/ozon-pickup-points', description: '管理员同步，用户查询附近可用点' },
];

function arrayContent<T>(block: DashboardContentBlock | undefined, key: string, fallback: T[]): T[] {
  const value = block?.content?.[key];
  return Array.isArray(value) && value.length ? value as T[] : fallback;
}

function iconFor(name?: string) {
  switch (name) {
    case 'store': return Store;
    case 'chart': return BarChart3;
    case 'truck': return Truck;
    case 'orders': return ShoppingCart;
    case 'book': return BookOpen;
    case 'play': return PlayCircle;
    case 'sparkles': return Sparkles;
    case 'sync': return RefreshCw;
    case 'package':
    default: return Package;
  }
}

export default function DashboardPage() {
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [blocks, setBlocks] = useState<DashboardContentBlock[]>([]);
  const [shops, setShops] = useState<ShopHealthSummary[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      api.get<DashboardStats>('/api/dashboard/stats'),
      api.get<{ items: DashboardContentBlock[] }>('/api/dashboard-content'),
      api.get<ShopHealthSummary[] | { items?: ShopHealthSummary[] }>('/api/shops'),
    ]).then(([statsRes, contentRes, shopsRes]) => {
      if (cancelled) return;
      if (statsRes.code === 1 && statsRes.data) setStats(statsRes.data);
      if (contentRes.code === 1 && contentRes.data?.items) setBlocks(contentRes.data.items);
      if (shopsRes.code === 1 && shopsRes.data) {
        const list = Array.isArray(shopsRes.data) ? shopsRes.data : (shopsRes.data.items || []);
        setShops(list);
      }
    }).finally(() => {
      if (!cancelled) setLoading(false);
    });
    return () => { cancelled = true; };
  }, []);

  const content = useMemo(() => {
    const byType = new Map<string, DashboardContentBlock>();
    for (const block of blocks) if (!byType.has(block.type)) byType.set(block.type, block);
    const banner = byType.get('BANNER');
    return {
      banner,
      steps: arrayContent<StepGroup>(byType.get('STEP_GROUP'), 'groups', fallbackStepGroups),
      links: arrayContent<QuickLinkItem>(byType.get('QUICK_LINKS'), 'links', fallbackQuickLinks),
      tutorials: arrayContent<TutorialItem>(byType.get('TUTORIALS'), 'items', fallbackTutorials),
    };
  }, [blocks]);

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <div className="min-w-0 max-w-full space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h1 className="text-xl font-semibold tracking-tight">
              {content.banner?.title || 'Ozon 运营驾驶舱'}
            </h1>
            <Badge variant="secondary" className="text-[10px]">SS ERP</Badge>
          </div>
          <p className="mt-0.5 text-sm text-muted-foreground">
            {content.banner?.subtitle || '实时查看店铺健康、订单趋势与核心操作入口。'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <Button asChild size="sm" className="h-8 gap-1.5">
            <Link href="/collect/batch">
              <Upload className="h-3.5 w-3.5" />
              批量采集上架
            </Link>
          </Button>
          <Button asChild variant="outline" size="sm" className="h-8 gap-1.5">
            <Link href="/download">
              <Download className="h-3.5 w-3.5" />
              下载浏览器扩展
            </Link>
          </Button>
        </div>
      </div>

      <InvalidShopKeyBanner shops={shops} />

      {((stats?.overdueOrders ?? 0) > 0 || (stats?.failedListingJobs ?? 0) > 0 || (stats?.runningListingJobs ?? 0) > 0) && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border bg-card px-4 py-2.5 text-xs">
          <span className="font-medium text-muted-foreground">待办提醒：</span>
          {(stats?.overdueOrders ?? 0) > 0 && (
            <Link
              href="/orders/ship"
              className="inline-flex items-center gap-1.5 rounded-md border border-red-200 bg-red-50 px-2.5 py-1 font-medium text-red-700 hover:bg-red-100/70"
            >
              <span>超期未发订单 {stats?.overdueOrders} 单</span>
              <ArrowRight className="h-3 w-3" />
            </Link>
          )}
          {(stats?.failedListingJobs ?? 0) > 0 && (
            <Link
              href="/listing-logs"
              className="inline-flex items-center gap-1.5 rounded-md border border-amber-200 bg-amber-50 px-2.5 py-1 font-medium text-amber-800 hover:bg-amber-100/70"
            >
              <span>近 24h 失败上架任务 {stats?.failedListingJobs} 条</span>
              <ArrowRight className="h-3 w-3" />
            </Link>
          )}
          {(stats?.runningListingJobs ?? 0) > 0 && (
            <Link
              href="/listing-logs"
              className="inline-flex items-center gap-1.5 rounded-md border border-primary/20 bg-primary/5 px-2.5 py-1 font-medium text-primary hover:bg-primary/10"
            >
              <span>进行中上架任务 {stats?.runningListingJobs} 条</span>
              <ArrowRight className="h-3 w-3" />
            </Link>
          )}
        </div>
      )}

      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiCard
          label="授权店铺"
          value={stats?.shopCount ?? 0}
          href="/shops/ozon"
          icon={Store}
          hint="查看店铺授权与凭证"
        />
        <KpiCard
          label="管理商品"
          value={stats?.productCount ?? 0}
          href="/products"
          icon={Package}
          hint="同步库存与价格"
        />
        <KpiCard
          label="待发货订单"
          value={stats?.pendingOrders ?? 0}
          href="/orders"
          icon={ShoppingCart}
          tone="warn"
          hint="前往打包与发货"
        />
        <KpiCard
          label="今日销售额"
          value={formatCurrency(convertToCny(stats?.todayRevenue ?? '0', 'RUB'), 'CNY')}
          href="/orders/stats"
          icon={TrendingUp}
          hint="查看订单统计报表"
        />
      </section>

      <section className="grid min-w-0 grid-cols-1 gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(340px,1fr)]">
        <div className="space-y-4 min-w-0">
          <OrderChart />
          <RecentActivityCard />
        </div>

        <div className="space-y-4 min-w-0">
          <QuickLinks links={content.links} />
          <NoticeList />
        </div>
      </section>

      <details className="group rounded-lg border bg-card">
        <summary className="flex cursor-pointer list-none items-center justify-between px-4 py-3 text-sm font-medium select-none hover:bg-muted/40">
          <div className="flex items-center gap-2">
            <BookOpen className="h-4 w-4 text-primary" />
            <span>新手引导与排查手册</span>
            <span className="text-xs font-normal text-muted-foreground">（开店前 · 出单前 · 出单后 · 常见排查）</span>
          </div>
          <ChevronDown className="h-4 w-4 text-muted-foreground transition-transform group-open:rotate-180" />
        </summary>
        <div className="border-t p-4 space-y-4">
          <div className="grid min-w-0 grid-cols-1 gap-4 lg:grid-cols-3">
            {content.steps.map((group, index) => (
              <StepPanel key={`${group.title}-${index}`} group={group} index={index} />
            ))}
          </div>
          <TutorialList tutorials={content.tutorials} />
        </div>
      </details>
    </div>
  );
}

function KpiCard({
  label,
  value,
  href,
  icon: Icon,
  tone,
  hint,
}: {
  label: string;
  value: string | number;
  href: string;
  icon: React.ElementType;
  tone?: 'warn';
  hint: string;
}) {
  const highlightWarn = tone === 'warn' && Number(value) > 0;
  return (
    <Link href={href} className="group block">
      <Card className="h-full transition-colors hover:border-primary/50">
        <CardContent className="p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-muted-foreground">{label}</span>
            <div className={cn(
              'flex h-8 w-8 items-center justify-center rounded-md',
              highlightWarn ? 'bg-amber-50 text-amber-600 dark:bg-amber-950/40 dark:text-amber-400' : 'bg-primary/10 text-primary',
            )}>
              <Icon className="h-4 w-4" />
            </div>
          </div>
          <div className={cn('mt-2 text-2xl font-semibold tracking-tight tabular-nums', highlightWarn && 'text-amber-600 dark:text-amber-400')}>
            {value}
          </div>
          <div className="mt-1 flex items-center justify-between text-[11px] text-muted-foreground">
            <span>{hint}</span>
            <ArrowRight className="h-3 w-3 opacity-0 transition-opacity group-hover:opacity-100 text-primary" />
          </div>
        </CardContent>
      </Card>
    </Link>
  );
}

function StepPanel({ group, index }: { group: StepGroup; index: number }) {
  const toneClass = {
    blue: 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/40 dark:text-blue-300 dark:border-blue-800',
    violet: 'bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-950/40 dark:text-indigo-300 dark:border-indigo-800',
    orange: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800',
    green: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800',
  }[group.tone || 'blue'];

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2 text-sm font-semibold">
          <span className={cn('inline-flex h-5 w-5 items-center justify-center rounded-full border text-xs', toneClass)}>
            {index + 1}
          </span>
          {group.title}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-2">
        {group.items.map((raw, itemIndex) => {
          const item = typeof raw === 'string' ? { title: raw } : raw;
          const row = (
            <div className="flex items-start gap-2 text-sm">
              <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
              <div className="min-w-0">
                <div className="font-medium leading-5">{item.title}</div>
                {item.description && <div className="text-xs text-muted-foreground">{item.description}</div>}
              </div>
            </div>
          );
          return item.href ? (
            <Link key={`${item.title}-${itemIndex}`} href={item.href} className="block rounded-md px-1 py-0.5 hover:bg-muted">
              {row}
            </Link>
          ) : (
            <div key={`${item.title}-${itemIndex}`}>{row}</div>
          );
        })}
      </CardContent>
    </Card>
  );
}

function QuickLinks({ links }: { links: QuickLinkItem[] }) {
  return (
    <Card>
      <CardHeader className="pb-2.5">
        <CardTitle className="text-sm font-semibold">高频快捷入口</CardTitle>
      </CardHeader>
      <CardContent className="grid grid-cols-2 gap-2">
        {links.slice(0, 8).map((item) => {
          const Icon = iconFor(item.icon);
          const content = (
            <div className="group flex items-center gap-2.5 rounded-md border px-2.5 py-2 transition-colors hover:border-primary/50 hover:bg-muted/40">
              <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded bg-primary/10 text-primary">
                <Icon className="h-3.5 w-3.5" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="truncate text-xs font-medium">{item.label}</div>
                {item.description && <div className="truncate text-[11px] text-muted-foreground">{item.description}</div>}
              </div>
              {item.external ? (
                <ExternalLink className="h-3 w-3 shrink-0 text-muted-foreground" />
              ) : (
                <ArrowRight className="h-3 w-3 shrink-0 text-muted-foreground opacity-60 group-hover:opacity-100 group-hover:text-primary" />
              )}
            </div>
          );
          return item.external ? (
            <a key={item.label} href={item.href} target="_blank" rel="noreferrer">{content}</a>
          ) : (
            <Link key={item.label} href={item.href}>{content}</Link>
          );
        })}
      </CardContent>
    </Card>
  );
}

function TutorialList({ tutorials }: { tutorials: TutorialItem[] }) {
  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-base">教程与排查</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        {tutorials.slice(0, 5).map((item) => (
          <Link key={item.title} href={item.href} className="flex items-start gap-3 rounded-md p-2 hover:bg-muted">
            <ClipboardList className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="truncate text-sm font-medium">{item.title}</span>
                {item.duration && <Badge variant="outline" className="text-[10px]">{item.duration}</Badge>}
              </div>
              {item.description && <div className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">{item.description}</div>}
            </div>
          </Link>
        ))}
      </CardContent>
    </Card>
  );
}
