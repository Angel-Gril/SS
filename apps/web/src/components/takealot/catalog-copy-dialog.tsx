'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { CheckCircle2, Loader2 } from 'lucide-react';
import type { CatalogProduct } from 'shared/catalog-workspace';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { api } from '@/lib/api';
import { loadDashboardSession } from '@/lib/dashboard-session';
import { reviewedTakealotTitle, takealotCatalogOwner, takealotCatalogWriteState } from './catalog-copy';

type CopyState = 'saved' | 'unconfirmed';

export function TakealotCatalogCopyDialog({ initialTitle, owner, onComplete, close }: {
  initialTitle: string; owner: string; onComplete: (state: CopyState) => void; close: () => void;
}) {
  const [title, setTitle] = useState(initialTitle);
  const [reviewed, setReviewed] = useState(false);
  const [result, setResult] = useState<CopyState | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const pending = useRef<AbortController | null>(null);
  const candidate = reviewedTakealotTitle({ title, reviewed: true });

  useEffect(() => () => pending.current?.abort(), []);

  async function save() {
    const input = reviewedTakealotTitle({ title, reviewed });
    if (!input || pending.current || result) return;
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    setError('');
    let dispatched = false;
    const settle = (state: CopyState) => {
      setResult(state);
      onComplete(state);
    };
    try {
      const actor = takealotCatalogOwner(await loadDashboardSession({
        noCache: true, cache: 'no-store', signal: controller.signal, timeoutMs: 10_000, redirect: 'error',
      }));
      if (controller.signal.aborted) return;
      if (!actor || actor !== owner) {
        setReviewed(false);
        setError('当前账号已变化或未确认，请使用原 ERP 主账号重新读取商品。');
        return;
      }
      const operation = crypto.randomUUID();
      dispatched = true;
      const response = await api.post<CatalogProduct>('/api/catalog-workspace', input, {
        timeoutMs: 15_000, signal: controller.signal, cache: 'no-store', redirect: 'error',
        headers: { 'x-catalog-owner-id': actor, 'x-catalog-request-id': operation },
      });
      if (!controller.signal.aborted) settle(takealotCatalogWriteState(response, input.title));
    } catch {
      if (!controller.signal.aborted) {
        if (dispatched) settle('unconfirmed');
        else setError('未能核实 ERP 主账号，商品未保存。');
      }
    } finally {
      if (!controller.signal.aborted) { setBusy(false); pending.current = null; }
    }
  }

  return <Dialog open onOpenChange={open => { if (!open && !busy) close(); }}>
    <DialogContent className="max-h-[90dvh] w-[calc(100%-2rem)] min-w-0 overflow-y-auto rounded-lg bg-card p-4 sm:p-6">
      <DialogHeader className="min-w-0 pr-5">
        <DialogTitle>另存到 ERP 商品库</DialogTitle>
        <DialogDescription>只保存审核后的商品名称，按手工建档。平台货号、条码、类目、价格和库存均不复制。</DialogDescription>
      </DialogHeader>
      {result ? <div className="min-w-0 space-y-3">
        <p className="font-medium [overflow-wrap:anywhere]" dir="auto">{title.trim()}</p>
        {result === 'saved'
          ? <p role="status" className="flex gap-1.5 text-sm text-emerald-700 dark:text-emerald-400">
              <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden />已保存到商品库，可继续补充品牌、描述和规格。
            </p>
          : <p role="alert" className="text-sm text-destructive">未确认保存结果，请先打开商品库核对，避免重复建档。</p>}
        <DialogFooter className="gap-2 sm:space-x-0">
          <Button type="button" variant="outline" onClick={close}>返回列表</Button>
          <Button asChild><Link href="/product-library" prefetch={false}>打开商品库</Link></Button>
        </DialogFooter>
      </div> : <>
        <div className="grid min-w-0 gap-2">
          <Label htmlFor="takealot-library-title">商品名称</Label>
          <textarea className="min-h-24 w-full min-w-0 rounded-md border border-input bg-background p-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            id="takealot-library-title" dir="auto" disabled={busy} rows={3}
            value={title} maxLength={1024} aria-invalid={!candidate} aria-describedby="takealot-copy-guidance"
            onChange={event => { setTitle(event.target.value); setReviewed(false); setError(''); }} />
          <p className="text-xs leading-5 text-muted-foreground" id="takealot-copy-guidance">
            {title.trim().length} / 500 字。请使用单行纯文本，移除联系方式、链接和私密信息。
          </p>
        </div>
        <label className="flex items-start gap-2 text-sm leading-5">
          <input type="checkbox" className="mt-0.5 h-4 w-4 shrink-0 accent-primary" disabled={busy || !candidate}
            checked={reviewed} onChange={event => setReviewed(event.target.checked)} />
          我已核对名称，确认在当前账号新建这件商品。
        </label>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <DialogFooter className="gap-2 sm:space-x-0">
          <Button type="button" variant="outline" disabled={busy} onClick={close}>取消</Button>
          <Button type="button" disabled={!candidate || !reviewed || busy} onClick={() => void save()}>
            {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}{busy ? '保存中…' : '确认另存'}
          </Button>
        </DialogFooter>
      </>}
    </DialogContent>
  </Dialog>;
}
