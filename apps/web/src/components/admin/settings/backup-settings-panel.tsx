'use client';

import { HardDrive, Loader2, Save } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import {
  ALIYUN_OSS_REGIONS,
  getAliyunOssEndpoint,
  getAliyunOssRamPolicy,
  inferAliyunOssRegion,
  inferObjectStorageProvider,
  type ObjectStorageProvider,
} from 'shared/object-storage';
import { BackupStatusRow, ConfigInput, ConfigToggle } from './settings-fields';
import type { BackupStatus, SaveConfigsFn, SystemConfig } from './types';

export interface BackupSettingsPanelProps {
  items: SystemConfig[];
  editing: Record<string, string>;
  setEditing: (next: Record<string, string>) => void;
  savingKey: string | null;
  saveConfigs: SaveConfigsFn;
  backupStatus: BackupStatus | null;
  runningBackup: boolean;
  runBackupNow: () => Promise<void>;
}

const BACKUP_GENERAL_KEYS = ['backup_enabled', 'backup_schedule', 'backup_local_keep_days'];

const BACKUP_REMOTE_KEYS = [
  'backup_remote_enabled',
  'backup_remote_keep_days',
  'backup_remote_provider',
  'backup_remote_bucket',
  'backup_remote_endpoint',
  'backup_remote_region',
  'backup_remote_prefix',
  'backup_remote_access_key_id',
  'backup_remote_secret_access_key',
];

export function BackupSettingsPanel({
  items,
  editing,
  setEditing,
  savingKey,
  saveConfigs,
  backupStatus,
  runningBackup,
  runBackupNow,
}: BackupSettingsPanelProps) {
  const configs = Object.fromEntries(items.map((item) => [item.key, item]));
  const setValue = (key: string, value: string) => setEditing({ ...editing, [key]: value });
  const isSavingGeneral = savingKey === 'group:备份基础策略';
  const isSavingRemote = savingKey === 'group:数据库备份对象存储';
  const remoteEnabled = editing.backup_remote_enabled === 'true';
  const savedRemoteProvider = editing.backup_remote_provider;
  const remoteProvider: ObjectStorageProvider =
    savedRemoteProvider === 'aliyun-oss' ||
    savedRemoteProvider === 'cloudflare-r2' ||
    savedRemoteProvider === 's3-compatible'
      ? savedRemoteProvider
      : inferObjectStorageProvider(editing.backup_remote_endpoint || '');
  const aliyunRegion =
    inferAliyunOssRegion(editing.backup_remote_endpoint || '') ||
    editing.backup_remote_region ||
    'cn-guangzhou';
  const backupRamPolicy = getAliyunOssRamPolicy(editing.backup_remote_bucket || 'your-private-bucket');
  const applyRemoteProviderPreset = (nextProvider: ObjectStorageProvider) => {
    const next: Record<string, string> = { ...editing, backup_remote_provider: nextProvider };
    if (nextProvider !== remoteProvider) {
      next.backup_remote_access_key_id = '';
      next.backup_remote_secret_access_key = '';
    }
    if (nextProvider === 'aliyun-oss') {
      const region = inferAliyunOssRegion(editing.backup_remote_endpoint || '') || 'cn-guangzhou';
      next.backup_remote_region = region;
      next.backup_remote_endpoint = getAliyunOssEndpoint(region, { internal: true });
    } else if (nextProvider === 'cloudflare-r2') {
      next.backup_remote_region = 'auto';
      if (inferObjectStorageProvider(editing.backup_remote_endpoint || '') === 'aliyun-oss') {
        next.backup_remote_endpoint = '';
      }
    } else if (inferObjectStorageProvider(editing.backup_remote_endpoint || '') === 'aliyun-oss') {
      next.backup_remote_region = 'auto';
      next.backup_remote_endpoint = '';
    }
    setEditing(next);
  };
  const setRemoteValue = (key: string, value: string) => {
    const next = { ...editing, [key]: value };
    if (remoteProvider === 'aliyun-oss' && key === 'backup_remote_region') {
      next.backup_remote_endpoint = getAliyunOssEndpoint(value, { internal: true });
    }
    setEditing(next);
  };
  const remoteRequiredKeys = [
    'backup_remote_bucket',
    'backup_remote_endpoint',
    'backup_remote_access_key_id',
    'backup_remote_secret_access_key',
  ];
  const missingRemote = remoteRequiredKeys.filter((key) => !(editing[key] || '').trim());

  return (
    <div id="settings-panel-backup" className="space-y-4">
      <Card>
        <details className="group">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-6 py-4 [&::-webkit-details-marker]:hidden">
            <div className="flex items-center gap-2">
              <Badge variant="secondary">备份策略</Badge>
              <span className="text-sm text-muted-foreground">数据库备份、本地保留、私有对象存储</span>
            </div>
            <span className="text-xs text-muted-foreground group-open:hidden">展开</span>
            <span className="hidden text-xs text-muted-foreground group-open:inline">收起</span>
          </summary>
          <CardContent className="space-y-6 border-t pt-5">
            <section className="rounded-md border bg-muted/20 p-4">
              <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
                <div>
                  <div className="flex items-center gap-2">
                    <HardDrive className="h-4 w-4 text-muted-foreground" />
                    <h3 className="text-sm font-medium">最近备份状态</h3>
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">
                    手动备份会调用 worker 备份服务，使用后台加密配置；正式恢复仍建议先做临时库演练。
                  </p>
                </div>
                <Button size="sm" variant="outline" onClick={runBackupNow} disabled={runningBackup}>
                  {runningBackup ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Save className="h-3.5 w-3.5" />
                  )}
                  <span className="ml-1">{runningBackup ? '备份中' : '立即备份'}</span>
                </Button>
              </div>

              {!backupStatus?.available ? (
                <p className="mt-4 text-sm text-muted-foreground">
                  {backupStatus?.message || '还没有备份状态。保存配置后可先点“立即备份”。'}
                </p>
              ) : (
                <div className="mt-4 grid gap-2 text-sm">
                  <BackupStatusRow
                    label="最近备份时间"
                    value={
                      backupStatus.lastBackupAt
                        ? new Date(backupStatus.lastBackupAt).toLocaleString('zh-CN')
                        : '-'
                    }
                  />
                  <BackupStatusRow label="本地文件" value={backupStatus.lastLocalFile || '-'} monospace />
                  <BackupStatusRow label="文件大小" value={backupStatus.lastLocalSize || '-'} />
                  <BackupStatusRow
                    label="远程上传"
                    value={
                      backupStatus.remoteUploaded
                        ? `已上传 ${backupStatus.lastRemoteKey || ''}`
                        : '未上传'
                    }
                    ok={backupStatus.remoteUploaded}
                  />
                  {backupStatus.warnings && backupStatus.warnings.length > 0 && (
                    <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                      {backupStatus.warnings.join('；')}
                    </div>
                  )}
                </div>
              )}
            </section>

            <section className="space-y-3 rounded-md border p-4">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-medium">基础备份策略</h3>
                  <p className="text-xs text-muted-foreground">
                    备份时间使用服务器本地时间；默认每天 03:00 执行。
                  </p>
                </div>
                <Button
                  size="sm"
                  onClick={() => saveConfigs(BACKUP_GENERAL_KEYS, '备份基础策略')}
                  disabled={savingKey !== null}
                >
                  {isSavingGeneral ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Save className="h-3.5 w-3.5" />
                  )}
                  <span className="ml-1">保存基础策略</span>
                </Button>
              </div>
              <div className="grid gap-3 md:grid-cols-2">
                <ConfigToggle cfg={configs.backup_enabled} editing={editing} setValue={setValue} />
                <ConfigInput cfg={configs.backup_schedule} editing={editing} setValue={setValue} placeholder="0 3 * * *" />
                <ConfigInput cfg={configs.backup_local_keep_days} editing={editing} setValue={setValue} placeholder="7" />
              </div>
            </section>

            <section className="space-y-3 rounded-md border p-4">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-medium">数据库备份对象存储</h3>
                  <p className="text-xs text-muted-foreground">
                    使用独立私有 Bucket 和专用访问凭证，不影响图片/附件对象存储。
                  </p>
                </div>
                <Button
                  size="sm"
                  onClick={() =>
                    saveConfigs(BACKUP_REMOTE_KEYS, '数据库备份对象存储', {
                      backup_remote_provider: remoteProvider,
                    })
                  }
                  disabled={savingKey !== null || (remoteEnabled && missingRemote.length > 0)}
                  title={
                    remoteEnabled && missingRemote.length > 0
                      ? `缺少 ${missingRemote.length} 个必填项`
                      : undefined
                  }
                >
                  {isSavingRemote ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Save className="h-3.5 w-3.5" />
                  )}
                  <span className="ml-1">保存远程备份</span>
                </Button>
              </div>

              <div className="grid gap-2 md:grid-cols-3">
                {(
                  [
                    { value: 'aliyun-oss', label: '阿里云 OSS', desc: '国内 ECS 走同地域内网' },
                    { value: 'cloudflare-r2', label: 'Cloudflare R2', desc: '国外 VPS 备份' },
                    { value: 's3-compatible', label: 'S3 兼容', desc: '其他私有对象存储' },
                  ] as Array<{ value: ObjectStorageProvider; label: string; desc: string }>
                ).map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    onClick={() => applyRemoteProviderPreset(option.value)}
                    className={`rounded-md border px-3 py-3 text-left transition-colors ${remoteProvider === option.value ? 'border-primary bg-primary/5 ring-1 ring-primary/20' : 'hover:bg-muted/50'}`}
                  >
                    <span className="block text-sm font-medium">{option.label}</span>
                    <span className="mt-1 block text-xs text-muted-foreground">{option.desc}</span>
                  </button>
                ))}
              </div>

              <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-3 text-xs text-amber-950">
                <p className="font-medium">备份桶安全边界</p>
                <p className="mt-1">
                  必须使用私有 Bucket；不要绑定 CDN，不要开启公共读，也不需要配置 CORS。数据库备份不得写入
                  ozon-cdn 图片桶。
                </p>
                {remoteProvider === 'aliyun-oss' && (
                  <p className="mt-1 font-mono">
                    ECS 推荐内网 Endpoint：https://oss-{aliyunRegion}-internal.aliyuncs.com
                  </p>
                )}
              </div>

              <div className="rounded-md border bg-muted/20 px-3 py-3 text-xs text-muted-foreground">
                <p className="font-medium text-foreground">应急恢复凭证</p>
                <p className="mt-1">
                  另建只读恢复凭证并保存在服务器 root-only 文件中，不要只存于 ERP 数据库；数据库故障时仍应能独立下载备份。
                </p>
              </div>

              <div className="grid gap-3 md:grid-cols-2">
                <ConfigToggle cfg={configs.backup_remote_enabled} editing={editing} setValue={setValue} />
                <ConfigInput cfg={configs.backup_remote_keep_days} editing={editing} setValue={setValue} placeholder="180" />
                <ConfigInput cfg={configs.backup_remote_bucket} editing={editing} setValue={setRemoteValue} placeholder="ss-erp-backups" />
                <ConfigInput
                  cfg={configs.backup_remote_endpoint}
                  editing={editing}
                  setValue={setRemoteValue}
                  placeholder={
                    remoteProvider === 'aliyun-oss'
                      ? 'https://oss-cn-guangzhou-internal.aliyuncs.com'
                      : 'S3 API Endpoint'
                  }
                />
                {remoteProvider === 'aliyun-oss' ? (
                  <div className="space-y-2">
                    <Label htmlFor="backup-aliyun-region">阿里云地域</Label>
                    <select
                      id="backup-aliyun-region"
                      value={aliyunRegion}
                      onChange={(event) => setRemoteValue('backup_remote_region', event.target.value)}
                      className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                    >
                      {ALIYUN_OSS_REGIONS.map((region) => (
                        <option key={region.value} value={region.value}>
                          {region.label} · {region.value}
                        </option>
                      ))}
                    </select>
                    <p className="text-xs text-muted-foreground">自动使用同地域 ECS 可访问的 OSS 内网 Endpoint。</p>
                  </div>
                ) : (
                  <ConfigInput cfg={configs.backup_remote_region} editing={editing} setValue={setRemoteValue} placeholder="auto" />
                )}
                <ConfigInput cfg={configs.backup_remote_prefix} editing={editing} setValue={setRemoteValue} placeholder="db/daily/" />
                <ConfigInput cfg={configs.backup_remote_access_key_id} editing={editing} setValue={setValue} type="password" placeholder="Access Key ID" />
                <ConfigInput cfg={configs.backup_remote_secret_access_key} editing={editing} setValue={setValue} type="password" placeholder="Secret Access Key" />
              </div>

              {remoteProvider === 'aliyun-oss' && (
                <details className="rounded-md border p-3">
                  <summary className="cursor-pointer text-xs font-medium">
                    数据库备份 RAM 最小权限
                  </summary>
                  <p className="mt-2 text-xs text-muted-foreground">
                    为备份专用 RAM 用户创建 Bucket 级策略；不要复用图片上传用户或主账号 AccessKey。
                  </p>
                  <pre className="mt-2 max-h-64 overflow-auto rounded bg-muted p-3 text-[11px]">
                    {JSON.stringify(backupRamPolicy, null, 2)}
                  </pre>
                </details>
              )}
            </section>
          </CardContent>
        </details>
      </Card>
    </div>
  );
}
