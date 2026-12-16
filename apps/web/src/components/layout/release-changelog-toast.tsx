'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Sparkles, X } from 'lucide-react';
import { Button } from '@/components/ui/button';

const CURRENT_RELEASE_VERSION = 'v1.0.523';
const STORAGE_KEY = `ss-erp:changelog-dismissed:${CURRENT_RELEASE_VERSION}`;

const HIGHLIGHTS = [
  '全栈深度提效：商品同步冷热分层（12h 免重拉属性包）、单品订单 SQL 过滤、类目旧快照自动清理',
  '跟卖巡查与竞品监控升级静默 Ozon 标签页上下文 + 风控状态机 + 弹窗跟卖全量解析，大幅降 403',
  '运营区全部页面 100% 统一 SelectMenu，运维状态页新增核心数据库表体积与自动留存清理监控',
  '全站定制矢量 BrandMark 与缓存刷新 Favicon、工作台单轮并行批查与 90s 轻量化轮询',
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
