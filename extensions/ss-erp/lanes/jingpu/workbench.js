// 精铺上架页面（lanes/jingpu/workbench.html，方案 1 宽屏磨砂分栏工作台）：
//   - 固定顶栏：店铺下拉切换 + 4 步聚焦进度条 + 查看过程/设置弹窗 + 收起；
//   - 中间主工作区：按当前步骤动态聚焦（准备与图片模式 → 选 SKU / 选类目 → 实时文案与出图缩略图 → 审核左表右图同屏 → 上架完成）；
//   - 固定底栏：一句话状态 + 唯一主按钮（开始 / 继续）与放弃本次运行；
//   - 界面只负责显示状态和接收人工确认，流程仍由 workflow.js 驱动，状态存在 chrome.storage.local。
import { isDraftUploadEnabled, setDraftUploadEnabled } from '../../pages/donor/ui/modules/sku-upload-selection.js';
import { createCategoryView } from './category-view.js';
import { CAPTURE_MESSAGE, PAGE_INFO_MESSAGE, isAllowedSourceOrigin, parseSourcePage } from './collect.js';
import { element } from './dom.js';
import { createHandlers } from './handlers.js';
import {
  DEFAULT_SHARED_COUNT, IMAGE_MODES, IMAGE_MODE_OPTIONS, SHARED_COUNT_OPTIONS,
  readImagePreferences, writeImagePreferences,
} from './image-mode.js';
import { createMessenger } from './messages.js';
import { canRetryVision, createFleetDialog } from '../../shared/ozon/fleet-ui.js';
import { allowedImagesOf, canAutoAcceptReview } from './review.js';
import { createReviewView } from './review-view.js';
import { createRunStore, runKey } from './run-store.js';
import { createSettingsView } from './settings-view.js';
import { priceOf } from './sku.js';
import { STAGES, STAGE_STATUS } from './stages.js';
import { activeStoreOf, readStoreState } from './stores.js';
import { canAutoContinueUpload, moderationWaitSummary } from './upload.js';
import {
  QUEUE_MESSAGES, UPLOAD_QUEUE_KEY, createUploadQueueView, findQueueJob, isJobActive,
} from './upload-queue.js';
import { createWorkflow } from './workflow.js';

const AUTO_PUBLISH_KEY = 'ss-erp:jingpu:auto-publish:v1';
const STATUS_TEXT = Object.freeze({
  [STAGE_STATUS.PENDING]: '待开始', [STAGE_STATUS.RUNNING]: '进行中', [STAGE_STATUS.WAITING]: '等你确认',
  [STAGE_STATUS.DONE]: '完成', [STAGE_STATUS.FAILED]: '失败', [STAGE_STATUS.SKIPPED]: '跳过',
});
const STEP_GROUPS = Object.freeze([
  ['collect', 'sku', 'category'],
  ['vision', 'copy', 'images', 'translate'],
  ['review'],
  ['upload', 'sync'],
]);

const $ = (id) => document.getElementById(id);
const ui = {
  close: $('jingpu-close'), product: $('jingpu-product'), notice: $('jingpu-notice'), stages: $('jingpu-stages'),
  stepper: $('jingpu-stepper'), start: $('jingpu-start'), abandon: $('jingpu-abandon'), autoPoll: $('jingpu-auto-poll'),
  intro: $('jingpu-intro'), imageMode: $('jingpu-image-mode'), autoPublish: $('jingpu-auto-publish'),
  sharedCountWrap: $('jingpu-shared-count-wrap'), sharedCount: $('jingpu-shared-count'),
  sku: $('jingpu-sku'), skuAll: $('jingpu-sku-all'), skuRows: $('jingpu-sku-rows'), skuConfirm: $('jingpu-sku-confirm'),
  skuBulkWrap: $('jingpu-sku-bulk-wrap'), skuBulkPrice: $('jingpu-sku-bulk-price'), skuBulkApply: $('jingpu-sku-bulk-apply'),
  progress: $('jingpu-progress'), progressTitle: $('jingpu-progress-title'), progressDetail: $('jingpu-progress-detail'),
  progressMore: $('jingpu-progress-more'), progressMoreText: $('jingpu-progress-more-text'),
  progressThumbs: $('jingpu-progress-thumbs'),
  done: $('jingpu-done'), doneSummary: $('jingpu-done-summary'), doneList: $('jingpu-done-list'),
  processBtn: $('jingpu-process-btn'), processDialog: $('jingpu-process-dialog'), processClose: $('jingpu-process-close'),
  retryVision: $('jingpu-retry-vision'),
  fleet: { openBtn: $('jingpu-review-fleet'), dialog: $('jingpu-fleet-dialog'), closeBtn: $('jingpu-fleet-close'), submitBtn: $('jingpu-fleet-submit'), statusEl: $('jingpu-fleet-status'), body: $('jingpu-fleet-body') },
  settingsBtn: $('jingpu-settings-btn'), settingsDialog: $('jingpu-settings-dialog'), settingsClose: $('jingpu-settings-close'),
  queue: {
    btn: $('jingpu-queue-btn'), badge: $('jingpu-queue-badge'), dialog: $('jingpu-queue-dialog'),
    summary: $('jingpu-queue-summary'), tickNow: $('jingpu-queue-tick'), clearDone: $('jingpu-queue-clear-done'),
    close: $('jingpu-queue-close'), list: $('jingpu-queue-list'),
  },
  category: {
    section: $('jingpu-category'), empty: $('jingpu-category-empty'), candidates: $('jingpu-category-candidates'),
    form: $('jingpu-category-search'), query: $('jingpu-category-query'), found: $('jingpu-category-found'),
    refresh: $('jingpu-category-refresh'), confirm: $('jingpu-category-confirm'),
  },
  review: {
    section: $('jingpu-review'), summary: $('jingpu-review-summary'), issues: $('jingpu-review-issues'),
    issuesBox: $('jingpu-review-issues-box'), issuesTitle: $('jingpu-review-issues-title'),
    editor: $('jingpu-review-editor'), gallery: $('jingpu-review-gallery'),
    stock: $('jingpu-review-stock'), warehouse: $('jingpu-review-warehouse'), dialog: $('jingpu-review-text'),
    dialogTitle: $('jingpu-review-text-title'), dialogValue: $('jingpu-review-text-value'), dialogSave: $('jingpu-review-text-save'),
    confirm: $('jingpu-review-confirm'), exportBtn: $('jingpu-review-export'),
  },
  settings: {
    section: $('jingpu-settings'), erp: $('jingpu-settings-erp'), erpLink: $('jingpu-erp-connect-link'),
    erpRefresh: $('jingpu-erp-refresh'), ozon: $('jingpu-settings-ozon'), aliyun: $('jingpu-settings-aliyun'),
    image: $('jingpu-settings-image'), pricing: $('jingpu-settings-pricing'), badge: $('jingpu-settings-badge'),
    storePicker: $('jingpu-store-picker'), storeList: $('jingpu-store-list'),
  },
};

const setNotice = (text) => { ui.notice.textContent = text; };
const errorText = (error) => String(error?.message || error || '未知错误').slice(0, 300);

async function askPage(type) {
  const tab = await chrome.tabs.getCurrent();
  if (!tab) throw new Error('找不到本页所在的标签页');
  const response = await chrome.tabs.sendMessage(tab.id, { type }, { frameId: 0 });
  if (!response || response.ok !== true) throw new Error(String(response?.error || '商品页没有回应').slice(0, 300));
  return response;
}

const localArea = Object.freeze({
  get: async (key) => (await chrome.storage.local.get(key))[key],
  set: (key, value) => chrome.storage.local.set({ [key]: value }),
  getAll: () => chrome.storage.local.get(null),
  remove: (keys) => chrome.storage.local.remove(keys),
});

function createStore() {
  return createRunStore({ storage: localArea, exclusive: (name, task) => navigator.locks.request(name, task) });
}

const titleOf = (stageId) => STAGES.find(({ id }) => id === stageId)?.title || stageId;

function describeResult(result, record = null) {
  switch (result?.state) {
    case 'done': return '全部完成。';
    case 'waiting': return result.error ? `停在「${titleOf(result.stageId)}」：${result.error.message}` : `「${titleOf(result.stageId)}」等你确认。`;
    case 'paused': return '已暂停。';
    case 'failed':
      if (result.stageId === 'upload' && canAutoContinueUpload(record)) {
        return '已提交 Ozon 并移交后台队列，现在可以直接切到下一个 1688 商品或关闭本页。';
      }
      return `「${titleOf(result.stageId)}」失败：${String(result.error?.message || '').slice(0, 120)}`;
    case 'abandoned': return '这次运行已被放弃，结果没有写入。';
    case 'locked': return '这个商品正在另一处运行，等它停下或放弃它后再开始。';
    default: return '';
  }
}

function defaultReviewPayload(prepared) {
  return {
    items: (prepared?.cards || []).flatMap((card) => (card.items || []).map((i) => ({
      offerId: i.offerId, upload: Boolean(i.upload), price: i.price, oldPrice: i.oldPrice,
      weight: i.weight, width: i.width, height: i.height, depth: i.depth, name: i.name, images: i.images,
    }))),
    stock: prepared.stock, warehouseId: prepared.warehouseId,
  };
}

function renderStages(record) {
  ui.stages.replaceChildren(...STAGES.map((stage) => {
    const entry = record?.stages[stage.id];
    const status = entry?.status || STAGE_STATUS.PENDING;
    const item = element('li', { className: `jingpu-stage is-${status}` }, [
      element('span', { className: 'jingpu-step', textContent: stage.step }),
      element('span', { className: 'jingpu-stage-title', textContent: stage.title }),
      element('span', { className: 'jingpu-status', textContent: STATUS_TEXT[status] || status }),
    ]);
    if (entry?.error?.message) item.append(element('p', { className: 'jingpu-error', textContent: entry.error.message }));
    return item;
  }));
}

function renderStepper(record) {
  const items = [...ui.stepper.querySelectorAll('li[data-step]')];
  const statusOf = (id) => record?.stages[id]?.status || STAGE_STATUS.PENDING;
  const doneOrSkipped = (status) => status === STAGE_STATUS.DONE || status === STAGE_STATUS.SKIPPED;
  const waitingOzon = canAutoContinueUpload(record);
  let activeAssigned = false;
  items.forEach((node, index) => {
    const ids = STEP_GROUPS[index] || [];
    const statuses = ids.map(statusOf);
    const softWait = waitingOzon && ids.includes('upload');
    const failed = !softWait && statuses.includes(STAGE_STATUS.FAILED);
    const allDone = statuses.every(doneOrSkipped);
    const runningOrWaiting = softWait || statuses.some((s) => s === STAGE_STATUS.RUNNING || s === STAGE_STATUS.WAITING);
    const active = !failed && !allDone && (runningOrWaiting || !activeAssigned);
    if (active || failed) activeAssigned = true;
    node.classList.toggle('is-done', allDone);
    node.classList.toggle('is-failed', failed);
    node.classList.toggle('is-active', active);
  });
}

function renderImageMode(selectedMode, sharedCount, disabled) {
  ui.imageMode.replaceChildren(...IMAGE_MODE_OPTIONS.map((opt) => {
    const radio = element('input', {
      type: 'radio', name: 'jingpu-image-mode', value: opt.value, checked: opt.value === selectedMode, disabled,
    });
    return element('label', { className: 'jingpu-mode-card' }, [
      element('span', { className: 'jingpu-mode-title' }, [radio, opt.label]),
      element('span', { className: 'jingpu-mode-hint', textContent: opt.hint }),
    ]);
  }));
  ui.sharedCountWrap.hidden = selectedMode !== IMAGE_MODES.AI_SUITE;
  ui.sharedCount.replaceChildren(...SHARED_COUNT_OPTIONS.map((count) => {
    const radio = element('input', {
      type: 'radio', name: 'jingpu-shared-count', value: String(count), checked: count === sharedCount, disabled,
    });
    const suffix = count === 3 ? ' 张（极速）' : count === 7 ? ' 张（全套）' : ' 张';
    return element('label', { className: 'jingpu-pill-opt' }, [radio, `${count}${suffix}`]);
  }));
}

function hostedPreviewList(record) {
  const out = [];
  const imgHosted = record?.stages.images?.progress?.hosted || {};
  for (const [id, url] of Object.entries(imgHosted)) {
    if (typeof url === 'string' && url.startsWith('https://')) out.push({ label: id, url });
  }
  const imgSlots = record?.stages.images?.output?.slots || [];
  if (!out.length) {
    for (const slot of imgSlots) {
      if (slot?.url) out.push({ label: slot.id || '生成图', url: slot.url });
    }
  }
  const transItems = record?.stages.translate?.progress?.items || [];
  for (const [index, item] of transItems.entries()) {
    if (item?.hosted) out.push({ label: `翻译 ${index + 1}`, url: item.hosted });
  }
  return out;
}

function renderProgressCard(record) {
  const statusOf = (id) => record?.stages[id]?.status || STAGE_STATUS.PENDING;
  const activeStage = STAGES.find(({ id }) => [STAGE_STATUS.RUNNING, STAGE_STATUS.FAILED].includes(statusOf(id)));
  const waitingStage = STAGES.find(({ id }) => statusOf(id) === STAGE_STATUS.WAITING);
  const finished = statusOf('upload') === STAGE_STATUS.DONE;
  const show = Boolean(activeStage) && !waitingStage && !finished;
  ui.progress.hidden = !show;
  if (!show) return;
  const entry = record.stages[activeStage.id];
  const waitingOzon = activeStage.id === 'upload' && canAutoContinueUpload(record);
  const failed = entry.status === STAGE_STATUS.FAILED && !waitingOzon;
  ui.progress.classList.toggle('is-waiting-ozon', waitingOzon);
  ui.progressTitle.textContent = waitingOzon
    ? (currentProductQueued ? '已移交后台队列 · Ozon 审核中' : 'Ozon 正在审核新商品')
    : failed ? `「${activeStage.title}」暂停（可点继续）` : `正在执行：${activeStage.title}`;
  ui.progressDetail.textContent = waitingOzon
    ? moderationWaitSummary(record, currentProductQueued)
    : failed
      ? String(entry.error?.message || '请检查后点右下角「继续」续跑').slice(0, 140)
      : '已完成的图片和进度会自动保存在本机，中断可断点续跑。';
  const rawErr = String(entry.error?.message || '').trim();
  const showMore = Boolean(rawErr) && (waitingOzon || rawErr.length > 140);
  if (ui.progressMore && ui.progressMoreText) {
    ui.progressMore.hidden = !showMore;
    ui.progressMoreText.textContent = showMore ? rawErr : '';
  }
  const previews = hostedPreviewList(record);
  ui.progressThumbs.replaceChildren(...previews.map(({ label, url }) => element('div', { className: 'jingpu-live-tile' }, [
    element('img', { src: url, alt: label, loading: 'lazy', referrerPolicy: 'no-referrer' }),
    element('span', { textContent: label }),
  ])));
}

function renderDoneCard(record) {
  const done = record?.stages.upload?.status === STAGE_STATUS.DONE;
  ui.done.hidden = !done;
  if (!done) return;
  const offers = record.stages.upload?.output?.offers || [];
  const sync = record.stages.sync;
  const syncText = sync?.status === STAGE_STATUS.DONE
    ? `ERP 同步成功（货源记录 ${sync.output?.supplyGoodsId || '已写入'}）`
    : sync?.status === STAGE_STATUS.SKIPPED
      ? `ERP 同步已跳过（${sync.error?.message || '不影响上架'}）`
      : 'ERP 同步处理中';
  ui.doneSummary.textContent = `已上架 ${offers.length} 个货号到 Ozon · ${syncText}`;
  ui.doneList.replaceChildren(...offers.map((offer) => element('li', {}, [
    element('strong', { textContent: offer.offerId }),
    element('span', { textContent: `Ozon 商品号：${offer.productId || '—'}` }),
  ])));
}

const sku = { source: '', drafts: [] };

function syncSkuDrafts(record) {
  const entry = record?.stages.sku;
  const prepared = entry?.status === STAGE_STATUS.WAITING ? entry.prepared : null;
  const source = prepared ? `${entry.attempts}:${JSON.stringify(prepared)}` : '';
  if (source === sku.source) return false;
  sku.source = source;
  sku.drafts = (prepared?.drafts || []).map((draft) => ({ ...draft }));
  return true;
}

function stockText(stock) {
  if (stock === 0) return '无货';
  return stock === null ? '未知' : String(stock);
}

function skuRow(draft) {
  const box = element('input', { type: 'checkbox', checked: isDraftUploadEnabled(draft) });
  box.dataset.key = draft.key;
  box.setAttribute('aria-label', `上架 ${[draft.colour, draft.size].filter(Boolean).join(' / ')}`);
  const image = draft.image ? element('img', { src: draft.image, alt: '', loading: 'lazy', referrerPolicy: 'no-referrer' }) : '';
  let price;
  if (draft.sourcePriceCny === null) {
    price = element('input', { type: 'number', min: '0.01', step: '0.01', inputMode: 'decimal', placeholder: '填进价', className: 'jingpu-price' });
    price.dataset.key = draft.key;
    price.setAttribute('aria-label', '进价（元）');
    if (draft.priceCny !== null) price.value = String(draft.priceCny);
  } else {
    price = draft.sourcePriceCny.toFixed(2);
  }
  return element('tr', { className: draft.stock === 0 ? 'is-sold-out' : '' }, [
    element('td', {}, [box]), element('td', {}, [image]), element('td', { textContent: draft.colour || '默认' }),
    element('td', { textContent: draft.size || '—' }), element('td', {}, [price]), element('td', { textContent: stockText(draft.stock) }),
  ]);
}

function renderSkuCount() {
  const selected = sku.drafts.filter(isDraftUploadEnabled).length;
  ui.skuConfirm.textContent = `确认这 ${selected} 个 SKU`;
  ui.skuAll.checked = selected > 0 && selected === sku.drafts.length;
  ui.skuAll.indeterminate = selected > 0 && selected < sku.drafts.length;
}

function renderSku(record, rebuilt) {
  ui.sku.hidden = !sku.drafts.length;
  if (rebuilt) ui.skuRows.replaceChildren(...sku.drafts.map(skuRow));
  ui.skuConfirm.disabled = Boolean(record?.lock);
  if (ui.skuBulkWrap) {
    ui.skuBulkWrap.hidden = !sku.drafts.some((draft) => draft.sourcePriceCny === null);
  }
  renderSkuCount();
}

function bindSkuTable() {
  const draftOf = (key) => sku.drafts.find((draft) => draft.key === key);
  ui.skuRows.addEventListener('change', (event) => {
    const draft = draftOf(event.target.dataset.key);
    if (!draft || event.target.type !== 'checkbox') return;
    setDraftUploadEnabled(draft, event.target.checked);
    renderSkuCount();
  });
  ui.skuRows.addEventListener('input', (event) => {
    const draft = draftOf(event.target.dataset.key);
    if (draft && event.target.type === 'number') draft.priceCny = priceOf(event.target.value);
  });
  ui.skuBulkApply?.addEventListener('click', () => {
    const value = priceOf(ui.skuBulkPrice?.value);
    if (value === null) { setNotice('请先填一个大于 0 的统一进价（元）。'); return; }
    let count = 0;
    for (const draft of sku.drafts) {
      if (draft.sourcePriceCny !== null) continue;
      draft.priceCny = value;
      count += 1;
    }
    for (const input of ui.skuRows.querySelectorAll('input.jingpu-price')) input.value = String(value);
    setNotice(count ? `已为 ${count} 个缺进价 SKU 统一填入 ¥${value.toFixed(2)}。` : '当前所有 SKU 均已读到进价。');
  });
  ui.skuAll.addEventListener('change', () => {
    for (const draft of sku.drafts) setDraftUploadEnabled(draft, ui.skuAll.checked);
    for (const box of ui.skuRows.querySelectorAll('input[type="checkbox"]')) box.checked = ui.skuAll.checked;
    renderSkuCount();
  });
}

let currentImageMode = IMAGE_MODES.AI_SUITE;
let currentSharedCount = DEFAULT_SHARED_COUNT;
let currentProductQueued = false;
let autoPublishEnabled = false;
let autoSubmittedReviewAttempt = 0;

function render(record) {
  renderStages(record);
  renderStepper(record);
  const locked = Boolean(record?.lock);
  const started = STAGES.some(({ id }) => (record?.stages[id].status || STAGE_STATUS.PENDING) !== STAGE_STATUS.PENDING);
  ui.intro.hidden = started;
  renderImageMode(currentImageMode, currentSharedCount, locked);
  const syncSkipped = !locked && record?.stages?.upload?.status === STAGE_STATUS.DONE
    && record?.stages?.sync?.status === STAGE_STATUS.SKIPPED;
  ui.start.disabled = locked;
  ui.start.textContent = locked ? '运行中…' : syncSkipped ? '重试同步 ERP' : started ? '继续' : '开始';
  ui.abandon.hidden = !locked;
  if (ui.retryVision) ui.retryVision.hidden = !canRetryVision(record);
  const pollable = canAutoContinueUpload(record);
  ui.autoPoll.hidden = !pollable && !currentProductQueued;
  ui.autoPoll.textContent = currentProductQueued ? '立即复查后台队列' : '移交后台自动复查';
  renderSku(record, syncSkuDrafts(record));
  renderProgressCard(record);
  renderDoneCard(record);
}

async function main() {
  let settingsView = null;
  ui.processBtn.addEventListener('click', () => ui.processDialog.showModal());
  ui.processClose.addEventListener('click', () => ui.processDialog.close());
  ui.settingsBtn.addEventListener('click', () => {
    settingsView?.refreshErp?.();
    ui.settingsDialog.showModal();
  });
  ui.settingsClose.addEventListener('click', () => ui.settingsDialog.close());

  const parentOrigin = location.ancestorOrigins?.[0] || '';
  const embedded = window.parent !== window && isAllowedSourceOrigin(parentOrigin);
  if (!embedded) {
    ui.close.hidden = true;
    ui.settingsBtn.hidden = true;
    if (ui.settings.storePicker) ui.settings.storePicker.hidden = true;
    ui.intro.hidden = true;
    setNotice('请在 1688 商品页上（或淘宝/天猫/拼多多商品页）点「精铺上架」打开本页。');
    return;
  }
  ui.close.addEventListener('click', () => { window.parent.postMessage({ type: 'ss-erp:jingpu-close' }, parentOrigin); });

  const sourceInfo = parseSourcePage((await askPage(PAGE_INFO_MESSAGE)).pageUrl);
  if (!sourceInfo) throw new Error('这个页面不是支持的货源商品页');
  const { platform: PLATFORM, productId } = sourceInfo;
  const product = { platform: PLATFORM, productId };
  ui.product.textContent = `${sourceInfo.label} #${productId}`;

  const prefs = await readImagePreferences(localArea);
  currentImageMode = prefs.mode;
  currentSharedCount = prefs.sharedCount;
  if (ui.autoPublish) {
    autoPublishEnabled = Boolean(await localArea.get(AUTO_PUBLISH_KEY));
    ui.autoPublish.checked = autoPublishEnabled;
    ui.autoPublish.addEventListener('change', () => {
      autoPublishEnabled = Boolean(ui.autoPublish.checked);
      localArea.set(AUTO_PUBLISH_KEY, autoPublishEnabled).catch((error) => setNotice(errorText(error)));
    });
  }
  ui.imageMode.addEventListener('change', (event) => {
    if (event.target?.name !== 'jingpu-image-mode') return;
    writeImagePreferences(localArea, { mode: event.target.value }).then((next) => {
      currentImageMode = next.mode;
      currentSharedCount = next.sharedCount;
      renderImageMode(currentImageMode, currentSharedCount, false);
    }).catch((error) => setNotice(errorText(error)));
  });
  ui.sharedCount.addEventListener('change', (event) => {
    if (event.target?.name !== 'jingpu-shared-count') return;
    writeImagePreferences(localArea, { sharedCount: Number(event.target.value) }).then((next) => {
      currentSharedCount = next.sharedCount;
    }).catch((error) => setNotice(errorText(error)));
  });

  const store = createStore();
  const { send } = createMessenger({ sendMessage: (message) => chrome.runtime.sendMessage(message) });
  settingsView = createSettingsView({
    ui: ui.settings,
    send,
    storage: localArea,
    onStoreChange: (active) => setNotice(`已切换到店铺：${active.label}（${active.clientId}）`),
    onOpenSettings: () => { settingsView?.refreshErp?.(); ui.settingsDialog.showModal(); },
  });
  settingsView.load().catch((error) => setNotice(errorText(error)));

  const handlers = createHandlers({
    requestCapture: async () => (await askPage(CAPTURE_MESSAGE)).capture, send, storage: localArea, fastHandoff: true,
  });
  const workflow = createWorkflow({ store, handlers });
  const queueView = createUploadQueueView({ ui: ui.queue, send, report: setNotice });
  const categoryView = createCategoryView({
    ui: ui.category,
    search: handlers.category.search,
    refresh: handlers.category.refresh,
    confirm: (value) => act(() => workflow.start({ ...product, confirm: { stageId: 'category', value } })),
    report: setNotice,
  });
  const reviewView = createReviewView({
    ui: ui.review,
    confirm: (value) => act(() => workflow.start({ ...product, confirm: { stageId: 'review', value } })),
    report: setNotice,
  });
  createFleetDialog({
    ...ui.fleet, storage: localArea, send, report: setNotice, readStores: () => readStoreState(localArea),
    getReviewContext: async () => {
      const record = await store.read(PLATFORM, productId);
      const outputs = Object.fromEntries(STAGES.map(({ id }) => [id, record?.stages?.[id]?.output]));
      return { platform: PLATFORM, productId, record, prepared: record?.stages?.review?.prepared || null, confirmation: reviewView.getDraftPayload(), allowedImages: allowedImagesOf(outputs) };
    },
    onEnqueued: (snapshot) => { if (snapshot) queueView.render(snapshot); },
  });
  ui.retryVision?.addEventListener('click', () => {
    ui.processDialog.close();
    setNotice('正在单步重跑第 4 步视觉分析并刷新文案/审核（不重跑生图）…');
    act(() => workflow.retryStage({ ...product, stageId: 'vision', cascade: ['copy', 'review'] }));
  });

  const enqueueCurrentProduct = async (record) => {
    const storeState = await readStoreState(localArea);
    let active = activeStoreOf(storeState);
    if (!active) {
      const creds = await send('ss-erp:direct-ozon-credentials-read', {}).catch(() => null);
      if (creds?.clientId) active = { clientId: creds.clientId, erpShopId: '', label: creds.label || '' };
    }
    if (!active?.clientId) throw new Error('未识别当前 Ozon 店铺，无法移交后台队列');
    const title = record?.stages?.review?.output?.cards?.[0]?.items?.[0]?.name
      || record?.stages?.collect?.output?.product?.global_data?.product_name
      || `1688 #${productId}`;
    const snapshot = await send(QUEUE_MESSAGES.ENQUEUE, {
      platform: PLATFORM,
      productId,
      title,
      clientId: active.clientId,
      erpShopId: active.erpShopId || '',
      storeLabel: active.label || '',
    });
    queueView.render(snapshot);
    currentProductQueued = isJobActive(findQueueJob(snapshot, PLATFORM, productId));
  };

  const refresh = async () => {
    const [record, snapshot] = await Promise.all([
      store.read(PLATFORM, productId),
      queueView.refresh(),
    ]);
    currentProductQueued = isJobActive(findQueueJob(snapshot, PLATFORM, productId));
    render(record);
    categoryView.render(record);
    reviewView.render(record);
    const rev = record?.stages?.review;
    if (autoPublishEnabled && !record?.lock && rev?.status === STAGE_STATUS.WAITING
      && rev.attempts !== autoSubmittedReviewAttempt && canAutoAcceptReview(rev.prepared)) {
      autoSubmittedReviewAttempt = rev.attempts;
      setNotice('所有校验项通过，正在自动提交上架到 Ozon…');
      act(() => workflow.start({ ...product, confirm: { stageId: 'review', value: defaultReviewPayload(rev.prepared) } }));
    }
  };
  const act = async (task) => {
    try {
      const result = await task();
      const latest = await store.read(PLATFORM, productId).catch(() => null);
      if (result?.state === 'failed' && result.stageId === 'upload' && canAutoContinueUpload(latest)) {
        try {
          await enqueueCurrentProduct(latest);
        } catch (queueError) {
          setNotice(`已提交到 Ozon，但移交后台队列失败：${errorText(queueError)}`);
          await refresh();
          return;
        }
      }
      if (result) setNotice(describeResult(result, latest));
    } catch (error) {
      setNotice(errorText(error));
    }
    await refresh();
  };

  ui.autoPoll.addEventListener('click', async () => {
    const record = await store.read(PLATFORM, productId).catch(() => null);
    if (!currentProductQueued && canAutoContinueUpload(record)) {
      try {
        await enqueueCurrentProduct(record);
        setNotice('已移交后台队列，每 30 秒自动查 Ozon 审核并补设价格库存。');
      } catch (error) {
        setNotice(errorText(error));
      }
      await refresh();
      return;
    }
    ui.autoPoll.disabled = true;
    try {
      const snapshot = await send(QUEUE_MESSAGES.TICK, { reason: 'manual' });
      queueView.render(snapshot);
      setNotice('已完成一轮后台审核复查。');
    } catch (error) {
      setNotice(errorText(error));
    } finally {
      ui.autoPoll.disabled = false;
      await refresh();
    }
  });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && (changes[runKey(PLATFORM, productId)] || changes[UPLOAD_QUEUE_KEY])) {
      refresh().catch((error) => setNotice(errorText(error)));
    }
  });
  bindSkuTable();
  ui.start.addEventListener('click', () => {
    setNotice('');
    act(async () => {
      const rec = await store.read(PLATFORM, productId).catch(() => null);
      if (rec?.stages?.upload?.status === STAGE_STATUS.DONE && rec?.stages?.sync?.status === STAGE_STATUS.SKIPPED) {
        return workflow.retryStage({ ...product, stageId: 'sync' });
      }
      return workflow.start(product);
    });
  });
  ui.abandon.addEventListener('click', () => act(async () => {
    const record = await store.read(PLATFORM, productId);
    if (!record?.lock) return null;
    if (await workflow.abandon({ ...product, runId: record.lock.runId })) setNotice('已放弃本次运行，可以重新开始。');
    return null;
  }));
  ui.skuConfirm.addEventListener('click', () => {
    const drafts = sku.drafts.map(({ key, uploadEnabled, priceCny }) => ({ key, uploadEnabled: uploadEnabled !== false, priceCny }));
    act(() => workflow.start({ ...product, confirm: { stageId: 'sku', value: { drafts, translate: [] } } }));
  });

  await refresh();
  setNotice('');
}

main().catch((error) => { setNotice(errorText(error)); });
