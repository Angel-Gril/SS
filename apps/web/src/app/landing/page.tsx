'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { BrandMark } from '@/components/brand-logo';
import { api, tokenStore } from '@/lib/api';
import {
  ArrowRight,
  BarChart3,
  Check,
  CheckCircle2,
  ChevronDown,
  Download,
  Image as ImageIcon,
  Layers,
  ShieldCheck,
  Sparkles,
  Truck,
  X,
} from 'lucide-react';
import { deploymentHostMode, deploymentOrigin, resolvePublicAppHostname } from '@/lib/deployment-hosts';

const appHostname = resolvePublicAppHostname(process.env.NEXT_PUBLIC_RUNTIME_MODE);
const appOrigin = deploymentHostMode.splitMarketing ? deploymentOrigin(appHostname) : '';
const dashboardHref = `${appOrigin}/dashboard`;
const loginHref = `${appOrigin}/login`;
const registerHref = `${appOrigin}/register`;
const downloadHref = `${appOrigin}/download`;
const termsHref = `${appOrigin}/terms`;
const privacyHref = `${appOrigin}/privacy`;

const HERO_BADGES = [
  '1688 / Ozon 多变体一键采集',
  '防雷同水印与 AI 改图',
  '多店订单合并打单',
  'RUB / CNY 跨币种毛利精算',
];

const VALUE_METRICS = [
  { value: '4 大货源', label: '1688 · 淘宝 · 拼多多 · Ozon 全打通' },
  { value: '10 倍提效', label: '多变体采集、水印与批量上货一站完成' },
  { value: '12 个月', label: '跨币种营收、采购成本与净利按月自动核算' },
  { value: '多店统一', label: '不限店铺数统一管品、盯单、防超期罚分' },
];

const CAPABILITIES = [
  {
    icon: Sparkles,
    tone: 'bg-blue-50 text-blue-600',
    title: '货源精铺与 AI 改图上架',
    desc: '浏览器扩展在 1688 / 淘宝 / 拼多多商品页直接抓取完整多 SKU 规格与实价，自动匹配 Ozon 类目、AI 重绘无中文棚拍图并合并多变体一键发品。',
  },
  {
    icon: Layers,
    tone: 'bg-indigo-50 text-indigo-600',
    title: 'Ozon 竞品批量采集与改款',
    desc: '按选品规则在 Ozon 搜索页筛出高潜 SKU 送入候选池，静默采集全部变体、自动清洗源品牌词防侵权，并支持单品加水印或精细改款上架。',
  },
  {
    icon: ImageIcon,
    tone: 'bg-sky-50 text-sky-600',
    title: '防雷同水印与图床托管',
    desc: '内置多店铺文字/图片水印模板，支持首图轮换、规格图批处理与稳定图床托管，避免 Ozon 拉图失败与同质化限流。',
  },
  {
    icon: Truck,
    tone: 'bg-emerald-50 text-emerald-600',
    title: '多店订单同步与合并打单',
    desc: '自动汇总多店铺待备货与待发货订单，提前高亮超期风险单，支持批量绑定国内物流、打印面单与一键组包交仓。',
  },
  {
    icon: BarChart3,
    tone: 'bg-amber-50 text-amber-600',
    title: '跨币种真实利润与盈亏排行',
    desc: '自动按实时汇率折算 RUB / CNY 销售额，关联真实采购成本与退货损耗，工作台直观呈现近 30 天赚钱王与亏钱王 TOP 5。',
  },
  {
    icon: ShieldCheck,
    tone: 'bg-teal-50 text-teal-600',
    title: '店铺健康体检与自动同步仓',
    desc: '新增或更新 Ozon 店铺凭证时自动检测连通性并同步全部活跃仓库与物流方式，异常 API Key 在工作台首屏即时预警。',
  },
];

const COMPARISON_ROWS = [
  { dim: '多变体采集与合并', ours: '自动识别全规格 SKU、统一 8292/9048 合并属性并消歧可变特性', other: '常拆成一堆单品卡，需人工逐条改属性合并' },
  { dim: '图片防雷同与水印', ours: '内置单品/批量水印模板与 AI 棚拍重绘，原图不覆盖可重打', other: '需第三方软件手动 P 图再逐张上传' },
  { dim: '多店订单与超期预警', ours: '多店同屏处理，超期未发订单首屏直达提醒', other: '反复切店登录，漏单超期易被扣分' },
  { dim: '利润核算准确度', ours: '按单识别 RUB/CNY 币种自动折算并扣除真实采购成本', other: '手工拉 Excel 算汇率，盈亏滞后半个月' },
  { dim: '浏览器扩展连接体验', ours: '登录 ERP 自动静默配对，开网页即用不反复复制 Token', other: '频繁掉线重新配置，报错难定位' },
];

const SCENARIOS = [
  {
    tag: '精铺测款卖家',
    title: '从 1688 看到好款，3 分钟完成多 SKU 上架',
    points: ['打开 1688 商品页直接提取全部有货规格与库存', 'AI 一键重绘俄区审美棚拍主图，去中文去水印', '按利润倍率自动定价并合并成一张完整 Ozon 多变体卡'],
  },
  {
    tag: '店群与跟卖运营',
    title: '多店铺货、防雷同水印与品牌防侵权一次搞定',
    points: ['Ozon 搜索页按规则筛选高潜品入候选池', '批量采集多变体，自动剥离源品牌词并套用店铺专属水印', '实时追踪上架日志，失败原因人话提示一键重试'],
  },
  {
    tag: '成长期多店团队',
    title: '打单不超期、每笔账都算清真实毛利',
    points: ['工作台今日待办集中盯防超期单与失效凭证', '近 30 天赚钱王 / 亏钱王排行榜辅助快速调价与止损', '支持主子账号分工，运营、美工、仓库各看各的界面'],
  },
];

const FAQS = [
  {
    q: '需要复杂部署吗？新手多久能开始用？',
    a: '不需要自建服务器。注册账号后，安装 Chrome 扩展并绑定你的 Ozon 店铺 Client-Id 与 Api-Key，系统会自动同步仓库与商品，5 分钟内即可开始采集上架与打单。',
  },
  {
    q: '支持同时管理多少个 Ozon 店铺？会不会串店？',
    a: '支持同一工作台集中管理多个 Ozon 店铺，数据按店铺严格隔离。每个店铺可独立配置水印模板、品牌策略与仓库，订单与利润支持单店查看或全店汇总。',
  },
  {
    q: '采集 Ozon 竞品上架会不会触发品牌侵权或图片拉取失败？',
    a: '发布前默认开启无品牌白牌保护，自动剥离源品牌属性并清洗标题/简介/富文本中的源品牌词；同时自动剔除竞品无效视频封面链接，水印图经稳定图床校验后再提交 Ozon。',
  },
  {
    q: '订单金额有卢布（RUB）也有人民币（CNY），利润能算准吗？',
    a: '可以。系统会按每笔订单的实际币种分别折算为人民币，再扣除采购成本，支持在订单统计、利润分析与首页赚钱王/亏钱王榜单中实时查看毛利与毛利率。',
  },
];

interface PublicPlanItem {
  tier: 'FREE' | 'PRO' | 'ENTERPRISE';
  label: string;
  badge: string;
  monthlyPriceCny: number;
  maxShops: number;
  maxSubAccounts: number;
  features: string[];
  highlights: string[];
}

interface PublicPlansPayload {
  signupTrial: {
    enabled: boolean;
    days: number;
    tier: 'PRO' | 'ENTERPRISE';
    tierLabel: string;
  };
  plans: PublicPlanItem[];
  featureCatalog: Array<{ key: string; label: string; description: string }>;
}

const FALLBACK_PUBLIC_PLANS: PublicPlansPayload = {
  signupTrial: { enabled: true, days: 7, tier: 'PRO', tierLabel: '专业版 VIP' },
  plans: [
    {
      tier: 'FREE',
      label: '基础版',
      badge: '基础版',
      monthlyPriceCny: 0,
      maxShops: 3,
      maxSubAccounts: 2,
      features: ['batch_export'],
      highlights: ['最多绑定 3 个店铺', '支持 2 个员工子账号', '精铺直连上架与基础订单/商品管理'],
    },
    {
      tier: 'PRO',
      label: '专业版 VIP',
      badge: '热门',
      monthlyPriceCny: 99,
      maxShops: 20,
      maxSubAccounts: 10,
      features: ['promotion_guard', 'follow_patrol', 'competitor_monitor', 'advertising', 'business_insights', 'batch_export'],
      highlights: ['最多绑定 20 个多平台店铺', '支持 10 个子账号协同', '促销防守、跟卖巡查、竞品监控与广告/经营分析'],
    },
    {
      tier: 'ENTERPRISE',
      label: '旗舰版 SVIP',
      badge: '团队',
      monthlyPriceCny: 299,
      maxShops: 200,
      maxSubAccounts: 50,
      features: ['promotion_guard', 'follow_patrol', 'competitor_monitor', 'advertising', 'business_insights', 'agent_mcp', 'batch_export'],
      highlights: ['最多绑定 200 个多平台店铺', '支持 50 个子账号协同', '全量 ERP 运营功能 + Agent / MCP 自动化接口'],
    },
  ],
  featureCatalog: [
    { key: 'promotion_guard', label: '促销自动防守', description: '' },
    { key: 'follow_patrol', label: '跟卖巡查', description: '' },
    { key: 'competitor_monitor', label: '竞品店铺监控', description: '' },
    { key: 'advertising', label: '广告分析', description: '' },
    { key: 'business_insights', label: '智能经营诊断', description: '' },
    { key: 'agent_mcp', label: 'Agent / MCP 接入', description: '' },
    { key: 'batch_export', label: '数据批量导出', description: '' },
  ],
};

export default function LandingPage() {
  const [hasSession, setHasSession] = useState(false);
  const [publicPlans, setPublicPlans] = useState<PublicPlansPayload>(FALLBACK_PUBLIC_PLANS);

  useEffect(() => {
    let active = true;
    api.get<PublicPlansPayload>('/api/auth/public-plans')
      .then((res) => {
        if (active && res.code === 1 && res.data && Array.isArray(res.data.plans) && res.data.plans.length > 0) {
          setPublicPlans(res.data);
        }
      })
      .catch(() => undefined);
    try {
      if (tokenStore.get()) {
        setHasSession(true);
        return () => { active = false; };
      }
    } catch {
      // ignore
    }
    api.get<{ id?: string }>('/api/user/me', { noAuthRedirect: true, noCache: true })
      .then((res) => {
        if (active && res.code === 1 && res.data?.id) {
          setHasSession(true);
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  const trial = publicPlans.signupTrial;
  const featureLabelMap = new Map(publicPlans.featureCatalog.map((f) => [f.key, f.label]));

  return (
    <div className="min-h-screen bg-[#F5F7FB] text-slate-900 antialiased selection:bg-blue-100 selection:text-blue-900">
      {/* 顶部清爽商业导航栏 */}
      <header className="sticky top-0 z-40 border-b border-slate-200/80 bg-white/95 backdrop-blur-md">
        <div className="mx-auto flex h-[68px] max-w-7xl items-center justify-between px-4 sm:px-6 lg:px-8">
          <Link href="/" className="group flex items-center gap-3">
            <BrandMark size={38} className="transition-transform duration-200 group-hover:scale-[1.03]" />
            <div className="leading-tight">
              <div className="flex items-center gap-2">
                <span className="text-[17px] font-bold tracking-tight text-slate-900">松鼠跨境 ERP</span>
                <span className="hidden sm:inline-flex items-center rounded-md border border-blue-200/80 bg-blue-50 px-1.5 py-0.5 text-[10px] font-semibold tracking-wide text-[#2553c7]">
                  云端版
                </span>
              </div>
              <div className="text-[11px] font-medium text-slate-500 mt-0.5">专注 OZON 多店卖家的智能工作台</div>
            </div>
          </Link>

          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600">
            <a href="#capabilities" className="hover:text-[#2563EB] transition-colors">核心能力</a>
            <a href="#compare" className="hover:text-[#2563EB] transition-colors">对比优势</a>
            <a href="#scenarios" className="hover:text-[#2563EB] transition-colors">卖家场景</a>
            <a href="#pricing" className="hover:text-[#2563EB] transition-colors">套餐与试用</a>
            <a href="#faq" className="hover:text-[#2563EB] transition-colors">常见问题</a>
            <a href={downloadHref} className="hover:text-[#2563EB] transition-colors">扩展下载</a>
          </nav>

          <div className="flex items-center gap-2.5">
            {hasSession ? (
              <a
                href={dashboardHref}
                className="inline-flex items-center gap-2 rounded-lg bg-gradient-to-r from-[#1e40af] to-[#2563EB] px-4 py-2 text-sm font-semibold text-white shadow-sm shadow-blue-600/20 hover:opacity-95 transition-opacity"
              >
                <span className="h-2 w-2 rounded-full bg-emerald-300" aria-hidden />
                进入工作台
                <ArrowRight className="h-4 w-4" />
              </a>
            ) : (
              <>
                <a
                  href={loginHref}
                  className="inline-flex items-center rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 shadow-2xs hover:border-slate-300 hover:bg-slate-50 transition-colors"
                >
                  登录工作台
                </a>
                <a
                  href={registerHref}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-[#1e40af] to-[#2563EB] px-4 py-2 text-sm font-semibold text-white shadow-sm shadow-blue-600/25 hover:opacity-95 transition-opacity"
                >
                  免费试用
                  <ArrowRight className="h-4 w-4" />
                </a>
              </>
            )}
          </div>
        </div>
      </header>

      {/* 首屏：明快浅色微渐变 + 左文右图黄金构图 */}
      <section className="relative overflow-hidden bg-gradient-to-b from-white via-[#F5F7FB] to-[#F5F7FB] pt-14 pb-20 lg:pt-20 lg:pb-24">
        <div
          className="pointer-events-none absolute -top-24 right-0 h-[420px] w-[520px] rounded-full bg-blue-100/70 blur-3xl"
          aria-hidden
        />
        <div className="relative mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-1 items-center gap-12 lg:grid-cols-12">
            {/* 左侧核心价值文案 */}
            <div className="lg:col-span-6 space-y-6">
              <div className="inline-flex items-center gap-2 rounded-full border border-blue-200 bg-blue-50/90 px-3.5 py-1 text-xs font-medium text-[#2563EB]">
                <Sparkles className="h-3.5 w-3.5" />
                新一代跨境智能 ERP · 专为 OZON 多店卖家打造
              </div>

              <h1 className="text-4xl font-bold tracking-tight text-slate-900 sm:text-5xl leading-[1.15]">
                让 OZON 多店铺货、打单与利润核算
                <span className="text-[#2563EB]"> 像呼吸一样顺畅</span>
              </h1>

              <p className="text-base sm:text-lg text-slate-600 leading-relaxed max-w-xl">
                告别繁琐的手工表格与反复切店。松鼠跨境 ERP 打通 1688/Ozon 多变体采集、防雷同水印与 AI 改图、多店合并打单及跨币种毛利精算，帮卖家把时间留给选品与增长。
              </p>

              <div className="flex flex-wrap gap-2">
                {HERO_BADGES.map((badge) => (
                  <span
                    key={badge}
                    className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3 py-1 text-xs font-medium text-slate-700 shadow-xs"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                    {badge}
                  </span>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-3 pt-2">
                <a
                  href={registerHref}
                  className="inline-flex items-center gap-2 rounded-xl bg-[#2563EB] px-6 py-3.5 text-sm font-semibold text-white shadow-md shadow-blue-600/20 hover:bg-blue-700 transition-colors"
                >
                  {trial.enabled ? `注册免费试用 ${trial.days} 天` : '立即开启免费试用'}
                  <ArrowRight className="h-4 w-4" />
                </a>
                <a
                  href={loginHref}
                  className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-6 py-3.5 text-sm font-semibold text-slate-800 shadow-xs hover:bg-slate-50 transition-colors"
                >
                  进入运营工作台
                </a>
                <a
                  href={downloadHref}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-sm font-medium text-slate-600 hover:text-[#2563EB] transition-colors"
                >
                  <Download className="h-4 w-4" />
                  下载 Chrome 扩展
                </a>
              </div>
              {trial.enabled && (
                <p className="text-xs text-slate-500">
                  新用户注册即自动赠送 <strong className="text-[#2563EB]">{trial.days} 天{trial.tierLabel}</strong> 全功能体验，无需绑卡，到期自动切回基础版。
                </p>
              )}
            </div>

            {/* 右侧亮色真实工作台高精展示卡片 */}
            <div className="lg:col-span-6">
              <div className="rounded-2xl border border-slate-200/90 bg-white p-4 sm:p-5 shadow-[0_12px_40px_rgba(15,23,42,0.08)]">
                <div className="flex items-center justify-between border-b border-slate-100 pb-3 mb-4">
                  <div className="flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-full bg-rose-400" />
                    <span className="h-2.5 w-2.5 rounded-full bg-amber-400" />
                    <span className="h-2.5 w-2.5 rounded-full bg-emerald-400" />
                    <span className="ml-2 text-xs font-medium text-slate-500">松鼠跨境 ERP · 运营工作台</span>
                  </div>
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-medium text-emerald-700">
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                    Chrome 扩展已自动连接
                  </span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 mb-4">
                  {[
                    { k: '本月订单量', v: '1,286', d: '+18.4%', c: 'text-blue-600 bg-blue-50' },
                    { k: '待发货订单', v: '38', d: '0 超期', c: 'text-emerald-600 bg-emerald-50' },
                    { k: '本月销售额', v: '¥164,820', d: '+24.1%', c: 'text-indigo-600 bg-indigo-50' },
                    { k: '预估毛利', v: '¥48,920', d: '29.7%', c: 'text-cyan-600 bg-cyan-50' },
                  ].map((m) => (
                    <div key={m.k} className="rounded-xl border border-slate-100 bg-[#F8FAFC] p-3">
                      <div className="text-[11px] text-slate-500">{m.k}</div>
                      <div className="mt-1 text-base font-bold tabular-nums text-slate-900">{m.v}</div>
                      <span className={`mt-1 inline-block rounded-full px-1.5 py-0.5 text-[10px] font-medium ${m.c}`}>
                        {m.d}
                      </span>
                    </div>
                  ))}
                </div>

                <div className="rounded-xl border border-slate-100 bg-[#F8FAFC] p-3.5 mb-3">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs font-semibold text-slate-800">近 30 天销售与订单趋势</span>
                    <span className="text-[11px] text-slate-500">自动折算 CNY</span>
                  </div>
                  <svg viewBox="0 0 420 110" className="w-full h-24" aria-label="销售趋势示意图">
                    <defs>
                      <linearGradient id="landingAreaBlue" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#2563EB" stopOpacity="0.24" />
                        <stop offset="100%" stopColor="#2563EB" stopOpacity="0.01" />
                      </linearGradient>
                    </defs>
                    <g fill="#2563EB" fillOpacity="0.16">
                      <rect x="18" y="68" width="12" height="34" rx="3" />
                      <rect x="58" y="60" width="12" height="42" rx="3" />
                      <rect x="98" y="64" width="12" height="38" rx="3" />
                      <rect x="138" y="50" width="12" height="52" rx="3" />
                      <rect x="178" y="54" width="12" height="48" rx="3" />
                      <rect x="218" y="42" width="12" height="60" rx="3" />
                      <rect x="258" y="46" width="12" height="56" rx="3" />
                      <rect x="298" y="34" width="12" height="68" rx="3" />
                      <rect x="338" y="28" width="12" height="74" rx="3" />
                      <rect x="378" y="22" width="12" height="80" rx="3" />
                    </g>
                    <path
                      d="M 24 72 C 64 56, 104 62, 144 48 C 184 36, 224 44, 264 34 C 304 24, 344 26, 384 14 L 384 102 L 24 102 Z"
                      fill="url(#landingAreaBlue)"
                    />
                    <path
                      d="M 24 72 C 64 56, 104 62, 144 48 C 184 36, 224 44, 264 34 C 304 24, 344 26, 384 14"
                      fill="none"
                      stroke="#2563EB"
                      strokeWidth="2.5"
                      strokeLinecap="round"
                    />
                  </svg>
                </div>

                <div className="grid grid-cols-2 gap-2.5 text-xs">
                  <div className="flex items-center justify-between rounded-xl border border-slate-100 bg-white px-3 py-2">
                    <span className="truncate font-medium text-slate-700">1688 9 变体 AI 改图上货</span>
                    <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-medium text-emerald-700">已开售</span>
                  </div>
                  <div className="flex items-center justify-between rounded-xl border border-slate-100 bg-white px-3 py-2">
                    <span className="truncate font-medium text-slate-700">Ozon 竞品水印批量改款</span>
                    <span className="rounded-full bg-blue-50 px-2 py-0.5 text-[10px] font-medium text-[#2563EB]">已合并</span>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div className="mt-14 grid grid-cols-2 gap-4 lg:grid-cols-4">
            {VALUE_METRICS.map((item) => (
              <div
                key={item.value}
                className="rounded-2xl border border-slate-200/70 bg-white p-5 shadow-[0_2px_12px_rgba(15,23,42,0.03)]"
              >
                <div className="text-xl font-bold text-[#2563EB]">{item.value}</div>
                <div className="mt-1.5 text-xs text-slate-600 leading-relaxed">{item.label}</div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 6 格全链路产品能力矩阵 */}
      <section id="capabilities" className="py-20 bg-white border-y border-slate-200/70">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="text-center max-w-2xl mx-auto">
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
              覆盖 OZON 卖家全生命周期的 6 大核心能力
            </h2>
            <p className="mt-3 text-sm sm:text-base text-slate-600">
              从选品采集、图片改款、多店发品到订单发货与利润复盘，一条龙打通无需拼凑多套工具。
            </p>
          </div>

          <div className="mt-12 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {CAPABILITIES.map((cap) => {
              const Icon = cap.icon;
              return (
                <div
                  key={cap.title}
                  className="rounded-2xl border border-slate-200/80 bg-[#F8FAFC]/60 p-6 transition-all hover:border-blue-200 hover:bg-white hover:shadow-[0_8px_24px_rgba(37,99,235,0.07)]"
                >
                  <span className={`inline-flex h-11 w-11 items-center justify-center rounded-xl ${cap.tone}`}>
                    <Icon className="h-5 w-5" />
                  </span>
                  <h3 className="mt-4 text-base font-semibold text-slate-900">{cap.title}</h3>
                  <p className="mt-2 text-sm text-slate-600 leading-relaxed">{cap.desc}</p>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* 痛点对比表 */}
      <section id="compare" className="py-20 bg-[#F5F7FB]">
        <div className="mx-auto max-w-5xl px-4 sm:px-6 lg:px-8">
          <div className="text-center max-w-2xl mx-auto">
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
              为什么越来越多 OZON 卖家换用松鼠跨境 ERP？
            </h2>
            <p className="mt-3 text-sm sm:text-base text-slate-600">
              深耕俄区平台细节，直击传统通用 ERP 在多变体、防雷同与跨币种算账上的高频痛点。
            </p>
          </div>

          <div className="mt-10 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-[0_4px_20px_rgba(15,23,42,0.04)]">
            <div className="grid grid-cols-12 border-b border-slate-200 bg-slate-50/90 px-5 py-3.5 text-xs font-semibold text-slate-700">
              <div className="col-span-3">核心维度</div>
              <div className="col-span-5 text-[#2563EB]">松鼠跨境 ERP</div>
              <div className="col-span-4 text-slate-500">传统通用工具</div>
            </div>
            <div className="divide-y divide-slate-100">
              {COMPARISON_ROWS.map((row) => (
                <div key={row.dim} className="grid grid-cols-12 items-start gap-3 px-5 py-4 text-sm">
                  <div className="col-span-12 sm:col-span-3 font-semibold text-slate-900">{row.dim}</div>
                  <div className="col-span-12 sm:col-span-5 flex items-start gap-2 text-slate-800">
                    <Check className="h-4 w-4 shrink-0 text-emerald-600 mt-0.5" />
                    <span>{row.ours}</span>
                  </div>
                  <div className="col-span-12 sm:col-span-4 flex items-start gap-2 text-slate-500">
                    <X className="h-4 w-4 shrink-0 text-rose-400 mt-0.5" />
                    <span>{row.other}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* 3 类卖家场景方案 */}
      <section id="scenarios" className="py-20 bg-white border-y border-slate-200/70">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="text-center max-w-2xl mx-auto">
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
              无论单人精铺还是多店团队，都能开箱提效
            </h2>
          </div>

          <div className="mt-12 grid grid-cols-1 gap-6 lg:grid-cols-3">
            {SCENARIOS.map((sc) => (
              <div
                key={sc.tag}
                className="flex flex-col rounded-2xl border border-slate-200 bg-[#F8FAFC]/50 p-6 shadow-xs"
              >
                <span className="inline-flex w-fit rounded-full bg-blue-50 px-3 py-1 text-xs font-semibold text-[#2563EB]">
                  {sc.tag}
                </span>
                <h3 className="mt-4 text-lg font-bold text-slate-900">{sc.title}</h3>
                <ul className="mt-4 space-y-2.5 text-sm text-slate-600 flex-1">
                  {sc.points.map((pt) => (
                    <li key={pt} className="flex items-start gap-2">
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-[#2563EB] mt-0.5" />
                      <span>{pt}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 套餐权益与免费试用 */}
      <section id="pricing" className="py-20 bg-[#F8FAFC] border-b border-slate-200/70">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="text-center max-w-2xl mx-auto">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-blue-200 bg-blue-50 px-3 py-1 text-xs font-semibold text-[#2563EB]">
              <Sparkles className="h-3.5 w-3.5" />
              {trial.enabled ? `新用户注册即送 ${trial.days} 天${trial.tierLabel}免费试用` : '透明按需订阅 · 随时升降档'}
            </span>
            <h2 className="mt-3 text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
              清晰透明的 ERP 功能与使用时长方案
            </h2>
            <p className="mt-2 text-sm text-slate-600">
              无需绑卡、无隐形扣费；支持月/季/年余额续费与兑换码激活，到期自动切回基础版且业务数据永久保留。
            </p>
          </div>

          <div className="mt-12 grid grid-cols-1 gap-6 lg:grid-cols-3">
            {publicPlans.plans.map((plan) => {
              const isHighlight = plan.tier === 'PRO';
              return (
                <div
                  key={plan.tier}
                  className={`flex flex-col justify-between rounded-2xl border p-6 shadow-xs transition-shadow hover:shadow-md ${
                    isHighlight
                      ? 'border-[#2563EB] bg-white ring-1 ring-blue-500/20'
                      : 'border-slate-200 bg-white'
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-lg font-bold text-slate-900">{plan.label}</h3>
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                          isHighlight
                            ? 'bg-blue-50 text-[#2563EB]'
                            : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        {plan.tier === trial.tier && trial.enabled ? `注册送 ${trial.days} 天` : plan.badge}
                      </span>
                    </div>

                    <div className="mt-4 flex items-baseline gap-1">
                      <span className="text-3xl font-bold tracking-tight text-slate-900 tabular-nums">
                        {plan.monthlyPriceCny > 0 ? `¥${plan.monthlyPriceCny}` : '免费'}
                      </span>
                      {plan.monthlyPriceCny > 0 && (
                        <span className="text-sm text-slate-500">/ 月</span>
                      )}
                    </div>

                    <div className="mt-3 flex flex-wrap gap-2 text-xs text-slate-600">
                      <span className="rounded-md bg-slate-100 px-2 py-1 font-medium">店铺上限 {plan.maxShops}</span>
                      <span className="rounded-md bg-slate-100 px-2 py-1 font-medium">子账号 {plan.maxSubAccounts}</span>
                    </div>

                    <ul className="mt-5 space-y-2 text-sm text-slate-600">
                      {plan.highlights.map((item) => (
                        <li key={item} className="flex items-start gap-2">
                          <Check className="h-4 w-4 shrink-0 text-emerald-600 mt-0.5" />
                          <span>{item}</span>
                        </li>
                      ))}
                    </ul>

                    {plan.features.length > 0 && (
                      <div className="mt-4 pt-4 border-t border-slate-100 flex flex-wrap gap-1.5">
                        {plan.features.map((fk) => (
                          <span
                            key={fk}
                            className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-600"
                          >
                            {featureLabelMap.get(fk) || fk}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  <a
                    href={hasSession ? `${appOrigin}/finance` : registerHref}
                    className={`mt-6 inline-flex items-center justify-center gap-1.5 rounded-xl px-4 py-2.5 text-sm font-semibold transition-colors ${
                      isHighlight
                        ? 'bg-[#2563EB] text-white hover:bg-blue-700 shadow-sm shadow-blue-600/20'
                        : 'border border-slate-200 bg-white text-slate-800 hover:bg-slate-50'
                    }`}
                  >
                    {hasSession
                      ? (plan.tier === 'FREE' ? '查看当前权益' : '前往开通 / 续费')
                      : (plan.tier === trial.tier && trial.enabled ? `免费注册试用 ${trial.days} 天` : '立即注册体验')}
                    <ArrowRight className="h-4 w-4" />
                  </a>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* 常见问题 FAQ */}
      <section id="faq" className="py-20 bg-[#F5F7FB]">
        <div className="mx-auto max-w-3xl px-4 sm:px-6 lg:px-8">
          <div className="text-center">
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">常见问题 FAQ</h2>
            <p className="mt-2 text-sm text-slate-600">新卖家接入前最关心的 4 个问题</p>
          </div>

          <div className="mt-10 space-y-3">
            {FAQS.map((item) => (
              <details
                key={item.q}
                className="group rounded-2xl border border-slate-200 bg-white px-5 py-4 shadow-xs"
              >
                <summary className="flex cursor-pointer list-none items-center justify-between gap-3 text-sm font-semibold text-slate-900">
                  <span>{item.q}</span>
                  <ChevronDown className="h-4 w-4 shrink-0 text-slate-400 transition-transform group-open:rotate-180" />
                </summary>
                <p className="mt-3 text-sm text-slate-600 leading-relaxed">{item.a}</p>
              </details>
            ))}
          </div>
        </div>
      </section>

      {/* 底部行动号召 */}
      <section className="py-16 bg-white border-t border-slate-200/70">
        <div className="mx-auto max-w-5xl px-4 sm:px-6 lg:px-8">
          <div className="rounded-3xl bg-gradient-to-r from-[#2563EB] to-blue-700 px-6 py-12 text-center text-white shadow-xl shadow-blue-600/20 sm:px-12">
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight">
              准备好把 OZON 运营效率提升一个量级了吗？
            </h2>
            <p className="mt-3 text-sm sm:text-base text-blue-100 max-w-xl mx-auto">
              注册即享完整多店采集、水印改款、打包发货与利润分析工作台，5 分钟完成首店绑定。
            </p>
            <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
              <a
                href={registerHref}
                className="inline-flex items-center gap-2 rounded-xl bg-white px-6 py-3 text-sm font-semibold text-[#2563EB] shadow-sm hover:bg-blue-50 transition-colors"
              >
                免费注册体验
                <ArrowRight className="h-4 w-4" />
              </a>
              <a
                href={downloadHref}
                className="inline-flex items-center gap-2 rounded-xl border border-white/30 bg-white/10 px-6 py-3 text-sm font-semibold text-white hover:bg-white/20 transition-colors"
              >
                <Download className="h-4 w-4" />
                下载浏览器扩展
              </a>
            </div>
          </div>
        </div>
      </section>

      {/* 正式页脚 */}
      <footer className="border-t border-slate-200 bg-[#F8FAFC] py-10 text-xs text-slate-500">
        <div className="mx-auto flex max-w-7xl flex-col gap-4 px-4 sm:flex-row sm:items-center sm:justify-between sm:px-6 lg:px-8">
          <div className="flex items-center gap-2.5">
            <BrandMark size={26} />
            <span className="font-semibold text-slate-700">松鼠跨境 ERP</span>
            <span>· 专注 OZON 跨境卖家的一站式智能运营平台 · 厦门常青藤上云</span>
          </div>
          <div className="flex flex-wrap items-center gap-5">
            <a href={loginHref} className="hover:text-slate-800">登录工作台</a>
            <a href={downloadHref} className="hover:text-slate-800">扩展下载</a>
            <a href={termsHref} className="hover:text-slate-800">服务条款</a>
            <a href={privacyHref} className="hover:text-slate-800">隐私政策</a>
          </div>
        </div>
      </footer>
    </div>
  );
}
