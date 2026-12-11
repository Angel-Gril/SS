'use client';

import { useEffect, useMemo, useState, type ChangeEvent, type KeyboardEvent } from 'react';
import {
  FileJson,
  GitCompareArrows,
  History,
  Loader2,
  Power,
  Radar,
  RefreshCw,
  Server,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { toast } from '@/components/ui/use-toast';
import { api, getApiBase, type ApiResponse } from '@/lib/api';
import type { LogisticsRuleDiff } from '@/components/logistics-rules/rule-diff-view';
import type { LogisticsReviewIssue } from '@/components/logistics-rules/method-binding-table';
import { LogisticsCaptureWorkspace } from '@/components/logistics-rules/logistics-capture-workspace';
import { ScopeBootstrapWorkbench } from '@/components/logistics-rules/scope-bootstrap-workbench';
import {
  LogisticsPublishDialog,
  LogisticsRetireDialog,
  LogisticsReviewDialog,
  LogisticsRollbackDialog,
} from '@/components/logistics-rules/logistics-action-dialogs';
import {
  EMPTY_WORKSPACE,
  issues,
  MAX_IMPORT_BYTES,
  record,
  records,
  responseErrorCode,
  summarizeLogisticsImportJson,
  type AdminLogisticsWorkspace,
  type BusyAction,
  type DraftRevision,
  type OperationEntry,
  type PreflightResult,
  type ReleaseResult,
  type RetireResult,
  type ReviewTarget,
  type WorkbenchTab,
  type WorkspaceMethodBinding,
  type WorkspaceOfficialResolution,
} from '@/components/logistics-rules/logistics-rules-types';
import { LogisticsReadinessSummaryBar } from '@/components/logistics-rules/logistics-summary-panels';
import {
  LogisticsDraftTabPanel,
  LogisticsHistoryTabPanel,
  LogisticsReviewTabPanel,
} from '@/components/logistics-rules/logistics-tab-panels';
import {
  buildAdminLogisticsWorkspacePath,
  buildMethodBindingReviewPayload,
  buildMethodBindingSuggestionPayload,
  buildOfficialResolutionReviewPayload,
  buildOfficialResolutionSuggestionPayload,
  isChannelRetirementEligible,
  isChannelRetirementReady,
  isPublishContextCurrent,
  logisticsIssueTarget,
  reconcileReviewFailure,
} from '@/components/logistics-rules/workbench-state.mjs';

export type { WorkspaceMethodBinding, WorkspaceOfficialResolution };

const tabs: Array<{ id: WorkbenchTab; label: string; icon: typeof FileJson }> = [
  { id: 'capture', label: '采集测试', icon: Radar },
  { id: 'draft', label: '草稿导入', icon: FileJson },
  { id: 'review', label: '当前与审核', icon: GitCompareArrows },
  { id: 'history', label: '发布历史', icon: History },
];

export default function AdminLogisticsRulesPage() {
  const [activeTab, setActiveTab] = useState<WorkbenchTab>('draft');
  const [workspace, setWorkspace] = useState<AdminLogisticsWorkspace>(EMPTY_WORKSPACE);
  const [channelId, setChannelId] = useState('');
  const [assignmentId, setAssignmentId] = useState('');
  const [revisionId, setRevisionId] = useState('');
  const [expectedSequence, setExpectedSequence] = useState('0');
  const [rawJson, setRawJson] = useState('');
  const [fileName, setFileName] = useState('');
  const [draft, setDraft] = useState<DraftRevision | null>(null);
  const [diff, setDiff] = useState<LogisticsRuleDiff | null>(null);
  const [preflight, setPreflight] = useState<PreflightResult | null>(null);
  const [busy, setBusy] = useState<BusyAction>(null);
  const [announcement, setAnnouncement] = useState('等待导入或读取草稿');
  const [publishOpen, setPublishOpen] = useState(false);
  const [publishReason, setPublishReason] = useState('');
  const [warningsAcknowledged, setWarningsAcknowledged] = useState(false);
  const [rollbackOpen, setRollbackOpen] = useState(false);
  const [targetReleaseId, setTargetReleaseId] = useState('');
  const [rollbackReason, setRollbackReason] = useState('');
  const [retireOpen, setRetireOpen] = useState(false);
  const [retireReason, setRetireReason] = useState('');
  const [retireAcknowledged, setRetireAcknowledged] = useState(false);
  const [operationHistory, setOperationHistory] = useState<OperationEntry[]>([]);
  const [reviewTarget, setReviewTarget] = useState<ReviewTarget | null>(null);
  const [reviewNote, setReviewNote] = useState('');
  const [reviewSelectedServiceKey, setReviewSelectedServiceKey] = useState('');
  const [suggestionKey, setSuggestionKey] = useState('');

  const runtimeMode = process.env.NEXT_PUBLIC_RUNTIME_MODE === 'cloud' ? 'cloud' : 'local';
  const apiOrigin = getApiBase();
  const environmentLabel = runtimeMode === 'cloud' ? '云端部署' : '本地开发';
  const report = preflight?.report || draft?.validationReport || null;
  const blockers = issues(report?.blockers);
  const warnings = issues(report?.warnings);
  const scope = record(draft?.payload?.scope);
  const providerInventory = record(draft?.payload?.providerInventory);
  const sources = records(draft?.payload?.sources);
  const selectedServiceKeys = Array.isArray(draft?.payload?.selectedServiceKeys)
    ? draft.payload.selectedServiceKeys.map(String)
    : [];
  const defaults = Array.isArray(draft?.payload?.defaultServiceKeys)
    ? draft.payload.defaultServiceKeys.map(String)
    : [];

  const reviewPayload = useMemo(
    () => ({
      ...(draft?.payload || {}),
      methodBindings: workspace.methodBindings,
      officialResolutions: workspace.officialResolutions,
      deliveryMethods: workspace.deliveryMethods,
    }),
    [draft?.payload, workspace.deliveryMethods, workspace.methodBindings, workspace.officialResolutions],
  );

  const historyEntries = useMemo(() => {
    const serverEntries: OperationEntry[] = workspace.releaseHistory.map((release) => ({
      id: `server:${release.id}:${release.sequence}`,
      kind: release.releaseKind,
      releaseId: release.id,
      sequence: release.sequence,
      checksum: release.effectiveChecksum || release.contentChecksum,
      createdAt: release.publishedAt || '',
    }));
    const seen = new Set(serverEntries.map((entry) => `${entry.releaseId}:${entry.sequence}`));
    return [
      ...operationHistory.filter((entry) => !seen.has(`${entry.releaseId}:${entry.sequence}`)),
      ...serverEntries,
    ].sort((left, right) => right.sequence - left.sequence);
  }, [operationHistory, workspace.releaseHistory]);

  const activeCompanyBinding = workspace.companyBindings.find(
    (binding) => String(binding.id || '') === String(workspace.channel?.companyBindingId || ''),
  );
  const activeOriginBinding = workspace.originBindings.find(
    (binding) => String(binding.id || '') === String(workspace.channel?.originBindingId || ''),
  );
  const activeAssignment = workspace.assignments.find(
    (assignment) => String(assignment.id || '') === assignmentId,
  );
  const sequence = Number(expectedSequence);
  const validSequence = Number.isInteger(sequence) && sequence >= 0;
  const contextMatches = isPublishContextCurrent({ revisionId, channelId, draft, diff, preflight });
  const canPublish = contextMatches && preflight?.status === 'READY' && blockers.length === 0 && validSequence;
  const retirementEligible = isChannelRetirementEligible({
    selectedChannelId: channelId,
    channel: workspace.channel,
    currentReleaseId: workspace.currentRelease?.id || '',
  });
  const retirementReady = isChannelRetirementReady({
    eligible: retirementEligible,
    acknowledged: retireAcknowledged,
    reason: retireReason,
  });

  const importSummary = useMemo(() => summarizeLogisticsImportJson(rawJson), [rawJson]);

  useEffect(() => {
    let cancelled = false;
    void api
      .get<AdminLogisticsWorkspace>(buildAdminLogisticsWorkspacePath())
      .then((response) => {
        if (cancelled) return;
        if (response.code === 1 && response.data) {
          setWorkspace(response.data);
          setAnnouncement('工作区目录已加载，请选择物流规则 Channel');
        } else {
          setAnnouncement(`工作区目录加载失败：${response.msg || responseErrorCode(response)}`);
        }
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setAnnouncement(`工作区目录加载失败：${error instanceof Error ? error.message : '网络请求失败'}`);
        }
      });
    return () => { cancelled = true; };
  }, []);

  function setLive(message: string) {
    setAnnouncement(message);
  }

  function invalidateLoadedContext() {
    setDraft(null);
    setDiff(null);
    setPreflight(null);
    setPublishOpen(false);
    setPublishReason('');
  }

  async function safeRequest<T>(
    action: Exclude<BusyAction, null>,
    label: string,
    operation: () => Promise<ApiResponse<T>>,
  ): Promise<ApiResponse<T> | null> {
    setBusy(action);
    try {
      return await operation();
    } catch (error) {
      const message = error instanceof Error ? error.message : '网络请求失败';
      toast({ title: `${label}失败`, description: message, variant: 'destructive' });
      setLive(`${label}失败：${message}`);
      return null;
    } finally {
      setBusy(null);
    }
  }

  function requireContext(): boolean {
    if (!channelId.trim() || !revisionId.trim()) {
      toast({ title: '工作上下文不完整', description: '请选择包含可审核 revision 的 Channel。', variant: 'destructive' });
      return false;
    }
    if (!validSequence) {
      toast({ title: '发布序列无效', description: 'expected sequence 必须是非负整数。', variant: 'destructive' });
      return false;
    }
    return true;
  }

  async function requestDraft(revisionId: string) {
    return api.get<DraftRevision>(`/api/admin/logistics-rules/drafts/${encodeURIComponent(revisionId)}`);
  }

  async function requestDiff(revisionId: string, channelId: string) {
    return api.get<LogisticsRuleDiff>(
      `/api/admin/logistics-rules/drafts/${encodeURIComponent(revisionId)}/diff?channelId=${encodeURIComponent(channelId)}`,
    );
  }

  async function requestWorkspace(channel = '', revision = '') {
    return api.get<AdminLogisticsWorkspace>(buildAdminLogisticsWorkspacePath(channel, revision));
  }

  function applyWorkspaceState(next: AdminLogisticsWorkspace, requestedChannel = '', requestedRevision = '') {
    setWorkspace(next);
    const resolvedChannelId = next.channel?.id || requestedChannel;
    const resolvedRevisionId = next.revision?.id || requestedRevision;
    setChannelId(resolvedChannelId);
    setRevisionId(resolvedRevisionId);
    setExpectedSequence(String(next.channel?.currentSequence ?? 0));
    setAssignmentId((current) =>
      next.assignments.some((assignment) => assignment.id === current && !assignment.retiredAt)
        ? current
        : next.assignments.find((assignment) => !assignment.retiredAt)?.id || '',
    );
    setTargetReleaseId((current) =>
      next.releaseHistory.some((release) => release.id === current)
        ? current
        : next.releaseHistory.find((release) => release.id !== next.currentRelease?.id)?.id || '',
    );
  }

  function acceptDiff(nextDiff: LogisticsRuleDiff) {
    setDiff(nextDiff);
    setExpectedSequence(String(nextDiff.currentSequence));
  }

  async function refreshCurrentReleaseState(fallbackSequence: number) {
    const response = await safeRequest('diff', '读取当前发布', () => requestDiff(revisionId.trim(), channelId.trim()));
    if (!response) { setDiff(null); setExpectedSequence(String(fallbackSequence)); return; }
    if (response.code === 1 && response.data) { acceptDiff(response.data); return; }
    setDiff(null);
    setExpectedSequence(String(fallbackSequence));
    toast({ title: '发布成功，但当前状态读取失败', description: response.msg || responseErrorCode(response), variant: 'destructive' });
    setLive('发布指针已变更，但当前 release 需要手动重新读取');
  }

  async function loadWorkspaceContext(nextChannelId = channelId.trim(), requestedRevisionId = revisionId.trim(), openReview = true) {
    const workspaceResponse = await safeRequest('workspace', '读取物流规则工作区', () => requestWorkspace(nextChannelId, requestedRevisionId));
    if (!workspaceResponse) return;
    if (workspaceResponse.code !== 1 || !workspaceResponse.data) {
      toast({ title: '读取物流规则工作区失败', description: workspaceResponse.msg || responseErrorCode(workspaceResponse), variant: 'destructive' });
      return;
    }
    applyWorkspaceState(workspaceResponse.data, nextChannelId, requestedRevisionId);
    const resolvedRevisionId = workspaceResponse.data.revision?.id || requestedRevisionId;
    if (!nextChannelId || !resolvedRevisionId) {
      setDraft(null);
      setDiff(null);
      setPreflight(null);
      setLive(nextChannelId ? '该 Channel 尚无 revision，可先选择 Assignment 导入草稿' : '请选择物流规则 Channel');
      return;
    }

    setBusy('load');
    setLive('正在读取草稿与当前发布差异');
    try {
      const [draftResponse, diffResponse] = await Promise.all([
        requestDraft(resolvedRevisionId),
        requestDiff(resolvedRevisionId, nextChannelId),
      ]);
      if (draftResponse.code !== 1 || !draftResponse.data) throw new Error(draftResponse.msg || responseErrorCode(draftResponse));
      if (diffResponse.code !== 1 || !diffResponse.data) throw new Error(diffResponse.msg || responseErrorCode(diffResponse));
      setDraft(draftResponse.data);
      acceptDiff(diffResponse.data);
      setPreflight(null);
      if (openReview) setActiveTab('review');
      setLive('工作区、草稿与当前发布差异已加载，请运行服务端预检');
    } catch (error) {
      const message = error instanceof Error ? error.message : '读取失败';
      toast({ title: '读取工作上下文失败', description: message, variant: 'destructive' });
      setLive(`读取失败：${message}`);
    } finally {
      setBusy(null);
    }
  }

  async function selectChannel(nextChannelId: string) {
    invalidateLoadedContext();
    setChannelId(nextChannelId);
    setAssignmentId('');
    setRevisionId('');
    if (!nextChannelId) {
      setWorkspace((current) => ({ ...EMPTY_WORKSPACE, channels: current.channels }));
      return;
    }
    await loadWorkspaceContext(nextChannelId, '', false);
  }

  async function loadContext() {
    if (!channelId.trim()) {
      toast({ title: '请选择 Channel', description: '工作区会自动加载 Assignment、revision 和发布历史。', variant: 'destructive' });
      return;
    }
    await loadWorkspaceContext(channelId.trim(), revisionId.trim());
  }

  async function refreshDiff() {
    if (!requireContext()) return;
    setLive('正在刷新当前发布序列与差异');
    const response = await safeRequest('diff', '刷新差异', () => requestDiff(revisionId.trim(), channelId.trim()));
    if (!response) return;
    if (response.code === 1 && response.data) {
      acceptDiff(response.data);
      setPreflight(null);
      setLive('差异已刷新，服务端预检需要重新运行');
    } else {
      toast({ title: '刷新差异失败', description: response.msg || responseErrorCode(response), variant: 'destructive' });
      setLive('差异刷新失败');
    }
  }

  async function onFileSelected(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    if (file.size > MAX_IMPORT_BYTES) {
      toast({ title: '文件过大', description: '规范化 JSON 不能超过 4 MB。', variant: 'destructive' });
      event.target.value = '';
      return;
    }
    const text = await file.text();
    setRawJson(text);
    setFileName(file.name);
    setLive(`已读取 ${file.name}，等待导入`);
  }

  async function importDraft() {
    if (!channelId.trim() || !assignmentId.trim()) {
      toast({ title: '缺少作用域标识', description: '导入需要 channel ID 和 assignment ID。', variant: 'destructive' });
      return;
    }
    let payload: Record<string, unknown>;
    try {
      const parsed = JSON.parse(rawJson) as unknown;
      payload = record(parsed);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('顶层必须是 JSON 对象');
      if (payload.schema !== 'ozon-logistics-draft-import/v1') throw new Error('schema 必须是 ozon-logistics-draft-import/v1');
    } catch (error) {
      toast({ title: 'JSON 无法导入', description: error instanceof Error ? error.message : '格式错误', variant: 'destructive' });
      return;
    }

    setLive('正在提交规范化候选并由服务端派生校验事实');
    const response = await safeRequest('import', '草稿导入', () =>
      api.post<DraftRevision>('/api/admin/logistics-rules/drafts/import', {
        channelId: channelId.trim(),
        assignmentId: assignmentId.trim(),
        payload,
      }),
    );
    if (!response) return;
    if (response.code !== 1 || !response.data) {
      toast({ title: '草稿导入失败', description: `${response.msg || '请求失败'} (${responseErrorCode(response)})`, variant: 'destructive' });
      setLive('草稿导入失败，当前发布没有变化');
      return;
    }

    const nextRevisionId = response.data.id;
    setDraft(response.data);
    setRevisionId(nextRevisionId);
    setDiff(null);
    setPreflight(null);
    await loadWorkspaceContext(channelId.trim(), nextRevisionId);
    setActiveTab('review');
    setLive('草稿已保存但尚未发布，请审查差异并运行服务端预检');
    toast({ title: '草稿已导入', description: `revision ${nextRevisionId}` });
  }

  async function runPreflight(): Promise<PreflightResult | null> {
    if (!requireContext()) return null;
    setLive('正在执行服务端预检');
    const response = await safeRequest('preflight', '服务端预检', () =>
      api.post<PreflightResult>(
        `/api/admin/logistics-rules/drafts/${encodeURIComponent(revisionId)}/preflight`,
        { channelId: channelId.trim(), expectedSequence: sequence },
      ),
    );
    if (!response) return null;
    if (response.code !== 1 || !response.data) {
      const code = responseErrorCode(response);
      toast({ title: '服务端预检失败', description: `${response.msg || '请求失败'} (${code})`, variant: 'destructive' });
      setLive(`预检失败：${code}`);
      if (code.includes('SEQUENCE') || code.includes('CONFLICT')) await refreshDiff();
      return null;
    }
    if (response.data.revisionId !== revisionId.trim() || response.data.channelId !== channelId.trim()) {
      toast({ title: '预检响应作用域不匹配', description: '请重新读取当前工作上下文。', variant: 'destructive' });
      setPreflight(null);
      setLive('预检响应与当前 revision/channel 不一致');
      return null;
    }
    setPreflight(response.data);
    const nextBlockers = issues(response.data.report.blockers);
    setLive(response.data.status === 'READY' ? '服务端预检通过，可以确认发布' : `服务端预检阻断：${nextBlockers.length} 项`);
    return response.data;
  }

  async function preparePublish() {
    const result = await runPreflight();
    if (!result) return;
    if (result.status !== 'READY' || issues(result.report.blockers).length > 0) {
      setActiveTab('review');
      window.setTimeout(() => document.getElementById('readiness-summary')?.focus(), 0);
      return;
    }
    setWarningsAcknowledged(issues(result.report.warnings).length === 0);
    setPublishOpen(true);
  }

  function addOperation(entry: OperationEntry) {
    setOperationHistory((current) => [entry, ...current]);
  }

  async function publishDraft() {
    if (!canPublish || publishReason.trim().length < 5 || (warnings.length > 0 && !warningsAcknowledged)) return;
    setLive('正在发布不可变物流规则版本');
    const response = await safeRequest('publish', '发布草稿', () =>
      api.post<ReleaseResult>(
        `/api/admin/logistics-rules/drafts/${encodeURIComponent(revisionId)}/publish`,
        { channelId: channelId.trim(), expectedSequence: sequence, reason: publishReason.trim() },
      ),
    );
    if (!response) return;
    if (response.code !== 1 || !response.data) {
      const code = responseErrorCode(response);
      toast({ title: '发布失败', description: `${response.msg || '请求失败'} (${code})`, variant: 'destructive' });
      setLive(`发布失败：${code}；当前发布保持不变`);
      setPublishOpen(false);
      if (code.includes('SEQUENCE') || code.includes('CONFLICT')) await refreshDiff();
      return;
    }
    const release = response.data;
    addOperation({
      id: `publish:${release.id}:${release.sequence}`,
      kind: 'PUBLISH',
      releaseId: release.id,
      sequence: release.sequence,
      checksum: release.effectiveChecksum || release.contentChecksum,
      createdAt: new Date().toISOString(),
      reason: publishReason.trim(),
    });
    await refreshCurrentReleaseState(release.sequence);
    await loadWorkspaceContext(channelId, revisionId, false);
    setTargetReleaseId(diff?.currentReleaseId || '');
    setPublishOpen(false);
    setPublishReason('');
    setPreflight(null);
    setActiveTab('history');
    setLive(`发布成功：sequence ${release.sequence}`);
    toast({ title: '物流规则已发布', description: `release ${release.id} · sequence ${release.sequence}` });
  }

  async function rollbackRelease() {
    if (!channelId.trim() || !targetReleaseId.trim() || !validSequence || rollbackReason.trim().length < 5) return;
    setLive('正在由服务端重新预检并创建更高序列的回滚发布');
    const response = await safeRequest('rollback', '回滚发布', () =>
      api.post<ReleaseResult>(
        `/api/admin/logistics-rules/channels/${encodeURIComponent(channelId)}/rollback`,
        { targetReleaseId: targetReleaseId.trim(), expectedSequence: sequence, reason: rollbackReason.trim() },
      ),
    );
    if (!response) return;
    if (response.code !== 1 || !response.data) {
      const code = responseErrorCode(response);
      toast({ title: '回滚失败', description: `${response.msg || '请求失败'} (${code})`, variant: 'destructive' });
      setLive(`回滚失败：${code}；当前发布保持不变`);
      setRollbackOpen(false);
      if (code.includes('SEQUENCE') || code.includes('CONFLICT')) await refreshDiff();
      return;
    }
    const release = response.data;
    addOperation({
      id: `rollback:${release.id}:${release.sequence}`,
      kind: 'ROLLBACK',
      releaseId: release.id,
      sequence: release.sequence,
      checksum: release.effectiveChecksum || release.contentChecksum,
      reason: rollbackReason.trim(),
      createdAt: new Date().toISOString(),
    });
    await refreshCurrentReleaseState(release.sequence);
    await loadWorkspaceContext(channelId, revisionId, false);
    setRollbackOpen(false);
    setPreflight(null);
    setRollbackReason('');
    setLive(`回滚发布成功：sequence ${release.sequence}`);
    toast({ title: '回滚版本已发布', description: `新 sequence ${release.sequence}` });
  }

  async function retireChannel() {
    const activeChannel = workspace.channel;
    if (!activeChannel || !retirementReady) return;
    const retiringChannelId = channelId.trim();
    const response = await safeRequest('retire', '停用物流规则 Channel', () =>
      api.post<RetireResult>(
        `/api/admin/logistics-rules/channels/${encodeURIComponent(channelId)}/retire`,
        { expectedSequence: activeChannel.currentSequence, reason: retireReason.trim() },
      ),
    );
    if (!response) return;
    if (response.code !== 1 || !response.data) {
      const code = responseErrorCode(response);
      toast({ title: '停用 Channel 失败', description: `${response.msg || '请求失败'} (${code})`, variant: 'destructive' });
      setLive(`停用 Channel 失败：${code}；现有发布仍保持生效`);
      if (code.includes('SEQUENCE') || code.includes('CONFLICT')) {
        await loadWorkspaceContext(retiringChannelId, revisionId, false);
      }
      return;
    }

    const result = response.data;
    setRetireOpen(false);
    setRetireReason('');
    setRetireAcknowledged(false);
    invalidateLoadedContext();
    setChannelId('');
    setAssignmentId('');
    setRevisionId('');
    setExpectedSequence('0');
    setTargetReleaseId('');
    setOperationHistory([]);
    setWorkspace((current) => ({
      ...EMPTY_WORKSPACE,
      channels: current.channels.filter((channel) => channel.id !== retiringChannelId),
    }));
    setLive('Channel 已停用，正在刷新可用工作区目录');

    try {
      const directoryResponse = await requestWorkspace();
      if (directoryResponse.code === 1 && directoryResponse.data) {
        applyWorkspaceState(directoryResponse.data);
      } else {
        toast({ title: 'Channel 已停用，但目录刷新失败', description: directoryResponse.msg || responseErrorCode(directoryResponse), variant: 'destructive' });
      }
    } catch (error) {
      toast({ title: 'Channel 已停用，但目录刷新失败', description: error instanceof Error ? error.message : '网络请求失败', variant: 'destructive' });
    }
    setLive(`Channel 已停用：sequence ${result.currentSequence}`);
    toast({
      title: '物流规则 Channel 已停用',
      description: `已停用 ${result.retiredAssignmentCount} 个 Assignment，撤销 ${result.revokedGrantCount} 个设备授权`,
    });
  }

  async function suggestMethodBinding(stableServiceKey: string, deliveryMethodId: string, note: string) {
    if (!channelId || !revisionId) return;
    setSuggestionKey(stableServiceKey);
    const response = await safeRequest('review', '创建物流方式绑定建议', () =>
      api.post<WorkspaceMethodBinding>(
        '/api/admin/logistics-rules/method-bindings/suggestions',
        buildMethodBindingSuggestionPayload({ channelId, revisionId, deliveryMethodId, stableServiceKey, note }),
      ),
    );
    setSuggestionKey('');
    if (!response) return;
    if (response.code !== 1 || !response.data) {
      toast({ title: '绑定建议创建失败', description: response.msg || responseErrorCode(response), variant: 'destructive' });
      return;
    }
    setPreflight(null);
    await loadWorkspaceContext(channelId, revisionId, false);
    openMethodReview(response.data, 'CONFIRMED');
    setLive('绑定建议已创建，请核对后确认；原预检已失效');
  }

  async function suggestOfficialResolution(requirementKey: string, note: string) {
    if (!channelId || !revisionId) return;
    setSuggestionKey(requirementKey);
    const response = await safeRequest('review', '生成 Official 解析建议', () =>
      api.post<WorkspaceOfficialResolution>(
        '/api/admin/logistics-rules/official-resolutions/suggestions',
        buildOfficialResolutionSuggestionPayload({ channelId, revisionId, requirementKey, note }),
      ),
    );
    setSuggestionKey('');
    if (!response) return;
    if (response.code !== 1 || !response.data) {
      toast({ title: 'Official 解析建议生成失败', description: response.msg || responseErrorCode(response), variant: 'destructive' });
      return;
    }
    setPreflight(null);
    await loadWorkspaceContext(channelId, revisionId, false);
    openOfficialReview(response.data, 'CONFIRMED');
    setLive('服务端已生成 Official 候选，请选择唯一 Seller service 后确认');
  }

  function openMethodReview(binding: Record<string, unknown>, decision: 'CONFIRMED' | 'REJECTED') {
    setReviewTarget({ kind: 'method', id: String(binding.id || ''), updatedAt: String(binding.updatedAt || ''), decision });
    setReviewNote('');
    setReviewSelectedServiceKey('');
  }

  function openOfficialReview(resolution: Record<string, unknown>, decision: 'CONFIRMED' | 'REJECTED') {
    const candidates = Array.isArray(resolution.candidateServiceKeys) ? resolution.candidateServiceKeys.map(String) : [];
    const selected = String(resolution.selectedServiceKey || candidates[0] || '');
    setReviewTarget({ kind: 'official', id: String(resolution.id || ''), updatedAt: String(resolution.updatedAt || ''), decision, candidateServiceKeys: candidates });
    setReviewNote('');
    setReviewSelectedServiceKey(selected);
  }

  async function submitReview() {
    if (!reviewTarget || !reviewTarget.updatedAt || !channelId || !revisionId || reviewNote.trim().length < 3) return;
    const action = reviewTarget.decision === 'CONFIRMED' ? 'confirm' : 'reject';
    const path = reviewTarget.kind === 'method'
      ? `/api/admin/logistics-rules/method-bindings/${encodeURIComponent(reviewTarget.id)}/${action}`
      : `/api/admin/logistics-rules/official-resolutions/${encodeURIComponent(reviewTarget.id)}/${action}`;
    const payload = reviewTarget.kind === 'method'
      ? buildMethodBindingReviewPayload({ channelId, revisionId, expectedUpdatedAt: reviewTarget.updatedAt, note: reviewNote })
      : buildOfficialResolutionReviewPayload({
        channelId,
        revisionId,
        expectedUpdatedAt: reviewTarget.updatedAt,
        selectedServiceKey: reviewTarget.decision === 'CONFIRMED' ? reviewSelectedServiceKey : '',
        note: reviewNote,
      });
    const response = await safeRequest('review', '提交审核决定', () => api.post(path, payload));
    if (!response) return;
    if (response.code !== 1) {
      const errorCode = responseErrorCode(response);
      const recovery = reconcileReviewFailure({ errorCode, reviewTarget, preflight });
      toast({ title: '审核提交失败', description: response.msg || errorCode, variant: 'destructive' });
      if (recovery.refreshWorkspace) {
        if (recovery.discardReviewContext) { setReviewTarget(null); setReviewNote(''); setReviewSelectedServiceKey(''); }
        if (recovery.invalidatePreflight) setPreflight(null);
        setLive('审核目标已变化，正在刷新工作区');
        await loadWorkspaceContext(channelId, revisionId, false);
      }
      return;
    }
    setReviewTarget(null);
    setReviewNote('');
    setPreflight(null);
    await loadWorkspaceContext(channelId, revisionId, false);
    setLive('审核决定已保存，原预检已失效，请重新运行服务端预检');
  }

  function navigateToIssue(issue: LogisticsReviewIssue) {
    setActiveTab('review');
    window.setTimeout(() => document.getElementById(logisticsIssueTarget(issue.code))?.scrollIntoView({ block: 'start' }), 0);
  }

  function onTabKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    const next = (index + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length;
    setActiveTab(tabs[next]!.id);
    document.getElementById(`logistics-tab-${tabs[next]!.id}`)?.focus();
  }

  async function applyCompletedScope(result: { channelId: string; assignmentId: string }) {
    await loadWorkspaceContext(result.channelId, '', false);
    setAssignmentId(result.assignmentId);
    setLive('试点 Channel 与 Russia / Moscow Assignment 已载入');
  }

  return (
    <div className="mx-auto max-w-[1600px] space-y-5 pb-10">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">Ozon 物流规则发布</h1>
          <p className="mt-1 max-w-3xl text-sm text-muted-foreground">
            审核每次最新采集形成的 shop-private 草稿，并向匹配的扩展设备分发不可变版本。
          </p>
        </div>
        <div className="flex items-center gap-3 border-l-2 border-primary/40 pl-3 text-xs">
          <Server className="h-4 w-4 text-primary" aria-hidden />
          <div>
            <div className="font-semibold">{environmentLabel}</div>
            <div className="max-w-72 break-all text-muted-foreground">{apiOrigin}</div>
          </div>
        </div>
      </header>

      <ScopeBootstrapWorkbench onCompleted={applyCompletedScope} />

      <section aria-label="物流规则工作上下文" className="border-y bg-muted/20 px-4 py-4">
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-[minmax(14rem,1.2fr)_minmax(14rem,1fr)_minmax(12rem,1fr)_8rem_auto] xl:items-end">
          <div className="space-y-1.5">
            <Label htmlFor="logistics-channel-id">物流规则 Channel</Label>
            <select
              id="logistics-channel-id"
              value={channelId}
              onChange={(event) => { void selectChannel(event.target.value); }}
              className="h-9 w-full rounded-md border bg-background px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <option value="">选择店铺 / 仓库作用域</option>
              {workspace.channels.map((channel) => (
                <option key={channel.id} value={channel.id}>
                  {channel.originLabel || channel.id} · {channel.ozonCompanyId || '未绑定 company'}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="logistics-assignment-id">发布目的地</Label>
            <select
              id="logistics-assignment-id"
              value={assignmentId}
              onChange={(event) => setAssignmentId(event.target.value)}
              disabled={!channelId || workspace.assignments.length === 0}
              className="h-9 w-full rounded-md border bg-background px-3 text-sm outline-none disabled:opacity-60 focus-visible:ring-2 focus-visible:ring-ring"
            >
              <option value="">选择 Assignment</option>
              {workspace.assignments.filter((assignment) => !assignment.retiredAt).map((assignment) => (
                <option key={assignment.id} value={assignment.id}>
                  {assignment.destinationLabel} · {assignment.destinationCountryCode || assignment.destinationLocationUid}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="logistics-revision-id">当前审核 Revision</Label>
            <div id="logistics-revision-id" className="flex h-9 items-center rounded-md border bg-background px-3 font-mono text-xs">
              <span className="min-w-0 truncate" title={revisionId || '尚无 revision'}>{revisionId || '尚无 revision'}</span>
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="logistics-expected-sequence">Sequence</Label>
            <div id="logistics-expected-sequence" className="flex h-9 items-center rounded-md border bg-background px-3 font-mono text-sm">
              {expectedSequence}
            </div>
          </div>
          <Button variant="outline" onClick={loadContext} disabled={!channelId || busy !== null}>
            {busy === 'load' || busy === 'workspace' ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
            刷新工作区
          </Button>
        </div>
        {workspace.channel && (
          <div className="mt-3 flex flex-wrap gap-x-5 gap-y-2 border-t pt-3 text-xs text-muted-foreground">
            <span>Company 绑定：<strong className="text-foreground">{String(activeCompanyBinding?.status || '未验证')}</strong></span>
            <span>始发地绑定：<strong className="text-foreground">{String(activeOriginBinding?.status || '未验证')}</strong></span>
            <span>实际物流方式：<strong className="text-foreground">{workspace.deliveryMethods.length}</strong></span>
            <span>审核绑定 / Official 解析：<strong className="text-foreground">{workspace.methodBindings.length} / {workspace.officialResolutions.length}</strong></span>
            {retirementEligible && (
              <Button
                type="button"
                variant="destructive"
                size="sm"
                className="ml-auto"
                onClick={() => { setRetireReason(''); setRetireAcknowledged(false); setRetireOpen(true); }}
                disabled={busy !== null}
              >
                <Power className="h-4 w-4" />
                紧急停用 Channel
              </Button>
            )}
          </div>
        )}
      </section>

      <LogisticsReadinessSummaryBar
        diff={diff}
        expectedSequence={expectedSequence}
        draft={draft}
        selectedCount={selectedServiceKeys.length}
        defaultCount={defaults.length}
        scope={scope}
        preflight={preflight}
        blockerCount={blockers.length}
        warningCount={warnings.length}
      />

      <div aria-live="polite" className="sr-only">{announcement}</div>

      <div role="tablist" aria-label="物流规则发布工作区" className="flex overflow-x-auto border-b">
        {tabs.map((tab, index) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              id={`logistics-tab-${tab.id}`}
              type="button"
              role="tab"
              aria-selected={active}
              aria-controls={`logistics-panel-${tab.id}`}
              tabIndex={active ? 0 : -1}
              onKeyDown={(event) => onTabKeyDown(event, index)}
              onClick={() => setActiveTab(tab.id)}
              className={`flex h-11 shrink-0 items-center gap-2 border-b-2 px-4 text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring ${active ? 'border-primary text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground'}`}
            >
              <Icon className="h-4 w-4" aria-hidden />
              {tab.label}
            </button>
          );
        })}
      </div>

      {activeTab === 'capture' && (
        <div id="logistics-panel-capture" role="tabpanel" aria-labelledby="logistics-tab-capture">
          <LogisticsCaptureWorkspace
            initialScope={{
              tenantId: String(workspace.channel?.tenantId || ''),
              shopId: String(workspace.channel?.shopId || ''),
              companyId: String(activeCompanyBinding?.ozonCompanyId || workspace.channel?.ozonCompanyId || ''),
              warehouseId: String(workspace.channel?.warehouseId || activeOriginBinding?.warehouseId || ''),
              originCountryUid: String(activeOriginBinding?.originCountryUid || ''),
              originCityUid: String(activeOriginBinding?.originCityUid || ''),
            }}
            initialDestination={{
              countryUid: String(activeAssignment?.destinationCountryUid || ''),
              locationUid: String(activeAssignment?.destinationLocationUid || ''),
            }}
            channelId={channelId}
            assignmentId={assignmentId}
            onDraftCreated={(createdRevisionId) => {
              setRevisionId(createdRevisionId);
              setActiveTab('draft');
              void loadWorkspaceContext(channelId, createdRevisionId, false);
            }}
          />
        </div>
      )}

      {activeTab === 'draft' && (
        <LogisticsDraftTabPanel
          rawJson={rawJson}
          fileName={fileName}
          busy={busy}
          importSummary={importSummary}
          draft={draft}
          sources={sources}
          providerInventory={providerInventory}
          scope={scope}
          onFileSelected={onFileSelected}
          onRawJsonChange={(value) => { setRawJson(value); setFileName(''); }}
          onClear={() => { setRawJson(''); setFileName(''); }}
          onImport={importDraft}
        />
      )}

      {activeTab === 'review' && (
        <LogisticsReviewTabPanel
          draft={draft}
          diff={diff}
          preflight={preflight}
          report={report}
          reviewPayload={reviewPayload}
          blockers={blockers}
          warnings={warnings}
          providerInventory={providerInventory}
          canPublish={canPublish}
          busy={busy}
          reviewTarget={reviewTarget}
          suggestionKey={suggestionKey}
          onRefreshDiff={refreshDiff}
          onRunPreflight={() => { void runPreflight(); }}
          onPreparePublish={preparePublish}
          onSuggestMethodBinding={suggestMethodBinding}
          onOpenMethodReview={openMethodReview}
          onSuggestOfficialResolution={suggestOfficialResolution}
          onOpenOfficialReview={openOfficialReview}
          onIssue={navigateToIssue}
        />
      )}

      {activeTab === 'history' && (
        <LogisticsHistoryTabPanel
          channelId={channelId}
          historyEntries={historyEntries}
          releaseHistory={workspace.releaseHistory}
          currentReleaseId={workspace.currentRelease?.id}
          targetReleaseId={targetReleaseId}
          rollbackReason={rollbackReason}
          validSequence={validSequence}
          busy={busy}
          onTargetReleaseChange={setTargetReleaseId}
          onRollbackReasonChange={setRollbackReason}
          onOpenRollback={() => setRollbackOpen(true)}
        />
      )}

      {reviewTarget && (
        <LogisticsReviewDialog
          reviewTarget={reviewTarget}
          reviewSelectedServiceKey={reviewSelectedServiceKey}
          reviewNote={reviewNote}
          busy={busy}
          onClose={() => setReviewTarget(null)}
          onSelectedServiceChange={setReviewSelectedServiceKey}
          onReviewNoteChange={setReviewNote}
          onSubmit={() => { void submitReview(); }}
        />
      )}

      {publishOpen && (
        <LogisticsPublishDialog
          open={publishOpen}
          channelId={channelId}
          revisionId={revisionId}
          expectedSequence={expectedSequence}
          contentChecksum={draft?.contentChecksum}
          defaultServiceCount={defaults.length}
          warningCount={warnings.length}
          warningsAcknowledged={warningsAcknowledged}
          publishReason={publishReason}
          canPublish={canPublish}
          busy={busy}
          onOpenChange={setPublishOpen}
          onWarningsAckChange={setWarningsAcknowledged}
          onReasonChange={setPublishReason}
          onConfirm={publishDraft}
        />
      )}

      {rollbackOpen && (
        <LogisticsRollbackDialog
          open={rollbackOpen}
          expectedSequence={expectedSequence}
          targetReleaseId={targetReleaseId}
          rollbackReason={rollbackReason}
          busy={busy}
          onOpenChange={setRollbackOpen}
          onConfirm={rollbackRelease}
        />
      )}

      {retireOpen && (
        <LogisticsRetireDialog
          open={retireOpen}
          channelId={channelId}
          currentSequence={workspace.channel?.currentSequence}
          retireReason={retireReason}
          retireAcknowledged={retireAcknowledged}
          retirementReady={retirementReady}
          busy={busy}
          onOpenChange={(open) => {
            if (busy === 'retire') return;
            setRetireOpen(open);
            if (!open) { setRetireReason(''); setRetireAcknowledged(false); }
          }}
          onReasonChange={setRetireReason}
          onAckChange={setRetireAcknowledged}
          onConfirm={retireChannel}
        />
      )}
    </div>
  );
}
