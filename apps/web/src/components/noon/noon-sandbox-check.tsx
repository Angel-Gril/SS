'use client';

import { useEffect, useRef, useState } from 'react';
import { FlaskConical, RefreshCw } from 'lucide-react';
import type { NoonSandboxPreview, NoonSandboxReceipt, NoonSandboxResult } from 'shared/noon-sandbox-listing';
import { api } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';

type Props = { draftId: string; revision: number; disabled?: boolean };
type Action = 'preview' | 'confirm' | 'result';

export function NoonSandboxCheck(props: Props) {
  return <SandboxPanel key={props.draftId + ':' + props.revision} {...props} />;
}

function receiptMessage(receipt: NoonSandboxReceipt) {
  const reasons = {
    auth: '认证或项目权限未通过',
    schema: '商品报文结构未被接受',
    limit: '触发沙箱限额',
    unavailable: '连接或已保存草稿发生变化',
  };
  switch (receipt.state) {
    case 'accepted': return '沙箱已接受结构，模拟返回 ' + receipt.variantCount + ' 条变体。';
    case 'rejected': return '沙箱拒绝本次请求。' + reasons[receipt.reason] + '。';
    case 'not_sent': return '商品报文未发送。' + reasons[receipt.reason] + '。';
    case 'pending': return '请求正在处理，请稍后查询此版本的回执。';
    case 'unknown': return '未能确认沙箱回执。回执保留期间不会重复发送，请查询原回执。';
  }
}

function SandboxPanel({ draftId, revision, disabled = false }: Props) {
  const [open, setOpen] = useState(false);
  const [preview, setPreview] = useState<NoonSandboxPreview | null>(null);
  const [receipt, setReceipt] = useState<NoonSandboxReceipt | null>(null);
  const [approved, setApproved] = useState(false);
  const [attempted, setAttempted] = useState(false);
  const [busy, setBusy] = useState<Action | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const active = useRef<AbortController | null>(null);
  const endpoint = '/api/noon/listings/' + encodeURIComponent(draftId) + '/sandbox';

  useEffect(() => () => active.current?.abort(), []);
  useEffect(() => {
    if (disabled) {
      active.current?.abort();
      setBusy(null);
      setApproved(false);
      setPreview(null);
      setReceipt(null);
      setNotice('');
      setError('');
    }
  }, [disabled]);

  async function run<T>(action: Action, body: object, accept: (data: T) => void) {
    if (disabled || active.current) return;
    const controller = new AbortController();
    active.current = controller;
    setBusy(action);
    setError('');
    setNotice('');
    try {
      const response = await api.post<T>(endpoint + '/' + action, body, {
        timeoutMs: action === 'confirm' ? 30_000 : 12_000, signal: controller.signal, redirect: 'error',
      });
      if (controller.signal.aborted) return;
      if (response.code !== 1 || !response.data) {
        setError(response.msg || (action === 'confirm' ? '暂未收到沙箱回执，请查询该版本结果' : '暂未读取沙箱校验结果'));
        return;
      }
      accept(response.data);
    } catch {
      if (!controller.signal.aborted) setError(action === 'confirm'
        ? '本机未收到沙箱回执，请查询原请求。' : '暂时无法读取沙箱校验结果。');
    } finally {
      if (active.current === controller) {
        active.current = null;
        if (!controller.signal.aborted) setBusy(null);
      }
    }
  }

  function prepare() {
    setApproved(false);
    setPreview(null);
    setReceipt(null);
    void run<NoonSandboxPreview>('preview', { revision }, data => {
      setPreview(data);
      setAttempted(data.state === 'existing');
      if (data.state === 'existing') setReceipt(data.receipt);
    });
  }

  function confirm() {
    if (preview?.state !== 'ready' || !approved || disabled || busy || attempted || active.current) return;
    if (preview.expiresAt <= Date.now()) {
      setPreview(null); setApproved(false); setError('确认已过期，请重新预览沙箱报文。');
      return;
    }
    setApproved(false);
    setAttempted(true);
    void run<NoonSandboxReceipt>('confirm', { revision, confirmation: preview.confirmation, approved: true }, setReceipt);
  }

  function query() {
    void run<NoonSandboxResult>('result', { revision }, data => {
      if (data.state === 'not_run') {
        setNotice('这一版本暂无回执。刚提交的请求可能仍在路上，可稍后再查询。');
        return;
      }
      setReceipt(data);
    });
  }

  return <Card className="min-w-0 space-y-3 p-4 sm:p-5">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div>
        <h3 className="flex items-center gap-2 font-medium"><FlaskConical className="h-4 w-4" aria-hidden />Noon 静态沙箱</h3>
        <p className="mt-1 text-xs leading-5 text-muted-foreground">验证商品内容报文与模拟回执，沙箱不会创建商品。</p>
      </div>
      <Button type="button" variant="outline" size="sm" aria-expanded={open} disabled={Boolean(busy)}
        onClick={() => setOpen(value => !value)}>{open ? '收起沙箱校验' : '打开沙箱校验'}</Button>
    </div>
    {open && <>
      <p className="text-xs leading-5 text-muted-foreground">
        Noon 沙箱仍通过正式身份网关登录，占用项目接口额度。此处只发送保存后的品牌、类目、卖家 SKU、尺码、图片地址和双语文案。
        正式类目属性、报价与库存都不参与，报告不能作为真实上架或审核凭证。
      </p>
      {disabled && <p className="text-xs text-muted-foreground">请先保存草稿，才能预览本版本的沙箱报文。</p>}
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" size="sm" disabled={disabled || Boolean(busy)} onClick={prepare}>预览沙箱报文</Button>
        {(attempted || preview?.state === 'existing') &&
          <Button type="button" variant="outline" size="sm" disabled={disabled || Boolean(busy)} onClick={query}>
            <RefreshCw className="h-3.5 w-3.5" aria-hidden />查询原回执
          </Button>}
      </div>
      {preview?.state === 'disabled' && <p className="text-xs text-muted-foreground">本机未启用 Noon 静态沙箱校验。</p>}
      {preview?.state === 'incomplete' && <ul className="list-disc space-y-1 pl-5 text-xs">
        {preview.issues.map((issue, index) => <li key={issue.field + index}>{issue.message}</li>)}
      </ul>}
      {preview?.state === 'ready' && <>
        <div className="min-w-0 space-y-2 rounded-md border p-3">
          <p className="break-all font-mono text-xs">POST {preview.endpoint}</p>
          <pre aria-label="发送报文" className="max-h-64 max-w-full overflow-auto whitespace-pre-wrap break-all text-xs">
            {JSON.stringify(preview.payload, null, 2)}
          </pre>
        </div>
        {!attempted && <div className="space-y-2">
          <label className="flex items-start gap-2 text-xs leading-5">
            <input className="mt-1" type="checkbox" disabled={disabled || Boolean(busy)}
              checked={approved} onChange={event => setApproved(event.target.checked)} />
            我已核对这份报文，同意向 Noon 静态沙箱发送并使用项目接口额度。
          </label>
          <Button type="button" size="sm" disabled={!approved || disabled || Boolean(busy)} onClick={confirm}>发送沙箱校验</Button>
        </div>}
      </>}
      {busy && <p role="status" className="text-xs text-muted-foreground">
        {busy === 'confirm' ? '等待沙箱回执…' : '正在读取草稿及回执…'}
      </p>}
      {receipt && <div role="status" className="rounded-md border bg-muted/40 p-3 text-xs leading-5">
        <p className="font-medium">{receiptMessage(receipt)}</p>
        <p className="mt-1 text-muted-foreground">草稿 v{receipt.revision} · 回执仅供沙箱联调，最多保留 24 小时。</p>
      </div>}
      {notice && <p role="status" className="text-xs text-muted-foreground">{notice}</p>}
      {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
    </>}
  </Card>;
}
