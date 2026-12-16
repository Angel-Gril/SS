import Link from 'next/link';
import {
  ArrowLeft,
  Cable,
  CheckCircle2,
  Download,
  Image as ImageIcon,
  Key,
  Layers,
  Package,
  Radar,
  Search,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { BrandMark } from '@/components/brand-logo';
import {
  deploymentOrigin,
  resolvePublicApiOrigin,
  resolvePublicAppHostname,
} from '@/lib/deployment-hosts';

const appHostname = resolvePublicAppHostname(process.env.NEXT_PUBLIC_RUNTIME_MODE);
const appOrigin = deploymentOrigin(appHostname);
const apiOrigin = resolvePublicApiOrigin();
const loginHref = `${appOrigin}/login`;
const registerHref = `${appOrigin}/register`;
const extensionApiPrefix = apiOrigin || '';
const cloudExtensionHref = `${extensionApiPrefix}/api/extensions/download/cloud`;
const localExtensionHref = `${extensionApiPrefix}/api/extensions/download/local`;

export default function DownloadPage() {
  return (
    <main className="min-h-screen bg-background">
      <header className="border-b bg-card/95 backdrop-blur">
        <div className="container mx-auto flex items-center justify-between px-4 py-3.5">
          <div className="flex items-center gap-4">
            <Link href="/" className="flex items-center gap-2.5">
              <BrandMark size={32} />
              <span className="text-sm font-bold tracking-tight text-foreground">松鼠跨境 ERP</span>
            </Link>
            <span className="hidden sm:inline-block h-4 w-px bg-border" aria-hidden />
            <Link href="/" className="hidden sm:inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground">
              <ArrowLeft className="h-3.5 w-3.5" />
              返回官网
            </Link>
          </div>
          <div className="flex items-center gap-2.5">
            <Link href={loginHref}><Button variant="outline" size="sm">登录工作台</Button></Link>
            <Link href={registerHref}><Button size="sm">免费试用</Button></Link>
          </div>
        </div>
      </header>

      <section className="container mx-auto px-4 py-10">
        <div className="mx-auto max-w-5xl overflow-hidden rounded-2xl bg-gradient-to-br from-slate-950 via-indigo-950 to-slate-900 p-8 text-white shadow-xl sm:p-12">
          <div className="mx-auto max-w-3xl text-center">
            <div className="mx-auto mb-5 inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-3.5 py-1 text-xs font-medium text-indigo-100">
              <Sparkles className="h-3.5 w-3.5" />
              Ed25519 官方签名 · 固定扩展 ID · 零远程执行代码
            </div>
            <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">SS ERP 松鼠跨境卖家助手</h1>
            <p className="mx-auto mt-4 max-w-2xl text-sm leading-relaxed text-slate-200 sm:text-base">
              集 1688/淘宝/天猫/拼多多采集、精铺三视图 AI 套图、82+ 分 Ozon 内容评级、7 天共享热搜真词、一键市场容量雷达与采购单回填于一体的跨境运营旗舰扩展。
            </p>
            <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
              <Button asChild size="lg" className="gap-2 bg-indigo-500 text-white hover:bg-indigo-400">
                <a href={cloudExtensionHref}>
                  <Download className="h-4 w-4" />
                  下载云端旗舰扩展
                </a>
              </Button>
              <Link href={loginHref}>
                <Button size="lg" variant="secondary" className="gap-2">
                  <Cable className="h-4 w-4" />
                  登录后一键连接
                </Button>
              </Link>
              <Button asChild size="lg" variant="ghost" className="gap-2 text-slate-200 hover:bg-white/10 hover:text-white">
                <a href={localExtensionHref}>
                  <Download className="h-4 w-4" />
                  下载本地便携版扩展
                </a>
              </Button>
            </div>
            <p className="mt-4 text-xs text-slate-300">
              版本元数据和 ZIP 均由官网第一方接口提供；云端扩展连接 {appHostname || '当前 ERP'}，本地扩展连接 127.0.0.1:3001。
            </p>
          </div>
        </div>

        <div className="mx-auto mt-10 grid max-w-5xl gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {[
            { icon: ImageIcon, tone: 'bg-indigo-500/10 text-indigo-600', title: '精铺三视图 AI 套图', desc: '服饰/百货独立蓝图、颜色与规格精准匹配首图、视觉 JSON 赋能与单图重绘。' },
            { icon: Search, tone: 'bg-emerald-500/10 text-emerald-600', title: '7 天类目共享真词库', desc: '自动拉取 Ozon 真实热搜词注入俄文标题与 20 个 23171 #Хештеги 标签。' },
            { icon: Radar, tone: 'bg-amber-500/10 text-amber-600', title: '1688 Ozon 市场容量雷达', desc: '货源页一键以图搜 Ozon 同款，5 秒看清均价带、净利空间与竞品差评痛点。' },
            { icon: Layers, tone: 'bg-sky-500/10 text-sky-600', title: '82 分内容评级引擎', desc: '自动输出 Ozon v0.3 JSON 富内容、v0.1 原生尺码表与字典校核可选特征。' },
            { icon: Package, tone: 'bg-rose-500/10 text-rose-600', title: '多平台采集与采购回填', desc: '支持 1688/淘宝/天猫/拼多多商品采集，以及拼多多/1688 采购单号一键回填。' },
            { icon: ShieldCheck, tone: 'bg-violet-500/10 text-violet-600', title: '双通道兜底与防风控', desc: '官方 Seller API 为主 + 卖家后台登录态兜底，局部去 CSP 与 12h 滚动风控熔断。' },
          ].map((feat) => {
            const Icon = feat.icon;
            return (
              <div key={feat.title} className="rounded-xl border bg-card p-5 transition-shadow hover:shadow-sm">
                <div className={`mb-3 inline-flex h-10 w-10 items-center justify-center rounded-lg ${feat.tone}`}>
                  <Icon className="h-5 w-5" />
                </div>
                <h2 className="text-sm font-semibold">{feat.title}</h2>
                <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">{feat.desc}</p>
              </div>
            );
          })}
        </div>

        <div className="mx-auto mt-10 grid max-w-5xl gap-6 md:grid-cols-3">
          <StepCard
            icon={Download}
            title="1. 解压并加载扩展"
            desc="下载云端或本地 ZIP，解压到固定目录（目录内含安装教程图），打开 chrome://extensions 开启开发者模式加载。"
          />
          <StepCard
            icon={Key}
            title="2. 登录 ERP 自动连接"
            desc="登录 ERP 后自动静默完成多店设备授权，也可点击顶部「扩展连接」随时切换授权店铺。"
          />
          <StepCard
            icon={Cable}
            title="3. 逛货源页一键开干"
            desc="打开 1688/淘宝/拼多多/Ozon 页面，右下角悬浮胶囊直达市场雷达、货源核价与精铺上架。"
          />
        </div>
      </section>

      <section className="border-t bg-muted/30">
        <div className="container mx-auto grid gap-8 px-4 py-14 lg:grid-cols-2">
          <ModeCard
            title="云端 SaaS 扩展"
            items={[
              `默认连接 ${appHostname || '当前 ERP'} 的 API`,
              '支持 R2/OSS 图片上传和云端队列',
              '适合多电脑、多账号团队协作',
            ]}
          />
          <ModeCard
            title="本地 Windows 扩展"
            items={[
              '默认连接 http://127.0.0.1:3001',
              '使用本地图存储，不依赖 R2/短信/Turnstile',
              '适合离线测试和单机便携版',
            ]}
          />
        </div>
      </section>

      <section className="container mx-auto px-4 py-14">
        <div className="mx-auto max-w-4xl rounded-lg border bg-card p-6">
          <div className="mb-4 flex items-center gap-3">
            <ShieldCheck className="h-5 w-5 text-primary" />
            <h2 className="text-lg font-semibold">更新策略</h2>
          </div>
          <div className="grid gap-4 text-sm text-muted-foreground md:grid-cols-2">
            <p>
              公告系统只用于下发版本提醒、更新说明、文案和功能开关，不下发远程 JS 逻辑。
              这样符合 Chrome MV3 对远程托管代码的限制。
            </p>
            <p>
              扩展功能升级仍通过重新打包发布完成。官网 `/api/extensions/latest` 返回版本与
              SHA-256 绑定的下载 URL；覆盖原扩展目录并在开发者模式中重新加载即可升级。
            </p>
          </div>
        </div>
      </section>
    </main>
  );
}

function StepCard({ icon: Icon, title, desc }: { icon: React.ElementType; title: string; desc: string }) {
  return (
    <div className="rounded-lg border bg-card p-6">
      <div className="mb-4 flex h-11 w-11 items-center justify-center rounded-lg bg-primary/10">
        <Icon className="h-5 w-5 text-primary" />
      </div>
      <h2 className="mb-2 font-semibold">{title}</h2>
      <p className="text-sm text-muted-foreground">{desc}</p>
    </div>
  );
}

function ModeCard({ title, items }: { title: string; items: string[] }) {
  return (
    <div className="rounded-lg border bg-background p-6">
      <h2 className="mb-4 text-xl font-semibold">{title}</h2>
      <ul className="space-y-3">
        {items.map((item) => (
          <li key={item} className="flex items-start gap-3 text-sm text-muted-foreground">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
            <span>{item}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
