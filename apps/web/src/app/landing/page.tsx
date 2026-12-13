'use client';

import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { AccentThemeSwitcher } from '@/components/layout/accent-theme-switcher';
import { deploymentOrigin, resolvePublicAppHostname } from '@/lib/deployment-hosts';
import {
  Store,
  ShoppingCart,
  Truck,
  BarChart3,
  Image as ImageIcon,
  Shield,
  Package,
  Users,
  Database,
  CheckCircle2,
  ArrowRight,
  Download,
  Link2,
  Monitor,
  Cloud,
  Server,
  Upload,
} from 'lucide-react';

const appHostname = resolvePublicAppHostname(process.env.NEXT_PUBLIC_RUNTIME_MODE);
const appOrigin = deploymentOrigin(appHostname);
const loginHref = `${appOrigin}/login`;
const registerHref = `${appOrigin}/register`;
const downloadHref = appOrigin ? `${appOrigin}/download` : '/download';

export default function LandingPage() {
  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="sticky top-0 z-50 border-b border-border bg-card/95 backdrop-blur supports-[backdrop-filter]:bg-card/80">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3.5 sm:px-6">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary shadow-sm">
              <span className="text-sm font-bold text-primary-foreground">SS</span>
            </div>
            <div className="leading-tight">
              <div className="text-sm font-semibold tracking-tight">松鼠跨境 ERP</div>
              <div className="text-[10px] text-muted-foreground">OZON 运营与多店工作台</div>
            </div>
          </div>
          <div className="flex items-center gap-2.5">
            <AccentThemeSwitcher />
            <Link href={downloadHref}><Button variant="ghost" size="sm">扩展下载</Button></Link>
            <Link href={loginHref}><Button variant="ghost" size="sm">登录系统</Button></Link>
            <Link href={registerHref}><Button size="sm">申请试用</Button></Link>
          </div>
        </div>
      </header>

      <section className="border-b border-border/60 bg-gradient-to-b from-card via-background to-background">
        <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6 lg:py-22">
          <div className="mx-auto max-w-3xl space-y-5 text-center">
            <div className="inline-flex items-center gap-2 rounded-full border border-border bg-card px-3 py-1 text-xs font-medium text-muted-foreground shadow-sm">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
              专为 OZON 多店卖家打造的一站式运营工作台
            </div>
            <h1 className="text-4xl font-bold tracking-tight sm:text-5xl lg:text-[54px] lg:leading-[1.12]">
              从采集刊登到利润核算<br />
              <span className="text-primary">一整套高效率跨境 ERP</span>
            </h1>
            <p className="mx-auto max-w-2xl text-base text-muted-foreground sm:text-lg">
              精铺直连上架、SKU 批量改款打水印、多店订单合并打单与跨币种利润月报，
              全部收进同一个清爽、顺手的工作台。
            </p>
            <div className="flex flex-wrap items-center justify-center gap-3 pt-4">
              <Link href={registerHref}><Button size="lg" className="h-11 px-7">立即试用</Button></Link>
              <Link href={loginHref}><Button size="lg" variant="outline" className="h-11 px-7">登录工作台</Button></Link>
              <Link href={downloadHref}>
                <Button size="lg" variant="ghost" className="h-11 px-6 gap-2">
                  <Download className="h-4 w-4" />
                  下载 Chrome 扩展
                </Button>
              </Link>
            </div>
          </div>

          <div className="mx-auto mt-14 max-w-5xl">
            <DashboardPreview />
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-4 py-16 sm:px-6">
        <div className="mb-10 text-center">
          <h2 className="text-2xl font-bold tracking-tight sm:text-3xl">围绕真实卖家的三条主链路</h2>
          <p className="mt-2 text-sm text-muted-foreground">减少重复点击，把每天的高频动作压缩到几分钟</p>
        </div>
        <div className="grid gap-5 md:grid-cols-3">
          <PillarCard
            step="01"
            icon={Upload}
            title="精铺直连与批量采集"
            desc="在 1688 / 淘宝 / 拼多多商品页一键精铺直连 Ozon；或在 ERP 批量粘贴竞品 SKU 静默后台采集、改款换图、加店铺水印后跟卖或复制上架。"
          />
          <PillarCard
            step="02"
            icon={ShoppingCart}
            title="多店订单与合并打单"
            desc="多店订单自动拉取、超期预警提醒、跨店合并导出 PDF 面单、国内快递轨迹回推与中转仓扫码出库一体化协同。"
          />
          <PillarCard
            step="03"
            icon={BarChart3}
            title="跨币种利润与月报核算"
            desc="自动区分 RUB / CNY 结算币种实时估算毛利，并支持拉取 Ozon 官方财务流水一键核算佣金、广告、物流与真实净利。"
          />
        </div>
      </section>

      <section className="border-t border-border/60 bg-card/60">
        <div className="mx-auto grid max-w-6xl gap-10 px-4 py-16 sm:px-6 lg:grid-cols-[0.9fr_1.1fr] lg:items-center">
          <div>
            <h2 className="mb-3 text-2xl font-bold tracking-tight sm:text-3xl">浏览器扩展 + ERP 静默自动配对</h2>
            <p className="text-sm leading-relaxed text-muted-foreground">
              登录 ERP 后自动与当前 Chrome 扩展完成安全设备配对，无需反复手工复制 Token。
              扩展负责在商品页采集与防雷同图片处理，ERP 负责多店授权、日志追溯与团队协同。
            </p>
            <div className="mt-6 flex flex-wrap gap-3">
              <Link href={downloadHref}>
                <Button className="gap-2">
                  <Download className="h-4 w-4" />
                  获取最新扩展
                </Button>
              </Link>
              <Link href={loginHref}>
                <Button variant="outline" className="gap-2">
                  登录体验
                  <ArrowRight className="h-4 w-4" />
                </Button>
              </Link>
            </div>
          </div>
          <div className="grid gap-4 md:grid-cols-3">
            <FlowStep icon={Monitor} title="安装扩展" desc="解压加载云端扩展包，自动识别 1688 / 淘宝 / 拼多多 / Ozon 页面。" />
            <FlowStep icon={Link2} title="登录即连" desc="打开 ERP 自动静默完成设备配对，顶栏实时显示连接与版本状态。" />
            <FlowStep icon={Package} title="高效刊登" desc="精铺直连、SKU 批量改款或精选货盘铺货，全通道统一汇总日志。" />
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-4 py-16 sm:px-6">
        <div className="mb-10 text-center">
          <h2 className="text-2xl font-bold tracking-tight sm:text-3xl">核心能力矩阵</h2>
          <p className="mt-2 text-sm text-muted-foreground">从单人铺货到多人团队协作的完整支撑</p>
        </div>
        <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
          <Feature icon={Package} title="三通道商品刊登" desc="支持 1688/淘宝/拼多多精铺直连、Ozon 竞品 SKU 批量改款、官方精选货盘一键多店轮换首图铺货。" />
          <Feature icon={ImageIcon} title="防雷同水印与图床" desc="内置 Canvas 防雷同处理与店铺专属角落水印模板，支持 R2 / 阿里云 OSS / 本地对象存储。" />
          <Feature icon={Store} title="多店铺健康体检" desc="多店统一授权，一键检测全部店铺 API 凭据状态，401/403 失效密钥即时标红提醒。" />
          <Feature icon={ShoppingCart} title="订单履约与打单" desc="按履约阶段清晰分流，支持批量备货、跨店合并面单 PDF、菜鸟国内单号绑定与退货同步。" />
          <Feature icon={BarChart3} title="财务与月度对账" desc="12 个月营收趋势与取消率对比，自动按汇率折算人民币并支持一键批量财务精算与 CSV 导出。" />
          <Feature icon={Users} title="团队权限与审计" desc="子账号与仓管员工角色隔离，同域统一鉴权零重复跳登，关键操作全链路留痕。" />
        </div>
      </section>

      <section className="border-t border-border/60 bg-card/60">
        <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6">
          <div className="mb-10 text-center">
            <h2 className="text-2xl font-bold tracking-tight sm:text-3xl">灵活部署方式</h2>
            <p className="mt-2 text-sm text-muted-foreground">云端 SaaS 开箱即用，或本地离线私有化运行</p>
          </div>
          <div className="mx-auto grid max-w-4xl gap-6 md:grid-cols-2">
            <DeploymentOption
              icon={Cloud}
              title="云端 SaaS"
              features={['注册即用，无需维护服务器', '中国大陆 / 国际双节点加速', '对象存储托管与每日自动备份', '扩展自动版本提醒与静默配对']}
              cta="申请试用"
              ctaLink={registerHref}
            />
            <DeploymentOption
              icon={Server}
              title="本地离线版"
              features={['数据完全保存在本地与内网', '不依赖云端短信或第三方图床', '支持本地浏览器扩展一键直连', '适合单机与隐私优先团队']}
              cta="查看下载页"
              ctaLink={downloadHref}
              variant="outline"
            />
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-4 py-14 sm:px-6">
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
          <SecurityFeature icon={Shield} title="全链路 HTTPS 与角色隔离" />
          <SecurityFeature icon={Database} title="每日备份与恢复演练" />
          <SecurityFeature icon={CheckCircle2} title="扩展包 Ed25519 签名校验" />
          <SecurityFeature icon={Truck} title="国内与跨境物流轨迹闭环" />
        </div>
      </section>
    </div>
  );
}

function DashboardPreview() {
  return (
    <div className="overflow-hidden rounded-xl border border-border bg-card shadow-md">
      <div className="flex items-center justify-between border-b border-border bg-muted/30 px-4 py-2.5">
        <div className="flex items-center gap-2">
          <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" />
          <span className="text-xs font-semibold">松鼠跨境 ERP · OZON 运营工作台</span>
        </div>
        <div className="hidden items-center gap-2 text-[11px] text-muted-foreground md:flex">
          <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-emerald-700">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
            扩展已连
          </span>
          <span>A/B/C 主题可切换</span>
        </div>
      </div>
      <div className="grid gap-0 lg:grid-cols-[190px_1fr]">
        <aside className="hidden border-r border-border bg-card p-3 lg:block">
          <div className="mb-2 px-2 text-[10px] font-medium text-muted-foreground">商品与刊登</div>
          {['工作台', '采集与上架', '在售商品', '上架日志'].map((item, index) => (
            <div
              key={item}
              className={`mb-1 rounded-md px-2.5 py-1.5 text-xs ${
                index === 0 ? 'bg-primary/[0.08] text-primary font-semibold' : 'text-muted-foreground'
              }`}
            >
              {item}
            </div>
          ))}
          <div className="mb-2 mt-3 px-2 text-[10px] font-medium text-muted-foreground">订单与经营</div>
          {['订单管理', '店铺管理', '财务管理'].map((item) => (
            <div key={item} className="mb-1 rounded-md px-2.5 py-1.5 text-xs text-muted-foreground">
              {item}
            </div>
          ))}
        </aside>
        <div className="bg-background/60 p-4 md:p-5">
          <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
            <Metric label="授权店铺" value="6" />
            <Metric label="在售商品" value="1,284" />
            <Metric label="待发货订单" value="32" />
            <Metric label="今日销售额" value="¥14,680" />
          </div>
          <div className="overflow-hidden rounded-lg border border-border bg-card">
            <div className="flex items-center justify-between border-b border-border px-3.5 py-2 text-xs font-semibold">
              <span>最近上架与同步动态</span>
              <span className="text-[11px] font-normal text-muted-foreground">三通道实时汇总</span>
            </div>
            {[
              ['精铺直连', '冬季防风保暖触屏手套 · 4 货号', '已上架'],
              ['采集上架', 'SKU 批量改款打水印 · 12 件', '成功'],
              ['货盘铺货', '官方精选收纳盒 · 双店轮换首图', '已开售'],
            ].map((row) => (
              <div key={row[1]} className="flex items-center justify-between gap-3 border-t border-border/60 px-3.5 py-2.5 text-xs">
                <div className="flex min-w-0 items-center gap-2">
                  <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground shrink-0">{row[0]}</span>
                  <span className="truncate font-medium">{row[1]}</span>
                </div>
                <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-medium text-emerald-700 shrink-0">
                  {row[2]}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>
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
    <div className="rounded-xl border border-border bg-card p-6 shadow-sm">
      <div className="mb-4 flex items-center justify-between">
        <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary/[0.08] text-primary">
          <Icon className="h-5 w-5" />
        </div>
        <span className="font-mono text-xs text-muted-foreground">{step}</span>
      </div>
      <h3 className="mb-2 text-base font-semibold">{title}</h3>
      <p className="text-sm leading-relaxed text-muted-foreground">{desc}</p>
    </div>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-border bg-card p-3">
      <div className="text-[11px] text-muted-foreground">{label}</div>
      <div className="mt-1 text-lg font-semibold tabular-nums">{value}</div>
    </div>
  );
}

function FlowStep({ icon: Icon, title, desc }: { icon: React.ElementType; title: string; desc: string }) {
  return (
    <div className="rounded-xl border border-border bg-card p-5">
      <div className="mb-3 flex h-9 w-9 items-center justify-center rounded-lg bg-primary/[0.08]">
        <Icon className="h-4.5 w-4.5 text-primary" />
      </div>
      <div className="mb-1 text-sm font-semibold">{title}</div>
      <p className="text-xs leading-relaxed text-muted-foreground">{desc}</p>
    </div>
  );
}

function Feature({ icon: Icon, title, desc }: { icon: React.ElementType; title: string; desc: string }) {
  return (
    <div className="space-y-3 rounded-xl border border-border bg-card p-5">
      <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary/[0.08]">
        <Icon className="h-5 w-5 text-primary" />
      </div>
      <div>
        <div className="mb-1.5 text-base font-semibold">{title}</div>
        <p className="text-xs leading-relaxed text-muted-foreground">{desc}</p>
      </div>
    </div>
  );
}

function DeploymentOption({
  icon: Icon,
  title,
  features,
  cta,
  ctaLink,
  variant = 'default',
}: {
  icon: React.ElementType;
  title: string;
  features: string[];
  cta: string;
  ctaLink: string;
  variant?: 'default' | 'outline';
}) {
  return (
    <div className="space-y-5 rounded-xl border border-border bg-card p-7">
      <div className="flex items-center gap-3">
        <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary/[0.08]">
          <Icon className="h-5 w-5 text-primary" />
        </div>
        <h3 className="text-xl font-bold">{title}</h3>
      </div>
      <ul className="space-y-2.5">
        {features.map((feature) => (
          <li key={feature} className="flex items-start gap-2.5">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
            <span className="text-sm text-muted-foreground">{feature}</span>
          </li>
        ))}
      </ul>
      <Link href={ctaLink} className="block">
        <Button variant={variant} className="w-full" size="lg">{cta}</Button>
      </Link>
    </div>
  );
}

function SecurityFeature({ icon: Icon, title }: { icon: React.ElementType; title: string }) {
  return (
    <div className="flex items-center gap-3 rounded-lg border border-border bg-card px-4 py-3.5">
      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary/[0.08]">
        <Icon className="h-4.5 w-4.5 text-primary" />
      </div>
      <div className="text-sm font-medium">{title}</div>
    </div>
  );
}
