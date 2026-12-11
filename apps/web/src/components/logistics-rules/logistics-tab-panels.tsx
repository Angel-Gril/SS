'use client';

import type { ChangeEvent } from 'react';
import { FileJson, Loader2, RefreshCw, Rocket, RotateCcw, ShieldCheck, Upload } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { ChannelReceiptReconciliation } from './channel-receipt-reconciliation';
import {
  MethodBindingTable,
  type LogisticsReviewIssue,
} from './method-binding-table';
import { OfficialFormulaResolutionTable } from './official-formula-resolution-table';
import { RuleDiffView, type LogisticsRuleDiff } from './rule-diff-view';
import {
  formatDate,
  type BusyAction,
  type DraftRevision,
  type OperationEntry,
  type PreflightResult,
  type ReviewTarget,
  type ValidationReport,
  type WorkspaceRelease,
} from './logistics-rules-types';
import {
  Definition,
  DraftEvidenceSummary,
  ProviderInventorySummary,
  ReadinessAside,
} from './logistics-summary-panels';

export function LogisticsReviewTabPanel({
  draft,
  diff,
  preflight,
  report,
  reviewPayload,
  blockers,
  warnings,
  providerInventory,
  canPublish,
  busy,
  reviewTarget,
  suggestionKey,
  onRefreshDiff,
  onRunPreflight,
  onPreparePublish,
  onSuggestMethodBinding,
  onOpenMethodReview,
  onSuggestOfficialResolution,
  onOpenOfficialReview,
  onIssue,
}: {
  draft: DraftRevision | null;
  diff: LogisticsRuleDiff | null;
  preflight: PreflightResult | null;
  report: ValidationReport | null;
  reviewPayload: Record<string, unknown>;
  blockers: LogisticsReviewIssue[];
  warnings: LogisticsReviewIssue[];
  providerInventory: Record<string, unknown>;
  canPublish: boolean;
  busy: BusyAction;
  reviewTarget: ReviewTarget | null;
  suggestionKey: string;
  onRefreshDiff: () => void;
  onRunPreflight: () => void;
  onPreparePublish: () => void;
  onSuggestMethodBinding: (stableServiceKey: string, deliveryMethodId: string, note: string) => void;
  onOpenMethodReview: (binding: Record<string, unknown>, decision: 'CONFIRMED' | 'REJECTED') => void;
  onSuggestOfficialResolution: (requirementKey: string, note: string) => void;
  onOpenOfficialReview: (resolution: Record<string, unknown>, decision: 'CONFIRMED' | 'REJECTED') => void;
  onIssue: (issue: LogisticsReviewIssue) => void;
}) {
  return (
    <div id="logistics-panel-review" role="tabpanel" aria-labelledby="logistics-tab-review" className="space-y-7">
      <div className="flex flex-wrap items-center justify-between gap-3 border-y bg-muted/20 px-4 py-3">
        <div className="text-sm">
          <span className="font-medium">revision {draft?.id || '-'}</span>
          <span className="ml-3 text-muted-foreground">服务端结果是唯一发布依据</span>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={onRefreshDiff} disabled={!draft || busy !== null}>
            {busy === 'diff' ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
            刷新差异
          </Button>
          <Button variant="outline" onClick={onRunPreflight} disabled={!draft || busy !== null}>
            {busy === 'preflight' ? <Loader2 className="h-4 w-4 animate-spin" /> : <ShieldCheck className="h-4 w-4" />}
            服务端预检
          </Button>
          <Button onClick={onPreparePublish} disabled={!draft || busy !== null} title={!canPublish ? '发布前会重新运行服务端预检' : '发布草稿'}>
            <Rocket className="h-4 w-4" />
            发布草稿
          </Button>
        </div>
      </div>
      <div className="grid gap-7 xl:grid-cols-[minmax(0,1fr)_21rem]">
        <section aria-label="物流规则审核详情" className="min-w-0 space-y-8">
          <RuleDiffView diff={diff} />
          <MethodBindingTable
            payload={reviewPayload}
            blockers={blockers}
            preflightRan={!!preflight}
            reviewingId={busy === 'review' ? reviewTarget?.id : null}
            suggestingKey={busy === 'review' ? suggestionKey : null}
            onSuggest={onSuggestMethodBinding}
            onReview={onOpenMethodReview}
          />
          <OfficialFormulaResolutionTable
            payload={reviewPayload}
            blockers={blockers}
            requiredCount={Number(report?.requiredCount || 0)}
            coveredCount={Number(report?.coveredCount || 0)}
            preflightRan={!!preflight}
            reviewingId={busy === 'review' ? reviewTarget?.id : null}
            suggestingKey={busy === 'review' ? suggestionKey : null}
            onSuggest={onSuggestOfficialResolution}
            onReview={onOpenOfficialReview}
          />
          <ProviderInventorySummary inventory={providerInventory} />
        </section>
        <ReadinessAside blockers={blockers} warnings={warnings} report={report} onIssue={onIssue} />
      </div>
    </div>
  );
}

export function LogisticsDraftTabPanel({
  rawJson,
  fileName,
  busy,
  importSummary,
  draft,
  sources,
  providerInventory,
  scope,
  onFileSelected,
  onRawJsonChange,
  onClear,
  onImport,
}: {
  rawJson: string;
  fileName: string;
  busy: BusyAction;
  importSummary: {
    validObject: boolean;
    schema: string;
    services: number;
    formulas: number;
    samples: number;
  } | null;
  draft: DraftRevision | null;
  sources: Array<Record<string, unknown>>;
  providerInventory: Record<string, unknown>;
  scope: Record<string, unknown>;
  onFileSelected: (event: ChangeEvent<HTMLInputElement>) => void;
  onRawJsonChange: (value: string) => void;
  onClear: () => void;
  onImport: () => void;
}) {
  return (
    <div
      id="logistics-panel-draft"
      role="tabpanel"
      aria-labelledby="logistics-tab-draft"
      className="space-y-6"
    >
      <section
        aria-labelledby="import-title"
        className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_22rem]"
      >
        <div className="space-y-3">
          <div>
            <h2 id="import-title" className="text-base font-semibold">
              导入规范化候选
            </h2>
            <p className="mt-1 text-xs text-muted-foreground">
              只接受 ozon-logistics-draft-import/v1 JSON；HAR 和 Cookie 不进入 ERP。
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Label
              htmlFor="logistics-json-file"
              className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-md border bg-background px-3 text-sm font-medium hover:bg-muted focus-within:ring-2 focus-within:ring-ring"
            >
              <Upload className="h-4 w-4" aria-hidden />
              选择 JSON
              <input
                id="logistics-json-file"
                type="file"
                accept=".json,application/json"
                className="sr-only"
                onChange={onFileSelected}
              />
            </Label>
            <span className="text-xs text-muted-foreground">
              {fileName || '未选择文件'} · 最大 4 MB
            </span>
          </div>
          <Label htmlFor="logistics-json-editor">候选 JSON</Label>
          <textarea
            id="logistics-json-editor"
            value={rawJson}
            onChange={(event) => onRawJsonChange(event.target.value)}
            spellCheck={false}
            className="min-h-72 w-full resize-y rounded-md border bg-background px-3 py-2 font-mono text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring"
            placeholder="粘贴规范化候选 JSON"
          />
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="ghost" onClick={onClear} disabled={!rawJson || busy !== null}>
              清空
            </Button>
            <Button onClick={onImport} disabled={!rawJson.trim() || busy !== null}>
              {busy === 'import' ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <FileJson className="h-4 w-4" />
              )}
              保存为草稿
            </Button>
          </div>
        </div>

        <aside
          className="border-t pt-4 xl:border-l xl:border-t-0 xl:pl-5 xl:pt-0"
          aria-label="导入内容摘要"
        >
          <h2 className="text-sm font-semibold">导入前摘要</h2>
          <dl className="mt-3 space-y-3 text-sm">
            <Definition
              label="JSON"
              value={importSummary?.validObject ? '对象结构有效' : '等待有效对象'}
            />
            <Definition label="Schema" value={importSummary?.schema || '-'} mono />
            <Definition
              label="服务 / 公式"
              value={`${importSummary?.services || 0} / ${importSummary?.formulas || 0}`}
            />
            <Definition label="Official 样本" value={String(importSummary?.samples || 0)} />
          </dl>
          <div className="mt-5 border-y bg-amber-50/70 px-3 py-3 text-xs text-amber-900 dark:bg-amber-950/20 dark:text-amber-300">
            现有 267/63 只能作为回归样本。checksum、provider 完整性和 validation matrix
            由服务端依据本次最新采集重新派生。
          </div>
        </aside>
      </section>

      {draft && (
        <DraftEvidenceSummary
          draft={draft}
          sources={sources}
          providerInventory={providerInventory}
          scope={scope}
        />
      )}
    </div>
  );
}

export function LogisticsHistoryTabPanel({
  channelId,
  historyEntries,
  releaseHistory,
  currentReleaseId,
  targetReleaseId,
  rollbackReason,
  validSequence,
  busy,
  onTargetReleaseChange,
  onRollbackReasonChange,
  onOpenRollback,
}: {
  channelId: string;
  historyEntries: OperationEntry[];
  releaseHistory: WorkspaceRelease[];
  currentReleaseId?: string;
  targetReleaseId: string;
  rollbackReason: string;
  validSequence: boolean;
  busy: BusyAction;
  onTargetReleaseChange: (value: string) => void;
  onRollbackReasonChange: (value: string) => void;
  onOpenRollback: () => void;
}) {
  return (
    <div
      id="logistics-panel-history"
      role="tabpanel"
      aria-labelledby="logistics-tab-history"
      className="grid gap-7 xl:grid-cols-[minmax(0,1fr)_24rem]"
    >
      <section aria-labelledby="history-title" className="space-y-3">
        <div>
          <h2 id="history-title" className="text-base font-semibold">
            本页发布记录
          </h2>
          <p className="mt-1 text-xs text-muted-foreground">
            来自当前 Channel 的不可变发布历史；回滚仍会创建更高 sequence。
          </p>
        </div>
        {historyEntries.length === 0 ? (
          <div className="border-y bg-muted/20 px-4 py-8 text-center text-sm text-muted-foreground">
            本页尚未执行发布或回滚。
          </div>
        ) : (
          <div className="divide-y border-y">
            {historyEntries.map((entry) => (
              <div
                key={entry.id}
                className="grid gap-2 px-3 py-3 md:grid-cols-[8rem_1fr_8rem_12rem] md:items-center"
              >
                <Badge
                  variant={entry.kind === 'ROLLBACK' ? 'warning' : 'success'}
                  className="w-fit"
                >
                  {entry.kind}
                </Badge>
                <div className="min-w-0">
                  <div className="break-all font-mono text-xs">{entry.releaseId}</div>
                  {entry.reason && (
                    <div className="mt-1 text-xs text-muted-foreground">{entry.reason}</div>
                  )}
                </div>
                <div className="text-sm">sequence {entry.sequence}</div>
                <div className="text-xs text-muted-foreground">{formatDate(entry.createdAt)}</div>
              </div>
            ))}
          </div>
        )}
        {channelId && <ChannelReceiptReconciliation channelId={channelId} />}
      </section>

      <aside
        className="border-t pt-4 xl:border-l xl:border-t-0 xl:pl-5 xl:pt-0"
        aria-labelledby="rollback-title"
      >
        <h2 id="rollback-title" className="text-sm font-semibold">
          回滚发布
        </h2>
        <p className="mt-1 text-xs text-muted-foreground">
          回滚会创建更高 sequence，并由服务端重新执行当前预检。
        </p>
        <div className="mt-4 space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="rollback-release-id">目标历史版本</Label>
            <select
              id="rollback-release-id"
              value={targetReleaseId}
              onChange={(event) => onTargetReleaseChange(event.target.value)}
              className="h-9 w-full rounded-md border bg-background px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <option value="">选择要回滚的 release</option>
              {releaseHistory
                .filter((release) => release.id !== currentReleaseId)
                .map((release) => (
                  <option key={release.id} value={release.id}>
                    sequence {release.sequence} · {release.id}
                  </option>
                ))}
            </select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="rollback-reason">回滚原因</Label>
            <textarea
              id="rollback-reason"
              value={rollbackReason}
              onChange={(event) => onRollbackReasonChange(event.target.value)}
              maxLength={500}
              className="min-h-24 w-full resize-y rounded-md border bg-background px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
              placeholder="至少 5 个字符"
            />
            <p className="text-[11px] text-muted-foreground">
              原因将写入服务端不可变发布审计事件。
            </p>
          </div>
          <Button
            variant="destructive"
            className="w-full"
            onClick={onOpenRollback}
            disabled={
              !targetReleaseId.trim() ||
              rollbackReason.trim().length < 5 ||
              !validSequence ||
              busy !== null
            }
          >
            <RotateCcw className="h-4 w-4" />
            回滚发布
          </Button>
        </div>
      </aside>
    </div>
  );
}
