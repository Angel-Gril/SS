'use client';

import { useEffect, useRef, useState } from 'react';
import type { NoonMode } from 'shared/noon';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api';
import { Categories } from './read-results';

export function NoonCategoryPicker({ mode, choose }: { mode: NoonMode; choose: (code: string) => boolean }) {
  const [codes, setCodes] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const directory = useRef<AbortController | null>(null);
  useEffect(() => () => directory.current?.abort(), []);
  async function loadCategories() {
    if (busy) return;
    const controller = new AbortController();
    directory.current = controller;
    setBusy(true); setError('');
    try {
      const response = await api.post<{ categories: string[] }>('/api/noon/preview', { action: 'categories', mode },
        { signal: controller.signal, timeoutMs: 20_000, redirect: 'error', cache: 'no-store' });
      if (controller.signal.aborted) return;
      if (response.code === 1 && response.data) setCodes(response.data.categories);
      else setError(response.msg || '暂时无法读取目录');
    } catch { if (!controller.signal.aborted) setError('无法读取 Noon 类目目录'); }
    finally { if (!controller.signal.aborted) setBusy(false); }
  }
  return <div className="min-w-0 space-y-2">
    <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => codes ? setCodes(null) : void loadCategories()}>
      {codes ? '收起目录' : busy ? '正在读取目录…' : '从 Noon 官方目录选择类目'}
    </Button>
    {codes && <div className="max-h-80 min-w-0 overflow-auto rounded-md border p-3 text-sm [overflow-wrap:anywhere]">
      <Categories codes={codes} select={category => { if (choose(category)) setCodes(null); }} />
    </div>}
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
  </div>;
}
