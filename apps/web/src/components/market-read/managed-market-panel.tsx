'use client';

import { useEffect, useState } from 'react';
import { Archive, Clock3, History, ListRestart, RefreshCw, Store } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { SelectMenu } from '@/components/ui/select-menu';
import { formatDate } from '@/lib/utils';
import { SnapshotItems } from './market-read-panel';
import {
  availability, managedReason, managedRunLabel, scheduleMinutes,
  type ManagedCommand, type ManagedConnection, type ManagedRecord, type ManagedSetting,
} from './managed-market-model';
import { useManagedMarket } from './use-managed-market';
import { ManagedLinkDialog } from './managed-link-dialog';
import { linkRights, type ManagedLinkIntent } from './managed-market-model';

const connectionLabels = { active: '已启用', paused: '已停用', revoked: '已撤销' } as const;
const actionLabels = { pause: '停用连接', resume: '恢复连接', revoke: '撤销连接', schedule: '读取设置' } as const;
const outcomes = {
  pause: '此连接将停止手动和自动读取。恢复后保留手动模式。',
  resume: '恢复后仅可手动排队。此次操作不会发起平台读取。',
  revoke: '撤销后，ERP 将无法再通过此连接读取或查看快照。此操作不可恢复。平台侧授权请到卖家后台另行管理。',
  schedule: '修改后按新的间隔和自动读取设置运行。自动任务依赖服务端开关及后台处理进程。',
};

function When({ at }: { at: string }) {
  return <time className="tabular-nums" dateTime={at}>{formatDate(at)}</time>;
}

function SetupHelp({ disabled }: { disabled: boolean }) {
  return <div className="min-w-0 space-y-2 rounded-lg border border-dashed p-4 text-sm leading-6 text-muted-foreground">
    <h3 className="font-medium text-foreground">{disabled ? '多店铺同步尚未启用' : '当前账号暂无店铺连接'}</h3>
    <p>{disabled && '该功能默认关闭。管理员可在本机服务端开启多连接管理。'}店铺凭据只通过本机命令行加密导入，网页不接收凭据。</p>
    <details>
      <summary className="cursor-pointer font-medium text-foreground">查看本机配置说明</summary>
      <div className="mt-2 grid min-w-0 gap-2 [overflow-wrap:anywhere]">
        <p>在本机服务端设置 <code>MARKET_CONNECTIONS_ENABLED=1</code>，确保 API 和后台处理进程使用相同配置。</p>
        <p>在受信任的本机终端运行 <code>pnpm --filter server market:import</code>，按服务端说明导入连接。新连接默认停用。</p>
        <p>恢复后先手动排队核验。若要启用自动读取，服务端还需开启 <code>MARKET_CONNECTIONS_AUTOMATIC=1</code>。</p>
      </div>
    </details>
  </div>;
}

function ConnectionDialog({ connection, change, pending, automaticEnabled, close, apply }: {
  connection: ManagedConnection; change: ManagedSetting['operation']; pending: boolean; automaticEnabled: boolean;
  close(): void; apply(action: ManagedSetting): void;
}) {
  const [automatic, setAutomatic] = useState(connection.automatic);
  const [raw, setRaw] = useState(String(connection.intervalMinutes));
  const minutes = scheduleMinutes(raw);
  const [confirmed, setConfirmed] = useState(false);
  const allowAutomatic = automaticEnabled && Boolean(connection.verifiedAt);
  const settings = change === 'schedule';
  const revoke = change === 'revoke';
  const canApply = settings
    ? minutes !== null && (!automatic || allowAutomatic)
      && (connection.automatic !== automatic || connection.intervalMinutes !== minutes)
    : !revoke || confirmed;
  function confirm() {
    if (!canApply) return;
    if (change === 'schedule') {
      if (minutes !== null) apply({ operation: change, automatic, intervalMinutes: minutes });
    } else apply({ operation: change });
  }

  return <Dialog open onOpenChange={open => { if (!open) close(); }}>
    <DialogContent className="max-h-[90dvh] w-[calc(100%-2rem)] min-w-0 overflow-y-auto rounded-lg bg-card p-4 sm:p-6">
      <DialogHeader className="min-w-0 pr-5">
        <DialogTitle>{actionLabels[change]}</DialogTitle>
        <DialogDescription className="text-left leading-6">{outcomes[change]}</DialogDescription>
      </DialogHeader>
      <div className="min-w-0 space-y-1 rounded-md bg-muted/60 p-3 text-sm [overflow-wrap:anywhere]">
        <p className="font-medium">{connection.name}</p>
        <p className="text-muted-foreground">{connection.scope}</p>
        <p className="text-xs text-muted-foreground">连接版本 {connection.revision} · {connection.id.slice(0, 8)}</p>
      </div>
      {pending && <p className="text-sm leading-6 text-destructive">修改配置会取消该连接尚未结束的读取任务。</p>}
      {settings && <div className="grid min-w-0 gap-3 text-sm">
        <label className="grid min-w-0 gap-1">
          <span className="font-medium">读取间隔（分钟）</span>
          <Input value={raw} onChange={event => setRaw(event.target.value)} inputMode="numeric" maxLength={4}
            aria-invalid={minutes === null} aria-describedby="managed-read-interval" />
        </label>
        <p id="managed-read-interval" className={minutes === null ? 'text-destructive' : 'text-muted-foreground'}>
          请输入 15 至 1440 之间的整数。实际时间还受平台限流影响。
        </p>
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={automatic} disabled={!allowAutomatic && !automatic}
            onChange={event => setAutomatic(event.target.checked)} />
          启用自动读取
        </label>
        {!allowAutomatic && <p className="text-xs leading-5 text-muted-foreground">
          {!automaticEnabled ? '服务端未开启自动读取。' : '请先完成一次成功的手动读取。'}
        </p>}
      </div>}
      {revoke && <label className="flex items-start gap-2 text-sm leading-6">
        <input type="checkbox" className="mt-1" checked={confirmed} onChange={e => setConfirmed(e.target.checked)} />
        我已确认店铺和范围，了解撤销后无法恢复
      </label>}
      <DialogFooter className="gap-2">
        <Button type="button" variant="outline" onClick={close}>取消</Button>
        <Button type="button" variant={revoke ? 'destructive' : 'default'} disabled={!canApply} onClick={confirm}>
          {settings ? '保存设置' : '确认' + actionLabels[change].slice(0, 2)}
        </Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}

type LinkControls = { owner: string; linkProduct(selection: ManagedLinkIntent): void; accountChanged(): void };

function Snapshots({ record, owner, busy, linkProduct, accountChanged }: LinkControls & { record: ManagedRecord; busy: boolean }) {
  const [selected, setSelected] = useState<string | null>(null);
  const latest = record.lastRead;
  const complete = record.lastComplete;
  const [showFull, setShowFull] = useState(false);
  const canCompare = Boolean(complete && (latest?.at !== complete.at || latest?.coverage === 'partial'));
  const previous = showFull && canCompare;
  const snapshot = previous ? complete : latest;
  const failed = record.runs[0]?.status === 'failed';
  return <Card className="min-w-0 space-y-3 p-4 sm:p-5">
    <header className="flex min-w-0 flex-wrap items-center justify-between gap-2">
      <h3 className="flex items-center gap-2 font-semibold">
        <Archive className="h-4 w-4 text-primary" aria-hidden="true" />{previous ? '上次完整快照' : '最近快照'}
      </h3>
      {canCompare && <Button type="button" variant="outline" size="sm" onClick={() => setShowFull(value => !value)}>
        {previous ? '回到最近快照' : '查看上次完整快照'}
      </Button>}
    </header>
    {snapshot ? <>
      <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        <Badge variant={snapshot.coverage === 'complete' ? 'success' : 'warning'}>
          {snapshot.coverage === 'complete' ? '本范围读取完成' : '部分读取'}
        </Badge>
        <When at={snapshot.at} /> · {snapshot.rows.length} 条记录
      </div>
      {failed && <p className="text-sm leading-6 text-muted-foreground">最近任务失败，仍保留此前取得的快照。</p>}
      {snapshot.coverage === 'partial' && <p className="rounded-md bg-muted px-3 py-2 text-sm leading-6 text-muted-foreground">
        结果可能受读取上限或缺失记录影响。未返回的库存不能按零处理。
      </p>}
      {previous && <p className="text-xs text-muted-foreground">历史快照仅供查看。请返回最近快照核对商品关联。</p>}
      <div className="max-h-[36rem] min-w-0 overflow-y-auto">
        <SnapshotItems snapshot={snapshot} extra={previous || !record.latestRunId || !record.links ? undefined : rowKey => {
          const { link, canLink, canUnlink, missing } = linkRights(record, rowKey, previous);
          return <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 pt-1">
            {link && <div className="min-w-0 text-xs leading-5 [overflow-wrap:anywhere]">
              <p className="font-medium">已关联 · {link.productTitle}</p>
              <p className="text-muted-foreground">{link.variantLabel ?? (link.variantKey ? '原规格需核对' : '单规格')} · 关联版本 {link.productRevision}</p>
              {link.changed && <p className="text-destructive">商品或规格已变化，请重新核对。</p>}
            </div>}
            {!link && missing && <span className="text-xs text-muted-foreground">平台未确认该行，暂不能关联。</span>}
            {(canLink || canUnlink) && <Button type="button" size="sm" variant="outline" disabled={busy}
              aria-label={(canUnlink ? '解除关联 ' : '关联商品库 ') + rowKey} onClick={() => setSelected(rowKey)}>
              {canUnlink ? '解除关联' : '关联商品库'}
            </Button>}
          </div>;
        }} />
      </div>
      {selected && !previous && !busy && <ManagedLinkDialog key={selected} record={record} owner={owner} rowKey={selected}
        accountChanged={accountChanged} close={() => setSelected(null)} submit={selection => {
          setSelected(null);
          linkProduct(selection);
        }} />}
    </> : <p className="text-sm leading-6 text-muted-foreground">
      {record.connection.status === 'revoked' ? '连接已撤销，快照不可用。' : '此范围尚未取得可查看的快照。'}
    </p>}
  </Card>;
}

function Runs({ record }: { record: ManagedRecord }) {
  return <Card className="min-w-0 space-y-3 p-4 sm:p-5">
    <h3 className="flex items-center gap-2 font-semibold"><History className="h-4 w-4 text-primary" aria-hidden="true" />任务记录</h3>
    <p className="text-xs leading-5 text-muted-foreground">最多显示最近 20 次任务，时间按本机时区显示。</p>
    {record.runs.length ? <ol className="max-h-[36rem] divide-y overflow-y-auto" aria-label="店铺读取任务">
      {record.runs.map(run => <li key={run.id} className="space-y-1.5 py-3 text-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Badge variant={run.status === 'failed' ? 'destructive' : run.status === 'partial' ? 'warning' : 'secondary'}>
            {managedRunLabel(run.status)}
          </Badge>
          <span className="text-xs text-muted-foreground">{run.trigger === 'manual' ? '手动' : '自动'} · 已尝试 {run.attempts} 次</span>
        </div>
        {run.reason && <p className="text-sm">{managedReason(run.reason)}</p>}
        <p className="text-xs text-muted-foreground">创建于 <When at={run.createdAt} /></p>
        {run.finishedAt && <p className="text-xs text-muted-foreground">结束于 <When at={run.finishedAt} /></p>}
      </li>)}
    </ol> : <p className="text-sm text-muted-foreground">暂无任务记录。</p>}
  </Card>;
}

function ConnectionView({ record, automaticEnabled, busy, retryId, execute, refresh, lookup, owner, linkProduct, accountChanged }: LinkControls & {
  record: ManagedRecord; automaticEnabled: boolean; busy: boolean; retryId: string | null;
  execute(command: ManagedCommand): void; refresh(): void; lookup(): void;
}) {
  const [dialog, setDialog] = useState<ManagedSetting['operation'] | null>(null);
  const [clock, setClock] = useState(() => Date.now());
  const [secureContext, setSecureContext] = useState(true);
  const { connection } = record;
  const { canRead, pending, cooldown } = availability(record, clock);
  const active = connection.status === 'active';
  const revoked = connection.status === 'revoked';
  useEffect(() => {
    if (!cooldown) return;
    const timer = window.setTimeout(() => setClock(Date.now()), Math.min(15, cooldown) * 1000);
    return () => window.clearTimeout(timer);
  }, [clock, cooldown]);
  function read() {
    if (!canRead || busy) return;
    if (!retryId && !globalThis.crypto?.randomUUID) { setSecureContext(false); return; }
    execute({ operation: 'read', requestId: retryId ?? crypto.randomUUID() });
  }
  const automatic = !connection.automatic ? '手动读取' : !active || !automaticEnabled || !connection.verifiedAt
    ? '已设置自动读取，暂未生效' : '已设置自动读取';
  return <>
    <Card className="min-w-0 space-y-4 p-4 sm:p-5">
      <header className="flex min-w-0 flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1 [overflow-wrap:anywhere]">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <h3 className="min-w-0 text-lg font-semibold">{connection.name}</h3>
            <Badge variant={active ? 'success' : 'secondary'}>{connectionLabels[connection.status]}</Badge>
          </div>
          <p className="text-sm leading-6 text-muted-foreground">{connection.scope}</p>
          <p className="text-xs text-muted-foreground">版本 {connection.revision} · 更新于 <When at={connection.updatedAt} /></p>
        </div>
        <div className="flex min-w-0 flex-wrap gap-2">
          {active && retryId && <Button type="button" size="sm" variant="outline" disabled={busy} onClick={lookup}>查询原回执</Button>}
          {active && <Button type="button" size="sm" disabled={!canRead || busy} onClick={read}>
            <ListRestart className="h-4 w-4" aria-hidden="true" />{retryId ? '用原请求重试' : '手动排队'}
          </Button>}
          <Button type="button" size="sm" variant="outline" disabled={busy} onClick={refresh}>
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />刷新状态
          </Button>
        </div>
      </header>
      {!secureContext && <p role="alert" className="text-sm text-destructive">请使用安全的本机地址重新打开页面后再排队。</p>}
      {!revoked && <dl className="grid min-w-0 gap-3 border-y py-3 text-sm sm:grid-cols-3">
        <div><dt className="text-xs text-muted-foreground">当前连接验证</dt>
          <dd className="mt-1">{connection.verifiedAt ? <>上次验证 <When at={connection.verifiedAt} /></> : '尚未验证'}</dd></div>
        <div><dt className="text-xs text-muted-foreground">读取方式</dt>
          <dd className="mt-1">{automatic}</dd>
          <dd className="mt-1 text-xs text-muted-foreground">间隔 {connection.intervalMinutes} 分钟</dd>
        </div>
        <div><dt className="text-xs text-muted-foreground">排队状态</dt>
          <dd className="mt-1">{!active ? '恢复后可手动排队' : pending ? '有任务尚未结束' : cooldown ? '约 ' + Math.ceil(cooldown / 60) + ' 分钟后可排队' : '可手动排队'}</dd>
        </div>
      </dl>}
      {active && <p className="flex items-start gap-2 text-xs leading-5 text-muted-foreground">
        <Clock3 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        <span>排队后由后台执行。刷新状态只查看 ERP 记录。{!automaticEnabled ? '服务端未开启自动读取。' : !connection.verifiedAt ? '开启自动读取前，请先手动核验。' : ''}</span>
      </p>}
      {!revoked && <div className="flex flex-wrap gap-2">
        {active && <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => setDialog('schedule')}>读取设置</Button>}
        <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => setDialog(active ? 'pause' : 'resume')}>
          {active ? '停用连接' : '恢复连接'}
        </Button>
        <Button type="button" variant="ghost" size="sm" className="text-destructive" disabled={busy} onClick={() => setDialog('revoke')}>撤销连接</Button>
      </div>}
    </Card>
    <div className="grid min-w-0 items-start gap-4 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
      <Snapshots key={record.latestRunId ?? 'legacy'} record={record} busy={busy} owner={owner}
        linkProduct={linkProduct} accountChanged={accountChanged} />
      <Runs record={record} />
    </div>
    {dialog && !busy && <ConnectionDialog change={dialog} connection={connection} pending={pending}
      automaticEnabled={automaticEnabled} close={() => setDialog(null)} apply={action => { setDialog(null); execute(action); }} />}
  </>;
}

export function ManagedMarketPanel() {
  const { data, busy, error, message, retryId, reload, select, execute, lookup, linkProduct } = useManagedMarket();
  const directory = data?.directory;
  const record = data?.record;
  return <div className="min-w-0 space-y-4">
    <Card className="min-w-0 space-y-3 p-4 sm:p-5">
      <header className="flex min-w-0 flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <h2 className="flex items-center gap-2 text-xl font-semibold tracking-tight"><Store className="h-5 w-5 text-primary" aria-hidden="true" />多店铺同步</h2>
          <p className="text-sm leading-6 text-muted-foreground">按店铺连接核对读取范围和任务。不会修改平台价格、库存或商品资料。</p>
        </div>
        <Button type="button" variant="outline" size="sm" disabled={busy} onClick={reload}>
          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />刷新连接列表
        </Button>
      </header>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {directory && (!directory.enabled || !directory.connections.length) && <SetupHelp disabled={!directory.enabled} />}
      {directory?.enabled && directory.connections.length > 0 && <div className="flex min-w-0 flex-wrap items-center gap-3">
        <SelectMenu value={record?.connection.id ?? ''} ariaLabel="选择店铺连接" placeholder="选择店铺连接"
          className="w-full sm:w-80" menuClassName="max-w-full" disabled={busy}
          searchable={directory.connections.length > 5} searchPlaceholder="按名称或范围查找"
          options={directory.connections.map(item => ({
            value: item.id, label: item.name, description: item.scope + ' · ' + item.id.slice(0, 8), badge: connectionLabels[item.status],
          }))}
          onChange={id => {
            const connection = directory.connections.find(item => item.id === id);
            if (connection) select(connection);
          }} />
        <span className="text-xs text-muted-foreground">共 {directory.connections.length} 个连接 · 仅 ERP 主账号</span>
      </div>}
      {busy && <p role="status" className="text-sm text-muted-foreground">正在核对当前账号和连接…</p>}
      {!busy && message && <p role="status" className="rounded-md bg-muted px-3 py-2 text-sm">{message}</p>}
    </Card>
    {record && directory && <ConnectionView key={data.owner + ':' + record.connection.id + ':' + record.connection.revision} record={record}
      owner={data.owner} linkProduct={linkProduct} accountChanged={reload}
      automaticEnabled={directory.automaticEnabled} busy={busy} retryId={retryId} execute={execute} lookup={lookup} refresh={() => select(record.connection)} />}
  </div>;
}
