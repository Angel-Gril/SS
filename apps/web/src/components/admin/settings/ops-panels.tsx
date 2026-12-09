'use client';

import { Loader2, Save } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ConfigInput } from './settings-fields';
import { GROUP_LABELS, type SaveConfigsFn, type SystemConfig } from './types';

export interface ListingSettingsPanelProps {
  items: SystemConfig[];
  editing: Record<string, string>;
  setEditing: (next: Record<string, string>) => void;
  savingKey: string | null;
  saveConfigs: SaveConfigsFn;
}

export function AutoSyncSettingsPanel({
  items,
  editing,
  setEditing,
  savingKey,
  saveConfigs,
}: ListingSettingsPanelProps) {
  const keys = [
    'sync_auto_orders_enabled',
    'sync_auto_orders_interval_minutes',
    'sync_auto_products_enabled',
    'sync_auto_products_interval_minutes',
  ];
  const saved = Object.fromEntries(items.map((row) => [row.key, row.value]));
  const valid =
    keys.every((key) => editing[key] !== undefined) &&
    keys
      .filter((key) => key.endsWith('_minutes'))
      .every(
        (key) =>
          /^\d+$/u.test(editing[key] ?? '') &&
          Number(editing[key]) >= 5 &&
          Number(editing[key]) <= 1440,
      );
  const dirty = keys.some((key) => editing[key] !== saved[key]);
  return (
    <Card>
      <details className="group">
        <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-3 p-5 [&::-webkit-details-marker]:hidden">
          <div>
            <h2 className="font-semibold">自动同步</h2>
            <p className="mt-1 text-xs text-muted-foreground">Ozon / Yandex · 平台数据自动读取到 ERP</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Badge variant="secondary">
              订单：{saved.sync_auto_orders_enabled === 'true' ? `每 ${saved.sync_auto_orders_interval_minutes} 分钟` : '已关闭'}
            </Badge>
            <Badge variant="secondary">
              商品/价格/库存：{saved.sync_auto_products_enabled === 'true' ? `每 ${saved.sync_auto_products_interval_minutes} 分钟` : '已关闭'}
            </Badge>
          </div>
        </summary>
        <CardContent className="space-y-5 border-t pt-5">
          <p className="text-sm text-muted-foreground">
            适用于当前区域所有正常店铺。服务器后台运行，关闭浏览器后继续同步；这里不会向平台改价、改库存或发货。
          </p>
          <fieldset disabled={savingKey !== null} className="grid min-w-0 gap-5 sm:grid-cols-2">
            {[
              { title: '订单与物流状态', enabled: keys[0]!, interval: keys[1]! },
              { title: '商品、价格与库存', enabled: keys[2]!, interval: keys[3]! },
            ].map((row) => (
              <div key={row.enabled} className="min-w-0 space-y-3 rounded-md border p-4">
                <label className="flex cursor-pointer items-center gap-2 text-sm font-medium">
                  <input
                    type="checkbox"
                    className="accent-primary"
                    checked={editing[row.enabled] === 'true'}
                    onChange={(e) => setEditing({ ...editing, [row.enabled]: String(e.target.checked) })}
                  />
                  自动同步{row.title}
                </label>
                <div className="space-y-1.5">
                  <Label htmlFor={row.interval}>同步间隔（分钟）</Label>
                  <Input
                    id={row.interval}
                    type="number"
                    min={5}
                    max={1440}
                    step={1}
                    disabled={editing[row.enabled] !== 'true'}
                    value={editing[row.interval] ?? ''}
                    onChange={(e) => setEditing({ ...editing, [row.interval]: e.target.value })}
                  />
                </div>
              </div>
            ))}
          </fieldset>
          <p className="text-xs text-muted-foreground">
            默认 5 分钟，可设置 5–1440 分钟。保存后约 1 分钟内读取新设置；同店铺同类型任务会合并，队列繁忙、大店铺分页或平台限流可能延后完成。首次同步沿用最近 90 天订单范围。
          </p>
          {!valid && (
            <p role="alert" className="text-sm text-destructive">
              请为两类同步填写 5–1440 的整数间隔。
            </p>
          )}
          <Button disabled={savingKey !== null || !dirty || !valid} onClick={() => saveConfigs(keys, '自动同步设置')}>
            {savingKey === 'group:自动同步设置' ? (
              <Loader2 className="mr-1 h-4 w-4 animate-spin" />
            ) : (
              <Save className="mr-1 h-4 w-4" />
            )}
            保存自动同步设置
          </Button>
        </CardContent>
      </details>
    </Card>
  );
}

const LISTING_REFRESH_KEYS = [
  'listing_task_refresh_interval_ms',
  'listing_task_refresh_batch_size',
  'listing_task_refresh_concurrency',
  'listing_task_refresh_lookback_hours',
  'listing_ozon_api_timeout_ms',
];

const LISTING_PRESETS = [
  {
    label: '本地保守',
    desc: '适合本地网络和测试环境',
    values: {
      listing_task_refresh_interval_ms: '30000',
      listing_task_refresh_batch_size: '10',
      listing_task_refresh_concurrency: '3',
      listing_task_refresh_lookback_hours: '48',
      listing_ozon_api_timeout_ms: '20000',
    },
  },
  {
    label: 'VPS 推荐',
    desc: '适合 OSS 直链和稳定公网',
    values: {
      listing_task_refresh_interval_ms: '30000',
      listing_task_refresh_batch_size: '30',
      listing_task_refresh_concurrency: '6',
      listing_task_refresh_lookback_hours: '72',
      listing_ozon_api_timeout_ms: '20000',
    },
  },
  {
    label: 'VPS 高吞吐',
    desc: '任务量大时使用，先观察 Ozon 限流',
    values: {
      listing_task_refresh_interval_ms: '30000',
      listing_task_refresh_batch_size: '50',
      listing_task_refresh_concurrency: '10',
      listing_task_refresh_lookback_hours: '72',
      listing_ozon_api_timeout_ms: '25000',
    },
  },
];

export function ListingSettingsPanel({
  items,
  editing,
  setEditing,
  savingKey,
  saveConfigs,
}: ListingSettingsPanelProps) {
  const configs = Object.fromEntries(items.map((item) => [item.key, item]));
  const setValue = (key: string, value: string) => setEditing({ ...editing, [key]: value });
  const isSavingRefresh = savingKey === 'group:上架任务刷新';
  const applyPreset = (values: Record<string, string>) => setEditing({ ...editing, ...values });

  return (
    <div className="space-y-4">
      <Card>
        <details className="group">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-6 py-4 [&::-webkit-details-marker]:hidden">
            <div className="flex items-center gap-2">
              <Badge variant="secondary">上架任务</Badge>
              <span className="text-sm text-muted-foreground">自动刷新、并发、Ozon 查询超时</span>
            </div>
            <span className="text-xs text-muted-foreground group-open:hidden">展开</span>
            <span className="hidden text-xs text-muted-foreground group-open:inline">收起</span>
          </summary>
          <CardContent className="space-y-6 border-t pt-5">
            <section className="rounded-md border bg-muted/20 p-4">
              <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
                <div>
                  <h3 className="text-sm font-medium">上架队列执行参数</h3>
                  <p className="mt-1 text-xs text-muted-foreground">
                    后台 worker 每轮读取这里的配置；.env 只作为数据库配置不可用时的兜底。
                  </p>
                </div>
                <Button
                  size="sm"
                  onClick={() => saveConfigs(LISTING_REFRESH_KEYS, '上架任务刷新')}
                  disabled={savingKey !== null}
                >
                  {isSavingRefresh ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Save className="h-3.5 w-3.5" />
                  )}
                  <span className="ml-1">保存上架参数</span>
                </Button>
              </div>
            </section>

            <section className="space-y-3">
              <div className="grid gap-2 md:grid-cols-3">
                {LISTING_PRESETS.map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => applyPreset(preset.values)}
                    className="rounded-md border px-3 py-2 text-left transition-colors hover:bg-muted/50"
                  >
                    <span className="block text-sm font-medium">{preset.label}</span>
                    <span className="text-xs text-muted-foreground">{preset.desc}</span>
                  </button>
                ))}
              </div>
            </section>

            <section className="space-y-3 rounded-md border p-4">
              <div>
                <h3 className="text-sm font-medium">自动刷新策略</h3>
                <p className="text-xs text-muted-foreground">
                  并发不是越高越好。VPS 先从 6 开始，稳定后再调到 8-10。
                </p>
              </div>
              <div className="grid gap-3 md:grid-cols-2">
                <ConfigInput
                  cfg={configs.listing_task_refresh_interval_ms}
                  editing={editing}
                  setValue={setValue}
                  placeholder="30000"
                />
                <ConfigInput
                  cfg={configs.listing_task_refresh_batch_size}
                  editing={editing}
                  setValue={setValue}
                  placeholder="30"
                />
                <ConfigInput
                  cfg={configs.listing_task_refresh_concurrency}
                  editing={editing}
                  setValue={setValue}
                  placeholder="6"
                />
                <ConfigInput
                  cfg={configs.listing_task_refresh_lookback_hours}
                  editing={editing}
                  setValue={setValue}
                  placeholder="72"
                />
                <ConfigInput
                  cfg={configs.listing_ozon_api_timeout_ms}
                  editing={editing}
                  setValue={setValue}
                  placeholder="20000"
                />
              </div>
            </section>
          </CardContent>
        </details>
      </Card>
    </div>
  );
}

export function GenericGroupPanel({
  group,
  items,
  editing,
  setEditing,
  savingKey,
  saveConfig,
}: {
  group: string;
  items: SystemConfig[];
  editing: Record<string, string>;
  setEditing: (next: Record<string, string>) => void;
  savingKey: string | null;
  saveConfig: (key: string) => Promise<void>;
}) {
  return (
    <div className="space-y-4">
      <Card>
        <details className="group">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-6 py-4 [&::-webkit-details-marker]:hidden">
            <div className="flex items-center gap-2">
              <Badge variant="secondary">{GROUP_LABELS[group] || group}</Badge>
              <span className="text-sm text-muted-foreground">{items.length} 项</span>
              <span className="text-xs text-muted-foreground">低频配置，点开后修改</span>
            </div>
            <span className="text-xs text-muted-foreground group-open:hidden">展开</span>
            <span className="hidden text-xs text-muted-foreground group-open:inline">收起</span>
          </summary>
          <CardContent className="space-y-5 border-t pt-5">
            {items.map((cfg) => (
              <div key={cfg.key} className="space-y-2 pb-4 border-b last:border-b-0 last:pb-0">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex-1">
                    <Label className="font-medium">{cfg.label || cfg.key}</Label>
                    <code className="ml-2 text-xs text-muted-foreground">{cfg.key}</code>
                    {cfg.description && (
                      <p className="text-xs text-muted-foreground mt-1">{cfg.description}</p>
                    )}
                  </div>
                  <Button
                    size="sm"
                    onClick={() => saveConfig(cfg.key)}
                    disabled={savingKey !== null || editing[cfg.key] === cfg.value}
                  >
                    {savingKey === cfg.key ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Save className="h-3.5 w-3.5" />
                    )}
                    <span className="ml-1">保存</span>
                  </Button>
                </div>

                {editing[cfg.key] === 'true' || editing[cfg.key] === 'false' ? (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setEditing({
                          ...editing,
                          [cfg.key]: editing[cfg.key] === 'true' ? 'false' : 'true',
                        })
                      }
                      className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${
                        editing[cfg.key] === 'true' ? 'bg-primary' : 'bg-muted'
                      }`}
                    >
                      <span
                        className={`inline-block h-4 w-4 rounded-full bg-white transition-transform ${
                          editing[cfg.key] === 'true' ? 'translate-x-6' : 'translate-x-1'
                        }`}
                      />
                    </button>
                    <span className="text-sm">{editing[cfg.key] === 'true' ? '已启用' : '已禁用'}</span>
                  </div>
                ) : (
                  <Input
                    value={editing[cfg.key] || ''}
                    onChange={(e) => setEditing({ ...editing, [cfg.key]: e.target.value })}
                    placeholder={cfg.description || ''}
                  />
                )}
              </div>
            ))}
          </CardContent>
        </details>
      </Card>
    </div>
  );
}
