'use client';

import Link from 'next/link';
import {
  Activity,
  ExternalLink,
  Loader2,
  Plug,
  Save,
  Shield,
  Sliders,
  Terminal,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ConfigToggle } from './settings-fields';
import {
  HUMAN_CHALLENGE_LABELS,
  SMS_PROVIDER_LABELS,
  resolveRuntimeState,
  runtimeStateBadgeVariant,
  runtimeStateLabel,
  type BackupStatus,
  type RuntimeSelections,
  type RuntimeSelectionsRequestState,
  type SaveConfigsFn,
  type SystemConfig,
} from './types';

export const DAILY_MAINTENANCE_KEYS = [
  'maintenance_enabled',
  'maintenance_readonly',
  'maintenance_allow_admin',
  'maintenance_message',
];

export const DAILY_SYNC_KEYS = [
  'sync_auto_orders_enabled',
  'sync_auto_orders_interval_minutes',
  'sync_auto_products_enabled',
  'sync_auto_products_interval_minutes',
];

export const DAILY_FEATURE_KEYS = [
  'feature_announcement_popup',
  'feature_customer_chat',
  'feature_extension_list_overlay',
  'feature_cloud_image_search',
];

export const OPS_TOOL_LINKS = [
  { href: '/admin/ops', label: '运维状态', desc: 'DB / Redis / Worker', icon: Activity },
  { href: '/admin/integrations', label: '接口与集成', desc: 'OSS / 短信连通测试', icon: Plug },
  { href: '/admin/security', label: '安全设置', desc: '登录策略 / 白名单', icon: Shield },
  { href: '/admin/ozon-probe', label: 'OZON 接口探测', desc: '线上 API 诊断', icon: Terminal },
] as const;

interface DailyQuickSwitchesProps {
  configs: SystemConfig[];
  editing: Record<string, string>;
  setEditing: (next: Record<string, string>) => void;
  savingKey: string | null;
  saveConfigs: SaveConfigsFn;
  runtimeSelections: RuntimeSelections | null;
  runtimeSelectionsRequestState: RuntimeSelectionsRequestState;
  backupStatus: BackupStatus | null;
  onJumpToPanel: (panelId: string) => void;
}

export function DailyQuickSwitches({
  configs,
  editing,
  setEditing,
  savingKey,
  saveConfigs,
  runtimeSelections,
  runtimeSelectionsRequestState,
  backupStatus,
  onJumpToPanel,
}: DailyQuickSwitchesProps) {
  const byKey = Object.fromEntries(configs.map((item) => [item.key, item]));
  const setValue = (key: string, value: string) => setEditing({ ...editing, [key]: value });

  const smsRuntime = runtimeSelections?.sms;
  const humanRuntime = runtimeSelections?.humanChallenge;
  const storageRuntime = runtimeSelections?.uploadStorage;

  const smsState = resolveRuntimeState(runtimeSelectionsRequestState, {
    configured: smsRuntime?.configured,
    effectiveAvailable: Boolean(smsRuntime?.effectiveProvider),
  });
  const humanState = resolveRuntimeState(runtimeSelectionsRequestState, {
    configured: humanRuntime?.configured,
    effectiveAvailable: Boolean(humanRuntime && humanRuntime.effectiveProvider !== 'disabled'),
    providerConfigValid: humanRuntime?.providerConfigValid,
    configurationValid: humanRuntime?.hostnameConfigValid,
    disabled: humanRuntime?.effectiveProvider === 'disabled',
  });
  const storageState = resolveRuntimeState(runtimeSelectionsRequestState, {
    configured: storageRuntime?.configured,
    effectiveAvailable: Boolean(storageRuntime?.effectiveBackend),
  });

  const syncKeysPresent = DAILY_SYNC_KEYS.filter((key) => byKey[key]);
  const syncValid =
    syncKeysPresent.length === DAILY_SYNC_KEYS.length &&
    DAILY_SYNC_KEYS.filter((k) => k.endsWith('_minutes')).every(
      (k) => /^\d+$/u.test(editing[k] ?? '') && Number(editing[k]) >= 5 && Number(editing[k]) <= 1440,
    );
  const syncDirty = syncKeysPresent.some((k) => editing[k] !== byKey[k]?.value);

  const maintenanceKeysPresent = DAILY_MAINTENANCE_KEYS.filter((key) => byKey[key]);
  const maintenanceDirty = maintenanceKeysPresent.some((k) => editing[k] !== byKey[k]?.value);

  const featureKeysPresent = DAILY_FEATURE_KEYS.filter((key) => byKey[key]);
  const featureDirty = featureKeysPresent.some((k) => editing[k] !== byKey[k]?.value);

  const dailyAllKeys = [...maintenanceKeysPresent, ...syncKeysPresent, ...featureKeysPresent];
  const anyDailyDirty = maintenanceDirty || syncDirty || featureDirty;
  const isSavingDaily = savingKey === 'group:日常高频开关';

  return (
    <div className="space-y-4">
      <div className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-4">
        <button
          type="button"
          onClick={() => onJumpToPanel('settings-panel-auth')}
          className="flex items-center justify-between gap-2 rounded-lg border bg-card px-3.5 py-2.5 text-left transition-colors hover:border-primary/40 hover:bg-muted/30"
        >
          <div className="min-w-0">
            <div className="text-[11px] text-muted-foreground">短信服务</div>
            <div className="truncate text-xs font-medium mt-0.5">
              {runtimeSelectionsRequestState === 'ready' && smsRuntime
                ? SMS_PROVIDER_LABELS[smsRuntime.effectiveProvider] || smsRuntime.effectiveProvider
                : runtimeStateLabel(smsState)}
            </div>
          </div>
          <Badge className="shrink-0" variant={runtimeStateBadgeVariant(smsState)}>
            {runtimeStateLabel(smsState)}
          </Badge>
        </button>

        <button
          type="button"
          onClick={() => onJumpToPanel('settings-panel-auth')}
          className="flex items-center justify-between gap-2 rounded-lg border bg-card px-3.5 py-2.5 text-left transition-colors hover:border-primary/40 hover:bg-muted/30"
        >
          <div className="min-w-0">
            <div className="text-[11px] text-muted-foreground">人机验证</div>
            <div className="truncate text-xs font-medium mt-0.5">
              {runtimeSelectionsRequestState === 'ready' && humanRuntime
                ? HUMAN_CHALLENGE_LABELS[humanRuntime.effectiveProvider]
                : runtimeStateLabel(humanState)}
            </div>
          </div>
          <Badge className="shrink-0" variant={runtimeStateBadgeVariant(humanState)}>
            {runtimeStateLabel(humanState)}
          </Badge>
        </button>

        <button
          type="button"
          onClick={() => onJumpToPanel('settings-panel-upload')}
          className="flex items-center justify-between gap-2 rounded-lg border bg-card px-3.5 py-2.5 text-left transition-colors hover:border-primary/40 hover:bg-muted/30"
        >
          <div className="min-w-0">
            <div className="text-[11px] text-muted-foreground">图床 / 对象存储</div>
            <div className="truncate text-xs font-medium mt-0.5">
              {runtimeSelectionsRequestState === 'ready' && storageRuntime
                ? storageRuntime.effectiveProvider || storageRuntime.effectiveBackend
                : runtimeStateLabel(storageState)}
            </div>
          </div>
          <Badge className="shrink-0" variant={runtimeStateBadgeVariant(storageState)}>
            {runtimeStateLabel(storageState)}
          </Badge>
        </button>

        <button
          type="button"
          onClick={() => onJumpToPanel('settings-panel-backup')}
          className="flex items-center justify-between gap-2 rounded-lg border bg-card px-3.5 py-2.5 text-left transition-colors hover:border-primary/40 hover:bg-muted/30"
        >
          <div className="min-w-0">
            <div className="text-[11px] text-muted-foreground">最近数据库备份</div>
            <div className="truncate text-xs font-medium mt-0.5">
              {backupStatus?.available && backupStatus.lastBackupAt
                ? new Date(backupStatus.lastBackupAt).toLocaleString('zh-CN', {
                    month: '2-digit',
                    day: '2-digit',
                    hour: '2-digit',
                    minute: '2-digit',
                  })
                : '暂无记录'}
            </div>
          </div>
          <Badge className="shrink-0" variant={backupStatus?.available ? 'success' : 'secondary'}>
            {backupStatus?.available ? (backupStatus.lastLocalSize || '已备份') : '未检测'}
          </Badge>
        </button>
      </div>

      {dailyAllKeys.length > 0 && (
        <Card>
          <CardContent className="pt-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Sliders className="h-4 w-4 text-primary" />
                <h2 className="text-base font-semibold">日常高频开关（1 屏速控）</h2>
                {editing.maintenance_enabled === 'true' && (
                  <Badge variant="destructive">维护模式已开启</Badge>
                )}
              </div>
              <Button
                size="sm"
                onClick={() => saveConfigs(dailyAllKeys, '日常高频开关')}
                disabled={savingKey !== null || !anyDailyDirty || (syncKeysPresent.length > 0 && !syncValid)}
              >
                {isSavingDaily ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin mr-1" />
                ) : (
                  <Save className="h-3.5 w-3.5 mr-1" />
                )}
                保存日常开关
              </Button>
            </div>

            <div className="grid gap-4 lg:grid-cols-2">
              {syncKeysPresent.length > 0 && (
                <div className="space-y-3 rounded-md border bg-muted/10 p-3.5">
                  <div className="text-xs font-medium text-muted-foreground">平台自动同步（Ozon / Yandex）</div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    {[
                      {
                        title: '订单与物流状态',
                        enabledKey: 'sync_auto_orders_enabled',
                        intervalKey: 'sync_auto_orders_interval_minutes',
                      },
                      {
                        title: '商品、价格与库存',
                        enabledKey: 'sync_auto_products_enabled',
                        intervalKey: 'sync_auto_products_interval_minutes',
                      },
                    ].map((row) => (
                      <div key={row.enabledKey} className="space-y-2 rounded-md border bg-background p-2.5">
                        <label className="flex cursor-pointer items-center gap-2 text-xs font-medium">
                          <input
                            type="checkbox"
                            className="accent-primary"
                            checked={editing[row.enabledKey] === 'true'}
                            onChange={(e) => setValue(row.enabledKey, String(e.target.checked))}
                          />
                          {row.title}
                        </label>
                        <div className="flex items-center gap-2">
                          <Label htmlFor={`quick-${row.intervalKey}`} className="text-[11px] text-muted-foreground shrink-0">
                            间隔(分)
                          </Label>
                          <Input
                            id={`quick-${row.intervalKey}`}
                            type="number"
                            min={5}
                            max={1440}
                            step={1}
                            disabled={editing[row.enabledKey] !== 'true'}
                            value={editing[row.intervalKey] ?? ''}
                            onChange={(e) => setValue(row.intervalKey, e.target.value)}
                            className="h-8 text-xs"
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                  {!syncValid && (
                    <p role="alert" className="text-xs text-destructive">
                      同步间隔需为 5–1440 的整数分钟。
                    </p>
                  )}
                </div>
              )}

              {maintenanceKeysPresent.length > 0 && (
                <div className="space-y-2.5 rounded-md border bg-muted/10 p-3.5">
                  <div className="text-xs font-medium text-muted-foreground">维护模式与紧急保护</div>
                  <div className="grid gap-2 sm:grid-cols-2">
                    <ConfigToggle cfg={byKey.maintenance_enabled} editing={editing} setValue={setValue} />
                    <ConfigToggle cfg={byKey.maintenance_readonly} editing={editing} setValue={setValue} />
                  </div>
                  {byKey.maintenance_message && (
                    <Input
                      value={editing.maintenance_message || ''}
                      onChange={(e) => setValue('maintenance_message', e.target.value)}
                      placeholder={byKey.maintenance_message.description || '维护提示信息'}
                      className="h-8 text-xs"
                    />
                  )}
                </div>
              )}
            </div>

            {featureKeysPresent.length > 0 && (
              <div className="grid gap-2.5 md:grid-cols-3">
                {featureKeysPresent.map((key) => (
                  <ConfigToggle key={key} cfg={byKey[key]} editing={editing} setValue={setValue} />
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}

export function OpsToolsQuickBar() {
  return (
    <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
      {OPS_TOOL_LINKS.map((item) => {
        const Icon = item.icon;
        return (
          <Link
            key={item.href}
            href={item.href}
            className="flex items-center justify-between gap-2 rounded-lg border bg-card px-3.5 py-2.5 text-sm transition-colors hover:border-primary/40 hover:bg-muted/30"
          >
            <div className="flex min-w-0 items-center gap-2.5">
              <Icon className="h-4 w-4 shrink-0 text-muted-foreground" />
              <div className="min-w-0">
                <div className="truncate font-medium text-xs">{item.label}</div>
                <div className="truncate text-[11px] text-muted-foreground">{item.desc}</div>
              </div>
            </div>
            <ExternalLink className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
          </Link>
        );
      })}
    </div>
  );
}
