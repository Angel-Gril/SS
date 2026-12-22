'use client';

import { useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, Loader2, Save, XCircle } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { toast } from '@/components/ui/use-toast';
import { AiPromptTemplateEditor } from '@/components/admin/ai-prompt-template-editor';
import { ExtensionAiAdminControls } from '@/components/admin/extension-ai-admin-controls';
import { api } from '@/lib/api';
import {
  ConfigInput,
  ConfigTextarea,
  ConfigToggle,
  MetricChip,
  SecretConfigInput,
} from './settings-fields';
import {
  isSavedMaskedSecret,
  type AiUsageDiagnostics,
  type SaveConfigsFn,
  type SystemConfig,
} from './types';

export interface AiSettingsPanelProps {
  items: SystemConfig[];
  editing: Record<string, string>;
  setEditing: (next: Record<string, string>) => void;
  savingKey: string | null;
  saveConfigs: SaveConfigsFn;
  aiUsage: AiUsageDiagnostics | null;
}

const AI_PROVIDER_KEYS = [
  'ai_provider',
  'ai_provider_label',
  'ai_base_url',
  'ai_api_key',
  'ai_model',
  'ai_product_title_model',
  'ai_product_description_model',
  'ai_timeout_ms',
];

const AI_IMAGE_PROVIDER_KEYS = [
  'ai_image_provider',
  'ai_image_base_url',
  'ai_image_api_key',
  'ai_image_model',
  'ai_image_text_to_image_model',
  'ai_image_text_to_image_cost_cents',
];

const AI_IMAGE_TRANSLATION_PROVIDER_KEYS = [
  'ai_image_translation_provider',
  'ai_image_translation_base_url',
  'ai_image_translation_api_key',
  'ai_image_translation_model',
  'ai_image_translation_category_glossary_json',
];

const AI_TEXT_LIMIT_KEYS = [
  'ai_user_daily_category_translation_limit',
  'ai_user_daily_product_generation_limit',
];

const AI_MEDIA_LIMIT_KEYS = [
  'ai_user_daily_image_generation_limit',
  'ai_user_daily_image_translation_limit',
  'ai_image_generation_cost_cents',
  'ai_image_translation_cost_cents',
  'ai_daily_budget_cents',
];

const AI_TEXT_FEATURE_KEYS = [
  'ai_category_translation_enabled',
  'ai_product_generation_enabled',
];

const AI_MEDIA_FEATURE_KEYS = [
  'ai_image_generation_enabled',
];

const AI_IMAGE_PROVIDER_PRESETS = [
  { value: 'disabled', label: '关闭', desc: '不允许创建新的生图任务', baseUrl: '', model: '' },
  {
    value: 'dashscope-wanx',
    label: '阿里云百炼 · 通义万相',
    desc: '国内部署候选；正式任务需完成精确模型、成本与质量验收',
    baseUrl: 'https://dashscope.aliyuncs.com/api/v1',
    model: 'wanx2.1-t2i-turbo',
  },
  {
    value: 'openai-images',
    label: 'OpenAI Images',
    desc: '国外部署候选；正式任务需完成精确模型、成本与质量验收',
    baseUrl: 'https://api.openai.com/v1',
    model: 'gpt-image-1',
  },
  {
    value: 'custom',
    label: 'OpenAI-compatible 自定义网关',
    desc: '兼容 OpenAI Images 文生图协议；按配置的模型与确认单价执行任务',
    baseUrl: '',
    model: '',
  },
] as const;

function isOfficialOpenAiImagesBaseUrl(value: string): boolean {
  const normalized = value.trim();
  if (!normalized || normalized.includes('?') || normalized.includes('#')) return false;
  try {
    const parsed = new URL(normalized);
    const normalizedPath = parsed.pathname.replace(/\/+$/, '');
    return parsed.protocol === 'https:'
      && parsed.hostname.toLowerCase() === 'api.openai.com'
      && !parsed.port
      && !parsed.username
      && !parsed.password
      && (normalizedPath === '' || normalizedPath === '/v1');
  } catch {
    return false;
  }
}

function openAiCompatibleBaseUrlProblem(value: string): string | null {
  const normalized = value.trim();
  if (!normalized) return null;
  try {
    const parsed = new URL(normalized);
    const path = parsed.pathname.replace(/\/+$/u, '');
    if (/(?:^|\/)images?$/iu.test(path)) {
      return 'Base URL 不能包含 /image 或 /images；请填写 API 根地址，例如 https://image.xiaoyiapi.xyz/v1。';
    }
    if (/\/images\/(?:generations|edits|tasks)(?:\/|$)/iu.test(path)) {
      return 'Base URL 不能包含 /images/generations、/images/edits 等具体接口路径；请填写 API 根地址。';
    }
    return null;
  } catch {
    return null;
  }
}

const AI_IMAGE_TRANSLATION_PROVIDER_PRESETS = [
  {
    value: 'disabled',
    label: '关闭',
    desc: '未通过沙箱门禁前保持关闭',
    baseUrl: '',
    model: 'qwen-mt-image',
  },
  {
    value: 'dashscope-qwen-mt-image',
    label: 'DashScope · qwen-mt-image',
    desc: '图片翻译异步任务；需要 Unit 0B 沙箱证据',
    baseUrl: 'https://dashscope.aliyuncs.com/api/v1',
    model: 'qwen-mt-image',
  },
] as const;

const AI_PROMPT_KEYS = [
  'ai_category_translation_prompt',
  'ai_product_title_prompt',
  'ai_product_description_prompt',
];

export function AiSettingsPanel({
  items,
  editing,
  setEditing,
  savingKey,
  saveConfigs,
  aiUsage,
}: AiSettingsPanelProps) {
  const configs = Object.fromEntries(items.map((item) => [item.key, item]));
  const provider = editing.ai_provider || 'disabled';
  const imageProvider = editing.ai_image_provider || 'disabled';
  const translationProvider = editing.ai_image_translation_provider || 'disabled';
  const [testingImageProvider, setTestingImageProvider] = useState(false);
  const [imageTestResult, setImageTestResult] = useState<{
    ok: boolean;
    message: string;
    fingerprint: string;
  } | null>(null);
  const setValue = (key: string, value: string) => {
    if (AI_IMAGE_PROVIDER_KEYS.includes(key)) setImageTestResult(null);
    setEditing({ ...editing, [key]: value });
  };
  const isSavingProvider = savingKey === 'group:AI 服务';
  const isSavingLimits = savingKey === 'group:AI 额度';
  const isSavingPrompts = savingKey === 'group:AI 兼容提示词';
  const isSavingFeatures = savingKey === 'group:AI 功能开关';
  const providerReady =
    provider === 'custom' &&
    (editing.ai_base_url || '').trim() &&
    (editing.ai_api_key || '').trim() &&
    (editing.ai_model || '').trim();
  const imageProviderEndpointMismatch = imageProvider === 'openai-images'
    && Boolean((editing.ai_image_base_url || '').trim())
    && !isOfficialOpenAiImagesBaseUrl(editing.ai_image_base_url || '');
  const imageProviderBaseUrlProblem = imageProvider === 'custom'
    ? openAiCompatibleBaseUrlProblem(editing.ai_image_base_url || '')
    : null;
  const imageProviderReady =
    imageProvider !== 'disabled' &&
    !imageProviderEndpointMismatch &&
    !imageProviderBaseUrlProblem &&
    Boolean((editing.ai_image_base_url || '').trim()) &&
    Boolean((editing.ai_image_api_key || '').trim()) &&
    Boolean((editing.ai_image_model || '').trim());
  const imageApiKeyForTest = isSavedMaskedSecret(
    editing.ai_image_api_key || '',
    configs.ai_image_api_key?.value,
  )
    ? ''
    : editing.ai_image_api_key || '';
  const imageTestFingerprint = JSON.stringify({
    provider: imageProvider,
    baseUrl: editing.ai_image_base_url || '',
    apiKey: editing.ai_image_api_key || '',
    model: editing.ai_image_model || '',
  });
  const imageTestFingerprintRef = useRef(imageTestFingerprint);
  imageTestFingerprintRef.current = imageTestFingerprint;

  function selectImageProvider(nextProvider: (typeof AI_IMAGE_PROVIDER_PRESETS)[number]) {
    setImageTestResult(null);
    setEditing({
      ...editing,
      ai_image_provider: nextProvider.value,
      ai_image_base_url: nextProvider.baseUrl,
      ai_image_model: nextProvider.model,
    });
  }

  function switchImageProviderToCustomGateway() {
    setImageTestResult(null);
    setEditing({ ...editing, ai_image_provider: 'custom' });
  }

  function selectTranslationProvider(
    nextProvider: (typeof AI_IMAGE_TRANSLATION_PROVIDER_PRESETS)[number],
  ) {
    setEditing({
      ...editing,
      ai_image_translation_provider: nextProvider.value,
      ai_image_translation_base_url: nextProvider.baseUrl,
      ai_image_translation_model: nextProvider.model,
    });
  }

  async function testAiImageProvider() {
    const testedFingerprint = imageTestFingerprint;
    setTestingImageProvider(true);
    setImageTestResult(null);
    try {
      const res = await api.post<{
        detail?: string;
        provider?: string;
        verification?: 'remote' | 'config-only';
      }>(
        '/api/admin/system-status/test/ai-image',
        {
          provider: imageProvider,
          baseUrl: editing.ai_image_base_url || '',
          apiKey: imageApiKeyForTest,
          model: editing.ai_image_model || '',
        },
      );
      const configOnly = res.code === 1 && res.data?.verification === 'config-only';
      const message = configOnly
        ? '配置格式有效；本次未请求供应商，API Key 与模型需在受控图片任务中验证。'
        : res.data?.detail ||
          res.msg ||
          (res.code === 1 ? '供应商连接正常' : '连接测试失败，请检查配置');
      if (imageTestFingerprintRef.current !== testedFingerprint) return;
      setImageTestResult({ ok: res.code === 1, message, fingerprint: testedFingerprint });
      toast({
        title: res.code === 1
          ? configOnly ? '配置格式有效，凭据尚未验证' : '鉴权与模型目录正常'
          : '供应商配置检查失败',
        description: message,
        ...(res.code === 1 ? {} : { variant: 'destructive' as const }),
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : '网络请求失败';
      if (imageTestFingerprintRef.current !== testedFingerprint) return;
      setImageTestResult({ ok: false, message, fingerprint: testedFingerprint });
      toast({ title: '供应商配置检查失败', description: message, variant: 'destructive' });
    } finally {
      setTestingImageProvider(false);
    }
  }

  return (
    <div id="settings-panel-ai" className="space-y-4">
      <Card>
        <details className="group">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-6 py-4 [&::-webkit-details-marker]:hidden">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="secondary">AI 翻译与生成</Badge>
              <span className="text-sm text-muted-foreground">
                自定义 OpenAI-compatible 接口、缓存、用户每日额度
              </span>
              <Badge variant={providerReady ? 'default' : 'outline'}>
                {providerReady ? '接口已配置' : '默认关闭'}
              </Badge>
            </div>
            <span className="text-xs text-muted-foreground group-open:hidden">展开</span>
            <span className="hidden text-xs text-muted-foreground group-open:inline">收起</span>
          </summary>
          <CardContent className="space-y-6 border-t pt-5">
            <section className="rounded-md border bg-muted/20 p-4">
              <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
                <div>
                  <h3 className="text-sm font-medium">AI 文本服务（客服与网页端翻译/文案）</h3>
                  <p className="mt-1 text-xs text-muted-foreground">
                    用于 ERP 网页端买家客服翻译/回复（/chat）与采集库类目/文本翻译；DeepSeek、MiniMax、OpenRouter 等均按 OpenAI-compatible 兼容接口配置（与精铺扩展本机密钥相互独立）。
                  </p>
                </div>
                <Badge variant={providerReady ? 'default' : 'secondary'}>
                  {providerReady ? '接口已配置' : '默认关闭'}
                </Badge>
              </div>
            </section>

            <section className="space-y-3 rounded-md border p-4">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-medium">接口配置</h3>
                  <p className="text-xs text-muted-foreground">
                    Base URL 填到 /v1；系统会请求 /chat/completions。
                  </p>
                </div>
                <Button
                  size="sm"
                  onClick={() => saveConfigs(AI_PROVIDER_KEYS, 'AI 服务')}
                  disabled={savingKey !== null}
                >
                  {isSavingProvider ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Save className="h-3.5 w-3.5" />
                  )}
                  <span className="ml-1">保存接口</span>
                </Button>
              </div>

              <div className="grid gap-2 md:grid-cols-2">
                {[
                  { value: 'disabled', label: '关闭', desc: '不调用外部 AI' },
                  { value: 'custom', label: '自定义接口', desc: 'OpenAI-compatible' },
                ].map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    onClick={() => setValue('ai_provider', option.value)}
                    className={`rounded-md border px-3 py-2 text-left transition-colors ${
                      provider === option.value ? 'border-primary bg-primary/5' : 'hover:bg-muted/50'
                    }`}
                  >
                    <span className="block text-sm font-medium">{option.label}</span>
                    <span className="text-xs text-muted-foreground">{option.desc}</span>
                  </button>
                ))}
              </div>

              <div className="grid gap-3 md:grid-cols-2">
                <ConfigInput cfg={configs.ai_provider_label} editing={editing} setValue={setValue} placeholder="DeepSeek / MiniMax / 自定义网关" />
                <ConfigInput cfg={configs.ai_base_url} editing={editing} setValue={setValue} placeholder="https://api.deepseek.com/v1" />
                <ConfigInput cfg={configs.ai_api_key} editing={editing} setValue={setValue} type="password" placeholder="API Key" />
                <ConfigInput cfg={configs.ai_model} editing={editing} setValue={setValue} placeholder="deepseek-chat" />
                <ConfigInput cfg={configs.ai_product_title_model} editing={editing} setValue={setValue} placeholder="可选：fast title model" />
                <ConfigInput cfg={configs.ai_product_description_model} editing={editing} setValue={setValue} placeholder="可选：strong copy model" />
                <ConfigInput cfg={configs.ai_timeout_ms} editing={editing} setValue={setValue} placeholder="30000" />
              </div>
            </section>

            <details className="group rounded-md border bg-muted/10">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 text-xs font-medium text-muted-foreground [&::-webkit-details-marker]:hidden">
                <div className="flex flex-wrap items-center gap-2">
                  <span>高级：云端托管 AI 生图 / 图片翻译 / Prompt Registry 与退役开关（精铺直连无需配置，仅 SaaS 云端托管模式需要）</span>
                  <Badge variant={imageProvider === 'disabled' && translationProvider === 'disabled' ? 'outline' : 'secondary'}>
                    {imageProvider === 'disabled' && translationProvider === 'disabled' ? '已全部关闭' : '部分已配置'}
                  </Badge>
                </div>
                <span className="shrink-0 group-open:hidden">展开</span>
                <span className="hidden shrink-0 group-open:inline">收起</span>
              </summary>
              <div className="space-y-6 border-t p-4">
            <section className="space-y-3 rounded-md border bg-background p-4">
              <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
                <div>
                  <h3 className="text-sm font-medium">AI 生图基础平台</h3>
                  <p className="mt-1 text-xs text-muted-foreground">
                    此处保存供应商参数。OpenAI-compatible 只检查鉴权与模型目录，不验证生图或改图；DashScope
                    当前只校验配置格式。真实 Provider 任务按已配置的模型、单价、租户权限和
                    预算执行；检查通过不会自动开启工作流。
                  </p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    <Badge variant="outline">任务队列：基础就绪</Badge>
                    <Badge variant="outline">对象存储：基础就绪</Badge>
                    <Badge variant={imageProviderReady ? 'default' : 'secondary'}>
                      {imageProviderReady ? '配置项已填写' : '等待供应商配置'}
                    </Badge>
                    <Badge variant="outline">调度：由功能开关控制</Badge>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={testAiImageProvider}
                    disabled={!imageProviderReady || testingImageProvider}
                  >
                    {testingImageProvider ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <CheckCircle2 className="h-3.5 w-3.5" />
                    )}
                    <span className="ml-1">检查供应商配置</span>
                  </Button>
                  <Button
                    size="sm"
                    onClick={() => saveConfigs(AI_IMAGE_PROVIDER_KEYS, 'AI 生图服务')}
                    disabled={savingKey !== null || imageProviderEndpointMismatch || Boolean(imageProviderBaseUrlProblem)}
                  >
                    {savingKey === 'group:AI 生图服务' ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Save className="h-3.5 w-3.5" />
                    )}
                    <span className="ml-1">保存生图配置</span>
                  </Button>
                </div>
              </div>

              <div className="grid gap-2 lg:grid-cols-3">
                {AI_IMAGE_PROVIDER_PRESETS.map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    onClick={() => selectImageProvider(option)}
                    className={[
                      'rounded-md border px-3 py-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                      imageProvider === option.value ? 'border-primary bg-primary/5' : 'hover:bg-muted/50',
                    ].join(' ')}
                  >
                    <span className="block text-sm font-medium">{option.label}</span>
                    <span className="mt-1 block text-xs text-muted-foreground">{option.desc}</span>
                  </button>
                ))}
              </div>

              {imageProviderEndpointMismatch && (
                <div className="flex flex-col gap-3 rounded-md border border-amber-300 bg-amber-50 p-3 text-amber-950 md:flex-row md:items-center md:justify-between">
                  <div className="flex min-w-0 items-start gap-2">
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                    <p className="text-xs leading-5">
                      当前 Base URL 是第三方中转，不能标记为官方 OpenAI Images。
                      请切换为自定义网关；现有域名、模型和密钥会保留。
                    </p>
                  </div>
                  <Button type="button" size="sm" variant="outline" onClick={switchImageProviderToCustomGateway}>
                    切换为自定义网关
                  </Button>
                </div>
              )}

              {imageProviderBaseUrlProblem && (
                <div className="rounded-md border border-red-300 bg-red-50 p-3 text-xs leading-5 text-red-900">
                  {imageProviderBaseUrlProblem}
                </div>
              )}

              <div className="grid gap-3 md:grid-cols-2">
                <ConfigInput cfg={configs.ai_image_base_url} editing={editing} setValue={setValue} placeholder="选择 Provider 后自动填充" />
                <ConfigInput cfg={configs.ai_image_model} editing={editing} setValue={setValue} placeholder="选择 Provider 后自动填充" />
                <ConfigInput cfg={configs.ai_image_text_to_image_model} editing={editing} setValue={setValue} placeholder="留空继承；Wanx 可填 wanx2.1-t2i-turbo" />
                <ConfigInput cfg={configs.ai_image_text_to_image_cost_cents} editing={editing} setValue={setValue} placeholder="独立文生图的已确认单价" />
                <SecretConfigInput cfg={configs.ai_image_api_key} editing={editing} setValue={setValue} placeholder="填写供应商 API Key" />
              </div>

              <p className="text-xs text-muted-foreground">
                检查当前表单配置；不会生成图片、不消耗图片额度，也不会改变工作流发布状态。
                DashScope 的 API Key 不会在此步骤联网验证。
              </p>

              {imageTestResult?.fingerprint === imageTestFingerprint && (
                <div
                  className={[
                    'flex items-start gap-2 rounded-md border px-3 py-2 text-xs',
                    imageTestResult.ok
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                      : 'border-destructive/30 bg-destructive/5 text-destructive',
                  ].join(' ')}
                >
                  {imageTestResult.ok ? (
                    <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  ) : (
                    <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  )}
                  <span>{imageTestResult.message}</span>
                </div>
              )}
            </section>

            <section className="space-y-3 rounded-md border p-4">
              <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
                <div>
                  <h3 className="text-sm font-medium">图片翻译 Provider</h3>
                  <p className="mt-1 text-xs text-muted-foreground">
                    采用 qwen-mt-image 异步任务；配置可以先保存，但服务端在沙箱证据通过前不会发起付费请求。
                  </p>
                </div>
                <Button
                  size="sm"
                  onClick={() => saveConfigs(AI_IMAGE_TRANSLATION_PROVIDER_KEYS, 'AI 图片翻译服务')}
                  disabled={savingKey !== null}
                >
                  {savingKey === 'group:AI 图片翻译服务' ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Save className="h-3.5 w-3.5" />
                  )}
                  <span className="ml-1">保存翻译配置</span>
                </Button>
              </div>
              <div className="grid gap-2 lg:grid-cols-2">
                {AI_IMAGE_TRANSLATION_PROVIDER_PRESETS.map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    onClick={() => selectTranslationProvider(option)}
                    className={[
                      'rounded-md border px-3 py-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                      translationProvider === option.value ? 'border-primary bg-primary/5' : 'hover:bg-muted/50',
                    ].join(' ')}
                  >
                    <span className="block text-sm font-medium">{option.label}</span>
                    <span className="mt-1 block text-xs text-muted-foreground">{option.desc}</span>
                  </button>
                ))}
              </div>
              <div className="grid gap-3 md:grid-cols-2">
                <ConfigInput cfg={configs.ai_image_translation_base_url} editing={editing} setValue={setValue} placeholder="https://dashscope.aliyuncs.com/api/v1" />
                <ConfigInput cfg={configs.ai_image_translation_model} editing={editing} setValue={setValue} placeholder="qwen-mt-image" />
                <SecretConfigInput cfg={configs.ai_image_translation_api_key} editing={editing} setValue={setValue} placeholder="填写图片翻译 API Key" />
              </div>
              <div className="space-y-2">
                <ConfigTextarea
                  cfg={configs.ai_image_translation_category_glossary_json}
                  editing={editing}
                  setValue={setValue}
                  rows={12}
                  placeholder={'{"version":1,"profiles":[]}'}
                />
                <p className="text-xs text-muted-foreground">
                  JSON 格式：<code>version</code> 固定为 1；<code>profiles</code> 中每项填写
                  <code> sourceLanguage</code>、<code>targetLanguage</code>、可选的正整数
                  <code> categoryId</code>/<code>typeId</code>，以及最多 50 组
                  <code> terms</code>。填写 <code>typeId</code> 时必须同时填写
                  <code> categoryId</code>；不填品类 ID 表示该语言对的全局术语。
                  扩展 1688 图片翻译固定使用 <code>zh</code> → <code>ru</code>；
                  <code> en</code> → <code>ru</code> 仅是已完成的受控验收语言对。
                </p>
                <pre className="overflow-x-auto rounded-md bg-muted px-3 py-2 text-[11px] text-muted-foreground">
                  {'{\n  "version": 1,\n  "profiles": [\n    {\n      "sourceLanguage": "zh",\n      "targetLanguage": "ru",\n      "categoryId": 123,\n      "terms": [{ "src": "中文术语", "tgt": "Русский термин" }]\n    }\n  ]\n}'}
                </pre>
              </div>
            </section>

            <section className="space-y-2">
              <div>
                <h3 className="text-sm font-medium">新版工作流 Prompt Registry</h3>
                <p className="mt-1 text-xs text-muted-foreground">
                  来源商品上架 V2 的图片策展、图片翻译、全图编辑与局部重绘，以及独立文生图
                  任务使用这里发布的版本化模板；参考改图当前冻结用户提示词，不使用 Registry。
                </p>
              </div>
              <AiPromptTemplateEditor />
            </section>

            <section className="space-y-3 rounded-md border bg-background p-4">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-medium">云端托管媒体开关、额度与单价</h3>
                  <p className="text-xs text-muted-foreground">
                    生图按确认单价和实际成功张数记账，明确生成失败不收费；权限、配额与预算由服务端检查。
                  </p>
                </div>
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => saveConfigs(AI_MEDIA_FEATURE_KEYS, 'AI 媒体功能开关')}
                    disabled={savingKey !== null}
                  >
                    {savingKey === 'group:AI 媒体功能开关' ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Save className="h-3.5 w-3.5" />
                    )}
                    <span className="ml-1">保存开关</span>
                  </Button>
                  <Button
                    size="sm"
                    onClick={() => saveConfigs(AI_MEDIA_LIMIT_KEYS, 'AI 媒体额度')}
                    disabled={savingKey !== null}
                  >
                    {savingKey === 'group:AI 媒体额度' ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Save className="h-3.5 w-3.5" />
                    )}
                    <span className="ml-1">保存额度与单价</span>
                  </Button>
                </div>
              </div>
              <div className="grid gap-3 md:grid-cols-2">
                <ConfigToggle cfg={configs.ai_image_generation_enabled} editing={editing} setValue={setValue} />
                <ConfigInput cfg={configs.ai_user_daily_image_generation_limit} editing={editing} setValue={setValue} placeholder="5" />
                <ConfigInput cfg={configs.ai_user_daily_image_translation_limit} editing={editing} setValue={setValue} placeholder="20" />
                <ConfigInput cfg={configs.ai_image_generation_cost_cents} editing={editing} setValue={setValue} placeholder="0" />
                <ConfigInput cfg={configs.ai_image_translation_cost_cents} editing={editing} setValue={setValue} placeholder="0" />
                <ConfigInput cfg={configs.ai_daily_budget_cents} editing={editing} setValue={setValue} placeholder="0" />
              </div>
            </section>

            <section className="rounded-md border bg-background p-4">
              <ExtensionAiAdminControls
                configs={configs}
                editing={editing}
                setValue={setValue}
                savingKey={savingKey}
                saveConfigs={saveConfigs}
              />
            </section>
              </div>
            </details>

            <section className="space-y-3 rounded-md border p-4">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-medium">文本功能与每日额度</h3>
                  <p className="text-xs text-muted-foreground">
                    控制 ERP 网页端类目自动翻译与商品文本生成的开关及单用户每日调用次数上限（缓存命中不扣额度）。
                  </p>
                </div>
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => saveConfigs(AI_TEXT_FEATURE_KEYS, 'AI 功能开关')}
                    disabled={savingKey !== null}
                  >
                    {isSavingFeatures ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Save className="h-3.5 w-3.5" />
                    )}
                    <span className="ml-1">保存开关</span>
                  </Button>
                  <Button
                    size="sm"
                    onClick={() => saveConfigs(AI_TEXT_LIMIT_KEYS, 'AI 额度')}
                    disabled={savingKey !== null}
                  >
                    {isSavingLimits ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Save className="h-3.5 w-3.5" />
                    )}
                    <span className="ml-1">保存额度</span>
                  </Button>
                </div>
              </div>
              <div className="grid gap-3 md:grid-cols-2">
                <ConfigToggle cfg={configs.ai_category_translation_enabled} editing={editing} setValue={setValue} />
                <ConfigToggle cfg={configs.ai_product_generation_enabled} editing={editing} setValue={setValue} />
                <ConfigInput cfg={configs.ai_user_daily_category_translation_limit} editing={editing} setValue={setValue} placeholder="1000" />
                <ConfigInput cfg={configs.ai_user_daily_product_generation_limit} editing={editing} setValue={setValue} placeholder="20" />
              </div>
            </section>

            <section className="space-y-3 rounded-md border p-4">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-medium">AI 用量诊断</h3>
                  <p className="text-xs text-muted-foreground">
                    按今天汇总外部请求、缓存命中、失败和 token 用量。
                  </p>
                </div>
                <Badge variant="outline">{aiUsage?.date || '-'}</Badge>
              </div>
              <div className="grid gap-2 md:grid-cols-4">
                <MetricChip label="外部请求" value={String(aiUsage?.total?.requestCount ?? 0)} />
                <MetricChip label="缓存命中" value={String(aiUsage?.total?.cacheHitCount ?? 0)} />
                <MetricChip label="失败" value={String(aiUsage?.total?.failureCount ?? 0)} />
                <MetricChip label="Tokens" value={String(aiUsage?.total?.totalTokens ?? 0)} />
              </div>
              <div className="grid gap-2 md:grid-cols-2">
                {['category_term', 'product_title', 'product_description', 'image_text'].map(
                  (namespace) => {
                    const row = aiUsage?.byNamespace?.[namespace];
                    return (
                      <div key={namespace} className="rounded-md border bg-muted/20 px-3 py-2 text-xs">
                        <div className="font-medium">{namespace}</div>
                        <div className="mt-1 text-muted-foreground">
                          请求 {row?.requestCount ?? 0} / 缓存 {row?.cacheHitCount ?? 0} / 失败{' '}
                          {row?.failureCount ?? 0} / tokens {row?.totalTokens ?? 0}
                        </div>
                      </div>
                    );
                  },
                )}
              </div>
            </section>

            <details className="rounded-md border p-4">
              <summary className="cursor-pointer text-sm font-medium">
                兼容提示词（类目翻译 / 旧商品草稿）
              </summary>
              <div className="mt-4 space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <p className="text-xs text-muted-foreground">
                    类目自动翻译仍使用这里的类目提示词；旧商品详情草稿使用标题和描述提示词。
                    来源商品上架 V2 使用上方 Prompt Registry。
                  </p>
                  <Button
                    size="sm"
                    onClick={() => saveConfigs(AI_PROMPT_KEYS, 'AI 兼容提示词')}
                    disabled={savingKey !== null}
                  >
                    {isSavingPrompts ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Save className="h-3.5 w-3.5" />
                    )}
                    <span className="ml-1">保存兼容提示词</span>
                  </Button>
                </div>
                <div className="grid gap-3">
                  <ConfigInput cfg={configs.ai_category_translation_prompt} editing={editing} setValue={setValue} />
                  <ConfigInput cfg={configs.ai_product_title_prompt} editing={editing} setValue={setValue} />
                  <ConfigInput cfg={configs.ai_product_description_prompt} editing={editing} setValue={setValue} />
                </div>
              </div>
            </details>
          </CardContent>
        </details>
      </Card>
    </div>
  );
}
