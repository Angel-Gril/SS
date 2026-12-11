'use client';

import Link from 'next/link';
import { AlertTriangle, CheckCircle2, XCircle } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import type { LogisticsReviewIssue } from './method-binding-table';
import {
  formatDate,
  issueLabels,
  records,
  shortChecksum,
  type DraftRevision,
  type PreflightResult,
  type ValidationReport,
} from './logistics-rules-types';
import type { LogisticsRuleDiff } from './rule-diff-view';

export function LogisticsReadinessSummaryBar({
  diff,
  expectedSequence,
  draft,
  selectedCount,
  defaultCount,
  scope,
  preflight,
  blockerCount,
  warningCount,
}: {
  diff: LogisticsRuleDiff | null;
  expectedSequence: string;
  draft: DraftRevision | null;
  selectedCount: number;
  defaultCount: number;
  scope: Record<string, unknown>;
  preflight: PreflightResult | null;
  blockerCount: number;
  warningCount: number;
}) {
  return (
    <section
      id="readiness-summary"
      tabIndex={-1}
      aria-label="发布就绪摘要"
      className="grid border-y sm:grid-cols-2 xl:grid-cols-4"
    >
      <SummaryCell
        label="当前发布"
        value={diff?.currentReleaseId || '尚未读取'}
        detail={`sequence ${diff?.currentSequence ?? expectedSequence}`}
      />
      <SummaryCell
        label="候选草稿"
        value={draft?.id || '尚未导入'}
        detail={shortChecksum(draft?.contentChecksum)}
        mono
      />
      <SummaryCell
        label="服务范围"
        value={`${selectedCount} 已选 / ${defaultCount} 默认`}
        detail={`${String(scope.originCityUid || '-')} → ${String(scope.destinationLocationUid || '-')}`}
      />
      <div className="min-w-0 px-4 py-3 sm:border-l">
        <div className="text-xs text-muted-foreground">权威就绪状态</div>
        <div className="mt-1 flex items-center gap-2">
          {statusBadge(preflight?.status || draft?.validationStatus, !!preflight)}
        </div>
        <div className="mt-1 text-xs text-muted-foreground">
          {blockerCount} 阻断 · {warningCount} 警告
        </div>
      </div>
    </section>
  );
}

export function statusBadge(status?: string, authoritative = false) {
  if (authoritative && status === 'READY') return <Badge variant="success">预检可发布</Badge>;
  if (status === 'BLOCKED' || status === 'FAILED') {
    return <Badge variant="destructive">已阻断</Badge>;
  }
  if (status === 'PASSED') return <Badge variant="outline">草稿校验通过</Badge>;
  return <Badge variant="secondary">待预检</Badge>;
}

export function SummaryCell({
  label,
  value,
  detail,
  mono = false,
}: {
  label: string;
  value: string;
  detail: string;
  mono?: boolean;
}) {
  return (
    <div className="min-w-0 px-4 py-3 sm:border-l sm:first:border-l-0">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className={`mt-1 truncate text-sm font-semibold ${mono ? 'font-mono' : ''}`} title={value}>
        {value}
      </div>
      <div
        className={`mt-1 truncate text-xs text-muted-foreground ${mono ? 'font-mono' : ''}`}
        title={detail}
      >
        {detail}
      </div>
    </div>
  );
}

export function Definition({
  label,
  value,
  mono = false,
}: {
  label: string;
  value: string;
  mono?: boolean;
}) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className={`mt-0.5 break-all ${mono ? 'font-mono text-xs' : 'font-medium'}`}>{value}</dd>
    </div>
  );
}

export function DraftEvidenceSummary({
  draft,
  sources,
  providerInventory,
  scope,
}: {
  draft: DraftRevision;
  sources: Array<Record<string, unknown>>;
  providerInventory: Record<string, unknown>;
  scope: Record<string, unknown>;
}) {
  return (
    <section aria-labelledby="draft-evidence-title" className="space-y-3 border-y py-4">
      <div className="flex flex-wrap items-center justify-between gap-3 px-1">
        <div>
          <h2 id="draft-evidence-title" className="text-sm font-semibold">
            服务端草稿证据
          </h2>
          <p className="mt-1 text-xs text-muted-foreground">
            revision {draft.id} · {formatDate(draft.createdAt)}
          </p>
        </div>
        {statusBadge(draft.validationStatus)}
      </div>
      <dl className="grid gap-4 bg-muted/20 px-4 py-4 sm:grid-cols-2 xl:grid-cols-4">
        <Definition
          label="Scope"
          value={`${String(scope.tenantId || '-')} / ${String(scope.shopId || '-')}`}
          mono
        />
        <Definition
          label="Company / warehouse"
          value={`${String(scope.ozonCompanyId || '-')} / ${String(scope.erpWarehouseId || '-')}`}
          mono
        />
        <Definition
          label="Origin → destination"
          value={`${String(scope.originCityUid || '-')} → ${String(scope.destinationLocationUid || '-')}`}
          mono
        />
        <Definition
          label="Parser / schema"
          value={`${draft.parserVersion || '-'} / ${draft.schemaVersion || '-'}`}
        />
        <Definition label="Content checksum" value={draft.contentChecksum || '-'} mono />
        <Definition label="验证有效期" value={formatDate(draft.validationValidUntil)} />
        <Definition label="来源批次" value={String(sources.length)} />
        <Definition
          label="Provider"
          value={`${String(providerInventory.succeeded || 0)} 成功 / ${String(providerInventory.failed || 0)} 失败 / ${String(providerInventory.empty || 0)} 空`}
        />
      </dl>
    </section>
  );
}

export function ProviderInventorySummary({ inventory }: { inventory: Record<string, unknown> }) {
  const providers = records(inventory.providers);
  const abnormalProviders = providers.filter(
    (provider) => String(provider.status || '') !== 'succeeded',
  );
  return (
    <section
      id="provider-inventory"
      aria-labelledby="provider-inventory-title"
      className="space-y-3"
    >
      <div>
        <h2 id="provider-inventory-title" className="text-sm font-semibold">
          Provider 完整性
        </h2>
        <p className="mt-1 text-xs text-muted-foreground">
          discovered、attempted、succeeded、failed、empty 分开显示；done/total 不作为发布绿灯。
        </p>
      </div>
      <dl className="grid border-y bg-muted/20 sm:grid-cols-3 xl:grid-cols-6">
        {[
          ['发现', inventory.discovered],
          ['已尝试', inventory.attempted],
          ['成功', inventory.succeeded],
          ['失败', inventory.failed],
          ['空响应', inventory.empty],
          ['来源行', providers.length],
        ].map(([label, value], index) => (
          <div key={String(label)} className={`px-4 py-3 ${index ? 'sm:border-l' : ''}`}>
            <dt className="text-xs text-muted-foreground">{String(label)}</dt>
            <dd className="mt-1 text-xl font-semibold">{String(value ?? 0)}</dd>
          </div>
        ))}
      </dl>
      {abnormalProviders.length > 0 && (
        <div className="space-y-2">
          <h3 className="text-xs font-semibold">异常 Provider 明细</h3>
          <div className="divide-y border-y">
            {abnormalProviders.map((provider, index) => {
              const status = String(provider.status || 'pending');
              return (
                <div
                  key={`${String(provider.providerId || 'unknown')}:${index}`}
                  className="grid gap-2 px-3 py-2 text-xs sm:grid-cols-[8rem_1fr_7rem_6rem] sm:items-center"
                >
                  <span className="break-all font-mono">{String(provider.providerId || '-')}</span>
                  <span className="min-w-0 truncate" title={String(provider.name || '-')}>
                    {String(provider.name || '-')}
                  </span>
                  <span className="text-muted-foreground">{String(provider.source || '-')}</span>
                  <Badge
                    variant={
                      status === 'failed'
                        ? 'destructive'
                        : status === 'empty'
                          ? 'warning'
                          : 'secondary'
                    }
                    className="w-fit"
                  >
                    {status}
                  </Badge>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}

export function ReadinessAside({
  blockers,
  warnings,
  report,
  onIssue,
}: {
  blockers: LogisticsReviewIssue[];
  warnings: LogisticsReviewIssue[];
  report: ValidationReport | null;
  onIssue: (issue: LogisticsReviewIssue) => void;
}) {
  return (
    <aside
      className="self-start border-t pt-4 xl:sticky xl:top-4 xl:border-l xl:border-t-0 xl:pl-5 xl:pt-0"
      aria-labelledby="readiness-title"
    >
      <div className="flex items-center justify-between gap-2">
        <h2 id="readiness-title" className="text-sm font-semibold">
          发布就绪
        </h2>
        {blockers.length === 0 && report ? (
          <CheckCircle2 className="h-4 w-4 text-emerald-600" aria-hidden />
        ) : (
          <XCircle className="h-4 w-4 text-destructive" aria-hidden />
        )}
      </div>
      <dl className="mt-3 grid grid-cols-2 gap-3 border-y py-3 text-sm">
        <Definition label="阻断" value={String(blockers.length)} />
        <Definition label="警告" value={String(warnings.length)} />
        <Definition
          label="分支覆盖"
          value={`${Number(report?.coveredCount || 0)}/${Number(report?.requiredCount || 0)}`}
        />
        <Definition label="验证时间" value={formatDate(String(report?.validatedAt || ''))} />
      </dl>

      {!report && (
        <p className="mt-4 text-sm text-muted-foreground">运行服务端预检后显示权威阻断项。</p>
      )}
      {blockers.length > 0 && (
        <div className="mt-4 space-y-2">
          <h3 className="text-xs font-semibold text-destructive">必须解决</h3>
          {blockers.map((issue, index) => (
            <button
              key={`${issue.code}:${index}`}
              type="button"
              onClick={() => onIssue(issue)}
              className="flex w-full items-start gap-2 border-y border-destructive/20 px-2 py-2 text-left text-xs hover:bg-destructive/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-destructive" aria-hidden />
              <span className="min-w-0">
                <span className="block font-medium">{issueLabels[issue.code] || issue.code}</span>
                {issue.stableServiceKey && (
                  <span className="mt-1 block break-all font-mono text-[10px] text-muted-foreground">
                    {issue.stableServiceKey}
                  </span>
                )}
              </span>
            </button>
          ))}
        </div>
      )}

      {warnings.length > 0 && (
        <div className="mt-5 space-y-2">
          <h3 className="text-xs font-semibold text-amber-700 dark:text-amber-400">需要审核</h3>
          {warnings.map((issue, index) => (
            <button
              key={`${issue.code}:${index}`}
              type="button"
              onClick={() => onIssue(issue)}
              className="flex w-full items-start gap-2 border-y border-amber-300/60 px-2 py-2 text-left text-xs hover:bg-amber-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:hover:bg-amber-950/20"
            >
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" aria-hidden />
              <span className="min-w-0">
                <span className="block font-medium">{issueLabels[issue.code] || issue.code}</span>
                {issue.providerId && (
                  <span className="mt-1 block break-all font-mono text-[10px] text-muted-foreground">
                    provider {issue.providerId}
                  </span>
                )}
                {issue.detail && (
                  <span className="mt-1 block text-muted-foreground">{issue.detail}</span>
                )}
              </span>
            </button>
          ))}
        </div>
      )}

      <Button asChild variant="link" size="sm" className="mt-4 px-0">
        <Link href="/warehouses">查看 ERP 仓库与实际物流方式</Link>
      </Button>
    </aside>
  );
}
