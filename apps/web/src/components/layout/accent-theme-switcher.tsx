'use client';

import { useEffect, useRef, useState } from 'react';
import { Check, Palette } from 'lucide-react';
import { useTheme } from 'next-themes';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

export type ThemePreset = 'minimal' | 'cyber' | 'forest';

const STORAGE_KEY = 'ss-erp:theme-preset';

const THEME_PRESETS: Array<{
  id: ThemePreset;
  label: string;
  subtitle: string;
  mode: 'light' | 'dark';
  previewBg: string;
  previewSidebar: string;
  previewAccent: string;
}> = [
  {
    id: 'minimal',
    label: '极简白昼',
    subtitle: '纯白侧栏 · 浅云灰底 · 深炭黑极简风',
    mode: 'light',
    previewBg: '#F6F7F9',
    previewSidebar: '#FFFFFF',
    previewAccent: '#18181B',
  },
  {
    id: 'cyber',
    label: '深空科技',
    subtitle: '午夜深空暗面 · 微光边框 · 电光蓝高对比',
    mode: 'dark',
    previewBg: '#070B14',
    previewSidebar: '#0A0F1D',
    previewAccent: '#38BDF8',
  },
  {
    id: 'forest',
    label: '温润商管',
    subtitle: '暖灰纸感 · 柔和圆角 · 翡翠松绿护眼风',
    mode: 'light',
    previewBg: '#F4F6F5',
    previewSidebar: '#FCFDFC',
    previewAccent: '#0F766E',
  },
];

function applyPresetDom(preset: ThemePreset) {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  if (preset === 'minimal') {
    root.removeAttribute('data-theme-preset');
    root.removeAttribute('data-accent');
  } else if (preset === 'forest') {
    root.dataset.themePreset = 'forest';
    root.dataset.accent = 'emerald';
  } else {
    root.dataset.themePreset = 'cyber';
    root.removeAttribute('data-accent');
  }
}

export function AccentThemeSwitcher() {
  const { setTheme } = useTheme();
  const [preset, setPreset] = useState<ThemePreset>('minimal');
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(STORAGE_KEY) as ThemePreset | null;
      if (saved === 'minimal' || saved === 'cyber' || saved === 'forest') {
        setPreset(saved);
        applyPresetDom(saved);
        setTheme(saved === 'cyber' ? 'dark' : 'light');
        return;
      }
    } catch {
      // ignore storage errors
    }
    applyPresetDom('minimal');
  }, [setTheme]);

  useEffect(() => {
    if (!open) return undefined;
    const onOutside = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onOutside);
    document.addEventListener('keydown', onEsc);
    return () => {
      document.removeEventListener('mousedown', onOutside);
      document.removeEventListener('keydown', onEsc);
    };
  }, [open]);

  function selectPreset(next: ThemePreset) {
    setPreset(next);
    applyPresetDom(next);
    setTheme(next === 'cyber' ? 'dark' : 'light');
    setOpen(false);
    try {
      window.localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // ignore storage errors
    }
  }

  const active = THEME_PRESETS.find((item) => item.id === preset) || THEME_PRESETS[0]!;

  return (
    <div ref={rootRef} className="relative">
      <Button
        type="button"
        variant="ghost"
        size="sm"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
        title="切换工作台外观主题"
        className="h-8 gap-1.5 px-2.5 text-xs font-medium text-muted-foreground hover:text-foreground"
      >
        <Palette className="h-3.5 w-3.5" />
        <span className="hidden md:inline">{active.label}</span>
      </Button>

      {open && (
        <div
          role="menu"
          aria-label="选择工作台主题"
          className="absolute right-0 top-full z-50 mt-2 w-72 rounded-xl border border-border bg-card p-2 shadow-xl"
        >
          <div className="px-2.5 py-1.5 text-[11px] font-medium text-muted-foreground">
            工作台视觉主题
          </div>
          <div className="space-y-1">
            {THEME_PRESETS.map((opt) => {
              const isSelected = preset === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  role="menuitemradio"
                  aria-checked={isSelected}
                  onClick={() => selectPreset(opt.id)}
                  className={cn(
                    'flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left transition-colors',
                    isSelected ? 'bg-primary/[0.08]' : 'hover:bg-muted/70',
                  )}
                >
                  <div
                    className="flex h-9 w-12 shrink-0 overflow-hidden rounded-md border border-border shadow-xs"
                    style={{ backgroundColor: opt.previewBg }}
                    aria-hidden
                  >
                    <div className="w-3.5 h-full border-r border-black/10" style={{ backgroundColor: opt.previewSidebar }} />
                    <div className="flex-1 p-1.5 flex flex-col justify-between">
                      <div className="h-1.5 w-5 rounded-full" style={{ backgroundColor: opt.previewAccent }} />
                      <div className="h-1.5 w-full rounded-sm opacity-25" style={{ backgroundColor: opt.previewAccent }} />
                    </div>
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-semibold text-foreground">{opt.label}</div>
                    <div className="mt-0.5 truncate text-[11px] text-muted-foreground">{opt.subtitle}</div>
                  </div>
                  {isSelected && <Check className="h-4 w-4 shrink-0 text-primary" />}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
