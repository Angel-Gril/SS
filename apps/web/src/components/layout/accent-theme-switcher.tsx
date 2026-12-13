'use client';

import { useEffect, useState } from 'react';
import { cn } from '@/lib/utils';

export type AccentTheme = 'ink' | 'emerald' | 'blue';

const STORAGE_KEY = 'ss-erp:accent-theme';

const ACCENT_OPTIONS: Array<{
  id: AccentTheme;
  label: string;
  swatch: string;
  description: string;
}> = [
  { id: 'ink', label: '极简墨黑', swatch: '#18181B', description: 'A · 极简墨黑（Vercel / Linear 质感）' },
  { id: 'emerald', label: '翡翠松绿', swatch: '#0F766E', description: 'B · 翡翠松绿（Shopify 护眼商管风）' },
  { id: 'blue', label: '飞书克制蓝', swatch: '#2553C7', description: 'C · 飞书克制蓝（商务蓝灰风）' },
];

function applyAccent(next: AccentTheme) {
  if (typeof document === 'undefined') return;
  if (next === 'ink') {
    document.documentElement.removeAttribute('data-accent');
  } else {
    document.documentElement.dataset.accent = next;
  }
}

export function AccentThemeSwitcher() {
  const [accent, setAccent] = useState<AccentTheme>('ink');

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(STORAGE_KEY) as AccentTheme | null;
      if (saved === 'ink' || saved === 'emerald' || saved === 'blue') {
        setAccent(saved);
        applyAccent(saved);
        return;
      }
    } catch {
      // ignore storage errors
    }
    applyAccent('ink');
  }, []);

  function selectAccent(next: AccentTheme) {
    setAccent(next);
    applyAccent(next);
    try {
      window.localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // ignore storage errors
    }
  }

  return (
    <div
      className="hidden sm:inline-flex items-center gap-1 rounded-full border border-border bg-muted/40 px-1.5 py-1"
      role="group"
      aria-label="切换主题配色"
    >
      {ACCENT_OPTIONS.map((opt) => {
        const active = accent === opt.id;
        return (
          <button
            key={opt.id}
            type="button"
            onClick={() => selectAccent(opt.id)}
            aria-label={opt.description}
            aria-pressed={active}
            title={opt.description}
            className={cn(
              'h-4 w-4 rounded-full transition-transform focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
              active ? 'scale-110 ring-2 ring-offset-1 ring-foreground/60' : 'opacity-70 hover:opacity-100 hover:scale-105',
            )}
            style={{ backgroundColor: opt.swatch }}
          />
        );
      })}
    </div>
  );
}
