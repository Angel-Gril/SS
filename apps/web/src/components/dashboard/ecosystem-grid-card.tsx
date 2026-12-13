'use client';

import Link from 'next/link';
import {
  BarChart3,
  BookOpen,
  Calculator,
  ClipboardList,
  Download,
  ExternalLink,
  Globe,
  Languages,
  Package,
  Sparkles,
  Store,
  Truck,
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

interface EcoLink {
  label: string;
  href: string;
  external?: boolean;
  icon: React.ComponentType<{ className?: string }>;
  tone: string;
}

const ECO_LINKS: EcoLink[] = [
  { label: 'Lotmi 卖家后台', href: 'https://seller.lotmi.cn', external: true, icon: Store, tone: 'bg-blue-50 text-blue-600' },
  { label: 'OZON 商城', href: 'https://www.ozon.ru', external: true, icon: Globe, tone: 'bg-indigo-50 text-indigo-600' },
  { label: '类目与帮助', href: '/help', icon: BookOpen, tone: 'bg-amber-50 text-amber-600' },
  { label: 'Yandex 翻译', href: 'https://translate.yandex.com', external: true, icon: Languages, tone: 'bg-rose-50 text-rose-600' },
  { label: '17TRACK 物流', href: 'https://www.17track.net/zh-cn', external: true, icon: Truck, tone: 'bg-teal-50 text-teal-600' },
  { label: 'SKU 批量采集', href: '/collect/batch', icon: Sparkles, tone: 'bg-sky-50 text-sky-600' },
  { label: '在售商品', href: '/products', icon: Package, tone: 'bg-emerald-50 text-emerald-600' },
  { label: '上架日志', href: '/listing-logs', icon: ClipboardList, tone: 'bg-cyan-50 text-cyan-600' },
  { label: '利润分析', href: '/finance/profit', icon: BarChart3, tone: 'bg-green-50 text-green-600' },
  { label: '下载扩展', href: '/download', icon: Download, tone: 'bg-slate-100 text-slate-700' },
];

export function EcosystemGridCard() {
  return (
    <Card className="border-border/60 shadow-[0_1px_3px_rgba(15,23,42,0.04),0_6px_18px_rgba(15,23,42,0.03)]">
      <CardHeader className="pb-3">
        <div className="flex items-center justify-between">
          <div>
            <CardTitle className="text-base font-semibold">Ozon 生态与高频工具</CardTitle>
            <p className="text-xs text-muted-foreground mt-0.5">常用卖家后台、外部工具与高频功能一键直达</p>
          </div>
          <Calculator className="h-4 w-4 text-muted-foreground" />
        </div>
      </CardHeader>
      <CardContent>
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
          {ECO_LINKS.map((item) => {
            const Icon = item.icon;
            const inner = (
              <div className="group flex flex-col items-center justify-center gap-2 rounded-xl border border-transparent bg-muted/30 px-2 py-3 text-center transition-all hover:border-primary/25 hover:bg-card hover:shadow-sm">
                <span className={`flex h-9 w-9 items-center justify-center rounded-xl transition-transform group-hover:scale-105 ${item.tone}`}>
                  <Icon className="h-4 w-4" />
                </span>
                <span className="text-xs font-medium text-foreground leading-tight flex items-center gap-0.5">
                  {item.label}
                  {item.external && <ExternalLink className="h-2.5 w-2.5 opacity-40" />}
                </span>
              </div>
            );
            return item.external ? (
              <a key={item.label} href={item.href} target="_blank" rel="noopener noreferrer">
                {inner}
              </a>
            ) : (
              <Link key={item.label} href={item.href}>
                {inner}
              </Link>
            );
          })}
        </div>
      </CardContent>
    </Card>
  );
}
