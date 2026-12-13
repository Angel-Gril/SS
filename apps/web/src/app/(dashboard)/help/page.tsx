'use client';

import Link from 'next/link';
import {
  ArrowRight,
  BookOpen,
  ChevronDown,
  Download,
  HelpCircle,
  ScrollText,
  ShoppingCart,
  Store,
  TrendingUp,
  Upload,
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

const WORKFLOW_CARDS = [
  {
    icon: Store,
    title: '1. 绑定与体检店铺',
    description: '填入 Ozon Client ID 与 Api-Key，使用「检测全部凭证」快速排查 401/403 失效密钥。',
    href: '/shops/ozon',
    cta: '前往 OZON 店铺',
  },
  {
    icon: Download,
    title: '2. 安装并连接浏览器扩展',
    description: '下载最新云端扩展包解压加载到 Chrome，再点顶栏「连接扩展」完成一键设备配对。',
    href: '/download',
    cta: '前往扩展下载',
  },
  {
    icon: Upload,
    title: '3. 批量采集、改款与水印上架',
    description: '支持粘贴 Ozon SKU/链接静默后台采集、批量改价换图打水印，或直接在 1688/淘宝/拼多多用精铺通道直连上架。',
    href: '/collect/batch',
    cta: '前往批量采集上架',
  },
  {
    icon: ScrollText,
    title: '4. 统一追踪上架结果',
    description: '在「上架日志」三通道视图集中查看 SKU 采集改款、精铺直连上架与精选货盘铺货状态。',
    href: '/listing-logs',
    cta: '查看上架日志',
  },
  {
    icon: ShoppingCart,
    title: '5. 订单打包与合并打单',
    description: '按状态筛选待备货/超期单，一键批量备货、跨店合并导出 PDF 面单并回填物流单号。',
    href: '/orders/ship',
    cta: '前往打包发货',
  },
  {
    icon: TrendingUp,
    title: '6. 月度营收与利润核算',
    description: '实时查看跨币种预估毛利，支持「一键核算全部未算月份」拉取 Ozon 财务流水核对真实净利。',
    href: '/orders/stats',
    cta: '查看订单统计',
  },
];

const FAQ_ITEMS = [
  {
    q: '店铺列表出现红色「凭证异常」或同步报错 401 / 403 怎么处理？',
    a: '前往 Ozon 卖家后台 → 设置 → API 密钥，重新生成拥有商品、订单、仓库与财务权限的 Api-Key；回到 ERP「OZON 店铺」点击对应店铺的「编辑凭证」粘贴保存，再点「测试连接」即可恢复。',
  },
  {
    q: '多店铺货遇到 Ozon 报错 SPU_ALREADY_EXISTS_IN_ANOTHER_ACCOUNT 怎么避免？',
    a: 'Ozon 会对主图做深度视觉撞款检测。多店铺货同款时建议：① 为每个店铺轮换不同首图（货盘一键多店已自动按店轮换首图）；② 在批量采集或精铺通道中开启防雷同处理与店铺专属角落水印；③ 对标题和售价做适度差异化。',
  },
  {
    q: '「精铺直连」「SKU 批量采集」和「精选货盘」三种上架方式有什么区别？',
    a: '① 精铺直连：在 1688/淘宝/拼多多商品页直接点击「精铺上架」悬浮胶囊，扩展内完成翻译、水印、类目与直连 Ozon 上架并同步台账；② SKU 批量采集（/collect/batch）：适合批量输入 Ozon 竞品 SKU/链接自动采集、标价、改图打水印后跟卖或复制上架；③ 精选货盘（/catalog）：直接选用平台维护好的现成货盘一键铺货到多家 Ozon 店铺。',
  },
  {
    q: '为什么「订单统计」里部分月份显示「预估毛利」或「未核算」？',
    a: '实时预估毛利基于已同步订单（自动按 RUB→CNY 汇率折算）减去已录入的采购成本，不含平台佣金与国际物流费；如需含佣金、广告、罚款的精确净利，请在「订单统计」页面点击「同步财务流水」或「一键核算全部未算月份」。',
  },
  {
    q: '浏览器扩展采集 Ozon SKU 时需要自己先打开 www.ozon.ru 页面吗？',
    a: '不需要。扩展 1.0.500 及以上版本会在后台静默自动打开非激活的 Ozon 页面完成采集并在结束后自动关闭，同时在 ERP 页面实时回传逐条进度。',
  },
];

export default function HelpPage() {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight flex items-center gap-2">
          <BookOpen className="h-6 w-6 text-primary" /> 帮助与排查手册
        </h1>
        <p className="text-muted-foreground text-sm mt-1">
          围绕 Ozon 多店日常运营的高频操作路径与常见报错自查清单
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {WORKFLOW_CARDS.map((card) => (
          <Link key={card.href} href={card.href} className="group block">
            <Card className="h-full transition-colors hover:border-primary/50">
              <CardContent className="p-5 flex h-full flex-col justify-between gap-4">
                <div className="space-y-2">
                  <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary/10 text-primary">
                    <card.icon className="h-4.5 w-4.5" />
                  </div>
                  <h2 className="font-semibold text-sm">{card.title}</h2>
                  <p className="text-xs leading-relaxed text-muted-foreground">{card.description}</p>
                </div>
                <div className="inline-flex items-center gap-1 text-xs font-medium text-primary">
                  <span>{card.cta}</span>
                  <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
                </div>
              </CardContent>
            </Card>
          </Link>
        ))}
      </div>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base flex items-center gap-2">
            <HelpCircle className="h-4 w-4 text-primary" /> 常见问题与故障自查
          </CardTitle>
        </CardHeader>
        <CardContent className="divide-y">
          {FAQ_ITEMS.map((item) => (
            <details key={item.q} className="group py-3 first:pt-0 last:pb-0">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-3 text-sm font-medium select-none hover:text-primary">
                <span>{item.q}</span>
                <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" />
              </summary>
              <p className="mt-2 text-xs leading-relaxed text-muted-foreground pr-6">{item.a}</p>
            </details>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}
