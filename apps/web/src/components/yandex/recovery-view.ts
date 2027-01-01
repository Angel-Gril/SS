import type { YandexProductOperationOutcome, YandexProductOperationResult } from 'shared/yandex-product-operation';

export function productOperationState(result?: YandexProductOperationResult) {
  // A cached gateway or older server may send the original terminal envelope.
  if (result?.state === 'SUCCEEDED' && (result.partial || result.outcome?.rejected.length || result.outcome?.rejectedCount)) return 'PARTIAL';
  return result?.state;
}

export function pendingPageCursor(meta: unknown, rows: { id: string }[], previous: (string | null)[]) {
  const next = (meta as { nextCursor?: unknown } | null)?.nextCursor;
  return typeof next === 'string'
    && /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/iu.test(next)
    && rows.at(-1)?.id === next && !previous.includes(next) ? next : null;
}

export function outcomeSummary(outcome: YandexProductOperationOutcome) {
  const count = outcome.rejectedCount ?? outcome.rejected.length;
  const detail = count > outcome.rejected.length ? '，展示前 ' + outcome.rejected.length + ' 件' : '';
  return '已接收 ' + outcome.accepted + ' 件 · 拒绝 ' + count + ' 件' + detail;
}
