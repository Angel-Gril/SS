'use client';

import Link from 'next/link';
import {
  ArrowRight,
  BookOpen,
  ChevronDown,
  Download,
  HelpCircle,
  History,
  ScrollText,
  ShoppingCart,
  Store,
  TrendingUp,
  Upload,
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { OzonCommissionTable } from '@/components/help/ozon-commission-table';

const WORKFLOW_CARDS = [
  {
    icon: Store,
    title: '1. 绑定与体检店铺',
    description: '填入 Ozon Client ID 与 Api-Key，系统自动同步活跃仓库与物流方式，异常密钥一键排查。',
    href: '/shops/ozon',
    cta: '前往 OZON 店铺',
  },
  {
    icon: Download,
    title: '2. 安装并连接浏览器扩展',
    description: '下载最新云端扩展包解压加载到 Chrome，登录 ERP 即自动静默完成配对。',
    href: '/download',
    cta: '前往扩展下载',
  },
  {
    icon: Upload,
    title: '3. 批量采集、改款与水印上架',
    description: '支持粘贴 Ozon SKU 静默采集、单品加水印直接上架，或在 1688/淘宝/拼多多用精铺直连上架。',
    href: '/collect/batch',
    cta: '前往批量采集上架',
  },
  {
    icon: ScrollText,
    title: '4. 统一追踪上架结果',
    description: '在「上架日志」三通道视图集中查看 SKU 改款、精铺直连与货盘铺货状态。',
    href: '/listing-logs',
    cta: '查看上架日志',
  },
  {
    icon: ShoppingCart,
    title: '5. 订单打包与合并打单',
    description: '按状态筛选待备货/超期单，一键批量备货、跨店合并导出 PDF 面单并回填单号。',
    href: '/orders/ship',
    cta: '前往打包发货',
  },
  {
    icon: TrendingUp,
    title: '6. 月度营收与利润核算',
    description: '实时查看跨币种预估毛利与近 30 天赚钱王/亏钱王排行，支持一键核算财务流水。',
    href: '/orders/stats',
    cta: '查看订单统计',
  },
];

const CHANGELOG_ITEMS = [
  { version: 'Stage M2', date: '2026-12-14', notes: '新增多标签页工作台、Ozon 三档类目佣金检索与试算器、买家消息俄文话术模板 + 中俄互译 + 买家黑名单。' },
  { version: 'Stage M1', date: '2026-12-14', notes: '冻结清爽商业浅色系视觉，重构 ERP 首页（环比 KPI / 双轴趋势 / 赚钱王亏钱王 / 生态快捷宫格）、轻巧扩展状态浮卡与明快浅色官网。' },
  { version: 'Stage W1-W4', date: '2026-12-14', notes: '合并选品池入 /collect、单品加水印直接上架、店铺自动同步仓库、水印原子落盘防 404 缓存、剥离竞品无效视频封面与多变体 is_aspect 自动消歧。' },
];

const FAQ_ITEMS = [
  {
    q: '店铺列表出现红色「凭证异常」或同步报错 401 / 403 怎么处理？',
    a: '前往 Ozon 卖家后台 → 设置 → API 密钥，重新生成拥有商品、订单、仓库与财务权限的 Api-Key；回到 ERP「OZON 店铺」点击对应店铺的「编辑凭证」粘贴保存，再点「测试连接」即可自动恢复并同步仓库。',
  },
  {
    q: '多店铺货遇到 Ozon 报错 SPU_ALREADY_EXISTS_IN_ANOTHER_ACCOUNT 怎么避免？',
    a: 'Ozon 会对主图做深度视觉撞款检测。多店铺货同款时建议：① 为每个店铺轮换不同首图；② 在批量采集或精铺通道中开启防雷同水印与 AI 改图；③ 对标题和售价做适度差异化。',
  },
  {
    q: '「精铺直连」「SKU 批量采集」和「精选货盘」三种上架方式有什么区别？',
    a: '① 精铺直连：在 1688/淘宝/拼多多商品页点击「精铺上架」，扩展内完成翻译、AI 套图、类目匹配与直连 Ozon 上架；② SKU 批量采集（/collect/batch）：适合批量输入 Ozon 竞品 SKU 自动采集、加水印、改款上架；③ 精选货盘（/catalog）：直接选用平台现成货盘一键铺货。',
  },
  {
    q: '为什么「订单统计」里部分月份显示「预估毛利」或「未核算」？',
    a: '实时预估毛利基于已同步订单（自动按 RUB→CNY 汇率折算）减去已录入的采购成本；如需含佣金、广告、罚款的精确净利，请在「订单统计」页面点击「同步财务流水」或「一键核算全部未算月份」。',
  },
  {
    q: '浏览器扩展采集 Ozon SKU 时需要自己先打开 www.ozon.ru 页面吗？',
    a: '不需要。扩展 1.0.500 及以上版本会在后台静默自动打开非激活的 Ozon 页面完成采集并在结束后自动关闭，同时在 ERP 页面实时回传逐条进度。',
  },
];

export default function HelpPage() {
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight flex items-center gap-2">
            <BookOpen className="h-6 w-6 text-primary" /> 知识与类目佣金中心
          </h1>
          <p className="text-muted-foreground text-sm mt-1">
            Ozon 跨境类目佣金检索试算、2 步新手上手指引、版本更新日志与常见报错自查
          </p>
        </div>
        <Link
          href="/download"
          className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3.5 py-2 text-xs font-medium text-primary-foreground hover:bg-primary/90"
        >
          <Download className="h-3.5 w-3.5" />
          下载最新版 Chrome 扩展
        </Link>
      </div>

      {/* 可搜索 Ozon 类目佣金表 + 试算器 */}
      <OzonCommissionTable />

      {/* 6 步核心操作指引 */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {WORKFLOW_CARDS.map((card) => (
          <Link key={card.href} href={card.href} className="group block">
            <Card className="h-full border-border/60 transition-all hover:border-primary/40 hover:shadow-sm">
              <CardContent className="p-5 flex h-full flex-col justify-between gap-4">
                <div className="space-y-2">
                  <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary/10 text-primary">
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

      {/* 更新日志与 FAQ */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <Card className="lg:col-span-2 border-border/60">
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

        <Card className="border-border/60">
          <CardHeader className="pb-3">
            <CardTitle className="text-base flex items-center gap-2">
              <History className="h-4 w-4 text-primary" /> 更新日志
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {CHANGELOG_ITEMS.map((item) => (
              <div key={item.version} className="rounded-xl border bg-muted/20 p-3 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <Badge variant="secondary" className="text-[11px]">{item.version}</Badge>
                  <span className="text-[11px] text-muted-foreground">{item.date}</span>
                </div>
                <p className="text-xs leading-relaxed text-muted-foreground">{item.notes}</p>
              </div>
            ))}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
