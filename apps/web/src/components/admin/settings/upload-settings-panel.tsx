'use client';

import { Loader2, Save } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { deploymentHosts, deploymentOrigin } from '@/lib/deployment-hosts';
import {
  ALIYUN_OSS_REGIONS,
  getAliyunOssRamPolicy,
  getObjectStorageProviderPreset,
  inferObjectStorageProvider,
  type ObjectStorageProvider,
} from 'shared/object-storage';
import { ConfigInput, ConfigToggle } from './settings-fields';
import {
  resolveRuntimeState,
  runtimeSourceLabel,
  runtimeStateBadgeVariant,
  runtimeStateLabel,
  type RuntimeSelections,
  type RuntimeSelectionsRequestState,
  type SaveConfigsFn,
  type SystemConfig,
} from './types';

export interface UploadSettingsPanelProps {
  items: SystemConfig[];
  editing: Record<string, string>;
  setEditing: (next: Record<string, string>) => void;
  savingKey: string | null;
  saveConfig: (key: string) => Promise<void>;
  saveConfigs: SaveConfigsFn;
  runtimeSelections: RuntimeSelections | null;
  runtimeSelectionsRequestState: RuntimeSelectionsRequestState;
}

const R2_REQUIRED_KEYS = [
  'upload_oss_endpoint',
  'upload_oss_bucket',
  'upload_oss_access_key_id',
  'upload_oss_access_key_secret',
  'upload_oss_region',
];

const R2_REQUIRED_LABELS: Record<string, string> = {
  upload_oss_endpoint: 'Endpoint',
  upload_oss_bucket: 'Bucket',
  upload_oss_access_key_id: 'Access Key ID',
  upload_oss_access_key_secret: 'Secret Access Key',
  upload_oss_region: 'Region',
};

const UPLOAD_SECURITY_KEYS = [
  'upload_rate_limit_enabled',
  'upload_rate_limit_per_minute',
  'upload_daily_quota_enabled',
  'upload_daily_quota_mb',
  'upload_referer_check_enabled',
];

const UPLOAD_ADVANCED_KEYS = [
  'upload_oss_cdn_domain',
  'upload_ozon_cdn_relay_url',
  'upload_local_base_url',
];

const RECOMMENDED_UPLOAD_BASE_URL = deploymentOrigin(deploymentHosts.userHostname);

export function UploadSettingsPanel({
  items,
  editing,
  setEditing,
  savingKey,
  saveConfig,
  saveConfigs,
  runtimeSelections,
  runtimeSelectionsRequestState,
}: UploadSettingsPanelProps) {
  const configs = Object.fromEntries(items.map((item) => [item.key, item]));
  const mode = editing.upload_storage_backend || 'env';
  const isSavingMode = savingKey === 'upload_storage_backend';
  const isSavingR2 = savingKey === 'group:S3 兼容对象存储';
  const isSavingSecurity = savingKey === 'group:上传保护';
  const isSavingAdvanced = savingKey === 'group:上传高级选项';

  const setValue = (key: string, value: string) => setEditing({ ...editing, [key]: value });
  const savedProvider = editing.upload_oss_provider as ObjectStorageProvider | undefined;
  const provider: ObjectStorageProvider = savedProvider === 'aliyun-oss'
    || savedProvider === 'cloudflare-r2'
    || savedProvider === 's3-compatible'
    ? savedProvider
    : runtimeSelections?.uploadStorage.savedProvider || 's3-compatible';
  const storageRuntime = runtimeSelections?.uploadStorage;
  const storageRuntimeState = resolveRuntimeState(runtimeSelectionsRequestState, {
    configured: storageRuntime?.configured,
    effectiveAvailable: Boolean(storageRuntime?.effectiveBackend),
  });
  const providerLabel =
    provider === 'aliyun-oss'
      ? '阿里云 OSS'
      : provider === 'cloudflare-r2'
        ? 'Cloudflare R2'
        : 'S3 兼容';
  const effectiveProviderLabel = storageRuntime?.effectiveProvider === 'aliyun-oss'
    ? '阿里云 OSS'
    : storageRuntime?.effectiveProvider === 'cloudflare-r2'
      ? 'Cloudflare R2'
      : storageRuntime?.effectiveProvider === 's3-compatible'
        ? 'S3 兼容'
        : storageRuntime?.effectiveBackend === 'local'
          ? '本地存储'
          : storageRuntime?.effectiveBackend === 'ozon-cdn'
            ? 'OZON CDN'
            : '未配置';
  const aliyunRamPolicy =
    provider === 'aliyun-oss' && editing.upload_oss_bucket
      ? JSON.stringify(getAliyunOssRamPolicy(editing.upload_oss_bucket), null, 2)
      : '';

  const applyProviderPreset = (nextProvider: ObjectStorageProvider) => {
    const preset = getObjectStorageProviderPreset(nextProvider, {
      region: editing.upload_oss_region,
      bucket: editing.upload_oss_bucket,
    });
    const next: Record<string, string> = {
      ...editing,
      upload_oss_provider: nextProvider,
      upload_storage_backend: 'oss',
    };
    if (nextProvider === 'aliyun-oss') {
      next.upload_oss_region = preset.region;
      next.upload_oss_endpoint = preset.endpoint;
      next.upload_oss_cdn_domain = preset.publicDomain;
    } else if (nextProvider === 'cloudflare-r2') {
      next.upload_oss_region = 'auto';
      if (inferObjectStorageProvider(editing.upload_oss_endpoint || '') !== 'cloudflare-r2') {
        next.upload_oss_endpoint = '';
        next.upload_oss_cdn_domain = '';
      }
    } else if (inferObjectStorageProvider(editing.upload_oss_endpoint || '') !== 's3-compatible') {
      next.upload_oss_region = 'auto';
      next.upload_oss_endpoint = '';
      next.upload_oss_cdn_domain = '';
    }
    setEditing(next);
  };

  const setStorageValue = (key: string, value: string) => {
    const next = { ...editing, [key]: value };
    if (provider === 'aliyun-oss' && (key === 'upload_oss_region' || key === 'upload_oss_bucket')) {
      const preset = getObjectStorageProviderPreset('aliyun-oss', {
        region: next.upload_oss_region,
        bucket: next.upload_oss_bucket,
      });
      next.upload_oss_endpoint = preset.endpoint;
      next.upload_oss_cdn_domain = preset.publicDomain;
    }
    setEditing(next);
  };
  const filledR2Count = R2_REQUIRED_KEYS.filter(
    (key) => (editing[key] || '').trim().length > 0,
  ).length;
  const missingR2Keys = R2_REQUIRED_KEYS.filter((key) => (editing[key] || '').trim().length === 0);
  const hasAllR2Required = missingR2Keys.length === 0;
  const isR2Ready = filledR2Count === R2_REQUIRED_KEYS.length && mode === 'oss';

  return (
    <div id="settings-panel-upload" className="space-y-4">
      <Card>
        <details className="group">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-6 py-4 [&::-webkit-details-marker]:hidden">
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <Badge variant="secondary">上传与对象存储</Badge>
              <span className="text-sm text-muted-foreground">阿里云 OSS / Cloudflare R2 / S3</span>
              <Badge variant={runtimeStateBadgeVariant(storageRuntimeState)}>
                当前生效：
                {runtimeSelectionsRequestState === 'ready' && storageRuntime
                  ? `${effectiveProviderLabel} · `
                  : ''}
                {runtimeStateLabel(storageRuntimeState)}
              </Badge>
            </div>
            <span className="text-xs text-muted-foreground group-open:hidden">展开</span>
            <span className="hidden text-xs text-muted-foreground group-open:inline">收起</span>
          </summary>
          <CardContent className="space-y-6 border-t pt-5">
            <section className="rounded-md border bg-muted/20 p-4">
              <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
                <div>
                  <h3 className="text-sm font-medium">对象存储状态</h3>
                  <p className="mt-1 text-xs text-muted-foreground">
                    这里是图片和公告附件上传用的对象存储，不是数据库备份。填完必填项后，到&quot;接口与集成&quot;页面点
                    OSS 测试。
                  </p>
                  {runtimeSelectionsRequestState === 'ready' && storageRuntime && (
                    <p className="mt-2 text-xs text-muted-foreground">
                      当前生效：<span className="font-medium text-foreground">{effectiveProviderLabel}</span>
                      <span className="ml-2">配置来源：{runtimeSourceLabel(storageRuntime.source)}</span>
                    </p>
                  )}
                </div>
                <Badge variant={runtimeStateBadgeVariant(storageRuntimeState)}>
                  {runtimeStateLabel(storageRuntimeState)}
                </Badge>
              </div>
              {runtimeSelectionsRequestState === 'ready' && storageRuntime?.overridden && (
                <p className="mt-3 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200">
                  当前运行配置与后台保存选择不同。请先确认配置来源，再决定是否覆盖服务器环境。
                </p>
              )}
              {!isR2Ready && (
                <div className="mt-3 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                  {!hasAllR2Required ? (
                    <>
                      <span className="font-medium">还不能测试对象存储：</span>
                      <span>
                        缺少 {missingR2Keys.map((key) => R2_REQUIRED_LABELS[key] || key).join('、')}
                        。
                      </span>
                    </>
                  ) : (
                    <>
                      <span className="font-medium">连接参数已填完，但尚未启用：</span>
                      <span>请保存对象存储配置，系统会自动切换为 S3 兼容模式。</span>
                    </>
                  )}
                </div>
              )}
            </section>

            <section className="space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-medium">存储模式</h3>
                  <p className="text-xs text-muted-foreground">
                    当前：
                    {mode === 'oss'
                      ? providerLabel
                      : mode === 'ozon-cdn'
                        ? 'OZON CDN'
                        : mode === 'local'
                          ? '本地存储'
                          : '跟随服务器环境'}
                    {mode === 'env' && filledR2Count > 0
                      ? '，已检测到部分对象存储配置但还没启用'
                      : ''}
                  </p>
                </div>
                <Button
                  size="sm"
                  onClick={() => saveConfig('upload_storage_backend')}
                  disabled={
                    savingKey !== null ||
                    editing.upload_storage_backend === configs.upload_storage_backend?.value
                  }
                >
                  {isSavingMode ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Save className="h-3.5 w-3.5" />
                  )}
                  <span className="ml-1">保存模式</span>
                </Button>
              </div>

              <div className="grid gap-2 md:grid-cols-4">
                {[
                  { value: 'oss', label: 'S3 对象存储', desc: '阿里云 OSS / R2 / S3' },
                  { value: 'env', label: '服务器环境', desc: '高级：读取 .env' },
                  { value: 'ozon-cdn', label: 'OZON CDN', desc: '备用旧链路' },
                  { value: 'local', label: '本地存储', desc: '离线版' },
                ].map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    onClick={() => setValue('upload_storage_backend', option.value)}
                    className={`rounded-md border px-3 py-2 text-left transition-colors ${
                      mode === option.value ? 'border-primary bg-primary/5' : 'hover:bg-muted/50'
                    }`}
                  >
                    <span className="block text-sm font-medium">{option.label}</span>
                    <span className="text-xs text-muted-foreground">{option.desc}</span>
                  </button>
                ))}
              </div>
            </section>

            <section className="space-y-4 rounded-md border p-4">
              <div>
                <h3 className="text-sm font-medium">服务商预设</h3>
                <p className="text-xs text-muted-foreground">
                  选择服务商后自动填充 Endpoint、Region 和推荐公网域名；AccessKey 不会被自动修改。
                </p>
              </div>
              <div className="grid gap-2 md:grid-cols-3">
                {(
                  [
                    { value: 'aliyun-oss', label: '阿里云 OSS', desc: '国内 ECS 与 Ozon 图床' },
                    { value: 'cloudflare-r2', label: 'Cloudflare R2', desc: '国外 VPS 与全球访问' },
                    { value: 's3-compatible', label: 'S3 兼容', desc: 'AWS S3、MinIO 或其他服务' },
                  ] as Array<{ value: ObjectStorageProvider; label: string; desc: string }>
                ).map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    onClick={() => applyProviderPreset(option.value)}
                    className={`rounded-md border px-3 py-3 text-left transition-colors ${provider === option.value ? 'border-primary bg-primary/5 ring-1 ring-primary/20' : 'hover:bg-muted/50'}`}
                  >
                    <span className="block text-sm font-medium">{option.label}</span>
                    <span className="text-xs text-muted-foreground">{option.desc}</span>
                  </button>
                ))}
              </div>
              {provider === 'aliyun-oss' && (
                <div className="grid gap-3 md:grid-cols-2">
                  <div className="space-y-2">
                    <Label htmlFor="aliyun-oss-region">阿里云地域</Label>
                    <select
                      id="aliyun-oss-region"
                      value={editing.upload_oss_region || 'cn-guangzhou'}
                      onChange={(event) => setStorageValue('upload_oss_region', event.target.value)}
                      className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      {ALIYUN_OSS_REGIONS.map((region) => (
                        <option key={region.value} value={region.value}>
                          {region.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="rounded-md bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
                    <p className="font-medium text-foreground">阿里云检查项</p>
                    <p className="mt-1">
                      保存前确认 Bucket 公共读、RAM 最小权限和 CORS。HeadBucket
                      兼容告警不影响上传、读取和删除测试。
                    </p>
                    {aliyunRamPolicy && (
                      <details className="mt-2">
                        <summary className="cursor-pointer font-medium text-foreground">
                          RAM 最小权限策略
                        </summary>
                        <pre className="mt-2 max-h-52 overflow-auto whitespace-pre-wrap rounded bg-background p-2 font-mono text-[11px]">
                          {aliyunRamPolicy}
                        </pre>
                      </details>
                    )}
                  </div>
                </div>
              )}
              <div className="flex flex-wrap gap-2 text-xs text-muted-foreground">
                <Badge variant="outline">自动填充 Endpoint</Badge>
                <Badge variant="outline">测试公网匿名读取</Badge>
                <Badge variant="outline">RAM 最小权限</Badge>
              </div>
            </section>

            <section className="space-y-3 rounded-md border p-4">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-medium">对象存储必填项</h3>
                  <p className="text-xs text-muted-foreground">
                    填写连接与凭据后即可测试上传；阿里云 OSS 会根据地域和 Bucket 自动生成推荐地址。
                  </p>
                </div>
                <Button
                  size="sm"
                  onClick={() =>
                    saveConfigs(
                      [
                        'upload_storage_backend',
                        'upload_oss_provider',
                        ...R2_REQUIRED_KEYS,
                        'upload_oss_cdn_domain',
                      ],
                      'S3 兼容对象存储',
                      { upload_storage_backend: 'oss', upload_oss_provider: provider },
                    )
                  }
                  disabled={savingKey !== null || !hasAllR2Required}
                  title={!hasAllR2Required ? '请先补齐对象存储必填项' : undefined}
                >
                  {isSavingR2 ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Save className="h-3.5 w-3.5" />
                  )}
                  <span className="ml-1">
                    {hasAllR2Required ? '保存对象存储' : `缺少 ${missingR2Keys.length} 项`}
                  </span>
                </Button>
              </div>

              <p className="rounded-md bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
                服务端统一使用 S3 兼容接口；选择服务商后可自动填充 Endpoint、Region 和推荐公网域名。
              </p>

              <div className="grid gap-3 md:grid-cols-2">
                <ConfigInput cfg={configs.upload_oss_endpoint} editing={editing} setValue={setValue} placeholder="https://<account-id>.r2.cloudflarestorage.com" />
                <ConfigInput cfg={configs.upload_oss_bucket} editing={editing} setValue={setStorageValue} placeholder="Bucket 名称" />
                <ConfigInput cfg={configs.upload_oss_access_key_id} editing={editing} setValue={setValue} placeholder="Access Key ID" />
                <ConfigInput cfg={configs.upload_oss_access_key_secret} editing={editing} setValue={setValue} placeholder="Secret Access Key" type="password" />
                {provider !== 'aliyun-oss' && (
                  <ConfigInput cfg={configs.upload_oss_region} editing={editing} setValue={setStorageValue} placeholder="auto" />
                )}
              </div>

              <details className="rounded-md border border-dashed px-3 py-2">
                <summary className="cursor-pointer text-sm font-medium">
                  高级可选：自定义访问域名 / 旧 CDN / 本地 Base URL
                </summary>
                <div className="mt-2 flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
                  <div className="space-y-1 text-xs text-muted-foreground">
                    <p>
                      公网域名留空并走 /api/cdn 代理时，建议把{' '}
                      <code className="font-mono">upload_local_base_url</code> 设为{' '}
                      {RECOMMENDED_UPLOAD_BASE_URL}。
                    </p>
                    <p>
                      <code className="font-mono">upload_oss_cdn_domain</code> 可填写阿里云 Bucket
                      公网域名、CDN 域名、R2 自定义域名或 r2.dev。
                    </p>
                  </div>
                  <div className="flex shrink-0 gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setValue('upload_local_base_url', RECOMMENDED_UPLOAD_BASE_URL)}
                    >
                      填入推荐 Base URL
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => saveConfigs(UPLOAD_ADVANCED_KEYS, '上传高级选项')}
                      disabled={savingKey !== null}
                    >
                      {isSavingAdvanced ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Save className="h-3.5 w-3.5" />
                      )}
                      <span className="ml-1">保存高级选项</span>
                    </Button>
                  </div>
                </div>
                <div className="mt-3 grid gap-3 md:grid-cols-2">
                  <ConfigInput cfg={configs.upload_oss_cdn_domain} editing={editing} setValue={setValue} placeholder="自定义 CDN 域名，可留空" />
                  <ConfigInput cfg={configs.upload_ozon_cdn_relay_url} editing={editing} setValue={setValue} placeholder="OZON CDN 中转，可留空" />
                  <ConfigInput cfg={configs.upload_local_base_url} editing={editing} setValue={setValue} placeholder={RECOMMENDED_UPLOAD_BASE_URL} />
                </div>
              </details>
            </section>

            <details className="rounded-md border p-4">
              <summary className="cursor-pointer text-sm font-medium">
                上传保护（默认值够用，测试 R2 可先不改）
              </summary>
              <div className="mt-4 space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <p className="text-xs text-muted-foreground">
                    频率限制、每日配额和 /cdn 防盗链。用户量上来或被刷上传时再重点调整。
                  </p>
                  <Button
                    size="sm"
                    onClick={() => saveConfigs(UPLOAD_SECURITY_KEYS, '上传保护')}
                    disabled={savingKey !== null}
                  >
                    {isSavingSecurity ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Save className="h-3.5 w-3.5" />
                    )}
                    <span className="ml-1">保存保护</span>
                  </Button>
                </div>

                <div className="grid gap-4 md:grid-cols-2">
                  <ConfigToggle cfg={configs.upload_rate_limit_enabled} editing={editing} setValue={setValue} />
                  <ConfigInput cfg={configs.upload_rate_limit_per_minute} editing={editing} setValue={setValue} />
                  <ConfigToggle cfg={configs.upload_daily_quota_enabled} editing={editing} setValue={setValue} />
                  <ConfigInput cfg={configs.upload_daily_quota_mb} editing={editing} setValue={setValue} />
                  <ConfigToggle cfg={configs.upload_referer_check_enabled} editing={editing} setValue={setValue} />
                </div>
              </div>
            </details>
          </CardContent>
        </details>
      </Card>
    </div>
  );
}
