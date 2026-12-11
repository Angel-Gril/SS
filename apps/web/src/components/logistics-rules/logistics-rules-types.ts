import type { ApiResponse } from '@/lib/api';
import type { LogisticsReviewIssue } from './method-binding-table';

export type WorkbenchTab = 'capture' | 'draft' | 'review' | 'history';

export type BusyAction =
  | 'workspace'
  | 'import'
  | 'load'
  | 'diff'
  | 'preflight'
  | 'publish'
  | 'rollback'
  | 'retire'
  | 'review'
  | null;

export interface ValidationReport extends Record<string, unknown> {
  source?: string;
  validatedAt?: string;
  requiredCount?: number;
  coveredCount?: number;
  blockers?: unknown[];
  warnings?: unknown[];
}

export interface DraftRevision {
  id: string;
  revisionKey?: string;
  contentChecksum?: string;
  payload?: Record<string, unknown>;
  schemaVersion?: string;
  parserVersion?: string;
  capturedAt?: string;
  validationStatus?: string;
  validationReport?: ValidationReport;
  validatedAt?: string;
  validationValidUntil?: string;
  createdAt?: string;
}

export interface PreflightResult {
  status: 'READY' | 'BLOCKED';
  revisionId: string;
  channelId: string;
  report: ValidationReport;
}

export interface RetireResult {
  channelId: string;
  currentSequence: number;
  retiredAt: string;
  retiredAssignmentCount: number;
  revokedGrantCount: number;
  eventId: string;
}

export interface ReleaseResult {
  id: string;
  sequence: number;
  releaseKind?: string;
  contentChecksum?: string;
  effectiveChecksum?: string;
}

export interface OperationEntry {
  id: string;
  kind: 'PUBLISH' | 'ROLLBACK';
  releaseId: string;
  sequence: number;
  checksum?: string;
  reason?: string;
  createdAt: string;
}

export interface WorkspaceChannel {
  id: string;
  channelType?: string;
  tenantId?: string;
  shopId?: string;
  warehouseId?: string;
  ozonCompanyId?: string;
  originLabel?: string;
  companyBindingId?: string;
  originBindingId?: string;
  currentSequence: number;
  currentReleaseId?: string | null;
  retiredAt?: string | null;
}

export interface WorkspaceAssignment {
  id: string;
  channelId: string;
  destinationCountryCode?: string | null;
  destinationCountryUid?: string;
  destinationLocationUid: string;
  destinationLabel: string;
  retiredAt?: string | null;
}

export interface WorkspaceRelease extends ReleaseResult {
  revisionId: string;
  releaseKind: 'PUBLISH' | 'ROLLBACK';
  publishedAt?: string;
  validationValidUntil?: string;
}

export interface WorkspaceMethodBinding extends Record<string, unknown> {
  id: string;
  deliveryMethodId: string;
  stableServiceKey: string;
  status: string;
  updatedAt: string;
  evidence?: Record<string, unknown>;
}

export interface WorkspaceOfficialResolution extends Record<string, unknown> {
  id: string;
  officialFingerprint: string;
  candidateSetChecksum: string;
  candidateServiceKeys: string[];
  selectedServiceKey?: string | null;
  status: string;
  updatedAt: string;
  evidence?: Record<string, unknown>;
}

export interface AdminLogisticsWorkspace {
  channels: WorkspaceChannel[];
  channel: WorkspaceChannel | null;
  revision: DraftRevision | null;
  currentRelease: WorkspaceRelease | null;
  releaseHistory: WorkspaceRelease[];
  assignments: WorkspaceAssignment[];
  companyBindings: Array<Record<string, unknown>>;
  originBindings: Array<Record<string, unknown>>;
  deliveryMethods: Array<Record<string, unknown>>;
  methodBindings: WorkspaceMethodBinding[];
  officialResolutions: WorkspaceOfficialResolution[];
}

export interface ReviewTarget {
  kind: 'method' | 'official';
  id: string;
  decision: 'CONFIRMED' | 'REJECTED';
  updatedAt: string;
  candidateServiceKeys?: string[];
}

export const EMPTY_WORKSPACE: AdminLogisticsWorkspace = {
  channels: [],
  channel: null,
  revision: null,
  currentRelease: null,
  releaseHistory: [],
  assignments: [],
  companyBindings: [],
  originBindings: [],
  deliveryMethods: [],
  methodBindings: [],
  officialResolutions: [],
};

export const MAX_IMPORT_BYTES = 4 * 1024 * 1024;

export function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

export function records(value: unknown): Array<Record<string, unknown>> {
  return Array.isArray(value) ? value.map(record) : [];
}

export function issues(value: unknown): LogisticsReviewIssue[] {
  return records(value).map((item) => ({ ...item, code: String(item.code || 'unknown_blocker') }));
}

export function shortChecksum(value?: string | null): string {
  if (!value) return '-';
  return value.length > 18 ? `${value.slice(0, 10)}…${value.slice(-6)}` : value;
}

export function formatDate(value?: string | null): string {
  if (!value) return '-';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString('zh-CN', { hour12: false });
}

export function responseErrorCode(response: ApiResponse<unknown>): string {
  return String(
    record((response as unknown as Record<string, unknown>).error).code || 'REQUEST_FAILED',
  );
}

export function summarizeLogisticsImportJson(rawJson: string) {
  if (!rawJson.trim()) return null;
  try {
    const parsed = JSON.parse(rawJson) as unknown;
    const payload = record(parsed);
    return {
      validObject: !!parsed && typeof parsed === 'object' && !Array.isArray(parsed),
      schema: String(payload.schema || '-'),
      services: Array.isArray(payload.services) ? payload.services.length : 0,
      formulas: Array.isArray(payload.formulas) ? payload.formulas.length : 0,
      samples: Array.isArray(payload.officialSamples) ? payload.officialSamples.length : 0,
    };
  } catch {
    return { validObject: false, schema: '-', services: 0, formulas: 0, samples: 0 };
  }
}

export const issueLabels: Record<string, string> = {
  official_branch_uncovered: 'Official 公式分支未覆盖',
  zero_formula_matches: 'Official 样本没有唯一 Seller 公式',
  multiple_formula_matches: 'Official 样本存在多个 Seller 公式候选',
  price_drift: 'Official 报价偏差超过 CNY 0.01',
  destination_evidence_required: '缺少可发布的目的地路线证据',
  invalid_destination_evidence: '目的地路线证据无效',
  destination_mismatch: '目的地证据与当前分配不一致',
  method_binding_required: '实际物流方式尚未确认绑定',
  selected_provider_unavailable: '已选服务的 provider 不可用',
  validation_expired: '验证时效已过期',
  unselected_provider_failed: '未选 provider 采集失败',
  STALE_EXPECTED_SEQUENCE: '当前发布序列已变化',
};
