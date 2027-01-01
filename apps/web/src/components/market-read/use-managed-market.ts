'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '@/lib/api';
import { loadDashboardSession } from '@/lib/dashboard-session';
import { ownAccount } from './market-read-model';
import {
  actionRequest, availability, connectionsPath, managedDirectory, managedReadReceipt, managedRecord, managedRunLabel, managedSettingsReceipt,
  completedLink, managedLinkRequest, matchingLinkReceipt, managedReceiptLookup, receiptResponse,
  type ManagedCommand, type ManagedConnection, type ManagedDirectory, type ManagedLinkIntent, type ManagedRecord,
} from './managed-market-model';

type Loaded = { owner: string; directory: ManagedDirectory; record: ManagedRecord | null };
type View = { kind: 'checking' } | { kind: 'failed'; error: string } | { kind: 'ready'; data: Loaded };
type Bound = { owner: string; id: string; revision: number };
type Retry = Bound & { requestId: string };
type Task = { kind: 'list' } | { kind: 'select'; from: Loaded; connection: ManagedConnection }
  | { kind: 'action'; from: Loaded; command: ManagedCommand }
  | { kind: 'lookup'; from: Loaded; original: Retry }
  | { kind: 'link'; from: Loaded; selection: ManagedLinkIntent };

function matches(bound: Bound | null, owner: string, record: ManagedRecord | null) {
  return bound && bound.owner === owner && bound.id === record?.connection.id
    && bound.revision === record.connection.revision;
}

const sessionError = '请使用 ERP 主账号登录，或重新检查当前会话。';
const changed = '当前账号或连接已变化，请重新查看店铺列表。';
const unavailable = '暂时无法确认多店铺同步状态，请重新检查连接。';

export function useManagedMarket() {
  const [view, setView] = useState<View>({ kind: 'checking' });
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [retry, setRetry] = useState<Retry | null>(null);
  const active = useRef<AbortController | null>(null);

  const request = useCallback(async (task: Task) => {
    if (active.current && task.kind !== 'list') return;
    active.current?.abort();
    const current = new AbortController();
    active.current = current;
    const { signal } = current;
    const options = { signal, cache: 'no-store', noCache: true, noAuthRedirect: true, redirect: 'error', timeoutMs: 12_000 } as const;
    const check = () => loadDashboardSession(options).then(ownAccount);
    const fail = (error: string) => {
      if (signal.aborted) return;
      setView({ kind: 'failed', error });
      setMessage('');
    };
    setMessage('');
    setBusy(true);
    if (task.kind === 'list') setView({ kind: 'checking' });
    else if (task.kind === 'select' && task.from.record?.connection.id !== task.connection.id) {
      setView({ kind: 'ready', data: { ...task.from, record: null } });
    }
    try {
      const owner = await check();
      if (signal.aborted) return;
      if (!owner || (task.kind !== 'list' && task.from.owner !== owner)) {
        setRetry(null);
        fail(owner ? changed : sessionError);
        return;
      }
      const config = { ...options, headers: { 'x-catalog-owner-id': owner } };
      if (task.kind === 'list') {
        const res = await api.get<unknown>(connectionsPath, config);
        if (signal.aborted) return;
        const directory = res.code === 1 ? managedDirectory(res.data) : null;
        if (!directory) { fail(unavailable); return; }
        if (await check() !== owner) { fail(changed); return; }
        if (signal.aborted) return;
        setRetry(previous => previous && previous.owner === owner
          && directory.connections.some(item => item.id === previous.id && item.revision === previous.revision && item.status === 'active')
          ? previous : null);
        setView({ kind: 'ready', data: { owner, directory, record: null } });
        return;
      }

      const from = task.from;
      const selected = task.kind === 'select' ? task.connection : from.record?.connection;
      if (!selected || !from.directory.enabled || !from.directory.connections.some(item => item.id === selected.id)) {
        fail(changed); return;
      }
      let notice = '';
      let revision = selected.revision;
      let linkAccepted = false;
      if (task.kind === 'lookup') {
        if (!matches(task.original, owner, from.record)) { fail(changed); return; }
        const path = managedReceiptLookup(selected, task.original.requestId);
        if (!path) { fail(changed); return; }
        const result = await api.get<unknown>(path, config);
        if (signal.aborted) return;
        if (await check() !== owner) { fail(changed); return; }
        if (signal.aborted) return;
        const reply = result.code === 1 ? receiptResponse(result.data) : null;
        if (reply?.run) {
          setRetry(null);
          notice = '已找到原任务 · ' + managedRunLabel(reply.run.status) + '。查询未再次排队。';
        } else {
          notice = reply ? '尚未找到原任务。查询未再次排队，稍后可用相同编号重试。' : '暂时无法核对回执。查询未再次排队。';
        }
      }
      if (task.kind === 'link') {
        const link = from.record && managedLinkRequest(from.record, task.selection);
        if (!link) { fail(changed); return; }
        const res = await api.post<unknown>(link.path, link.body, config);
        if (signal.aborted) return;
        if (await check() !== owner) { fail(changed); return; }
        if (signal.aborted) return;
        linkAccepted = res.code === 1 && matchingLinkReceipt(res.data, task.selection);
        setView({ kind: 'ready', data: { ...from, record: null } });
      }
      if (task.kind === 'action') {
        const { command } = task;
        const action = actionRequest(selected, command, from.directory.automaticEnabled);
        if (!action || (command.operation === 'read' && (!from.record || !availability(from.record, Date.now()).canRead))) {
          setMessage('当前连接暂不支持这项操作，请刷新状态后再试。');
          return;
        }
        if (command.operation === 'read') {
          setRetry({ owner, id: selected.id, revision, requestId: command.requestId });
        }
        const res = await api.post<unknown>(action.path, action.body, config);
        if (signal.aborted) return;
        if (await check() !== owner) { fail(changed); return; }
        if (signal.aborted) return;
        if (command.operation === 'read') {
          const queued = res.code === 1 ? managedReadReceipt(res.data) : null;
          if (queued) {
            setRetry(null);
            notice = (queued.reused ? '已找到原任务' : '已收到任务回执') + ' · ' + managedRunLabel(queued.run.status);
          } else {
            notice = '暂未确认排队结果。可以先查询原回执，不会重复排队。';
          }
        } else {
          const updated = res.code === 1 ? managedSettingsReceipt(res.data, selected, command) : null;
          if (updated) {
            revision = updated.revision;
            setRetry(null);
            notice = {
              pause: '已停用此连接。恢复后需要重新开启自动读取。',
              resume: '已恢复连接，当前仅手动读取。',
              revoke: '已撤销此连接，无法从页面恢复。',
              schedule: '已更新读取设置。',
            }[command.operation];
          } else {
            notice = '设置结果未确认。请核对当前版本、连接状态和自动读取设置。';
          }
        }
        // A revoked or reconfigured connection may not keep the old card on screen.
        setView({ kind: 'ready', data: { ...from, record: null } });
      }

      const res = await api.get<unknown>(connectionsPath + '/' + selected.id, config);
      if (signal.aborted) return;
      const record = res.code === 1 ? managedRecord(res.data, selected.id) : null;
      if (await check() !== owner) { fail(changed); return; }
      if (signal.aborted) return;
      if (!record || record.connection.revision < revision) { fail(changed); return; }
      if (task.kind === 'link') {
        notice = linkAccepted && completedLink(record, task.selection)
          ? task.selection.operation === 'link' ? '已关联到 ERP 商品库。' : '已解除商品库关联。'
          : '关联结果未确认。请刷新当前连接，核对快照、商品版本和已有的关联。';
      }
      if (record.connection.revision !== revision) notice = '此连接的配置已更新，请重新核对读取范围和状态。';
      setRetry(previous => {
        if (!previous || previous.id !== record.connection.id) return previous;
        return matches(previous, owner, record) && record.connection.status === 'active' ? previous : null;
      });
      const directory = {
        ...from.directory, connections: from.directory.connections.map(item => item.id === selected.id ? record.connection : item),
      };
      setView({ kind: 'ready', data: { owner, directory, record } });
      setMessage(notice);
    } catch {
      fail(task.kind === 'action' || task.kind === 'link' ? '请求结果未确认。请重新查看当前连接和历史记录，避免重复操作。' : unavailable);
    } finally {
      if (active.current === current) { active.current = null; setBusy(false); }
    }
  }, []);

  useEffect(() => {
    const reload = () => { if (document.visibilityState !== 'hidden') void request({ kind: 'list' }); };
    const hide = () => {
      active.current?.abort();
      active.current = null;
      setBusy(false);
      setView({ kind: 'checking' });
      setMessage('');
    };
    const visible = () => {
      if (document.visibilityState === 'hidden') hide();
      else reload();
    };
    reload();
    document.addEventListener('visibilitychange', visible);
    window.addEventListener('pagehide', hide);
    window.addEventListener('pageshow', reload);
    window.addEventListener('focus', reload);
    return () => {
      document.removeEventListener('visibilitychange', visible);
      window.removeEventListener('pagehide', hide);
      window.removeEventListener('pageshow', reload);
      window.removeEventListener('focus', reload);
      active.current?.abort();
      active.current = null;
    };
  }, [request]);

  const data = view.kind === 'ready' ? view.data : null;
  const reload = () => { if (!active.current) void request({ kind: 'list' }); };
  const select = (connection: ManagedConnection) => {
    if (data) void request({ kind: 'select', from: data, connection });
  };
  const execute = (command: ManagedCommand) => {
    if (data?.record) void request({ kind: 'action', from: data, command });
  };
  const linkProduct = (selection: ManagedLinkIntent) => {
    if (data?.record) void request({ kind: 'link', from: data, selection });
  };
  const lookup = () => {
    if (data && retry && matches(retry, data.owner, data.record)) {
      void request({ kind: 'lookup', from: data, original: retry });
    }
  };
  const retryId = data && retry && matches(retry, data.owner, data.record) ? retry.requestId : null;
  return { data, busy, error: view.kind === 'failed' ? view.error : '', message, retryId, reload, select, execute, lookup, linkProduct };
}
