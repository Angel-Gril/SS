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
  Package,
  LayoutDashboard,
  ChevronDown,
  Settings,
  MessageCircle,
  Megaphone,
  User,
  Download,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { api } from '@/lib/api';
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
}

const logisticsDistributionEnabled =
  process.env.NEXT_PUBLIC_LOGISTICS_DISTRIBUTION_ENABLED === 'true';

const navigation: NavItem[] = [
  { label: '首页', icon: LayoutDashboard, href: '/', roles: ['ADMIN', 'USER'] },
  {
    label: '店铺管理',
    icon: Store,
    roles: ['ADMIN', 'USER'],
    children: [
      { label: 'OZON 店铺', href: '/shops/ozon' },
      { label: '店铺分析', href: '/shops/ozon/analytics' },
      { label: 'OZON 同步中心', href: '/shops/ozon/sync-center' },
      { label: '产品管理', href: '/products' },
      { label: '仓库管理', href: '/warehouses' },
      { label: 'Yandex 店铺', href: '/shops/yandex', collapsibleGroup: '其他平台（待启用）' },
      { label: 'Kaspi 店铺', href: '/shops/kaspi', collapsibleGroup: '其他平台（待启用）' },
      { label: 'Wildberries 店铺', href: '/shops/wildberries', collapsibleGroup: '其他平台（待启用）' },
    ],
  },
  {
    label: '订单管理',
    icon: ShoppingCart,
    roles: ['ADMIN', 'USER'],
    children: [
      { label: '全部订单', href: '/orders' },
      { label: '物流绑定', href: '/orders/logistics' },
      { label: '打包发货', href: '/orders/ship' },
      { label: '组包交仓', href: '/orders/carriage' },
      { label: '订单统计', href: '/orders/stats' },
      { label: '退货记录', href: '/orders/returns' },
    ],
  },
  {
    label: '仓储相关',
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
    label: '财务管理',
    icon: CreditCard,
    roles: ['ADMIN', 'USER'],
    children: [
      { label: '余额充值', href: '/finance' },
      { label: '物流账单', href: '/finance/logistics' },
      { label: '利润分析', href: '/finance/profit' },
    ],
  },
  {
    label: '采集与上架',
    icon: Upload,
    roles: ['ADMIN', 'USER'],
    children: [
      { label: '精选货盘', href: '/catalog' },
      { label: '选品池', href: '/selection-pool' },
      { label: '1688商品采集', href: '/collect/source' },
      { label: 'Ozon 采集上架', href: '/collect', extraPaths: ['/collect/batch', '/listing'] },
      { label: '图片与水印', href: '/image-processing' },
      { label: '供货台账', href: '/supply/goods', extraPaths: ['/supply/domestic'] },
      { label: '上架日志', href: '/listing-logs' },
    ],
  },
  {
    label: '快递相关',
    icon: Truck,
    roles: ['ADMIN', 'USER'],
    children: [
      { label: '退件申请', href: '/express/returns' },
      { label: '问题处理', href: '/express/issues' },
    ],
  },
  {
    label: '客服消息',
    icon: MessageCircle,
    href: '/chat',
    roles: ['ADMIN', 'USER'],
  },
  {
    label: '库存管理',
    icon: Package,
    roles: ['ADMIN', 'USER'],
    children: [{ label: '库存列表', href: '/inventory' }],
  },
  { label: '扩展下载', icon: Download, href: '/download' },
  { label: '帮助中心', icon: HelpCircle, href: '/help' },
  { label: '公告', icon: Megaphone, href: '/announcements' },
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
    icon: User,
    roles: ['USER'],
    children: [
      { label: '员工管理', href: '/settings/staff' },
      { label: '子账号管理', href: '/settings/sub-accounts' },
    ],
  },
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
      <div className="h-16 flex items-center justify-center border-b border-border shrink-0 px-3">
        {renderCollapsed ? (
          <div className="w-9 h-9 rounded-lg bg-primary flex items-center justify-center text-primary-foreground font-bold text-base shadow-sm">
            SS
          </div>
        ) : (
          <div className="flex items-center gap-2.5 w-full px-1">
            <div className="w-8 h-8 rounded-lg bg-primary flex items-center justify-center text-primary-foreground font-bold shadow-sm shrink-0">
              SS
            </div>
            <div className="min-w-0 leading-tight">
              <div className="text-[15px] font-semibold tracking-tight text-foreground truncate">松鼠跨境 ERP</div>
              <div className="text-[10px] text-muted-foreground truncate">OZON 运营工作台</div>
            </div>
          </div>
        )}
      </div>

      {role === 'ADMIN' && !renderCollapsed && (
        <div className="px-3 pt-3 pb-1 shrink-0">
          <div className="grid grid-cols-2 gap-1 rounded-lg bg-muted/70 p-1 text-xs">
            <button
              type="button"
              onClick={() => setWorkspaceMode('ops')}
              className={cn(
                'rounded-md py-1.5 font-medium transition-colors',
                workspaceMode === 'ops'
                  ? 'bg-card text-foreground shadow-sm'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              运营工作台
            </button>
            <button
              type="button"
              onClick={() => setWorkspaceMode('admin')}
              className={cn(
                'rounded-md py-1.5 font-medium transition-colors',
                workspaceMode === 'admin'
                  ? 'bg-card text-foreground shadow-sm'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              系统管理
            </button>
          </div>
        </div>
      )}

      <nav className="flex-1 overflow-y-auto scrollbar-thin py-3 px-2.5">
        {visibleNav.map((item) => (
          <NavGroup
            key={item.label}
            item={item}
            collapsed={renderCollapsed}
            pathname={pathname}
            defaultExpanded={role === 'ADMIN' && workspaceMode === 'admin' && item.label === '系统管理'}
            onMobileClose={onMobileClose}
          />
        ))}
      </nav>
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
          'dock-item flex items-center gap-3 px-3.5 py-2.5 mb-0.5 rounded-lg text-sm font-medium',
          pathname === item.href
            ? 'bg-primary/[0.08] text-primary font-semibold'
            : 'text-muted-foreground hover:bg-muted/70 hover:text-foreground',
          collapsed && 'justify-center px-0 w-11 h-11 mx-auto',
        )}
      >
        {pathname === item.href && !collapsed && (
          <span
            aria-hidden
            className="absolute left-1 top-1/2 h-4 w-0.5 -translate-y-1/2 rounded-full bg-primary"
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
          'dock-item w-full flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-sm font-medium',
          isActive
            ? 'bg-primary/[0.06] text-foreground font-semibold'
            : 'text-muted-foreground hover:bg-muted/70 hover:text-foreground',
          collapsed && 'justify-center px-0 w-11 h-11 mx-auto',
        )}
      >
        {isActive && !collapsed && (
          <span
            aria-hidden
            className="absolute left-1 top-1/2 h-4 w-0.5 -translate-y-1/2 rounded-full bg-primary"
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
