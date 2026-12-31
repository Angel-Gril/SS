'use client';

import { useEffect, useRef, useState } from 'react';
import type { NoonCategoryMappingSuggestion, NoonCategoryMappingView } from 'shared/noon-listing';
import { noonCategoryCode } from 'shared/noon';
import { api } from '@/lib/api';
import { formatDate } from '@/lib/utils';
import { Button } from '@/components/ui/button';

export function NoonCategoryMapping({ draftId, revision, category, dirty, choose }: {
  draftId: string; revision: number; category: string; dirty: boolean; choose: (category: string) => void;
}) {
  const [view, setView] = useState<NoonCategoryMappingView | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const active = useRef<AbortController | null>(null);
  const path = '/api/noon/listings/' + encodeURIComponent(draftId) + '/category-mapping';
  useEffect(() => () => active.current?.abort(), []);
  const currentCategory = noonCategoryCode.safeParse(category);

  async function lookup(save: boolean) {
    if (active.current || dirty || (save && (!confirmed || !view?.eligible || !currentCategory.success))) return;
    const controller = new AbortController();
    active.current = controller;
    setBusy(true); setMessage('');
    if (!save) { setView(null); setConfirmed(false); }
    try {
      const opts = { signal: controller.signal, timeoutMs: 20_000, redirect: 'error', noCache: true } as const;
      if (save) {
        const result = await api.post<NoonCategoryMappingSuggestion>(path, { revision, confirmed: true }, opts);
        if (controller.signal.aborted) return;
        if (result.code === 1 && result.data && noonCategoryCode.safeParse(result.data.category).success) {
          setView(item => item ? { ...item, suggestion: result.data! } : item);
          setConfirmed(false);
          setMessage('已保存这个来源类目在当前站点的选法。');
        } else setMessage(result.msg || '无法保存这条类目映射。');
      } else {
        const result = await api.get<NoonCategoryMappingView>(path, opts);
        if (controller.signal.aborted) return;
        if (result.code === 1 && result.data) setView(result.data);
        else setMessage(result.msg || '暂时无法读取类目映射。');
      }
    } catch {
      if (!controller.signal.aborted) setMessage('操作未完成，请检查连接。');
    } finally {
      if (active.current === controller && !controller.signal.aborted) { active.current = null; setBusy(false); }
    }
  }

  return <section className="min-w-0 space-y-3 rounded-lg border bg-muted/30 p-3">
    <header className="flex flex-wrap items-start justify-between gap-2">
      <div>
        <h3 className="text-sm font-semibold">复用来源类目映射</h3>
        <p className="mt-1 text-xs leading-5 text-muted-foreground">
          只按采集平台、完整来源类目、Noon 项目、站点和模式查找已核对的候选，采用后仍要重新预检。
        </p>
      </div>
      <Button type="button" size="sm" variant="outline" disabled={busy || dirty} onClick={() => void lookup(false)}>
        {busy ? '处理中…' : '查询已有映射'}
      </Button>
    </header>
    {dirty && <p className="text-xs text-muted-foreground">先保存当前草稿，再查询或记住类目映射。</p>}
    {!dirty && view && <div className="min-w-0 space-y-3 text-xs leading-5 [overflow-wrap:anywhere]">
      {!!view.sourcePath.length && <p>来源类目 · {view.sourcePath.join(' / ')}</p>}
      {!view.eligible ? <p>需要有效的原采集类目、未过期的来源版本及本机 Noon 正式只读配置。</p>
        : view.suggestion ? <div className="flex flex-wrap items-center gap-2">
          <p>已核对候选 <strong>{view.suggestion.category}</strong> · {formatDate(view.suggestion.checkedAt)}</p>
          {view.suggestion.category !== category && <Button type="button" size="sm" variant="outline" disabled={busy}
            onClick={() => choose(view.suggestion!.category)}>用作当前草稿候选</Button>}
        </div> : <p>当前范围暂无已核对的映射。</p>}
      {view.eligible && currentCategory.success && view.suggestion?.category !== currentCategory.data &&
        <div className="space-y-2 border-t pt-2">
          <label className="flex items-start gap-2">
            <input type="checkbox" checked={confirmed} disabled={busy} onChange={event => setConfirmed(event.target.checked)}/>
            <span>已核对当前类目适用于这个来源类目。保存会{view.suggestion ? '替换已有候选' : '新增候选'}，其他草稿不会自动套用。</span>
          </label>
          <Button type="button" size="sm" variant="outline" disabled={busy || !confirmed} onClick={() => void lookup(true)}>记住当前类目</Button>
        </div>}
    </div>}
    {message && <p role="status" className="text-xs leading-5">{message}</p>}
  </section>;
}
