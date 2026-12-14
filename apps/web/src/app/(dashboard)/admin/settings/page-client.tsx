'use client';

import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Loader2,
  RefreshCw,
  Settings as SettingsIcon,
  Wrench,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { toast } from '@/components/ui/use-toast';
import { ExtensionAccessAdminControls } from '@/components/admin/extension-access-admin-controls';
import { ExtensionHotConfigCard } from '@/components/admin/extension-hot-config-card';
import { ExtensionSimpleQuotaControls } from '@/components/admin/extension-simple-quota-controls';
import { ACCESS_EXTRA_FLAGS, TENANT_POLICY_KEY } from '@/components/admin/extension-access-state.mjs';
import { AiSettingsPanel } from '@/components/admin/settings/ai-settings-panel';
import { AuthSettingsPanel } from '@/components/admin/settings/auth-settings-panel';
import { BackupSettingsPanel } from '@/components/admin/settings/backup-settings-panel';
import {
  DAILY_FEATURE_KEYS,
  DAILY_MAINTENANCE_KEYS,
  DailyQuickSwitches,
  OpsToolsQuickBar,
} from '@/components/admin/settings/daily-quick-switches';
import {
  AutoSyncSettingsPanel,
  GenericGroupPanel,
  ListingSettingsPanel,
} from '@/components/admin/settings/ops-panels';
import { UploadSettingsPanel } from '@/components/admin/settings/upload-settings-panel';
import {
  BACKUP_REQUEST_TIMEOUT_MS,
  GROUP_ORDER,
  HIDDEN_CONFIG_KEYS,
  REQUIRED_CONFIG_KEYS,
  VISIBLE_CONFIG_GROUPS,
  getResponseErrorCode,
  withAbortableSettingsRequest,
  withSettingsRequestTimeout,
  type AiUsageDiagnostics,
  type BackupStatus,
  type ConfigRefreshOptions,
  type IntegrationStatusResponse,
  type RuntimeSelections,
  type RuntimeSelectionsRequestState,
  type SystemConfig,
} from '@/components/admin/settings/types';
import { api } from '@/lib/api';

const DAILY_INLINE_KEYS = new Set([...DAILY_MAINTENANCE_KEYS, ...DAILY_FEATURE_KEYS]);

export default function AdminSettingsPage() {
  const [configs, setConfigs] = useState<SystemConfig[]>([]);
  const [backupStatus, setBackupStatus] = useState<BackupStatus | null>(null);
  const [aiUsage, setAiUsage] = useState<AiUsageDiagnostics | null>(null);
  const [runtimeSelections, setRuntimeSelections] = useState<RuntimeSelections | null>(null);
  const [runtimeSelectionsRequestState, setRuntimeSelectionsRequestState] =
    useState<RuntimeSelectionsRequestState>('loading');
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<Record<string, string>>({});
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const [runningBackup, setRunningBackup] = useState(false);
  const refreshRequestRef = useRef(0);
  const saveInFlightRef = useRef<Promise<void>>(Promise.resolve());

  useEffect(() => {
    fetchConfigs({ showInitialLoader: true });
  }, []);

  function applyConfigRows(
    rows: SystemConfig[],
    options: Pick<ConfigRefreshOptions, 'savedDraftValues' | 'preserveEditing'> = {},
  ) {
    const filtered = rows.filter((c) => {
      if (!VISIBLE_CONFIG_GROUPS.has(c.group)) return false;
      return !HIDDEN_CONFIG_KEYS.has(c.key);
    });
    setConfigs(filtered);
    const map: Record<string, string> = {};
    filtered.forEach((c) => {
      map[c.key] = c.value;
    });
    if (options.preserveEditing) {
      setEditing((current) => {
        const next = { ...map };
        filtered.forEach((cfg) => {
          if (Object.prototype.hasOwnProperty.call(current, cfg.key)) {
            next[cfg.key] = current[cfg.key]!;
          }
        });
        return next;
      });
    } else if (!options.savedDraftValues) {
      setEditing(map);
    } else {
      setEditing((current) => {
        const next = { ...current };
        filtered.forEach((cfg) => {
          const isNewConfig = !Object.prototype.hasOwnProperty.call(current, cfg.key);
          const savedDraftUnchanged = Object.prototype.hasOwnProperty.call(options.savedDraftValues!, cfg.key)
            && current[cfg.key] === options.savedDraftValues![cfg.key];
          if (isNewConfig || savedDraftUnchanged) next[cfg.key] = cfg.value;
        });
        return next;
      });
    }
    return filtered;
  }

  async function fetchConfigs(options: ConfigRefreshOptions = {}) {
    const {
      showInitialLoader = false,
      savedDraftValues,
      preserveEditing = false,
    } = options;
    const requestId = ++refreshRequestRef.current;
    const isCurrentRequest = () => requestId === refreshRequestRef.current;
    if (showInitialLoader) setLoading(true);
    setRuntimeSelectionsRequestState('loading');
    let runtimeRequestHandled = false;
    try {
      const [configResult, backupResult, aiUsageResult, integrationResult] = await Promise.allSettled([
        withSettingsRequestTimeout(api.get<SystemConfig[]>('/api/admin/system-config')),
        withSettingsRequestTimeout(api.get<BackupStatus>('/api/admin/ops/backup-status')),
        withSettingsRequestTimeout(api.get<AiUsageDiagnostics>('/api/admin/system-config/ai-usage/summary')),
        withSettingsRequestTimeout(api.get<IntegrationStatusResponse>('/api/admin/system-status/integrations')),
      ]);
      if (!isCurrentRequest()) return;

      const configRes = configResult.status === 'fulfilled' ? configResult.value : null;
      const backupRes = backupResult.status === 'fulfilled' ? backupResult.value : null;
      const aiUsageRes = aiUsageResult.status === 'fulfilled' ? aiUsageResult.value : null;
      const integrationRes = integrationResult.status === 'fulfilled' ? integrationResult.value : null;

      if (backupRes?.code === 1 && backupRes.data) setBackupStatus(backupRes.data);
      if (aiUsageRes?.code === 1 && aiUsageRes.data) setAiUsage(aiUsageRes.data);
      if (integrationRes?.code === 1 && integrationRes.data?.runtimeSelections) {
        setRuntimeSelections(integrationRes.data.runtimeSelections);
        setRuntimeSelectionsRequestState('ready');
      } else {
        setRuntimeSelections(null);
        setRuntimeSelectionsRequestState('error');
      }
      runtimeRequestHandled = true;

      const applyOptions = { savedDraftValues, preserveEditing };
      if (configRes?.code === 1 && configRes.data) {
        const filtered = applyConfigRows(configRes.data, applyOptions);
        const hasRequiredKeys = REQUIRED_CONFIG_KEYS.every((key) =>
          filtered.some((cfg) => cfg.key === key),
        );
        if (!hasRequiredKeys) {
          await withAbortableSettingsRequest((signal) => (
            api.post('/api/admin/system-config/seed', {}, { signal })
          ));
          if (!isCurrentRequest()) return;
          const res2 = await withSettingsRequestTimeout(api.get<SystemConfig[]>('/api/admin/system-config'));
          if (!isCurrentRequest()) return;
          if (res2.code === 1 && res2.data) applyConfigRows(res2.data, applyOptions);
        }
      } else if (configRes?.code === 0) {
        await withAbortableSettingsRequest((signal) => (
          api.post('/api/admin/system-config/seed', {}, { signal })
        ));
        if (!isCurrentRequest()) return;
        const res2 = await withSettingsRequestTimeout(api.get<SystemConfig[]>('/api/admin/system-config'));
        if (!isCurrentRequest()) return;
        if (res2.code === 1 && res2.data) applyConfigRows(res2.data, applyOptions);
      }
    } catch {
      if (isCurrentRequest() && !runtimeRequestHandled) {
        setRuntimeSelections(null);
        setRuntimeSelectionsRequestState('error');
      }
    } finally {
      if (isCurrentRequest()) setLoading(false);
    }
  }

  function enqueueSave(saveKey: string, operation: () => Promise<void>): Promise<void> {
    const queued = saveInFlightRef.current
      .catch(() => undefined)
      .then(async () => {
        setSavingKey(saveKey);
        try {
          await operation();
        } finally {
          setSavingKey((current) => (current === saveKey ? null : current));
        }
      });
    saveInFlightRef.current = queued;
    return queued;
  }

  async function saveConfig(key: string) {
    const savedDraftValues = { [key]: editing[key] || '' };
    const expectedRevision = configs.find((config) => config.key === key)?.revision ?? 0;
    return enqueueSave(key, async () => {
      try {
        const res = await withAbortableSettingsRequest((signal) => (
          api.put(`/api/admin/system-config/${key}`, {
            value: savedDraftValues[key],
            expectedRevision,
          }, { signal })
        ));
        if (res.code === 1) {
          toast({ title: '已保存', description: `配置 ${key} 更新成功` });
          await fetchConfigs({ savedDraftValues });
        } else if (getResponseErrorCode(res) === 'system_config_revision_conflict') {
          toast({
            title: '配置已被更新',
            description: '已读取服务器最新值，请重新确认后保存',
            variant: 'destructive',
          });
          await fetchConfigs({ savedDraftValues });
        } else {
          toast({ title: '保存失败', description: res.msg || '未知错误', variant: 'destructive' });
        }
      } catch {
        toast({ title: '保存失败', description: '网络请求失败，请稍后重试', variant: 'destructive' });
        await fetchConfigs({ preserveEditing: true });
      }
    });
  }

  async function saveConfigs(
    keys: string[],
    label: string,
    overrides: Record<string, string> = {},
  ) {
    const revisionByKey = new Map(configs.map((config) => [config.key, config.revision]));
    const items = keys
      .filter((key) => Object.prototype.hasOwnProperty.call(editing, key))
      .map((key) => ({
        key,
        value: overrides[key] ?? editing[key] ?? '',
        expectedRevision: revisionByKey.get(key) ?? 0,
      }));
    const savedDraftValues = Object.fromEntries(
      items.map(({ key }) => [key, editing[key] ?? '']),
    );
    return enqueueSave(`group:${label}`, async () => {
      try {
        const res = await withAbortableSettingsRequest((signal) => (
          api.put('/api/admin/system-config/batch', { items }, { signal })
        ));
        if (res.code !== 1) {
          if (getResponseErrorCode(res) === 'system_config_revision_conflict') {
            toast({
              title: '配置已被更新',
              description: '已读取服务器最新值，请重新确认后保存',
              variant: 'destructive',
            });
            await fetchConfigs({ savedDraftValues });
            return;
          }
          toast({
            title: '保存失败',
            description: res.msg || '配置未写入，原配置保持不变',
            variant: 'destructive',
          });
          return;
        }
        toast({ title: '已保存', description: `${label} 更新成功` });
        await fetchConfigs({ savedDraftValues });
      } catch {
        toast({ title: '保存失败', description: '网络请求失败，请稍后重试', variant: 'destructive' });
        await fetchConfigs({ preserveEditing: true });
      }
    });
  }

  async function initDefaults() {
    return enqueueSave('defaults', async () => {
      try {
        const res = await withAbortableSettingsRequest((signal) => (
          api.post('/api/admin/system-config/seed', {}, { signal })
        ));
        if (res.code === 1) {
          toast({ title: '默认配置已初始化' });
          await fetchConfigs();
        }
      } catch {
        toast({ title: '初始化失败', description: '网络请求失败，请稍后重试', variant: 'destructive' });
      }
    });
  }

  async function runBackupNow() {
    setRunningBackup(true);
    try {
      const res = await withAbortableSettingsRequest(
        (signal) => api.post<BackupStatus>('/api/admin/ops/backup/run', {}, { signal }),
        BACKUP_REQUEST_TIMEOUT_MS,
      );
      if (res.code === 1) {
        toast({ title: '备份完成', description: res.msg || '数据库备份已完成' });
      } else {
        toast({
          title: '备份失败',
          description: res.msg || '请查看运维状态',
          variant: 'destructive',
        });
      }
    } catch (error) {
      const timedOut = error instanceof Error && error.message === 'settings request timed out';
      toast({
        title: timedOut ? '备份请求超时' : '备份失败',
        description: timedOut
          ? '服务器可能仍在执行备份，已刷新状态；请稍后查看备份状态'
          : '网络请求失败，请稍后重试',
        variant: 'destructive',
      });
    } finally {
      try {
        const status = await withSettingsRequestTimeout(
          api.get<BackupStatus>('/api/admin/ops/backup-status'),
        );
        if (status.code === 1 && status.data) setBackupStatus(status.data);
      } catch {
        // The backup result has already been reported; keep the current status if refresh fails.
      } finally {
        setRunningBackup(false);
      }
    }
  }

  function jumpToPanel(panelId: string) {
    const container = document.getElementById(panelId);
    if (!container) return;
    const opsDetails = document.getElementById('settings-ops-tools-section') as HTMLDetailsElement | null;
    if (opsDetails) opsDetails.open = true;
    const panelDetails = container.querySelector('details');
    if (panelDetails) panelDetails.open = true;
    container.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  const grouped: Record<string, SystemConfig[]> = {};
  configs.forEach((c) => {
    if (
      c.key === TENANT_POLICY_KEY
      || c.key.startsWith('feature_source_')
      || c.key === 'feature_ai_media_workflow_v2'
      || ACCESS_EXTRA_FLAGS.includes(c.key)
    ) {
      return;
    }
    if (!grouped[c.group]) grouped[c.group] = [];
    grouped[c.group]!.push(c);
  });

  const opsGroups = Object.keys(grouped)
    .filter((group) => group !== 'maintenance')
    .sort((a, b) => {
      const ai = GROUP_ORDER.indexOf(a);
      const bi = GROUP_ORDER.indexOf(b);
      return (ai === -1 ? 99 : ai) - (bi === -1 ? 99 : bi);
    });

  if (loading) {
    return (
      <div className="flex items-center justify-center h-96">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold flex items-center gap-2">
            <SettingsIcon className="h-6 w-6" /> 系统设置
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            首屏集中管理日常高频开关与图床配额；底层服务与运维配置已折叠收纳，按需展开修改。
          </p>
        </div>
        <Button variant="outline" onClick={initDefaults} disabled={savingKey !== null}>
          {savingKey === 'defaults' ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <SettingsIcon className="h-4 w-4" />
          )}
          <span className="ml-1">初始化默认配置</span>
        </Button>
      </div>

      {runtimeSelectionsRequestState === 'error' && (
        <div className="flex flex-col gap-3 rounded-lg border border-destructive/40 bg-destructive/5 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-2 text-sm text-destructive">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>实际运行状态读取失败。配置仍可查看，但保存前请重新确认服务端生效状态。</span>
          </div>
          <Button
            size="sm"
            variant="outline"
            className="shrink-0"
            onClick={() => fetchConfigs({ preserveEditing: true })}
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span className="ml-1">重新读取</span>
          </Button>
        </div>
      )}

      {/* 首屏日常高频区：图床配额 + 1 屏开关与状态总览 */}
      <ExtensionSimpleQuotaControls />

      <DailyQuickSwitches
        configs={configs}
        editing={editing}
        setEditing={setEditing}
        savingKey={savingKey}
        saveConfigs={saveConfigs}
        runtimeSelections={runtimeSelections}
        runtimeSelectionsRequestState={runtimeSelectionsRequestState}
        backupStatus={backupStatus}
        onJumpToPanel={jumpToPanel}
      />

      {Object.keys(grouped).length === 0 && (
        <Card>
          <CardContent className="py-12 text-center text-muted-foreground">
            <AlertCircle className="h-8 w-8 mx-auto mb-2 opacity-50" />
            <p>暂无配置项，点击右上角&quot;初始化默认配置&quot;</p>
          </CardContent>
        </Card>
      )}

      {/* 折叠运维工具与底层配置区 */}
      <details id="settings-ops-tools-section" className="group rounded-lg border bg-card/50">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-5 py-4 [&::-webkit-details-marker]:hidden">
          <div className="flex flex-wrap items-center gap-2">
            <Wrench className="h-4 w-4 text-muted-foreground" />
            <span className="text-sm font-semibold">折叠运维工具与底层服务配置</span>
            <Badge variant="outline">日常无需修改</Badge>
            <span className="text-xs text-muted-foreground">
              短信 / 人机验证 / 对象存储 / AI 服务 / 备份 / 上架队列 / 历史灰度策略
            </span>
          </div>
          <span className="text-xs text-muted-foreground group-open:hidden">展开运维工具</span>
          <span className="hidden text-xs text-muted-foreground group-open:inline">收起运维工具</span>
        </summary>

        <div className="space-y-4 border-t p-4 sm:p-5">
          <OpsToolsQuickBar />

          <details className="group rounded-lg border bg-card">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-5 py-3 text-sm font-medium [&::-webkit-details-marker]:hidden">
              <div className="flex items-center gap-2">
                <Badge variant="outline">高级运维</Badge>
                <span>历史 AI 灰度与租户范围策略（日常无需修改，保留兼容发布门禁）</span>
              </div>
              <span className="text-xs text-muted-foreground group-open:hidden">展开</span>
              <span className="hidden text-xs text-muted-foreground group-open:inline">收起</span>
            </summary>
            <div className="border-t p-4">
              <ExtensionAccessAdminControls />
            </div>
          </details>

          {opsGroups.map((group) => {
            const items = grouped[group]!;
            if (group === 'sync') {
              return (
                <AutoSyncSettingsPanel
                  key={group}
                  items={items}
                  editing={editing}
                  setEditing={setEditing}
                  savingKey={savingKey}
                  saveConfigs={saveConfigs}
                />
              );
            }
            if (group === 'ai') {
              return (
                <AiSettingsPanel
                  key={group}
                  items={items}
                  editing={editing}
                  setEditing={setEditing}
                  savingKey={savingKey}
                  saveConfigs={saveConfigs}
                  aiUsage={aiUsage}
                />
              );
            }
            if (group === 'upload') {
              return (
                <UploadSettingsPanel
                  key={group}
                  items={items}
                  editing={editing}
                  setEditing={setEditing}
                  savingKey={savingKey}
                  saveConfig={saveConfig}
                  saveConfigs={saveConfigs}
                  runtimeSelections={runtimeSelections}
                  runtimeSelectionsRequestState={runtimeSelectionsRequestState}
                />
              );
            }
            if (group === 'listing') {
              return (
                <ListingSettingsPanel
                  key={group}
                  items={items}
                  editing={editing}
                  setEditing={setEditing}
                  savingKey={savingKey}
                  saveConfigs={saveConfigs}
                />
              );
            }
            if (group === 'auth') {
              return (
                <AuthSettingsPanel
                  key={group}
                  items={items}
                  editing={editing}
                  setEditing={setEditing}
                  savingKey={savingKey}
                  saveConfigs={saveConfigs}
                  runtimeSelections={runtimeSelections}
                  runtimeSelectionsRequestState={runtimeSelectionsRequestState}
                />
              );
            }
            if (group === 'backup') {
              return (
                <BackupSettingsPanel
                  key={group}
                  items={items}
                  editing={editing}
                  setEditing={setEditing}
                  savingKey={savingKey}
                  saveConfigs={saveConfigs}
                  backupStatus={backupStatus}
                  runningBackup={runningBackup}
                  runBackupNow={runBackupNow}
                />
              );
            }
            const remainingItems = group === 'feature'
              ? items.filter((cfg) => !DAILY_INLINE_KEYS.has(cfg.key))
              : items;
            if (remainingItems.length === 0) return null;
            return (
              <GenericGroupPanel
                key={group}
                group={group}
                items={remainingItems}
                editing={editing}
                setEditing={setEditing}
                savingKey={savingKey}
                saveConfig={saveConfig}
              />
            );
          })}
        </div>
      </details>

      <ExtensionHotConfigCard />
    </div>
  );
}
