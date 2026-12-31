'use client';

import Link from 'next/link';
import {
  Store,
  ShoppingCart,
  Warehouse,
  CreditCard,
  Upload,
  Truck,
  HelpCircle,
  LayoutDashboard,
  BarChart3,
  ChevronDown,
  Settings,
  MessageCircle,
  User,
  Download,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { api } from '@/lib/api';
import { BrandMark } from '@/components/brand-logo';
import { useEffect, useRef, useState } from 'react';

const PREFETCH_API_BY_HREF: Record<string, string[]> = {
  '/orders': ['/api/shops', '/api/orders/service-tags'],
  '/products': ['/api/shops'],
  '/collect': ['/api/shops'],
  '/shops/ozon': ['/api/shops'],
  '/shops/ozon/sync-center': ['/api/ozon-sync/shops'],
  '/supply/goods': ['/api/supply?offset=0&limit=20'],
};

function prefetchRouteData(href: string) {
  const endpoints = PREFETCH_API_BY_HREF[href];
  if (!endpoints) return;
  for (const endpoint of endpoints) api.prefetch(endpoint);
}

type UserRole = 'ADMIN' | 'USER' | 'STAFF';

interface NavChild {
  label: string;
  href: string;
  extraPaths?: string[];
  superAdminOnly?: boolean;
  logisticsDistributionOnly?: boolean;
  /** 可选折叠分组键（默认收起，命中组内路径时自动展开） */
  collapsibleGroup?: string;
}

interface NavItem {
  label: string;
  icon: React.ElementType;
  href?: string;
  children?: NavChild[];
  /** 允许访问的角色列表，不设置则所有角色可见 */
  roles?: UserRole[];
  /** 可选业务分区标题，用于提升侧栏信息层级 */
  section?: string;
  /** 固定展示在侧栏底部轻量工具区 */
  footerUtility?: boolean;
}

const logisticsDistributionEnabled =
  process.env.NEXT_PUBLIC_LOGISTICS_DISTRIBUTION_ENABLED === 'true';

const navigation: NavItem[] = [
  { label: '工作台', icon: LayoutDashboard, href: '/dashboard', roles: ['ADMIN', 'USER'] },
  {
    label: '采集与上架',
    section: '商品与刊登',
    icon: Upload,
    roles: ['ADMIN', 'USER'],
    children: [
      { label: '商品库', href: '/product-library' },
      { label: 'Ozon 采集上架', href: '/collect', extraPaths: ['/collect/batch', '/listing'] },
      { label: '1688商品采集', href: '/collect/source' },
      { label: '精选货盘', href: '/catalog' },
      { label: '在售商品', href: '/products' },
      { label: '上架日志', href: '/listing-logs' },
      { label: '选品池', href: '/selection-pool', collapsibleGroup: '辅助工具与台账' },
      { label: '图片与水印', href: '/image-processing', collapsibleGroup: '辅助工具与台账' },
      { label: '供货台账', href: '/supply/goods', extraPaths: ['/supply/domestic'], collapsibleGroup: '辅助工具与台账' },
    ],
  },
  {
    label: '订单管理',
    section: '订单与履约',
    icon: ShoppingCart,
    roles: ['ADMIN', 'USER'],
    children: [
      { label: '全部订单', href: '/orders' },
      { label: '打包发货', href: '/orders/ship' },
      { label: '物流绑定', href: '/orders/logistics' },
      { label: '组包交仓', href: '/orders/carriage' },
      { label: '订单统计', href: '/orders/stats' },
      { label: '退货记录', href: '/orders/returns' },
      { label: '买家黑名单', href: '/orders/blacklist' },
    ],
  },
  {
    label: '售后与快递',
    section: '订单与履约',
    icon: Truck,
    roles: ['ADMIN', 'USER'],
    children: [
      { label: '退件申请', href: '/express/returns' },
      { label: '问题处理', href: '/express/issues' },
    ],
  },
  {
    label: '国内中转仓',
    section: '订单与履约',
    icon: Warehouse,
    roles: ['ADMIN', 'STAFF'],
    children: [
      { label: '仓库看板', href: '/warehouse' },
      { label: '扫码入库', href: '/warehouse/scan-in' },
      { label: '扫码出库', href: '/warehouse/scan-out' },
      { label: '验视处理', href: '/warehouse/inspection' },
      { label: '扫码打单', href: '/warehouse/scan' },
      { label: '面单打印', href: '/warehouse/print' },
      { label: '快递入库', href: '/warehouse/inbound' },
      { label: '物流单号', href: '/warehouse/tracking' },
      { label: '库存发货', href: '/warehouse/outbound' },
    ],
  },
  {
    label: '店铺管理',
    section: '店铺与经营',
    icon: Store,
    roles: ['ADMIN', 'USER'],
    children: [
      { label: 'OZON 店铺', href: '/shops/ozon' },
      { label: '店铺分析', href: '/shops/ozon/analytics' },
      { label: 'OZON 同步中心', href: '/shops/ozon/sync-center' },
      { label: '仓库管理', href: '/warehouses' },
      { label: '库存列表', href: '/inventory' },
      { label: 'Noon 工作区', href: '/noon/listings', extraPaths: ['/noon', '/noon/products', '/noon/inventory', '/noon/orders', '/shops/noon'] },
      { label: 'Yandex 店铺', href: '/shops/yandex', collapsibleGroup: '其他平台（待启用）' },
      { label: 'Kaspi 店铺', href: '/shops/kaspi', collapsibleGroup: '其他平台（待启用）' },
      { label: 'Wildberries 店铺', href: '/shops/wildberries', collapsibleGroup: '其他平台（待启用）' },
    ],
  },
  {
    label: '财务管理',
    section: '店铺与经营',
    icon: CreditCard,
    roles: ['ADMIN', 'USER'],
    children: [
      { label: '利润分析', href: '/finance/profit' },
      { label: '物流账单', href: '/finance/logistics' },
      { label: '余额与会员', href: '/finance' },
    ],
  },
  {
    label: '买家消息',
    section: '店铺与经营',
    icon: MessageCircle,
    href: '/chat',
    roles: ['ADMIN', 'USER'],
  },
  {
    label: '智能经营',
    section: '经营与增长',
    icon: BarChart3,
    roles: ['ADMIN', 'USER'],
    children: [
      { label: '智能经营诊断', href: '/business-insights' },
      { label: '促销防守', href: '/promotions' },
      { label: '广告分析', href: '/advertising' },
      { label: '跟卖巡查', href: '/follow-patrol' },
      { label: '竞品店铺监控', href: '/competitor-monitor' },
      { label: 'Agent / MCP', href: '/agent' },
    ],
  },
  {
    label: '系统管理',
    icon: Settings,
    roles: ['ADMIN'],
    children: [
      // 日常高频管理（直出常显 7 项）
      { label: '系统设置', href: '/admin/settings', superAdminOnly: true },
      { label: '用户管理', href: '/admin/users' },
      { label: '账户管理', href: '/admin/accounts' },
      { label: '充值与支付', href: '/admin/payments', superAdminOnly: true },
      { label: '公告管理', href: '/admin/announcements' },
      { label: '首页内容管理', href: '/admin/dashboard-content' },
      { label: 'Solo 账单', href: '/admin/solo-billing' },
      // 业务与物流基础配置（默认折叠，命中自动展开）
      { label: '平台货盘管理', href: '/admin/catalog', collapsibleGroup: '业务与物流配置' },
      { label: '服务标签设置', href: '/admin/service-tags', collapsibleGroup: '业务与物流配置' },
      { label: '费用模板', href: '/admin/fee-templates', collapsibleGroup: '业务与物流配置' },
      { label: 'OZON 仓库物流模板', href: '/admin/warehouse-templates', collapsibleGroup: '业务与物流配置' },
      { label: 'OZON 发运点同步', href: '/admin/ozon-pickup-points', collapsibleGroup: '业务与物流配置' },
      { label: '国内收货地址', href: '/domestic-addresses', collapsibleGroup: '业务与物流配置' },
      // 低频运维与诊断工具（默认折叠 5 项，命中自动展开）
      { label: '运维状态', href: '/admin/ops', superAdminOnly: true, collapsibleGroup: '运维与诊断工具' },
      { label: '接口与集成', href: '/admin/integrations', superAdminOnly: true, collapsibleGroup: '运维与诊断工具' },
      { label: '安全设置', href: '/admin/security', superAdminOnly: true, collapsibleGroup: '运维与诊断工具' },
      { label: 'OZON 接口探测', href: '/admin/ozon-probe', collapsibleGroup: '运维与诊断工具' },
      {
        label: '物流规则发布',
        href: '/admin/logistics-rules',
        superAdminOnly: true,
        logisticsDistributionOnly: true,
        collapsibleGroup: '运维与诊断工具',
      },
    ],
  },
  {
    label: '我的仓库',
    section: '店铺与经营',
    icon: Warehouse,
    roles: ['USER'],
    children: [
      { label: '我的颜色标签', href: '/user-color-tags' },
      { label: 'OZON 发运点查询', href: '/ozon-pickup-points' },
      { label: '国内收货地址', href: '/domestic-addresses' },
      { label: '代理管理', href: '/provider' },
    ],
  },
  {
    label: '账号设置',
    section: '店铺与经营',
    icon: User,
    roles: ['USER'],
    children: [
      { label: '员工管理', href: '/settings/staff' },
      { label: '子账号管理', href: '/settings/sub-accounts' },
    ],
  },
  { label: '扩展下载', icon: Download, href: '/download', footerUtility: true },
  { label: '使用手册', icon: HelpCircle, href: '/help', footerUtility: true },
];

interface SidebarProps {
  collapsed: boolean;
  pathname: string;
  role: UserRole;
  isSuperAdmin?: boolean;
  mobileOpen: boolean;
  onMobileClose: () => void;
}

export function Sidebar({
  collapsed,
  pathname,
  role,
  isSuperAdmin = false,
  mobileOpen,
  onMobileClose,
}: SidebarProps) {
  const [isHovered, setIsHovered] = useState(false);
  const [workspaceMode, setWorkspaceMode] = useState<'ops' | 'admin'>(
    pathname.startsWith('/admin') ? 'admin' : 'ops',
  );
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (role !== 'ADMIN') return;
    setWorkspaceMode(pathname.startsWith('/admin') ? 'admin' : 'ops');
  }, [pathname, role]);

  const roleFilteredNav = navigation
    .filter((item) => !item.roles || item.roles.includes(role))
    .map((item) => {
      if (!item.children) return item;
      return {
        ...item,
        children: item.children.filter(
          (child) =>
            (!child.superAdminOnly || isSuperAdmin) &&
            (!child.logisticsDistributionOnly || logisticsDistributionEnabled),
        ),
      };
    })
    .filter((item) => item.href || item.children?.length);

  const visibleNav = role === 'ADMIN'
    ? roleFilteredNav.filter((item) =>
        workspaceMode === 'admin' ? item.label === '系统管理' : item.label !== '系统管理',
      )
    : roleFilteredNav;

  const primaryNav = visibleNav.filter((item) => !item.footerUtility);
  const footerNav = roleFilteredNav.filter((item) => item.footerUtility);

  // 当侧边栏折叠时，鼠标悬停自动展开
  const shouldExpand = collapsed && isHovered;
  const renderCollapsed = collapsed && !shouldExpand && !mobileOpen;
  function clearCloseTimer() {
    if (closeTimerRef.current) {
      clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  }

  useEffect(() => () => clearCloseTimer(), []);

  return (
    <aside
      className={cn(
        'fixed inset-y-0 z-50 flex h-screen w-64 flex-col border-r border-border bg-[hsl(var(--sidebar))] text-[hsl(var(--sidebar-foreground))] transition-[left,width] duration-300 md:sticky md:top-0 md:left-0',
        mobileOpen ? 'left-0 visible' : '-left-64 invisible md:visible',
        shouldExpand ? 'md:w-64' : collapsed ? 'md:w-16' : 'md:w-64',
      )}
      onMouseEnter={() => {
        if (collapsed) {
          clearCloseTimer();
          setIsHovered(true);
        }
      }}
      onMouseLeave={() => {
        if (collapsed) {
          clearCloseTimer();
          closeTimerRef.current = setTimeout(() => setIsHovered(false), 700);
        }
      }}
    >
      <div className="h-16 flex items-center justify-center border-b border-border/80 shrink-0 px-3">
        {renderCollapsed ? (
          <Link href="/dashboard" onClick={onMobileClose} title="松鼠跨境 ERP · 工作台" className="rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40">
            <BrandMark size={36} />
          </Link>
        ) : (
          <Link href="/dashboard" onClick={onMobileClose} className="group flex items-center gap-2.5 w-full px-1 py-1 rounded-xl hover:bg-muted/40 transition-colors">
            <BrandMark size={34} className="transition-transform duration-200 group-hover:scale-[1.03]" />
            <div className="min-w-0 leading-tight">
              <div className="flex items-center gap-1.5">
                <span className="text-[15px] font-bold tracking-tight text-foreground truncate">松鼠跨境 ERP</span>
              </div>
              <div className="text-[10px] font-medium tracking-wide text-muted-foreground truncate mt-0.5">
                跨境电商运营工作台
              </div>
            </div>
          </Link>
        )}
      </div>

      {role === 'ADMIN' && !renderCollapsed && (
        <div className="px-3 pt-3 pb-1 shrink-0">
          <div className="grid grid-cols-2 gap-1 rounded-lg border border-border/60 bg-muted/55 p-1 text-xs">
            <button
              type="button"
              onClick={() => setWorkspaceMode('ops')}
              className={cn(
                'rounded-md py-1.5 font-medium transition-all',
                workspaceMode === 'ops'
                  ? 'bg-card text-foreground shadow-xs ring-1 ring-border/50'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              运营工作台
            </button>
            <button
              type="button"
              onClick={() => setWorkspaceMode('admin')}
              className={cn(
                'rounded-md py-1.5 font-medium transition-all',
                workspaceMode === 'admin'
                  ? 'bg-card text-foreground shadow-xs ring-1 ring-border/50'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              系统管理
            </button>
          </div>
        </div>
      )}

      <nav className="flex-1 overflow-y-auto scrollbar-thin py-2.5 px-2.5">
        {primaryNav.map((item, idx) => {
          const prevSection = idx > 0 ? primaryNav[idx - 1]?.section : undefined;
          const showSectionHeader = !renderCollapsed && item.section && item.section !== prevSection;
          return (
            <div key={item.label}>
              {showSectionHeader && (
                <div className="px-3 pt-3.5 pb-1 text-[11px] font-medium tracking-wide text-muted-foreground/75 select-none">
                  {item.section}
                </div>
              )}
              <NavGroup
                item={item}
                collapsed={renderCollapsed}
                pathname={pathname}
                defaultExpanded={role === 'ADMIN' && workspaceMode === 'admin' && item.label === '系统管理'}
                onMobileClose={onMobileClose}
              />
            </div>
          );
        })}
      </nav>

      {footerNav.length > 0 && (
        <div className="shrink-0 border-t border-border px-2.5 py-2">
          {renderCollapsed ? (
            <div className="flex flex-col items-center gap-1">
              {footerNav.map((item) => (
                <Link
                  key={item.label}
                  href={item.href!}
                  onClick={onMobileClose}
                  title={item.label}
                  className={cn(
                    'flex h-9 w-9 items-center justify-center rounded-lg transition-colors',
                    pathname === item.href
                      ? 'bg-primary/[0.08] text-primary'
                      : 'text-muted-foreground hover:bg-muted/70 hover:text-foreground',
                  )}
                >
                  <item.icon className="h-4 w-4" />
                </Link>
              ))}
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-1.5">
              {footerNav.map((item) => (
                <Link
                  key={item.label}
                  href={item.href!}
                  onClick={onMobileClose}
                  className={cn(
                    'flex items-center justify-center gap-1.5 rounded-md border px-2 py-1.5 text-xs font-medium transition-colors',
                    pathname === item.href
                      ? 'border-primary/30 bg-primary/[0.08] text-primary'
                      : 'border-transparent bg-muted/40 text-muted-foreground hover:bg-muted hover:text-foreground',
                  )}
                >
                  <item.icon className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </Link>
              ))}
            </div>
          )}
        </div>
      )}
    </aside>
  );
}

function NavGroup({
  item,
  collapsed,
  pathname,
  defaultExpanded = false,
  onMobileClose,
}: {
  item: NavItem;
  collapsed: boolean;
  pathname: string;
  defaultExpanded?: boolean;
  onMobileClose: () => void;
}) {
  const hasChildren = !!item.children?.length;
  const isChildActive = (child: { href: string; extraPaths?: string[] }) =>
    pathname === child.href || !!child.extraPaths?.some((p) => pathname === p || pathname.startsWith(`${p}/`));
  const isActive =
    item.href === pathname ||
    item.children?.some((c) => pathname.startsWith(c.href) || isChildActive(c));
  const [open, setOpen] = useState(isActive || defaultExpanded);

  useEffect(() => {
    if (isActive || defaultExpanded) setOpen(true);
  }, [isActive, defaultExpanded]);

  if (!hasChildren) {
    return (
      <Link
        href={item.href!}
        onClick={onMobileClose}
        className={cn(
          'relative dock-item flex items-center gap-3 px-3.5 py-2.5 mb-0.5 rounded-lg text-sm font-medium',
          pathname === item.href
            ? 'bg-primary/[0.08] text-primary font-semibold'
            : 'text-muted-foreground hover:bg-muted/70 hover:text-foreground',
          collapsed && 'justify-center px-0 w-11 h-11 mx-auto',
        )}
      >
        {pathname === item.href && !collapsed && (
          <span
            aria-hidden
            className="absolute left-0 top-1/2 h-5 w-[3px] -translate-y-1/2 rounded-r-full bg-primary"
          />
        )}
        <item.icon className={cn('shrink-0', collapsed ? 'h-5 w-5' : 'h-4 w-4')} />
        {!collapsed && <span>{item.label}</span>}
      </Link>
    );
  }

  const directChildren = (item.children || []).filter((child) => !child.collapsibleGroup);
  const groupedChildren = new Map<string, NavChild[]>();
  for (const child of item.children || []) {
    if (!child.collapsibleGroup) continue;
    const list = groupedChildren.get(child.collapsibleGroup) || [];
    list.push(child);
    groupedChildren.set(child.collapsibleGroup, list);
  }

  return (
    <div className="mb-0.5">
      <button
        onClick={() => setOpen(!open)}
        className={cn(
          'relative dock-item w-full flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-sm font-medium',
          isActive
            ? 'bg-primary/[0.06] text-foreground font-semibold'
            : 'text-muted-foreground hover:bg-muted/70 hover:text-foreground',
          collapsed && 'justify-center px-0 w-11 h-11 mx-auto',
        )}
      >
        {isActive && !collapsed && (
          <span
            aria-hidden
            className="absolute left-0 top-1/2 h-5 w-[3px] -translate-y-1/2 rounded-r-full bg-primary"
          />
        )}
        <item.icon className={cn('shrink-0', collapsed ? 'h-5 w-5' : 'h-4 w-4', isActive && 'text-primary')} />
        {!collapsed && (
          <>
            <span className="flex-1 text-left">{item.label}</span>
            <ChevronDown className={cn('h-3.5 w-3.5 text-muted-foreground transition-transform', open && 'rotate-180')} />
          </>
        )}
      </button>
      {!collapsed && open && (
        <div className="ml-4 pl-3 border-l border-border space-y-0.5 mt-1">
          {directChildren.map((child) => {
            const childActive = isChildActive(child);
            return (
              <Link
                key={child.href}
                href={child.href}
                onMouseEnter={() => prefetchRouteData(child.href)}
                onClick={onMobileClose}
                className={cn(
                  'dock-item block px-3 py-2 rounded-md text-[13px]',
                  childActive
                    ? 'bg-primary/[0.08] text-primary font-semibold'
                    : 'text-muted-foreground hover:bg-muted/70 hover:text-foreground font-medium',
                )}
              >
                {child.label}
              </Link>
            );
          })}
          {Array.from(groupedChildren.entries()).map(([groupLabel, children]) => (
            <CollapsibleSubGroup
              key={groupLabel}
              label={groupLabel}
              childrenItems={children}
              isChildActive={isChildActive}
              onMobileClose={onMobileClose}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function CollapsibleSubGroup({
  label,
  childrenItems,
  isChildActive,
  onMobileClose,
}: {
  label: string;
  childrenItems: NavChild[];
  isChildActive: (child: { href: string; extraPaths?: string[] }) => boolean;
  onMobileClose: () => void;
}) {
  const hasActiveChild = childrenItems.some((child) => isChildActive(child));
  const [expanded, setExpanded] = useState(hasActiveChild);

  useEffect(() => {
    if (hasActiveChild) setExpanded(true);
  }, [hasActiveChild]);

  return (
    <div className="pt-1.5">
      <button
        type="button"
        onClick={() => setExpanded((prev) => !prev)}
        aria-expanded={expanded}
        className={cn(
          'w-full flex items-center justify-between gap-2 px-3 py-1.5 rounded-md text-xs font-medium transition-colors',
          hasActiveChild
            ? 'text-primary bg-primary/[0.06]'
            : 'text-muted-foreground hover:bg-muted/70 hover:text-foreground',
        )}
      >
        <span className="truncate">{label}（{childrenItems.length}）</span>
        <ChevronDown className={cn('h-3 w-3 shrink-0 transition-transform', expanded && 'rotate-180')} />
      </button>
      {expanded && (
        <div className="mt-1 space-y-0.5 pl-2">
          {childrenItems.map((child) => {
            const childActive = isChildActive(child);
            return (
              <Link
                key={child.href}
                href={child.href}
                onMouseEnter={() => prefetchRouteData(child.href)}
                onClick={onMobileClose}
                className={cn(
                  'dock-item block px-3 py-1.5 rounded-md text-xs',
                  childActive
                    ? 'bg-primary/[0.08] text-primary font-semibold'
                    : 'text-muted-foreground hover:bg-muted/70 hover:text-foreground font-medium',
                )}
              >
                {child.label}
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
