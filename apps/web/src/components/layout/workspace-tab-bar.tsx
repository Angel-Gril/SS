'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { X } from 'lucide-react';
import { cn } from '@/lib/utils';

interface WorkspaceTab {
  path: string;
  label: string;
}

const STORAGE_KEY = 'ss-erp:workspace-tabs:v1';

const ROUTE_LABELS: Record<string, string> = {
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
  '/shops/ozon': 'OZON 店铺',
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
};

function labelForPath(pathname: string): string {
  if (ROUTE_LABELS[pathname]) return ROUTE_LABELS[pathname];
  if (pathname.startsWith('/admin/')) return `管理 · ${pathname.slice(7)}`;
  if (pathname.startsWith('/warehouse/')) return `中转仓 · ${pathname.slice(11)}`;
  if (pathname.startsWith('/products/')) return '编辑商品';
  return pathname.replace(/^\//, '') || '工作台';
}

export function WorkspaceTabBar({ pathname }: { pathname: string }) {
  const router = useRouter();
  const [tabs, setTabs] = useState<WorkspaceTab[]>([{ path: '/', label: '工作台' }]);

  useEffect(() => {
    try {
      const saved = window.sessionStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          setTabs(parsed);
        }
      }
    } catch {
      /* ignore session storage errors */
    }
  }, []);

  useEffect(() => {
    if (!pathname) return;
    setTabs((prev) => {
      const exists = prev.some((t) => t.path === pathname);
      const next = exists
        ? prev
        : [...prev, { path: pathname, label: labelForPath(pathname) }].slice(-10);
      try {
        window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      } catch {
        /* ignore */
      }
      return next;
    });
  }, [pathname]);

  function closeTab(targetPath: string) {
    if (targetPath === '/') return;
    setTabs((prev) => {
      const next = prev.filter((t) => t.path !== targetPath);
      try {
        window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      } catch {
        /* ignore */
      }
      if (pathname === targetPath) {
        const fallback = next[next.length - 1]?.path || '/';
        router.push(fallback);
      }
      return next;
    });
  }

  function closeOtherTabs() {
    setTabs((prev) => {
      const next = prev.filter((t) => t.path === '/' || t.path === pathname);
      try {
        window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      } catch {
        /* ignore */
      }
      return next;
    });
  }

  if (tabs.length <= 1) return null;

  return (
    <div className="flex items-center justify-between gap-2 border-b bg-card/80 px-4 py-1.5 text-xs shrink-0">
      <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
        {tabs.map((tab) => {
          const active = tab.path === pathname;
          return (
            <div
              key={tab.path}
              className={cn(
                'inline-flex items-center gap-1 rounded-lg px-2.5 py-1 transition-colors whitespace-nowrap shrink-0',
                active
                  ? 'bg-primary/10 text-primary font-medium'
                  : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground',
              )}
            >
              <Link href={tab.path}>{tab.label}</Link>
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
          className="shrink-0 text-[11px] text-muted-foreground hover:text-foreground whitespace-nowrap px-1.5 py-0.5 rounded hover:bg-muted"
        >
          关闭其他
        </button>
      )}
    </div>
  );
}
