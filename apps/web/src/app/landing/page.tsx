'use client';

import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { deploymentOrigin, resolvePublicAppHostname } from '@/lib/deployment-hosts';
import {
  ArrowRight,
  BarChart3,
  CheckCircle2,
  Cloud,
  Cpu,
  Database,
  Download,
  Globe,
  Lock,
  Server,
  Shield,
  ShoppingCart,
  Sparkles,
  Store,
  Upload,
  Zap,
} from 'lucide-react';

const appHostname = resolvePublicAppHostname(process.env.NEXT_PUBLIC_RUNTIME_MODE);
const appOrigin = deploymentOrigin(appHostname);
const loginHref = `${appOrigin}/login`;
const registerHref = `${appOrigin}/register`;
const downloadHref = appOrigin ? `${appOrigin}/download` : '/download';
const termsHref = `${appOrigin}/terms`;
const privacyHref = `${appOrigin}/privacy`;

export default function LandingPage() {
  return (
    <div className="min-h-screen bg-[#060913] text-slate-100 selection:bg-sky-400/30 selection:text-white">
      {/* Frosted Dark-Glass Flagship Navbar */}
      <header className="sticky top-0 z-50 border-b border-white/[0.08] bg-[#060913]/80 backdrop-blur-xl">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3.5 sm:px-6">
          <Link href="/" className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-sky-400 to-blue-600 shadow-[0_0_20px_rgba(56,189,248,0.35)]">
              <span className="text-sm font-bold tracking-tight text-white">SS</span>
            </div>
            <div className="leading-tight">
              <div className="text-sm font-semibold tracking-tight text-white">松鼠跨境 ERP</div>
              <div className="text-[10px] tracking-wider text-slate-400 uppercase">SS ERP Cloud Platform</div>
            </div>
          </Link>

          <nav className="hidden items-center gap-7 text-xs font-medium text-slate-300 md:flex">
            <a href="#pillars" className="transition-colors hover:text-white">核心链路</a>
            <a href="#bento" className="transition-colors hover:text-white">技术架构</a>
            <a href="#deploy" className="transition-colors hover:text-white">部署方案</a>
            <Link href={downloadHref} className="transition-colors hover:text-white">扩展下载</Link>
          </nav>

          <div className="flex items-center gap-2.5">
            <Link href={loginHref}>
              <Button variant="ghost" size="sm" className="text-xs text-slate-200 hover:bg-white/10 hover:text-white">
                登录工作台
              </Button>
            </Link>
            <Link href={registerHref}>
              <Button
                size="sm"
                className="h-8 rounded-lg bg-white px-4 text-xs font-semibold text-[#060913] shadow-[0_0_24px_rgba(255,255,255,0.2)] hover:bg-slate-100"
              >
                免费试用
              </Button>
            </Link>
          </div>
        </div>
      </header>

      {/* Deep-Space Obsidian Futuristic Hero */}
      <section className="relative overflow-hidden border-b border-white/[0.07]">
        {/* Architectural 1px grid + ambient radial aurora */}
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 opacity-40"
          style={{
            backgroundImage:
              'linear-gradient(to right, rgba(148,163,184,0.09) 1px, transparent 1px), linear-gradient(to bottom, rgba(148,163,184,0.09) 1px, transparent 1px)',
            backgroundSize: '48px 48px',
            maskImage: 'radial-gradient(ellipse 75% 65% at 50% 15%, black 35%, transparent 100%)',
          }}
        />
        <div
          aria-hidden
          className="pointer-events-none absolute -top-28 left-1/2 h-[420px] w-[780px] -translate-x-1/2 rounded-full bg-gradient-to-r from-sky-500/20 via-blue-600/20 to-cyan-400/15 blur-[110px]"
        />

        <div className="relative mx-auto max-w-6xl px-4 pb-20 pt-16 sm:px-6 lg:pb-24 lg:pt-22">
          <div className="mx-auto max-w-3xl text-center">
            <div className="mb-6 inline-flex items-center gap-2 rounded-full border border-sky-400/25 bg-sky-400/[0.08] px-3.5 py-1 text-xs font-medium text-sky-200 backdrop-blur">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 shadow-[0_0_8px_#34d399]" />
              <span>v1.0.500 现已发布 · CN / COM 全球双节点实时运行</span>
            </div>

            <h1 className="bg-gradient-to-b from-white via-white to-slate-400 bg-clip-text text-4xl font-bold tracking-tight text-transparent sm:text-5xl lg:text-[60px] lg:leading-[1.1]">
              面向 OZON 多店卖家的<br />
              新一代跨境智能 ERP
            </h1>

            <p className="mx-auto mt-6 max-w-2xl text-sm leading-relaxed text-slate-300 sm:text-base">
              打通浏览器扩展直连采集、Canvas 防雷同水印刊登、多店订单合并打单与跨币种利润精算。
              以企业级稳定性与毫秒级响应，替代繁琐的手工表格与低效切换。
            </p>

            <div className="mt-8 flex flex-wrap items-center justify-center gap-3.5">
              <Link href={registerHref}>
                <Button
                  size="lg"
                  className="h-11 rounded-lg bg-gradient-to-r from-sky-400 to-blue-600 px-7 text-sm font-semibold text-white shadow-[0_0_32px_rgba(56,189,248,0.35)] hover:opacity-95"
                >
                  立即开启试用
                  <ArrowRight className="ml-1.5 h-4 w-4" />
                </Button>
              </Link>
              <Link href={loginHref}>
                <Button
                  size="lg"
                  variant="outline"
                  className="h-11 rounded-lg border-white/15 bg-white/[0.04] px-7 text-sm font-medium text-white hover:bg-white/10 hover:text-white"
                >
                  进入运营工作台
                </Button>
              </Link>
              <Link href={downloadHref}>
                <Button
                  size="lg"
                  variant="ghost"
                  className="h-11 rounded-lg px-5 text-sm text-slate-300 hover:bg-white/[0.06] hover:text-white gap-2"
                >
                  <Download className="h-4 w-4 text-sky-400" />
                  下载 Chrome 扩展
                </Button>
              </Link>
            </div>

            {/* Enterprise Telemetry Metrics Bar */}
            <div className="mx-auto mt-12 grid max-w-3xl grid-cols-2 gap-3 sm:grid-cols-4">
              <HeroStat value="4 平台" label="1688 / 淘宝 / 拼多多 / Ozon" />
              <HeroStat value="3 通道" label="精铺直连 · 批量改款 · 货盘" />
              <HeroStat value="12 个月" label="RUB / CNY 跨币种利润精算" />
              <HeroStat value="Ed25519" label="扩展包离线签名零信任分发" />
            </div>
          </div>

          {/* Glowing Glass Flagship Product Stage */}
          <div className="mx-auto mt-14 max-w-5xl">
            <FlagshipCockpitStage />
          </div>
        </div>
      </section>

      {/* Three Core Workflow Pillars */}
      <section id="pillars" className="relative border-b border-white/[0.07] bg-[#080C18] py-20">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <div className="mx-auto mb-12 max-w-2xl text-center">
            <div className="text-xs font-semibold uppercase tracking-[0.2em] text-sky-400">Core Engine</div>
            <h2 className="mt-2 text-2xl font-bold tracking-tight text-white sm:text-3xl">
              围绕真实跨境业务构建的三条高并发主链路
            </h2>
            <p className="mt-2.5 text-sm text-slate-400">
              从货源发现到财务月结，所有核心环节原生打通、零割裂跳转
            </p>
          </div>

          <div className="grid gap-5 md:grid-cols-3">
            <PillarCard
              step="01"
              icon={Upload}
              title="精铺直连与批量采集"
              desc="1688 / 淘宝 / 拼多多商品页悬浮精铺直连 Ozon；或在 ERP 批量粘贴竞品 SKU，后台静默开页采集、自动轮换首图与防雷同水印后一键上架。"
            />
            <PillarCard
              step="02"
              icon={ShoppingCart}
              title="多店订单与合并打单"
              desc="多店订单实时同步与超期发货预警，一键批量备货、跨店合并导出 PDF 面单、国内快递单号回推与中转仓扫码出库闭环。"
            />
            <PillarCard
              step="03"
              icon={BarChart3}
              title="跨币种利润与月报核算"
              desc="自动识别 RUB / CNY 订单结算币种与实时汇率估算毛利，并支持拉取 Ozon 官方财务流水一键批量精算佣金、广告、物流与净利。"
            />
          </div>
        </div>
      </section>

      {/* Asymmetric Bento Grid Architecture Showcase */}
      <section id="bento" className="relative border-b border-white/[0.07] bg-[#060913] py-20">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <div className="mb-12 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
            <div>
              <div className="text-xs font-semibold uppercase tracking-[0.2em] text-sky-400">System Architecture</div>
              <h2 className="mt-2 text-2xl font-bold tracking-tight text-white sm:text-3xl">
                专为多店店群打造的工程级能力矩阵
              </h2>
            </div>
            <p className="max-w-md text-xs leading-relaxed text-slate-400">
              拒绝玩具式脚本拼凑：每个模块均通过契约校验、同域统一鉴权与生产级容灾验证。
            </p>
          </div>

          <div className="grid gap-5 lg:grid-cols-12">
            {/* Bento 1 (7 cols): Anti-dup & Multi-shop distribution visual */}
            <div className="lg:col-span-7 rounded-2xl border border-white/10 bg-gradient-to-b from-white/[0.05] to-white/[0.02] p-6 backdrop-blur">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-sky-400/25 bg-sky-400/10 px-2.5 py-0.5 text-[11px] font-medium text-sky-300">
                  <Sparkles className="h-3 w-3" /> 店群防撞款引擎
                </span>
                <span className="font-mono text-[11px] text-slate-500">ANTI-DUP PIPELINE</span>
              </div>
              <h3 className="mt-4 text-lg font-semibold text-white">Canvas 防雷同处理 + 按店轮换首图 + 富文本品牌清洗</h3>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
                针对 Ozon 深度视觉检测自动完成首图轮换、专属店铺角落水印与源品牌词剥离，大幅降低多店同款撞款率。
              </p>
              <div className="mt-5 grid grid-cols-3 gap-2.5">
                {[
                  { tag: 'STEP 1', title: '分店首图轮换', meta: 'Shop A #1 · Shop B #2' },
                  { tag: 'STEP 2', title: 'Canvas 专属水印', meta: '1008×1344 独立指纹' },
                  { tag: 'STEP 3', title: '富文本去品牌词', meta: '自动保留图文结构' },
                ].map((node) => (
                  <div key={node.tag} className="rounded-xl border border-white/[0.08] bg-[#0B1020] p-3">
                    <div className="font-mono text-[10px] text-sky-400">{node.tag}</div>
                    <div className="mt-1 text-xs font-semibold text-white">{node.title}</div>
                    <div className="mt-0.5 text-[11px] text-slate-400">{node.meta}</div>
                  </div>
                ))}
              </div>
            </div>

            {/* Bento 2 (5 cols): Silent Extension Pairing */}
            <div className="lg:col-span-5 rounded-2xl border border-white/10 bg-gradient-to-b from-white/[0.05] to-white/[0.02] p-6 backdrop-blur">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/25 bg-emerald-400/10 px-2.5 py-0.5 text-[11px] font-medium text-emerald-300">
                  <Zap className="h-3 w-3" /> 静默自动配对
                </span>
                <span className="font-mono text-[11px] text-slate-500">MV3 EXTENSION</span>
              </div>
              <h3 className="mt-4 text-lg font-semibold text-white">Chrome 扩展无感协同</h3>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
                登录 ERP 自动完成设备级安全配对与版本比对；批量采集时后台静默开页并实时回传逐条进度条。
              </p>
              <div className="mt-5 space-y-2">
                {[
                  ['设备安全态', '已自动连接 · 零手工 Token', 'text-emerald-400'],
                  ['版本校验', 'Ed25519 签名 · 自动提醒新版', 'text-sky-300'],
                  ['后台采集', '自动创建并清理非激活 Ozon 页', 'text-slate-200'],
                ].map((row) => (
                  <div key={row[0]} className="flex items-center justify-between rounded-lg border border-white/[0.07] bg-[#0B1020] px-3 py-2 text-xs">
                    <span className="text-slate-400">{row[0]}</span>
                    <span className={`font-medium ${row[2]}`}>{row[1]}</span>
                  </div>
                ))}
              </div>
            </div>

            {/* Bento 3 (5 cols): Shop Health & Unified Auth */}
            <div className="lg:col-span-5 rounded-2xl border border-white/10 bg-gradient-to-b from-white/[0.05] to-white/[0.02] p-6 backdrop-blur">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-cyan-400/25 bg-cyan-400/10 px-2.5 py-0.5 text-[11px] font-medium text-cyan-300">
                  <Store className="h-3 w-3" /> 多店凭据体检
                </span>
                <span className="font-mono text-[11px] text-slate-500">HEALTH MONITOR</span>
              </div>
              <h3 className="mt-4 text-lg font-semibold text-white">一键全店 API 体检与同域鉴权</h3>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
                401/403 失效密钥即时首页标红预警；普通运营与系统管理同域无缝切换，彻底告别跨子域重复跳登。
              </p>
              <div className="mt-5 grid grid-cols-2 gap-2.5">
                <div className="rounded-xl border border-emerald-400/20 bg-emerald-400/[0.06] p-3">
                  <div className="text-[11px] text-emerald-300">活跃授权店铺</div>
                  <div className="mt-1 text-lg font-bold tabular-nums text-white">实时检测</div>
                </div>
                <div className="rounded-xl border border-white/10 bg-[#0B1020] p-3">
                  <div className="text-[11px] text-slate-400">角色权限边界</div>
                  <div className="mt-1 text-lg font-bold text-white">RBAC 隔离</div>
                </div>
              </div>
            </div>

            {/* Bento 4 (7 cols): Cross-currency Finance & 12-month analytics */}
            <div className="lg:col-span-7 rounded-2xl border border-white/10 bg-gradient-to-b from-white/[0.05] to-white/[0.02] p-6 backdrop-blur">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-blue-400/25 bg-blue-400/10 px-2.5 py-0.5 text-[11px] font-medium text-blue-300">
                  <BarChart3 className="h-3 w-3" /> 财务精算引擎
                </span>
                <span className="font-mono text-[11px] text-slate-500">MULTI-CURRENCY P&L</span>
              </div>
              <h3 className="mt-4 text-lg font-semibold text-white">12 个月经营趋势 + RUB / CNY 自动折算 + 一键批量财务精算</h3>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
                精确区分订单原币种与人民币采购成本，实时给出预估毛利；同步 Ozon 官方财务账单后可一键核算 12 个月真实净利并安全导出 CSV。
              </p>
              <div className="mt-5 grid grid-cols-3 gap-2.5">
                <div className="rounded-xl border border-white/[0.08] bg-[#0B1020] p-3">
                  <div className="text-[11px] text-slate-400">有效 GMV 折算</div>
                  <div className="mt-1 font-mono text-sm font-semibold text-white">RUB → CNY</div>
                </div>
                <div className="rounded-xl border border-white/[0.08] bg-[#0B1020] p-3">
                  <div className="text-[11px] text-slate-400">采购成本来源</div>
                  <div className="mt-1 font-mono text-sm font-semibold text-white">订单实价优先</div>
                </div>
                <div className="rounded-xl border border-white/[0.08] bg-[#0B1020] p-3">
                  <div className="text-[11px] text-slate-400">财务快照重算</div>
                  <div className="mt-1 font-mono text-sm font-semibold text-sky-300">一键全月批量</div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Deployment Options */}
      <section id="deploy" className="border-b border-white/[0.07] bg-[#080C18] py-20">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <div className="mb-12 text-center">
            <div className="text-xs font-semibold uppercase tracking-[0.2em] text-sky-400">Deployment</div>
            <h2 className="mt-2 text-2xl font-bold tracking-tight text-white sm:text-3xl">云端双节点或本地私有化部署</h2>
            <p className="mt-2 text-sm text-slate-400">满足从个体铺货卖家到专业跨境团队的不同合规与成本需求</p>
          </div>

          <div className="mx-auto grid max-w-4xl gap-6 md:grid-cols-2">
            <DeploymentCard
              icon={Cloud}
              badge="推荐 · 开箱即用"
              title="云端 SaaS 双节点"
              features={[
                '中国大陆（ss-erp.cn）与国际（ss-erp.com）独立双节点加速',
                '自动对象存储托管（R2 / 阿里云 OSS）与每日恢复演练备份',
                '扩展包 Ed25519 签名发布与自动版本升级提醒',
                '零运维负担，团队成员注册即协同',
              ]}
              cta="立即申请试用"
              ctaHref={registerHref}
              primary
            />
            <DeploymentCard
              icon={Server}
              badge="隐私与内网优先"
              title="本地离线私有版"
              features={[
                '全部商品、订单与店铺凭据保留在本地电脑或内网服务器',
                '无需第三方短信网关或云端验证依赖',
                '配套独立 Local 扩展包一键连接本地 ERP 服务',
                '适合高敏感数据与自主托管团队',
              ]}
              cta="查看扩展与本地下载"
              ctaHref={downloadHref}
            />
          </div>

          <div className="mx-auto mt-10 grid max-w-5xl gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
            <TrustPill icon={Globe} label="CN / COM 双站独立部署" />
            <TrustPill icon={Shield} label="TLS 全链路与 RBAC 鉴权" />
            <TrustPill icon={Database} label="PostgreSQL 每日恢复演练" />
            <TrustPill icon={Lock} label="API 密钥加密落库不回显" />
          </div>
        </div>
      </section>

      {/* Formal Enterprise Footer */}
      <footer className="bg-[#05070F] py-12">
        <div className="mx-auto flex max-w-6xl flex-col items-start justify-between gap-8 px-4 sm:px-6 md:flex-row md:items-center">
          <div className="space-y-2">
            <div className="flex items-center gap-2.5">
              <div className="flex h-7 w-7 items-center justify-center rounded-md bg-gradient-to-br from-sky-400 to-blue-600">
                <span className="text-xs font-bold text-white">SS</span>
              </div>
              <span className="text-sm font-semibold text-white">松鼠跨境 ERP · SS ERP</span>
            </div>
            <p className="text-xs text-slate-500">
              专注 OZON 跨境多店运营、商品精铺刊登、订单履约与财务精算的一体化工作台。
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-6 text-xs text-slate-400">
            <Link href={loginHref} className="hover:text-white transition-colors">登录工作台</Link>
            <Link href={registerHref} className="hover:text-white transition-colors">注册账号</Link>
            <Link href={downloadHref} className="hover:text-white transition-colors">扩展下载</Link>
            <Link href={termsHref} className="hover:text-white transition-colors">用户协议</Link>
            <Link href={privacyHref} className="hover:text-white transition-colors">隐私政策</Link>
          </div>
        </div>
      </footer>
    </div>
  );
}

function HeroStat({ value, label }: { value: string; label: string }) {
  return (
    <div className="rounded-xl border border-white/[0.08] bg-white/[0.03] px-3.5 py-3 text-left backdrop-blur">
      <div className="text-base font-bold tracking-tight text-white">{value}</div>
      <div className="mt-0.5 text-[11px] text-slate-400">{label}</div>
    </div>
  );
}

function FlagshipCockpitStage() {
  return (
    <div className="relative rounded-2xl p-[1px] bg-gradient-to-b from-sky-400/40 via-white/15 to-white/[0.05] shadow-[0_30px_100px_-20px_rgba(14,165,233,0.28)]">
      <div className="overflow-hidden rounded-[15px] bg-[#0B1020]">
        {/* Window Topbar */}
        <div className="flex items-center justify-between border-b border-white/[0.08] bg-white/[0.02] px-4 py-2.5">
          <div className="flex items-center gap-2">
            <span className="h-2.5 w-2.5 rounded-full bg-rose-400/80" />
            <span className="h-2.5 w-2.5 rounded-full bg-amber-400/80" />
            <span className="h-2.5 w-2.5 rounded-full bg-emerald-400/80" />
            <span className="ml-2 font-mono text-[11px] text-slate-400">app.ss-erp.com · OZON 运营驾驶舱</span>
          </div>
          <div className="hidden items-center gap-2 text-[11px] sm:flex">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/25 bg-emerald-400/10 px-2.5 py-0.5 text-emerald-300">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
              Chrome 扩展已自动连接
            </span>
            <span className="rounded-full border border-white/10 bg-white/[0.04] px-2.5 py-0.5 font-mono text-slate-300">
              API 99.9%
            </span>
          </div>
        </div>

        {/* Cockpit Interior */}
        <div className="grid lg:grid-cols-[190px_1fr]">
          <aside className="hidden border-r border-white/[0.07] bg-[#080C18] p-3.5 lg:block">
            <div className="mb-2 px-2 text-[10px] font-medium uppercase tracking-wider text-slate-500">商品与刊登</div>
            {['工作台', '采集与上架', '在售商品', '上架日志'].map((item, idx) => (
              <div
                key={item}
                className={`mb-1 rounded-md px-2.5 py-1.5 text-xs ${
                  idx === 0
                    ? 'bg-sky-400/15 font-semibold text-sky-300'
                    : 'text-slate-400'
                }`}
              >
                {item}
              </div>
            ))}
            <div className="mb-2 mt-4 px-2 text-[10px] font-medium uppercase tracking-wider text-slate-500">订单与经营</div>
            {['订单管理', '店铺管理', '财务管理'].map((item) => (
              <div key={item} className="mb-1 rounded-md px-2.5 py-1.5 text-xs text-slate-400">
                {item}
              </div>
            ))}
          </aside>

          <div className="space-y-4 p-4 sm:p-6">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <StageKpi label="授权店铺" value="9" delta="全检正常" positive />
              <StageKpi label="在售商品" value="10,155" delta="+128 今日" positive />
              <StageKpi label="待发货订单" value="46" delta="合并打单就绪" />
              <StageKpi label="本月预估毛利" value="¥48,920" delta="RUB 自动折算" positive />
            </div>

            <div className="grid gap-4 md:grid-cols-[1.25fr_1fr]">
              {/* Live SVG Glowing Area Chart */}
              <div className="rounded-xl border border-white/[0.08] bg-[#080C18] p-4">
                <div className="mb-3 flex items-center justify-between text-xs">
                  <span className="font-semibold text-white">近 14 天多店订单趋势</span>
                  <span className="font-mono text-[11px] text-sky-300">+24.6% WoW</span>
                </div>
                <svg viewBox="0 0 360 110" className="h-28 w-full" role="img" aria-label="订单趋势示意图">
                  <defs>
                    <linearGradient id="ssHeroArea" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#38bdf8" stopOpacity="0.38" />
                      <stop offset="100%" stopColor="#38bdf8" stopOpacity="0" />
                    </linearGradient>
                  </defs>
                  <path
                    d="M0 84 C36 78, 56 62, 92 66 C128 70, 148 34, 184 38 C220 42, 244 52, 278 28 C310 12, 336 22, 360 14 L360 110 L0 110 Z"
                    fill="url(#ssHeroArea)"
                  />
                  <path
                    d="M0 84 C36 78, 56 62, 92 66 C128 70, 148 34, 184 38 C220 42, 244 52, 278 28 C310 12, 336 22, 360 14"
                    fill="none"
                    stroke="#38bdf8"
                    strokeWidth="2.2"
                  />
                </svg>
              </div>

              {/* 3-Channel Live Feed */}
              <div className="rounded-xl border border-white/[0.08] bg-[#080C18] p-4">
                <div className="mb-3 flex items-center justify-between text-xs">
                  <span className="font-semibold text-white">三通道实时刊登流</span>
                  <Cpu className="h-3.5 w-3.5 text-sky-400" />
                </div>
                <div className="space-y-2.5">
                  {[
                    ['精铺直连', '冬季保暖防风手套 · 4 货号', '已上架'],
                    ['批量采集', 'SKU 改款打水印 · 12 件', '成功'],
                    ['货盘铺货', '官方精选收纳盒 · 双店轮换', '已开售'],
                  ].map((item) => (
                    <div key={item[1]} className="flex items-center justify-between gap-2 text-xs">
                      <div className="flex min-w-0 items-center gap-1.5">
                        <span className="rounded bg-white/[0.07] px-1.5 py-0.5 text-[10px] text-slate-300 shrink-0">
                          {item[0]}
                        </span>
                        <span className="truncate text-slate-200">{item[1]}</span>
                      </div>
                      <span className="rounded-full border border-emerald-400/30 bg-emerald-400/10 px-2 py-0.5 text-[10px] text-emerald-300 shrink-0">
                        {item[2]}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function StageKpi({ label, value, delta, positive }: { label: string; value: string; delta: string; positive?: boolean }) {
  return (
    <div className="rounded-xl border border-white/[0.08] bg-[#080C18] p-3">
      <div className="text-[11px] text-slate-400">{label}</div>
      <div className="mt-1 text-lg font-bold tracking-tight tabular-nums text-white">{value}</div>
      <div className={`mt-0.5 text-[10px] ${positive ? 'text-emerald-400' : 'text-sky-300'}`}>{delta}</div>
    </div>
  );
}

function PillarCard({
  step,
  icon: Icon,
  title,
  desc,
}: {
  step: string;
  icon: React.ElementType;
  title: string;
  desc: string;
}) {
  return (
    <div className="group rounded-2xl border border-white/[0.08] bg-white/[0.03] p-6 transition-colors hover:border-sky-400/35 hover:bg-white/[0.05]">
      <div className="mb-4 flex items-center justify-between">
        <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-sky-400/20 bg-sky-400/10 text-sky-300">
          <Icon className="h-5 w-5" />
        </div>
        <span className="font-mono text-xs text-slate-500">{step}</span>
      </div>
      <h3 className="text-base font-semibold text-white">{title}</h3>
      <p className="mt-2 text-xs leading-relaxed text-slate-400">{desc}</p>
    </div>
  );
}

function DeploymentCard({
  icon: Icon,
  badge,
  title,
  features,
  cta,
  ctaHref,
  primary = false,
}: {
  icon: React.ElementType;
  badge: string;
  title: string;
  features: string[];
  cta: string;
  ctaHref: string;
  primary?: boolean;
}) {
  return (
    <div
      className={`flex flex-col justify-between rounded-2xl border p-7 ${
        primary
          ? 'border-sky-400/35 bg-gradient-to-b from-sky-500/[0.09] to-white/[0.02]'
          : 'border-white/10 bg-white/[0.03]'
      }`}
    >
      <div>
        <div className="flex items-center justify-between">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/10 bg-white/[0.06] text-sky-300">
            <Icon className="h-5 w-5" />
          </div>
          <span className="rounded-full border border-white/10 bg-white/[0.05] px-2.5 py-0.5 text-[11px] text-slate-300">
            {badge}
          </span>
        </div>
        <h3 className="mt-4 text-xl font-bold text-white">{title}</h3>
        <ul className="mt-5 space-y-3">
          {features.map((item) => (
            <li key={item} className="flex items-start gap-2.5 text-xs leading-relaxed text-slate-300">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-sky-400" />
              <span>{item}</span>
            </li>
          ))}
        </ul>
      </div>
      <Link href={ctaHref} className="mt-7 block">
        <Button
          size="lg"
          variant={primary ? 'default' : 'outline'}
          className={
            primary
              ? 'w-full bg-white text-[#060913] font-semibold hover:bg-slate-100'
              : 'w-full border-white/15 bg-transparent text-white hover:bg-white/10'
          }
        >
          {cta}
        </Button>
      </Link>
    </div>
  );
}

function TrustPill({ icon: Icon, label }: { icon: React.ElementType; label: string }) {
  return (
    <div className="flex items-center gap-2.5 rounded-xl border border-white/[0.08] bg-[#0B1020] px-4 py-3 text-xs font-medium text-slate-200">
      <Icon className="h-4 w-4 shrink-0 text-sky-400" />
      <span>{label}</span>
    </div>
  );
}
