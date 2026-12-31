'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Home, X } from 'lucide-react';
import { cn } from '@/lib/utils';

interface WorkspaceTab {
  path: string;
  label: string;
}

const STORAGE_KEY = 'ss-erp:workspace-tabs:v1';
const HOME_TAB: WorkspaceTab = { path: '/dashboard', label: '工作台' };

const ROUTE_LABELS: Record<string, string> = {
  '/dashboard': '工作台',
  '/product-library': '商品库',
  '/': '工作台',
  '/collect': 'Ozon 采集上架',
  '/collect/batch': 'SKU 批量采集',
  '/collect/source': '1688商品采集',
  '/listing': 'SKU 改款工作台',
  '/selection-pool': '选品候选池',
  '/catalog': '精选货盘',
  '/products': '在售商品',
  '/listing-logs': '上架日志',
  '/image-processing': '图片与水印',
  '/supply/goods': '供货台账',
  '/orders': '全部订单',
  '/orders/ship': '打包发货',
  '/orders/logistics': '物流绑定',
  '/orders/carriage': '组包交仓',
  '/orders/stats': '订单统计',
  '/orders/returns': '退货记录',
  '/orders/blacklist': '买家黑名单',
  '/follow-patrol': '跟卖巡查',
  '/competitor-monitor': '竞品店铺监控',
  '/shops/ozon': 'OZON 店铺',
  '/shops/takealot': 'Takealot 店铺',
  '/takealot/products': 'Takealot · 商品同步',
  '/takealot/listings': 'Takealot · 刊登准备',
  '/takealot/inventory': 'Takealot · 仓库与库存',
  '/takealot/sync': 'Takealot · 只读同步',
  '/takealot/orders': 'Takealot · 销售明细',
  '/takealot/fulfillment': 'Takealot · 发货任务',
  '/takealot/shops': 'Takealot · 店铺连接',
  '/shops/ozon/analytics': '店铺分析',
  '/shops/ozon/sync-center': 'OZON 同步中心',
  '/warehouses': '仓库管理',
  '/inventory': '库存列表',
  '/finance/profit': '利润分析',
  '/finance/logistics': '物流账单',
  '/finance': '余额充值',
  '/chat': '消息中心',
  '/help': '知识与费率中心',
  '/announcements': '系统公告',
  '/notifications': '系统通知',
  '/promotions': '促销防守',
  '/business-insights': '智能经营诊断',
  '/agent': 'Agent / MCP',
  '/advertising': '广告分析',
  '/admin/settings': '系统设置',
  '/admin/users': '用户管理',
  '/admin/accounts': '账户管理',
  '/admin/payments': '充值与支付',
  '/admin/announcements': '公告管理',
  '/admin/dashboard-content': '首页内容管理',
  '/admin/solo-billing': 'Solo 账单',
  '/admin/catalog': '平台货盘管理',
  '/admin/service-tags': '服务标签设置',
  '/admin/fee-templates': '费用模板',
  '/admin/warehouse-templates': 'OZON 仓库物流模板',
  '/admin/ozon-pickup-points': 'OZON 发运点同步',
  '/admin/ops': '运维状态',
  '/admin/integrations': '接口与集成',
  '/admin/security': '安全设置',
  '/admin/ozon-probe': 'OZON 接口探测',
  '/admin/logistics-rules': '物流规则管理',
  '/admin/warehouse-commands': '仓库指令管理',
  '/domestic-addresses': '国内收货地址',
  '/supply/domestic': '国内货源台账',
  '/express/returns': '退件申请',
  '/express/issues': '问题处理',
  '/ozon-pickup-points': 'OZON 发运点',
  '/settings/staff': '员工管理',
  '/settings/sub-accounts': '子账号管理',
  '/provider': '服务商中心',
  '/user-color-tags': '颜色标签设置',
  '/warehouse': '中转仓工作台',
  '/warehouse/print': '中转仓 · 面单打印',
  '/warehouse/inspection': '中转仓 · 质检验视',
  '/warehouse/tracking': '中转仓 · 物流追踪',
  '/warehouse/inbound': '中转仓 · 快递入库',
  '/warehouse/outbound': '中转仓 · 库存发货',
  '/warehouse/scan': '中转仓 · 扫码打单',
  '/warehouse/scan-in': '中转仓 · 扫码入库',
  '/warehouse/scan-out': '中转仓 · 扫码出库',
  '/warehouse-commands': '仓库指令',
};

function labelForPath(pathname: string): string {
  if (ROUTE_LABELS[pathname]) return ROUTE_LABELS[pathname];
  if (pathname.startsWith('/admin/')) return `管理 · ${pathname.slice(7)}`;
  if (pathname.startsWith('/warehouse/')) return `中转仓 · ${pathname.slice(11)}`;
  if (pathname.startsWith('/products/')) return '编辑商品';
  return pathname.replace(/^\//, '') || '工作台';
}

function pinHomeFirst(list: WorkspaceTab[]): WorkspaceTab[] {
  const seen = new Set<string>(['/', '/dashboard']);
  const rest: WorkspaceTab[] = [];
  for (const item of list) {
    if (!item?.path || seen.has(item.path)) continue;
    seen.add(item.path);
    rest.push({ path: item.path, label: ROUTE_LABELS[item.path] || item.label || labelForPath(item.path) });
  }
  return [HOME_TAB, ...rest.slice(-9)];
}

export function WorkspaceTabBar({ pathname }: { pathname: string }) {
  const router = useRouter();
  const [tabs, setTabs] = useState<WorkspaceTab[]>([HOME_TAB]);

  useEffect(() => {
    try {
      const saved = window.sessionStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          setTabs(pinHomeFirst(parsed));
        }
      }
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    if (!pathname) return;
    setTabs((prev) => {
      const exists = prev.some((t) => t.path === pathname);
      const next = pinHomeFirst(exists ? prev : [...prev, { path: pathname, label: labelForPath(pathname) }]);
      try {
        window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      } catch {
        /* ignore */
      }
      return next;
    });
  }, [pathname]);

  function closeTab(targetPath: string) {
    if (targetPath === '/' || targetPath === '/dashboard') return;
    setTabs((prev) => {
      const next = pinHomeFirst(prev.filter((t) => t.path !== targetPath));
      try {
        window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      } catch {
        /* ignore */
      }
      if (pathname === targetPath) {
        const fallback = next[next.length - 1]?.path || '/dashboard';
        router.push(fallback);
      }
      return next;
    });
  }

  function closeOtherTabs() {
    setTabs((prev) => {
      const next = pinHomeFirst(prev.filter((t) => t.path === '/' || t.path === '/dashboard' || t.path === pathname));
      try {
        window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      } catch {
        /* ignore */
      }
      return next;
    });
  }

  return (
    <div className="flex items-center justify-between gap-2 border-b border-border/80 bg-card/75 px-4 py-1.5 text-xs shrink-0">
      <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5">
        {tabs.map((tab) => {
          const active = tab.path === pathname;
          return (
            <div
              key={tab.path}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 transition-all whitespace-nowrap shrink-0 border',
                active
                  ? 'border-primary/20 bg-primary/[0.08] text-primary font-semibold shadow-2xs'
                  : 'border-transparent text-muted-foreground hover:bg-muted/70 hover:text-foreground',
              )}
            >
              <Link href={tab.path} className="inline-flex items-center gap-1.5">
                {tab.path === '/' && <Home className="h-3 w-3 shrink-0" />}
                <span>{tab.label}</span>
              </Link>
              {tab.path !== '/' && (
                <button
                  type="button"
                  onClick={() => closeTab(tab.path)}
                  className="ml-0.5 rounded p-0.5 hover:bg-foreground/10"
                  aria-label={`关闭 ${tab.label}`}
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>
          );
        })}
      </div>
      {tabs.length > 2 && (
        <button
          type="button"
          onClick={closeOtherTabs}
          className="shrink-0 text-[11px] text-muted-foreground hover:text-foreground whitespace-nowrap px-2 py-1 rounded-md hover:bg-muted/70 transition-colors"
        >
          关闭其他
        </button>
      )}
    </div>
  );
}
