'use client';

import { AlertTriangle, Loader2, Power, Rocket, RotateCcw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { shortChecksum, type BusyAction, type ReviewTarget } from './logistics-rules-types';
import { Definition } from './logistics-summary-panels';

export function LogisticsReviewDialog({
  reviewTarget,
  reviewSelectedServiceKey,
  reviewNote,
  busy,
  onClose,
  onSelectedServiceChange,
  onReviewNoteChange,
  onSubmit,
}: {
  reviewTarget: ReviewTarget;
  reviewSelectedServiceKey: string;
  reviewNote: string;
  busy: BusyAction;
  onClose: () => void;
  onSelectedServiceChange: (value: string) => void;
  onReviewNoteChange: (value: string) => void;
  onSubmit: () => void;
}) {
  return (
    <Dialog open onOpenChange={(open) => { if (!open && busy !== 'review') onClose(); }}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>
            {reviewTarget.decision === 'CONFIRMED' ? '确认审核记录' : '拒绝审核记录'}
          </DialogTitle>
          <DialogDescription>
            决定将写入服务器审计记录，并使当前 revision 的旧预检失效。
          </DialogDescription>
        </DialogHeader>
        {reviewTarget.kind === 'official' && reviewTarget.decision === 'CONFIRMED' && (
          <div className="space-y-1.5">
            <Label htmlFor="official-selected-service">唯一 Seller stable service</Label>
            <select
              id="official-selected-service"
              value={reviewSelectedServiceKey}
              onChange={(event) => onSelectedServiceChange(event.target.value)}
              className="h-9 w-full rounded-md border bg-background px-3 font-mono text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {(reviewTarget.candidateServiceKeys || []).map((key) => (
                <option key={key} value={key}>{key}</option>
              ))}
            </select>
          </div>
        )}
        <div className="space-y-1.5">
          <Label htmlFor="logistics-review-note">审核说明</Label>
          <textarea
            id="logistics-review-note"
            value={reviewNote}
            onChange={(event) => onReviewNoteChange(event.target.value)}
            maxLength={500}
            className="min-h-24 w-full resize-y rounded-md border bg-background px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
            placeholder="至少 3 个字符，说明核对的 method、路线或 Official variant 证据"
          />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={busy === 'review'}>取消</Button>
          <Button
            variant={reviewTarget.decision === 'REJECTED' ? 'destructive' : 'default'}
            onClick={onSubmit}
            disabled={
              !reviewTarget.updatedAt ||
              busy === 'review' ||
              reviewNote.trim().length < 3 ||
              (reviewTarget.kind === 'official' &&
                reviewTarget.decision === 'CONFIRMED' &&
                !reviewSelectedServiceKey)
            }
          >
            {busy === 'review' && <Loader2 className="h-4 w-4 animate-spin" />}
            提交决定
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function LogisticsPublishDialog({
  open,
  channelId,
  revisionId,
  expectedSequence,
  contentChecksum,
  defaultServiceCount,
  warningCount,
  warningsAcknowledged,
  publishReason,
  canPublish,
  busy,
  onOpenChange,
  onWarningsAckChange,
  onReasonChange,
  onConfirm,
}: {
  open: boolean;
  channelId: string;
  revisionId: string;
  expectedSequence: string;
  contentChecksum?: string;
  defaultServiceCount: number;
  warningCount: number;
  warningsAcknowledged: boolean;
  publishReason: string;
  canPublish: boolean;
  busy: BusyAction;
  onOpenChange: (open: boolean) => void;
  onWarningsAckChange: (checked: boolean) => void;
  onReasonChange: (value: string) => void;
  onConfirm: () => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>发布草稿</DialogTitle>
          <DialogDescription>
            服务端将再次派生预检并以 expected sequence {expectedSequence} 执行原子发布。
          </DialogDescription>
        </DialogHeader>
        <dl className="grid gap-3 border-y py-3 text-sm sm:grid-cols-2">
          <Definition label="Channel" value={channelId || '-'} mono />
          <Definition label="Revision" value={revisionId || '-'} mono />
          <Definition label="候选 checksum" value={shortChecksum(contentChecksum)} mono />
          <Definition label="默认服务" value={String(defaultServiceCount)} />
        </dl>
        {warningCount > 0 && (
          <label className="flex cursor-pointer items-start gap-3 border-y border-amber-300 bg-amber-50/70 px-3 py-3 text-sm dark:bg-amber-950/20">
            <input
              type="checkbox"
              className="mt-0.5 h-4 w-4 accent-primary"
              checked={warningsAcknowledged}
              onChange={(event) => onWarningsAckChange(event.target.checked)}
            />
            <span>
              我已审核 {warningCount} 项非阻断警告；相关 provider/服务不会被误选入发布集。
            </span>
          </label>
        )}
        <div className="space-y-1.5">
          <Label htmlFor="publish-reason">发布原因</Label>
          <textarea
            id="publish-reason"
            value={publishReason}
            onChange={(event) => onReasonChange(event.target.value)}
            maxLength={500}
            className="min-h-20 w-full resize-y rounded-md border bg-background px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
            placeholder="至少 5 个字符，例如：厦门仓 Russia/Moscow 试点已完成抽样校验"
          />
          <p className="text-[11px] text-muted-foreground">
            原因将随发布事件永久保存，便于追溯费率更新与回滚依据。
          </p>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy === 'publish'}>
            取消
          </Button>
          <Button
            onClick={onConfirm}
            disabled={
              !canPublish ||
              publishReason.trim().length < 5 ||
              (warningCount > 0 && !warningsAcknowledged) ||
              busy === 'publish'
            }
          >
            {busy === 'publish' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Rocket className="h-4 w-4" />}
            确认发布
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function LogisticsRollbackDialog({
  open,
  expectedSequence,
  targetReleaseId,
  rollbackReason,
  busy,
  onOpenChange,
  onConfirm,
}: {
  open: boolean;
  expectedSequence: string;
  targetReleaseId: string;
  rollbackReason: string;
  busy: BusyAction;
  onOpenChange: (open: boolean) => void;
  onConfirm: () => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>确认回滚发布</DialogTitle>
          <DialogDescription>
            目标内容不会被编辑；成功后将创建大于当前 sequence {expectedSequence} 的新发布。
          </DialogDescription>
        </DialogHeader>
        <div className="border-y py-3 text-sm">
          <div className="break-all font-mono text-xs">{targetReleaseId}</div>
          <div className="mt-2 text-muted-foreground">原因：{rollbackReason}</div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy === 'rollback'}>
            取消
          </Button>
          <Button variant="destructive" onClick={onConfirm} disabled={busy === 'rollback'}>
            {busy === 'rollback' ? <Loader2 className="h-4 w-4 animate-spin" /> : <RotateCcw className="h-4 w-4" />}
            确认回滚
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function LogisticsRetireDialog({
  open,
  channelId,
  currentSequence,
  retireReason,
  retireAcknowledged,
  retirementReady,
  busy,
  onOpenChange,
  onReasonChange,
  onAckChange,
  onConfirm,
}: {
  open: boolean;
  channelId: string;
  currentSequence?: number;
  retireReason: string;
  retireAcknowledged: boolean;
  retirementReady: boolean;
  busy: BusyAction;
  onOpenChange: (open: boolean) => void;
  onReasonChange: (value: string) => void;
  onAckChange: (checked: boolean) => void;
  onConfirm: () => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>紧急停用 Channel</DialogTitle>
          <DialogDescription>
            这是当前店铺与仓库物流规则的不可逆停用操作，请先核对影响和 sequence。
          </DialogDescription>
        </DialogHeader>
        <dl className="grid gap-3 border-y py-3 text-sm sm:grid-cols-2">
          <Definition label="Channel" value={channelId || '-'} mono />
          <Definition label="当前 sequence" value={String(currentSequence ?? '-')} />
        </dl>
        <div className="border-y border-destructive/40 bg-destructive/5 px-3 py-3 text-sm">
          <div className="flex items-center gap-2 font-semibold text-destructive">
            <AlertTriangle className="h-4 w-4" />
            停用影响
          </div>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-muted-foreground">
            <li>停止新报价，并停用当前 Channel 下的 Assignment。</li>
            <li>设备下次联系返回 410，现有设备授权将被撤销。</li>
            <li>不能直接恢复；需要重新创建作用域、审核并发布。</li>
          </ul>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="retire-channel-reason">停用原因</Label>
          <textarea
            id="retire-channel-reason"
            value={retireReason}
            onChange={(event) => onReasonChange(event.target.value)}
            minLength={3}
            maxLength={500}
            className="min-h-24 w-full resize-y rounded-md border bg-background px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
            placeholder="3 到 500 个字符，例如：试点作用域配置错误，立即停止分发"
          />
          <p className="text-right text-[11px] tabular-nums text-muted-foreground">
            {retireReason.trim().length}/500
          </p>
        </div>
        <label
          htmlFor="retire-channel-acknowledgement"
          className="flex cursor-pointer items-start gap-3 border-y px-3 py-3 text-sm"
        >
          <input
            id="retire-channel-acknowledgement"
            type="checkbox"
            checked={retireAcknowledged}
            onChange={(event) => onAckChange(event.target.checked)}
            className="mt-0.5 h-4 w-4 shrink-0"
          />
          <span>我确认设备将停止获得该 Channel 的新报价，并理解此操作不能直接恢复。</span>
        </label>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={busy === 'retire'}>
            取消
          </Button>
          <Button type="button" variant="destructive" onClick={onConfirm} disabled={!retirementReady || busy === 'retire'}>
            {busy === 'retire' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Power className="h-4 w-4" />}
            确认永久停用
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
