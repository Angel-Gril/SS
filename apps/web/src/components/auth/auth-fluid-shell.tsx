'use client';

import { useEffect, useRef, type ReactNode } from 'react';
import Link from 'next/link';
import { ArrowLeft, BarChart3, Layers, ShieldCheck, Sparkles } from 'lucide-react';
import { BrandMark } from '@/components/brand-logo';

interface InkBlob {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  maxRadius: number;
  alpha: number;
  life: number;
  maxLife: number;
  color: [number, number, number];
}

// 商务蓝系柔和流墨色板（参考流墨绽放美学，适配松鼠浅色商管主题）
const INK_PALETTE: [number, number, number][] = [
  [37, 99, 235],   // 商务蓝 #2563EB
  [14, 165, 233],  // 天际蓝 #0EA5E9
  [99, 102, 241],  // 极光靛 #6366F1
  [20, 184, 166],  // 清透青 #14B8A6
  [96, 165, 250],  // 冰晶蓝 #60A5FA
  [129, 140, 248], // 柔紫蓝 #818CF8
];

const HIGHLIGHTS = [
  {
    icon: Sparkles,
    title: '货源精铺与防雷同水印',
    desc: '1688 / 淘宝 / 拼多多 / Ozon 多变体一键采发，AI 改图与稳定图床托管',
  },
  {
    icon: Layers,
    title: '多店协同与合并打单',
    desc: '全店订单同屏跟进、超期风险提前预警、跨店批量合打面单',
  },
  {
    icon: BarChart3,
    title: 'RUB / CNY 跨币种真实毛利',
    desc: '实时汇率折算、采购成本自动关联，赚钱王与亏钱王一目了然',
  },
];

function FluidInkCanvas() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return undefined;

    const ctx = canvas.getContext('2d');
    if (!ctx) return undefined;

    let width = window.innerWidth;
    let height = window.innerHeight;
    let dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    const blobs: InkBlob[] = [];
    let colorStep = 0;
    let rafId: number | null = null;
    let lastPointer: { x: number; y: number } | null = null;

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    const nextColor = (): [number, number, number] => {
      const idx = Math.floor(colorStep / 10) % INK_PALETTE.length;
      colorStep += 1;
      return INK_PALETTE[idx]!;
    };

    const spawnBlob = (
      x: number,
      y: number,
      vx: number,
      vy: number,
      radius: number,
      maxRadius: number,
      alpha: number,
      maxLife: number,
      color?: [number, number, number],
    ) => {
      if (blobs.length > 72) blobs.shift();
      blobs.push({
        x,
        y,
        vx,
        vy,
        radius,
        maxRadius,
        alpha,
        life: 0,
        maxLife,
        color: color || nextColor(),
      });
    };

    const draw = () => {
      ctx.clearRect(0, 0, width, height);
      for (let i = blobs.length - 1; i >= 0; i -= 1) {
        const b = blobs[i]!;
        b.life += 1;
        if (b.life >= b.maxLife) {
          blobs.splice(i, 1);
          continue;
        }
        const progress = b.life / b.maxLife;
        b.x += b.vx;
        b.y += b.vy;
        b.vx *= 0.965;
        b.vy *= 0.965;
        const currentRadius = b.radius + (b.maxRadius - b.radius) * Math.pow(progress, 0.55);
        const fade = progress < 0.18 ? progress / 0.18 : 1 - (progress - 0.18) / 0.82;
        const a = Math.max(0, b.alpha * fade * fade);

        const grad = ctx.createRadialGradient(b.x, b.y, 0, b.x, b.y, currentRadius);
        const [r, g, bl] = b.color;
        grad.addColorStop(0, `rgba(${r}, ${g}, ${bl}, ${(a * 0.9).toFixed(4)})`);
        grad.addColorStop(0.45, `rgba(${r}, ${g}, ${bl}, ${(a * 0.42).toFixed(4)})`);
        grad.addColorStop(1, `rgba(${r}, ${g}, ${bl}, 0)`);
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(b.x, b.y, currentRadius, 0, Math.PI * 2);
        ctx.fill();
      }

      if (blobs.length > 0) {
        rafId = window.requestAnimationFrame(draw);
      } else {
        rafId = null;
      }
    };

    const ensureLoop = () => {
      if (rafId === null) {
        rafId = window.requestAnimationFrame(draw);
      }
    };

    const isInteractive = (target: EventTarget | null) =>
      target instanceof Element
      && Boolean(target.closest('a, button, input, textarea, select, label, [data-auth-card="true"]'));

    const onPointerMove = (event: PointerEvent) => {
      if (event.isPrimary === false || isInteractive(event.target)) {
        lastPointer = null;
        return;
      }
      const x = event.clientX;
      const y = event.clientY;
      if (lastPointer) {
        const dx = x - lastPointer.x;
        const dy = y - lastPointer.y;
        const dist = Math.hypot(dx, dy);
        if (dist > 6) {
          const speed = Math.min(dist, 42);
          spawnBlob(
            x,
            y,
            dx * 0.08 + (Math.random() - 0.5) * 0.6,
            dy * 0.08 + (Math.random() - 0.5) * 0.6,
            24 + speed * 0.5,
            95 + speed * 1.6,
            0.22,
            78 + Math.floor(Math.random() * 24),
          );
          ensureLoop();
          lastPointer = { x, y };
        }
      } else {
        lastPointer = { x, y };
      }
    };

    const onPointerDown = (event: PointerEvent) => {
      if (event.isPrimary === false || event.button !== 0 || isInteractive(event.target)) return;
      const x = event.clientX;
      const y = event.clientY;
      const petals = 8;
      for (let i = 0; i < petals; i += 1) {
        const angle = (Math.PI * 2 * i) / petals + (Math.random() - 0.5) * 0.35;
        const speed = 1.4 + Math.random() * 2.1;
        const color = INK_PALETTE[(i + Math.floor(Math.random() * INK_PALETTE.length)) % INK_PALETTE.length]!;
        spawnBlob(
          x + Math.cos(angle) * 8,
          y + Math.sin(angle) * 8,
          Math.cos(angle) * speed,
          Math.sin(angle) * speed,
          28,
          135 + Math.random() * 45,
          0.26,
          96 + Math.floor(Math.random() * 24),
          color,
        );
      }
      ensureLoop();
    };

    const onPointerLeave = () => {
      lastPointer = null;
    };

    resize();
    // 初始轻盈流墨入场，让首屏自然带出层次感
    spawnBlob(width * 0.16, height * 0.24, 0.35, 0.18, 90, 220, 0.18, 130, INK_PALETTE[0]);
    spawnBlob(width * 0.84, height * 0.72, -0.3, -0.15, 100, 240, 0.16, 140, INK_PALETTE[1]);
    ensureLoop();

    window.addEventListener('resize', resize, { passive: true });
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('pointerdown', onPointerDown, { passive: true });
    document.addEventListener('pointerleave', onPointerLeave, { passive: true });

    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('pointerleave', onPointerLeave);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-0 opacity-90"
      style={{ filter: 'blur(18px)' }}
    />
  );
}

interface AuthFluidShellProps {
  title: string;
  subtitle: string;
  badge?: string;
  topRight?: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
}

export function AuthFluidShell({
  title,
  subtitle,
  badge,
  topRight,
  footer,
  children,
}: AuthFluidShellProps) {
  return (
    <div className="relative flex min-h-screen items-center justify-center overflow-hidden bg-gradient-to-br from-slate-100 via-[#F8FAFF] to-blue-50/80 px-4 py-8 text-slate-900 dark:from-slate-950 dark:via-slate-950 dark:to-slate-900 dark:text-slate-100">
      {/* 静态柔和环境光晕（无动画兜底与基础氛围） */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed -top-32 -left-24 h-[420px] w-[420px] rounded-full bg-blue-200/45 blur-3xl dark:bg-blue-900/20"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none fixed -right-24 -bottom-32 h-[460px] w-[460px] rounded-full bg-sky-200/40 blur-3xl dark:bg-indigo-900/20"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none fixed top-1/2 left-1/2 h-[320px] w-[520px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-indigo-100/35 blur-3xl dark:bg-slate-900/30"
      />

      {/* 交互流墨画布 */}
      <FluidInkCanvas />

      {/* 居中悬浮毛玻璃双栏主卡 */}
      <div
        data-auth-card="true"
        className="relative z-10 grid w-full max-w-[940px] grid-cols-1 overflow-hidden rounded-[26px] border border-white/85 bg-white/82 shadow-[0_24px_80px_-20px_rgba(37,99,235,0.18)] backdrop-blur-2xl dark:border-slate-800/80 dark:bg-slate-900/85 lg:grid-cols-12"
      >
        {/* 左侧品牌价值栏（桌面端） */}
        <aside className="relative hidden flex-col justify-between overflow-hidden border-r border-slate-200/70 bg-gradient-to-br from-[#EFF6FF] via-[#F5F9FF] to-[#ECFEFF]/70 p-9 dark:border-slate-800 dark:from-slate-900 dark:via-slate-900 dark:to-slate-950 lg:col-span-5 lg:flex">
          <div className="space-y-6">
            <div className="flex items-center justify-between gap-2">
              <Link href="/" className="group inline-flex items-center gap-2.5">
                <BrandMark size={38} className="transition-transform duration-200 group-hover:scale-[1.03]" />
                <div className="leading-tight">
                  <div className="text-[16px] font-bold tracking-tight text-slate-900 dark:text-white">
                    松鼠跨境 ERP
                  </div>
                  <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    厦门常青藤上云
                  </div>
                </div>
              </Link>
              <Link
                href="/"
                className="inline-flex items-center gap-1 rounded-full border border-slate-200/80 bg-white/80 px-2.5 py-1 text-[11px] font-medium text-slate-600 transition-colors hover:border-blue-200 hover:text-blue-600 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-300"
              >
                <ArrowLeft className="h-3 w-3" />
                官网
              </Link>
            </div>

            <div className="space-y-2.5 pt-2">
              <div className="inline-flex items-center gap-1.5 rounded-full border border-blue-200/80 bg-white/80 px-3 py-1 text-[11px] font-semibold text-blue-700 dark:border-blue-900 dark:bg-blue-950/60 dark:text-blue-300">
                <ShieldCheck className="h-3.5 w-3.5" />
                专为 OZON 多店卖家打造
              </div>
              <h2 className="text-[22px] font-bold leading-snug tracking-tight text-slate-900 dark:text-white">
                采集、水印、打单与利润核算，一站顺手完成
              </h2>
            </div>

            <ul className="space-y-4 pt-1">
              {HIGHLIGHTS.map((item) => {
                const Icon = item.icon;
                return (
                  <li key={item.title} className="flex items-start gap-3">
                    <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-white text-blue-600 shadow-xs ring-1 ring-blue-100 dark:bg-slate-800 dark:text-blue-400 dark:ring-slate-700">
                      <Icon className="h-4 w-4" />
                    </span>
                    <div className="min-w-0">
                      <div className="text-[13px] font-semibold text-slate-800 dark:text-slate-100">
                        {item.title}
                      </div>
                      <p className="mt-0.5 text-[11.5px] leading-relaxed text-slate-500 dark:text-slate-400">
                        {item.desc}
                      </p>
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>

          <div className="mt-8 rounded-2xl border border-blue-100/90 bg-white/75 p-4 shadow-2xs backdrop-blur-sm dark:border-slate-800 dark:bg-slate-800/50">
            <div className="flex items-center justify-between text-[11px] font-medium text-slate-500 dark:text-slate-400">
              <span>全链路覆盖</span>
              <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                服务稳定在线
              </span>
            </div>
            <div className="mt-2.5 grid grid-cols-3 gap-2 text-center">
              <div className="rounded-xl bg-slate-50/90 px-2 py-2 dark:bg-slate-900/60">
                <div className="text-sm font-bold text-slate-900 dark:text-white">4 平台</div>
                <div className="text-[10px] text-slate-500">货源直连</div>
              </div>
              <div className="rounded-xl bg-slate-50/90 px-2 py-2 dark:bg-slate-900/60">
                <div className="text-sm font-bold text-slate-900 dark:text-white">多店</div>
                <div className="text-[10px] text-slate-500">防串店隔离</div>
              </div>
              <div className="rounded-xl bg-slate-50/90 px-2 py-2 dark:bg-slate-900/60">
                <div className="text-sm font-bold text-slate-900 dark:text-white">CNY/RUB</div>
                <div className="text-[10px] text-slate-500">实时算毛利</div>
              </div>
            </div>
          </div>
        </aside>

        {/* 右侧聚焦表单区 */}
        <main className="flex flex-col justify-center p-6 sm:p-10 lg:col-span-7">
          {/* 移动端精简品牌头 */}
          <div className="mb-6 flex items-center justify-between lg:hidden">
            <Link href="/" className="inline-flex items-center gap-2">
              <BrandMark size={34} />
              <span className="text-base font-bold tracking-tight">松鼠跨境 ERP</span>
            </Link>
            <Link
              href="/"
              className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground hover:text-primary"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              返回官网
            </Link>
          </div>

          <div className="mx-auto w-full max-w-[380px]">
            <div className="mb-6 flex items-start justify-between gap-3">
              <div className="space-y-1">
                {badge && (
                  <span className="mb-1 inline-flex items-center rounded-full bg-primary/10 px-2.5 py-0.5 text-[11px] font-semibold text-primary">
                    {badge}
                  </span>
                )}
                <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
                  {title}
                </h1>
                <p className="text-sm text-muted-foreground">{subtitle}</p>
              </div>
              {topRight && <div className="shrink-0 pt-1">{topRight}</div>}
            </div>

            {children}

            {footer && <div className="mt-6">{footer}</div>}
          </div>
        </main>
      </div>

      {/* 右下角极轻巧互动提示（桌面端） */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed right-5 bottom-4 z-10 hidden select-none items-center gap-1.5 rounded-full border border-white/75 bg-white/60 px-3 py-1 text-[11px] font-medium tracking-wide text-slate-500 backdrop-blur-md dark:border-slate-800 dark:bg-slate-900/50 dark:text-slate-400 lg:inline-flex"
      >
        <span className="h-1.5 w-1.5 rounded-full bg-blue-500/80" />
        移动流墨 · 轻点绽放
      </div>
    </div>
  );
}
