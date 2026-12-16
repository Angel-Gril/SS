'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Sparkles, X } from 'lucide-react';
import { Button } from '@/components/ui/button';

const CURRENT_RELEASE_VERSION = 'v1.0.519';
const STORAGE_KEY = `ss-erp:changelog-dismissed:${CURRENT_RELEASE_VERSION}`;

const HIGHLIGHTS = [
  '店铺分析支持官方 OpenAPI 一键同步近 7/14/30 天数据（无需开卖家网页）',
  '精铺扩展升级 7 天类目真词库 + 1688 一键 Ozon 市场容量雷达 + 差评反向背书',
  '在售商品与智能经营诊断新增「一键真词优化」标题与 23171 #Хештеги',
  '修复促销统一价格提示与组包交仓真实原因透出，同步中心与下拉全面精修',
];

export function ReleaseChangelogToast() {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    try {
      if (!localStorage.getItem(STORAGE_KEY)) setVisible(true);
    } catch {
      /* ignore storage errors */
    }
  }, []);

  function dismiss() {
    setVisible(false);
    try {
      localStorage.setItem(STORAGE_KEY, new Date().toISOString());
    } catch {
      /* ignore */
    }
  }

  if (!visible) return null;

  return (
    <aside
      aria-label="功能更新提醒"
      className="fixed bottom-4 right-4 z-40 w-[340px] max-w-[calc(100vw-2rem)] rounded-xl border bg-card/95 p-4 shadow-xl backdrop-blur"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-primary/10 text-primary">
            <Sparkles className="h-4 w-4" />
          </span>
          <div>
            <div className="text-sm font-semibold">功能更新 · {CURRENT_RELEASE_VERSION}</div>
            <div className="text-[11px] text-muted-foreground">可随时忽略，本版本不再重复提醒</div>
          </div>
        </div>
        <button
          type="button"
          aria-label="忽略本次更新提醒"
          onClick={dismiss}
          className="rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
      <ul className="mt-3 space-y-1.5 text-xs text-muted-foreground">
        {HIGHLIGHTS.map((item) => (
          <li key={item} className="flex items-start gap-1.5">
            <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-primary" />
            <span>{item}</span>
          </li>
        ))}
      </ul>
      <div className="mt-3.5 flex items-center justify-end gap-2">
        <Button asChild size="sm" variant="outline" className="h-7 text-xs">
          <Link href="/download" onClick={dismiss}>更新扩展包</Link>
        </Button>
        <Button size="sm" className="h-7 text-xs" onClick={dismiss}>我知道了</Button>
      </div>
    </aside>
  );
}
