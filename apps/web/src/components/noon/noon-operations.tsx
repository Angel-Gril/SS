
'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import type { NoonStatus } from 'shared/noon';
import { NoonMarketplaceReads, type NoonReadAction } from './marketplace-reads';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { api } from '@/lib/api';
import { NoonBatchReads } from './noon-batch-reads';

const instructions = '在 Noon API Users 为自有店铺创建服务账号，按 .env.example 配置服务端 JSON 的绝对路径和主账号。';
export function NoonOperations({ action, allowed }: { action: NoonReadAction; allowed?: NoonReadAction[] }) {
  const [status, setStatus] = useState<NoonStatus | null>(null);
  const [reload, setReload] = useState(0);
  const [error, setError] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    setError(''); setStatus(null);
    void api.get<NoonStatus>('/api/noon/status', { signal: controller.signal, noCache: true })
      .then(res => {
        if (controller.signal.aborted) return;
        if (res.code === 1 && res.data) setStatus(res.data);
        else setError(res.msg || '没有取得 Noon 配置');
      }).catch(() => { if (!controller.signal.aborted) setError('暂时无法读取 Noon 配置'); });
    return () => controller.abort();
  }, [reload]);
  if (!status || status.mode === 'off') return <Card className="min-w-0 space-y-3 p-4 sm:p-6">
    <h2 className="font-semibold">{error ? '读取配置失败' : status ? '连接自有 Noon 店铺' : '正在读取连接配置…'}</h2>
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    {status && <p className="text-sm leading-6 text-muted-foreground">{instructions} 商品准备可先在商品库完成。</p>}
    {(error || status) && <div className="flex flex-wrap gap-2">
      <Button variant="outline" size="sm" onClick={() => setReload(v => v + 1)}>刷新配置</Button>
      <Button variant="outline" size="sm" asChild><Link href="/shops/noon">连接说明</Link></Button>
    </div>}
  </Card>;
  return <>
    <NoonMarketplaceReads mode={status.mode} initialAction={action} allowedActions={allowed} />
    {(action === 'offer' || action === 'warehouses') && <NoonBatchReads mode={status.mode} stock={action === 'warehouses'} />}
  </>;
}
