import { renderProductEditor } from './donor/ui/modules/product-editor.js';
import { createSkuPickerController } from './donor/ui/presentation/views/sku-picker-view.js';
import { createPreviewController } from './donor/ui/presentation/views/preview-view.js';
import { createUiScaleController } from './donor/ui/presentation/controllers/ui-scale-controller.js';
import { createOfficialAttributeEditor } from './donor/official-attribute-editor.js';
import { createCopyEditor } from './donor/copy-editor.js';
import { createPricingTool } from './donor/pricing-tool.js';
import { createVisionTool } from './donor/vision-tool.js';
import { createAttributeSuggestions } from './donor/attribute-suggestions.js';
import { createDirectLanePanel } from './donor/direct-lane-panel.js';
import { createPrecisionPrivateRuntime } from './donor/precision-private-runtime.js';
import { createPrecisionErpEntry } from './donor/erp-entry.js';
import { createByokEditor } from './donor/byok-editor.js';
import { createCategoryDialog } from './donor/category-dialog.js';
import { searchLocalCategories, LOCAL_CATALOG_REVISION } from './donor/ozon-category-search.js';
import { planPrefill, planVariantPrefill, runPrefill, pickDictionaryValue } from '../shared/ozon/attribute-prefill.js';
import { createDirectHealthPanel } from '../shared/ozon/direct-health-panel.js';
import { buildDirectPromptPlan, SLOT_BLUEPRINTS } from '../shared/ozon/direct-prompt-plan.js';
import { selectReferences, referenceSelectionInfo } from '../shared/ozon/reference-selector.js';
import { createTranslationFlow, normalizeTranslationPrice } from './donor/translation-flow.js';
import { resolveSuitePrimaryAction } from './donor/suite-primary-action.js';
import { compileHostedReferenceSelection } from './donor/hosted-reference-selection.js';
import { buildSkuImageRows, buildImageProcess, partitionImageTasks, createSkuImageWorkspace, describeSuite } from './donor/sku-image-workspace.js';
import { createImageProcessPoller, createImageProcessContext } from './donor/image-process-poller.js';
import { createSourceVideoView } from './donor/source-video-view.js';
import { resolveCombinedImageAction } from './donor/combined-image-flow.js';
import { createWatermarkEditor } from './donor/watermark-editor.js';
import { createVideoPublishEditor } from './donor/video-publish-editor.js';
import { createPreparationAnalysisView, renderPreparationProcess } from './donor/preparation-analysis-view.js';
import { createInlineConfirmation } from './donor/inline-confirmation.js';

// 直连面板实例的持有者：声明必须早于任何使用点。
// 之前放在 render() 前面，而 773 行的编辑器构建代码在模块初始化阶段就引用了它，
// 结果是 ReferenceError（TDZ）→ 整个页面脚本中断 → 面板始终不出现。
const mountDirectLane = { panel: null, root: null };

const Contract = globalThis.SS_ERP_DONOR_WORKBENCH_CONTRACT;
const Workflow = globalThis.SS_ERP_PRECISION_WORKFLOW;
const Prompt = globalThis.SS_ERP_DONOR_PROMPT_ADAPTER;
let privateRuntime = null;
try { privateRuntime = createPrecisionPrivateRuntime(); } catch {}
const element = (id) => document.getElementById(id);
const workbenchConfirmation = createInlineConfirmation({ container: document.querySelector('.footer') });
let projection = Contract.createProjection({});
let selectedShopId = '';
let selectedSkuKey = '';
let editorSignature = '';
let editorRenderOwner = '';
let mediaSignature = '';
let candidateSignature = '';
let shopSelectSignature = '';
let sourceDiagnosticsProjection = null;
let byokRegistrationContext = '';
let drafts = [];
let sourceReady = false;
let userPromptEdited = false;
let visualJsonError = '';
let planSubmissionBusy = false;
let mediaMutationBusy = false;
let publishBusy = false;
let publishPreview = null;
let publishMessage = '';
let publishEditRevision = 0;
const unsavedListingFields = new Set();
const publishOperations = new Map();
const promptPlanLocks = new Map();
let selectedDraftSkuKeys = null;
let selectedDraftShopId = '';
let referenceSelectionInitialized = false;
let mediaStateBinding = '';
let imageProcessAutoShown = '';
let imageProcessStartPending = false;
let imageProcessReadWarning = '';
let editor = null;
let editorLoadKey = '';
let editorRefreshBusy = false;
let editorReadFailureKey = '';
let editorLoading = false;
let editorReadTask=null;
let saveBusy = false;
let lastSave = null;
let imageMode = 'ai-suite';
let translationAvailability = { binding: '', state: 'idle', available: false, reason: '' };
const referenceKeys = new Set();
const translationKeys = new Set();
let translationSelectionContext = '';
const pending = new Map();
const events = [];
function allowedOrigin(value) {
  try {
    const source = new URL(value);
    if (source.protocol === 'https:' && (source.hostname === 'detail.1688.com'
      || source.hostname.endsWith('.pinduoduo.com') || source.hostname.endsWith('.yangkeduo.com')
      || source.hostname === 'item.taobao.com' || source.hostname === 'detail.tmall.com')) return source.origin;
  } catch {}
  return '';
}
let parentOrigin = allowedOrigin(document.referrer) || allowedAncestorOrigin();

// 2026-11：Chrome 现在对 https 页面 → chrome-extension:// iframe 不带 referrer
// （跨 scheme，直接剥掉而不是只留 origin）。实测 detail.1688.com 里的工作台
// document.referrer === ''，于是 parentOrigin 为空，所有 command 立刻被
// 「请从来源商品页打开工作台」挡回去 —— 采集/类目/属性全都不发。
// location.ancestorOrigins 对跨源 iframe 仍然可读，作为兜底来源。
function allowedAncestorOrigin() {
  try {
    const ancestors = location.ancestorOrigins;
    if (ancestors && ancestors.length) return allowedOrigin(String(ancestors[0]));
  } catch (_e) { /* 非 Chrome 或权限受限 */ }
  return '';
}

// 2026-11 诊断：把每次 command 的发出/回执写进 DOM，主 world 可读。
// 用于定位 iframe → bridge 的 postMessage 是否真正送达。
const cmdTrail = [];
function cmdDiag(msg) {
  try {
    cmdTrail.push(msg);
    if (cmdTrail.length > 30) cmdTrail.shift();
    document.documentElement.setAttribute('data-cmd-diag', cmdTrail.join(' >> ').slice(-1800));
  } catch (_e) {}
}
function command(type, fields = {}) {
  if (!parentOrigin && type !== 'READY') { cmdDiag(type + ':NO_PARENT_ORIGIN'); return Promise.reject(new Error('请从来源商品页打开工作台')); }
  const requestId = crypto.randomUUID();
  const outgoing = { contractVersion: Contract.CONTRACT_VERSION, type, requestId, ...fields };
  if (type === 'EXECUTE_HOSTED_SUITE') {
    try { Contract.parseFrameCommand(outgoing); }
    catch { return Promise.reject(Object.assign(new Error('套图输入未通过校验，请重新读取并检查参考图与创作方向'), { outcome: 'NOT_SUBMITTED' })); }
  }
  const mutation = ['COLLECT', 'CREATE_DRAFT', 'EXECUTE_HOSTED_SUITE', 'ASSIGN_HOSTED_SUITE', 'PREPARE_MEDIA_MUTATION', 'EDITOR_SAVE', 'EDITOR_COPY_GENERATE', 'VISION_ANALYZE', 'PREPARATION_ANALYZE', 'PREPARATION_APPLY', 'CREATE_TRANSLATION', 'WATERMARK_APPLY', 'VIDEO_SAVE'].includes(type)
    || type === 'PUBLISH' && fields.action === 'CONFIRM';
  const promise = new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      pending.delete(requestId);
      reject(Object.assign(new Error('ERP 响应超时，请重新读取状态'), { outcome: mutation ? 'UNKNOWN_OUTCOME' : 'NOT_SUBMITTED' }));
    }, ['VISION_ANALYZE', 'PREPARATION_ANALYZE', 'EDITOR_COPY_GENERATE'].includes(type) ? 220000 : 90000);
    pending.set(requestId, { resolve, reject, timer, type, mutation });
  });
  cmdDiag(type + ':SENT ' + requestId.slice(0, 8) + ' origin=' + String(parentOrigin).slice(0, 40));
  parent.postMessage(outgoing, parentOrigin || '*');
  return promise;
}

const session = Workflow.createSession({ getProjection: () => projection, send: command });
const erpEntry = createPrecisionErpEntry({ session, getProjection: () => projection,
    isBusy: () => saveBusy || Boolean(lastSave) || mediaMutationBusy || publishBusy || session.isActive()
    || unsavedListingFields.size > 0 || preparation?.isRunning() || byok.hasPendingMedia(),
  applySelection: context => {
    selectedShopId = context.shopId;
    selectedSkuKey = context.skuKey;
    selectedDraftShopId = context.shopId;
    editor = null; editorLoadKey = ''; editorReadFailureKey = '';
    render();
  },
  acknowledge: fields => command('ENTRY_ACCEPTED', fields), report,
});
let preparation;
let preparationAnalysis;
let preparationSchemaContext='',preparationSchemaRevision=null;
function listing() { return session.currentDraft(selectedShopId); }
function status(message, variant = '') {
  element('status-text').textContent = message;
  element('status-text').className = `status-pill ${variant}`;
  const notice = element('precision-image-notice');
  if (notice) { notice.textContent = message; notice.className = `image-manager-global-status${variant ? ` is-${variant}` : ''}`; }
}
function log(message, error = false) {
  events.push({ message, error, at: new Date().toLocaleTimeString() });
  if (events.length > 100) events.shift();
  const output = element('ai-output');
  output.replaceChildren();
  for (const entry of events) {
    const row = document.createElement('div');
    row.className = `precision-log${entry.error ? ' is-error' : ''}`;
    const time = document.createElement('time');
    time.textContent = entry.at;
    const content = document.createElement('div');
    content.textContent = entry.message;
    row.append(time, content);
    output.append(row);
  }
  if (!preparation || preparation.state().status === 'IDLE') element('process-title').textContent = message;
}
function report(error) { status(error.message || String(error), 'err'); log(error.message || String(error), true); }
// 2026-11：isTrusted 判断已统一收敛到 shared/ui/trust-gate.js。
// 这里只是薄封装，保持既有 trustOk(event, target) 调用点不变。
// 行为契约（生产严格、E2E 可放行、拦下留痕）全部由 gate 承担。
// 之前批量替换误改了这个函数体，导致它调用gate时又传了 gate 自己的 target，
// 逻辑上重复且让 disabled 检查失效。
function trustOk(event, target) {
  const gate = globalThis.SS_ERP_TRUST_GATE;
  if (!gate || typeof gate.ok !== 'function') {
    // gate 未加载时退回保守判断：宁可不响应，也不放过非可信事件
    try { console.warn('[SSERP] trust-gate 未加载，按严格模式处理'); } catch (_e) {}
    if (target && target.disabled) return false;
    return Boolean(event && event.isTrusted === true);
  }
  return gate.ok(event, target);
}
function trusted(id, handler) {
  const target = element(id);
  if (!target) return;
  target.addEventListener('click', (event) => {
    if (!trustOk(event, target)) return;
    Promise.resolve().then(handler).catch(report).finally(render);
  });
}
function openModal(id) { element(id).hidden = false; }
document.querySelectorAll('[data-close-modal]').forEach((button) => {
  button.addEventListener('click', () => { element(button.dataset.closeModal).hidden = true; });
});

const pickerState = { pendingSkuResolve: null, pendingSkuRawData: null, skuPickerAuto: { timerId: 0, remainingSeconds: 0, userInteracted: false } };
const picker = createSkuPickerController({
  els: { skuPicker: element('sku-picker'), skuPickerList: element('sku-picker-list'), skuApplyBtn: element('sku-apply-btn'), skuToggleBtn: element('sku-toggle-btn'), skuPickedCount: element('sku-picked-count') },
  state: pickerState, text: { skuApply: '确认 SKU 并继续' }, autoSeconds: 0, setStatus: status,
});
trusted('sku-apply-btn', () => picker.onApplySelection());
trusted('sku-toggle-btn', () => picker.onToggleSelection());
trusted('sku-picker-close-btn', () => picker.cancelSelection());

const preview = createPreviewController({
  els: { previewModal: element('preview-modal'), previewImage: element('preview-image'), previewTitle: element('preview-title'), previewDesc: element('preview-desc'), previewCounter: element('preview-counter'), previewPrevBtn: element('preview-prev-btn'), previewNextBtn: element('preview-next-btn') },
  text: { previewTitle: '图片预览', previewUpdated: '图片素材', previewDesc: (role, review) => `${role} · ${review}` },
  getRoleLabel: (item) => item.reviewStatus ? '生成候选' : roleLabel(item.role),
  getStatusLabel: (item) => reviewStatusLabel(item.reviewStatus) || '来源素材',
  getItems: () => [
    ...visibleWorkspaceMedia(eligibleReferenceMedia()).map((item) => ({ ...item, id: item.key,
      originalUrl: item.displayUrl || item.url, ...(item.displayUrl ? { crossOrigin: 'anonymous' } : {}), group: 'gallery' })),
    ...(currentMediaContext().history?.items || []).filter(item => imageWorkspace.state().all || !item.contextSkuKey || item.contextSkuKey === selectedSkuKey).flatMap((item) => item.outputs.map((output) => ({
      id: `candidate:${output.id}`, originalUrl: output.url, crossOrigin: 'anonymous', reviewStatus: item.reviewStatus, group: 'gallery',
    }))),
  ],
});
trusted('preview-close-btn', () => { element('preview-modal').hidden = true; });
trusted('preview-prev-btn', () => preview.prev());
trusted('preview-next-btn', () => preview.next());
function roleLabel(value) { return ({ product_main: '商品主图', product_detail: '详情图', sku: 'SKU 图' })[value] || '商品图'; }
function reviewStatusLabel(value) { return ({ NOT_READY: '未就绪', PENDING: '待审核', APPROVED: '已通过', REJECTED: '已驳回' })[value] || ''; }
function make(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

const band = make('div', 'erp-source-band');
band.append(make('strong', '', '正在读取商品'), make('span', '', 'SS ERP'));
document.querySelector('.toolbar').after(band);
const sourceVideo = createSourceVideoView({ root: element('ui-scale-root'), getVideos: () => projection.videos,
  getSkuKey: () => selectedSkuKey, onSelectSku: key => { selectedSkuKey = key; }, onMessage: message => status(message, 'warn'),
  getContextKey: () => `${projection.source.sourceProductId}:${projection.handoff?.snapshotId}` });
const videoEditor = createVideoPublishEditor({ root: element('ui-scale-root'), command,
  getBinding: () => listing() ? currentEditorBinding() : null, getSkuKey: () => selectedSkuKey,
  onSelectSku: key => { selectedSkuKey = key; }, getBusy: () => projection.busy || saveBusy || mediaMutationBusy || publishBusy,
  getSourceVideos: () => (projection.videos || []).filter(item => !item.skuKeys.length || item.skuKeys.includes(selectedSkuKey)),
  openSourceVideo: source => sourceVideo.open(source), onMessage: message => status(message, 'warn'),
  onSaved: async () => { await command('REFRESH'); await loadEditor(); invalidatePublishPreview('视频已变化，请重新预览上传。'); status('视频已保存到当前草稿', 'ok'); } });
const imageWorkspace = createSkuImageWorkspace({ container: element('image-queue'), root: element('ui-scale-root'),
  onClose: () => { imageConfirmation.cancel(); byok.cancelConfirmation(); },
  renderVideoCell: (cell, value) => {
    cell.replaceChildren();
    if (value.role === 'MAIN') sourceVideo.renderCell(cell, { skuKey: value.skuKey, label: '来源视频' });
    const button = make('button', 'ghost precision-video-settings', '设置'); button.type = 'button';
    button.dataset.videoSku = value.skuKey; button.dataset.videoRole = value.role;
    button.setAttribute('aria-label', `设置 ${value.skuKey} 的${value.label}`);
    button.addEventListener('keydown', event => event.stopPropagation());
    button.addEventListener('click', event => { event.stopPropagation(); if (SS_ERP_TRUST_GATE.ok(event, event.currentTarget || event.target) && !button.disabled) void videoEditor.open(value.skuKey, value.role, button); });
    cell.append(button);
  },
  onSelect: key => { if (selectedSkuKey !== key) { selectedSkuKey = key; byok.invalidate(); } }, onChange: () => renderMedia(),
  onModeChange: mode => { imageMode = mode;
    document.querySelectorAll('input[name="image-workflow-mode"]').forEach(input => { input.checked = input.value === mode; });
    byok.setMode(mode); renderMedia(); } });
const mediaToolbar = make('div', 'precision-media-toolbar');
mediaToolbar.append(make('span', '', '套图参考图用于整个草稿；可切换 SKU 或查看整个草稿的素材。'));
const mediaSelectionCount = make('span'); mediaToolbar.append(mediaSelectionCount);
function watermarkItems() {
  const selected = ['translate', 'ai-main-translate'].includes(imageMode) ? translationKeys : referenceKeys;
  let gallery = 0;
  return visibleWorkspaceMedia(eligibleReferenceMedia()).filter(item => selected.has(item.key)).slice(0, 5).map(item => {
    const skuKey = item.skuKeys.length ? selectedSkuKey : null;
    return { sourceMediaKey: item.key, skuKey,
      slotKey: skuKey ? `sku:${skuKey}:hero` : gallery++ === 0 ? 'product-main' : `product-gallery-${gallery - 1}` };
  }).filter((item, index, all) => all.findIndex(other => other.slotKey === item.slotKey) === index);
}
const watermark = createWatermarkEditor({ root: element('ui-scale-root'), command,
  getBinding: () => listing() ? currentEditorBinding() : null, getItems: watermarkItems,
  getBusy: () => projection.busy || mediaMutationBusy || saveBusy || publishBusy,
  onApplied: async () => { await command('REFRESH'); await loadEditor(); status('水印图片已应用到当前草稿', 'ok'); }, report });
trusted('watermark-settings-btn', () => watermark.open());
const watermarkImageButton = make('button', 'ghost', '水印设置'); watermarkImageButton.id = 'precision-watermark-settings';
mediaToolbar.append(watermarkImageButton);
const translateImage = make('button', 'ghost', '图片翻译'); translateImage.id = 'precision-image-translate'; mediaToolbar.append(translateImage);
const library = make('div', 'precision-source-library');
library.id = 'precision-source-library';
const promptArea = make('div', 'precision-prompt');
const promptLabel = make('label', '', '套图创作方向（可选）');
const promptText = make('textarea');
promptText.id = 'precision-prompt-text';
promptText.placeholder = '例如：浅灰厨房台面、柔和自然光、写实构图。留空使用 ERP 规则。';
const promptHint = make('small');
promptHint.id = 'precision-prompt-hint';
promptText.addEventListener('input', () => { userPromptEdited = true; visualJsonError = ''; renderPromptState(); });
promptLabel.append(promptText, promptHint);
const negativeLabel = make('label', '', '反向提示词（可选）');
const negativeText = make('textarea');
negativeText.id = 'precision-negative-prompt';
negativeText.placeholder = '例如：不要装饰文字。最多 150 个字符。';
const negativeHint = make('small');
negativeText.addEventListener('input', () => { userPromptEdited = true; renderPromptState(); });
negativeLabel.append(negativeText, negativeHint);
const jsonLabel = make('label', '', '视觉描述 JSON');
const visualJson = make('textarea');
visualJson.id = 'precision-visual-json';
const visionTool = createVisionTool({ root: element('ui-scale-root'), command,
  getBinding: () => currentEditorForPublish() ? currentEditorBinding() : null, getSkuKey: () => selectedSkuKey,
  getMedia: () => eligibleReferenceMedia().filter(item => !item.skuKeys.length || item.skuKeys.includes(selectedSkuKey)),
  getBusy: () => projection.busy || saveBusy || mediaMutationBusy || planSubmissionBusy,
  applyDescription(description) {
    const brief = Prompt.compileVisualCreativeBrief(description);
    visualJson.value = JSON.stringify(description, null, 2);
    promptText.value = brief?.prompt || ''; userPromptEdited = true; visualJsonError = ''; renderPromptState();
    status('视觉 JSON 已应用到本地提示词，可继续编辑；尚未生图。', 'ok');
  }, onMessage: status, report });
const visionOpen = make('button', 'ghost', '看图生成视觉 JSON'); visionOpen.id = 'precision-vision-open';
mediaToolbar.append(visionOpen);
visionOpen.addEventListener('click', event => {
  if (SS_ERP_TRUST_GATE.ok(event, event.currentTarget || event.target) && !visionOpen.disabled) void visionTool.open().catch(report).finally(render);
});
visualJson.addEventListener('input', () => {
  try {
    const description = JSON.parse(visualJson.value);
    const brief = Prompt.compileVisualCreativeBrief(description);
    promptText.value = brief?.prompt || '';
    visualJsonError = '';
    userPromptEdited = true;
    renderPromptState();
    status('创作方向已在本地编译，可编辑后准备套图');
  } catch (error) {
    visualJsonError = error instanceof SyntaxError ? '视觉描述 JSON 格式不完整，请继续编辑' : error.message;
    status(visualJsonError, 'warn');
  }
});
jsonLabel.append(visualJson, make('small', '', '编辑构图、背景、光线和风格，同步生成上方创作方向；商品与 SKU 信息自动关联。'));
promptArea.append(promptLabel, negativeLabel, jsonLabel);
const suiteActions = make('div', 'precision-suite-actions');
const suiteState = make('span', '', '等待草稿');
suiteState.id = 'precision-suite-state';
suiteActions.append(suiteState);
const assignButton = make('button', 'ghost', '应用已审核图片'); assignButton.id = 'precision-assign';
suiteActions.append(assignButton);
const candidates = make('div', 'precision-candidates');
const creativeOptions = make('details', 'precision-creative-options');
creativeOptions.append(make('summary', '', '创作方向与视觉 JSON（可选）'), promptArea);
imageWorkspace.sourcePanel.append(mediaToolbar, library, creativeOptions);
trusted('precision-watermark-settings', () => watermark.open());
imageWorkspace.resultPanel.append(candidates);
const imageProcess = make('section', 'precision-image-process'); imageProcess.id = 'precision-image-process';
const imageProcessStatus = make('strong'); imageProcessStatus.id = 'precision-image-process-status'; imageProcessStatus.setAttribute('role', 'status');
const imageProcessProgress = make('progress'); imageProcessProgress.id = 'precision-image-process-progress'; imageProcessProgress.setAttribute('aria-label', '当前套图生成进度');
const imageProcessSlots = make('div', 'precision-image-process-slots'); imageProcessSlots.id = 'precision-image-process-slots';
const imageProcessHint = make('p', 'settings-tip'); imageProcessHint.id = 'precision-image-process-hint';
imageProcess.append(make('h3', '', '本次生图过程'), imageProcessStatus, imageProcessProgress, imageProcessSlots, imageProcessHint);
candidates.before(imageProcess);
imageWorkspace.foot.append(suiteActions);
const imagePrimary = make('button', 'primary'); imagePrimary.id = 'precision-image-primary'; imageWorkspace.foot.append(imagePrimary);
const mediaRefresh = make('button', 'ghost', '读取最新状态'); mediaRefresh.id = 'precision-image-refresh'; imageWorkspace.foot.append(mediaRefresh);
const imageConfirmation = createInlineConfirmation({ container: imageWorkspace.foot });
const translationPanel = make('section', 'precision-translation-panel');
translationPanel.id = 'precision-translation-panel'; translationPanel.hidden = true;
const translationState = make('p'); translationState.id = 'precision-translation-state'; translationState.setAttribute('role', 'status');
translationPanel.append(make('strong', '', '翻译已勾选的图片 · 中文 → 俄文'), make('p', '', '仅翻译图片中的文字；每次最多 5 张，原图保留。'), translationState);
const translationProgress = make('div', 'precision-translation-progress'); translationPanel.append(translationProgress);
const translationRefresh = make('button', 'ghost', '重新检查翻译可用性'); translationRefresh.id = 'precision-translation-refresh'; translationPanel.append(translationRefresh);
library.before(translationPanel);
const translation = createTranslationFlow({
  getContext: () => { const draft = listing(); return draft && { snapshotId: projection.handoff?.snapshotId, shopId: draft.shopId, listingWorkflowId: draft.id, draftRevision: draft.revision, draftVersion: draft.draftVersion }; },
  getSelectedMedia: () => eligibleReferenceMedia().filter(item => translationKeys.has(item.key)),
  submit: fields => command('CREATE_TRANSLATION', fields),
  onState: view => {
    translationState.textContent = view.error || (view.busy ? '正在提交所选图片…' : view.queuedCount ? `${view.queuedCount} 张已提交，处理结果可在图片任务中重新读取。` : '勾选下方图片后，点击开始翻译。');
    translationProgress.replaceChildren(...view.items.map(item => make('span', '', `图片 ${eligibleReferenceMedia().findIndex(media => media.key === item.sourceMediaKey) + 1} · ${{SUBMITTING:'提交中',QUEUED:'已提交',UNKNOWN:'待核对',FAILED:'未提交'}[item.status]}`)));
    renderImageMode();
  },
});
function precisionByokBinding() {
  const draft = listing();
  const handoff = projection.handoff;
  if (!draft || !handoff || !selectedSkuKey) return null;
  return {
    sourcePlatform: projection.source.platform, sourceProductId: projection.source.sourceProductId,
    sourceCaptureSnapshotId: handoff.snapshotId, supplyGoodsId: handoff.supplyGoodsId,
    shopId: draft.shopId, workflowId: draft.id, draftRevision: draft.revision, draftVersion: draft.draftVersion,
    skuKey: selectedSkuKey, slotKey: `sku:${selectedSkuKey}:hero`, assignmentMode: 'APPEND',
    assignmentOrdinal: Math.max(0, Number(draft.mediaAssignmentCount) || 0),
  };
}
const byok = createByokEditor({ root: element('ui-scale-root'), container: imageWorkspace.sourcePanel, runtime: privateRuntime,
  getShopId: () => selectedShopId, getBinding: precisionByokBinding,
  openSession: async (value) => (await command('OPEN_EMBEDDED_MEDIA', value)).data,
  getBusy: () => projection.busy || saveBusy || mediaMutationBusy || publishBusy,
  onBound: async () => { await command('REFRESH'); }, report,
  onModeChange: () => renderImageMode() });
const byokMode = make('label');
const byokRadio = make('input'); byokRadio.type = 'radio'; byokRadio.name = 'image-workflow-mode'; byokRadio.value = 'byok';
byokMode.append(byokRadio, make('span', '', '自带 API')); element('image-workflow-mode').append(byokMode);
document.querySelectorAll('input[name="image-workflow-mode"]').forEach((input) => input.addEventListener('change', () => {
  if (input.checked) { imageMode = input.value; byok.setMode(imageMode); renderMedia(); }
}));
function renderImageMode() {
  const hostedMode = ['ai-suite', 'ai-main-translate'].includes(imageMode);
  const translationMode = ['translate', 'ai-main-translate'].includes(imageMode);
  suiteActions.hidden = promptArea.hidden = !hostedMode;
  creativeOptions.hidden = !hostedMode;
  candidates.hidden = imageMode === 'byok';
  translationPanel.hidden = !translationMode;
  translateImage.hidden = imageMode !== 'translate';
  const button = element('image-workflow-start-btn');
  const suiteAction = currentImageAction();
  button.textContent = imageMode === 'translate' ? (translation.state().busy ? '提交翻译中…' : '开始翻译所选图片')
    : imageMode === 'byok' ? '打开图片工作台' : suiteAction.action === 'PREPARE' ? '点击开始处理图片' : suiteAction.label;
  button.disabled = !listing() || projection.busy || mediaMutationBusy || translation.state().busy || translation.state().unknown
    || (imageMode === 'translate' && !translationAvailability.available) || (hostedMode && suiteAction.disabled);
  translateImage.disabled = button.disabled;
  imagePrimary.textContent = hostedMode ? suiteAction.label : imageMode === 'byok' ? '连接自带 API' : button.textContent;
  imagePrimary.disabled = button.disabled;
  imagePrimary.hidden = hostedMode && suiteAction.action === 'REVIEW' && imageWorkspace.state().tab === 'results';
  mediaRefresh.disabled = projection.busy || mediaMutationBusy;
  imageWorkspace.setMode(imageMode, projection.busy || mediaMutationBusy || translation.state().busy);
  translationRefresh.disabled = translationAvailability.state === 'loading' || translation.state().busy;
  if (translationMode) {
    if (listing() && projection.handoff) {
      const identity = JSON.stringify(currentEditorBinding());
      if (identity !== translationAvailability.binding) void readTranslationAvailability();
    }
    if (!translation.state().busy && !translation.state().error && !translationAvailability.available) translationState.textContent = translationAvailability.state === 'loading'
      ? '正在核对当前草稿的图片翻译状态…' : translationAvailability.reason || '请先创建当前店铺草稿';
  }
  document.querySelectorAll('input[name="image-workflow-mode"]').forEach(input => { input.disabled = translation.state().busy; });
}
function currentImageAction() {
  const context = currentMediaContext();
  const input = { draftId: listing()?.id, busy: projection.busy || mediaMutationBusy || planSubmissionBusy,
    billing: projection.billing, history: context.history, lock: promptLockState() };
  return imageMode === 'ai-main-translate' ? resolveCombinedImageAction({ ...input,
    availability: translationAvailability, translation: translation.state() }) : resolveSuitePrimaryAction(input);
}
async function readTranslationAvailability(force = false) {
  const draft = listing(); if (!draft) return;
  const binding = JSON.stringify(currentEditorBinding());
  if (!force && translationAvailability.binding === binding) return;
  const requestState = { binding, state: 'loading', available: false, reason: '' }; translationAvailability = requestState;
  renderImageMode();
  try {
    const response = await command('CHECK_TRANSLATION', { listingWorkflowId: draft.id });
    if (translationAvailability !== requestState || binding !== JSON.stringify(currentEditorBinding())) return;
    const data = response.data;
    if (!data || typeof data.available !== 'boolean') throw new Error('图片翻译状态暂不可用，请重新读取');
    translationAvailability = { binding, state: 'ready', available: data.available,
      price: normalizeTranslationPrice(data.price),
      reason: data.available ? '' : ({ MEDIA_PROVIDER_NOT_ALLOWED: '图片翻译模型尚未通过生产验收或配置不完整。', MEDIA_CREATE_DISABLED: 'ERP 当前关闭了图片翻译。', AI_MEDIA_OPERATION_DISABLED: 'ERP 当前关闭了图片翻译。', MEDIA_STORAGE_NOT_READY: '图片存储暂不可用，请稍后重新读取。' }[data.reasonCode] || '当前草稿的图片翻译不可用，请核对 ERP 图片设置后重新读取。') };
  } catch (error) {
    if (translationAvailability !== requestState) return;
    translationAvailability = { binding, state: 'error', available: false, reason: error.message || '图片翻译状态读取失败，请重新读取' };
  }
  renderImageMode();
}
trusted('precision-translation-refresh', () => readTranslationAvailability(true));
const localNotice = make('div', 'precision-local-fields');
const editorState = make('span', '', '编辑售价、货号和实测包装参数后，保存到当前店铺草稿。');
const currency = make('select'); currency.id = 'editor-currency'; currency.setAttribute('aria-label', '售价币种');
currency.append(...['CNY', 'RUB'].map((value) => { const option = make('option', '', value); option.value = value; return option; }));
function renderCurrencyLabels() {
  document.querySelectorAll('.editor-table th').forEach((header) => {
    const label = header.querySelector('.th-label');
    if (label && /价格/.test(label.textContent)) label.childNodes.forEach((child) => {
      if (child.nodeType === 3) child.textContent = child.textContent.replace(/CNY|RUB/g, currency.value);
    });
  });
}
currency.addEventListener('change', () => { markListingEdited('currency'); renderCurrencyLabels(); });
const save = make('button', 'primary', '保存价格与货号'); save.id = 'editor-save-btn';
const packagingSave = make('button', 'primary', '保存包装参数'); packagingSave.id = 'editor-packaging-save-btn';
const replaySave = make('button', 'ghost', '核对上次保存'); replaySave.id = 'editor-replay-btn'; replaySave.hidden = true;
const skuSelection = make('button', 'ghost', '调整 SKU'); skuSelection.id = 'precision-sku-selection';
localNotice.append(editorState, skuSelection, currency, save, packagingSave, replaySave);
element('product-editor').after(localNotice);
const categoryModal = make('div', 'settings-modal'); categoryModal.id = 'editor-category-modal'; categoryModal.hidden = true;
element('ui-scale-root').append(categoryModal);
// 2026-11：ERP /editor/save 会校验 catalogRevision。本地快照的标识与 ERP 的不同，
// 直接提交会得到 409 source_listing_catalog_stale。有草稿时先向 ERP 取一次真实
// revision（tree 已在 background 剥离，回执只有 ~6KB），本地检索仍走内置快照。
let catalogRevisionFromErp='';
// 供本地类目推荐使用的商品画像。属性不在这里拼（它在 bridge 的采集结果里），
// 实测仅用标题 + 来源类目即可达到 8/8 的 Top-1 准确率。
function productForCategoryRecommendation(){
  if(!projection.source.sourceProductId)return null;
  return {
    title: projection.source.title || '',
    sourceCategory: projection.source.categoryName || '',
  };
}
// 2026-11：类目确定后自动预填官方属性。
// 参考精铺/知了：类目一落定就带走能确定的字段，用户只需核对。
// 只填有确定性依据的（制造国 / 类目唯一类型 / 标题受众 / 1688 材质 / 包装内容），
// 字典字段一律通过 ERP readDraftDictionary 取 optionId，不做文本猜测。
async function prefillOfficialAttributes(options){
  const force = Boolean(options && options.force);
  if(!listing())return { applied:0, reason:'无草稿' };
  try{
    await attributes.load(true);
  }catch(error){
    log('预填：官方属性读取失败 ' + (error && error.message || error), true);
    return { applied:0, reason:'属性读取失败' };
  }
  if(typeof attributes.hasLoaded !== 'function' || !attributes.hasLoaded()) return { applied:0, reason:'属性未就绪' };
  const fields = attributes.getFields();
  const schemaRevision = attributes.getSchemaRevision();
  if(!fields.length || !schemaRevision) return { applied:0, reason:'字段为空' };

  // 组装商品画像。注意：projection.source 只投影 7 个字段
  // （platform / sourceProductId / title / canonicalUrl / categoryName /
  //  categoryPath / preferredSkuKey），采集到的结构化属性没有进投影
  // —— skuRows 里 attrs 已被压成 label 字符串。所以这里只能用标题；
  // 材质与受众规则都带标题 fallback，推得出就填、推不出就跳过。
  // 不引用 projection.source.featureAttributes（该字段在投影里不存在）。
  const product = {
    title: projection.source.title || '',
    sourceCategory: projection.source.categoryName || '',
    // 型号名称（9048）是必填，且必须对同一商品稳定 —— Ozon 用它把同款合并成
    // 一张卡片。用 1688 货号，不要用标题（标题会随人改）。
    sourceProductId: projection.source.sourceProductId || '',
    offerId: projection.source.sourceProductId || '',
    // 变体规格（"30541-粉色 / S"）：颜色与尺码都从这里取。
    // 服装鞋类的 Цвет товара / Российский размер 都是必填，且必须与 SKU 一致。
    skus: projection.skus.map((sku) => ({ key: sku.key, label: sku.label })),
    attributes: [],
  };
  // 类目级 + SKU 级两段都要算，runPrefill 内部会合并。
  // 之前只判断 planPrefill：类目级 0 条就提前返回，即使每个 SKU 都有
  // 颜色尺码可填（服装常见）也直接放弃。
  const plan = planPrefill(product, fields);
  const variantPlan = planVariantPrefill(product, fields);
  if(!plan.length && !variantPlan.length){
    log('属性预填：0 条命中；字段 ' + fields.length + ' 个，SKU ' + (product.skus || []).length + ' 个', true);
    return { applied:0, reason:'该商品没有可预填的字段' };
  }

  const binding = currentEditorBinding();
  const result = await runPrefill({
    product, fields, schemaRevision,
    queryDictionary: (input) => command('EDITOR_DICTIONARY', {
      binding, listingWorkflowId: binding.listingWorkflowId,
      schemaRevision: input.schemaRevision, attributeId: input.attributeId,
      query: input.query, limit: input.limit,
    }).then(response => response && response.data ? response.data : response),
  });
  if(!result.applied.length) return { applied:0, plan: plan.length, skipped: result.skipped };
  const applied = attributes.applyPrefill(result.applied);
  log(`属性预填：命中规则 ${plan.length} 条，写入 ${applied.applied} 项` +
    (result.skipped.length ? `，跳过 ${result.skipped.length} 项（${result.skipped.map(s=>s.name||s.attributeId).join('/')}）` : ''));
  status(`已自动预填 ${applied.applied} 个官方字段，请核对后保存`, 'ok');
  return { applied: applied.applied, plan: plan.length, skipped: result.skipped };
}
// 2026-11：直连通道自检面板。
// 放在开跑之前，把「凭据 / Ozon 直连 / 生图 Provider」三件事一次性说清楚。
// 直连消息由 service worker 处理（panel 里发不出去，也不该发）。
const directHealth = createDirectHealthPanel({
  root: element('precision-direct-health-mount'),
  make,
  send: (message) => new Promise((resolve, reject) => {
    const payload = { contractVersion: Contract.CONTRACT_VERSION, ...message };
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      reject(new Error('自检响应超时（20 秒）'));
    }, 20000);
    try {
      chrome.runtime.sendMessage(payload, (response) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        const lastError = chrome.runtime.lastError;
        if (lastError) { reject(new Error(String(lastError.message || lastError).slice(0, 200))); return; }
        resolve(response);
      });
    } catch (error) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(error);
    }
  }),
});

async function ensureCatalogRevision(){
  if(catalogRevisionFromErp)return catalogRevisionFromErp;
  if(!listing())return '';
  try{
    const binding=currentEditorBinding();
    const response=await command('EDITOR_CATALOG',{binding,listingWorkflowId:binding.listingWorkflowId,query:''});
    const rev=response?.data?.catalog?.catalogRevision||response?.data?.catalogRevision||'';
    if(rev)catalogRevisionFromErp=String(rev);
    return catalogRevisionFromErp;
  }catch(error){
    log('未能取得 ERP 类目版本：'+(error&&error.message||error),true);
    return '';
  }
}
const categoryPicker = createCategoryDialog({root:categoryModal,getBinding:()=>listing()?currentEditorBinding():null,getProduct:()=>projection.source,
  // 2026-11：类目检索走内置 Ozon 官方快照（7341 叶子），不需要草稿 binding。
  // 解开「选类目要草稿 / 建草稿第一步要选类目」的死锁，并避开 ERP catalog 的 712KB 回执。
  // 采集完成后把商品信息带进本地推荐，类目弹窗打开即可看到自动命中的候选。
  // 参考精铺 category-recommender / 知了 getSourceCategoryAdjustment：
  // 类目不该让用户从零手搜，而是「先推荐，用户确认或改」。
  localCatalog:query=>searchLocalCategories(query, catalogRevisionFromErp || undefined, productForCategoryRecommendation()),
  // 属性预览依赖 ERP /editor/catalog 的回执，该通道不稳定；属性本就是确认类目后
  // 在工作台按官方 schema 填写的后续步骤，所以这里直接跳过预览。
  skipAttributePreview:true,
  loadCatalog: async (binding, query) => {
    const response = await command('EDITOR_CATALOG', { binding, listingWorkflowId: binding.listingWorkflowId, query });
    return response.data?.catalog;
  },
  loadAttributePreview:async(binding,preview)=>{
    const response=await command('EDITOR_CATALOG',{binding,listingWorkflowId:binding.listingWorkflowId,query:'',preview});
    return response.data?.catalog?.attributePreview;
  },
  saveSelection:async(binding,selection)=>{
    // 2026-11：类目确认不再依赖 ERP —— 先写本地缓存，ERP 只是可选同步。
    // 之前只有 saveEditor 成功后才缓存，ERP 掉线就等于『类目没选』，
    // 直连车道拿不到 categoryId/typeId，新品类全卡住。
    try {
      const srcId0 = projection && projection.source ? projection.source.sourceProductId : '';
      if (srcId0) await chrome.storage.local.set({ ['ss-erp:direct-lane:category:' + srcId0]: { ...selection, at: Date.now() } });
    } catch (_e0) { /* 缓存失败不阻断 */ }
    try {
    // 2026-11：类目现在是本地选的，选完才需要草稿。这里负责补齐草稿再写入，
    // 使「选类目 → 建草稿 → 保存类目」的顺序成立（与精铺/知了一致）。
    // 原实现一开始就比对 binding，无草稿时 currentEditorBinding() 直接抛错，
    // 让整个选类目流程无法闭环。
    if(!listing()){
      if(!selectedShopId)throw new Error('请先选择 Ozon 店铺（当前未选择）');
      status('正在创建 ERP 草稿…');
      const created=await ensureCurrentDraft();
      if(!created)throw new Error('ERP 草稿创建未完成，请打开「查看过程」确认失败原因');
    }
    // 2026-11：selection 是在 category-dialog 的 confirm() 开头构造的，
    // 那一刻 value.catalogRevision 还是**本地快照**标识（ozon-official-snapshot-7341）。
    // 本地挑选不需要 ERP revision，但 ERP /editor/save 会拿它跟自己的
    // catalogRevision 比对，不匹配就回 409 source_listing_catalog_stale，
    // 界面上表现为「类目保存未确认」。所以写入前必须用 ERP 的真实值覆盖。
    const erpRevision = await ensureCatalogRevision();
    const submitSelection = erpRevision && selection.catalogRevision !== erpRevision
      ? { ...selection, catalogRevision: erpRevision }
      : selection;
    let saved;
    try {
      saved = await saveEditor('CATEGORY', submitSelection);
    } catch (error) {
      const stale = String((error && error.code) || '') === 'source_listing_catalog_stale'
        || /catalog changed/i.test(String((error && error.message) || ''));
      if (!stale) throw error;
      // revision 在两次请求之间又变了：强制重取后重试一次
      catalogRevisionFromErp = '';
      const fresh = await ensureCatalogRevision();
      if (!fresh) throw error;
      log('类目版本已刷新为 ' + String(fresh).slice(0, 16) + '…，重试保存');
      saved = await saveEditor('CATEGORY', { ...selection, catalogRevision: fresh });
    }
    // 2026-11：类目同时缓存到本地 —— 直连车道在 ERP 草稿读不到时（catalog_stale、
    // 草稿轮换、bridge 挂起）仍需要 categoryId/typeId，否则新商品卡在「没有类目」。
    try {
      const sourceId = projection && projection.source ? projection.source.sourceProductId : '';
      if (sourceId) {
        await chrome.storage.local.set({
          ['ss-erp:direct-lane:category:' + sourceId]: { ...selection, at: Date.now() },
        });
      }
    } catch (_e) { /* 缓存失败不影响类目已保存 */ }
    // 类目落定 → 自动预填官方属性（异步，失败不影响类目已保存）
    void prefillOfficialAttributes().catch(error=>log('属性预填失败：'+(error&&error.message||error),true));
    return saved;
    } catch (error) {
      // ERP 不可用（未配对/草稿创建失败/catalog_stale 重试仍失败）：本地已有类目，继续往下走
      log('类目已存本地，ERP 同步失败：' + String((error && error.message) || error).slice(0, 120));
      status('类目已保存到本地（ERP 未同步，不影响直连上架）');
      return { cachedOnly: true, category: selection };
    }
  },onError:report,
  onState:value=>{
    if (!value.open || value.previewStatus !== 'ready') return;
    const stateNode=element('precision-preparation-state');
    if (!stateNode || preparation?.state()?.stepId !== 'category') return;
    const message=value.status==='saving'?'正在保存类目并读取最新草稿，请稍候…'
      :'已读取官方属性；点击“确认类目并继续”后刷新草稿并继续。';
    stateNode.textContent=`${projection.shops.find(shop=>shop.id===selectedShopId)?.name||'当前商品'}：${message}`;
    element('process-title').textContent=message;
    element('process-detail').textContent='类目卡片只是选择；确认后才会写入当前草稿并进入属性与 AI 分析。';
    element('process-status-badge').textContent=value.status==='saving'?'保存并刷新':'等待确认';
  },
});
const attributes = createOfficialAttributeEditor({
  root: element('ui-scale-root'),
  // 2026-11：直连类型必须绕过 command。
  // command 的投递链是 postMessage → content/donor-workbench-bridge.js → SW，
  // 而 bridge 的 waitForAuthority 在 busy 卡住时会挂起**所有**非 mutation 命令
  // （既不 resolve 也不 reject，一条 postMessage 都不发出）。属性 schema 与字典
  // 因此永远读不到，界面停在「正在读取官方属性并预填…」。
  // 直连消息走 chrome.runtime.sendMessage 直接到 SW，同一跳不经过 bridge。
  send: (type, fields) => {
    const name = String(type || '');
    if (!name.startsWith('ss-erp:direct-')) return command(type, fields);
    return directSend({ type: name, payload: fields || {} }).then((result) => ({ data: result, ok: true }));
  },
  // 2026-11：类目 id 用原始 editor.category，不经 currentEditorForPublish 的
  // binding 校验 —— 后者在草稿刚建/刚刷新时返回 null，导致直连读不到 schema。
  getCategory: () => (editor && editor.category) || null,
  getEditor: () => {
    const data = currentEditorForPublish(); return data ? { ...data, selectedSkuKeys: editorSkuKeys() } : null;
  }, getBinding: currentEditorBinding,
  getBusy: () => projection.busy || saveBusy || Boolean(lastSave), onSave: (value) => saveEditor('ATTRIBUTES', value),
  onDirty: markListingEdited, onReset: () => { for (const key of unsavedListingFields) if (key.startsWith('official-')) unsavedListingFields.delete(key); },
  onChanged: (rebuild) => { if (rebuild) { editorSignature = ''; renderEditor(); } preparationAnalysis?.sync(); }, report, status,
});
let attributeSuggestionReviewed='';
const attributeSuggestionContext=()=>JSON.stringify([editorIdentity(editor),editorSkuKeys(),editor?.category]);
const attributeSuggestions=createAttributeSuggestions({root:element('ui-scale-root'),command,getBinding:currentEditorBinding,getEditor:currentEditorForPublish,getCategory:()=>(editor&&editor.category)||null,
// 2026-11：这里必须收 (type, payload) 两个参数再打包成消息。
// 之前写成 (msg)=>directSend(msg)，而 attribute-suggestions.js 按
// direct('ss-erp:direct-ozon-attributes', {...}) 调用 —— 第二个参数被丢掉，
// 发给 SW 的是一个**裸字符串**，消息策略判定「未知类型」直接拒收，
// 浏览器随即关闭端口，界面看到的却是
// 「The message port closed before a response was received」。
// 这就是「属性预填」卡了一整晚的真正原因，跟 SW 冷启动/时序无关。
directSend:(type, fields)=>directSend({type:String(type||''),payload:fields&&typeof fields==='object'?fields:{}}),getProduct:()=>{
  // 2026-11：SKU key 必须用**编辑器/服务端**那一套（`sku:<id>|规格=<spec>|<spec>`），
  // 不能用 projection 的来源 key —— 手写属性的 skuKey 校验只认 selectedSkuKeys，
  // 提交来源 key 会得到「… is not selected」。label 仍然给规格原文，规则靠它解析颜色/尺码。
  const editorKeys = (editor && Array.isArray(editor.selectedSkuKeys)) ? editor.selectedSkuKeys : [];
  const skus = editorKeys.length
    ? editorKeys.map((key) => {
        const parts = String(key).split('|');
        const spec = parts.length > 1 ? parts[parts.length - 1].trim() : String(key);
        const hit = projection.skus.find((sku) => String(sku.label || '').trim() === spec);
        return { key, label: hit ? hit.label : spec };
      })
    : projection.skus.map((sku) => ({ key: sku.key, label: sku.label }));
  return {title:projection.source.title||'',offerId:projection.source.sourceProductId||'',sourceProductId:projection.source.sourceProductId||'',typeId:(editor&&editor.category&&editor.category.typeId)||0,skus};
},
 hasUnsavedAttributes:()=>[...unsavedListingFields].some(key=>key.startsWith('official-')),
 getBusy:()=>projection.busy||saveBusy||Boolean(lastSave),
// 服务端 skuKey 形如 sku:<id>|规格=<spec>|<spec>，标签取最后一段规格原文
getSkuLabel:key=>{const hit=projection.skus.find(sku=>sku.key===key);if(hit)return hit.label;const parts=String(key||'').split('|');return parts.length>1?parts[parts.length-1]:String(key||'');},
 onApply:value=>saveEditor('ATTRIBUTE_SUGGESTIONS',value),
// 规则候选写入：走「手动属性」通道。保存前必须先刷新一次 ——
// ERP 生成 suggestions 时会把候选冻结进草稿，draftRevision/draftVersion 随之推进，
// 本地 editor 与 listing 都过期了；直接 saveEditor 会被守卫拦成
// 「草稿版本已变化，请重新读取后保存」。
onApplyRules:async value=>{await command('REFRESH').catch(()=>{});await loadEditor();return saveEditor('ATTRIBUTES',value);},
onSaved:()=>{attributeSuggestionReviewed=attributeSuggestionContext();resumeAfterConfirmedStep('ATTRIBUTE_SUGGESTIONS');},
 onManual:()=>{attributeSuggestionReviewed=attributeSuggestionContext();element('product-editor').scrollIntoView({block:'start'});status('请手工补充官方必填属性；保存后点继续处理，上架前仍会校验完整性。');},report});
const suggestionsOpen=make('button','ghost','自动匹配属性');suggestionsOpen.id='precision-attribute-suggestions-open';attributes.bar.append(suggestionsOpen);
suggestionsOpen.addEventListener('click',event=>{if(SS_ERP_TRUST_GATE.ok(event, event.currentTarget || event.target) &&!suggestionsOpen.disabled)void attributeSuggestions.open().catch(report);});
const fieldsSection = make('div');
localNotice.replaceWith(fieldsSection);
fieldsSection.append(localNotice, attributes.bar);
// 直连上架车道（不写 ERP）：价格/库存/仓库 + 预检 + 上架 + 结果。
// 属性与文案走本地或 SW 直读，发布走 api-seller.ozon.ru。
// 2026-11：直连面板必须跨重渲染存活。
// renderEditor() 在签名变化时会重建这一整段 DOM（保存属性、刷新状态、ERP 回执都会触发），
// 之前每次都重新 createDirectLanePanel —— 货号前缀、标题、价格、已载入的生成图全被清空，
// 表现就是「刚填完就没了、预检跑不完」。现在面板只创建一次，重渲染时只搬运同一个节点。
// 面板实例挂在函数对象上：这段代码在 renderEditor() 里会被反复执行，
// 但实例只创建一次（见下方注释）。
if (!mountDirectLane.panel) {
  mountDirectLane.root = make('div');
  mountDirectLane.panel = createDirectLanePanel({
  root: mountDirectLane.root, make,
  // 直连通道统一加超时：任何一次 SW 调用卡住都不该把整个面板挂死。
  // 实测：并发/限流时 sendMessage 可能永不回调，表现为按钮一直灰、状态不动。
  send: (type, payload) => Promise.race([
    directSend({ type, payload: payload || {} }),
    new Promise((_resolve, reject) => {
      // 长任务要单独给预算：生图一次 40-60 秒，统一 20 秒会把正常请求掐断。
        // attribute-values / attributes 也要给长预算：字典和 schema 在限流时要等好几秒，
        // 20 秒掐断会返回空列表，随后整条商品缺必填属性（实测颜色全丢、变体被合并）。
        const slow = /image-generate|image-probe|direct-publish|direct-ai-text|attribute-values|direct-ozon-attributes/.test(String(type));
      setTimeout(() => reject(new Error('直连通道超时：' + String(type))), slow ? 300000 : 20000);
    }),
  ]),
  getContext: () => {
    // 2026-11：这里**不再**要求 editor/category 已加载。已上架商品的直连上架
    // 只需要来源货号 + SKU 列表，属性/尺寸/图片都从 Ozon 读；ERP 草稿读不到
    // （catalog_stale、bridge 挂起）不该让直连车道跟着瘫。
    let binding = null;
    try { binding = currentEditorBinding(); } catch (_e) { binding = null; }
    const editorKeys = (editor && Array.isArray(editor.selectedSkuKeys)) ? editor.selectedSkuKeys : [];
    const skus = editorKeys.length
      ? editorKeys.map((key, index) => {
        const parts = String(key).split('|');
        const spec = parts.length > 1 ? parts[parts.length - 1].trim() : String(key);
        const hit = projection.skus.find((sku) => String(sku.label || '').trim() === spec);
          // imageUrl 必须带出来：直连面板按颜色给变体配图就靠它（之前漏了，
          // 导致 skus[].imageUrl 永远 undefined，所有变体只能共用产品级图）。
          return {
            key,
            label: hit ? hit.label : spec,
            cost: hit ? hit.priceCny : null,
            imageUrl: (hit && (hit.imageUrl || hit.sourceImageUrl || hit.skuImageUrl))
              || (Array.isArray(hit && hit.images) ? hit.images[0] : '') || '',
          };
      })
      // 没有 ERP 选中项时走这里——同样必须带 imageUrl，否则变体又只能共用产品图。
      : projection.skus.map((sku) => ({
        key: sku.key,
        label: sku.label,
        cost: sku.priceCny,
        imageUrl: sku.imageUrl || sku.sourceImageUrl || (Array.isArray(sku.images) ? sku.images[0] : '') || '',
      }));
    const images = (projection.media || []).map((item) => {
      const tail = String(item.key || '').split('|').pop();
      return /^https:\/\//.test(tail) ? tail : '';
    }).filter(Boolean).slice(0, 10);
    return {
      binding,
      category: (editor && editor.category) || null,
      offerBase: projection.source.sourceProductId || '',
      // 规则标题要拿源商品标题里的特征词（无袖/雪纺/夏季…）
      sourceTitle: projection.source.title || '',
      skus, images,
    };
  },
  status, report,
  });
}
  // 直连面板挂到工作台内容区最前（.content）；不要塞进 ERP 编辑区的 fieldsSection，
  // 那里属于默认隐藏的 .editor-view，塞进去界面上就是一片空白。
  {
    const directHost = document.querySelector('.content') || fieldsSection;
    if (mountDirectLane.root.parentElement !== directHost) directHost.prepend(mountDirectLane.root);
  }
const copyEditor = createCopyEditor({ root: element('ui-scale-root'), getEditor: currentEditorForPublish,
  getBinding: currentEditorBinding, getSourceTitle: () => projection.source.title,
  getBusy: () => projection.busy || saveBusy || Boolean(lastSave), reloadEditor: loadEditor, saveEditor,
  readCapability: async () => {
    const binding = currentEditorBinding();
    const response = await command('EDITOR_COPY_CAPABILITY', { binding, listingWorkflowId: binding.listingWorkflowId });
    return response.data?.capability;
  },
  getGenerationPending: () => lastSave?.action === 'COPY_GENERATE' && lastSave.binding.listingWorkflowId === listing()?.id && !saveBusy,
  onDirty: markListingEdited, onReset: () => { for (const key of unsavedListingFields) if (key.startsWith('copy.')) unsavedListingFields.delete(key); }, report });
const pricingTool = createPricingTool({ root: element('ui-scale-root'), getCurrency: () => currency.value,
  command,getBinding:()=>currentEditorForPublish()?currentEditorBinding():null,
  getRows: () => drafts.map(row => ({ skuKey: row.canonicalSkuKey, label: row.sourceSpec,
    cost: projection.skus.find(sku => sku.key === (row.sourceSkuKey || row.canonicalSkuKey))?.priceCny })),
  getContext: () => currentEditorForPublish() ? JSON.stringify([currentEditorBinding(), currency.value,
    drafts.map(row => [row.canonicalSkuKey, row.offerId, row.fields['价格，CNY'], row.fields['折扣前价格，CNY']]),
    projection.skus.map(sku => [sku.key, sku.priceCny])]) : '',
  getBusy: () => projection.busy || saveBusy || Boolean(lastSave),
  applyPrices(value) {
    if (!currentEditorForPublish() || projection.busy || saveBusy || lastSave) throw new Error('草稿状态已变化，请重新计算');
    const selected = editorSkuKeys();
    if (value.items.length !== selected.length || value.items.some(item => !selected.includes(item.skuKey))) throw new Error('所选 SKU 已变化，请重新计算');
    for (const item of value.items) {
      const row = drafts.find(candidate => candidate.canonicalSkuKey === item.skuKey);
      row.fields['价格，CNY'] = item.price; row.fields['折扣前价格，CNY'] = item.oldPrice;
    }
    currency.value = value.currency;
    for (const field of ['价格，CNY', '折扣前价格，CNY', 'currency']) markListingEdited(field);
    editorSignature = ''; render();
    status('已填写计算后的售价与划线价，点击“保存价格与货号”写入当前草稿。', 'ok');
  }, report });
const validationBar = make('div', 'precision-local-fields');
const validationState = make('span', '', '完成文案、图片与必填信息后，校验上架信息。'); validationState.id = 'precision-validation-state';
const copyOpen = make('button', 'ghost', '俄文标题与描述'); copyOpen.id = 'editor-copy-btn';
const validate = make('button', 'primary', '校验上架信息'); validate.id = 'editor-validate-btn';
validationBar.append(validationState, copyOpen, validate); fieldsSection.append(validationBar);
trusted('editor-copy-btn', () => copyEditor.open());
trusted('editor-validate-btn', async () => {
  if (unsavedListingFields.size) throw new Error('有编辑尚未保存，请分别保存后再校验上架信息');
  const schemaRevision = attributes.currentSchemaRevision();
  if (!schemaRevision) throw new Error('请先重新读取当前草稿的官方属性');
  await saveEditor('VALIDATE', { schemaRevision });
});

const publishModal = make('div', 'settings-modal'); publishModal.id = 'precision-publish-modal'; publishModal.hidden = true;
const publishDialog = make('div', 'settings-dialog');
const publishHead = make('div', 'settings-head'); publishHead.append(make('div', 'settings-title', '上传 Ozon · 确认预览'));
const publishClose = make('button', 'ghost', '关闭'); publishClose.id = 'precision-publish-close';
publishClose.addEventListener('click', () => { publishModal.hidden = true; }); publishHead.append(publishClose);
const publishBody = make('div', 'settings-body');
const publishDetails = make('div'); publishDetails.id = 'precision-publish-details';
const publishStatus = make('p'); publishStatus.id = 'precision-publish-status'; publishStatus.setAttribute('role', 'status');
const publishConfirm = make('button', 'primary', '确认上传 Ozon'); publishConfirm.id = 'precision-publish-confirm';
const publishRefresh = make('button', 'ghost', '核对上传状态'); publishRefresh.id = 'precision-publish-refresh';
publishConfirm.disabled = true;
publishBody.append(publishDetails, publishStatus, publishConfirm, publishRefresh);
publishDialog.append(publishHead, publishBody); publishModal.append(publishDialog); element('ui-scale-root').append(publishModal);

function publishBinding() {
  const draft = listing();
  return draft ? { workflowId: draft.id, shopId: draft.shopId, draftRevision: draft.revision, draftVersion: draft.draftVersion } : null;
}
function publishToken() {
  return JSON.stringify([publishBinding(), projection.handoff?.snapshotId, publishEditRevision]);
}
function publishOperationKey(binding = publishBinding()) {
  return binding ? `${binding.shopId}:${binding.workflowId}` : '';
}
function invalidatePublishPreview(message, close = true) {
  publishPreview = null;
  publishMessage = message;
  if (close) publishModal.hidden = true;
}
function markListingEdited(field) {
  unsavedListingFields.add(field || 'field');
  publishEditRevision += 1;
  invalidatePublishPreview('表格有未保存修改，请先保存或重新读取，再预览上传。');
}
function currentEditorForPublish() {
  const binding = publishBinding();
  return binding && editor?.binding.shopId === binding.shopId && editor.binding.listingWorkflowId === binding.workflowId
    && editor.binding.draftRevision === binding.draftRevision && editor.binding.draftVersion === binding.draftVersion ? editor : null;
}
function serverPublishReady() {
  const data = currentEditorForPublish();
  return Boolean(data && data.stage === 'READY_TO_PUBLISH' && data.validation?.status === 'VALID'
    && Array.isArray(data.blockers) && data.blockers.length === 0 && data.freshness
    && ['category', 'attributes', 'content', 'media', 'pricing', 'validation'].every((key) => data.freshness[key] === 'CURRENT'));
}
function publishStateMessage(view) {
  const receipt = view.receiptId ? ` 回执：${view.receiptId}` : '';
  if (view.state === 'SUCCEEDED') return `上传已完成。${receipt}`;
  if (view.state === 'FAILED') return `上传失败：${view.failureCode || '请核对 ERP 回执'}。${receipt}`;
  if (['UNKNOWN_OUTCOME', 'OUTCOME_UNRESOLVED'].includes(view.state)) return '上传结果尚未确认，请核对状态，勿重复确认。';
  if (view.state === 'NOT_COMMITTED') return 'ERP 回执显示尚未提交，请继续核对原操作，勿重复确认。';
  return `上传处理中，仅核对回执，勿重复确认。${receipt}`;
}
function renderPublish() {
  if (publishPreview && publishPreview.token !== publishToken()) invalidatePublishPreview('草稿或店铺已变化，请重新预览上传。');
  const binding = publishBinding();
  const operation = publishOperations.get(publishOperationKey(binding));
  publishConfirm.disabled = publishBusy || projection.busy || !publishPreview || Boolean(operation) || unsavedListingFields.size > 0 || !serverPublishReady();
  publishRefresh.disabled = publishBusy || projection.busy || !binding;
  publishDetails.replaceChildren();
  const shop = projection.shops.find((item) => item.id === binding?.shopId);
  if (publishPreview) {
    const view = publishPreview.view;
    publishDetails.append(make('p', '', `${shop?.name || view.shopId} · ${view.selectedSkuKeys.length} 个 SKU · ${view.orderedMedia.length} 个图片槽`));
    publishDetails.append(make('p', '', '确认后按以下顺序上传 ERP 已保存的图片：'));
    const order = make('ol');
    for (const media of [...view.orderedMedia].sort((left, right) => left.ordinal - right.ordinal)) {
      const sku = projection.skus.find((item) => item.key === media.skuKey);
      const origin = { SOURCE: '来源图', REVIEWED: '审核图', GENERATED: '生成图', TRANSLATED: '翻译图', EDITED: '修图' }[media.source] || '图片';
      order.append(make('li', '', `${media.scope === 'PRODUCT' ? '商品' : sku?.label || media.skuKey} · ${media.slotKey} · ${origin}`));
    }
    for (const video of view.videoBindings || []) publishDetails.append(make('p', '',
      `${video.skuKey ? `SKU ${video.skuKey}` : '所有 SKU'} · ${video.role === 'MAIN' ? '主图视频' : '富内容视频'} · ${video.url}`));
    publishDetails.append(order);
  } else {
    publishDetails.append(make('p', '', shop ? `店铺：${shop.name}` : '请先选择有草稿的店铺'));
    const data = currentEditorForPublish();
    if (data) {
      const stage = { READY_TO_PUBLISH: '待上架', PUBLISHED: '已上架', CATEGORY_REVIEW: '类目审核', VALIDATION: '草稿核验' }[data.stage] || '草稿处理中';
      publishDetails.append(make('p', '', `${stage} · ${data.validation?.status === 'VALID' ? '已核验' : '待核验'} · 草稿 v${binding.draftVersion}`));
      for (const blocker of data.blockers || []) publishDetails.append(make('p', '', blocker.message || '请补齐 ERP 草稿信息'));
      const freshnessLabels = { category: '类目', attributes: '属性', content: '商品内容', media: '图片', pricing: '价格', validation: '最终核验' };
      const stale = Object.keys(freshnessLabels).filter((key) => data.freshness?.[key] === 'STALE');
      if (stale.length) publishDetails.append(make('p', '', `待重新核对：${stale.map((key) => freshnessLabels[key]).join('、')}`));
      if (!Array.isArray(data.mediaAssignments) || !data.mediaAssignments.length) publishDetails.append(make('p', '', '尚无已绑定到草稿的图片，请先审核并应用图片。'));
    }
  }
  publishStatus.textContent = publishMessage || (operation ? publishStateMessage(operation) : '先核对 ERP 预览，再明确确认上传。');
}
function acceptPublishPreview(view, binding, token) {
  if (!view || view.contractVersion !== 'extension-workbench-listing-publish/v1' || view.executionMode !== 'ERP_HOSTED'
    || view.workflowId !== binding.workflowId || view.shopId !== binding.shopId
    || view.basisDraftRevision !== binding.draftRevision || view.basisDraftVersion !== binding.draftVersion
    || view.currentDraftRevision !== binding.draftRevision || view.currentDraftVersion !== binding.draftVersion
    || !/^[a-f0-9]{64}$/u.test(view.previewHash || '') || token !== publishToken()
    || !Array.isArray(view.selectedSkuKeys) || !view.selectedSkuKeys.length || view.selectedSkuKeys.length > 500
    || !Array.isArray(view.selectedMedia) || !Array.isArray(view.orderedMedia) || !view.orderedMedia.length || view.orderedMedia.length > 500
    || view.videoBindings !== undefined && (!Array.isArray(view.videoBindings) || view.videoBindings.length > 1002
      || !view.videoBindings.every(video => video && ['MAIN','RICH_CONTENT'].includes(video.role)
        && (video.skuKey === null || view.selectedSkuKeys.includes(video.skuKey)) && typeof video.url === 'string' && video.url.startsWith('https://')))
    || !view.orderedMedia.every((row) => row && Number.isSafeInteger(row.ordinal) && row.ordinal >= 0
      && ['PRODUCT', 'SKU'].includes(row.scope) && typeof row.slotKey === 'string' && typeof row.assetId === 'string')) {
    throw new Error('ERP 上传预览与当前草稿不一致，请重新读取状态后再预览');
  }
  publishPreview = { view, token };
}
function acceptPublishStatus(view, binding) {
  if (view === null) {
    publishMessage = '未找到已提交的发布回执；已有待核对操作仍保留，请继续核对状态。';
    status(publishMessage, 'warn');
    return;
  }
  if (!view || !['CONFIRMED', 'PREPARING', 'PREPARED', 'DISPATCHING', 'OUTCOME_UNRESOLVED', 'NOT_COMMITTED', 'PENDING', 'SUCCEEDED', 'FAILED'].includes(view.state)
    || view.shopId !== undefined && view.shopId !== binding.shopId
    || view.workflowId !== undefined && view.workflowId !== binding.workflowId) throw new Error('ERP 发布回执不完整，请继续核对状态');
  publishOperations.set(publishOperationKey(binding), view);
  publishMessage = publishStateMessage(view);
  status(publishMessage, view.state === 'SUCCEEDED' ? 'ok' : view.state === 'FAILED' ? 'err' : 'warn');
}
async function openPublish() {
  const binding = publishBinding();
  if (!binding) throw new Error('请先创建当前店铺的 ERP 草稿');
  if (publishBusy) return;
  publishModal.hidden = false;
  publishPreview = null;
  publishMessage = '';
  if (publishOperations.has(publishOperationKey(binding))) { renderPublish(); return; }
  if (unsavedListingFields.size) { publishMessage = '表格有未保存修改，请先保存或重新读取，再预览上传。'; renderPublish(); return; }
  publishBusy = true;
  publishMessage = '正在读取 ERP 草稿与上传预览，尚未执行上传。';
  renderPublish();
  try {
    await loadEditor();
    if (!serverPublishReady()) { publishMessage = '请完成具体待办并校验上架信息；当前 ERP 草稿尚不可上架。'; return; }
    const token = publishToken();
    const current = publishBinding();
    if (!current || current.workflowId !== binding.workflowId || current.shopId !== binding.shopId) throw new Error('店铺草稿已变化，请重新打开上传预览');
    const response = await command('PUBLISH', { listingWorkflowId: current.workflowId, action: 'PREVIEW' });
    acceptPublishPreview(response.data, current, token);
    publishMessage = 'ERP 预览已核对；点击确认上传才会提交到 Ozon。';
  } catch (error) {
    publishMessage = error.message || 'ERP 预览未通过，请补齐草稿';
    throw error;
  } finally { publishBusy = false; renderPublish(); }
}
trusted('precision-publish-confirm', async () => {
  if (publishBusy || !publishPreview || publishPreview.token !== publishToken() || unsavedListingFields.size || !serverPublishReady()) throw new Error('上传预览或 ERP 校验状态已失效，请重新校验并预览');
  const binding = publishBinding();
  if (!binding || publishOperations.has(publishOperationKey(binding))) throw new Error('已有上传操作，请核对原回执');
  const hash = publishPreview.view.previewHash;
  publishPreview = null;
  publishBusy = true;
  publishOperations.set(publishOperationKey(binding), { state: 'DISPATCHING', receiptId: null, failureCode: null });
  publishMessage = '正在提交一次上传，请等待回执，勿重复确认。';
  renderPublish();
  try {
    const response = await command('PUBLISH', { listingWorkflowId: binding.workflowId, action: 'CONFIRM', previewHash: hash });
    acceptPublishStatus(response.data, binding);
    publishPreview = null;
  } catch (error) {
    publishPreview = null;
    if (error.outcome === 'NOT_SUBMITTED') {
      publishOperations.delete(publishOperationKey(binding));
      publishMessage = `尚未提交上传：${error.message}。请重新预览。`;
    } else {
      publishOperations.set(publishOperationKey(binding), { state: 'UNKNOWN_OUTCOME', receiptId: null, failureCode: null });
      publishMessage = '上传结果尚未确认，请核对状态，勿重复确认。';
    }
    report(error);
  } finally { publishBusy = false; renderPublish(); }
});
trusted('precision-publish-refresh', async () => {
  const binding = publishBinding();
  if (!binding || publishBusy) return;
  publishBusy = true;
  renderPublish();
  try {
    const response = await command('PUBLISH', { listingWorkflowId: binding.workflowId, action: 'STATUS' });
    acceptPublishStatus(response.data, binding);
  } finally { publishBusy = false; renderPublish(); }
});

function currentEditorBinding() {
  const draft = listing();
  if (!draft || !projection.handoff) throw new Error('请先创建 ERP 草稿');
  return { snapshotId: projection.handoff.snapshotId, supplyGoodsId: projection.handoff.supplyGoodsId,
    shopId: draft.shopId, listingWorkflowId: draft.id, draftRevision: draft.revision, draftVersion: draft.draftVersion };
}
function editorConfirmationToken() {
  return JSON.stringify([currentEditorBinding(), [...unsavedListingFields], editor?.selectedSkuKeys]);
}
function applyAnalysisVisual(description) {
  const brief=Prompt.compileVisualCreativeBrief(description);
  visualJson.value=JSON.stringify(description,null,2);promptText.value=brief?.prompt||'';
  userPromptEdited=true;visualJsonError='';renderPromptState();
  status('商品视觉 JSON 已用于可编辑创作方向，尚未发起生图。','ok');
}
preparationAnalysis=createPreparationAnalysisView({root:element('ui-scale-root'),runtime:privateRuntime,command,
  getBinding:()=>currentEditorForPublish()?currentEditorBinding():null,getSkuKey:()=>selectedSkuKey,
  getCategoryRevision:()=>{
    const data=currentEditorForPublish(),context=JSON.stringify([editorIdentity(data),data?.category,data?.selectedSkuKeys]);
    if(context!==preparationSchemaContext){preparationSchemaContext=context;preparationSchemaRevision=null;}
    const schema=attributes.currentSchemaRevision();if(schema)preparationSchemaRevision=schema;
    return{catalogRevision:data?.category?.catalogRevision,schemaRevision:preparationSchemaRevision};
  },
  getMedia:()=>eligibleReferenceMedia().filter(item=>!item.skuKeys.length||item.skuKeys.includes(selectedSkuKey)),
  getAttributeNames:()=>new Map(Object.values(attributes.templateMeta()?.fieldMeta||{}).filter(field=>field.attributeId).map(field=>[field.attributeId,field.editorLabel])),
  getBusy:()=>projection.busy||saveBusy||mediaMutationBusy||planSubmissionBusy||Boolean(lastSave),
  getRecoveryBusy:()=>projection.busy||saveBusy||mediaMutationBusy||planSubmissionBusy,
  getPrerequisites:()=>({draft:Boolean(currentEditorForPublish()),sku:Boolean(selectedSkuKey),
    category:Boolean(currentEditorForPublish()?.category),schema:Boolean(attributes.currentSchemaRevision())}),
  getCopyCandidates:()=>currentEditorForPublish()?.copy?.pendingCandidates||[],
  onCuration(keys,analyzedKeys){for(const key of analyzedKeys)referenceKeys.delete(key);for(const key of keys.slice(0,5))referenceKeys.add(key);referenceSelectionInitialized=true;mediaSignature='';renderMedia();},
  onVisual:applyAnalysisVisual,
  onAttributes:async request=>{
    const response=await command('PREPARATION_APPLY',{...request,listingWorkflowId:request.binding.listingWorkflowId});
    const saved=response.data?.application||response.data;
    if(!saved?.binding||saved.binding.shopId!==request.binding.shopId||saved.binding.listingWorkflowId!==request.binding.listingWorkflowId)throw Object.assign(new Error('AI 属性保存回执不完整，请核对原保存'),{outcome:'UNKNOWN_OUTCOME'});
    await loadEditor({confirmedBinding:saved.binding});await attributes.load(true);
    attributeSuggestionReviewed=attributeSuggestionContext();
    status('已按 AI 候选依据保存选中属性，请补齐未确认事实。','ok');
  },
  onSourceChanged:async()=>{
    await command('COLLECT');
    await command('REFRESH');
    editor=null; editorLoadKey=''; editorReadFailureKey=''; selectedDraftSkuKeys=null; selectedDraftShopId='';
    unsavedListingFields.clear(); lastSave=null; referenceKeys.clear(); referenceSelectionInitialized=false;
    translationKeys.clear(); translationSelectionContext=''; mediaStateBinding='';
    render();
    status('来源商品已重新采集；请选择 SKU 创建新草稿后继续。','ok');
  },
  saveCopy:async(value,replayRequest,beforeDispatch)=>{
    if(replayRequest){lastSave=replayRequest;return saveEditor('COPY_CANDIDATE',value,true);}
    return saveEditor('COPY_CANDIDATE',value,false,beforeDispatch);
  },approveCopy:candidateId=>saveEditor('COPY_APPROVE',{candidateId}),
  onCompleted:step=>{
    const flow=preparation?.state();
    if(!flow||flow.shopId!==selectedShopId||!['WAITING_INPUT','RECOVERY_REQUIRED'].includes(flow.status)
      ||preparation.isRunning())return;
    if(step==='analysis-manual'&&flow.stepId==='analysis'){
      preparation.continueManually('analysis');queueMicrotask(()=>{void continuePreparation().catch(report);});return;
    }
    if(step==='analysis'&&preparation?.state().status==='RECOVERY_REQUIRED')preparation.markRecovered();
    if(['analysis','analysis-review'].includes(step)&&['WAITING_INPUT','RECOVERY_REQUIRED'].includes(preparation?.state().status))queueMicrotask(()=>{void continuePreparation().catch(report);});
  },onMessage:status,report});
function editorIdentity(data) {
  return data?.binding ? JSON.stringify(['snapshotId', 'supplyGoodsId', 'shopId', 'listingWorkflowId'].map((key) => data.binding[key])) : '';
}
function editorSkuKeys() {
  return editor ? [...editor.selectedSkuKeys, ...(editor.offerRows?.rows || []).map((row) => row.rowKey)] : [];
}
function fieldSavedByAction(action, field) {
  if (action === 'COPY_CANDIDATE' || action === 'COPY_GENERATE') return field.startsWith('copy.');
  if (action === 'ATTRIBUTES' || action==='ATTRIBUTE_SUGGESTIONS') return field.startsWith('official-');
  if (action === 'PACKAGING') return ['毛重，克', '包装长度，毫米', '包装宽度，毫米', '包装高度，毫米'].includes(field);
  if (action === 'PRICING') return ['价格，CNY', '折扣前价格，CNY', '__skuPrefix', 'skuPrefix', 'currency'].includes(field);
  return false;
}
function editorBindingKey(binding) {
  return JSON.stringify(['snapshotId', 'supplyGoodsId', 'shopId', 'listingWorkflowId', 'draftRevision', 'draftVersion'].map(key => binding[key]));
}
function acceptEditor(data, savedAction = null) {
  const current = currentEditorBinding();
  if (!data || data.contractVersion !== 'extension-listing-editor/v1' || !data.binding
    || !['snapshotId', 'supplyGoodsId', 'shopId', 'listingWorkflowId'].every((key) => data.binding[key] === current[key])
    || !savedAction && (data.binding.draftRevision !== current.draftRevision || data.binding.draftVersion !== current.draftVersion)
    || !savedAction && editorIdentity(editor) === editorIdentity(data)
      && (data.binding.draftRevision < editor.binding.draftRevision || data.binding.draftVersion < editor.binding.draftVersion)
    || !Array.isArray(data.selectedSkuKeys) || data.selectedSkuKeys.length < 1 || data.selectedSkuKeys.length > 100) throw new Error('ERP 草稿详情不完整');
  if (editorIdentity(editor) !== editorIdentity(data)) unsavedListingFields.clear();
  else for (const field of unsavedListingFields) if (fieldSavedByAction(savedAction, field)) unsavedListingFields.delete(field);
  editor = data;
  selectedDraftSkuKeys = new Set(editor.selectedSkuKeys);
  editorLoadKey = editorBindingKey(data.binding);
  editorReadFailureKey = '';
  if (!unsavedListingFields.has('currency')) currency.value = editor.pricing?.items[0]?.currencyCode || 'CNY';
  editorSignature = '';
  render();
}
async function loadEditor(options = {}) {
  if (editorReadTask) {
    if (!options.confirmedBinding) return editorReadTask;
    // A pre-save read may be superseded by the acknowledged revision. Its
    // failure cannot substitute for the readback of the confirmed save.
    try { await editorReadTask; } catch {}
  }
  if (saveBusy && !options.confirmedBinding || !listing()) return;
  const observedBinding = currentEditorBinding();
  const confirmed = options.confirmedBinding;
  if (confirmed && (!['snapshotId', 'supplyGoodsId', 'shopId', 'listingWorkflowId'].every(key => confirmed[key] === observedBinding[key])
    || confirmed.draftRevision < observedBinding.draftRevision || confirmed.draftVersion < observedBinding.draftVersion)) {
    throw new Error('保存回执与当前草稿版本不一致，请重新读取后继续');
  }
  // The bridge queues this read behind its post-save authority refresh. Use the
  // acknowledged revision so a still-rendered pre-save projection cannot force
  // another source-page collection. The returned editor must match fresh authority.
  const initialBinding = confirmed ? { ...confirmed } : observedBinding;
  let attemptedKey = editorBindingKey(initialBinding);
  editorLoadKey = attemptedKey;
  editorLoading = true;
  editorReadTask=(async()=>{try {
    const binding = initialBinding;
    let response;
    try {
      response = await command('EDITOR_READ', { listingWorkflowId: binding.listingWorkflowId, binding });
    } catch (error) {
      if (error?.code !== 'EDITOR_CONTEXT_REFRESH_REQUIRED') throw error;
      const refreshed = await command('REFRESH');
      if (!refreshed?.ok) throw error;
      const current = currentEditorBinding();
      if (!['snapshotId', 'supplyGoodsId', 'shopId', 'listingWorkflowId'].every(key => current[key] === initialBinding[key])) throw error;
      attemptedKey = editorBindingKey(current);
      editorLoadKey = attemptedKey;
      response = await command('EDITOR_READ', { listingWorkflowId: current.listingWorkflowId, binding: current });
    }
    acceptEditor(response.data?.editor);
    editorState.textContent = editor.fieldIssues?.length ? editor.fieldIssues.map((item) => item.message).join(' ')
      : '修改后请分别保存价格与货号、包装参数。';
  } catch (error) {
    // Stop render-driven retries for this exact binding. The explicit refresh button
    // clears this key; a new draft/revision naturally produces a different key.
    editorReadFailureKey = attemptedKey;
    throw error;
  } finally { editorLoading = false; }})();
  try{return await editorReadTask;}finally{editorReadTask=null;}
}
async function saveEditor(action, value, replay = false, beforeDispatch = null) {
  if (saveBusy) return;
  if (!editor) throw new Error('请先读取 ERP 草稿详情');
  if (lastSave && !replay) throw new Error('上次保存结果尚待核对，请先核对原操作');
  const current = currentEditorBinding();
  if (replay) {
    if (!lastSave || !['snapshotId', 'supplyGoodsId', 'shopId', 'listingWorkflowId'].every((key) => lastSave.binding[key] === current[key])) {
      throw new Error('请回到原来源商品和店铺草稿，再核对原保存操作');
    }
  } else if (!currentEditorForPublish()) throw new Error('草稿版本已变化，请重新读取后保存');
  saveBusy = true;
  let refreshAttributeSchema = false;
  let mutationConfirmed = false;
  let readbackWarning = '';
  render();
  try {
    if (!replay) {
      const request={listingWorkflowId:editor.binding.listingWorkflowId,binding:{...editor.binding},action,value,operationKey:'precision-editor:'+crypto.randomUUID()};
      if(beforeDispatch)await beforeDispatch(request);
      lastSave=request;
    }
    const response = action === 'COPY_GENERATE'
      ? await command('EDITOR_COPY_GENERATE', { binding: lastSave.binding, listingWorkflowId: lastSave.listingWorkflowId,
        operationKey: lastSave.operationKey, ...lastSave.value })
      : await command('EDITOR_SAVE', lastSave);
    acceptEditor(response.data?.editor, action);
    mutationConfirmed = true;
    lastSave=null;replaySave.hidden=true;
    if (action === 'ATTRIBUTES'||action==='ATTRIBUTE_SUGGESTIONS'){
      try{await attributes.afterSave();}catch{readbackWarning='属性已保存，官方字段刷新暂未成功，请使用“刷新官方属性”。';}
    }
    if(action==='ATTRIBUTES')attributeSuggestionReviewed=attributeSuggestionContext();
    copyEditor.afterSave(action, response.data);
    if (action === 'CATEGORY') {
      const confirmedBinding = { ...editor.binding };
      try {
        await loadEditor({ confirmedBinding });
      } catch (error) {
        readbackWarning = '类目已保存，但官方属性尚未刷新，请点击“重新读取”后继续。';
        log(error.message || readbackWarning, true);
      }
    }
    editorState.textContent = response.data?.replayed ? '同次保存已核对，草稿未重复写入。'
      : action === 'COPY_GENERATE' ? '已生成待审核俄文，请检查内容后明确审核。'
        : action === 'COPY_CANDIDATE' ? 'ERP 已保存待审核文案，请预览后明确审核。' : action === 'COPY_APPROVE' ? 'ERP 已审核俄文文案。'
        : action === 'SKU_SELECTION' ? 'SKU 已调整，请重新核对价格、属性、文案与图片。'
          : action === 'SKU_DUPLICATE' ? '已复制来源 SKU，请补充独立货号、包装、价格、图片并重新校验。'
            : action === 'SKU_COPY_REMOVE' ? '已移除复制行，来源 SKU 与历史图片仍保留。'
          : action==='ATTRIBUTE_SUGGESTIONS'?'已按来源证据应用选中属性，请补齐未匹配字段。':action === 'VALIDATE' ? 'ERP 已返回上架校验结果。' : action === 'ATTRIBUTES' ? 'ERP 已保存商品属性。' : action === 'PACKAGING' ? 'ERP 已保存包装参数。' : action === 'PRICING' ? 'ERP 已保存价格与货号。' : 'ERP 已保存官方类目。';
    log(editorState.textContent);
    status(readbackWarning || editorState.textContent, readbackWarning ? 'warn' : 'ok');
    lastSave = null; replaySave.hidden = true;
  } catch (error) {
    if (mutationConfirmed || error.outcome === 'NOT_SUBMITTED') {
      lastSave = null; replaySave.hidden = true;
      refreshAttributeSchema = action === 'ATTRIBUTES' && String(error.code || '').toLowerCase() === 'ozon_attribute_schema_mismatch';
    }
    else replaySave.hidden = false;
    throw error;
  } finally {
    saveBusy = false; render();
    if(mutationConfirmed&&replay&&!session.needsRecovery()&&preparation?.state().status==='RECOVERY_REQUIRED'&&preparation.state().shopId===current.shopId){preparation.markRecovered();}
    if(mutationConfirmed&&!(action === 'CATEGORY' && readbackWarning)&&!session.needsRecovery()&&action!=='ATTRIBUTE_SUGGESTIONS')resumeAfterConfirmedStep(action);
    if (refreshAttributeSchema) {
      try { await command('REFRESH'); await loadEditor(); await attributes.load(true); }
      catch (error) { report(error); }
    }
  }
}
function resumeAfterConfirmedStep(action){
 const step=preparation?.state().stepId;
 if(preparation?.state().status!=='WAITING_INPUT'||preparation.isRunning())return;
 if(({CATEGORY:'category',ATTRIBUTE_SUGGESTIONS:'attributes',ATTRIBUTES:'attributes',PACKAGING:'packaging',PRICING:'pricing',COPY_APPROVE:'copy'})[action]!==step)return;
 queueMicrotask(()=>{void continuePreparation().catch(report);});
}
trusted('editor-save-btn', () => {
  if (!currentEditorForPublish()) throw new Error('请先读取当前店铺草稿');
  const items = editorSkuKeys().map((skuKey) => {
    const row = drafts.find((draft) => draft.canonicalSkuKey === skuKey);
    if (!row) throw new Error('所选 SKU 与来源已变化，请重新采集');
    const previous = editor.pricing?.items.find((item) => item.skuKey === skuKey);
    const price = String(row.fields['价格，CNY']).trim();
    const oldPrice = String(row.fields['折扣前价格，CNY']).trim();
    if (!/^(?:0|[1-9]\d*)(?:\.\d+)?$/.test(price) || Number(price) <= 0
      || !/^(?:0|[1-9]\d*)(?:\.\d+)?$/.test(oldPrice) || Number(oldPrice) < Number(price)) {
      throw new Error(`请填写「${row.sourceSpec}」的正数售价，以及不低于售价的折扣前价格`);
    }
    return { skuKey, price, oldPrice,
      offerId: row.offerId, currencyCode: currency.value, vat: previous?.vat || '0' };
  });
  return saveEditor('PRICING', { contractVersion: 'ozon-listing-pricing/v1', items });
});
trusted('editor-packaging-save-btn', () => {
  if (!currentEditorForPublish()) throw new Error('请先读取当前店铺草稿');
  const items = editorSkuKeys().map((skuKey) => {
    const row = drafts.find((draft) => draft.canonicalSkuKey === skuKey);
    if (!row) throw new Error('所选 SKU 与来源已变化，请重新读取');
    const item = { skuKey };
    for (const [name, field] of [['weightG', '毛重，克'], ['lengthMm', '包装长度，毫米'], ['widthMm', '包装宽度，毫米'], ['heightMm', '包装高度，毫米']]) {
      const text = String(row.fields[field] ?? '').trim();
      const measured = Number(text);
      if (!text || !Number.isFinite(measured) || measured <= 0) throw new Error(`请填写「${row.sourceSpec}」的正数包装重量和长、宽、高（克、毫米），未知值请保持为空`);
      item[name] = measured;
    }
    return item;
  });
  return saveEditor('PACKAGING', { items, evidence: ['用户在扩展工作台确认各 SKU 实测包装，重量克、尺寸毫米'] });
});
trusted('editor-replay-btn', () => lastSave ? saveEditor(lastSave.action, lastSave.value, true) : undefined);
trusted('precision-sku-selection', async () => {
  if (!currentEditorForPublish()) throw new Error('请先读取当前店铺草稿');
  if (unsavedListingFields.size || lastSave) throw new Error('有编辑尚未保存或核对，请处理后再调整 SKU');
  if (projection.skus.length < 2) { status('来源商品只有一个 SKU，无需调整'); return; }
  const expectedBinding = JSON.stringify(currentEditorBinding());
  const previous = [...editor.selectedSkuKeys];
  const selected = await picker.selectSkuRowsByUI(Workflow.toDonorData(projection), { selectedRowIds: previous });
  if (!selected) return;
  if (expectedBinding !== JSON.stringify(currentEditorBinding())) throw new Error('草稿已变化，请重新选择 SKU');
  const keys = selected.sku_matrix.map(row => row.row_id);
  if (JSON.stringify([...keys].sort()) === JSON.stringify([...previous].sort())) { status('SKU 选择未变化'); return; }
  const token = editorConfirmationToken();
  if (!await workbenchConfirmation.request({ message: `将草稿调整为 ${keys.length} 个 SKU。`, detail: '价格、属性、文案和图片需重新核对，旧发布确认将失效。', token, getToken: editorConfirmationToken })) return;
  await saveEditor('SKU_SELECTION', { selectedSkuKeys: keys });
  selectedDraftSkuKeys = new Set(editor.selectedSkuKeys);
  byok.invalidate();
  invalidatePublishPreview('SKU 已调整，请重新核对商品信息后预览上传。');
  render();
});

function compilePrompt() {
  if (!userPromptEdited && !visualJson.value) {
    visualJson.value = JSON.stringify({ composition: '', background: '', lighting: '', style: '' }, null, 2);
  }
}
function promptLockState() {
  const draft = listing();
  if (!draft) return null;
  const locked = promptPlanLocks.get(draft.id);
  if (locked) return locked;
  if (projection.billing.listingWorkflowId === draft.id && projection.billing.quote) {
    return { status: 'existing' };
  }
  return null;
}
function renderPromptState() {
  const locked = promptLockState();
  promptText.readOnly = negativeText.readOnly = visualJson.readOnly = Boolean(locked);
  const promptCount = Array.from(promptText.value.trim()).length;
  const negativeCount = Array.from(negativeText.value.trim()).length;
  if (locked?.status === 'unknown') {
    promptHint.textContent = '计划提交结果待核对，保留本次方向；请读取 ERP 状态，勿重复创建。';
  } else if (locked?.status === 'submitting') {
    promptHint.textContent = '正在提交本次创作方向，请等待 ERP 响应。';
  } else if (locked?.status === 'existing') {
    promptHint.textContent = '当前草稿已有冻结计划；此处本地草稿不会修改该计划。新方向需使用新的草稿。';
  } else if (locked) {
    promptHint.textContent = '本次套图方向已冻结，ERP 刷新会保留编辑内容。新方向需使用新的草稿。';
  } else {
    promptHint.textContent = `${promptCount}/300 字符；应用于所有套图槽。留空使用 ERP 规则，准备后冻结。`;
  }
  negativeHint.textContent = `${negativeCount}/150 字符；超出上限需手动缩短，不会截断。`;
}
function currentQuoteWitness() {
  const quote = currentMediaContext().billing?.quote;
  if (!quote || !/^[a-f0-9]{64}$/u.test(quote.previewHash || '')) throw new Error('套图报价缺少可核验记录，请重新读取后再确认');
  return { previewHash: quote.previewHash, currency: quote.currency, itemCount: quote.itemCount, maxCostMinor: quote.maximumCostMinor };
}
function currentMediaContext() {
  const draft = listing();
  const billing = draft && projection.billing.state === 'ready' && projection.billing.listingWorkflowId === draft.id
    ? projection.billing : null;
  const history = draft && projection.history.state === 'ready' && projection.history.listingWorkflowId === draft.id
    && projection.history.context?.shopId === draft.shopId
    && projection.history.context.revision === draft.revision
    && projection.history.context.draftVersion === draft.draftVersion ? projection.history : null;
  return { draft, billing, history, billingState: projection.billing.state };
}
const imageProcessContext = createImageProcessContext();
function currentImageProcessContext(context = currentMediaContext()) {
  const draft = context.draft;
  const base = draft ? JSON.stringify([projection.source.platform, projection.source.sourceProductId,
    projection.handoff?.snapshotId, draft.shopId, draft.id, draft.revision, draft.draftVersion]) : '';
  return imageProcessContext.read(base, context, projection.billing.state, projection.history.state);
}
function currentImageProcessKey() { return currentImageProcessContext().key; }
function openImageProcess() {
  const key = currentImageProcessKey();
  if (key) imageProcessAutoShown = key;
  imageWorkspace.open(selectedSkuKey, { tab: 'results', all: true, process: true });
}
const imageProcessPoller = createImageProcessPoller({
  getContext: () => currentImageProcessContext(),
  read: () => refreshMediaState(),
  onError(error) { imageProcessReadWarning = `只读刷新暂未完成：${error.message || String(error)}；可点击读取最新状态。`; renderMedia(); },
  onExhausted() { imageProcessReadWarning = '本次自动读取已到上限；任务仍在 ERP 继续，可点击读取最新状态。'; renderMedia(); },
});
function suiteSlotForItem(billing, item) {
  return billing?.suite?.slots.find((slot) => slot.media?.workflowId === item.id
    || slot.slotKey === item.contextSlotKey);
}
function suiteCandidateCanReview(slot, item, output) {
  return slot?.status === 'SUCCEEDED' && slot.media?.canReview === true
    && slot.media.workflowId === item.id && slot.media.outputAssetId === output.id
    && slot.media.reviewStatus === 'PENDING' && item.reviewStatus === 'PENDING'
    && item.status === 'SUCCEEDED' && !item.application;
}
function assignableSuiteSlots(context = currentMediaContext()) {
  if (!context.history || !['SUCCEEDED', 'PARTIAL_FAILURE'].includes(context.billing?.suite?.status)) return [];
  return context.billing.suite.slots.filter((slot) => {
    if (slot.status !== 'SUCCEEDED' || slot.media?.canApply !== true || slot.media.reviewStatus !== 'APPROVED') return false;
    const item = context.history.items.find((candidate) => candidate.id === slot.media.workflowId);
    return item?.status === 'SUCCEEDED' && item.reviewStatus === 'APPROVED' && !item.application
      && item.selectedOutputAssetId === slot.media.outputAssetId
      && item.outputs.some((output) => output.id === slot.media.outputAssetId);
  });
}
async function runMediaMutation(execute) {
  if (mediaMutationBusy || projection.busy) return;
  mediaMutationBusy = true;
  renderMedia();
  try { await execute(); }
  finally { mediaMutationBusy = false; render(); }
}
async function reviewCandidate(workflowId, outputId, decision) {
  const { draft, billing, history } = currentMediaContext();
  const item = history?.items.find((candidate) => candidate.id === workflowId);
  const output = item?.outputs.find((candidate) => candidate.id === outputId);
  if (!draft || !item || !output || item.status !== 'SUCCEEDED'
    || item.reviewStatus !== 'PENDING' || item.application
    || (!billing && item.operation !== 'IMAGE_TRANSLATE')) throw new Error('候选或草稿已变化，请重新读取状态');
  const slot = suiteSlotForItem(billing, item);
  if (slot) {
    if (!suiteCandidateCanReview(slot, item, output)) throw new Error('当前套图槽不允许审核，请重新读取状态');
    await command('EXECUTE_HOSTED_SUITE', { listingWorkflowId: draft.id, action: 'REVIEW_SLOT',
      slotKey: slot.slotKey, decision, costConfirmed: false });
  } else {
    await command('PREPARE_MEDIA_MUTATION', { listingWorkflowId: draft.id, mediaWorkflowId: item.id,
      outputAssetId: output.id, expectedRevision: item.revision,
      action: decision === 'APPROVE' ? 'REVIEW_APPROVE' : 'REVIEW_REJECT' });
  }
  await refreshConfirmedMedia(decision === 'APPROVE' ? '图片审核通过，尚未应用到草稿' : '图片已驳回');
}
function renderEditor() {
  const visibleSkus = draftSkuChoices();
  const signature = JSON.stringify([projection.source.sourceProductId, visibleSkus, editor?.pricing, editor?.packaging, editor?.offerRows, editorIdentity(editor), attributes.signature()]);
  if (signature !== editorSignature) {
    editorSignature = signature;
    const previousRows = new Map(drafts.map((row) => [row.canonicalSkuKey, row]));
    const preserveLocal = Boolean(editorRenderOwner && editorRenderOwner === editorIdentity(editor));
    editorRenderOwner = editorIdentity(editor);
    drafts = visibleSkus.map((sku, index) => {
      const copy = editor?.offerRows?.rows.find((item) => item.rowKey === sku.key);
      const saved = editor?.pricing?.items.find((item) => item.skuKey === sku.key) || copy?.pricing;
      const measured = editor?.packaging?.find((item) => item.skuKey === sku.key) || copy?.packaging;
      const previous = preserveLocal ? previousRows.get(sku.key) : null;
      const fields = { '价格，CNY': saved?.price || '', '毛重，克': measured?.weightG ?? '',
        '包装宽度，毫米': measured?.widthMm ?? '', '包装高度，毫米': measured?.heightMm ?? '',
        '包装长度，毫米': measured?.lengthMm ?? '', '折扣前价格，CNY': saved?.oldPrice || '', ...attributes.fieldValues(sku.key) };
      if (previous) for (const field of Object.keys(fields)) {
        if (unsavedListingFields.has(field) && Object.prototype.hasOwnProperty.call(previous.fields, field)) fields[field] = previous.fields[field];
      }
      const offerId = previous && (unsavedListingFields.has('skuPrefix') || unsavedListingFields.has('__skuPrefix'))
        ? previous.offerId : copy?.offerId || saved?.offerId || sku.sourceSkuId || sku.key;
      return {
      rowIndex: index + 1, skuCode: sku.sourceSkuId || sku.key, offerId,
      canonicalSkuKey: sku.key,
      sourceSkuKey: copy?.sourceSkuKey, isCopiedSku: Boolean(copy),
      title: projection.source.title, sourceSpec: sku.label,
      sourceImageUrl: sku.imageUrl, imageCrossOrigin: sku.imageCrossOrigin, media: { mainImage: sku.imageUrl },
      fields,
    }; });
    renderProductEditor({ container: element('product-editor'), drafts, templateMeta: attributes.templateMeta(), onOpenLongText: (value) => { try { attributes.openText(value); } catch (error) { report(error); } }, onFieldChange: (change) => {
      try {
        if (attributes.handleChange(change)) {
          for (const row of drafts) {
            const fields = attributes.fieldValues(row.canonicalSkuKey);
            Object.assign(row.fields, fields);
          }
          document.querySelectorAll('#product-editor input[data-field-key]').forEach((input) => {
            if (input.dataset.fieldKey.startsWith('official-')) {
              const row = drafts.find((item) => item.rowIndex === Number(input.dataset.rowIndex));
              if (row) input.value = row.fields[input.dataset.fieldKey];
            }
          });
          return;
        }
      } catch (error) { report(error); return; }
      if (change.scope === 'duplicateSku') {
        const source = drafts.find((row) => row.rowIndex === change.rowIndex);
        if (!currentEditorForPublish() || projection.busy || saveBusy || lastSave) { status('请等待当前操作完成并读取草稿后复制。', 'warn'); return; }
        if (unsavedListingFields.size) { status('请先保存当前表格编辑，再复制该 SKU。', 'warn'); return; }
        if (!source) return;
        if (source.isCopiedSku) {
          const token = editorConfirmationToken();
          void workbenchConfirmation.request({ message: '移除当前复制行？', detail: '来源 SKU、图片资产和历史记录会保留。', token, getToken: editorConfirmationToken })
            .then(confirmed => confirmed && saveEditor('SKU_COPY_REMOVE', { rowKey: source.canonicalSkuKey })).catch(report);
          return;
        }
        void saveEditor('SKU_DUPLICATE', { sourceSkuKey: source.canonicalSkuKey }).catch(report);
        return;
      }
      markListingEdited(change.fieldKey || change.scope);
      if (change.scope === 'allRows') {
        drafts.forEach((row) => {
          row.fields[change.fieldKey] = change.value;
          if (change.fieldKey === '__skuPrefix') row.offerId = `${String(change.value).trim()}-${row.rowIndex}`;
        });
        document.querySelectorAll('#product-editor input[data-field-key]').forEach((input) => {
          if (input.dataset.fieldKey === change.fieldKey) input.value = String(change.value);
        });
        status('已同步当前表格；点击保存价格与货号提交到 ERP');
        return;
      }
      if (change.scope === 'skuUpload' || change.scope === 'allSkuUpload') {
        drafts.forEach((row) => { if (change.scope === 'allSkuUpload' || row.rowIndex === change.rowIndex) row.uploadEnabled = change.value !== false; });
        return;
      }
      const draft = drafts.find((row) => row.rowIndex === change.rowIndex);
      if (draft && change.scope === 'skuPrefix') {
        draft.offerId = `${String(change.value).trim()}-${draft.rowIndex}`;
        draft.fields[change.fieldKey] = change.value;
      } else if (draft) draft.fields[change.fieldKey] = change.value;
    } });
    document.querySelectorAll('#product-editor .editor-row-copy-btn').forEach((button) => {
      const row = drafts[Number(button.dataset.rowIndex) - 1];
      button.disabled = !currentEditorForPublish() || projection.busy || saveBusy || Boolean(lastSave);
      button.textContent = row?.isCopiedSku ? '移除副本' : '复制';
      button.title = row?.isCopiedSku ? '只移除当前复制行，保留原始来源 SKU。' : '复制当前来源 SKU，服务端会生成独立货号。';
    });
    if (listing()) document.querySelectorAll('#product-editor input[type="checkbox"]').forEach((checkbox) => { checkbox.disabled = true; });
    renderCurrencyLabels();
  }
}
function draftSkuChoices() {
  const draft = listing();
  if (!draft) return projection.skus;
  const data = currentEditorForPublish();
  const previousSameDraft = editor?.binding.listingWorkflowId === draft.id && editor.binding.shopId === draft.shopId
    && editor.binding.snapshotId === projection.handoff?.snapshotId && editor.binding.supplyGoodsId === projection.handoff?.supplyGoodsId ? editor : null;
  const selected = data || previousSameDraft ? (data || previousSameDraft).selectedSkuKeys
    : selectedDraftShopId === draft.shopId && selectedDraftSkuKeys ? [...selectedDraftSkuKeys] : [];
  const byKey = new Map(projection.skus.map((sku) => [sku.key, sku]));
  const rows = selected.map((key) => {
    const exact = byKey.get(key);
    if (exact) return exact;
    const resolved = Workflow.resolveProjectionSkuForDraftKey(projection.skus, key);
    return resolved ? { ...resolved, key } : null;
  }).filter(Boolean);
  for (const copy of (data || previousSameDraft)?.offerRows?.rows || []) {
    const source = byKey.get(copy.sourceSkuKey);
    if (source) rows.push({ ...source, key: copy.rowKey, sourceSkuKey: copy.sourceSkuKey, label: `${source.label} · 复制行` });
  }
  return rows;
}
function eligibleReferenceMedia(skus = draftSkuChoices()) {
  const keys = new Set(skus.map((sku) => sku.key));
  return projection.media.map((item) => ({ ...item, skuKeys: [...item.skuKeys,
    ...(editor?.offerRows?.rows || []).filter(row => item.skuKeys.includes(row.sourceSkuKey)).map(row => row.rowKey)] }))
    .filter((item) => !item.skuKeys.length || item.skuKeys.some((key) => keys.has(key)));
}
function visibleWorkspaceMedia(media) {
  const workspaceState = imageWorkspace.state();
  return workspaceState.open && !workspaceState.all
    ? media.filter(item => !item.skuKeys.length || item.skuKeys.includes(selectedSkuKey)) : media;
}
function renderMedia() {
  const skus = draftSkuChoices();
  if (!skus.some((sku) => sku.key === selectedSkuKey)) selectedSkuKey = skus[0]?.key || '';
  const media = eligibleReferenceMedia(skus);
  const workspaceState = imageWorkspace.state();
  const visibleMedia = visibleWorkspaceMedia(media);
  const eligible = new Set(media.map((item) => item.key));
  for (const key of referenceKeys) if (!eligible.has(key)) referenceKeys.delete(key);
  for (const key of translationKeys) if (!eligible.has(key)) translationKeys.delete(key);
  const translationTarget = listing() ? `${projection.handoff?.snapshotId}:${listing().shopId}:${listing().id}` : '';
  if (['translate', 'ai-main-translate'].includes(imageMode) && translationTarget && translationTarget !== translationSelectionContext) {
    translationSelectionContext = translationTarget;
    translationKeys.clear(); media.slice(0, 5).forEach(item => translationKeys.add(item.key));
  }
  if (!referenceSelectionInitialized && media.length) {
    media.slice(0, 4).forEach((item) => referenceKeys.add(item.key));
    referenceSelectionInitialized = true;
  }
  const signature = JSON.stringify([projection.source.sourceProductId, listing()?.id, selectedSkuKey, workspaceState.all, imageMode, visibleMedia]);
  if (signature !== mediaSignature) {
    mediaSignature = signature;
    library.replaceChildren();
    visibleMedia.forEach((item) => {
      const tile = make('div', `precision-source-tile${referenceKeys.has(item.key) ? ' is-selected' : ''}`);
      tile.dataset.referenceKey = item.key;
      const image = make('img'); image.decoding = 'async';
      if (item.displayUrl) image.crossOrigin = 'anonymous';
      image.src = item.displayUrl || item.url;
      image.alt = roleLabel(item.role);
      image.referrerPolicy = 'no-referrer';
      const label = make('small', '', roleLabel(item.role));
      image.addEventListener('error', () => { tile.classList.add('is-broken'); label.textContent = '预览加载失败'; });
      const check = make('input');
      check.type = 'checkbox';
      check.checked = referenceKeys.has(item.key);
      check.setAttribute('aria-label', `选择${roleLabel(item.role)}`);
      check.addEventListener('change', () => {
        const selectedKeys = ['translate', 'ai-main-translate'].includes(imageMode) ? translationKeys : referenceKeys;
        if (check.disabled || (!['translate', 'ai-main-translate'].includes(imageMode) && promptLockState()) || planSubmissionBusy) {
          check.checked = selectedKeys.has(item.key);
          return;
        }
        if (check.checked && selectedKeys.size >= 5) {
          check.checked = false; status(imageMode === 'translate' ? '每次最多选择 5 张翻译图片' : '最多选择 5 张参考图', 'warn'); return;
        }
        if (check.checked) selectedKeys.add(item.key); else selectedKeys.delete(item.key);
        tile.classList.toggle('is-selected', check.checked);
        renderSelectionCount();
        if (imageMode !== 'translate') compilePrompt();
        renderImageMode();
      });
      const open = make('button', 'ghost preview-button', '预览');
      open.addEventListener('click', () => preview.open({ id: item.key }));
      tile.append(check, image, label, open);
      library.append(tile);
    });
  }
  library.querySelectorAll('input[type="checkbox"]').forEach((check) => {
    const keys = ['translate', 'ai-main-translate'].includes(imageMode) ? translationKeys : referenceKeys;
    check.checked = keys.has(check.closest('.precision-source-tile').dataset.referenceKey);
    check.closest('.precision-source-tile').classList.toggle('is-selected', check.checked);
    check.disabled = (!['translate', 'ai-main-translate'].includes(imageMode) && Boolean(promptLockState())) || planSubmissionBusy || projection.busy || translation.state().busy;
  });
  renderSelectionCount();
  const context = currentMediaContext();
  const displayContext = currentImageProcessContext(context).presentation;
  const billing = displayContext.billing;
  const mediaBusy = projection.busy || mediaMutationBusy;
  suiteState.textContent = describeSuite(billing, displayContext.history);
  element('precision-assign').disabled = mediaBusy || !assignableSuiteSlots(context).length;
  const visibleHistory = (displayContext.history?.items || []).filter(item => workspaceState.all || !item.contextSkuKey || item.contextSkuKey === selectedSkuKey);
  const processView = buildImageProcess(displayContext);
  imageProcess.dataset.suiteStatus = processView.status;
  imageProcessStatus.textContent = processView.message;
  imageProcessProgress.max = processView.total || 1; imageProcessProgress.value = processView.completed;
  imageProcessProgress.hidden = !processView.total;
  imageProcessSlots.replaceChildren(...processView.slots.map(slot => {
    const row = make('div', `precision-image-process-slot is-${slot.status.toLowerCase()}`); row.dataset.processSlot = slot.slotKey;
    row.append(make('strong', '', slot.label), make('span', '', slot.text)); return row;
  }));
  imageProcessHint.textContent = imageProcessReadWarning || '根据 ERP 当前任务更新。关闭此窗口不会取消任务；图片仍需预览、审核并应用。';
  imageWorkspace.render(buildSkuImageRows({ skus, media, history: displayContext.history, billing, title: projection.source.title }), selectedSkuKey);
  const nextCandidateSignature = JSON.stringify([context.draft?.id, selectedSkuKey, workspaceState.all, visibleHistory, billing?.suite?.slots]);
  if (candidateSignature !== nextCandidateSignature) {
  candidateSignature = nextCandidateSignature;
  const existingCandidates = new Map([...candidates.querySelectorAll('.precision-candidate')].map(card => [`${card.dataset.candidateWorkflow}:${card.dataset.candidateOutput}`, card]));
  const nextCandidates = [], oldCandidates = [];
  const currentOutputIds = new Set(processView.candidates.map(output => output.id));
  const currentTaskIds = new Set(partitionImageTasks({ items: visibleHistory }, billing).current.map(item => item.id));
  const historyOpen = candidates.querySelector('.precision-image-result-history')?.open === true;
  for (const item of visibleHistory) {
    const slot = suiteSlotForItem(billing, item);
    for (const output of item.outputs) {
      const card = existingCandidates.get(`${item.id}:${output.id}`) || make('article', 'precision-candidate');
      card.dataset.candidateWorkflow = item.id;
      card.dataset.candidateOutput = output.id;
      let image = card.querySelector('img');
      if (!image) {
        image = make('img'); image.crossOrigin = 'anonymous'; image.src = output.url; image.alt = '候选图'; image.referrerPolicy = 'no-referrer'; image.decoding = 'async';
        image.addEventListener('click', () => preview.open({ id: `candidate:${output.id}` }));
      } else if (image.getAttribute('src') !== output.url) image.src = output.url;
      const reviewLabel = item.reviewStatus === 'APPROVED' && item.selectedOutputAssetId !== output.id
        ? '历史候选 · 未选用' : reviewStatusLabel(item.reviewStatus);
      card.replaceChildren(image, make('p', '', reviewLabel));
      const canReview = slot ? suiteCandidateCanReview(slot, item, output)
        : item.status === 'SUCCEEDED' && item.reviewStatus === 'PENDING' && !item.application
          && (Boolean(billing) || item.operation === 'IMAGE_TRANSLATE');
      if (canReview) {
        for (const [decision, label] of [['APPROVE', '通过'], ['REJECT', '驳回']]) {
          const button = make('button', 'ghost', label);
          if (slot) button.dataset.suiteSlotKey = slot.slotKey;
          button.dataset.reviewDecision = decision;
          button.disabled = mediaBusy;
          button.addEventListener('click', (event) => {
            if (!SS_ERP_TRUST_GATE.ok(event, event.currentTarget || event.target) || button.disabled) return;
            void runMediaMutation(() => reviewCandidate(item.id, output.id, decision)).catch(report);
          });
          card.append(button);
        }
      }
      if (item.selectedOutputAssetId === output.id && item.application) {
        card.append(make('p', '', item.application.state === 'APPLIED' ? '已应用到草稿' : '已撤回应用'));
      }
      const current = billing?.suite ? currentOutputIds.has(output.id) : currentTaskIds.has(item.id);
      (current ? nextCandidates : oldCandidates).push(card);
    }
  }
  candidates.replaceChildren(...nextCandidates);
  if (!nextCandidates.length) candidates.append(make('p', 'precision-candidates-empty', '当前 SKU 还没有图片结果。处理完成后可在这里预览、审核。'));
  if (oldCandidates.length) {
    const history = make('details', 'precision-image-result-history'); history.open = historyOpen;
    const gallery = make('div', 'precision-image-history-gallery'); gallery.append(...oldCandidates);
    history.append(make('summary', '', `${oldCandidates.length} 张历史候选 · 展开查看`), gallery); candidates.append(history);
  }
  }
  candidates.querySelectorAll('button').forEach(button => { button.disabled = mediaBusy || !context.history; });
  compilePrompt();
  renderPromptState();
  renderImageMode();
  byok.render();
}
function renderSelectionCount() {
  const keys = ['translate', 'ai-main-translate'].includes(imageMode) ? translationKeys : referenceKeys;
  mediaSelectionCount.textContent = `整个草稿已勾选 ${keys.size}/5 张${imageMode === 'translate' ? '翻译图片' : '参考图'}`;
}
function renderSourceDiagnostics() {
  if (element('process-modal').hidden || sourceDiagnosticsProjection === projection) return;
  element('source-output').textContent = JSON.stringify(Workflow.toDonorData(projection), null, 2);
  sourceDiagnosticsProjection = projection;
  globalThis.__SSERP_PROJECTION__ = projection;
}
// 直连面板的持有者：必须在渲染函数**外面**，否则每次 render 都是新对象，
// 面板照样被重建（这个坑我刚踩过：holder 写在 renderEditor 里，等于没修）。
function render() {
  let confirmationToken = '';
  try { confirmationToken = editorConfirmationToken(); } catch {}
  workbenchConfirmation.sync(confirmationToken);
  band.firstChild.textContent = projection.source.title || '正在读取商品';
  band.lastChild.textContent = `${projection.source.platform} · ${projection.skus.length} SKU · ${projection.media.length} 张图`;
  const select = element('erp-shop-select');
  const nextShopSignature = JSON.stringify(projection.shops.map(shop => [shop.id, shop.name]));
  if (shopSelectSignature !== nextShopSignature) {
    shopSelectSignature = nextShopSignature;
    select.replaceChildren(...projection.shops.map((shop) => { const option = make('option', '', shop.name); option.value = shop.id; return option; }));
  }
  if (!projection.shops.some((shop) => shop.id === selectedShopId) && !session.hasPinnedDraft()) selectedShopId = projection.shops[0]?.id || '';
  select.value = selectedShopId;
  element('store-switch-btn').textContent = projection.shops.find((shop) => shop.id === selectedShopId)?.name || '选择店铺';
  listing();
  element('start-btn').disabled = projection.busy || session.isActive() || session.needsRecovery() || !sourceReady;
  preparationRecover.disabled=!session.needsRecovery()||session.isActive()||projection.busy||saveBusy;
  renderProcessAction();
  if(preparation?.isRunning())element('start-btn').disabled=true;
  element('start-btn').textContent = session.isActive() || preparation?.isRunning() ? '处理中…' : listing() ? '继续处理' : '开始执行';
  element('confirm-export-btn').disabled = projection.busy || publishBusy || mediaMutationBusy || saveBusy || !listing();
  element('confirm-export-btn').title = '在当前工作台核对 ERP 上传预览与回执';
  element('image-card').hidden = !projection.skus.length;
  element('erp-connection-status').textContent = projection.busy ? projection.busyMessage || '正在读取商品与草稿状态…'
    : projection.shops.length ? 'ERP 已连接' : '尚无授权店铺';
  if (projection.error) status(projection.error, 'err');
  renderEditor(); renderMedia();
  sourceVideo.refresh();
  renderPublish();
  renderSourceDiagnostics();
  element('process-source-summary').replaceChildren(make('div', '', `${projection.skus.length} 个 SKU · ${projection.media.length} 张素材`));
  const draft = listing();
  const binding = draft && projection.handoff ? editorBindingKey(currentEditorBinding()) : '';
  if (binding && binding !== mediaStateBinding && !projection.busy) {
    mediaStateBinding = binding;
    void refreshMediaState().catch(report);
  }
  save.disabled = packagingSave.disabled = !currentEditorForPublish() || projection.busy || saveBusy || Boolean(lastSave);
  skuSelection.disabled = !currentEditorForPublish() || projection.busy || saveBusy || Boolean(lastSave) || unsavedListingFields.size > 0;
  replaySave.disabled = projection.busy || saveBusy;
  attributes.renderState();
  attributeSuggestions.sync();
  suggestionsOpen.disabled=!currentEditorForPublish()?.category||projection.busy||saveBusy||Boolean(lastSave)||[...unsavedListingFields].some(key=>key.startsWith('official-'));
  copyEditor.sync();
  preparationAnalysis?.sync();
  visionTool.sync();
  pricingTool.sync();
  categoryPicker.syncBinding();
  validate.disabled = !currentEditorForPublish() || !attributes.currentSchemaRevision() || projection.busy || saveBusy || Boolean(lastSave);
  copyOpen.disabled = !listing() || projection.busy || saveBusy;
  const validationEditor = currentEditorForPublish();
  validationState.textContent = validationEditor?.blockers?.length ? validationEditor.blockers.map((item) => item.message).join(' ')
    : serverPublishReady() ? 'ERP 校验已通过，所有信息为当前状态，可上架。' : '完成文案、图片与必填信息后，校验上架信息。';
  if (currentEditorForPublish()?.category && !editorLoading && !saveBusy && !projection.busy) void attributes.load().catch(report);
  if (binding && binding !== editorLoadKey && binding !== editorReadFailureKey
    && !projection.busy && !session.isActive() && !editorLoading && !editorRefreshBusy && !saveBusy) {
    editorLoadKey = binding;
    void loadEditor().catch(report);
  }
  const registrationContext = JSON.stringify([projection.source.sourceProductId, projection.shops.map(shop => shop.id)]);
  if (projection.shops.length && registrationContext !== byokRegistrationContext && !byok.state().registered) {
    byokRegistrationContext = registrationContext;
    void byok.initialize();
  }
  imageProcessPoller.sync();
  const processKey = currentImageProcessKey();
  if (!imageProcessStartPending && processKey && processKey !== imageProcessAutoShown
    && ['QUEUED', 'RUNNING', 'CANCEL_REQUESTED'].includes(currentMediaContext().billing?.suite?.status)) {
    imageProcessAutoShown = processKey;
    queueMicrotask(() => { if (currentImageProcessKey() === processKey && !imageProcessStartPending) openImageProcess(); });
  }
}

let mediaReadback = null;
async function refreshMediaState() {
  const draft = listing();
  if (!draft) return;
  const identity = `${draft.id}:${draft.revision}:${draft.draftVersion}`;
  if (mediaReadback?.identity === identity) return mediaReadback.promise;
  const promise = (async () => {
    let billingError;
    try { await command('LOAD_BILLING', { listingWorkflowId: draft.id }); }
    catch (error) { billingError = error; }
    if (listing()?.id !== draft.id) return;
    await command('LOAD_MEDIA_HISTORY', { listingWorkflowId: draft.id });
    if (billingError) throw billingError;
  })();
  mediaReadback = { identity, promise };
  try { await promise; } finally { if (mediaReadback?.promise === promise) mediaReadback = null; }
}
async function refreshConfirmedMedia(message) {
  status(message, 'ok'); log(message);
  const draftId = listing()?.id;
  try { await refreshMediaState(); if (listing()?.id === draftId) status(message, 'ok'); }
  catch (error) {
    if (listing()?.id === draftId) {
      status(`${message}；状态刷新暂未完成，请读取最新状态`, 'warn');
      log(`操作回执已确认；只读刷新：${error.message || String(error)}`);
    }
  }
}

async function ensureCurrentDraft(){
  if(session.needsRecovery())throw Object.assign(Error('上次采集或建草稿结果尚待核对，请点击“核对建草稿结果”。'),{outcome:'UNKNOWN_OUTCOME'});
  if (listing()) { await loadEditor(); return listing(); }
  log('读取来源商品并选择 SKU');
  const selectedShopAtStart = selectedShopId;
  let draft;
  try{draft = await session.start({ shopId: selectedShopAtStart, selectSkus: async (raw) => {
    const selected = new Set(drafts.filter((row) => row.uploadEnabled !== false).map((row) => row.canonicalSkuKey));
    const result = await picker.selectSkuRowsByUI({ ...raw, sku_matrix: raw.sku_matrix.filter((row) => selected.has(row.row_id)) });
    if(selectedShopId!==selectedShopAtStart)throw Error('选择 SKU 期间店铺已切换，请重新开始当前店铺。');
    if (result) {
      selectedDraftSkuKeys = new Set(result.sku_matrix.map((row) => row.row_id));
      selectedDraftShopId = selectedShopAtStart;
    }
    if (pickerState.skuPickerAuto.timerId) { clearInterval(pickerState.skuPickerAuto.timerId); pickerState.skuPickerAuto.timerId = 0; }
    return result;
  } });}finally{render();}
  if(selectedShopId!==selectedShopAtStart)throw Error('草稿请求已在原店铺完成，请切回原店铺检查后继续。');
  if (draft) { log('ERP 草稿已创建，继续在当前工作台处理图片'); status('草稿已就绪，选择图片处理方式'); }
  render();
  return draft;
}
const preparationBar=make('div','precision-preparation-bar'),preparationState=make('span','','商品准备：采集与 SKU → 类目 → AI 筛图与分析 → 属性/俄文候选 → 图片审核。');preparationState.id='precision-preparation-state';
const preparationContinue=make('button','ghost','继续处理'),preparationStop=make('button','ghost','停止后续步骤'),prepareShops=make('button','ghost','多店连续准备');
const preparationRecover=make('button','ghost','核对建草稿结果');preparationRecover.id='precision-preparation-recover';preparationRecover.disabled=true;
preparationContinue.id='precision-preparation-continue';preparationStop.id='precision-preparation-stop';prepareShops.id='precision-preparation-shops';
const analysisOpen=make('button','ghost','商品 AI 分析');analysisOpen.id='precision-preparation-analysis-open';
analysisOpen.addEventListener('click',event=>{if(SS_ERP_TRUST_GATE.ok(event, event.currentTarget || event.target) &&!analysisOpen.disabled)void openProductAnalysis().catch(report);});
preparationBar.append(preparationState,analysisOpen,preparationContinue,preparationRecover,preparationStop,prepareShops);fieldsSection.before(preparationBar);
const processStages=make('div','precision-preparation-process');processStages.id='precision-preparation-process';element('ai-output').before(processStages);
function renderProcessAction(){
 const state=preparation?.state(),button=element('precision-process-continue');
 if(!button)return;
 button.disabled=projection.busy||saveBusy||session.isActive()||preparation?.isRunning()||state?.status==='RECOVERY_REQUIRED';
 button.textContent=state?.stepId==='category'?'确认官方类目并继续':'继续当前步骤';
 element('precision-process-next-step').textContent=state?.status==='RECOVERY_REQUIRED'?'请先核对原请求结果。'
  :state?.stepId==='category'?'打开类目窗口，确认保存后会自动继续。':'查看并完成当前待办，已保存内容会保留。';
}
preparation=globalThis.SS_ERP_PRECISION_PREPARATION_FLOW.create({
 getSource:()=>JSON.stringify([projection.source.platform,projection.source.sourceProductId,projection.handoff?.snapshotId]),getCurrentShop:()=>selectedShopId,
 selectShop:async shopId=>{if(!projection.shops.some(shop=>shop.id===shopId))throw Error('店铺授权已变化');selectedShopId=shopId;render();await ensureCurrentDraft();},
 onState:value=>{preparationState.textContent=`${projection.shops.find(shop=>shop.id===value.shopId)?.name||'当前商品'}：${value.message}`;preparationContinue.disabled=value.status==='RUNNING'||value.status==='RECOVERY_REQUIRED';preparationStop.disabled=value.status!=='RUNNING'&&value.status!=='WAITING_INPUT';
   renderPreparationProcess(processStages,value);element('process-title').textContent=value.message;
   element('process-detail').textContent='按当前处理阶段展示。图片筛选、商品观察和文案由本次分析生成，请检查后确认。';
   element('process-status-badge').textContent=({RUNNING:'处理中',COMPLETE:'已完成',WAITING_INPUT:'等待确认',RECOVERY_REQUIRED:'核对原请求',STOPPED:'已停止',CONTEXT_CHANGED:'上下文已变化'})[value.status]||'待开始';
   element('process-status-badge').className='process-console-badge '+(value.status==='RUNNING'?'is-running':['WAITING_INPUT','RECOVERY_REQUIRED'].includes(value.status)?'is-paused':'is-idle');
   renderProcessAction();},
 steps:[
  {id:'draft',label:'读取当前草稿',run:async()=>{await loadEditor();if(!currentEditorForPublish())return{completed:false,message:'请读取当前草稿后继续'};if(lastSave)throw Object.assign(Error('先核对原保存请求'),{outcome:'UNKNOWN_OUTCOME'});return{completed:true};}},
  {id:'category',label:'确认官方类目',run:async()=>{if(currentEditorForPublish()?.category)return{completed:true};await categoryPicker.open();return{completed:false,message:'在当前窗口选择官方类目，保存后继续处理'};}},
  {id:'analysis',label:'AI 筛图、商品视觉与候选生成',isCurrent:()=>preparationAnalysis.current(),run:async()=>{
    if(preparationAnalysis.state().current&&preparationAnalysis.state().manuallyContinued)return{completed:true,skipped:true,message:'自动 AI 分析已跳过，保留原请求与已完成结果，继续手工填写'};
    await attributes.load(true);
    const result=await preparationAnalysis.run();
    if(result?.receipt)return{completed:true,receipt:{operationKey:result.receipt.operationKey},message:'AI 分析已完成，请检查筛图、视觉、属性与俄文候选'};
    if(result?.unavailable){log(result.message);return{completed:true,message:result.message};}
    return{completed:false,message:'商品 AI 分析等待费用确认，可在同窗候选中继续'};
  }},
  {id:'analysis-review',label:'确认图片筛选与视觉候选',run:async()=>{
    if(!preparationAnalysis.current())return{completed:true};
    if(preparationAnalysis.state().review.curationConfirmed)return{completed:true};
    await preparationAnalysis.open();return{completed:false,message:'检查筛图、商品观察和可编辑候选；确认筛图后继续'};
  }},
  {id:'attributes',label:'匹配商品属性',run:async()=>{await attributes.load(true);if(attributeSuggestionReviewed!==attributeSuggestionContext()){await attributeSuggestions.open();return{completed:false,message:'检查自动匹配属性并确认应用，未匹配字段在原表格补充后继续'};}return{completed:true};}},
  {id:'packaging',label:'确认包装',run:async()=>{if(currentEditorForPublish()?.packaging.length===editorSkuKeys().length)return{completed:true};element('product-editor').scrollIntoView({block:'start'});return{completed:false,message:'填写当前 SKU 实测包装并保存，随后继续'};}},
  {id:'pricing',label:'计算售价',run:async()=>{const data=currentEditorForPublish();if(data?.pricing?.items.length===data.selectedSkuKeys.length&&data.freshness?.pricing==='CURRENT')return{completed:true};pricingTool.open();return{completed:false,message:'按店铺物流计算并预览售价，保存价格后继续'};}},
  {id:'copy',label:'确认俄文文案',run:async()=>{if(currentEditorForPublish()?.copy.titleRu&&editor.freshness?.content==='CURRENT')return{completed:true};
    if(preparationAnalysis.current()){await preparationAnalysis.open();return{completed:false,message:'编辑同一分析返回的俄文候选，保存为待审核文案并明确审核后继续'};}
    await copyEditor.open();return{completed:false,message:'生成或编辑俄文文案，预览并明确审核后继续'};}},
  {id:'media',label:'处理商品图片',run:async()=>{const data=currentEditorForPublish();if(data?.mediaAssignments?.length&&data.freshness?.media==='CURRENT')return{completed:true};imageWorkspace.open(selectedSkuKey);renderMedia();return{completed:false,message:'在图片窗口处理、审核并应用素材，确认费用后才会生图'};}},
  {id:'validation',label:'校验上架信息',run:async()=>{if(unsavedListingFields.size)return{completed:false,message:'还有编辑尚未保存，请保存后继续'};await attributes.load(true);await saveEditor('VALIDATE',{schemaRevision:attributes.currentSchemaRevision()});return{completed:serverPublishReady(),message:editor.blockers?.map(item=>item.message).join('；')||'检查上架信息后继续'};}},
 ]});
async function continuePreparation(){if(session.needsRecovery())throw Error('请先核对原采集或建草稿结果');if(lastSave)throw Error('请先核对原保存请求');await preparation.continue();render();}
async function startProductPreparation(){
 if(preparation.isRunning())return;
 if(session.needsRecovery())throw Error('请先核对原采集或建草稿结果');
 if(lastSave)throw Error('请先核对原保存请求');
 if(!listing()){await ensureCurrentDraft();if(!listing())return;}
 if(preparation.state().status==='WAITING_INPUT'&&preparation.state().shopId===selectedShopId)await continuePreparation();
 else await preparation.start([selectedShopId]);
 render();
}
async function openProductAnalysis(){
 if(listing()){
   await loadEditor();
   if(currentEditorForPublish()?.category){
     await attributes.load(true);await preparationAnalysis.open();
     return;
   }
 }
 if(preparationAnalysis.current()||preparationAnalysis.state().operation||preparationAnalysis.state().application){
   await loadEditor();await attributes.load(true);await preparationAnalysis.open();return;
 }
 await startProductPreparation();
}
async function recoverPreparation(){
 const shopAtStart=selectedShopId,sourceAtStart=JSON.stringify([projection.source.platform,projection.source.sourceProductId]);
 const result=await session.recoverCurrentDraft();
 if(shopAtStart!==selectedShopId||sourceAtStart!==JSON.stringify([projection.source.platform,projection.source.sourceProductId]))throw Error('商品或店铺已切换，请回到原上下文核对');
 if(result.state!=='ready')throw Error(result.message||'原采集或建草稿结果仍未核对，不会重新提交');
 if(result.draft&&result.draft.shopId!==shopAtStart)throw Error('请切回原请求的店铺核对草稿');
 if(result.draft)await loadEditor();
 // 2026-11：核对完成后要同时解除类目弹窗的错误态。
 // 本函数原来只调 render()，而弹窗有自己的 value 对象 —— 结果是状态栏说
 // 「已核对」、弹窗仍显示「类目保存未确认」且确认按钮禁用，用户点两次、
 // 两次都成功、界面还在挡着他。
 try{categoryPicker.clearError?.();}catch(error){log('类目弹窗错误态清除失败 '+(error&&error.message||error),true);}
 preparation.markRecovered();render();status('原采集或建草稿结果已核对，请点击开始或继续处理。','ok');
}
preparationRecover.addEventListener('click',event=>{if(SS_ERP_TRUST_GATE.ok(event, event.currentTarget || event.target) &&!preparationRecover.disabled)void recoverPreparation().catch(report).finally(render);});
// 2026-11：属性预填的手动入口。
// 自动预填挂在 saveSelection 的成功路径上，而 steps[category].run() 在
// 「该类目已保存过」时直接 return completed:true、不调 saveSelection ——
// 于是重开一个已配过类目的商品，预填永远不跑，界面停在「0 项待保存」。
trusted('precision-prefill-attributes', async () => {
  status('正在读取官方属性并预填…');
  const result = await prefillOfficialAttributes({ force: true });
  if (!result || !result.applied) {
    status('属性预填：' + String((result && result.reason) || '无命中项'), 'warn');
  }
});
trusted('start-btn',startProductPreparation);
preparationContinue.addEventListener('click',event=>{if(SS_ERP_TRUST_GATE.ok(event, event.currentTarget || event.target) &&!preparationContinue.disabled)void continuePreparation().catch(report);});
preparationStop.addEventListener('click',event=>{if(SS_ERP_TRUST_GATE.ok(event, event.currentTarget || event.target))preparation.cancel();});
const queueModal=make('div','settings-modal');queueModal.id='precision-preparation-shop-modal';queueModal.hidden=true;const queueDialog=make('div','settings-dialog'),queueHead=make('div','settings-head');queueHead.append(make('div','settings-title','多店连续准备 · 不自动发布'));
const queueClose=make('button','ghost','关闭');queueClose.addEventListener('click',()=>{queueModal.hidden=true;});queueHead.append(queueClose);const queueBody=make('div','settings-body'),queueStart=make('button','primary','开始所选店铺准备');queueStart.id='precision-preparation-queue-start';queueDialog.append(queueHead,queueBody,queueStart);queueModal.append(queueDialog);element('ui-scale-root').append(queueModal);
prepareShops.addEventListener('click',event=>{if(!SS_ERP_TRUST_GATE.ok(event, event.currentTarget || event.target)||preparation.isRunning())return;queueBody.replaceChildren();for(const shop of projection.shops){const label=make('label'),input=make('input');input.type='checkbox';input.value=shop.id;input.checked=shop.id===selectedShopId;label.append(input,make('span','',shop.name));queueBody.append(label);}queueModal.hidden=false;});
queueStart.addEventListener('click',event=>{if(!SS_ERP_TRUST_GATE.ok(event, event.currentTarget || event.target))return;const shops=[...queueBody.querySelectorAll('input:checked')].map(input=>input.value);queueModal.hidden=true;void(async()=>{if(!shops.length)throw Error('请选择至少一个已授权店铺');selectedShopId=shops[0];render();if(!await ensureCurrentDraft())return;await preparation.start(shops);})().catch(report).finally(render);});
trusted('store-switch-btn', () => openModal('shop-modal'));
trusted('shop-confirm-btn', () => { const next = element('erp-shop-select').value;
  if (next !== selectedShopId) session.clearPinnedDraft();
  selectedShopId = next; element('shop-modal').hidden = true; render(); });
trusted('settings-btn', () => {
  const draft = listing(); const info = element('basic-info');
  const values = [['商品标题', projection.source.title], ['来源平台', projection.source.platform], ['来源类目', projection.source.categoryName || '未提供'],
    ['当前店铺', projection.shops.find(shop => shop.id === selectedShopId)?.name || '未选择'], ['已选 SKU', String(draftSkuChoices().length)], ['来源图片', String(projection.media.length)], ['店铺草稿', draft ? '已创建' : '尚未创建']];
  info.replaceChildren(...values.map(([label, value]) => { const row = make('div', 'field'); row.append(make('label', '', label), make('div', '', value)); return row; }));
  // 2026-11：草稿 revision / draftVersion / policyRevision 是内部状态，
  // 不该以「高级诊断」这种含糊标题摆在设置里让用户点开就看到一串版本号。
  // 这类信息只在排查时有用，因此：
  //   1) 只在 URL 带 ?sserp-debug=1 时渲染
  //   2) 标题写明「内部版本号（一般无需查看）」
  //   3) 默认折叠
  // 用户真正需要知道的是上面那行「店铺草稿：已创建 / 尚未创建」。
  const showInternals = (() => {
    try { return new URLSearchParams(location.search).get('sserp-debug') === '1'; } catch { return false; }
  })();
  if (showInternals) {
    const diagnostics = make('details', 'precision-preparation-diagnostics');
    diagnostics.append(
      make('summary', '', '调试信息 · 内部版本号（一般无需查看）'),
      make('pre', '', JSON.stringify({
        draft: draft ? { id: draft.id, revision: draft.revision, draftVersion: draft.draftVersion } : null,
        policy: projection.billing?.policyRevision || '由 ERP 核验',
      }, null, 2)),
    );
    info.append(diagnostics);
  }
  info.append(make('p', 'settings-tip', '草稿版本与策略编号由 ERP 自动维护，无需手动核对。排查问题时可在地址后加 ?sserp-debug=1 查看。'));
  // 完整设置以内联 iframe 打开，不新开扩展标签（见 settings-iframe-modal 注释）
  const openFullSettings = make('button', 'ghost', '打开完整设置');
  openFullSettings.id = 'precision-open-full-settings';
  openFullSettings.type = 'button';
  openFullSettings.addEventListener('click', (event) => {
    if (!event.isTrusted && !globalThis.__SSERP_E2E__) return;
    openSettingsIframe();
  });
  info.append(openFullSettings);
  void preparationAnalysis.settings(info,()=>byok.openSettings()).catch(report);
  openModal('basic-modal');
});
trusted('category-select-btn', async () => {
  // 2026-11：类目检索改为本地（内置 Ozon 官方快照），不再要求草稿。
  // 打开时**不**预取 ERP revision —— 本地挑选不需要它，且在回执通道不稳时
  // 会让弹窗压根打不开。revision 在「确认选择」写入草稿时由 saveSelection 获取。
  await categoryPicker.open();
});
trusted('process-view-btn', () => { openModal('process-modal'); renderSourceDiagnostics(); });
trusted('ai-image-process-btn', openImageProcess);
element('ai-translation-process-btn').textContent = '俄文文案';
trusted('ai-translation-process-btn', () => copyEditor.open());
trusted('process-close-btn', () => { element('process-modal').hidden = true; });
trusted('precision-process-continue',async()=>{
 element('process-modal').hidden=true;
 if(session.needsRecovery()){await recoverPreparation();return;}
 await startProductPreparation();
});
trusted('erp-refresh-btn', async () => {
  if(session.needsRecovery()){await recoverPreparation();return;}
  if(editorRefreshBusy)return;
  editorRefreshBusy=true;
  try {
  editorReadFailureKey = '';
  editorLoadKey = '';
  await command('REFRESH');
  await refreshMediaState();
  if (imageMode === 'translate') await readTranslationAvailability(true);
  await loadEditor();
  status('商品、草稿与图片任务已刷新', 'ok');
  } finally { editorRefreshBusy=false;render(); }
});
trusted('precision-image-refresh', async () => { imageProcessReadWarning = ''; imageProcessPoller.restart(); await refreshMediaState(); status('图片任务与审核状态已刷新', 'ok'); });
trusted('close-btn', async () => { picker.cancelSelection(); await command('CLOSE'); });
async function suiteCommand(action, costConfirmed = false) {
  if (!listing()) throw new Error('请先开始执行并创建 ERP 草稿');
  const draftId = listing().id;
  const sourceAtStart = JSON.stringify(currentEditorBinding());
  let creativeBrief;
  let candidateMediaKeys;
  let referenceSelection;
  let planBinding;
  const quoteWitness = action === 'START' ? currentQuoteWitness() : undefined;
  if (action === 'CREATE_AND_REVIEW_PLAN') {
    if (promptLockState() || planSubmissionBusy) throw new Error('该草稿已有或正在提交套图计划，请读取并继续现有计划');
    if (visualJsonError) throw new Error(visualJsonError);
    creativeBrief = Prompt.compileCreativeBrief({ prompt: promptText.value, negativePrompt: negativeText.value });
    const eligible = new Set(eligibleReferenceMedia().map((item) => item.key));
    const selectedKeys = [...referenceKeys];
    if (!selectedKeys.length) throw new Error('请选择至少一张当前草稿的参考图，再准备套图');
    if (selectedKeys.length > 5 || selectedKeys.some((key) => !eligible.has(key))) throw new Error('参考图与当前草稿不一致，请重新选择');
    referenceSelection = { selectedKeys, eligible: eligibleReferenceMedia() };
    planBinding = JSON.stringify(currentEditorBinding());
    planSubmissionBusy = true;
    promptPlanLocks.set(draftId, { status: 'submitting' });
    render();
  }
  log(action === 'CREATE_AND_REVIEW_PLAN' ? '准备 ERP 套图计划' : '提交图片操作');
  try {
    if (action === 'CREATE_AND_REVIEW_PLAN') {
      candidateMediaKeys = await compileHostedReferenceSelection(referenceSelection.selectedKeys, referenceSelection.eligible);
      if (JSON.stringify(currentEditorBinding()) !== planBinding) {
        throw Object.assign(new Error('草稿已变化，请重新读取后准备套图'), { outcome: 'NOT_SUBMITTED' });
      }
    }
    if (action === 'START') imageProcessStartPending = true;
    await command('EXECUTE_HOSTED_SUITE', { listingWorkflowId: draftId, action, slotKey: null, decision: null, costConfirmed,
      ...(action === 'CREATE_AND_REVIEW_PLAN' && imageMode === 'ai-main-translate' ? { galleryGoals: [] } : {}),
      ...(creativeBrief ? { creativeBrief } : {}),
      ...(quoteWitness ? { quoteWitness } : {}),
      ...(candidateMediaKeys ? { candidateMediaKeys } : {}) });
    if (action === 'CREATE_AND_REVIEW_PLAN') promptPlanLocks.set(draftId, { status: 'frozen' });
  } catch (error) {
    if (action === 'CREATE_AND_REVIEW_PLAN') {
      if (error.outcome === 'UNKNOWN_OUTCOME') promptPlanLocks.set(draftId, { status: 'unknown' });
      else promptPlanLocks.delete(draftId);
    }
    throw error;
  } finally {
    if (action === 'START') imageProcessStartPending = false;
    if (action === 'CREATE_AND_REVIEW_PLAN') { planSubmissionBusy = false; renderPromptState(); }
  }
  imageProcessReadWarning = ''; imageProcessPoller.restart();
  await refreshConfirmedMedia('图片操作已确认');
  if (action === 'START' && listing()?.id === draftId && projection.handoff
    && sourceAtStart === JSON.stringify(currentEditorBinding())) openImageProcess();
}
trusted('precision-assign', () => runMediaMutation(async () => {
  const context = currentMediaContext();
  if (!context.draft || !assignableSuiteSlots(context).length) throw new Error('尚无可应用的已审核套图，请重新读取状态');
  await command('ASSIGN_HOSTED_SUITE', { listingWorkflowId: context.draft.id });
  await refreshConfirmedMedia('图片已应用到草稿');
  if(preparation?.state().status==='WAITING_INPUT'&&preparation.state().stepId==='media')queueMicrotask(()=>{void continuePreparation().catch(report);});
}));
// 2026-11：直连生图。
// 参考图走索引规则（reference-selector），提示词走纯规则（direct-prompt-plan），
// 请求由 service worker 直发 provider —— 全程不经过 ERP 的 operation 状态机。
// 这条路径存在的理由：ERP 的 EXECUTE_HOSTED_SUITE 一旦 operation 卡在未确认，
// 整条链停摆且 recover() 清不掉（实测）。直连路径失败就是失败，能立刻看到原因。
let directImageBusy = false;
let directImageResults = [];

// 2026-11：直连消息一律串行。
// 工作台里同时会有两条直连在飞（属性编辑器 load 读 schema + 弹窗读字典），
// 同一 frame 并发 ask 同一个 SW 时，Chrome 会把其中一条的端口关掉，报
// 「The message port closed before a response was received」—— 看起来像 SW
// 没起来，其实是两条消息互相踩。排队发，一条一条来。
let directQueue = Promise.resolve();
function directSend(message, attempt) {
  const run = () => directSendOnce(message, attempt);
  const queued = directQueue.then(run, run);
  directQueue = queued.then(() => {}, () => {});
  return queued;
}

function canRetryDirectRequest(message) {
  switch (message.type) {
    case 'ss-erp:direct-ozon-attributes':
    case 'ss-erp:direct-ozon-attribute-values':
    case 'ss-erp:direct-ozon-credentials-read':
    case 'ss-erp:direct-image-provider-read':
    case 'ss-erp:direct-publish-verify':
    case 'ss-erp:direct-publish-build':
      return true;
    case 'ss-erp:direct-publish-step':
      return ['poll', 'products', 'verify'].includes(message.payload?.action);
    case 'ss-erp:direct-ozon-post':
      return ['/v2/warehouse/list', '/v3/product/info/list', '/v4/product/info/attributes',
        '/v1/description-category/tree'].includes(message.payload?.path);
    case 'ss-erp:direct-erp-editor':
      return true;
    default:
      return false;
  }
}

async function directSendOnce(message, attempt) {
  const retryable = canRetryDirectRequest(message);
  const responseError = (text) => {
    if (retryable) return new Error(text);
    return Object.assign(new Error('直连请求结果待核对，请勿重复提交：' + text), { outcome: 'UNKNOWN_OUTCOME' });
  };
  const tries = Number(attempt) || 0;
  return new Promise((resolve, reject) => {
    const payload = { contractVersion: Contract.CONTRACT_VERSION, ...message };
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      reject(new Error('直连请求超时（240 秒）'));
    }, 240000);
    try {
      chrome.runtime.sendMessage(payload, (response) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        const lastError = chrome.runtime.lastError;
        if (lastError) {
          const text = String(lastError.message || lastError);
          if (retryable && tries < 4 && /port closed|Could not establish|Receiving end does not exist/i.test(text)) {
            const delay = 250 * Math.pow(2, tries);
            // 重试直接在当前队列槽里做（不要再走 directSend 排队），
            // 否则当前这一槽要等自己的重试出结果，两条互相等 = 死锁。
            setTimeout(() => { directSendOnce(message, tries + 1).then(resolve, reject); }, delay);
            return;
          }
          reject(responseError(text.slice(0, 200)));
          return;
        }
        if (!response) { reject(responseError('直连通道没有返回')); return; }
        if (response.ok === false) { reject(Object.assign(new Error(String(response.error || '直连请求失败').slice(0, 300)), { outcome: response.outcome })); return; }
        resolve(response.result);
      });
    } catch (error) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(error);
    }
  });
}

/** 组装直连生图需要的商品画像（只用 projection 里真实存在的字段） */
function directProductProfile() {
  return {
    title: projection.source.title || '',
    categoryName: projection.source.categoryName || '',
    attributes: [],
  };
}

/**
 * 直连生图：选参考图 → 生成提示词 → 逐张调 provider。
 * @param {object} options { limit, onlySlot, timeoutMs }
 */
async function directGenerateImage(options = {}) {
  if (directImageBusy) throw new Error('直连生图正在进行中');
  directImageBusy = true;
  const startedAt = Date.now();
  try {
    const health = directHealth.last() || await directHealth.check();
    if (!health || !health.image || health.image.ok !== true) {
      throw new Error('生图 Provider 不可用：' + (health && health.image ? health.image.message : '未检查'));
    }

    const references = selectReferences(projection.media, referenceSelectionInfo().selectedLimit);
    if (!references.length) throw new Error('没有可用的参考图（需要至少有主图）');
    status(`直连生图：已按索引选出 ${references.length} 张参考图`);

    const plan = buildDirectPromptPlan({
      product: directProductProfile(),
      media: projection.media,
      skus: projection.skus.map((sku) => ({ key: sku.key, label: sku.label, imageUrl: sku.imageUrl })),
    });

    const slots = options.onlySlot
      ? plan.sharedGallery.filter((slot) => slot.slotId === options.onlySlot)
      : plan.sharedGallery.slice(0, Number(options.limit) > 0 ? Number(options.limit) : 1);
    if (!slots.length) throw new Error('提示词计划为空');

    directImageResults = [];
    for (const slot of slots) {
      status(`直连生图：${slot.goalType} 生成中（约 35 秒）…`);
      const result = await directSend({
        type: 'ss-erp:direct-image-generate',
        payload: {
          prompt: slot.prompt,
          inputImageUrls: slot.inputImageUrls,
          timeoutMs: Number(options.timeoutMs) > 0 ? Number(options.timeoutMs) : 180000,
        },
      });
      directImageResults.push({ slot, ...result });
      log(`直连生图完成：${slot.goalType} ${(result.elapsedMs / 1000).toFixed(1)}s`);
    }

    const ok = directImageResults.filter((item) => item.url);
    status(`直连生图完成：${ok.length}/${slots.length} 张，共 ${((Date.now() - startedAt) / 1000).toFixed(0)} 秒`, 'ok');
    renderDirectImageResults();
    return directImageResults;
  } finally {
    directImageBusy = false;
  }
}

/** 把直连生图的结果渲染到图片工作台的候选区（复用现有 DOM） */
function renderDirectImageResults() {
  const host = element('precision-image-candidates') || element('image-queue');
  if (!host || !directImageResults.length) return;
  const wrap = make('section', 'precision-direct-results');
  wrap.append(make('h4', '', `直连生图结果（${directImageResults.length} 张）`));
  for (const item of directImageResults) {
    const card = make('article', 'precision-direct-result');
    if (item.url) {
      const img = make('img');
      img.src = item.url; img.alt = item.slot.goalType; img.crossOrigin = 'anonymous';
      img.referrerPolicy = 'no-referrer';
      img.loading = 'lazy';
      card.append(img);
    }
    card.append(make('p', '', `${item.slot.goalType} · ${(item.elapsedMs / 1000).toFixed(1)}s`));
    if (item.url) {
      const a = make('a', 'ghost', '打开原图');
      a.href = item.url; a.target = '_blank'; a.rel = 'noreferrer';
      card.append(a);
    }
    wrap.append(card);
  }
  host.append(wrap);
}

// 直连生图按钮接线。用 trusted() 保持与其他入口一致的 isTrusted 语义。
trusted('precision-direct-generate-btn', async () => {
  await directGenerateImage({ limit: 1 });
});
trusted('precision-direct-generate-all-btn', async () => {
  await directGenerateImage({ limit: 7 });
});

// 完整设置以内联 iframe 打开。src 懒加载：只有用户真的点开才加载 settings.html，
// 避免 workbench 一打开就多拉 24KB + 6 个脚本。
let settingsIframeLoaded = false;
function openSettingsIframe() {
  const modal = element('settings-iframe-modal');
  const frame = element('settings-iframe');
  if (!modal || !frame) return;
  if (!settingsIframeLoaded) {
    frame.src = chrome.runtime.getURL('pages/settings.html');
    settingsIframeLoaded = true;
  }
  modal.hidden = false;
}
function closeSettingsIframe() {
  const modal = element('settings-iframe-modal');
  if (modal) modal.hidden = true;
}
element('settings-iframe-close')?.addEventListener('click', (event) => {
  if (!event.isTrusted && !globalThis.__SSERP_E2E__) return;
  closeSettingsIframe();
});

async function startImageWorkflow() {
  if (!imageWorkspace.state().open) {
    imageWorkspace.open(selectedSkuKey, { tab: imageMode === 'ai-suite'
      && (projection.billing.suite || currentImageAction().action === 'REVIEW') ? 'results' : 'sources', all: true });
    return;
  }
  if (imageMode === 'translate') { await startTranslation(); return; }
  if (byokRadio.checked) { await byok.readMediaState(); return; }
  const next = currentImageAction();
  if(next.disabled)return;
  if(next.action==='CHECK'){await readTranslationAvailability(true);return;}
  if(next.action==='EXISTING_SUITE'){imageWorkspace.open(selectedSkuKey,{tab:'results',all:true});status('已有套图计划，请继续该计划；AI 主图＋翻译需在新草稿准备。','warn');return;}
  if(next.action==='TRANSLATE'){
    if(translation.state().queuedCount){imageWorkspace.open(selectedSkuKey,{tab:'results',all:true});return;}
    await startTranslation();return;
  }
  if(next.action==='READ'){await refreshMediaState();status('已读取当前草稿图片任务，请继续当前步骤');return;}
  if(next.action==='PREPARE')return suiteCommand('CREATE_AND_REVIEW_PLAN');
  if(next.action==='CONTINUE')return suiteCommand('CONTINUE');
  if(next.action==='REVIEW'){imageWorkspace.open(selectedSkuKey,{tab:'results',all:true});status('预览并审核当前草稿的图片结果');return;}
  currentQuoteWitness();
  const quote = projection.billing.quote;
  const getToken = () => JSON.stringify([currentEditorBinding(), selectedSkuKey, imageMode, [...referenceKeys], currentQuoteWitness()]);
  const token = getToken();
  if (await imageConfirmation.request({ message: `生成 ${quote.itemCount} 张图片，最高费用 ${quote.currency} ${(quote.maximumCostMinor / 100).toFixed(2)}。`, detail: '确认后开始当前冻结计划；结果先审核，再应用到草稿。', token, getToken })) await suiteCommand('START', true);
}
trusted('image-workflow-start-btn', startImageWorkflow);
trusted('precision-image-primary', startImageWorkflow);
trusted('precision-image-translate', async () => {
  await startTranslation();
});
async function startTranslation() {
  if (!translationAvailability.available || translationAvailability.binding !== JSON.stringify(currentEditorBinding())) throw new Error(translationAvailability.reason || '请先核对当前草稿的图片翻译状态');
  const count = eligibleReferenceMedia().filter(item => translationKeys.has(item.key)).length;
  if (!count) throw new Error('请勾选要翻译的来源图片');
  const price = translationAvailability.price;
  const fee = price ? `每张最高 ${price.currency} ${(price.maximumCostCents / 100).toFixed(2)}，本批最高 ${price.currency} ${(count * price.maximumCostCents / 100).toFixed(2)}。` : '';
  const getToken = () => JSON.stringify([currentEditorBinding(), selectedSkuKey, imageMode, [...translationKeys], translationAvailability.price, translationAvailability.available, translationAvailability.binding]);
  const token = getToken();
  if (!await imageConfirmation.request({ message: `翻译已勾选的 ${count} 张图片中的中文文字为俄文，原图保留。`, detail: fee, token, getToken })) return;
  const view = await translation.start({ ...(price ? { priceConfirmation: {
    currency: price.currency, maximumCostCents: price.maximumCostCents, quoteFingerprint: price.quoteFingerprint,
  } } : {}) });
  status(`${view.queuedCount} 张翻译图片已提交，可重新读取处理状态。`, 'ok');
  await command('LOAD_MEDIA_HISTORY', { listingWorkflowId: listing().id });
}
trusted('confirm-export-btn', openPublish);

// =====================================================================
// 2026-11 步骤条（stepper）
// ---------------------------------------------------------------------
// 此前工具栏把四个层次混在一行：「切换店铺/设置」（配置）、
// 「选择类目/开始执行」（流程）、「查看过程/AI生图过程/AI翻译过程」
// （同一份日志的三个入口）、「上传 Ozon」（最后一步）。
// 用户无法判断下一步该点哪个，这是「操作重」的直接观感来源。
//
// 参考精铺/知了：主流程以「当前步骤 + 下一步」呈现，而不是所有动作同时可见。
// 这里把 5 个阶段做成可点步骤条，状态由已缓存的状态对象推导：
//   collect  采集    ← projection.source.sourceProductId + skus
//   category 类目    ← listing() + editor.category
//   analysis AI 分析 ← preparation / preparationAnalysis 的回执
//   image    图片    ← listing() + projection.media
//   publish  上架    ← serverPublishReady()
//
// 状态轮询用 600ms 低频同步，不侵入 render()：
// 只读几个已算好的对象，改 5 个 DOM 属性，成本可忽略。
// =====================================================================
const STEPPER_DEFS = [
  {
    id: 'collect', label: '采集',
    done: () => Boolean(projection.source.sourceProductId && projection.skus.length),
    hint: '已从来源页采集商品；点此重新读取',
  },
  {
    id: 'category', label: '类目',
    done: () => Boolean(listing() && editor?.category),
    hint: '点此选择 Ozon 官方类目',
  },
  {
    id: 'analysis', label: 'AI 分析',
    done: () => Boolean(preparation?.state?.()?.receipt || preparationAnalysis?.current?.()),
    hint: '点此生成筛图、视觉与俄文候选',
  },
  {
    id: 'image', label: '图片',
    // 只有来源图不算这一步完成；必须真的存在图片处理任务或候选结果。
    // 之前用 projection.media.length 判定，导致刚采集完就把「图片」标成 ✓，
    // 用户以为已经可以上架 —— 与精铺的语义不符（他们这一步是「生成/审核结果」）。
    done: () => Boolean(listing() && (
      (projection.history && Array.isArray(projection.history.items) && projection.history.items.length > 0)
      || (projection.billing && projection.billing.suite && Array.isArray(projection.billing.suite.slots) && projection.billing.suite.slots.length > 0)
    )),
    hint: '点此选择图片处理方式并生成',
  },
  {
    id: 'publish', label: '上架',
    done: () => Boolean(serverPublishReady()),
    hint: '点此核对预览并上传 Ozon',
  },
];

const STEPPER_ACTIONS = {
  collect: () => { void loadProjection({ force: true }).catch(report); },
  // 打开弹窗不需要 ERP revision —— 本地推荐 + 本地检索都能独立工作。
  // revision 只在「确认选择」写入草稿时才是必需，由 saveSelection 里再取。
  // 之前在这里先 await ensureCatalogRevision()，而该调用走 ERP
  // /editor/catalog，回执通道不稳定，导致点步骤条后弹窗根本打不开。
  category: () => { void categoryPicker.open().catch(report); },
  analysis: () => { void openProductAnalysis().catch(report); },
  image: () => { void startImageWorkflow().catch(report); },
  publish: () => { void openPublish().catch(report); },
};

function stepperDone(def) {
  try { return def.done() === true; } catch (_e) { return false; }
}

function renderStepper() {
  const root = element('precision-stepper');
  if (!root) return;
  const nodes = [...root.querySelectorAll('.stepper-step')];
  if (nodes.length !== STEPPER_DEFS.length) return;
  const doneFlags = STEPPER_DEFS.map(stepperDone);
  let currentAssigned = false;
  STEPPER_DEFS.forEach((def, i) => {
    const node = nodes[i];
    if (!node) return;
    const done = doneFlags[i];
    let state;
    if (done) state = 'done';
    else if (!currentAssigned) { state = 'current'; currentAssigned = true; }
    else state = 'pending';
    // 前置阶段未完成时，后续步骤不可点（避免用户跳过采集/类目直接点图片或上架）
    const reachable = done || doneFlags.slice(0, i).every(Boolean);
    node.dataset.state = state;
    node.disabled = !reachable;
    node.title = def.hint;
    const index = node.querySelector('.stepper-index');
    if (index) index.textContent = done ? '✓' : String(i + 1);
  });
}

element('precision-stepper')?.addEventListener('click', (event) => {
  const btn = event.target && event.target.closest ? event.target.closest('.stepper-step') : null;
  if (!btn || btn.disabled) return;
  const action = STEPPER_ACTIONS[btn.dataset.step];
  if (typeof action === 'function') action();
});

renderStepper();
globalThis.setInterval(renderStepper, 600);

trusted('pricing-tool-btn', () => pricingTool.open());
window.addEventListener('message', (event) => {
  // 2026-11 诊断：这里有 3 个静默 return，加上 COMMAND_RESULT 的 pending 查找失败，
  // 共 4 处会让 bridge 的回执被无声丢弃，上游 command() 只能等到 90 秒超时。
  if (event.source !== parent) { cmdDiag('MSG:SOURCE_MISMATCH type=' + ((event.data && event.data.type) || '?')); return; }
  if (!allowedOrigin(event.origin)) { cmdDiag('MSG:ORIGIN_NOT_ALLOWED origin=' + String(event.origin).slice(0, 50)); return; }
  if (parentOrigin && event.origin !== parentOrigin) { cmdDiag('MSG:PARENT_ORIGIN_MISMATCH got=' + String(event.origin).slice(0, 50) + ' want=' + String(parentOrigin).slice(0, 50)); return; }
  if (!event.data) { cmdDiag('MSG:NO_DATA'); return; }
  if (event.data.contractVersion !== Contract.CONTRACT_VERSION) {
    cmdDiag('MSG:CONTRACT_MISMATCH got=' + String(event.data.contractVersion) + ' want=' + String(Contract.CONTRACT_VERSION) + ' type=' + String(event.data.type));
    return;
  }
  if (event.data.type === 'PROJECTION') {
    if (!parentOrigin) parentOrigin = event.origin;
    if (projection.source.sourceProductId !== event.data.projection?.source?.sourceProductId) {
      selectedDraftSkuKeys = null; selectedDraftShopId = ''; referenceKeys.clear(); referenceSelectionInitialized = false; userPromptEdited = false; mediaStateBinding = '';
      promptText.value = ''; negativeText.value = ''; visualJson.value = ''; visualJsonError = '';
      editor = null; editorLoadKey = '';
      translation.reset(); byok.invalidate(); byokRegistrationContext = '';
      translationKeys.clear(); translationSelectionContext = '';
      translationAvailability = { binding: '', state: 'idle', available: false, reason: '' };
      attributes.reset();
      copyEditor.reset();
      unsavedListingFields.clear(); publishEditRevision += 1; invalidatePublishPreview('来源商品已变化，请重新预览上传。');
    }
    projection = Contract.parseProjection(event.data.projection);
    void mountDirectLane.panel?.resetForSource().catch(report);
  globalThis.__SSERP_PROJECTION__ = projection;   // 诊断用：临时暴露
    sourceReady = Boolean(projection.source.sourceProductId && projection.skus.length);
    void erpEntry.accept(event.data.entryContext);
    render();
  } else if (event.data.type === 'COMMAND_RESULT') {
    const task = pending.get(event.data.requestId);
    cmdDiag('COMMAND_RESULT revId=' + String(event.data.requestId).slice(0, 8) + ' found=' + !!task
      + ' ok=' + event.data.ok + ' pendingSize=' + pending.size);
    if (!task) return;
    clearTimeout(task.timer); pending.delete(event.data.requestId);
    if (event.data.ok === true) task.resolve(event.data);
    else task.reject(Object.assign(new Error(event.data.error || 'ERP 操作失败'), {
      code: event.data.code || null,
      failureCode: event.data.failureCode || null,
      failureKind: event.data.failureKind || null,
      outcome: event.data.outcome || (task.mutation ? 'UNKNOWN_OUTCOME' : 'NOT_SUBMITTED'),
    }));
  }
});
window.addEventListener('pagehide', () => {
  byok.invalidate(); privateRuntime?.invalidate();
  preparationAnalysis?.dispose();
  imageProcessPoller.dispose();
  picker.cancelSelection();
  for (const task of pending.values()) { clearTimeout(task.timer); task.reject(new Error('工作台已关闭')); }
  pending.clear();
});
createUiScaleController().init();
element('language-select').disabled = true;
document.querySelectorAll('input[name="image-workflow-mode"]').forEach((radio) => {
  radio.checked = radio.value === 'ai-suite';
  radio.disabled = false;
});
element('plugin-version').textContent = 'SS ERP 接口适配版';
// 直连车道是主路径：ERP 编辑视图（采集→类目→AI分析→图片→上架 那套，依赖 ERP 配对）
// 默认不显示。这里保留 DOM（renderEditor 与一堆按钮 id 还挂在上面），只是让它不占界面，
// 顶部留一个开关给确实要走 ERP 精铺的场景。
try {
  const erpView = document.querySelector('.content-view.editor-view');
  if (erpView) {
    erpView.style.display = 'none';
    const bar = document.querySelector('.topbar') || document.querySelector('header') || document.querySelector('.overlay');
    if (bar) {
      const toggle = document.createElement('button');
      toggle.type = 'button';
      toggle.className = 'ghost';
      toggle.textContent = 'ERP（可选）';
      toggle.style.marginLeft = '8px';
      toggle.addEventListener('click', () => {
        const hidden = erpView.style.display === 'none';
        erpView.style.display = hidden ? '' : 'none';
        toggle.textContent = hidden ? '收起 ERP' : 'ERP（可选）';
      });
      bar.append(toggle);
    }
  }
} catch (_e) { /* 拿不到容器就保持默认 */ }
// 直连面板必须挂在可见容器里：之前它被挂到 #ui-scale-root（overlay，尺寸 0×0）或被塞进
// 已隐藏的 .editor-view，结果界面上什么都看不到。这里在渲染后强制搬进 .content 顶部。
try {
  const placeDirectPanel = () => {
    const panelEl = document.querySelector('[data-direct-lane]');
    const content = document.querySelector('.content');
    if (!panelEl || !content) return false;
    if (content.contains(panelEl)) return true;
    const holder = panelEl.parentElement;
    const target = holder && holder !== document.body && holder !== document.documentElement ? holder : panelEl;
    target.style.display = '';
    content.prepend(target);
    return true;
  };
  // 面板可能在之后任意时刻创建（挂载块/编辑器重渲染），用观察者持续纠位。
  try {
    const observer = new MutationObserver(() => placeDirectPanel());
    observer.observe(document.body, { childList: true, subtree: true });
    setTimeout(() => observer.disconnect(), 60000);
  } catch (_e) { /* 忽略 */ }
  placeDirectPanel();
} catch (_e) { /* 忽略 */ }
render();
if (parent !== window) void command('READY').then(() => byok.initialize()).catch(report);
else status('请从 1688、淘宝或拼多多商品页打开精铺工作台', 'warn');
