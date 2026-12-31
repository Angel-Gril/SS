
'use client';

import { useEffect, useRef, useState } from 'react';
import { ClipboardCheck, Download, Globe2, Loader2, Search, Sparkles } from 'lucide-react';
import {
  noonCopyLanguages,
  type NoonCopyCandidate, type NoonCopyContent, type NoonCopyLanguage, type NoonCopyPreview, type NoonCopyResult,
} from 'shared/noon-listing-copy';
import { noonMarkets } from 'shared/noon-listing';
import { api } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { selectInput } from '@/components/catalog-workspace/fields';

type Props = {
  draftId: string;
  revision: number;
  disabled?: boolean;
  onApply: (language: NoonCopyLanguage, candidate: NoonCopyContent) => void;
};
type Action = 'preview' | 'generate' | 'result' | 'apply';

export function NoonCopyAssistant(props: Props) {
  return <NoonCopyPanel key={props.draftId + ':' + props.revision} {...props} />;
}

function downloadPrompt(preview: NoonCopyPreview) {
  const url = URL.createObjectURL(new Blob([preview.prompt], { type: 'text/plain;charset=utf-8' }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = 'noon-copy-' + preview.market + '-' + preview.language + '.txt';
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function NoonCopyPanel({ draftId, revision, disabled = false, onApply }: Props) {
  const [open, setOpen] = useState(false);
  const [language, setLanguage] = useState<NoonCopyLanguage>('en');
  const [preview, setPreview] = useState<NoonCopyPreview | null>(null);
  const [candidate, setCandidate] = useState<NoonCopyCandidate | null>(null);
  const [approved, setApproved] = useState(false);
  const [requested, setRequested] = useState(false);
  const [action, setAction] = useState<Action | null>(null);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const inflight = useRef<AbortController | null>(null);
  const busy = action !== null;
  const endpoint = '/api/noon/listings/' + encodeURIComponent(draftId) + '/copy';

  useEffect(() => () => inflight.current?.abort(), []);
  useEffect(() => {
    if (disabled) {
      inflight.current?.abort();
      setAction(null);
      setApproved(false);
      setCandidate(null);
      setPreview(null);
      setError('');
      setRequested(false);
    }
  }, [disabled]);

  async function run<T>(next: Action, path: 'preview' | 'generate' | 'result', body: unknown, accept: (data: T) => void) {
    if (disabled || inflight.current) return;
    setError('');
    setNotice('');
    setAction(next);
    const controller = new AbortController();
    inflight.current = controller;
    try {
      const res = await api.post<T>(endpoint + '/' + path, body, {
        redirect: 'error', signal: controller.signal, timeoutMs: next === 'generate' ? 55_000 : 15_000,
      });
      if (controller.signal.aborted) return;
      if (res.code !== 1 || !res.data) setError(res.msg || '未取得文案结果，请查询已有候选');
      else accept(res.data);
    } catch {
      if (!controller.signal.aborted) setError(next === 'generate' ? '请求结果待确认，请查询同一版本的候选' : '暂时无法读取文案，请稍后重试');
    } finally {
      if (inflight.current === controller) {
        inflight.current = null;
        if (!controller.signal.aborted) setAction(null);
      }
    }
  }

  function prepare() {
    setCandidate(null);
    setPreview(null);
    setApproved(false);
    void run<NoonCopyPreview>('preview', 'preview', { revision, language }, result => {
      setPreview(result);
      setRequested(false);
    });
  }

  function generate() {
    if (!preview?.recipient || !approved || requested || disabled || busy) return;
    setApproved(false);
    setRequested(true);
    void run<NoonCopyCandidate>('generate', 'generate', { revision, language, digest: preview.digest,
      providerDigest: preview.recipient.digest, approved: true }, result => setCandidate(result));
  }

  function readCandidate(apply: boolean) {
    if (!preview || busy) return;
    if (apply && !window.confirm('用此候选覆盖当前语言的标题、描述和长尾词？回填后仍需核对并保存。')) return;
    void run<NoonCopyResult>(apply ? 'apply' : 'result', 'result', { revision, language, digest: preview.digest }, data => {
      if (data.state === 'missing') {
        setNotice('此版本暂无可读取的候选。已发送的请求请稍后查询。');
        return;
      }
      if (apply) {
        setApproved(false);
        setCandidate(null);
        setPreview(null);
        setOpen(false);
        onApply(data.result.language, data.result.copy);
      } else {
        setCandidate(data.result);
        setRequested(true);
      }
    });
  }

  function changeLanguage(value: NoonCopyLanguage) {
    setLanguage(value);
    setPreview(null);
    setCandidate(null);
    setNotice('');
    setError('');
    setApproved(false);
    setRequested(false);
  }

  return <section className="min-w-0 space-y-3 rounded-lg border bg-muted/30 p-3 sm:p-4" aria-labelledby="noon-copy-assistant">
    <header className="flex flex-wrap items-center justify-between gap-2">
      <div>
        <h3 id="noon-copy-assistant" className="flex items-center gap-2 text-sm font-semibold"><Sparkles className="h-4 w-4" aria-hidden />文案辅助</h3>
        <p className="mt-1 text-xs leading-5 text-muted-foreground">按已保存的商品事实准备目标语言文案。候选需要人工核对。</p>
      </div>
      <Button type="button" variant="outline" size="sm" aria-expanded={open}
        disabled={busy} onClick={() => setOpen(v => !v)}>{open ? '收起文案辅助' : '打开文案辅助'}</Button>
    </header>
    {open && <>
      {disabled && <p className="text-xs text-muted-foreground">请先保存当前草稿，才能重新准备文案。</p>}
      <div className="flex flex-wrap items-end gap-2">
        <label className="grid gap-1.5 text-xs font-medium">目标语言
          <select className={selectInput} value={language} disabled={disabled || busy} onChange={e => changeLanguage(e.target.value === 'ar' ? 'ar' : 'en')}>
            <option value="en">英语</option>
            <option value="ar">阿拉伯语</option>
          </select>
        </label>
        <Button type="button" size="sm" variant="outline" onClick={prepare} disabled={disabled || busy}><ClipboardCheck className="h-3.5 w-3.5" />准备文案</Button>
      </div>
      {preview && !disabled && <div className="min-w-0 space-y-3 rounded-md border bg-card p-3">
        <p className="flex items-center gap-2 text-sm font-semibold"><Globe2 className="h-4 w-4" aria-hidden />{noonMarkets[preview.market].label} · {noonCopyLanguages[preview.language]}</p>
        <dl className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-2 text-xs leading-5 [overflow-wrap:anywhere]">
          <dt className="font-medium">商品</dt><dd dir="auto">{preview.facts.title}</dd>
          <dt className="font-medium">品牌</dt><dd dir="auto">{preview.facts.brand || '未提供'}</dd>
          <dt className="font-medium">描述</dt><dd dir="auto">{preview.facts.description || '未提供'}</dd>
          <dt className="font-medium">类目</dt><dd dir="ltr">{preview.category || '待选择'}</dd>
          <dt className="font-medium">资料版本</dt><dd>商品库 v{preview.sourceRevision} · 草稿 v{preview.revision}</dd>
        </dl>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => downloadPrompt(preview)}><Download className="h-3.5 w-3.5" />下载文案要求</Button>
          <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => readCandidate(false)}><Search className="h-3.5 w-3.5" />查询已有候选</Button>
        </div>
        {preview.available && preview.recipient ? <div className="space-y-2 border-t pt-3">
          <p className="text-xs leading-5 text-muted-foreground">已有文案服务 <b className="break-all">{preview.recipient.hostname}</b> 将收到上述商品事实和目标语言，可能产生服务费用。每个草稿版本、每种语言最多发送一次。</p>
          <label className="flex items-start gap-2 text-xs">
            <input className="mt-0.5" type="checkbox" checked={approved} disabled={busy || requested} onChange={e => setApproved(e.target.checked)} />
            <span>我已复核上面的商品资料，同意本次发送并使用商品描述额度。</span>
          </label>
          <Button type="button" size="sm" disabled={!approved || busy || requested} onClick={generate}>生成文案候选</Button>
        </div> : <p className="text-xs leading-5 text-muted-foreground">本机文案生成未启用。可下载要求，之后手工填写。</p>}
      </div>}
      {candidate && !disabled && <div className="min-w-0 space-y-2 rounded-md border bg-card p-3">
        <p className="text-sm font-semibold">待审核候选 · {noonCopyLanguages[candidate.language]}</p>
        <div lang={candidate.language} dir={candidate.language === 'ar' ? 'rtl' : 'ltr'} className="space-y-2 text-sm [overflow-wrap:anywhere]">
          <p className="font-medium">{candidate.copy.title}</p>
          <p className="whitespace-pre-wrap text-muted-foreground">{candidate.copy.description}</p>
          {candidate.copy.keywords.length > 0 && <ul className="flex flex-wrap gap-1.5" aria-label="长尾词候选">
            {candidate.copy.keywords.map(keyword => <li className="rounded-md border px-2 py-1 text-xs" key={keyword}>{keyword}</li>)}
          </ul>}
        </div>
        <p className="text-xs leading-5 text-muted-foreground">请核对文案事实、品牌和属性。长尾词仅供编辑参考，未验证 Noon 流量。</p>
        <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => readCandidate(true)}>回填当前语言</Button>
      </div>}
      {busy && <p role="status" className="flex items-center gap-2 text-xs"><Loader2 className="h-3.5 w-3.5 animate-spin" />{action === 'generate' ? '等待生成候选…' : '正在读取文案资料…'}</p>}
      {notice && <p role="status" className="text-xs text-muted-foreground">{notice}</p>}
      {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
    </>}
  </section>;
}
