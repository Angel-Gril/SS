'use client';

import { CheckCircle2, XCircle } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { isSavedMaskedSecret, type SystemConfig } from './types';

export function MetricChip({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-md border bg-muted/20 px-3 py-2">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="mt-1 text-base font-semibold">{value}</div>
    </div>
  );
}

export function BackupStatusRow({
  label,
  value,
  monospace = false,
  ok,
}: {
  label: string;
  value: string;
  monospace?: boolean;
  ok?: boolean;
}) {
  return (
    <div className="flex items-center justify-between gap-3 border-b py-1.5 last:border-b-0">
      <span className="text-muted-foreground">{label}</span>
      <span
        className={`flex min-w-0 items-center gap-1 text-right ${monospace ? 'font-mono text-xs' : ''}`}
      >
        {typeof ok === 'boolean' &&
          (ok ? (
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-green-600" />
          ) : (
            <XCircle className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
          ))}
        <span className="truncate" title={value}>
          {value}
        </span>
      </span>
    </div>
  );
}

export function SecretConfigInput({
  cfg,
  editing,
  setValue,
  placeholder,
}: {
  cfg?: SystemConfig;
  editing: Record<string, string>;
  setValue: (key: string, value: string) => void;
  placeholder?: string;
}) {
  if (!cfg) return null;
  const value = editing[cfg.key] || '';
  const hasSavedSecret = isSavedMaskedSecret(value, cfg.value);
  return (
    <div className="min-w-0 space-y-1.5">
      <div>
        <Label className="text-sm font-medium">{cfg.label || cfg.key}</Label>
        <code className="ml-2 break-all text-[11px] text-muted-foreground">{cfg.key}</code>
      </div>
      {cfg.description && <p className="text-xs text-muted-foreground">{cfg.description}</p>}
      <Input
        type="password"
        autoComplete="new-password"
        value={hasSavedSecret ? '' : value}
        onChange={(event) => setValue(cfg.key, event.target.value)}
        placeholder={hasSavedSecret ? '留空保留已保存密钥' : placeholder}
      />
      <p className="text-xs text-muted-foreground">
        {hasSavedSecret
          ? '密钥已保存；留空表示保留原密钥'
          : '密钥保存后不会回显；再次输入将覆盖原密钥'}
      </p>
    </div>
  );
}

export function ConfigInput({
  cfg,
  editing,
  setValue,
  placeholder,
  type = 'text',
}: {
  cfg?: SystemConfig;
  editing: Record<string, string>;
  setValue: (key: string, value: string) => void;
  placeholder?: string;
  type?: string;
}) {
  if (!cfg) return null;
  return (
    <div className="min-w-0 space-y-1.5">
      <div>
        <Label className="text-sm font-medium">{cfg.label || cfg.key}</Label>
        <code className="ml-2 break-all text-[11px] text-muted-foreground">{cfg.key}</code>
      </div>
      {cfg.description && <p className="text-xs text-muted-foreground">{cfg.description}</p>}
      <Input
        type={type}
        value={editing[cfg.key] || ''}
        onChange={(event) => setValue(cfg.key, event.target.value)}
        placeholder={placeholder || cfg.description || ''}
      />
    </div>
  );
}

export function ConfigTextarea({
  cfg,
  editing,
  setValue,
  placeholder,
  rows = 8,
}: {
  cfg?: SystemConfig;
  editing: Record<string, string>;
  setValue: (key: string, value: string) => void;
  placeholder?: string;
  rows?: number;
}) {
  if (!cfg) return null;
  return (
    <div className="min-w-0 space-y-1.5">
      <div>
        <Label className="text-sm font-medium">{cfg.label || cfg.key}</Label>
        <code className="ml-2 break-all text-[11px] text-muted-foreground">{cfg.key}</code>
      </div>
      {cfg.description && <p className="text-xs text-muted-foreground">{cfg.description}</p>}
      <textarea
        className="flex min-h-24 w-full rounded-md border border-input bg-background px-3 py-2 font-mono text-sm ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
        value={editing[cfg.key] || ''}
        onChange={(event) => setValue(cfg.key, event.target.value)}
        placeholder={placeholder || cfg.description || ''}
        rows={rows}
        spellCheck={false}
      />
    </div>
  );
}

export function ConfigToggle({
  cfg,
  editing,
  setValue,
}: {
  cfg?: SystemConfig;
  editing: Record<string, string>;
  setValue: (key: string, value: string) => void;
}) {
  if (!cfg) return null;
  const enabled = editing[cfg.key] === 'true';
  return (
    <div className="flex items-start justify-between gap-3 rounded-md border px-3 py-2">
      <div>
        <Label className="text-sm font-medium">{cfg.label || cfg.key}</Label>
        {cfg.description && (
          <p className="text-xs text-muted-foreground mt-0.5">{cfg.description}</p>
        )}
      </div>
      <button
        type="button"
        onClick={() => setValue(cfg.key, enabled ? 'false' : 'true')}
        className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
          enabled ? 'bg-primary' : 'bg-muted'
        }`}
      >
        <span
          className={`inline-block h-4 w-4 rounded-full bg-white transition-transform ${
            enabled ? 'translate-x-6' : 'translate-x-1'
          }`}
        />
      </button>
    </div>
  );
}
