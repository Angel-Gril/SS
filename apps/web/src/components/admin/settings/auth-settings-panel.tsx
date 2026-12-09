'use client';

import { useState } from 'react';
import { Loader2, RefreshCw, Save } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { toast } from '@/components/ui/use-toast';
import { api } from '@/lib/api';
import { ConfigInput, ConfigToggle } from './settings-fields';
import {
  ALIYUN_CREDENTIAL_SOURCE_LABELS,
  HUMAN_CHALLENGE_LABELS,
  SMS_PROVIDER_LABELS,
  resolveRuntimeState,
  runtimeSourceLabel,
  runtimeStateBadgeVariant,
  runtimeStateLabel,
  type HumanChallengeProvider,
  type RuntimeSelections,
  type RuntimeSelectionsRequestState,
  type SaveConfigsFn,
  type SmsProviderSelection,
  type SystemConfig,
} from './types';

export interface AuthSettingsPanelProps {
  items: SystemConfig[];
  editing: Record<string, string>;
  setEditing: (next: Record<string, string>) => void;
  savingKey: string | null;
  saveConfigs: SaveConfigsFn;
  runtimeSelections: RuntimeSelections | null;
  runtimeSelectionsRequestState: RuntimeSelectionsRequestState;
}

interface AliyunSmsResourceSnapshot {
  signs: Array<{ name: string; businessType: string | null }>;
  templates: Array<{
    code: string;
    name: string | null;
    signatureName: string | null;
    content: string;
    variableNames: string[];
  }>;
  truncated: boolean;
}

export const AUTH_SMS_POLICY_KEYS = [
  'feature_sms_register',
  'feature_sms_login',
  'auth_sms_code_ttl_seconds',
  'auth_sms_rate_limit_seconds',
  'auth_sms_daily_per_phone_limit',
  'auth_sms_daily_per_ip_limit',
  'auth_sms_daily_global_limit',
  'auth_sms_test_phone_whitelist',
];

const AUTH_SMS_PROVIDER_KEYS = ['auth_sms_provider'];

const AUTH_HUMAN_PROVIDER_KEYS = [
  'auth_human_challenge_provider',
  'feature_turnstile_login',
];

const AUTH_POW_KEYS = [
  'auth_pow_signing_secret',
  'auth_pow_difficulty',
  'auth_pow_ttl_seconds',
];

const AUTH_TENCENT_KEYS = [
  'auth_sms_tencent_secret_id',
  'auth_sms_tencent_secret_key',
  'auth_sms_tencent_region',
  'auth_sms_tencent_sdk_app_id',
  'auth_sms_tencent_sign_name',
  'auth_sms_tencent_template_id',
];

export const AUTH_ALIYUN_KEYS = [
  'auth_sms_aliyun_access_key_id',
  'auth_sms_aliyun_access_key_secret',
  'auth_sms_aliyun_credential_mode',
  'auth_sms_aliyun_role_name',
  'auth_sms_aliyun_sign_name',
  'auth_sms_aliyun_template_code',
  'auth_sms_aliyun_template_param_name',
  'auth_sms_aliyun_register_template_code',
  'auth_sms_aliyun_register_template_param_name',
  'auth_sms_aliyun_password_reset_template_code',
  'auth_sms_aliyun_password_reset_template_param_name',
  'auth_sms_aliyun_sms_login_template_code',
  'auth_sms_aliyun_sms_login_template_param_name',
];

export const AUTH_TURNSTILE_KEYS = [
  'auth_turnstile_site_key',
  'auth_turnstile_secret_key',
  'auth_turnstile_allowed_hostnames',
];

export function AuthSettingsPanel({
  items,
  editing,
  setEditing,
  savingKey,
  saveConfigs,
  runtimeSelections,
  runtimeSelectionsRequestState,
}: AuthSettingsPanelProps) {
  const configs = Object.fromEntries(items.map((item) => [item.key, item]));
  const provider = (editing.auth_sms_provider || 'env') as SmsProviderSelection;
  const aliyunCredentialMode = editing.auth_sms_aliyun_credential_mode || 'auto';
  const challengeProvider = (editing.auth_human_challenge_provider
    || (editing.feature_turnstile_login === 'true' ? 'cloudflare-turnstile' : 'disabled')) as HumanChallengeProvider;
  const setValue = (key: string, value: string) => setEditing({ ...editing, [key]: value });
  const selectAliyunCredentialMode = (mode: string) => {
    const clearCompatibilityKeys = mode === 'ecs_ram_role'
      || (mode === 'auto' && aliyunCredentialMode === 'access_key');
    setEditing({
      ...editing,
      auth_sms_aliyun_credential_mode: mode,
      ...(clearCompatibilityKeys ? {
        auth_sms_aliyun_access_key_id: '',
        auth_sms_aliyun_access_key_secret: '',
      } : {}),
    });
  };
  const isSavingSmsPolicy = savingKey === 'group:短信开关与安全策略';
  const isSavingSmsProvider = savingKey === 'group:短信服务商';
  const isSavingHumanProvider = savingKey === 'group:人机验证服务商';
  const isSavingPow = savingKey === 'group:浏览器工作量证明';
  const isSavingTencent = savingKey === 'group:腾讯云短信';
  const isSavingAliyun = savingKey === 'group:阿里云短信';
  const isSavingTurnstile = savingKey === 'group:Cloudflare Turnstile';
  const smsRuntime = runtimeSelections?.sms;
  const humanRuntime = runtimeSelections?.humanChallenge;
  const smsRuntimeState = resolveRuntimeState(runtimeSelectionsRequestState, {
    configured: smsRuntime?.configured,
    effectiveAvailable: Boolean(smsRuntime?.effectiveProvider),
  });
  const humanRuntimeState = resolveRuntimeState(runtimeSelectionsRequestState, {
    configured: humanRuntime?.configured,
    effectiveAvailable: Boolean(humanRuntime && humanRuntime.effectiveProvider !== 'disabled'),
    providerConfigValid: humanRuntime?.providerConfigValid,
    configurationValid: humanRuntime?.hostnameConfigValid,
    disabled: humanRuntime?.effectiveProvider === 'disabled',
  });
  const [aliyunResources, setAliyunResources] = useState<AliyunSmsResourceSnapshot | null>(null);
  const [loadingAliyunResources, setLoadingAliyunResources] = useState(false);

  const loadAliyunResources = async () => {
    setLoadingAliyunResources(true);
    const res = await api.get<AliyunSmsResourceSnapshot>('/api/admin/system-status/test/sms/aliyun-resources');
    setLoadingAliyunResources(false);
    if (res.code !== 1 || !res.data) {
      toast({ title: '阿里云短信资源查询失败', description: res.msg, variant: 'destructive' });
      return;
    }
    setAliyunResources(res.data);
    toast({
      title: '已读取阿里云短信资源',
      description: `${res.data.signs.length} 个签名，${res.data.templates.length} 个验证码模板`,
    });
  };

  const selectAliyunTemplate = (codeKey: string, paramKey: string, templateCode: string) => {
    const template = aliyunResources?.templates.find((item) => item.code === templateCode);
    setEditing({
      ...editing,
      [codeKey]: templateCode,
      ...(template?.variableNames.length === 1
        ? { [paramKey]: template.variableNames[0] || 'code' }
        : {}),
    });
  };
  const selectedAliyunSign = editing.auth_sms_aliyun_sign_name || '';
  const selectAliyunSign = (signName: string) => {
    const signChanged = signName !== selectedAliyunSign;
    setEditing({
      ...editing,
      auth_sms_aliyun_sign_name: signName,
      ...(signChanged ? {
        auth_sms_aliyun_template_code: '',
        auth_sms_aliyun_register_template_code: '',
        auth_sms_aliyun_password_reset_template_code: '',
        auth_sms_aliyun_sms_login_template_code: '',
      } : {}),
    });
  };
  const aliyunTemplateOptions = aliyunResources?.templates.filter((template) => (
    !selectedAliyunSign || !template.signatureName || template.signatureName === selectedAliyunSign
  )) || [];
  const aliyunPurposeTemplates = [
    {
      label: '注册验证码模板',
      description: '用于新用户手机号注册',
      codeKey: 'auth_sms_aliyun_register_template_code',
      paramKey: 'auth_sms_aliyun_register_template_param_name',
    },
    {
      label: '找回密码验证码模板',
      description: '用于未登录用户找回密码',
      codeKey: 'auth_sms_aliyun_password_reset_template_code',
      paramKey: 'auth_sms_aliyun_password_reset_template_param_name',
    },
    {
      label: '短信登录验证码模板',
      description: '用于短信验证码登录；功能开关默认关闭',
      codeKey: 'auth_sms_aliyun_sms_login_template_code',
      paramKey: 'auth_sms_aliyun_sms_login_template_param_name',
    },
  ];

  return (
    <div id="settings-panel-auth" className="space-y-4">
      <Card>
        <details className="group">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-6 py-4 [&::-webkit-details-marker]:hidden">
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <Badge variant="secondary">短信与人机验证</Badge>
              <span className="text-sm text-muted-foreground">
                注册短信、登录人机验证、测试短信白名单
              </span>
              <Badge variant={runtimeStateBadgeVariant(smsRuntimeState)}>
                短信：
                {runtimeSelectionsRequestState === 'ready' && smsRuntime
                  ? `${SMS_PROVIDER_LABELS[smsRuntime.effectiveProvider] || smsRuntime.effectiveProvider} · `
                  : ''}
                {runtimeStateLabel(smsRuntimeState)}
              </Badge>
              <Badge variant={runtimeStateBadgeVariant(humanRuntimeState)}>
                人机：
                {runtimeSelectionsRequestState === 'ready' && humanRuntime
                  ? `${HUMAN_CHALLENGE_LABELS[humanRuntime.effectiveProvider]} · `
                  : ''}
                {runtimeStateLabel(humanRuntimeState)}
              </Badge>
            </div>
            <span className="text-xs text-muted-foreground group-open:hidden">展开</span>
            <span className="hidden text-xs text-muted-foreground group-open:inline">收起</span>
          </summary>
          <CardContent className="space-y-6 border-t pt-5">
            <section className="space-y-3 rounded-md border bg-muted/20 p-4">
              <div>
                <h3 className="text-sm font-medium">当前运行状态</h3>
                <p className="mt-1 text-xs text-muted-foreground">
                  这里显示服务端实际生效值；下方选择器显示待保存的后台值，两者不会再混用。
                  VPS 的 HUMAN_CHALLENGE_PROVIDER / TURNSTILE_* 环境变量优先于后台配置。
                </p>
              </div>
              <div className="grid gap-2 md:grid-cols-2">
                <div className="flex flex-wrap items-center gap-2 rounded-md bg-background px-3 py-2 text-sm">
                  <div className="min-w-0 flex-1">
                    <span className="text-muted-foreground">短信当前生效：</span>
                    <span className="font-medium">
                      {runtimeSelectionsRequestState === 'loading'
                        ? '读取中'
                        : runtimeSelectionsRequestState === 'ready' && smsRuntime
                          ? SMS_PROVIDER_LABELS[smsRuntime.effectiveProvider] || smsRuntime.effectiveProvider
                          : '无法确认'}
                    </span>
                    {runtimeSelectionsRequestState === 'ready' && smsRuntime && (
                      <>
                        <span className="ml-2 text-xs text-muted-foreground">
                          配置来源：{runtimeSourceLabel(smsRuntime.source)}
                        </span>
                        {smsRuntime.effectiveProvider === 'aliyun' && smsRuntime.credentialSource && (
                          <span className="ml-2 text-xs text-muted-foreground">
                            凭证：{ALIYUN_CREDENTIAL_SOURCE_LABELS[smsRuntime.credentialSource]}
                          </span>
                        )}
                      </>
                    )}
                  </div>
                  <Badge className="shrink-0" variant={runtimeStateBadgeVariant(smsRuntimeState)}>
                    {runtimeStateLabel(smsRuntimeState)}
                  </Badge>
                </div>
                <div className="flex flex-wrap items-center gap-2 rounded-md bg-background px-3 py-2 text-sm">
                  <div className="min-w-0 flex-1">
                    <span className="text-muted-foreground">人机验证当前生效：</span>
                    <span className="font-medium">
                      {runtimeSelectionsRequestState === 'loading'
                        ? '读取中'
                        : runtimeSelectionsRequestState === 'ready' && humanRuntime
                          ? HUMAN_CHALLENGE_LABELS[humanRuntime.effectiveProvider]
                          : '无法确认'}
                    </span>
                    {runtimeSelectionsRequestState === 'ready' && humanRuntime && (
                      <span className="ml-2 text-xs text-muted-foreground">
                        配置来源：{runtimeSourceLabel(humanRuntime.source)}
                      </span>
                    )}
                  </div>
                  <Badge className="shrink-0" variant={runtimeStateBadgeVariant(humanRuntimeState)}>
                    {runtimeStateLabel(humanRuntimeState)}
                  </Badge>
                </div>
              </div>
              {(smsRuntime?.overridden || humanRuntime?.overridden) && (
                <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200">
                  当前存在环境变量或运行模式覆盖。保存后台值后，实际状态可能需要同步 VPS 环境配置并重启服务才会改变。
                </p>
              )}
              {smsRuntime?.warning && (
                <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200">
                  {smsRuntime.warning}
                </p>
              )}
            </section>

            <section className="space-y-3 rounded-md border p-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h3 className="text-sm font-medium">短信开关与安全策略</h3>
                  <p className="text-xs text-muted-foreground">控制注册/登录入口、验证码时效、频率和费用上限。</p>
                </div>
                <Button
                  size="sm"
                  onClick={() => saveConfigs(AUTH_SMS_POLICY_KEYS, '短信开关与安全策略')}
                  disabled={savingKey !== null}
                >
                  {isSavingSmsPolicy ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Save className="h-3.5 w-3.5" />
                  )}
                  <span className="ml-1">保存短信开关与安全策略</span>
                </Button>
              </div>
              <div className="grid gap-4 md:grid-cols-2">
                <ConfigToggle cfg={configs.feature_sms_register} editing={editing} setValue={setValue} />
                <ConfigToggle cfg={configs.feature_sms_login} editing={editing} setValue={setValue} />
              </div>
              <div className="grid gap-3 md:grid-cols-2">
                <ConfigInput cfg={configs.auth_sms_code_ttl_seconds} editing={editing} setValue={setValue} placeholder="300" />
                <ConfigInput cfg={configs.auth_sms_rate_limit_seconds} editing={editing} setValue={setValue} placeholder="60" />
                <ConfigInput cfg={configs.auth_sms_test_phone_whitelist} editing={editing} setValue={setValue} placeholder="13800138000,13900139000" />
              </div>
              <div className="space-y-3 border-t pt-3">
                <div>
                  <h4 className="text-sm font-medium">短信每日额度与费用熔断</h4>
                  <p className="text-xs text-muted-foreground">
                    无论阿里云、腾讯云还是 env 选择的正式短信服务，每次提交给供应商的发送尝试都会计数，
                    超时或结果不确定时也不会退还额度。
                    额度按 Asia/Shanghai 自然日重置；达到手机号、来源 IP 或全局任一上限后拒绝继续发送。
                  </p>
                </div>
                <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                  <ConfigInput cfg={configs.auth_sms_daily_per_phone_limit} editing={editing} setValue={setValue} type="number" placeholder="10" />
                  <ConfigInput cfg={configs.auth_sms_daily_per_ip_limit} editing={editing} setValue={setValue} type="number" placeholder="100" />
                  <ConfigInput cfg={configs.auth_sms_daily_global_limit} editing={editing} setValue={setValue} type="number" placeholder="1000" />
                </div>
                <p className="text-xs text-muted-foreground">
                  三项均为强制安全上限，不能填写 0。全局额度按当前 Redis 实例统计，国内与国外独立部署分别计数。
                </p>
              </div>
            </section>

            <section className="space-y-3 rounded-md border p-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h3 className="text-sm font-medium">短信服务商</h3>
                  <p className="text-xs text-muted-foreground">
                    正式云端可选择阿里云或腾讯云短信；服务器环境表示继续读取 VPS .env。
                  </p>
                </div>
                <Button
                  size="sm"
                  onClick={() => saveConfigs(AUTH_SMS_PROVIDER_KEYS, '短信服务商')}
                  disabled={savingKey !== null}
                >
                  {isSavingSmsProvider ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Save className="h-3.5 w-3.5" />
                  )}
                  <span className="ml-1">保存短信服务商</span>
                </Button>
              </div>
              <div className="grid gap-2 md:grid-cols-4">
                {[
                  { value: 'aliyun', label: '阿里云短信', desc: '国内验证码' },
                  { value: 'tencent', label: '腾讯云短信', desc: '正式注册验证码' },
                  { value: 'env', label: '服务器环境', desc: '读取 VPS .env' },
                  { value: 'console', label: 'Console 测试', desc: '只写日志不发短信' },
                ].map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    onClick={() => setValue('auth_sms_provider', option.value)}
                    className={`rounded-md border px-3 py-2 text-left transition-colors ${
                      provider === option.value ? 'border-primary bg-primary/5' : 'hover:bg-muted/50'
                    }`}
                  >
                    <span className="block text-sm font-medium">{option.label}</span>
                    <span className="text-xs text-muted-foreground">{option.desc}</span>
                  </button>
                ))}
              </div>
            </section>

            {provider === 'aliyun' && (
              <details className="rounded-md border">
                <summary className="cursor-pointer list-none px-4 py-3 text-sm font-medium [&::-webkit-details-marker]:hidden">
                  阿里云短信配置
                  <span className="ml-2 text-xs font-normal text-muted-foreground">默认收起</span>
                </summary>
                <section className="space-y-3 border-t p-4">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0">
                      <h3 className="text-sm font-medium">阿里云短信</h3>
                      <p className="text-xs text-muted-foreground">
                        使用 Dysmsapi 2017-05-25 SendSms；模板变量默认按 {`{"code":"123456"}`} 发送。
                      </p>
                    </div>
                    <div className="flex w-full flex-col gap-2 sm:w-auto sm:shrink-0 sm:flex-row sm:items-center">
                      <Button
                        size="sm"
                        variant="outline"
                        className="w-full sm:w-auto"
                        onClick={loadAliyunResources}
                        disabled={loadingAliyunResources}
                      >
                        {loadingAliyunResources ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <RefreshCw className="h-3.5 w-3.5" />
                        )}
                        <span className="ml-1">读取已审核资源</span>
                      </Button>
                      <Button
                        size="sm"
                        className="w-full sm:w-auto"
                        onClick={() => saveConfigs(AUTH_ALIYUN_KEYS, '阿里云短信')}
                        disabled={savingKey !== null}
                      >
                        {isSavingAliyun ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Save className="h-3.5 w-3.5" />
                        )}
                        <span className="ml-1">保存阿里云短信</span>
                      </Button>
                    </div>
                  </div>

                  <div className="grid gap-3 md:grid-cols-2">
                    <div className="space-y-2 md:col-span-2">
                      <Label className="text-sm font-medium">凭证来源</Label>
                      <div className="grid min-w-0 gap-2 sm:grid-cols-3">
                        {[
                          { value: 'auto', label: '默认凭证链', desc: '兼容模式：有完整 AccessKey 时优先使用，否则走默认链并强制 IMDSv2' },
                          { value: 'ecs_ram_role', label: 'ECS RAM 角色', desc: '使用当前阿里云 ECS 的实例角色' },
                          { value: 'access_key', label: 'AccessKey', desc: '使用下方显式密钥' },
                        ].map((option) => (
                          <button
                            key={option.value}
                            type="button"
                            onClick={() => selectAliyunCredentialMode(option.value)}
                            className={`min-w-0 rounded-md border px-3 py-2 text-left transition-colors ${
                              aliyunCredentialMode === option.value ? 'border-primary bg-primary/5' : 'hover:bg-muted/50'
                            }`}
                          >
                            <span className="block text-sm font-medium">{option.label}</span>
                            <span className="block break-words text-xs text-muted-foreground">{option.desc}</span>
                          </button>
                        ))}
                      </div>
                    </div>
                    {aliyunCredentialMode === 'ecs_ram_role' && (
                      <ConfigInput cfg={configs.auth_sms_aliyun_role_name} editing={editing} setValue={setValue} placeholder="留空自动发现实例角色" />
                    )}
                    {(aliyunCredentialMode === 'access_key' || aliyunCredentialMode === 'auto') && (
                      <>
                        {aliyunCredentialMode === 'auto' && (
                          <p className="text-xs text-muted-foreground md:col-span-2">
                            auto 模式保留旧部署兼容性：下方填写完整 AccessKey 时会优先使用；不填写则使用默认凭证链。
                          </p>
                        )}
                        <ConfigInput cfg={configs.auth_sms_aliyun_access_key_id} editing={editing} setValue={setValue} type="password" placeholder="AccessKey ID" />
                        <ConfigInput cfg={configs.auth_sms_aliyun_access_key_secret} editing={editing} setValue={setValue} type="password" placeholder="AccessKey Secret" />
                      </>
                    )}
                    {aliyunResources?.signs.length ? (
                      <div className="space-y-1.5">
                        <Label className="text-sm font-medium">已审核签名</Label>
                        <select
                          className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                          value={editing.auth_sms_aliyun_sign_name || ''}
                          onChange={(event) => selectAliyunSign(event.target.value)}
                        >
                          <option value="">请选择签名</option>
                          {aliyunResources.signs.map((sign) => (
                            <option key={sign.name} value={sign.name}>
                              {sign.name}{sign.businessType ? ` (${sign.businessType})` : ''}
                            </option>
                          ))}
                        </select>
                      </div>
                    ) : (
                      <ConfigInput cfg={configs.auth_sms_aliyun_sign_name} editing={editing} setValue={setValue} placeholder="已审核签名" />
                    )}
                    {aliyunPurposeTemplates.map((purpose) => (
                      <div key={purpose.codeKey} className="space-y-3 rounded-md border p-3 md:col-span-2">
                        <div>
                          <Label className="text-sm font-medium">{purpose.label}</Label>
                          <p className="text-xs text-muted-foreground">{purpose.description}</p>
                        </div>
                        <div className="grid gap-3 md:grid-cols-2">
                          {aliyunResources ? (
                            <div className="space-y-1.5">
                              <Label className="text-sm font-medium">已审核模板</Label>
                              <select
                                className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                                value={editing[purpose.codeKey] || ''}
                                onChange={(event) => selectAliyunTemplate(
                                  purpose.codeKey,
                                  purpose.paramKey,
                                  event.target.value,
                                )}
                              >
                                <option value="">请选择模板</option>
                                {aliyunTemplateOptions.map((template) => (
                                  <option key={template.code} value={template.code}>
                                    {template.name || template.code} ({template.code})
                                  </option>
                                ))}
                              </select>
                              {selectedAliyunSign && aliyunTemplateOptions.length === 0 && (
                                <p className="text-xs text-destructive">当前签名没有可用的已审核验证码模板</p>
                              )}
                            </div>
                          ) : (
                            <ConfigInput cfg={configs[purpose.codeKey]} editing={editing} setValue={setValue} placeholder="SMS_123456789" />
                          )}
                          <ConfigInput cfg={configs[purpose.paramKey]} editing={editing} setValue={setValue} placeholder="code" />
                        </div>
                      </div>
                    ))}
                    <details className="rounded-md border p-3 md:col-span-2">
                      <summary className="cursor-pointer text-sm font-medium">旧版单模板兼容</summary>
                      <p className="mt-2 text-xs text-muted-foreground">
                        仅在未填写注册专用模板时作为注册模板使用，不会用于找回密码或短信登录。
                      </p>
                      <div className="mt-3 grid gap-3 md:grid-cols-2">
                        <ConfigInput cfg={configs.auth_sms_aliyun_template_code} editing={editing} setValue={setValue} placeholder="SMS_123456789" />
                        <ConfigInput cfg={configs.auth_sms_aliyun_template_param_name} editing={editing} setValue={setValue} placeholder="code" />
                      </div>
                    </details>
                  </div>
                  {aliyunResources?.truncated && (
                    <p className="text-xs text-muted-foreground">
                      阿里云返回的资源超过单页上限，当前仅显示前 50 条，请在控制台确认其余候选。
                    </p>
                  )}
                </section>
              </details>
            )}

            {provider === 'tencent' && (
              <details className="rounded-md border">
                <summary className="cursor-pointer list-none px-4 py-3 text-sm font-medium [&::-webkit-details-marker]:hidden">
                  腾讯云短信配置
                  <span className="ml-2 text-xs font-normal text-muted-foreground">默认收起</span>
                </summary>
                <section className="space-y-3 border-t p-4">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <h3 className="text-sm font-medium">腾讯云短信</h3>
                      <p className="text-xs text-muted-foreground">
                        模板变量当前按 {`{1}=验证码`} 发送，腾讯云模板需保持一致。
                      </p>
                    </div>
                    <Button
                      size="sm"
                      onClick={() => saveConfigs(AUTH_TENCENT_KEYS, '腾讯云短信')}
                      disabled={savingKey !== null}
                    >
                      {isSavingTencent ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Save className="h-3.5 w-3.5" />
                      )}
                      <span className="ml-1">保存腾讯云短信</span>
                    </Button>
                  </div>

                  <div className="grid gap-3 md:grid-cols-2">
                    <ConfigInput cfg={configs.auth_sms_tencent_secret_id} editing={editing} setValue={setValue} type="password" placeholder="SecretId" />
                    <ConfigInput cfg={configs.auth_sms_tencent_secret_key} editing={editing} setValue={setValue} type="password" placeholder="SecretKey" />
                    <ConfigInput cfg={configs.auth_sms_tencent_region} editing={editing} setValue={setValue} placeholder="ap-guangzhou" />
                    <ConfigInput cfg={configs.auth_sms_tencent_sdk_app_id} editing={editing} setValue={setValue} placeholder="SDK AppId" />
                    <ConfigInput cfg={configs.auth_sms_tencent_sign_name} editing={editing} setValue={setValue} placeholder="已审核签名" />
                    <ConfigInput cfg={configs.auth_sms_tencent_template_id} editing={editing} setValue={setValue} placeholder="模板 ID" />
                  </div>
                </section>
              </details>
            )}

            <section className="space-y-3 rounded-md border p-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h3 className="text-sm font-medium">人机验证服务商</h3>
                  <p className="text-xs text-muted-foreground">
                    国内可使用免费的浏览器工作量证明；国外可继续使用 Cloudflare Turnstile。
                  </p>
                </div>
                <Button
                  size="sm"
                  onClick={() => saveConfigs(
                    AUTH_HUMAN_PROVIDER_KEYS,
                    '人机验证服务商',
                    {
                      auth_human_challenge_provider: challengeProvider,
                      feature_turnstile_login: challengeProvider === 'cloudflare-turnstile' ? 'true' : 'false',
                    },
                  )}
                  disabled={savingKey !== null}
                >
                  {isSavingHumanProvider ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Save className="h-3.5 w-3.5" />
                  )}
                  <span className="ml-1">保存人机验证服务商</span>
                </Button>
              </div>
              <div className="grid gap-2 md:grid-cols-3">
                {[
                  { value: 'builtin-pow', label: '浏览器工作量证明', desc: '无第三方费用，自动完成' },
                  { value: 'cloudflare-turnstile', label: 'Cloudflare Turnstile', desc: '适合海外网络' },
                  { value: 'disabled', label: '关闭验证', desc: '仅建议本地开发' },
                ].map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    onClick={() => setEditing({ ...editing, auth_human_challenge_provider: option.value, feature_turnstile_login: option.value === 'cloudflare-turnstile' ? 'true' : 'false' })}
                    className={`rounded-md border px-3 py-2 text-left transition-colors ${
                      challengeProvider === option.value ? 'border-primary bg-primary/5' : 'hover:bg-muted/50'
                    }`}
                  >
                    <span className="block text-sm font-medium">{option.label}</span>
                    <span className="text-xs text-muted-foreground">{option.desc}</span>
                  </button>
                ))}
              </div>
              {challengeProvider === 'builtin-pow' && (
                <details className="rounded-md border border-dashed">
                  <summary className="cursor-pointer list-none px-3 py-2 text-sm font-medium [&::-webkit-details-marker]:hidden">
                    浏览器工作量证明参数
                    <span className="ml-2 text-xs font-normal text-muted-foreground">默认收起</span>
                  </summary>
                  <div className="space-y-3 border-t p-3">
                    <div className="flex justify-end">
                      <Button
                        size="sm"
                        onClick={() => saveConfigs(AUTH_POW_KEYS, '浏览器工作量证明')}
                        disabled={savingKey !== null}
                      >
                        {isSavingPow ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Save className="h-3.5 w-3.5" />
                        )}
                        <span className="ml-1">保存 PoW 参数</span>
                      </Button>
                    </div>
                    <div className="grid gap-3 md:grid-cols-2">
                      <ConfigInput cfg={configs.auth_pow_signing_secret} editing={editing} setValue={setValue} type="password" placeholder="至少 32 位随机密钥" />
                      <ConfigInput cfg={configs.auth_pow_difficulty} editing={editing} setValue={setValue} placeholder="4" />
                      <ConfigInput cfg={configs.auth_pow_ttl_seconds} editing={editing} setValue={setValue} placeholder="120" />
                      <p className="md:col-span-2 text-xs text-muted-foreground">建议难度 4-5 个十六进制前导零、有效期 120 秒；难度越高，低性能设备需要更久。</p>
                    </div>
                  </div>
                </details>
              )}
              {challengeProvider === 'cloudflare-turnstile' && (
                <details className="rounded-md border border-dashed">
                  <summary className="cursor-pointer list-none px-3 py-2 text-sm font-medium [&::-webkit-details-marker]:hidden">
                    Cloudflare Turnstile 配置
                    <span className="ml-2 text-xs font-normal text-muted-foreground">默认收起</span>
                  </summary>
                  <div className="space-y-3 border-t p-3">
                    <div className="flex items-center justify-between gap-3">
                      <p className="text-xs text-muted-foreground">
                        Site Key 给前端展示，Secret Key 给后端校验；不要把 Secret 填到 Site Key。
                      </p>
                      <Button
                        size="sm"
                        onClick={() => saveConfigs(AUTH_TURNSTILE_KEYS, 'Cloudflare Turnstile')}
                        disabled={savingKey !== null}
                      >
                        {isSavingTurnstile ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Save className="h-3.5 w-3.5" />
                        )}
                        <span className="ml-1">保存 Turnstile</span>
                      </Button>
                    </div>
                    <div className="grid gap-3 md:grid-cols-2">
                      <ConfigInput cfg={configs.auth_turnstile_site_key} editing={editing} setValue={setValue} placeholder="0x4AAAA..." />
                      <ConfigInput cfg={configs.auth_turnstile_secret_key} editing={editing} setValue={setValue} type="password" placeholder="0x4AAAA... secret" />
                      <div className="md:col-span-2">
                        <ConfigInput cfg={configs.auth_turnstile_allowed_hostnames} editing={editing} setValue={setValue} placeholder="example.com,www.example.com" />
                      </div>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      使用英文逗号分隔精确 hostname，不要填写 https://、端口、路径或通配符。
                      留空或配置非法时 Turnstile 会拒绝通过；生产环境应填写全部实际登录域名。
                    </p>
                  </div>
                </details>
              )}
            </section>
          </CardContent>
        </details>
      </Card>
    </div>
  );
}
