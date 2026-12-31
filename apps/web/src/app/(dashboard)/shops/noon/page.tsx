'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowUpRight, ClipboardCheck, Loader2, Radio, RefreshCw } from 'lucide-react';
import type { NoonStatus } from 'shared/noon';
import { NoonDraftPreflight } from '@/components/noon/draft-preflight';
import { NoonMarketplaceReads } from '@/components/noon/marketplace-reads';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { api } from '@/lib/api';

const modeNames = { off: '未配置', sandbox: '官方沙箱', 'live-readonly': '正式只读' };

export default function NoonShopsPage() {
  const [status, setStatus] = useState<NoonStatus | null>(null);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);
  const [remote, setRemote] = useState(true);

  useEffect(() => {
    const controller = new AbortController();
    setError('');
    setStatus(null);
    api.get<NoonStatus>('/api/noon/status', { signal: controller.signal, noCache: true, cache: 'no-store' })
      .then(response => {
        if (controller.signal.aborted) return;
        if (response.code === 1 && response.data) setStatus(response.data);
        else setError(response.msg || '未能读取 Noon 配置');
      })
      .catch(() => { if (!controller.signal.aborted) setError('暂时无法读取 Noon 配置，请稍后再试'); });
    return () => controller.abort();
  }, [reload]);

  return <div className="min-w-0 space-y-5">
    <header className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-semibold tracking-tight">Noon 店铺</h1>
          {status && <Badge variant={status.mode === 'off' ? 'secondary' : 'warning'}>{modeNames[status.mode]}</Badge>}
        </div>
        <p className="mt-1.5 text-sm leading-6 text-muted-foreground">管理 Noon 官方 API 的本地连接，或进入 Noon 工作区准备销售站点的刊登资料。</p>
      </div>
      <div className="flex flex-wrap gap-2">
      <Button size="sm" asChild><Link href="/noon/listings">打开 Noon 工作区 <ArrowUpRight className="h-4 w-4" /></Link></Button>
      <Button variant="outline" size="sm" asChild>
        <a href="https://noon-docs.noonpartners.dev/docs/getting-started/intro" target="_blank" rel="noopener noreferrer">Noon API 文档 <ArrowUpRight className="h-4 w-4" /></a>
      </Button>
      </div>
    </header>

    {error ? <div role="alert" className="flex flex-wrap items-center gap-3 text-sm text-destructive">
      {error}<Button variant="outline" size="sm" onClick={() => setReload(v => v + 1)}><RefreshCw className="h-4 w-4" />重试</Button>
    </div> : !status ? <p role="status" className="flex items-center gap-2 text-sm"><Loader2 className="h-4 w-4 animate-spin" />正在读取配置…</p> : <>
      <nav className="flex w-fit max-w-full flex-wrap gap-1 rounded-lg bg-muted p-1" aria-label="Noon 工作区">
        <Button size="sm" variant={remote ? 'ghost' : 'default'} aria-pressed={!remote} onClick={() => setRemote(false)}>
          <ClipboardCheck className="h-4 w-4" />简版店铺预检
        </Button>
        <Button size="sm" variant={remote ? 'default' : 'ghost'} aria-pressed={remote} onClick={() => setRemote(true)}>
          <Radio className="h-4 w-4" />平台查询
        </Button>
      </nav>
      <div hidden={remote}><NoonDraftPreflight /></div>
      {remote && (status.mode === 'off' ?
        <Card className="space-y-4 p-5 sm:p-6">
          <h2 className="font-semibold">连接自有 Noon 店铺</h2>
          <ol className="list-decimal space-y-2 pl-5 text-sm leading-6 text-muted-foreground">
            <li>在 <a href="https://access.noon.partners/en/api-access" className="text-primary underline" target="_blank" rel="noopener noreferrer">Noon API Users</a> 为自有项目创建服务账号，按需授予读取权限。</li>
            <li>将 JSON 文件放在本机仓库外，按服务端环境模板配置文件路径、ERP 主账号 ID 和读取环境。请勿向他人发送私钥。</li>
            <li>重启本地 API 后刷新配置。官方沙箱也使用正式身份服务，并计入项目额度。</li>
          </ol>
          <p className="text-xs leading-5 text-muted-foreground">多卖家托管需 Noon 批准的 OAuth 授权。本页暂不接受第三方店铺授权或凭据上传。</p>
          <Button variant="outline" onClick={() => setReload(v => v + 1)}><RefreshCw className="h-4 w-4" />刷新配置</Button>
        </Card> : <NoonMarketplaceReads mode={status.mode} />)}
    </>}
  </div>;
}
