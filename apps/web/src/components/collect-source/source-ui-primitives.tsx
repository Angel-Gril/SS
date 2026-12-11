'use client';

import type { ReactNode } from 'react';
import { Trash2 } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { SourceProductImage } from '@/components/source-listing/source-product-image';
import { apiUrl } from '@/lib/api';
import type {
  SourceListingFieldDiagnostic,
  SourceListingFieldDiagnosticStatus,
} from '@/lib/source-listing-readiness';
import { sourceManagedImageList } from './source-collect-helpers';

export function sourcePublishDiagnosticLabel(status: SourceListingFieldDiagnosticStatus): string {
  if (status === 'auto') return '自动填充';
  if (status === 'blocked') return '阻断缺失';
  if (status === 'manual') return '人工补录';
  return '需要确认';
}

export function sourcePublishDiagnosticClass(status: SourceListingFieldDiagnosticStatus): string {
  if (status === 'auto') return 'border-emerald-200 bg-emerald-50 text-emerald-700';
  if (status === 'blocked') return 'border-red-200 bg-red-50 text-red-700';
  if (status === 'manual') return 'border-blue-200 bg-blue-50 text-blue-700';
  return 'border-amber-200 bg-amber-50 text-amber-700';
}

export function SourcePublishFieldDiagnostics({ rows }: { rows: SourceListingFieldDiagnostic[] }) {
  return (
    <div className="space-y-2">
      {rows.map((row) => (
        <div key={row.key} className="rounded-md border bg-muted/20 px-3 py-2">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium">{row.label}</span>
                <Badge variant="outline" className={sourcePublishDiagnosticClass(row.status)}>
                  {sourcePublishDiagnosticLabel(row.status)}
                </Badge>
                <Badge variant="outline" className="border-slate-200 bg-slate-50 text-slate-600">
                  {row.confidence}
                </Badge>
              </div>
              <div className="mt-1 break-words text-xs text-muted-foreground">
                {row.source} · {row.evidence}
              </div>
            </div>
            <div className="min-w-0 text-left sm:max-w-[42%] sm:text-right">
              <div className="break-words text-sm">{row.value}</div>
              <div className="mt-1 text-xs text-muted-foreground">{row.action}</div>
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

export function ReadinessIssueList({ issues, tone }: { issues: string[]; tone: 'blocked' | 'warning' }) {
  const className = tone === 'blocked'
    ? 'border-red-200 bg-red-50 text-red-700'
    : 'border-amber-200 bg-amber-50 text-amber-700';
  return (
    <div className="flex flex-wrap gap-2">
      {issues.map((issue) => <Badge key={issue} variant="outline" className={className}>{issue}</Badge>)}
    </div>
  );
}

export function MetricBlock({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0 rounded-md border p-3">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="mt-1 break-words font-medium leading-snug [overflow-wrap:anywhere]">{value}</div>
    </div>
  );
}

export function KeyValue({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded border bg-muted/30 px-3 py-2 text-xs">
      <span className="text-muted-foreground">{label}：</span>
      <span className="break-words">{value}</span>
    </div>
  );
}

export function InfoPanel({ title, count, children }: { title: string; count: string | number | null; children: ReactNode }) {
  return (
    <div className="rounded-md border p-3">
      <div className="mb-2 flex items-center justify-between gap-3">
        <div className="font-medium">{title}</div>
        {count != null ? <Badge variant="outline">{count}</Badge> : null}
      </div>
      {children}
    </div>
  );
}

export function SourceImageGrid({
  images,
  empty,
  limit,
  onRemove,
}: {
  images: string[];
  empty: string;
  limit: number;
  onRemove?: (image: string) => void;
}) {
  if (!images.length) return <div className="text-muted-foreground">{empty}</div>;
  return (
    <div className="grid grid-cols-4 gap-2 md:grid-cols-8">
      {images.slice(0, limit).map((image, index) => (
        <div key={index} className="group relative aspect-square overflow-hidden rounded border bg-muted">
          <a href={/^https?:\/\//i.test(image) ? image : apiUrl(image)} target="_blank" rel="noreferrer" className="block h-full w-full">
            <SourceProductImage
              src={/^https?:\/\//i.test(image) ? image : apiUrl(image)}
              alt=""
              className="h-full w-full object-cover"
            />
          </a>
          {onRemove ? (
            <button
              type="button"
              aria-label="删除图片"
              title="删除图片"
              className="absolute right-1 top-1 inline-flex h-7 w-7 items-center justify-center rounded border border-red-200 bg-white/95 text-red-600 transition hover:bg-red-50 focus-visible:ring-2 focus-visible:ring-ring"
              onClick={() => onRemove(image)}
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          ) : null}
        </div>
      ))}
    </div>
  );
}

export function ImageStatusList({ images, empty }: { images: unknown[]; empty: string }) {
  const urls = sourceManagedImageList(images);
  return <SourceImageGrid images={urls} empty={empty} limit={8} />;
}
